import { describe, expect, it } from 'vitest'
import { resolveConfig } from '../src/config.js'
import { assertWorkflowReport } from '../src/report.js'
import { buildWorkflowRequest, maxTotalAgentsFor, routeBudgetFor, WORKFLOW_SCRIPT } from '../src/script.js'
import {
  CHILD_CAUSE_UNKNOWN,
  CHILD_OUTCOME_LIMIT,
  childFailureClass,
  classifyChildFailureText,
  createChildOutcomeLog,
  reclassifyNullCollapses,
  type ChildOutcome,
} from '../src/child-outcomes.js'
import { activationFacts, childOutcomeCause, childOutcomeLog, teamWorkflowEngine } from '../src/team-engine.js'
import type { RoleName, WorkflowReport } from '../src/types.js'
import { createEngineHarness, type ChildAnswer, type ChildCall } from './engine-harness.js'
import { execution, task, verification } from './fixtures.js'
import { roleOf, taskFromPrompt } from './helpers.js'


function headOf(prompt: string): string {
  const cut = prompt.indexOf('\n')
  const line = (cut === -1 ? prompt : prompt.slice(0, cut)).trim()
  return line.split('·')[0]!.trim()
}

function roleOfCall(call: ChildCall): RoleName | undefined {
  return roleOf(headOf(call.prompt))
}

type Seed =
  | 'prose-only'
  | 'timeout'
  | 'forbidden'
  | 'cancelled'
  | 'session-refusal'
  | 'session-attempt-only'
  | 'dead-unknown'

function seedAnswer(seed: Seed) {
  const answer: Record<Seed, ChildAnswer> = {
    'prose-only': {
      output: [{ type: 'text', text: 'I did the work, but I never called the submit tool.' }],
      stopReason: 'completed',
    },
    timeout: {
      output: [{ type: 'text', text: '' }],
      stopReason: 'error',
      diagnostic: 'the child run timed out: its 1200000 ms stall budget expired',
    },
    forbidden: {
      output: [{ type: 'text', text: '' }],
      stopReason: 'error',
      diagnostic: '403 Forbidden: this api key is not authorized to use model w1',
    },
    cancelled: {
      output: [{ type: 'text', text: '' }],
      stopReason: 'aborted',
      diagnostic: 'the run was cancelled while this child was working',
    },
    'session-refusal': {
      output: [{ type: 'text', text: '' }],
      stopReason: 'error',
      sessionFailure: {
        message: '401: {"message":"virtual key is required. Provide a virtual key via the x-bf-vk header."}',
        code: 'AUTH',
        status: 401,
      },
    },
    'session-attempt-only': {
      output: [{ type: 'text', text: '' }],
      stopReason: 'error',
      sessionFailure: {
        message: '401: {"message":"virtual key is required."}',
        code: 'AUTH',
        shape: 'attempt-only',
      },
    },
    'dead-unknown': {
      output: [{ type: 'text', text: '' }],
      stopReason: 'error',
    },
  }
  return answer[seed]
}

function config(): ReturnType<typeof resolveConfig> {
  return resolveConfig({ maxConcurrency: 1, maxTasks: 4, roles: { worker: [{ model: 'w1' }] } })
}

interface SeedRun {
  report: ReturnType<typeof assertWorkflowReport>
  calls: ChildCall[]
  rewritten: number
  outcomes: number
}

async function runSeed(seed: Seed): Promise<SeedRun> {
  const cfg = config()
  const objective = 'Ship the verified result'
  const tasks = [task('a')]
  const answer = (call: ChildCall): ChildAnswer => {
    const role = roleOfCall(call)
    if (role === 'worker') return seedAnswer(seed)
    if (role === 'verifier') return { structured: verification(taskFromPrompt(call.prompt)) }
    if (role === 'synthesizer') return { structured: { summary: 'ok' } }
    return { structured: execution('done') }
  }
  const harness = createEngineHarness(answer)
  try {
    const request = buildWorkflowRequest(objective, tasks, cfg)
    const outcomes = childOutcomeLog(harness.ctx as never)
    const engine = teamWorkflowEngine(harness.ctx as never, { warn() {} })
    const mark = outcomes.mark()
    const run = engine.start({
      script: WORKFLOW_SCRIPT,
      meta: { name: '任务团队', description: 'null-collapse run' },
      args: request.args,
      parent: { session: { header: {}, id: 'null-collapse-parent' } } as never,
      maxTotalAgents: maxTotalAgentsFor(tasks.length, cfg.maxRetries, routeBudgetFor(cfg)),
    })
    const result = await run.result
    await run.dispose()
    expect(result.stopReason).toBe('completed')
    const recorded = outcomes.since(mark)
    const report = assertWorkflowReport(result.value, objective, cfg)
    const rewritten = reclassifyNullCollapses(report, recorded)
    return { report, calls: harness.children, rewritten, outcomes: recorded.length }
  } finally {
    await harness.dispose()
  }
}

