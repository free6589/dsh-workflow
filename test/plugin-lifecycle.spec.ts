import { describe, expect, it, vi } from 'vitest'
import { apply } from '../src/index.js'
import type { WorkflowStartRequest } from '../src/workflow-engine.js'
import { callerTask, execution, task, verification } from './fixtures.js'
import {runWorkflowScript, roleOf, idOfPhase, attemptOf} from './helpers.js'

interface ExecutableTool {
  name: string
  execute(args: Record<string, unknown>, exec: Record<string, unknown>): Promise<unknown>
  output: { render(args: unknown, value: unknown): { type: string; text: string }[] }
  timeoutMs?: number
}

interface RunView {
  runId: string
  status: string
  objective: string
  report?: {
    status: string
    objective: string
    errors: { phase: string; message: string }[]
    tasks: { status: string }[]
  }
  error?: string
}

class FakeEngine {
  readonly startCalls: WorkflowStartRequest[] = []
  readonly runs: FakeRun[] = []
  autoRun = false
  startError: Error | undefined
  startGate: Promise<void> | undefined
  startGateError: Error | undefined

  async start(request: WorkflowStartRequest): Promise<FakeRun> {
    this.startCalls.push(request)
    if (this.startError) throw this.startError
    if (this.startGate) await this.startGate
    if (this.startGateError) throw this.startGateError
    const run = new FakeRun(request)
    this.runs.push(run)
    request.signal?.addEventListener('abort', () => { run.cancel('signal aborted') }, { once: true })
    if (this.autoRun) {
      const tasks = (request.args as { tasks?: ReturnType<typeof task>[] }).tasks ?? [task('a')]
      const result = await runWorkflowScript(request.script, request.args as Record<string, unknown>, async (_prompt, options) => {
        if (roleOf(options.label) === 'worker') return execution('work done')
        if (roleOf(options.label) === 'verifier') return verification(tasks[0]!)
        if (roleOf(options.label) === 'planner') return { tasks }
        throw new Error(`unexpected label ${options.label}`)
      })
      run.complete(result.report)
    }
    return run
  }
}

class FakeRun {
  readonly id = 'run-test'
  readonly meta: WorkflowStartRequest['meta']
  readonly cancel = vi.fn((_reason?: string) => {
    this.resolve({ value: null, stopReason: 'cancelled', agentsStarted: 0 })
  })
  readonly dispose = vi.fn(async () => {})
  readonly result: Promise<{ value: unknown; stopReason: string; agentsStarted: number }>
  private resolve!: (value: { value: unknown; stopReason: string; agentsStarted: number }) => void

  constructor(request: WorkflowStartRequest) {
    this.meta = request.meta
    this.result = new Promise(resolve => { this.resolve = resolve })
  }

  complete(value: unknown): void {
    this.resolve({ value, stopReason: 'completed', agentsStarted: 2 })
  }
}

class FakeContext {
  readonly effects: (() => Promise<void> | void)[] = []
  readonly warnings: string[] = []
  readonly toolsByName = new Map<string, ExecutableTool>()
  get tool(): ExecutableTool | undefined { return this.toolsByName.get('dsh_workflow') }
  get status(): ExecutableTool | undefined { return this.toolsByName.get('dsh_workflow_status') }
  promptSections: unknown[] = []
  readonly engine = new FakeEngine()
  readonly tools = {
    register: (tool: ExecutableTool) => {
      this.toolsByName.set(tool.name, tool)
      return () => { if (this.toolsByName.get(tool.name) === tool) this.toolsByName.delete(tool.name) }
    },
  }

  readonly systemPrompt = {
    section: (section: unknown) => { this.promptSections.push(section); return () => {} },
    getSectionOrder: () => 2600,
  }

