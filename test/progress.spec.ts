import { afterEach, describe, expect, it } from 'vitest'
import { createSession } from './session-fixture.js'
import type { Session as SessionType } from '@deepseek-ai/dsh-session'
import { resolveConfig } from '../src/config.js'
import {
  createWorkflowProgressRecorder,
  PROGRESS_AGENT_END,
  PROGRESS_AGENT_START,
  PROGRESS_RUN_END,
  PROGRESS_RUN_START,
  PROGRESS_SUMMARY_FINAL,
} from '../src/records.js'
import { createActiveState, runWorkflow } from '../src/run.js'
import { runTitle } from '../src/naming.js'
import type { NormalizedTask } from '../src/types.js'
import { createEngineHarness, type EngineHarness } from './engine-harness.js'
import { foldLikeTheGui } from './gui-fold.js'


function writesOf(session: SessionType): { type: string, data: Record<string, unknown> }[] {
  return session.ownEvents()
    .map(event => ({ type: event.type, data: event.data as Record<string, unknown> }))
    .filter(write => write.type.startsWith('plugin:dsh-workflow/progress/'))
}

const loggerWith = (warnings: string[]): { warn: (message: string) => void } => ({
  warn: (message: string) => { warnings.push(message) },
})

describe('progress recorder: payload contract', () => {
  it('writes exactly the fields the in-tree recorder writes', () => {
    const target = createSession(`sess-progress-rec-1` as never)
    const recorder = createWorkflowProgressRecorder(target, loggerWith([]))
    recorder.runStart({ id: 'run-1', meta: { name: '任务团队 · 2 个任务' } })
    recorder.agentStart('run-1', { seq: 1, label: '规划助手', childId: 'child-1' })
    recorder.agentStart('run-1', { seq: 2, label: '执行', phase: '任务 1 · 修复登录接口', childId: 'child-2' })
    recorder.agentEnd('run-1', { seq: 2, outcome: 'completed' })
    recorder.runEnd('run-1', 'completed')

    expect(writesOf(target)).toEqual([
      { type: PROGRESS_RUN_START, data: { runId: 'run-1', name: '任务团队 · 2 个任务' } },
      { type: PROGRESS_AGENT_START, data: { runId: 'run-1', seq: 1, label: '规划助手', childId: 'child-1' } },
      {
        type: PROGRESS_AGENT_START,
        data: { runId: 'run-1', seq: 2, label: '执行', phase: '任务 1 · 修复登录接口', childId: 'child-2' },
      },
      { type: PROGRESS_AGENT_END, data: { runId: 'run-1', seq: 2, outcome: 'completed' } },
      { type: PROGRESS_RUN_END, data: { runId: 'run-1', stopReason: 'completed' } },
    ])
  })

  it('writes the shipped summary draft as its own event, and only for an announced run', () => {
    const target = createSession(`sess-progress-rec-2` as never)
    const recorder = createWorkflowProgressRecorder(target, loggerWith([]))
    recorder.runStart({ id: 'run-1', meta: { name: '任务团队' } })
    recorder.summaryFinal('run-1', 2)
    recorder.summaryFinal('not-ours', 3)
    recorder.summaryFinal('run-1', Number.NaN)
    recorder.runEnd('run-1', 'completed')
    expect(writesOf(target)).toEqual([
      { type: PROGRESS_RUN_START, data: { runId: 'run-1', name: '任务团队' } },
      { type: PROGRESS_SUMMARY_FINAL, data: { runId: 'run-1', draft: 2 } },
      { type: PROGRESS_RUN_END, data: { runId: 'run-1', stopReason: 'completed' } },
    ])
  })

  it('names the run with the task count only when the count is known', () => {
    expect(runTitle('zh', undefined)).toBe('任务团队')
    expect(runTitle('zh', 1)).toBe('任务团队 · 1 个任务')
    expect(runTitle('zh', 3)).toBe('任务团队 · 3 个任务')
    expect(runTitle('en', 3)).toBe('Task team · 3 tasks')
    expect(runTitle('zh', 0)).toBe('任务团队')
    expect(runTitle('zh', Number.NaN)).toBe('任务团队')
    expect(runTitle('zh', 10_000).length).toBeLessThanOrEqual(80)
  })
})