function resubmits(calls: ChildCall[]): ChildCall[] {
  return calls.filter(call => roleOfCall(call) === 'worker' && call.prompt.includes('Do NOT redo work'))
}

describe('the engine seam records what each child settled as', () => {
  it('captures the stop reason and the diagnostic of a cancelled child', () => {
    return runSeed('cancelled').then(({ outcomes, rewritten }) => {
      expect(outcomes).toBeGreaterThan(0)
      expect(rewritten).toBeGreaterThan(0)
    })
  })

  it('reads the role, the attempt and the route out of the flat spec', async () => {
    const cfg = config()
    const harness = createEngineHarness(call => roleOfCall(call) === 'worker'
      ? { output: [{ type: 'text' as const, text: '' }], stopReason: 'error', diagnostic: 'the child run timed out after 1200000 ms' }
      : { structured: execution('done') })
    try {
      const request = buildWorkflowRequest('Ship the verified result', [task('a')], cfg)
      const outcomes = childOutcomeLog(harness.ctx as never)
      const engine = teamWorkflowEngine(harness.ctx as never, { warn() {} })
      const mark = outcomes.mark()
      const run = engine.start({
        script: WORKFLOW_SCRIPT,
        meta: { name: '任务团队', description: 'flat spec' },
        args: request.args,
        parent: { session: { header: {}, id: 'flat-spec-parent' } } as never,
        maxTotalAgents: maxTotalAgentsFor(1, cfg.maxRetries, routeBudgetFor(cfg)),
      })
      await run.result
      await run.dispose()
      const worker = outcomes.since(mark).find(entry => entry.role === 'worker')
      expect(worker, 'the seam recorded no worker outcome, so the title was not read').toBeDefined()
      expect(worker!.attempt).toBe(1)
      expect(worker!.route).toBe('w1')
      expect(worker!.stopReason).toBe('error')
      expect(String(worker!.diagnostic)).toContain('timed out')
    } finally {
      await harness.dispose()
    }
  })

  it('reads the title and the route out of the flat spec', () => {
    const facts = activationFacts({
      label: 'engine label',
      prompt: [{ type: 'text', text: '执行 · Task a\nbody of the prompt' }],
      agentOptions: { provider: 'bifrost', model: 'w1' },
    })
    expect(facts.title).toBe('执行 · Task a')
    expect(facts.route).toBe('bifrost/w1')
  })

  it('falls back to the route label the engine uses when nothing was asked for', () => {
    expect(activationFacts({ label: 'x', prompt: [{ type: 'text', text: '执行 · a' }] }).route).toBe('inherit')
    expect(activationFacts({ label: 'x', prompt: [] }).route).toBe('inherit')
  })

  it('captures nothing to repair when every child finishes cleanly', async () => {    const cfg = config()
    const objective = 'Ship the verified result'
    const harness = createEngineHarness(call => {
      const role = roleOfCall(call)
      if (role === 'worker') return { structured: execution('done') }
      if (role === 'verifier') return { structured: verification(taskFromPrompt(call.prompt)) }
      return { structured: execution('done') }
    })
    try {
      const request = buildWorkflowRequest(objective, [task('a')], cfg)
      const outcomes = childOutcomeLog(harness.ctx as never)
      const engine = teamWorkflowEngine(harness.ctx as never, { warn() {} })
      const mark = outcomes.mark()
      const run = engine.start({
        script: WORKFLOW_SCRIPT,
        meta: { name: '任务团队', description: 'clean run' },
        args: request.args,
        parent: { session: { header: {}, id: 'null-collapse-parent' } } as never,
        maxTotalAgents: maxTotalAgentsFor(1, cfg.maxRetries, routeBudgetFor(cfg)),
      })
      const result = await run.result
      await run.dispose()
      expect(result.stopReason).toBe('completed')
      const report = assertWorkflowReport(result.value, objective, cfg)
      expect(report.status).toBe('completed')
      expect(reclassifyNullCollapses(report, outcomes.since(mark))).toBe(0)
      expect(report.routes.filter(entry => entry.failureClass !== undefined)).toEqual([])
    } finally {
      await harness.dispose()
    }
  })
})

