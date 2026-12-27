import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_TIMEOUT_MS,
  FIXED_TIMEOUT_MS,
  MAX_TIMER_DELAY_MS,
  resolveConfig,
} from '../src/config.js'
import type { ResolvedConfig } from '../src/types.js'
import { apply } from '../src/index.js'
import { assertWorkflowReport, renderReport } from '../src/report.js'
import { buildWorkflowRequest, maxTotalAgentsFor, routeBudgetFor } from '../src/script.js'
import type { WorkflowStartRequest } from '../src/workflow-engine.js'
import { callerTask, task } from './fixtures.js'


class HangingRun {
  readonly id = 'run-timeout'
  readonly meta: WorkflowStartRequest['meta']
  readonly cancel = vi.fn((_reason?: string) => {
    this.settle({ value: null, stopReason: 'cancelled', agentsStarted: 0 })
  })
  readonly dispose = vi.fn(async () => {})
  readonly result: Promise<{ value: unknown; stopReason: string; agentsStarted: number }>
  private settle!: (value: { value: unknown; stopReason: string; agentsStarted: number }) => void

  constructor(request: WorkflowStartRequest) {
    this.meta = request.meta
    this.result = new Promise(resolve => { this.settle = resolve })
  }
}

class HangingEngine {
  readonly startCalls: WorkflowStartRequest[] = []
  readonly runs: HangingRun[] = []

  async start(request: WorkflowStartRequest): Promise<HangingRun> {
    const run = new HangingRun(request)
    this.startCalls.push(request)
    this.runs.push(run)
    request.signal?.addEventListener('abort', () => { run.cancel('signal aborted') }, { once: true })
    return run
  }
}

interface ExecutableTool {
  name: string
  timeoutMs?: number
  execute(args: Record<string, unknown>, exec: Record<string, unknown>): Promise<unknown>
  output: { render(args: unknown, value: unknown): { type: string; text: string }[] }
}

class FakeContext {
  readonly effects: (() => Promise<void> | void)[] = []
  readonly toolsByName = new Map<string, ExecutableTool>()
  get tool(): ExecutableTool | undefined { return this.toolsByName.get('dsh_workflow') }
  get status(): ExecutableTool | undefined { return this.toolsByName.get('dsh_workflow_status') }
  readonly engine = new HangingEngine()
  readonly tools = {
    register: (tool: ExecutableTool) => {
      this.toolsByName.set(tool.name, tool)
      return () => { if (this.toolsByName.get(tool.name) === tool) this.toolsByName.delete(tool.name) }
    },
  }

  readonly systemPrompt = {
    section: () => () => {},
    getSectionOrder: () => 2600,
  }

  readonly logger = () => ({ warn: () => {} })
  readonly workflowEngine = this.engine

  readonly on = (): (() => void) => () => {}

  effect(installer: () => () => Promise<void> | void): () => Promise<void> | void {
    const disposer = installer()
    this.effects.push(disposer)
    return disposer
  }

  async dispose(): Promise<void> {
    for (const disposer of this.effects.splice(0).reverse()) await disposer()
  }
}

function exec(signal = new AbortController().signal, delegationDepth = 0): Record<string, unknown> {
  return {
    agent: { session: { header: { delegationDepth } } },
    signal,
    callId: 'call',
    rootCallId: 'call',
    name: 'dsh_workflow',
    token: {},
  }
}

afterEach(() => {
  vi.useRealTimers()
})

interface RunView {
  runId: string
  status: string
  report?: {
    status: string
    limits: { timeoutMs?: number }
    errors: { phase: string; message: string; category: string }[]
  }
}

const readRun = async (ctx: FakeContext, runId: string): Promise<RunView> =>
  await ctx.status!.execute({ run_id: runId }, exec()) as unknown as RunView

async function settledRun(ctx: FakeContext, runId: string): Promise<RunView> {
  let view = await readRun(ctx, runId)
  await vi.waitFor(async () => {
    view = await readRun(ctx, runId)
    if (view.status === 'running') throw new Error('run is still running')
  }, { timeout: 10_000 })
  return view
}

describe('timeoutMs default and validation (v0.11.0 contract)', () => {
  it('defaults to unlimited (0) and aliases the historical FIXED_TIMEOUT_MS name', () => {
    expect(resolveConfig({}).timeoutMs).toBe(0)
    expect(DEFAULT_TIMEOUT_MS).toBe(0)
    expect(FIXED_TIMEOUT_MS).toBe(DEFAULT_TIMEOUT_MS)
  })

  it('rejects illegal values with a reason naming timeoutMs (4 cases)', () => {
    const bad: Array<{ value: unknown; label: string }> = [
      { value: -1, label: 'negative' },
      { value: 1.5, label: 'fraction' },
      { value: Number.NaN, label: 'NaN' },
      { value: 'x', label: 'non-number' },
    ]
    for (const { value, label } of bad) {
      expect(() => resolveConfig({ timeoutMs: value } as never), label)
        .toThrow(/timeoutMs must be a non-negative integer/)
    }
  })

  it('accepts the boundary values a caller may actually configure', () => {
    expect(resolveConfig({ timeoutMs: 0 }).timeoutMs).toBe(0)
    expect(resolveConfig({ timeoutMs: 1 }).timeoutMs).toBe(1)
    expect(resolveConfig({ timeoutMs: 120_000 }).timeoutMs).toBe(120_000)
    expect(resolveConfig({ timeoutMs: MAX_TIMER_DELAY_MS }).timeoutMs).toBe(MAX_TIMER_DELAY_MS)
    expect(resolveConfig({ timeoutMs: Number.MAX_SAFE_INTEGER }).timeoutMs).toBe(Number.MAX_SAFE_INTEGER)
  })
})