describe('progress recorder: the three rules from t43', () => {
  it('records one run in order: run-start, members, run-end', () => {
    const target = createSession(`sess-progress-rec-3` as never)
    const recorder = createWorkflowProgressRecorder(target, loggerWith([]))
    recorder.runStart({ id: 'r', meta: { name: 'n' } })
    recorder.agentStart('r', { seq: 1, label: 'a', childId: 'c1' })
    recorder.agentEnd('r', { seq: 1, outcome: 'completed' })
    recorder.agentStart('r', { seq: 2, label: 'b', childId: 'c2' })
    recorder.agentEnd('r', { seq: 2, outcome: 'failed' })
    recorder.runEnd('r', 'completed')
    expect(writesOf(target).map(write => write.type)).toEqual([
      PROGRESS_RUN_START,
      PROGRESS_AGENT_START, PROGRESS_AGENT_END,
      PROGRESS_AGENT_START, PROGRESS_AGENT_END,
      PROGRESS_RUN_END,
    ])
  })

  it('never writes another run’s events into this session', () => {
    const target = createSession(`sess-progress-rec-4` as never)
    const recorder = createWorkflowProgressRecorder(target, loggerWith([]))
    recorder.runStart({ id: 'mine', meta: { name: 'n' } })
    recorder.agentStart('theirs', { seq: 1, label: 'x', childId: 'ctx1' })
    recorder.agentEnd('theirs', { seq: 1, outcome: 'completed' })
    recorder.runEnd('theirs', 'completed')
    expect(writesOf(target)).toHaveLength(1)
    expect(writesOf(target)[0]!.data).toEqual({ runId: 'mine', name: 'n' })
  })

  it('replays a member event that arrived before its run was adopted', () => {
    const target = createSession(`sess-progress-rec-5` as never)
    const recorder = createWorkflowProgressRecorder(target, loggerWith([]))
    recorder.agentStart('r', { seq: 1, label: 'early', childId: 'c1' })
    recorder.runStart({ id: 'r', meta: { name: 'n' } })
    recorder.agentEnd('r', { seq: 1, outcome: 'completed' })
    expect(writesOf(target).map(write => write.type)).toEqual([PROGRESS_RUN_START, PROGRESS_AGENT_START, PROGRESS_AGENT_END])
    expect(writesOf(target)[1]!.data).toMatchObject({ runId: 'r', seq: 1, label: 'early' })
  })

  it('keeps the pre-adoption buffer bounded by run and by event', () => {
    const target = createSession(`sess-progress-rec-6` as never)
    const recorder = createWorkflowProgressRecorder(target, loggerWith([]))
    for (let index = 0; index < 40; index += 1) {
      recorder.agentStart(`foreign-${index}`, { seq: index, label: `l${index}`, childId: `c${index}` })
    }
    expect(writesOf(target)).toHaveLength(0)
    recorder.runStart({ id: 'foreign-39', meta: { name: 'n' } })
    expect(writesOf(target).map(write => write.type)).toEqual([PROGRESS_RUN_START, PROGRESS_AGENT_START])
  })

  it('contains a refusing session: the panel entry is lost, the run is not', () => {
    const warnings: string[] = []
    const target = createSession(`sess-progress-rec-7` as never)
    let records = 0
    const entryOf = (target as unknown as { publicationEntry(): unknown }).publicationEntry.bind(target)
    ;(target as unknown as { publicationEntry(): unknown }).publicationEntry = (() => {
      records += 1
      if (records > 2) throw new Error('session is closed')
      return entryOf()
    })
    const recorder = createWorkflowProgressRecorder(target, loggerWith(warnings))
    expect(() => { recorder.runStart({ id: 'r', meta: { name: 'n' } }) }).not.toThrow()
    expect(() => { recorder.agentStart('r', { seq: 1, label: 'a', childId: 'c1' }) }).not.toThrow()
    expect(() => { recorder.runEnd('r', 'completed') }).not.toThrow()
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('progress record dropped')
    expect(writesOf(target)).toHaveLength(1)
  })

  it('writes nothing after dispose, and nothing without a session', () => {
    const target = createSession(`sess-progress-rec-8` as never)
    const recorder = createWorkflowProgressRecorder(target, loggerWith([]))
    recorder.runStart({ id: 'r', meta: { name: 'n' } })
    recorder.dispose()
    recorder.agentStart('r', { seq: 1, label: 'a', childId: 'c1' })
    recorder.runEnd('r', 'completed')
    expect(writesOf(target)).toHaveLength(1)

    const detached = createWorkflowProgressRecorder(undefined, loggerWith([]))
    expect(() => {
      detached.runStart({ id: 'r', meta: { name: 'n' } })
      detached.agentStart('r', { seq: 1, label: 'a', childId: 'c1' })
      detached.runEnd('r', 'completed')
    }).not.toThrow()
  })
})


const harnesses: EngineHarness[] = []