describe('a child that died is not reported as a format error', () => {
  it('keeps format-error for a child that finished without submitting, and still resubmits', async () => {
    const { report, calls, rewritten } = await runSeed('prose-only')
    const attempt = report.tasks[0]?.attempts[0]
    expect(attempt?.failure?.class).toBe('format-error')
    expect(attempt?.failure?.reason).toContain('no valid structured result')
    expect(rewritten).toBe(0)
    expect(resubmits(calls).length).toBeGreaterThan(0)
  })

  it('reports a timed-out child as a timeout, not a format error', async () => {
    const { report, rewritten } = await runSeed('timeout')
    expect(rewritten).toBe(0)
    const attempt = report.tasks[0]?.attempts[0]
    expect(attempt?.failure?.class).toBe('timeout')
    expect(attempt?.failure?.category).toBe('infrastructure')
    expect(attempt?.failure?.reason).not.toContain('no valid structured result')
    expect(report.routes.filter(entry => entry.failureClass === 'format-error')).toEqual([])
  })

  it('reports a 403 child as model-unavailable, not a re-sendable format error', async () => {
    const { report, calls, rewritten } = await runSeed('forbidden')
    expect(rewritten).toBe(0)
    const attempt = report.tasks[0]?.attempts[0]
    expect(attempt?.failure?.class).toBe('model-unavailable')
    expect(attempt?.failure?.category).toBe('infrastructure')
    expect(attempt?.failure?.reason).not.toContain('no valid structured result')
    expect(report.routes.filter(entry => entry.failureClass === 'format-error')).toEqual([])
    expect(report.routes.some(entry => entry.failureClass === 'model-unavailable')).toBe(true)
    expect(resubmits(calls)).toHaveLength(0)
  })

  it('names the provider failure the child session recorded, with no diagnostic on the result', async () => {
    const { report, rewritten } = await runSeed('session-refusal')
    expect(rewritten).toBe(0)
    const failure = report.tasks[0]?.attempts[0]?.failure
    expect(failure?.class).toBe('model-unavailable')
    expect(failure?.category).toBe('infrastructure')
    expect(failure?.reason).toContain('virtual key is required')
    expect(failure?.reason).not.toContain('no valid structured result')
    expect(report.routes.filter(entry => entry.failureClass === 'format-error')).toEqual([])
  })

  it('reads the failure out of the attempt when the child died before its turn closed', async () => {
    const { report } = await runSeed('session-attempt-only')
    const failure = report.tasks[0]?.attempts[0]?.failure
    expect(failure?.class).toBe('model-unavailable')
    expect(failure?.reason).toContain('virtual key is required')
  })

  it('says the cause is unknown instead of inventing a missing form', async () => {
    const { report, rewritten } = await runSeed('dead-unknown')
    expect(rewritten).toBeGreaterThan(0)
    const failure = report.tasks[0]?.attempts[0]?.failure
    expect(failure?.class).toBe('unknown')
    expect(failure?.reason).toContain(CHILD_CAUSE_UNKNOWN)
    expect(failure?.reason).not.toContain('no valid structured result')
    expect(report.incomplete[0]?.reason).not.toContain('no valid structured result')
  })

  it('reports a cancelled child as cancelled', async () => {
    const { report, rewritten } = await runSeed('cancelled')
    expect(rewritten).toBeGreaterThan(0)
    expect(report.tasks[0]?.attempts[0]?.failure?.class).toBe('cancelled')
    expect(report.tasks[0]?.attempts[0]?.failure?.category).toBe('cancelled')
  })
})

