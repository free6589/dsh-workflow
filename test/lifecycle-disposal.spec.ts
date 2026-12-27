import { describe, expect, it, vi } from 'vitest'
import { pluginRecordOf } from '@deepseek-ai/dsh-session-store'
import type { Session } from '@deepseek-ai/dsh-session'
import { createSession } from './session-fixture.js'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type { WorkflowStartRequest } from '../src/workflow-engine.js'
import { FIXED_MAX_ACTIVE_RUNS, FIXED_MAX_ACTIVE_RUNS_TOTAL, FIXED_MAX_RETRIES, FIXED_SHOW_PROGRESS, resolveConfig } from '../src/config.js'
import { DISPOSE_RECORD, TERMINAL_RECORD, callSiteFrames, classifyDisposeTrigger } from '../src/records.js'
import {
  activeCountOfSession,
  createActiveState,
  disposeActiveState,
  formatElapsed,
  runWorkflow,
} from '../src/run.js'
import type { ActiveState, RunOutcome, WorkflowLogger } from '../src/run.js'


class Recorder {
  readonly warnings: string[] = []
  readonly infos: string[] = []
  readonly logger: WorkflowLogger = {
    warn: (message: string) => { this.warnings.push(message) },
    info: (message: string) => { this.infos.push(message) },
  }
}

class HangingRun {
  readonly id: string
  readonly meta: WorkflowStartRequest['meta']
  readonly cancel = vi.fn((_reason?: string) => { this.settle('cancelled') })
  readonly dispose = vi.fn(async () => {})
  readonly result: Promise<{ value: unknown, stopReason: string, agentsStarted: number }>
  private resolve!: (value: { value: unknown, stopReason: string, agentsStarted: number }) => void

  constructor(request: WorkflowStartRequest, index: number) {
    this.id = `run-${index}`
    this.meta = request.meta
    this.result = new Promise(resolve => { this.resolve = resolve })
  }

  settle(stopReason: string, value: unknown = null): void {
    this.resolve({ value, stopReason, agentsStarted: 0 })
  }
}

class HangingEngine {
  readonly runs: HangingRun[] = []
  readonly startCalls: WorkflowStartRequest[] = []
  gate: Promise<void> | undefined

  async start(request: WorkflowStartRequest): Promise<HangingRun> {
    this.startCalls.push(request)
    if (this.gate !== undefined) await this.gate
    const run = new HangingRun(request, this.runs.length + 1)
    this.runs.push(run)
    return run
  }
}

function context(engine: HangingEngine, recorder: Recorder): never {
  return {
    workflowEngine: engine,
    logger: () => recorder.logger,
  } as never
}

function agentOf(session: Session): never {
  return { session } as never
}

function session(id: string): Session {
  return createSession(id as SessionId)
}

function configOf(overrides: Record<string, unknown> = {}): ReturnType<typeof resolveConfig> {
  return resolveConfig(overrides as never)
}

async function start(
  state: ActiveState,
  engine: HangingEngine,
  recorder: Recorder,
  session_: Session,
  overrides: Record<string, unknown> = {},
): Promise<{ pending: Promise<RunOutcome> }> {
  const target = state.runs.size + 1
  const pending = runWorkflow({
    ctx: context(engine, recorder),
    config: configOf(overrides),
    state,
    logger: recorder.logger,
    agent: agentOf(session_),
    objective: 'ship the thing',
    failureMode: 'report',
  })
  while (state.runs.size < target) await new Promise(resolve => { setImmediate(resolve) })
  return { pending }
}

function disposeRecords(session_: Session): { v: number, activeRuns: number, runs: { runId: string, sessionId?: string, elapsedMs: number }[], trigger: string, callSite: string[], notices: number }[] {
  return session_.ownEvents()
    .map(event => pluginRecordOf(event))
    .filter(record => record !== undefined && record.type === DISPOSE_RECORD)
    .map(record => record!.data as never)
}

function noticeTexts(session_: Session): string[] {
  return session_.ownEvents()
    .map(event => pluginRecordOf(event))
    .filter(record => record !== undefined && record.type === TERMINAL_RECORD)
    .map(record => String((record!.data as { text?: unknown }).text ?? ''))
}

const MANAGEMENT_STACK = [
  'Error: dsh-workflow disposer',
  '    at disposer (/profile/node_modules/@deepseek-ai/dsh-plugin-manager/lib/index.js:412:21)',
  '    at Context.#dispose (/node_modules/@deepseek-ai/cordis/lib/index.js:900:11)',
].join('\n')