function harness(answer: Parameters<typeof createEngineHarness>[0]): EngineHarness {
  const created = createEngineHarness(answer)
  harnesses.push(created)
  return created
}

afterEach(async () => {
  for (const created of harnesses.splice(0)) await created.dispose()
})

function taskFromPrompt(prompt: string): NormalizedTask {
  const match = /TASK:\n(\{[\s\S]*?\})\n\n/.exec(prompt)
  if (match === null) throw new Error(`prompt has no task JSON: ${prompt.slice(0, 120)}`)
  return JSON.parse(match[1]!) as NormalizedTask
}

const taskA: NormalizedTask = {
  id: 'a',
  title: 'Task a',
  objective: 'Do a',
  expectedOutput: 'Output a',
  acceptanceCriteria: ['a works'],
  context: '',
  constraints: [],
  writesPaths: null,
}

const executionResult = {
  summary: 'worker done',
  status: 'completed',
  deliverables: [{ description: 'output', locator: 'file:///tmp/out' }],
  evidence: [{ claim: 'implemented', source: 'src/index.ts' }],
  testsRun: [{ command: 'npm test', status: 'passed', detail: 'ok' }],
  filesChanged: [],
  uncertainties: [],
}

function verificationResult(task: NormalizedTask) {
  return {
    verdict: 'pass',
    criteria: task.acceptanceCriteria.map(criterion => ({ criterion, met: true, evidence: `checked ${criterion}` })),
    checkedEvidence: [{ kind: 'file', locator: 'file:///tmp/out', finding: 'observed output' }],
    commandsRun: [{ command: 'npm test', status: 'passed', detail: 'ok' }],
    issues: [],
    confidence: 'high',
  }
}

const PROGRESS_TYPES = [PROGRESS_RUN_START, PROGRESS_AGENT_START, PROGRESS_AGENT_END, PROGRESS_RUN_END]

function progressEvents(session: SessionType): { type: string, data: Record<string, unknown> }[] {
  return session.ownEvents()
    .filter(event => PROGRESS_TYPES.includes(event.type))
    .map(event => ({ type: event.type, data: event.data as Record<string, unknown> }))
}

