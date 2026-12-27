import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { WorkflowStartRequest } from '../src/workflow-engine.js'
import { resolveConfig } from '../src/config.js'
import { apply } from '../src/index.js'
import { parseMemberLabel } from '../src/naming.js'
import { assertWorkflowReport } from '../src/report.js'
import { WORKFLOW_SCRIPT } from '../src/script.js'
import type { WorkflowReport } from '../src/types.js'
import { execution, task, verification } from './fixtures.js'
import { roleOf, runWorkflowScript, taskFromPrompt, type ScriptAgent } from './helpers.js'

const OBJECTIVE_LIMIT = 32_000


type PlannerMode = 'plan' | 'fail'

interface EngineResult {
  value: unknown
  stopReason: string
  agentsStarted: number
}

class FakeRun {
  readonly id = 'run-limit'
  readonly meta: WorkflowStartRequest['meta']
  readonly dispose = vi.fn(async () => {})
  readonly result: Promise<EngineResult>
  private resolve!: (value: EngineResult) => void

  readonly cancel = vi.fn((_reason?: string) => {
    this.resolve({ value: null, stopReason: 'cancelled', agentsStarted: 0 })
  })

  constructor(request: WorkflowStartRequest) {
    this.meta = request.meta
    this.result = new Promise(resolve => { this.resolve = resolve })
  }

  complete(value: unknown): void {
    this.resolve({ value, stopReason: 'completed', agentsStarted: 2 })
  }
}

class FakeEngine {
  readonly startCalls: WorkflowStartRequest[] = []
  readonly childCalls: { label: string; prompt: string }[] = []
  planner: PlannerMode = 'plan'

  async start(request: WorkflowStartRequest): Promise<FakeRun> {
    this.startCalls.push(request)
    const run = new FakeRun(request)
    const planned = [task('a')]
    const scriptAgent: ScriptAgent = async (prompt, options) => {
      this.childCalls.push({ label: options.label, prompt })
      const member = parseMemberLabel(options.label)
      if (member?.role === 'planner') {
        if (this.planner === 'fail') throw new Error('planner unavailable')
        return { tasks: planned }
      }
      if (member?.role === 'worker') return execution('work done')
      if (member?.role === 'verifier') {
        return this.planner === 'fail'
          ? verification(taskFromPrompt(prompt))
          : verification(planned[0]!)
      }
      throw new Error(`unexpected label ${options.label}`)
    }
    const result = await runWorkflowScript(request.script, request.args as Record<string, unknown>, scriptAgent)
    run.complete(result.report)
    return run
  }
}


type Handler = (payload: unknown, next: () => Promise<unknown>) => Promise<unknown>

interface ExecutableTool {
  name: string
  parameters: { properties?: Record<string, Record<string, unknown>> }
  execute(args: Record<string, unknown>, exec: Record<string, unknown>): Promise<unknown>
}

class FakeContext {
  readonly warnings: string[] = []
  readonly handlers = new Map<string, Handler>()
  readonly promptSections: unknown[] = []
  readonly registeredTools: ExecutableTool[] = []
  readonly engine = new FakeEngine()
  readonly disposers: (() => Promise<void> | void)[] = []
  readonly tools = {
    register: (tool: unknown) => {
      this.registeredTools.push(tool as ExecutableTool)
      return () => {}
    },
  }

  readonly systemPrompt = {
    section: (section: unknown) => { this.promptSections.push(section); return () => {} },
    getSectionOrder: () => 2600,
  }

  readonly workflowEngine = this.engine
  readonly logger = () => ({ warn: (message: string) => { this.warnings.push(message) } })

  readonly on = (event: string, handler: Handler): (() => void) => {
    this.handlers.set(event, handler)
    return () => { this.handlers.delete(event) }
  }

  effect(installer: () => () => Promise<void> | void): () => Promise<void> | void {
    const disposer = installer()
    this.disposers.push(disposer)
    return disposer
  }

  preStep(): Handler {
    const handler = this.handlers.get('agent/pre-step')
    if (handler === undefined) throw new Error('gate did not register agent/pre-step')
    return handler
  }

  get tool(): ExecutableTool {
    const tool = this.registeredTools[0]
    if (tool === undefined) throw new Error('workflow tool was not registered')
    return tool
  }
  get status(): ExecutableTool {
    const tool = this.registeredTools.find(entry => entry.name === 'dsh_workflow_status')
    if (tool === undefined) throw new Error('workflow status tool was not registered')
    return tool
  }

  async dispose(): Promise<void> {
    for (const disposer of this.disposers.splice(0).reverse()) await disposer()
  }
}


const contexts: FakeContext[] = []

function newContext(overrides: Record<string, unknown> = {}): FakeContext {
  const ctx = new FakeContext()
  contexts.push(ctx)
  apply(ctx as never, { workflowDefault: 'on', ...overrides })
  return ctx
}

function exec(): Record<string, unknown> {
  return {
    agent: { session: { header: { delegationDepth: 0 } } },
    signal: new AbortController().signal,
    callId: 'call-limit',
    rootCallId: 'call-limit',
    name: 'dsh_workflow',
    token: {},
  }
}

async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(() => undefined, (error: unknown) => error)
}

interface RunView {
  runId: string
  status: string
  report?: WorkflowReport
}

const readRun = async (ctx: FakeContext, runId: string): Promise<RunView> =>
  await ctx.status.execute({ run_id: runId }, exec()) as unknown as RunView

