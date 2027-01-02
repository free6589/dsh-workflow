import { describe, expect, it, vi } from 'vitest'
import { apply } from '../src/index.js'
import { runSlugFromText } from '../src/naming.js'
import type { WorkflowStartRequest } from '../src/workflow-engine.js'
import { callerTask, execution, task, verification } from './fixtures.js'
import { runWorkflowScript, roleOf } from './helpers.js'

interface ExecutableTool {
  name: string
  execute(args: Record<string, unknown>, exec: Record<string, unknown>): Promise<unknown>
  output: { render(args: unknown, value: unknown): { type: string; text: string }[] }
  timeoutMs?: number
}

interface RunView {
  runId: string
  status: string
  elapsedMs: number
  objective: string
  report?: { status: string; tasks: { status: string }[] }
  error?: string
  warnings?: string[]
}

class FakeEngine {
  readonly startCalls: WorkflowStartRequest[] = []
  readonly runs: FakeRun[] = []
  autoRun = false
  startGate: Promise<void> | undefined

  async start(request: WorkflowStartRequest): Promise<FakeRun> {
    this.startCalls.push(request)
    if (this.startGate) await this.startGate
    const run = new FakeRun(request)
    this.runs.push(run)
    request.signal?.addEventListener('abort', () => { run.cancel('signal aborted') }, { once: true })
    if (this.autoRun) {
      const tasks = (request.args as { tasks?: ReturnType<typeof task>[] }).tasks ?? [task('a')]
      const result = await runWorkflowScript(request.script, request.args as Record<string, unknown>, async (_prompt, options) => {
        if (roleOf(options.label) === 'worker') return execution('work done')
        if (roleOf(options.label) === 'verifier') return verification(tasks[0]!)
        if (roleOf(options.label) === 'planner') return { tasks }
        throw new Error('unexpected label ' + options.label)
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

async function readRun(ctx: FakeContext, runId: string): Promise<RunView> {
  return await ctx.status!.execute({ run_id: runId, wait_ms: 1_000 }, exec()) as unknown as RunView
}

describe('background-only workflow tool', () => {
  it('returns a run id immediately while the engine is still working', async () => {
    const ctx = new FakeContext()
    apply(ctx as never, {})
    let release!: () => void
    ctx.engine.startGate = new Promise(resolve => { release = resolve })
    const started = await ctx.tool!.execute({ objective: 'long background objective' }, exec()) as unknown as { runId: string; status: string }
    expect(started.status).toBe('running')
    expect(started.runId).toMatch(/^workflow_/)
    expect(ctx.engine.startCalls).toHaveLength(1)
    expect(ctx.engine.runs).toHaveLength(0)
    const live = await ctx.status!.execute({ run_id: started.runId }, exec()) as unknown as RunView
    expect(live.status).toBe('running')
    expect(live.objective).toBe('long background objective')
    release()
    await readRun(ctx, started.runId)
    await ctx.dispose()
  })

  it('does not cancel the run when the caller aborts its turn signal', async () => {
    const ctx = new FakeContext()
    apply(ctx as never, {})
    const controller = new AbortController()
    const started = await ctx.tool!.execute({ objective: 'survives the turn' }, exec(controller.signal)) as unknown as { runId: string }
    await vi.waitFor(() => { if (ctx.engine.runs.length === 0) throw new Error('run did not start') })
    controller.abort()
    expect(ctx.engine.runs[0]!.cancel).not.toHaveBeenCalled()
    const live = await ctx.status!.execute({ run_id: started.runId }, exec()) as unknown as RunView
    expect(live.status).toBe('running')
    await ctx.dispose()
  })

  it('makes the settled report readable through the query tool', async () => {
    const ctx = new FakeContext()
    ctx.engine.autoRun = true
    apply(ctx as never, {})
    const started = await ctx.tool!.execute({ objective: 'do the thing', tasks: [callerTask('a')] }, exec()) as unknown as { runId: string }
    const view = await readRun(ctx, started.runId)
    expect(view.status).toBe('completed')
    expect(view.report?.status).toBe('completed')
    expect(view.report?.tasks[0]?.status).toBe('verified')
    const rendered = ctx.status!.output.render({}, view)
    expect(rendered[0]!.text).toContain(started.runId)
    expect(rendered[0]!.text).toContain('已完成')
    await ctx.dispose()
  })

  it('cancels the live run and drops the record when the plugin unloads', async () => {
    const ctx = new FakeContext()
    apply(ctx as never, {})
    const started = await ctx.tool!.execute({ objective: 'long objective' }, exec()) as unknown as { runId: string }
    await vi.waitFor(() => { if (ctx.engine.runs.length === 0) throw new Error('run did not start') })
    const run = ctx.engine.runs[0]!
    await ctx.dispose()
    expect(run.cancel).toHaveBeenCalled()
    expect(run.dispose).toHaveBeenCalled()
    await expect(ctx.status!.execute({ run_id: started.runId }, exec())).rejects.toThrow(/no workflow run/)
  })

  it('refuses a third run synchronously instead of minting a phantom run id', async () => {
    const ctx = new FakeContext()
    apply(ctx as never, {})
    await ctx.tool!.execute({ objective: 'first' }, exec())
    await vi.waitFor(() => expect(ctx.engine.runs).toHaveLength(1))
    await ctx.tool!.execute({ objective: 'second' }, exec())
    await vi.waitFor(() => expect(ctx.engine.runs).toHaveLength(2))
    await expect(ctx.tool!.execute({ objective: 'third' }, exec())).rejects.toThrow(/maxActiveRuns/)
    await ctx.dispose()
  })

  it('carries no host tool deadline: the tool returns before the run can reach one', () => {
    const ctx = new FakeContext()
    apply(ctx as never, { timeoutMs: 3_600_000 })
    expect(ctx.tool?.timeoutMs).toBeUndefined()
    expect(ctx.status?.timeoutMs).toBeUndefined()
  })
})

describe('run ids carry a readable slug', () => {
  it('takes the explicit name before the objective', async () => {
    const ctx = new FakeContext()
    apply(ctx as never, {})
    const started = await ctx.tool!.execute({ objective: 'anything at all', name: 'Fix Login' }, exec()) as unknown as RunView
    expect(started.runId).toBe('workflow_fix_login_1')
    const live = await ctx.status!.execute({ run_id: started.runId }, exec()) as unknown as RunView
    expect(live.status).toBe('running')
    expect(live.objective).toBe('anything at all')
    await ctx.dispose()
  })

  it('derives the slug from an English objective', async () => {
    const ctx = new FakeContext()
    apply(ctx as never, {})
    const started = await ctx.tool!.execute({ objective: 'Refactor the payment retry logic now' }, exec()) as unknown as RunView
    expect(started.runId).toBe('workflow_refactor_the_payment_retry_logic_1')
    await ctx.dispose()
  })

  it('falls back to the bare sequence when the objective holds no ASCII word', async () => {
    const ctx = new FakeContext()
    apply(ctx as never, {})
    const started = await ctx.tool!.execute({ objective: '把接单台子的账本读出来' }, exec()) as unknown as RunView
    expect(started.runId).toBe('workflow_1')
    await ctx.dispose()
  })

  it('keeps two runs of the same slug apart by sequence', async () => {
    const ctx = new FakeContext()
    apply(ctx as never, {})
    const first = await ctx.tool!.execute({ objective: 'one', name: 'same_name' }, exec()) as unknown as RunView
    const second = await ctx.tool!.execute({ objective: 'two', name: 'same_name' }, exec()) as unknown as RunView
    expect(first.runId).toBe('workflow_same_name_1')
    expect(second.runId).toBe('workflow_same_name_2')
    await ctx.dispose()
  })

  it('refuses an unusable name without spending a sequence number', async () => {
    const ctx = new FakeContext()
    apply(ctx as never, {})
    await expect(ctx.tool!.execute({ objective: 'anything', name: '   ' }, exec())).rejects.toThrow(/name must contain/)
    await expect(ctx.tool!.execute({ objective: 'anything', name: '账本' }, exec())).rejects.toThrow(/name must contain/)
    expect(ctx.engine.startCalls).toHaveLength(0)
    const started = await ctx.tool!.execute({ objective: 'still the first run' }, exec()) as unknown as RunView
    expect(started.runId).toBe('workflow_still_the_first_run_1')
    await ctx.dispose()
  })

  it('cuts the slug at five words and forty characters', () => {
    expect(runSlugFromText('one two three four five six')).toBe('one_two_three_four_five')
    expect(runSlugFromText('Fix login: 中文 mixed!')).toBe('fix_login_mixed')
    expect(runSlugFromText(undefined)).toBe('')
    expect(runSlugFromText(42)).toBe('')
    expect(runSlugFromText('   ')).toBe('')
    expect(runSlugFromText('aaaaaaaaa aaaaaaaaa aaaaaaaaa aaaaaaaaa aaaaaaaaa'))
      .toBe('aaaaaaaaa_aaaaaaaaa_aaaaaaaaa_aaaaaaaaa')
    expect(runSlugFromText('a'.repeat(60))).toHaveLength(40)
  })
})

describe('cross-run write overlap (P1-8)', () => {
  const writes = ['src/feature']

  it('says nothing when the switch is off, even for two overlapping runs', async () => {
    const ctx = new FakeContext()
    apply(ctx as never, {})
    const first = await ctx.tool!.execute({ objective: 'one', tasks: [callerTask('a', undefined, writes)] }, exec()) as unknown as RunView
    const second = await ctx.tool!.execute({ objective: 'two', tasks: [callerTask('a', undefined, writes)] }, exec()) as unknown as RunView
    expect(first.warnings).toBeUndefined()
    expect(second.warnings).toBeUndefined()
    expect(ctx.warnings.filter(line => line.includes('overlapping run'))).toEqual([])
    await ctx.dispose()
  })

  it('names the live overlapping run in the view and in the log when the switch is on', async () => {
    const ctx = new FakeContext()
    apply(ctx as never, { warnOnCrossRunWriteOverlap: true })
    const first = await ctx.tool!.execute({ objective: 'one', tasks: [callerTask('a', undefined, writes)] }, exec()) as unknown as RunView
    const second = await ctx.tool!.execute({ objective: 'two', tasks: [callerTask('b', undefined, writes)] }, exec()) as unknown as RunView
    expect(first.warnings).toBeUndefined()
    expect(second.warnings).toHaveLength(1)
    const line = second.warnings![0]!
    expect(line).toContain(second.runId)
    expect(line).toContain(first.runId)
    expect(line).toContain('src/feature')
    expect(ctx.warnings).toContain(line)
    await ctx.dispose()
  })

  it('says nothing when the two plans declare paths that do not overlap', async () => {
    const ctx = new FakeContext()
    apply(ctx as never, { warnOnCrossRunWriteOverlap: true })
    await ctx.tool!.execute({ objective: 'one', tasks: [callerTask('a', undefined, ['src/feature'])] }, exec())
    const second = await ctx.tool!.execute({ objective: 'two', tasks: [callerTask('b', undefined, ['docs/page.md'])] }, exec()) as unknown as RunView
    expect(second.warnings).toBeUndefined()
    expect(ctx.warnings.filter(line => line.includes('overlapping run'))).toEqual([])
    await ctx.dispose()
  })

  it('never compares a run whose plan declared no write paths', async () => {
    const ctx = new FakeContext()
    apply(ctx as never, { warnOnCrossRunWriteOverlap: true })
    await ctx.tool!.execute({ objective: 'one', tasks: [callerTask('a')] }, exec())
    const second = await ctx.tool!.execute({ objective: 'two', tasks: [callerTask('b', undefined, writes)] }, exec()) as unknown as RunView
    expect(second.warnings).toBeUndefined()
    expect(ctx.warnings.filter(line => line.includes('overlapping run'))).toEqual([])
    await ctx.dispose()
  })
})

describe('an answer about a run that is still going', () => {
  const runningView = { runId: 'rw-still', status: 'running', elapsedMs: 12_000 }

  it('says the wait ended, so "still running" is not read as "stuck"', () => {
    const ctx = new FakeContext()
    apply(ctx as never, {})
    const text = ctx.status!.output.render({ run_id: 'rw-still', wait_ms: 60_000 }, runningView)[0]!.text
    expect(text).toContain('还在跑')
    expect(text).toContain('已经等满 1m00s')
    expect(text).toContain('再查一次')
  })

  it('says when the number asked for was cut to the cap', () => {
    const ctx = new FakeContext()
    apply(ctx as never, {})
    const text = ctx.status!.output.render({ run_id: 'rw-still', wait_ms: 3_600_000 }, runningView)[0]!.text
    expect(text).toContain('你要等 1h00m')
    expect(text).toContain('实际等了 10m00s')
  })

  it('says nothing extra when the caller did not ask to wait', () => {
    const ctx = new FakeContext()
    apply(ctx as never, {})
    const text = ctx.status!.output.render({ run_id: 'rw-still' }, runningView)[0]!.text
    expect(text).not.toContain('等满')
    expect(text).not.toContain('等')
  })
})

describe('the workflow switch means what its label says', () => {
  it('refuses to start a run in a session that switched the workflow off', async () => {
    const { createSession } = await import('./session-fixture.js')
    const { setMode } = await import('../src/mode.js')
    const ctx = new FakeContext()
    apply(ctx as never, {})
    const session = createSession('sess-mode-off' as never)
    expect(setMode(session, { v: 1, enabled: false, turn: 1, setBy: 'command:/workflow off' } as never).ok).toBe(true)
    const off = () => ({
      agent: { session, status: 'idle' },
      signal: new AbortController().signal,
      callId: 'call',
      rootCallId: 'call',
      name: 'dsh_workflow',
      token: {},
    })
    await expect(ctx.tool!.execute({ objective: 'anything at all' }, off())).rejects.toThrow(/switched off for this session/)
    expect(ctx.engine.startCalls).toHaveLength(0)
    await ctx.dispose()
  })

  it('still runs in a session that never touched the switch', async () => {
    const { createSession } = await import('./session-fixture.js')
    const ctx = new FakeContext()
    apply(ctx as never, {})
    const session = createSession('sess-mode-unset' as never)
    let release!: () => void
    ctx.engine.startGate = new Promise(resolve => { release = resolve })
    const started = await (ctx.tool!.execute({ objective: 'run without touching the switch' }, {
      agent: { session, status: 'idle' },
      signal: new AbortController().signal,
      callId: 'call',
      rootCallId: 'call',
      name: 'dsh_workflow',
      token: {},
    }) as Promise<{ runId: string }>)
    expect(started.runId).toMatch(/^workflow_/)
    release()
    await readRun(ctx, started.runId)
    await ctx.dispose()
  })
})