describe('timeoutMs deadline behaviour (fake timers, hanging engine)', () => {
  it('fires a configured 3600000 ms deadline with a Timeout report naming the bound', async () => {
    vi.useFakeTimers()
    const ctx = new FakeContext()
    apply(ctx as never, { timeoutMs: 3_600_000 })
    const started = await ctx.tool!.execute({ objective: 'hangs with the configured deadline' }, exec()) as { runId: string }
    await vi.waitFor(() => expect(ctx.engine.startCalls).toHaveLength(1))
    await vi.advanceTimersByTimeAsync(3_600_000 + 1_000)
    const view = await settledRun(ctx, started.runId)
    expect(view.status).toBe('failed')
    expect(view.report?.errors[0]!.phase).toBe('Timeout')
    expect(view.report?.errors[0]!.category).toBe('infrastructure')
    expect(view.report?.errors[0]!.message).toContain('workflow exceeded the 3600000 ms deadline')
    expect(view.report?.limits.timeoutMs).toBe(3_600_000)
    expect(ctx.engine.runs[0]!.cancel).toHaveBeenCalled()
    await ctx.dispose()
  })

  it('fires a small configured deadline (120000 ms) with the same Timeout shape', async () => {
    vi.useFakeTimers()
    const ctx = new FakeContext()
    apply(ctx as never, { timeoutMs: 120_000 })
    const started = await ctx.tool!.execute({ objective: 'hangs with small deadline' }, exec()) as { runId: string }
    await vi.waitFor(() => expect(ctx.engine.startCalls).toHaveLength(1))
    await vi.advanceTimersByTimeAsync(121_000)
    const view = await settledRun(ctx, started.runId)
    expect(view.status).toBe('failed')
    expect(view.report?.errors[0]!.phase).toBe('Timeout')
    expect(view.report?.errors[0]!.category).toBe('infrastructure')
    expect(view.report?.errors[0]!.message).toContain('workflow exceeded the 120000 ms deadline')
    expect(view.report?.limits.timeoutMs).toBe(120_000)
    expect(ctx.engine.runs[0]!.cancel).toHaveBeenCalled()
    await ctx.dispose()
  })

  it('enforces a run deadline above Node timer ceiling without firing early', async () => {
    vi.useFakeTimers()
    const ctx = new FakeContext()
    const deadline = MAX_TIMER_DELAY_MS + 1_000
    apply(ctx as never, { timeoutMs: deadline })
    const started = await ctx.tool!.execute({ objective: 'hangs past the Node timer ceiling' }, exec()) as { runId: string }
    await vi.waitFor(() => expect(ctx.engine.startCalls).toHaveLength(1))

    await vi.advanceTimersByTimeAsync(MAX_TIMER_DELAY_MS)
    expect((await readRun(ctx, started.runId)).status).toBe('running')
    expect(ctx.engine.runs[0]!.cancel).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1_000)
    const view = await settledRun(ctx, started.runId)
    expect(view.status).toBe('failed')
    expect(view.report?.errors[0]!.phase).toBe('Timeout')
    expect(view.report?.errors[0]!.message).toContain(`workflow exceeded the ${deadline} ms deadline`)
    expect(ctx.engine.runs[0]!.cancel).toHaveBeenCalled()
    await ctx.dispose()
  })

  it('arms no timer at 0: advancing 24 h leaves the run live with no Timeout', async () => {
    vi.useFakeTimers()
    const ctx = new FakeContext()
    apply(ctx as never, { timeoutMs: 0 })
    const started = await ctx.tool!.execute({ objective: 'hangs with no deadline' }, exec()) as { runId: string }
    await vi.waitFor(() => expect(ctx.engine.startCalls).toHaveLength(1))
    await vi.advanceTimersByTimeAsync(24 * 3_600_000)
    expect((await readRun(ctx, started.runId)).status).toBe('running')
    expect(ctx.engine.runs[0]!.cancel).not.toHaveBeenCalled()
    await ctx.dispose()
    await expect(ctx.status!.execute({ run_id: started.runId }, exec())).rejects.toThrow(/no workflow run/)
  })

  it('does not turn a caller abort into a cancelled run: background work outlives the turn', async () => {
    const ctx = new FakeContext()
    apply(ctx as never, { timeoutMs: 0 })
    const controller = new AbortController()
    const started = await ctx.tool!.execute({ objective: 'cancel an unlimited run', tasks: [callerTask('a')] }, exec(controller.signal)) as { runId: string }
    await vi.waitFor(() => { if (ctx.engine.runs.length === 0) throw new Error('run did not start') })
    controller.abort()
    expect(ctx.engine.runs[0]!.cancel).not.toHaveBeenCalled()
    expect((await readRun(ctx, started.runId)).status).toBe('running')
    await ctx.dispose()
    expect(ctx.engine.runs[0]!.cancel).toHaveBeenCalled()
  })
})