  readonly logger = () => ({ warn: (message: string) => { this.warnings.push(message) } })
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

const readRun = async (ctx: FakeContext, runId: string): Promise<RunView> =>
  await ctx.status!.execute({ run_id: runId }, exec()) as unknown as RunView

async function settledRun(ctx: FakeContext, runId: string): Promise<RunView> {
  let view = await readRun(ctx, runId)
  await vi.waitFor(async () => {
    view = await readRun(ctx, runId)
    if (view.status === 'running') throw new Error('run is still running')
  }, { timeout: 5_000 })
  return view
}

describe('plugin lifecycle and tool boundary', () => {
  it('registers both tools and the prompt section, then runs through the workflow engine', async () => {
    const ctx = new FakeContext()
    ctx.engine.autoRun = true
    apply(ctx as never, { maxConcurrency: 2 })
    expect(ctx.tool?.name).toBe('dsh_workflow')
    expect(ctx.status?.name).toBe('dsh_workflow_status')
    expect(ctx.promptSections).toHaveLength(2)
    const started = await ctx.tool!.execute({
      objective: 'do the thing',
      tasks: [callerTask('a')],
    }, exec()) as { runId: string; status: string }
    expect(started.status).toBe('running')
    expect(started.runId).toMatch(/^workflow_/)
    const immediate = ctx.tool!.output.render({}, started)
    expect(immediate[0]!.text).toContain(started.runId)
    expect(immediate[0]!.text).toContain('还在跑')
    expect(immediate[0]!.text).toContain('dsh_workflow_status')
    expect(immediate[0]!.text).not.toContain('still running')
    const view = await settledRun(ctx, started.runId)
    expect(view.status).toBe('completed')
    expect(view.report?.tasks[0]?.status).toBe('verified')
    expect(ctx.engine.startCalls).toHaveLength(1)
    expect(ctx.engine.startCalls[0]!.maxTotalAgents).toBeGreaterThan(0)
    const rendered = ctx.status!.output.render({}, view)
    expect(rendered[0]!.text).toContain('已完成')
    expect(rendered[0]!.text).not.toContain('COMPLETED')
    await ctx.dispose()
  })

  it('carries no host tool deadline (the run deadline is the run\'s own bound)', () => {
    const ctx = new FakeContext()
    apply(ctx as never, {})
    expect(ctx.tool?.timeoutMs).toBeUndefined()
    expect(ctx.status?.timeoutMs).toBeUndefined()
  })

  it('carries no host tool deadline even when a run deadline is configured', () => {
    const ctx = new FakeContext()
    apply(ctx as never, { timeoutMs: 3_600_000 })
    expect(ctx.tool?.timeoutMs).toBeUndefined()
  })

  it('rejects recursive invocation from a subagent', async () => {
    const ctx = new FakeContext()
    apply(ctx as never)
    await expect(ctx.tool!.execute({ objective: 'recursive' }, exec(undefined, 1))).rejects.toThrow(/cannot be invoked from a subagent/)
    expect(ctx.engine.startCalls).toHaveLength(0)
  })

  it('accepts an objective exactly at the limit', async () => {
    const ctx = new FakeContext()
    apply(ctx as never)
    ctx.engine.autoRun = true
    const objective = 'x'.repeat(32000)
    const started = await ctx.tool!.execute({ objective, tasks: [callerTask('a')] }, exec()) as { runId: string }
    const view = await settledRun(ctx, started.runId)
    expect(view.status).toBe('completed')
    expect(view.report?.objective).toBe(objective)
    await ctx.dispose()
  })

  it('rejects an overlong objective before starting an engine run', async () => {
    const ctx = new FakeContext()
    apply(ctx as never)
    await expect(ctx.tool!.execute({ objective: 'x'.repeat(32001) }, exec())).rejects.toThrow(/objective must be at most 32000 characters/)
    expect(ctx.engine.startCalls).toHaveLength(0)
  })

  it('rejects invalid caller tasks before starting an engine run', async () => {
    const ctx = new FakeContext()
    apply(ctx as never)
    await expect(ctx.tool!.execute({
      objective: 'do it',
      tasks: [{ title: 'x', objective: 'x', expectedOutput: 'x', acceptanceCriteria: [] }],
    }, exec())).rejects.toThrow(/acceptanceCriteria/)
    expect(ctx.engine.startCalls).toHaveLength(0)
  })

  it('records a startup rejection as the run error and clears the deadline timer', async () => {
    const ctx = new FakeContext()
    apply(ctx as never, {})
    ctx.engine.startError = new Error('start failed')
    vi.useFakeTimers()
    try {
      const started = await ctx.tool!.execute({ objective: 'startup failure' }, exec()) as { runId: string }
      const view = await settledRun(ctx, started.runId)
      expect(view.status).toBe('failed')
      expect(view.error).toMatch(/start failed/)
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
    expect(ctx.engine.startCalls).toHaveLength(1)
    await ctx.dispose()
  })

  it('enforces the fixed per-session run cap synchronously (maxActiveRuns=2, T4)', async () => {
    const ctx = new FakeContext()
    apply(ctx as never, {})
    const first = await ctx.tool!.execute({ objective: 'first' }, exec()) as { runId: string }
    await vi.waitFor(() => expect(ctx.engine.runs).toHaveLength(1))
    const second = await ctx.tool!.execute({ objective: 'second' }, exec()) as { runId: string }
    await vi.waitFor(() => expect(ctx.engine.runs).toHaveLength(2))
    await expect(ctx.tool!.execute({ objective: 'third' }, exec())).rejects.toThrow(/maxActiveRuns/)
    expect((await readRun(ctx, first.runId)).status).toBe('running')
    expect((await readRun(ctx, second.runId)).status).toBe('running')
    await ctx.dispose()
    await expect(ctx.status!.execute({ run_id: first.runId }, exec())).rejects.toThrow(/no workflow run/)
  })

  it('cancels a run admitted before unload that had not started yet', async () => {
    const ctx = new FakeContext()
    apply(ctx as never)
    let release!: () => void
    ctx.engine.startGate = new Promise(resolve => { release = resolve })
    const started = await ctx.tool!.execute({ objective: 'startup then unload' }, exec()) as { runId: string }
    await vi.waitFor(() => expect(ctx.engine.startCalls).toHaveLength(1))
    await ctx.dispose()
    release()
    await vi.waitFor(() => expect(ctx.engine.runs).toHaveLength(1))
    const run = ctx.engine.runs[0]!
    await vi.waitFor(() => expect(run.cancel).toHaveBeenCalled())
    expect(run.dispose).toHaveBeenCalled()
    await expect(ctx.status!.execute({ run_id: started.runId }, exec())).rejects.toThrow(/no workflow run/)
  })

  it('cancels and disposes active background runs during plugin unload', async () => {
    const ctx = new FakeContext()
    apply(ctx as never)
    const started = await ctx.tool!.execute({ objective: 'long objective' }, exec()) as { runId: string }
    await vi.waitFor(() => expect(ctx.engine.runs).toHaveLength(1))
    const run = ctx.engine.runs[0]!
    await ctx.dispose()
    expect(run.cancel).toHaveBeenCalled()
    expect(run.dispose).toHaveBeenCalled()
    await expect(ctx.status!.execute({ run_id: started.runId }, exec())).rejects.toThrow(/no workflow run/)
  })

  it('records a malformed successful report as a failed run instead of trusting it', async () => {
    const ctx = new FakeContext()
    apply(ctx as never)
    const started = await ctx.tool!.execute({ objective: 'bad report' }, exec()) as { runId: string }
    await vi.waitFor(() => expect(ctx.engine.runs).toHaveLength(1))
    ctx.engine.runs[0]!.complete({ schemaVersion: 1, status: 'completed', objective: 'bad report', plan: { source: 'caller', tasks: [] }, tasks: [] })
    const view = await settledRun(ctx, started.runId)
    expect(view.status).toBe('failed')
    expect(JSON.stringify(view.report?.errors)).toMatch(/schemaVersion|invalid workflow report/)
    await ctx.dispose()
  })

  it('returns the canonical validated report and drops unknown engine fields', async () => {
    const ctx = new FakeContext()
    apply(ctx as never)
    const started = await ctx.tool!.execute({ objective: 'canonical report' }, exec()) as { runId: string }
    await vi.waitFor(() => expect(ctx.engine.runs).toHaveLength(1))
    const request = ctx.engine.startCalls[0]!
    const fakeTasks = [task('a')]
    const result = await runWorkflowScript(request.script, request.args as Record<string, unknown>, async (_prompt, options) => {
      if (roleOf(options.label) === 'worker' && idOfPhase(options.phase) === 'a' && attemptOf(options.label) === 1) return execution('done')
      if (roleOf(options.label) === 'verifier' && idOfPhase(options.phase) === 'a' && attemptOf(options.label) === 1) return verification(fakeTasks[0]!)
      throw new Error('unexpected label ' + options.label)
    })
    const secret = ['sk', 'proj', 'FAKEEXAMPLE1234567890'].join('-')
    ctx.engine.runs[0]!.complete({ ...result.report, extra: { secret } })
    const view = await settledRun(ctx, started.runId)
    const report = view.report as unknown as Record<string, unknown>
    expect(report).not.toHaveProperty('extra')
    expect(JSON.stringify(report)).not.toContain(secret)
    await ctx.dispose()
  })

  it('records a complete-shaped report whose task status contradicts completed as failed', async () => {
    const ctx = new FakeContext()
    apply(ctx as never)
    const started = await ctx.tool!.execute({ objective: 'contradictory report', tasks: [callerTask('a')] }, exec()) as { runId: string }
    await vi.waitFor(() => expect(ctx.engine.runs).toHaveLength(1))
    const request = ctx.engine.startCalls[0]!
    const fakeTasks = [task('a')]
    const result = await runWorkflowScript(request.script, request.args as Record<string, unknown>, async (_prompt, options) => {
      if (roleOf(options.label) === 'worker' && idOfPhase(options.phase) === 'a' && attemptOf(options.label) === 1) return execution('done')
      if (roleOf(options.label) === 'verifier' && idOfPhase(options.phase) === 'a' && attemptOf(options.label) === 1) return verification(fakeTasks[0]!)
      throw new Error('unexpected label ' + options.label)
    })
    const taskReport = result.report.tasks[0]!
    const contradictory = {
      ...result.report,
      status: 'completed',
      tasks: [{
        ...taskReport,
        status: 'failed',
        attempts: taskReport.attempts.map(attempt => ({ ...attempt, passed: false })),
        error: 'contradictory failure',
      }],
      confirmed: [],
      incomplete: [{ taskId: 'a', reason: 'contradictory failure' }],
    }
    ctx.engine.runs[0]!.complete(contradictory)
    const view = await settledRun(ctx, started.runId)
    expect(view.status).toBe('failed')
    expect(JSON.stringify(view.report?.errors)).toMatch(/completed requires every task to be verified/)
    await ctx.dispose()
  })

  it('returns the deadline while workflow startup is still pending, then disposes a late run', async () => {
    vi.useFakeTimers()
    try {
      const ctx = new FakeContext()
      apply(ctx as never, { timeoutMs: 3_600_000 })
      let release!: () => void
      ctx.engine.startGate = new Promise(resolve => { release = resolve })
      const started = await ctx.tool!.execute({ objective: 'startup never resolves before the deadline' }, exec()) as { runId: string }
      await vi.waitFor(() => expect(ctx.engine.startCalls).toHaveLength(1))
      await vi.advanceTimersByTimeAsync(3_600_000 + 1_000)
      release()
      const view = await settledRun(ctx, started.runId)
      expect(view.status).toBe('failed')
      expect(view.report?.errors[0]!.phase).toBe('Timeout')
      await vi.waitFor(() => expect(ctx.engine.runs).toHaveLength(1))
      const lateRun = ctx.engine.runs[0]!
      await vi.waitFor(() => expect(lateRun.cancel).toHaveBeenCalled())
      await vi.waitFor(() => expect(lateRun.dispose).toHaveBeenCalled())
      await ctx.dispose()
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps a background run alive when the caller cancels its turn signal', async () => {
    const ctx = new FakeContext()
    apply(ctx as never, {})
    let release!: () => void
    ctx.engine.startGate = new Promise(resolve => { release = resolve })
    const controller = new AbortController()
    const started = await ctx.tool!.execute({ objective: 'caller cancels during startup' }, exec(controller.signal)) as { runId: string }
    await vi.waitFor(() => expect(ctx.engine.startCalls).toHaveLength(1))
    controller.abort()
    release()
    await vi.waitFor(() => expect(ctx.engine.runs).toHaveLength(1))
    expect(ctx.engine.runs[0]!.cancel).not.toHaveBeenCalled()
    expect((await readRun(ctx, started.runId)).status).toBe('running')
    await ctx.dispose()
  })

  it('returns timeout when startup resolves after the deadline', async () => {
    vi.useFakeTimers()
    try {
      const ctx = new FakeContext()
      apply(ctx as never, { timeoutMs: 3_600_000 })
      let release!: () => void
      ctx.engine.startGate = new Promise(resolve => { release = resolve })
      const started = await ctx.tool!.execute({ objective: 'late startup' }, exec()) as { runId: string }
      await vi.waitFor(() => expect(ctx.engine.startCalls).toHaveLength(1))
      await vi.advanceTimersByTimeAsync(3_600_000 + 1_000)
      release()
      const view = await settledRun(ctx, started.runId)
      expect(view.status).toBe('failed')
      expect(view.report?.errors[0]!.phase).toBe('Timeout')
      await vi.waitFor(() => expect(ctx.engine.runs[0]!.cancel).toHaveBeenCalled())
      await vi.waitFor(() => expect(ctx.engine.runs[0]!.dispose).toHaveBeenCalled())
      await ctx.dispose()
    } finally {
      vi.useRealTimers()
    }
  })

  it('returns timeout when startup rejects after the deadline', async () => {
    vi.useFakeTimers()
    try {
      const ctx = new FakeContext()
      apply(ctx as never, { timeoutMs: 3_600_000 })
      let release!: () => void
      ctx.engine.startGate = new Promise(resolve => { release = resolve })
      const started = await ctx.tool!.execute({ objective: 'late rejection' }, exec()) as { runId: string }
      await vi.waitFor(() => expect(ctx.engine.startCalls).toHaveLength(1))
      await vi.advanceTimersByTimeAsync(3_600_000 + 1_000)
      ctx.engine.startGateError = new Error('startup aborted')
      release()
      const view = await settledRun(ctx, started.runId)
      expect(view.status).toBe('failed')
      expect(view.report?.errors[0]!.phase).toBe('Timeout')
      await ctx.dispose()
    } finally {
      vi.useRealTimers()
    }
  })

  it('returns a failed report when the deadline cancels the run', async () => {
    vi.useFakeTimers()
    try {
      const ctx = new FakeContext()
      apply(ctx as never, { timeoutMs: 3_600_000 })
      const started = await ctx.tool!.execute({ objective: 'too slow' }, exec()) as { runId: string }
      await vi.advanceTimersByTimeAsync(3_600_000 + 1_000)
      const view = await settledRun(ctx, started.runId)
      expect(view.status).toBe('failed')
      expect(view.report?.errors[0]!.phase).toBe('Timeout')
      await ctx.dispose()
    } finally {
      vi.useRealTimers()
    }
  })
})