describe('the seeded death reaches the report with its own words', () => {
  it('names the cause instead of the missing form', async () => {
    const { report } = await runSeed('forbidden')
    const reason = report.tasks[0]?.attempts[0]?.failure?.reason ?? ''
    expect(reason).toMatch(/403|not authorized|refused/i)
  })
})

function guestClassifier(): (value: unknown) => string {
  const start = WORKFLOW_SCRIPT.indexOf('function classifyFailureText(')
  expect(start).toBeGreaterThan(-1)
  const end = WORKFLOW_SCRIPT.indexOf('\n}\n', start)
  expect(end).toBeGreaterThan(start)
  const source = WORKFLOW_SCRIPT.slice(start, end + 2)
  // eslint-disable-next-line no-new-func -- the script itself is evaluated the same way.
  return new Function(`${source}\nreturn classifyFailureText`)() as (value: unknown) => string
}

describe('the host failure table mirrors the script team table', () => {
  const messages = [
    '429 Too Many Requests',
    'rate limited by the provider',
    'resource_exhausted',
    '503 Service Unavailable',
    '502 bad gateway',
    'overloaded',
    'ECONNRESET from the socket',
    'network error while fetching',
    'connection refused',
    'child run timed out after 1200000 ms',
    'deadline exceeded',
    'model gpt-x not found',
    'no adapter for that provider',
    '403 Forbidden: this api key is not authorized',
    '401 Unauthorized',
    'invalid api key',
    'permission denied for this model',
    'structured_output missing',
    "Expected ',' or '}' after property value in JSON",
    'the child returned prose and never submitted',
    '',
  ]

  it('agrees with the generated script on every message', () => {
    const guest = guestClassifier()
    for (const message of messages) {
      expect(classifyChildFailureText(message), message).toBe(guest(message))
    }
  })

  it('files a credential refusal as model-unavailable on both sides', () => {
    expect(classifyChildFailureText('403 Forbidden')).toBe('model-unavailable')
    expect(guestClassifier()('403 Forbidden')).toBe('model-unavailable')
  })

  it('reads the engine vocabulary the way the child meant it', () => {
    expect(childFailureClass({ stopReason: 'completed' })).toBe('format-error')
    expect(childFailureClass({ stopReason: 'aborted' })).toBe('cancelled')
    expect(childFailureClass({ stopReason: 'error', diagnostic: 'child run timed out' })).toBe('timeout')
    expect(childFailureClass({ stopReason: 'error', diagnostic: '403 Forbidden' })).toBe('model-unavailable')
    expect(childFailureClass({ stopReason: 'error' })).toBe('unknown')
    expect(childFailureClass({ stopReason: 'max-tokens' })).toBe('unknown')
    expect(childFailureClass({ stopReason: 'rejected', diagnostic: 'fetch failed' })).toBe('connection')
  })
})

