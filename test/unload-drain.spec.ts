import { describe, expect, it, vi } from 'vitest'
import { pluginRecordOf } from '@deepseek-ai/dsh-session-store'
import type { Session } from '@deepseek-ai/dsh-session'
import { createSession } from './session-fixture.js'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type { WorkflowStartRequest } from '../src/workflow-engine.js'
import { resolveConfig } from '../src/config.js'
import { TERMINAL_RECORD } from '../src/records.js'
import { createActiveState, disposeActiveState, runWorkflow } from '../src/run.js'
import type { ActiveState, RunOutcome, WorkflowLogger } from '../src/run.js'


class Recorder {
  readonly warnings: string[] = []
  readonly infos: string[] = []
  readonly logger: WorkflowLogger = {
    warn: (message: string) => { this.warnings.push(message) },
    info: (message: string) => { this.infos.push(message) },
  }
}

class Bus {
  readonly handlers = new Map<string, Set<(...args: unknown[]) => void>>()

  readonly on = (name: string, listener: (...args: unknown[]) => void): (() => void) => {
    const set = this.handlers.get(name) ?? new Set<(...args: unknown[]) => void>()
    set.add(listener)
    this.handlers.set(name, set)
    return () => { set.delete(listener) }
  }

  emit(name: string, ...args: unknown[]): void {
    for (const listener of Array.from(this.handlers.get(name) ?? [])) listener(...args)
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

  async start(request: WorkflowStartRequest): Promise<HangingRun> {
    const run = new HangingRun(request, this.runs.length + 1)
    this.runs.push(run)
    return run
  }
}

function session(id: string): Session {
  return createSession(id as SessionId)
}

function noticeTexts(session_: Session): string[] {
  return session_.ownEvents()
    .map(event => pluginRecordOf(event))
    .filter(record => record !== undefined && record.type === TERMINAL_RECORD)
    .map(record => String((record!.data as { text?: unknown }).text ?? ''))
}

async function startRun(
  state: ActiveState,
  engine: HangingEngine,
  recorder: Recorder,
  bus: Bus,
  session_: Session,
): Promise<{ pending: Promise<RunOutcome>, run: HangingRun }> {
  const target = state.runs.size + 1
  const pending = runWorkflow({
    ctx: {
      workflowEngine: engine,
      logger: () => recorder.logger,
      on: bus.on,
    } as never,
    config: resolveConfig({} as never),
    state,
    logger: recorder.logger,
    agent: { session: session_ } as never,
    objective: 'ship the thing',
    failureMode: 'report',
  })
  while (state.runs.size < target) await new Promise(resolve => { setImmediate(resolve) })
  const run = engine.runs[engine.runs.length - 1]
  if (run === undefined) throw new Error('the engine handed back no run')
  return { pending, run }
}

function openChild(bus: Bus, run: HangingRun, seq = 1): void {
  bus.emit('workflow/agent-start', { id: run.id, seq, label: 'worker', childId: `child-${seq}` }, { seq, label: 'worker', childId: `child-${seq}` })
}

function closeChild(bus: Bus, run: HangingRun, seq = 1, outcome = 'completed'): void {
  bus.emit('workflow/agent-end', { id: run.id, seq, label: 'worker', outcome }, { seq, label: 'worker', outcome })
}


describe('the unload drain (bounded, before anything is cancelled)', () => {
  it('settles the child call already running before it cancels the run', async () => {
    const recorder = new Recorder()
    const bus = new Bus()
    const engine = new HangingEngine()
    const state = createActiveState()
    const only = session('sess-drain-settles')
    const { pending, run } = await startRun(state, engine, recorder, bus, only)
    openChild(bus, run)

    const order: string[] = []
    run.cancel.mockImplementation(() => {
      order.push('cancel')
      run.settle('cancelled')
    })
    let probes = 0
    const sleep = async (): Promise<void> => {
      probes += 1
      if (probes === 2) {
        order.push('agent-end')
        closeChild(bus, run)
      }
    }

    const record = await disposeActiveState(state, {
      logger: recorder.logger,
      sleep,
      drain: { maxMs: 5_000, stepMs: 100, quietMs: 300 },
    })
    await pending

    expect(order).toContain('agent-end')
    expect(order).toContain('cancel')
    expect(order.indexOf('agent-end')).toBeLessThan(order.indexOf('cancel'))
    expect(probes).toBeGreaterThan(1)
    expect(record.drain).toMatchObject({ openAtStart: 1, openAtEnd: 0, deadlineHit: false })
    expect(record.drain!.waitedMs).toBeGreaterThanOrEqual(0)
    expect(record.drain!.runsSettled).toBe(0)
    expect(recorder.infos.join('\n')).toContain('subagent call(s) in flight')
    expect(run.cancel).toHaveBeenCalledWith('dsh-workflow plugin unloaded')
  })

  it('stops at the ceiling and says what it had to leave running', async () => {
    const recorder = new Recorder()
    const bus = new Bus()
    const engine = new HangingEngine()
    const state = createActiveState()
    const only = session('sess-drain-ceiling')
    const { pending, run } = await startRun(state, engine, recorder, bus, only)
    openChild(bus, run)

    const sleep = vi.fn(async (): Promise<void> => {})
    const record = await disposeActiveState(state, {
      logger: recorder.logger,
      sleep,
      drain: { maxMs: 1_000, stepMs: 100, quietMs: 300 },
    })
    await pending

    expect(sleep.mock.calls.length).toBeLessThanOrEqual(10)
    expect(record.drain).toMatchObject({ openAtStart: 1, openAtEnd: 1, deadlineHit: true })
    expect(run.cancel).toHaveBeenCalled()
    const text = noticeTexts(only).join('\n')
    expect(text).toContain('waited')
    expect(text).toContain('still open when the window closed')
  })

  it('opens no window when nothing is in flight, and says nothing about one', async () => {
    const recorder = new Recorder()
    const bus = new Bus()
    const engine = new HangingEngine()
    const state = createActiveState()
    const only = session('sess-drain-idle-run')
    const { pending, run } = await startRun(state, engine, recorder, bus, only)

    const sleep = vi.fn(async (): Promise<void> => {})
    const record = await disposeActiveState(state, { logger: recorder.logger, sleep })
    await pending

    expect(sleep).not.toHaveBeenCalled()
    expect(record.drain).toBeUndefined()
    expect(record.activeRuns).toBe(1)
    expect(run.cancel).toHaveBeenCalled()
  })

  it('skips the window when the process is shutting down', async () => {
    const recorder = new Recorder()
    const bus = new Bus()
    const engine = new HangingEngine()
    const state = createActiveState()
    state.signals = ['SIGTERM']
    const only = session('sess-drain-shutdown')
    const { pending, run } = await startRun(state, engine, recorder, bus, only)
    openChild(bus, run)

    const sleep = vi.fn(async (): Promise<void> => {})
    const record = await disposeActiveState(state, { logger: recorder.logger, sleep })
    await pending

    expect(sleep).not.toHaveBeenCalled()
    expect(record.drain).toBeUndefined()
    expect(record.trigger).toBe('shutdown')
    expect(run.cancel).toHaveBeenCalled()
  })

  it('uses the fixed policy by default, so no caller can unbound the wait', async () => {
    const recorder = new Recorder()
    const bus = new Bus()
    const engine = new HangingEngine()
    const state = createActiveState()
    const only = session('sess-drain-default')
    const { pending, run } = await startRun(state, engine, recorder, bus, only)
    openChild(bus, run)

    const waits: number[] = []
    const record = await disposeActiveState(state, {
      logger: recorder.logger,
      sleep: async (ms: number): Promise<void> => { waits.push(ms) },
    })
    await pending

    expect(waits.length).toBeGreaterThan(0)
    expect(waits.every(ms => ms === 250)).toBe(true)
    expect(waits.length).toBe(180)
    expect(record.drain).toMatchObject({ openAtStart: 1, openAtEnd: 1, deadlineHit: true })
  })
})