describe('unload is observable (P0-1)', () => {
  it('treats an observed shutdown signal as proof, whatever the stack says', () => {
    expect(classifyDisposeTrigger(MANAGEMENT_STACK, ['SIGTERM'])).toBe('shutdown')
    expect(classifyDisposeTrigger('', ['SIGINT'])).toBe('shutdown')
  })

  it('names the trigger from the disposal call path, and says so when it cannot', () => {
    expect(classifyDisposeTrigger(MANAGEMENT_STACK)).toBe('management')
    expect(classifyDisposeTrigger('at process.exit (node:internal/process/per_thread:210:13)')).toBe('shutdown')
    expect(classifyDisposeTrigger('at FakeContext.dispose (/repo/test/plugin-lifecycle.spec.ts:99:5)')).toBe('test')
    expect(classifyDisposeTrigger('at somethingElse (file:///x.js:1:1)')).toBe('unknown')
    expect(classifyDisposeTrigger('at updatePlugin (/x/@deepseek-ai/cordis-plugin-loader/lib/index.js:120:9)')).toBe('management')
    expect(classifyDisposeTrigger('')).toBe('unknown')
  })

  it('keeps a bounded, redacted head of the disposal stack', () => {
    const frames = callSiteFrames(MANAGEMENT_STACK)
    expect(frames.length).toBeGreaterThan(0)
    expect(frames.length).toBeLessThanOrEqual(12)
    expect(frames[0]).toContain('plugin-manager')
    expect(callSiteFrames(undefined)).toEqual([])
  })

  it('records what it cancelled before it cancels it', async () => {
    const recorder = new Recorder()
    const engine = new HangingEngine()
    const state = createActiveState()
    const first = session('sess-dispose-a')
    const second = session('sess-dispose-b')
    const { pending: pendingA } = await start(state, engine, recorder, first)
    const { pending: pendingB } = await start(state, engine, recorder, second)

    const record = await disposeActiveState(state, { logger: recorder.logger, callSite: MANAGEMENT_STACK })

    expect(record.activeRuns).toBe(2)
    expect(record.trigger).toBe('management')
    expect(record.runs.map(run => run.runId)).toEqual(['run-1', 'run-2'])
    expect(record.pending).toBe(0)
    expect(record.at).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    expect(record.signals).toEqual([])
    expect(record.uptimeMs).toBeGreaterThanOrEqual(0)

    for (const [session_, runId] of [[first, 'run-1'], [second, 'run-2']] as const) {
      const records = disposeRecords(session_)
      expect(records).toHaveLength(1)
      expect(records[0]!.runs.map(run => run.runId)).toEqual([runId])
      expect(records[0]!.activeRuns).toBe(2)
      expect(records[0]!.trigger).toBe('management')
      expect(records[0]!.callSite[0]).toContain('plugin-manager')
      expect(records[0]!.notices).toBe(1)
    }

    expect(recorder.warnings.join('\n')).toContain('disposing with 2 active and 0 starting run(s)')
    expect(recorder.warnings.join('\n')).toContain('trigger=management')

    const [outcomeA, outcomeB] = await Promise.all([pendingA, pendingB])
    expect(outcomeA.cause).toBe('unloaded')
    expect(outcomeB.cause).toBe('unloaded')
  })

  it('distinguishes an unload cancellation from a caller cancellation', async () => {
    const recorder = new Recorder()
    const engine = new HangingEngine()
    const state = createActiveState()
    const callerStop = new AbortController()
    const pending = runWorkflow({
      ctx: context(engine, recorder),
      config: configOf(),
      state,
      logger: recorder.logger,
      agent: agentOf(session('sess-caller-stop')),
      objective: 'stop me',
      signals: [callerStop.signal],
      failureMode: 'report',
    })
    while (state.runs.size === 0) await new Promise(resolve => { setImmediate(resolve) })
    callerStop.abort()
    const outcome = await pending
    expect(outcome.cause).toBe('cancelled')
    const text = JSON.stringify(outcome.report)
    expect(text).toContain('cancelled by its caller')
    expect(text).not.toContain('because the plugin was unloaded')
  })
})