async function settledRun(ctx: FakeContext, runId: string): Promise<RunView> {
  let view = await readRun(ctx, runId)
  await vi.waitFor(async () => {
    view = await readRun(ctx, runId)
    if (view.status === 'running') throw new Error('run is still running')
  }, { timeout: 10_000 })
  return view
}

afterEach(async () => {
  for (const ctx of contexts.splice(0)) await ctx.dispose()
})


describe('objective limit — direct tool-call path (no gate)', () => {
  it('declares no schema-level maxLength, so execute() is the only direct-call guard', () => {
    const ctx = newContext()
    const objective = ctx.tool.parameters.properties?.['objective']

    expect(objective).toBeDefined()
    expect(objective!['type']).toBe('string')
    expect(objective!['maxLength']).toBeUndefined()
    expect(String(objective!['description'])).toContain('32000')
  })

  it.each([4_000, 4_001, 32_000])(
    'accepts a %i-character objective and returns a report carrying it whole',
    async (chars) => {
      const ctx = newContext()
      const objective = 'x'.repeat(chars)
      const started = await ctx.tool.execute({ objective }, exec()) as { runId: string }
      const view = await settledRun(ctx, started.runId)
      const report = view.report as WorkflowReport

      expect(report.objective).toBe(objective)
      expect(report.objective).toHaveLength(chars)
      expect(report.status).toBe('completed')
      expect(ctx.engine.startCalls).toHaveLength(1)
    },
  )

  it('rejects a 32 001-character objective with the 32 000 limit before the engine starts', async () => {
    const ctx = newContext()
    const error = await rejectionOf(ctx.tool.execute({ objective: 'x'.repeat(OBJECTIVE_LIMIT + 1) }, exec()))

    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toContain('32000')
    expect((error as Error).message).toMatch(/objective must be at most 32000 characters/)
    expect(ctx.engine.startCalls).toHaveLength(0)
  })
})


describe('objective limit — planner-failure fallback path', () => {
  it.each([4_000, 4_001, 32_000])(
    'builds a fallback plan from the whole %i-character objective when the planner fails',
    async (chars) => {
      const ctx = newContext()
      ctx.engine.planner = 'fail'
      const objective = 'x'.repeat(chars)
      const started = await ctx.tool.execute({ objective }, exec()) as { runId: string }
      const view = await settledRun(ctx, started.runId)
      const report = view.report as WorkflowReport

      expect(report.plan.source).toBe('fallback')
      expect(report.plan.error ?? '').toContain('planner failed')
      expect(report.status).toBe('partial')
      expect(report.objective).toBe(objective)
      expect(report.plan.tasks.length).toBeGreaterThanOrEqual(1)
      expect(report.plan.tasks.map(item => item.objective).join('')).toBe(objective)
      expect(report.tasks).toHaveLength(report.plan.tasks.length)
      for (let index = 0; index < report.plan.tasks.length; index += 1) {
        expect(report.plan.tasks[index]!.objective.length).toBeGreaterThan(0)
        expect(report.tasks[index]!.objective).toBe(report.plan.tasks[index]!.objective)
      }
      expect(ctx.engine.childCalls.find(call => roleOf(call.label) === 'planner')?.prompt.includes(objective)).toBe(true)
      const workerPrompts = ctx.engine.childCalls
        .filter(call => roleOf(call.label) === 'worker')
        .map(call => call.prompt)
      expect(workerPrompts).toHaveLength(report.plan.tasks.length)
      for (const planned of report.plan.tasks) {
        expect(workerPrompts.some(prompt => prompt.includes(planned.objective))).toBe(true)
      }
      const config = resolveConfig({
        maxConcurrency: report.limits.maxConcurrency,
        maxTasks: report.limits.maxTasks,
      })
      expect(() => assertWorkflowReport(report, objective, config)).not.toThrow()
    },
  )

  it('refuses a 32 001-character objective before any plan or fallback can be built', async () => {
    const ctx = newContext()
    ctx.engine.planner = 'fail'
    const error = await rejectionOf(ctx.tool.execute({ objective: 'x'.repeat(OBJECTIVE_LIMIT + 1) }, exec()))

    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toContain('32000')
    expect((error as Error).message).toMatch(/objective must be at most 32000 characters/)
    expect(ctx.engine.startCalls).toHaveLength(0)
    expect(ctx.engine.childCalls).toHaveLength(0)
  })
})


describe('built artifacts agree with the source constants', () => {
  function source(relative: string): string {
    return readFileSync(new URL(`../${relative}`, import.meta.url), 'utf8')
  }

  it('lib/script-parts carries objectiveChars 32000 and no 4000 objective cap', () => {
    const script = source('lib/script-parts/routing.js') + source('lib/script-parts/prompts.js')
    expect(script).toContain('objectiveChars: 32000')
    expect(script).not.toMatch(/objectiveChars:\s*4_?000/)
    expect(script).not.toContain('objective <= 4000')
    expect(script).toContain('workflow objective <= 32000 chars')
  })

  it('lib/input.js and lib/intake.js carry the same 32000 limit', () => {
    expect(source('lib/input.js')).toContain('objectiveChars: 32_000')
    expect(source('lib/intake.js')).toContain('promptChars: TASK_LIMITS.objectiveChars')
  })

  it('the generated script and the host agree on the objective limit used at runtime', () => {
    expect(WORKFLOW_SCRIPT).toContain('objectiveChars: 32000')
    expect(WORKFLOW_SCRIPT).not.toMatch(/objectiveChars:\s*4_?000/)
  })
})