describe('reclassifyNullCollapses', () => {
  const COLLAPSE = 'worker returned no valid structured result (structured output missing or unparsable)'

  function reportFixture(): WorkflowReport {
    const composite = `worker failed on every route: [format-error] ${COLLAPSE}`
    return {
      schemaVersion: 'dsh-workflow/v1',
      status: 'failed',
      objective: 'Ship it',
      plan: { source: 'caller', tasks: [], failure: null },
      tasks: [{
        id: 'a',
        title: 'Task a',
        objective: 'Do a',
        expectedOutput: 'A',
        acceptanceCriteria: ['a works'],
        context: '',
        constraints: [],
        writesPaths: null,
        status: 'failed',
        attempts: [{
          attempt: 1,
          execution: null,
          verification: null,
          passed: false,
          failure: { class: 'format-error', reason: COLLAPSE, category: 'infrastructure' },
          error: composite,
        }],
        error: composite,
      }],
      confirmed: [],
      incomplete: [{ taskId: 'a', reason: composite, category: 'infrastructure' }],
      errors: [{ phase: 'Attempt 1', message: `a: ${composite}`, category: 'infrastructure' }],
      uncertainties: [],
      routes: [{ role: 'worker', chainIndex: 0, route: 'inherit', attempt: 1, outcome: 'failed', failureClass: 'format-error', reason: COLLAPSE }],
      routing: { planner: [], worker: ['inherit'], verifier: [], supervisor: [], synthesizer: [] },
      synthesis: { mode: 'deterministic' },
      limits: { maxConcurrency: 1, maxRetries: 1, maxTasks: 4, maxTotalAgents: 10 },
    }
  }

  function outcome(overrides: Partial<ChildOutcome> = {}): ChildOutcome {
    return { seq: 1, role: 'worker', attempt: 1, stopReason: 'error', diagnostic: 'child run timed out', ...overrides }
  }

  it('rewrites the row, its prose and its category together', () => {
    const report = reportFixture()
    expect(reclassifyNullCollapses(report, [outcome()])).toBe(2)
    expect(report.tasks[0]!.attempts[0]!.failure).toMatchObject({ class: 'timeout', category: 'infrastructure' })
    expect(report.tasks[0]!.attempts[0]!.failure!.reason).toContain('the child run timed out')
    expect(report.routes[0]!.failureClass).toBe('timeout')
    expect(report.incomplete[0]!.reason).toContain('[timeout]')
    expect(report.incomplete[0]!.reason).not.toContain('no valid structured result')
    expect(report.errors[0]!.message).toContain('[timeout]')
    expect(report.tasks[0]!.error).toContain('[timeout]')
  })

  it("rebuilds the answer's report-notes bullet by task id when its wording drifted", () => {
    const report = reportFixture()
    report.synthesis = {
      mode: 'model',
      summary: [
        '答案：这次没做成。',
        '',
        '报告附注（以下为报告事实，摘要不改写）：',
        '仍未完成（来自报告）：',
        '- 任务 a：worker failed on every worker returned an invalid result',
        '下一步：把没做成的部分单独再发一次。',
      ].join('\n'),
    }
    expect(reclassifyNullCollapses(report, [outcome()])).toBe(2)
    const summary = report.synthesis.summary ?? ''
    expect(summary).not.toContain('invalid result')
    expect(summary).toContain('- 任务 a：')
    expect(summary).toContain('the child run timed out')
    expect(summary.startsWith('答案：这次没做成。')).toBe(true)
    expect(summary.endsWith('下一步：把没做成的部分单独再发一次。')).toBe(true)
  })

  it('rebuilds the English report-notes block the same way', () => {
    const report = reportFixture()
    report.synthesis = {
      mode: 'model',
      summary: [
        'Answer: it did not finish.',
        'Report notes (facts from the report, not rewritten):',
        'Still incomplete (from the report):',
        '- task a: the worker produced an unreadable answer',
      ].join('\n'),
    }
    expect(reclassifyNullCollapses(report, [outcome()])).toBe(2)
    const summary = report.synthesis.summary ?? ''
    expect(summary).not.toContain('unreadable answer')
    expect(summary).toContain('- task a: worker call produced no result: the child run timed out')
  })

  it('leaves the answer untouched when no row was repaired', () => {
    const report = reportFixture()
    const summary = 'Answer.\nStill incomplete (from the report):\n- task a: whatever the script wrote'
    report.synthesis = { mode: 'model', summary }
    expect(reclassifyNullCollapses(report, [])).toBe(0)
    expect(report.synthesis.summary).toBe(summary)
  })

  it('declines when the children of one role died of different causes', () => {
    const report = reportFixture()
    const rewritten = reclassifyNullCollapses(report, [
      outcome({ seq: 1, diagnostic: 'child run timed out' }),
      outcome({ seq: 2, diagnostic: '403 Forbidden' }),
    ])
    expect(rewritten).toBe(0)
    expect(report.tasks[0]!.attempts[0]!.failure!.class).toBe('format-error')
  })

  it('declines while one child of that role really did finish without submitting', () => {
    const report = reportFixture()
    const rewritten = reclassifyNullCollapses(report, [
      outcome({ seq: 1, diagnostic: '403 Forbidden' }),
      { seq: 2, role: 'worker', attempt: 1, stopReason: 'completed' },
    ])
    expect(rewritten).toBe(0)
  })

  it('declines when the run recorded nothing for that role', () => {
    const report = reportFixture()
    expect(reclassifyNullCollapses(report, [])).toBe(0)
    expect(reclassifyNullCollapses(report, [outcome({ role: 'verifier' })])).toBe(0)
  })

  it('repairs a planner failure the same way', () => {
    const report = reportFixture()
    report.plan.failure = { class: 'format-error', reason: 'planner returned no valid structured result', category: 'infrastructure' }
    report.plan.error = 'planner returned no valid structured result'
    const rewritten = reclassifyNullCollapses(report, [
      outcome({ role: 'planner', stopReason: 'aborted', diagnostic: 'the run was cancelled' }),
    ])
    expect(rewritten).toBe(1)
    expect(report.plan.failure.class).toBe('cancelled')
    expect(report.plan.failure.category).toBe('cancelled')
    expect(report.plan.error).toContain('the child run was cancelled')
  })
})