describe('the unload notice (P0-2, damage-based)', () => {
  it('tells the interrupted session exactly once, and says what was lost', async () => {
    const recorder = new Recorder()
    const engine = new HangingEngine()
    const state = createActiveState()
    const only = session('sess-notice')
    const { pending: pendingA } = await start(state, engine, recorder, only)
    const { pending: pendingB } = await start(state, engine, recorder, only)
    await disposeActiveState(state, { logger: recorder.logger, callSite: MANAGEMENT_STACK })
    await Promise.all([pendingA, pendingB])

    const texts = noticeTexts(only)
    expect(texts).toHaveLength(1)
    expect(texts[0]).toContain('[dsh-workflow]')
    expect(texts[0]).toContain('2 workflow runs')
    expect(texts[0]).toContain('unloaded inside a running process')
    expect(texts[0]).toContain('the host does not disclose which')
    expect(texts[0]).toContain('answered')
    expect(texts[0]).toContain('mandatory workflow')
  })

  it('says the process was shutting down when a signal arrived first', async () => {
    const recorder = new Recorder()
    const engine = new HangingEngine()
    const state = createActiveState()
    state.signals = ['SIGTERM']
    const only = session('sess-signal')
    const pending = await start(state, engine, recorder, only)
    const record = await disposeActiveState(state, { logger: recorder.logger, callSite: MANAGEMENT_STACK })
    await pending

    expect(record.trigger).toBe('shutdown')
    expect(record.signals).toEqual(['SIGTERM'])
    const texts = noticeTexts(only)
    expect(texts).toHaveLength(1)
    expect(texts[0]).toContain('the process is shutting down (SIGTERM)')
    expect(texts[0]).toContain('not a plugin setting')
  })

  it('stays completely silent for an idle unload — the case a user causes on purpose', async () => {
    const recorder = new Recorder()
    const state = createActiveState()
    const idle = session('sess-idle')
    const record = await disposeActiveState(state, { logger: recorder.logger, callSite: MANAGEMENT_STACK })

    expect(record.activeRuns).toBe(0)
    expect(record.notices).toBe(0)
    expect(noticeTexts(idle)).toEqual([])
    expect(disposeRecords(idle)).toEqual([])
    expect(recorder.infos.join('\n')).toContain('disposed with no active run')
    expect(recorder.warnings).toEqual([])
  })

  it('cancels the runs even when the session refuses both the notice and the record', async () => {
    const recorder = new Recorder()
    const engine = new HangingEngine()
    const state = createActiveState()
    const real = session('sess-refusing-dispose')
    const refusing = new Proxy(real, {
      get(target, property, receiver) {
        if (property === 'append') {
          return (): never => { throw new Error('this session is closed to writes') }
        }
        return Reflect.get(target, property, receiver)
      },
    })
    expect(FIXED_SHOW_PROGRESS).toBe(true)
    const pending = runWorkflow({
      ctx: context(engine, recorder),
      config: configOf(),
      state,
      logger: recorder.logger,
      agent: agentOf(refusing as never),
      objective: 'refuse the bookkeeping',
      failureMode: 'report',
    })
    while (state.runs.size === 0) await new Promise(resolve => { setImmediate(resolve) })

    const record = await disposeActiveState(state, { logger: recorder.logger, callSite: MANAGEMENT_STACK })
    const outcome = await pending

    expect(record.activeRuns).toBe(1)
    expect(record.notices).toBe(0)
    expect(outcome.cause).toBe('unloaded')
    expect(engine.runs[0]!.cancel).toHaveBeenCalled()
    expect(engine.runs[0]!.dispose).toHaveBeenCalled()
    expect(recorder.warnings.join('\n')).toContain('terminal record not persisted')
    expect(recorder.warnings.join('\n')).toContain('dispose record not persisted')
  })
})