describe('timeoutMs tool registration (defineTool field)', () => {
  it('omits timeoutMs on the registered tool when unlimited (0)', () => {
    const ctx = new FakeContext()
    apply(ctx as never, { timeoutMs: 0 })
    expect(ctx.tool?.name).toBe('dsh_workflow')
    expect(ctx.tool).not.toHaveProperty('timeoutMs')
  })

  it('omits timeoutMs on the registered tool when above the setTimeout ceiling', () => {
    const ctx = new FakeContext()
    apply(ctx as never, { timeoutMs: MAX_TIMER_DELAY_MS + 1 })
    expect(ctx.tool).not.toHaveProperty('timeoutMs')
  })

  it('carries no host tool deadline even when a run deadline is configured', () => {
    const ctx = new FakeContext()
    apply(ctx as never, { timeoutMs: 120_000 })
    expect((ctx.tool as { timeoutMs?: number }).timeoutMs).toBeUndefined()
    expect((ctx.status as { timeoutMs?: number }).timeoutMs).toBeUndefined()
  })
})

describe('timeoutMs report parity (args, limits, Deadline line)', () => {
  const OBJECTIVE = 'Ship the verified result'

  function executionResult(): Record<string, unknown> {
    return {
      summary: 'done',
      status: 'completed',
      deliverables: [{ description: 'file', locator: 'file:///tmp/out' }],
      evidence: [{ claim: 'implemented', source: 'src/index.ts' }],
      testsRun: [{ command: 'npm test', status: 'passed', detail: 'ok' }],
      filesChanged: ['src/index.ts'],
      uncertainties: [],
    }
  }

  function verificationResult(criteria: string[]): Record<string, unknown> {
    return {
      verdict: 'pass',
      criteria: criteria.map(criterion => ({ criterion, met: true, evidence: `verified ${criterion}` })),
      checkedEvidence: [{ kind: 'file', locator: 'file:///tmp/out', finding: 'observed' }],
      commandsRun: [{ command: 'npm test', status: 'passed', detail: 'ok' }],
      issues: [],
      confidence: 'high',
    }
  }

  function canonicalReport(config: ResolvedConfig, timeoutMs: number | undefined): Record<string, unknown> {
    const criteria = ['a works']
    return {
      schemaVersion: 'dsh-workflow/v1',
      status: 'completed',
      objective: OBJECTIVE,
      plan: {
        source: 'caller',
        tasks: [{ id: 'a', title: 'Task a', objective: 'Do a', expectedOutput: 'Output a', acceptanceCriteria: criteria, context: '', constraints: [] }],
        error: '',
      },
      tasks: [{
        id: 'a',
        title: 'Task a',
        objective: 'Do a',
        expectedOutput: 'Output a',
        acceptanceCriteria: criteria,
        context: '',
        constraints: [],
        status: 'verified',
        attempts: [{
          attempt: 1,
          execution: executionResult(),
          verification: verificationResult(criteria),
          passed: true,
          error: '',
        }],
        error: '',
      }],
      confirmed: [{ taskId: 'a', criterion: 'a works', evidence: 'verified a works' }],
      incomplete: [],
      errors: [],
      uncertainties: [],
      limits: {
        maxConcurrency: 1,
        maxRetries: 1,
        maxTasks: 10,
        maxTotalAgents: maxTotalAgentsFor(1, 1, routeBudgetFor(config)),
        ...timeoutMs === undefined ? {} : { timeoutMs },
      },
    }
  }

  it('records a configured 120000 in args, limits and the Deadline line', () => {
    const config = resolveConfig({ maxConcurrency: 1, timeoutMs: 120_000 })
    const request = buildWorkflowRequest(OBJECTIVE, [task('a')], config)
    expect((request.args as { timeoutMs: number }).timeoutMs).toBe(120_000)

    const validated = assertWorkflowReport(canonicalReport(config, 120_000), OBJECTIVE, config)
    expect(validated.limits.timeoutMs).toBe(120_000)
    expect(renderReport(validated, { showDiagnostics: true })).toContain('Deadline: 120000 ms per run')
  })

  it('omits limits and the Deadline line when unlimited (0)', () => {
    const config = resolveConfig({ maxConcurrency: 1, timeoutMs: 0 })
    const request = buildWorkflowRequest(OBJECTIVE, [task('a')], config)
    expect((request.args as { timeoutMs: number }).timeoutMs).toBe(0)

    const validated = assertWorkflowReport(canonicalReport(config, undefined), OBJECTIVE, config)
    expect(validated.limits.timeoutMs).toBeUndefined()
    expect(renderReport(validated, { showDiagnostics: true })).not.toContain('Deadline:')
  })
})