describe('progress wiring: the real engine writes what the panel folds', () => {
  const config = () => resolveConfig({ maxConcurrency: 1, maxTasks: 6})

  it('records run-start, one row per subagent, then run-end', async () => {
    const engine = harness(call => (call.prompt.includes('You are the execution agent')
      ? { structured: executionResult }
      : { structured: verificationResult(taskFromPrompt(call.prompt)) }))
    const session = createSession('sess-progress' as never)
    const outcome = await runWorkflow({
      ctx: engine.ctx as never,
      config: config(),
      state: createActiveState(),
      logger: loggerWith([]),
      agent: { session } as never,
      objective: 'Ship the verified result',
      callerTasks: [taskA],
      failureMode: 'report',
    })
    expect(outcome.ok).toBe(true)

    const events = progressEvents(session)
    expect(events.map(event => event.type)).toEqual([
      PROGRESS_RUN_START,
      PROGRESS_AGENT_START, PROGRESS_AGENT_END,
      PROGRESS_AGENT_START, PROGRESS_AGENT_END,
      PROGRESS_RUN_END,
    ])
    expect(events[0]!.data).toEqual({ runId: expect.any(String), name: '任务团队 · 1 个任务' })
    const node = foldLikeTheGui(events)
    expect(node?.name).toBe('任务团队 · 1 个任务')
    expect(node?.status).toBe('completed')
    expect(node?.members).toEqual([
      { seq: 1, label: expect.stringContaining('执行'), status: 'completed' },
      { seq: 2, label: expect.stringContaining('检查'), status: 'completed' },
    ])
    expect(events.at(-1)!.data).toMatchObject({ stopReason: 'completed' })
  })

  it('closes the node as cancelled when the caller cancels', async () => {
    const engine = harness(async call => {
      if (call.prompt.includes('You are the execution agent')) {
        await new Promise(resolve => setTimeout(resolve, 50))
        return { structured: executionResult }
      }
      return { structured: verificationResult(taskFromPrompt(call.prompt)) }
    })
    const session = createSession('sess-progress-cancel' as never)
    const controller = new AbortController()
    const pending = runWorkflow({
      ctx: engine.ctx as never,
      config: config(),
      state: createActiveState(),
      logger: loggerWith([]),
      agent: { session } as never,
      objective: 'Ship the verified result',
      callerTasks: [taskA],
      failureMode: 'report',
      signals: [controller.signal],
    })
    const deadline = Date.now() + 10_000
    while (engine.children.length === 0 && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 5))
    }
    controller.abort()
    const outcome = await pending
    expect(outcome.cause).toBe('cancelled')
    const events = progressEvents(session)
    expect(events[0]!.type).toBe(PROGRESS_RUN_START)
    expect(events.at(-1)).toMatchObject({ type: PROGRESS_RUN_END, data: { stopReason: 'cancelled' } })
    expect(foldLikeTheGui(events)?.status).toBe('cancelled')
  })

  it('records which summary draft the run shipped, and nothing when no draft passed', async () => {
    const writing = harness(call => {
      if (call.prompt.includes('You are the execution agent')) return { structured: executionResult }
      if (call.prompt.includes('DATA:')) return { structured: { summary: '任务 a 已完成，证据已核验。' } }
      return { structured: verificationResult(taskFromPrompt(call.prompt)) }
    })
    const session = createSession('sess-progress-final' as never)
    const outcome = await runWorkflow({
      ctx: writing.ctx as never,
      config: resolveConfig({ maxConcurrency: 1, maxTasks: 6, roles: { synthesizer: [{ model: 'writer' }] } }),
      state: createActiveState(),
      logger: loggerWith([]),
      agent: { session } as never,
      objective: 'Ship the verified result',
      callerTasks: [taskA],
      failureMode: 'report',
    })
    expect(outcome.ok).toBe(true)
    expect(outcome.report.synthesis.review).toBe('check=pass verify=pass drafts=1')
    const records = session.ownEvents() as unknown as { type: string, data: unknown }[]
    const finals = records
      .filter(event => event.type === PROGRESS_SUMMARY_FINAL)
      .map(event => event.data as Record<string, unknown>)
    expect(finals).toEqual([{ runId: expect.any(String), draft: 1 }])

    const silent = harness(call => (call.prompt.includes('You are the execution agent')
      ? { structured: executionResult }
      : { structured: verificationResult(taskFromPrompt(call.prompt)) }))
    const quiet = createSession('sess-progress-final-none' as never)
    const none = await runWorkflow({
      ctx: silent.ctx as never,
      config: config(),
      state: createActiveState(),
      logger: loggerWith([]),
      agent: { session: quiet } as never,
      objective: 'Ship the verified result',
      callerTasks: [taskA],
      failureMode: 'report',
    })
    expect(none.ok).toBe(true)
    const quietRecords = quiet.ownEvents() as unknown as { type: string }[]
    expect(quietRecords.some(event => event.type === PROGRESS_SUMMARY_FINAL)).toBe(false)
  })

  it('leaves the workflow intact when the session refuses every progress append', async () => {
    const engine = harness(call => (call.prompt.includes('You are the execution agent')
      ? { structured: executionResult }
      : { structured: verificationResult(taskFromPrompt(call.prompt)) }))
    const real = createSession('sess-progress-refusing' as never)
    const refusing = new Proxy(real, {
      get(target, property) {
        if (property === 'publicationEntry') {
          return (): unknown => { throw new Error('this session is closed to run events') }
        }
        const value = Reflect.get(target, property, target)
        return typeof value === 'function' ? value.bind(target) : value
      },
    })
    const warnings: string[] = []
    const outcome = await runWorkflow({
      ctx: engine.ctx as never,
      config: config(),
      state: createActiveState(),
      logger: loggerWith(warnings),
      agent: { session: refusing } as never,
      objective: 'Ship the verified result',
      callerTasks: [taskA],
      failureMode: 'report',
    })
    expect(outcome.ok).toBe(true)
    expect(outcome.report.status).toBe('completed')
    expect(progressEvents(real)).toEqual([])
    expect(warnings.some(warning => warning.includes('progress record dropped'))).toBe(true)
  })

  it('always writes progress (showProgress fixed on, T4), and still runs the workflow', async () => {
    const engine = harness(call => (call.prompt.includes('You are the execution agent')
      ? { structured: executionResult }
      : { structured: verificationResult(taskFromPrompt(call.prompt)) }))
    const session = createSession('sess-progress-off' as never)
    const outcome = await runWorkflow({
      ctx: engine.ctx as never,
      config: resolveConfig({ maxConcurrency: 1, maxTasks: 6}),
      state: createActiveState(),
      logger: loggerWith([]),
      agent: { session } as never,
      objective: 'Ship the verified result',
      callerTasks: [taskA],
      failureMode: 'report',
    })
    expect(outcome.ok).toBe(true)
    expect(progressEvents(session).length).toBeGreaterThan(0)
    expect(engine.children.length).toBeGreaterThan(0)
  })
})