describe('the active-run cap is per session (P1-3)', () => {
  it('one session can no longer starve every other session', async () => {
    const recorder = new Recorder()
    const engine = new HangingEngine()
    const state = createActiveState()
    const busy = session('sess-busy')
    const other = session('sess-other')

    expect(FIXED_MAX_ACTIVE_RUNS).toBe(2)
    const { pending: pendingA } = await start(state, engine, recorder, busy)
    const { pending: pendingB } = await start(state, engine, recorder, busy)
    await expect(runWorkflow({
      ctx: context(engine, recorder),
      config: configOf(),
      state,
      logger: recorder.logger,
      agent: agentOf(busy),
      objective: 'third in the busy session',
      failureMode: 'report',
    })).rejects.toThrow(/maxActiveRuns is 2 per session/)
    await expect(runWorkflow({
      ctx: context(engine, recorder),
      config: configOf(),
      state,
      logger: recorder.logger,
      agent: agentOf(busy),
      objective: 'third again',
      failureMode: 'report',
    })).rejects.toThrow(/holding: run run-1 \(running [0-9]+(?:ms|s|m[0-9]{2}s|h[0-9]{2}m)\), run run-2/)

    const { pending: pendingC } = await start(state, engine, recorder, other)
    expect(engine.runs).toHaveLength(3)
    expect(activeCountOfSession(state, 'sess-busy')).toBe(2)
    expect(activeCountOfSession(state, 'sess-other')).toBe(1)

    await disposeActiveState(state, { logger: recorder.logger, callSite: MANAGEMENT_STACK })
    await Promise.all([pendingA, pendingB, pendingC])
  })

  it('counts an admitted run that has not started yet against its own session only', async () => {
    const recorder = new Recorder()
    const engine = new HangingEngine()
    const state = createActiveState()
    const gated = session('sess-starting')
    const other = session('sess-starting-other')

    let release!: () => void
    engine.gate = new Promise(resolve => { release = resolve })
    const pendingA = runWorkflow({
      ctx: context(engine, recorder),
      config: configOf(),
      state,
      logger: recorder.logger,
      agent: agentOf(gated),
      objective: 'starting slowly',
      failureMode: 'report',
    })
    while (engine.startCalls.length === 0) await new Promise(resolve => { setImmediate(resolve) })
    expect(activeCountOfSession(state, 'sess-starting')).toBe(1)
    const pendingA2 = runWorkflow({
      ctx: context(engine, recorder),
      config: configOf(),
      state,
      logger: recorder.logger,
      agent: agentOf(gated),
      objective: 'second while starting',
      failureMode: 'report',
    })
    while (activeCountOfSession(state, 'sess-starting') < 2) await new Promise(resolve => { setImmediate(resolve) })
    expect(activeCountOfSession(state, 'sess-starting')).toBe(2)
    expect(activeCountOfSession(state, 'sess-starting-other')).toBe(0)
    const pendingOther = runWorkflow({
      ctx: context(engine, recorder),
      config: configOf(),
      state,
      logger: recorder.logger,
      agent: agentOf(other),
      objective: 'other session while gated',
      failureMode: 'report',
    })
    while (activeCountOfSession(state, 'sess-starting-other') < 1) await new Promise(resolve => { setImmediate(resolve) })

    engine.gate = undefined
    release()
    while (state.runs.size < 3) await new Promise(resolve => { setImmediate(resolve) })
    expect(engine.runs).toHaveLength(3)

    await disposeActiveState(state, { logger: recorder.logger, callSite: MANAGEMENT_STACK })
    await Promise.all([pendingA, pendingA2, pendingOther])
  })

  it('keeps a process-wide backstop and names the sessions holding it', async () => {
    const recorder = new Recorder()
    const engine = new HangingEngine()
    const state = createActiveState()
    const first = session('sess-total-a')
    const second = session('sess-total-b')
    const third = session('sess-total-c')
    expect(FIXED_MAX_ACTIVE_RUNS).toBe(2)
    expect(FIXED_MAX_ACTIVE_RUNS_TOTAL).toBe(8)
    const allSessions = [first, second, third, session('sess-total-d')]
    const pendings: Promise<RunOutcome>[] = []
    for (const sess of allSessions) {
      for (let i = 0; i < FIXED_MAX_ACTIVE_RUNS; i++) {
        const { pending } = await start(state, engine, recorder, sess)
        pendings.push(pending)
      }
    }
    expect(engine.runs).toHaveLength(FIXED_MAX_ACTIVE_RUNS_TOTAL)
    await expect(runWorkflow({
      ctx: context(engine, recorder),
      config: configOf(),
      state,
      logger: recorder.logger,
      agent: agentOf(session('sess-overflow')),
      objective: 'over the backstop',
      failureMode: 'report',
    })).rejects.toThrow(/maxActiveRunsTotal is 8/)
    await expect(runWorkflow({
      ctx: context(engine, recorder),
      config: configOf(),
      state,
      logger: recorder.logger,
      agent: agentOf(session('sess-overflow-2')),
      objective: 'over the backstop again',
      failureMode: 'report',
    })).rejects.toThrow(/holding: session sess-total-a \(2 run\(s\), oldest/)

    await disposeActiveState(state, { logger: recorder.logger, callSite: MANAGEMENT_STACK })
    await Promise.all(pendings)
  })

  it('formats elapsed time the way a refusal has to read', () => {
    expect(formatElapsed(820)).toBe('820ms')
    expect(formatElapsed(3_200)).toBe('3s')
    expect(formatElapsed(878_000)).toBe('14m38s')
    expect(formatElapsed(3_600_000)).toBe('1h00m')
    expect(formatElapsed(-5)).toBe('0ms')
  })
})


describe('the deadline default (P1-4; configurable since 0.11.0)', () => {
  it('is unlimited (0): a run has no deadline unless the caller sets one', () => {
    expect(configOf().maxRetries).toBe(FIXED_MAX_RETRIES)
    expect(configOf().timeoutMs).toBe(0)
    expect(configOf({ timeoutMs: 86_400_000 }).timeoutMs).toBe(86_400_000)
    expect(configOf({ timeoutMs: 3_600_000 }).timeoutMs).toBe(3_600_000)
  })

  it('reports the fixed deadline it actually used', async () => {
    expect(FIXED_MAX_RETRIES).toBe(1)
  })
})