describe('the child-outcome log', () => {
  it('answers since() from a mark and of() by child id', () => {
    const log = createChildOutcomeLog()
    log.add({ childId: 'c1', role: 'worker', attempt: 1, stopReason: 'completed' })
    const mark = log.mark()
    log.add({ childId: 'c2', role: 'worker', attempt: 1, stopReason: 'error', diagnostic: '403 Forbidden' })
    const since = log.since(mark)
    expect(since).toHaveLength(1)
    expect(since[0]!.childId).toBe('c2')
    expect(log.of('c1')!.stopReason).toBe('completed')
    expect(log.of('nope')).toBeUndefined()
  })

  it('stays bounded and keeps since() honest after eviction', () => {
    const log = createChildOutcomeLog()
    const before = log.mark()
    for (let index = 0; index < CHILD_OUTCOME_LIMIT + 20; index += 1) {
      log.add({ childId: `c${index}`, stopReason: 'completed' })
    }
    expect(log.since(before)).toHaveLength(CHILD_OUTCOME_LIMIT)
    expect(log.of('c0')).toBeUndefined()
    expect(log.of(`c${CHILD_OUTCOME_LIMIT + 19}`)).toBeDefined()
  })

  it('names a child cause for the memory archive, or nothing when unobserved', () => {
    const log = createChildOutcomeLog()
    log.add({ childId: 'c9', stopReason: 'error', diagnostic: '403 Forbidden' })
    expect(childOutcomeCause(log, 'c9')).toContain('403 Forbidden')
    expect(childOutcomeCause(log, 'missing')).toBeUndefined()
    expect(childOutcomeCause(log, undefined)).toBeUndefined()
  })
})

describe("the memory archive names the cause, not just the empty transcript", () => {
  it('appends the child terminal state to the fallback summary', async () => {
    const { mkdtemp } = await import('node:fs/promises')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const { createMemoryArchiver } = await import('../src/memory/recorder.js')
    const { readArchive } = await import('../src/memory/archive.js')
    const dir = await mkdtemp(join(tmpdir(), 'workflow-null-collapse-'))
    const ctx = { sessions: undefined, get: () => undefined }
    const archiver = createMemoryArchiver({
      ctx: ctx as never,
      logger: { warn: () => {} },
      dir,
      childCause: childId => (childId === 'child-7' ? 'the child run timed out (1200000 ms stall budget)' : undefined),
    })
    try {
      archiver.adopt('run-9', 'null-collapse')
      archiver.agentStart('run-9', { seq: 1, label: '执行', childId: 'child-7' })
      archiver.agentEnd('run-9', { seq: 1, outcome: 'failed' })
      archiver.agentStart('run-9', { seq: 2, label: '检查', childId: 'child-8' })
      archiver.agentEnd('run-9', { seq: 2, outcome: 'failed' })
      const stored = readArchive({ dir })
      const withCause = stored.find(item => item.id === 'run:run-9:agent:1')
      const withoutCause = stored.find(item => item.id === 'run:run-9:agent:2')
      expect(withCause?.summary).toContain('the child run timed out')
      expect(withoutCause?.summary).toContain('its child session was not reachable')
      expect(withoutCause?.summary).not.toContain('the child run timed out')
    } finally {
      await rmDir(dir)
    }
  })
})

async function rmDir(dir: string): Promise<void> {
  const { rm } = await import('node:fs/promises')
  await rm(dir, { recursive: true, force: true })
}
