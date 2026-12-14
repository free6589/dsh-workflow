/**
 * P1-4: a settled background run tells its caller, and writes the settlement down.
 *
 * Before this change the only way to learn that a run had finished was to ask —
 * `dsh_workflow_status`, as often as the caller liked; one measured 13m34s run was
 * read three times. The contract these tests pin:
 *
 * 1. exactly one settlement record per run, naming the run, its verdict and the
 *    report's tally (`plugin:dsh-workflow/run-settled`);
 * 2. nothing is written while the run is still going, and nothing is sent;
 * 3. an idle caller is **woken** with one notice that names the run id and the read
 *    that returns the report (the host's own `Agent.followup`);
 * 4. a busy caller is not woken — the notice waits for its next step (`inject`),
 *    because an extra turn would be the plugin's spend, not the caller's;
 * 5. a caller parked on the run with a bounded wait is not told twice: its own tool
 *    result carries the settlement, so the notice is suppressed but the record is
 *    still written;
 * 6. a run nobody can be told about still finishes, and still leaves the record.
 *
 * Polling is untouched: `wait_ms` and a bare read answer exactly as before, and the
 * suite below uses both. The engine is a fake; `apply()`, the real registry, the
 * real `runWorkflow`, the real session and the real record writer are the shipped
 * ones.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Session, pluginRecordOf } from '@deepseek-ai/dsh-session'
import type { WorkflowStartRequest } from '@deepseek-ai/dsh-workflow'
import type { BackgroundRunView } from '../src/background.js'
import type { WorkflowReport } from '../src/types.js'
import { apply } from '../src/index.js'
import { SETTLED_RECORD, settledNoticeText } from '../src/records.js'
import type { SettledRecord } from '../src/records.js'
import { callerTask, execution, task, verification } from './fixtures.js'
import { runWorkflowScript, roleOf } from './helpers.js'

interface ExecutableTool {
  name: string
  execute(args: Record<string, unknown>, exec: Record<string, unknown>): Promise<unknown>
}

class FakeRun {
  readonly id = 'run-test'
  readonly meta: WorkflowStartRequest['meta']
  readonly cancel = vi.fn((_reason?: string) => {
    this.resolve({ value: null, stopReason: 'cancelled', agentsStarted: 0 })
  })
  readonly dispose = vi.fn(async () => {})
  readonly result: Promise<{ value: unknown, stopReason: string, agentsStarted: number }>
  private resolve!: (value: { value: unknown, stopReason: string, agentsStarted: number }) => void

  constructor(request: WorkflowStartRequest) {
    this.meta = request.meta
    this.result = new Promise(resolve => { this.resolve = resolve })
  }

  complete(value: unknown): void {
    this.resolve({ value, stopReason: 'completed', agentsStarted: 2 })
  }
}

class FakeEngine {
  readonly runs: FakeRun[] = []
  autoRun = false
  startGate: Promise<void> | undefined

  async start(request: WorkflowStartRequest): Promise<FakeRun> {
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

class FakeContext {
  readonly effects: (() => Promise<void> | void)[] = []
  readonly warnings: string[] = []
  readonly toolsByName = new Map<string, ExecutableTool>()
  get tool(): ExecutableTool | undefined { return this.toolsByName.get('dsh_workflow') }
  get status(): ExecutableTool | undefined { return this.toolsByName.get('dsh_workflow_status') }
  readonly engine = new FakeEngine()
  readonly tools = {
    register: (tool: ExecutableTool) => {
      this.toolsByName.set(tool.name, tool)
      return () => { if (this.toolsByName.get(tool.name) === tool) this.toolsByName.delete(tool.name) }
    },
  }

  readonly systemPrompt = {
    section: (_section: unknown) => () => {},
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

/** The caller's live agent, as the plugin sees it: a session, and an inbox that may exist. */
interface CallerAgent {
  session: Session
  status?: 'idle' | 'running'
  followup?: ReturnType<typeof vi.fn>
  inject?: ReturnType<typeof vi.fn>
}

/** An idle caller with both delivery methods, the ordinary case. */
function wokenCaller(session: Session): Required<Pick<CallerAgent, 'followup' | 'inject'>> & CallerAgent {
  return { session, status: 'idle', followup: vi.fn(), inject: vi.fn() }
}

function exec(agent: CallerAgent): Record<string, unknown> {
  return { agent, signal: new AbortController().signal, callId: 'call', rootCallId: 'call', name: 'dsh_workflow', token: {} }
}

/** Every settlement record the session holds, in commit order. */
function settledRecords(session: Session): SettledRecord[] {
  const out: SettledRecord[] = []
  for (const event of session.ownEvents()) {
    const record = pluginRecordOf(event)
    if (record === undefined || record.type !== SETTLED_RECORD) continue
    out.push(record.data as SettledRecord)
  }
  return out
}

/**
 * Wait until the run's settlement has been written, without asking the plugin.
 *
 * The wait is on the session log, not on the query tool: asking the tool is what
 * this change is about, and a parked `wait_ms` would suppress the notice (which is
 * a separate test's subject).
 */
async function settled(session: Session): Promise<SettledRecord> {
  await vi.waitFor(() => {
    if (settledRecords(session).length === 0) throw new Error('the settlement has not been recorded yet')
  })
  return settledRecords(session)[0]!
}

let scratch: string
let previousCheckpointDir: string | undefined
let previousArchiveDir: string | undefined

beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), 'workflow-settled-'))
  previousCheckpointDir = process.env.DSH_WORKFLOW_CHECKPOINT_DIR
  previousArchiveDir = process.env.DSH_WORKFLOW_MEMORY_DIR
  process.env.DSH_WORKFLOW_CHECKPOINT_DIR = join(scratch, 'checkpoints')
  process.env.DSH_WORKFLOW_MEMORY_DIR = join(scratch, 'memory')
})

afterEach(() => {
  if (previousCheckpointDir === undefined) delete process.env.DSH_WORKFLOW_CHECKPOINT_DIR
  else process.env.DSH_WORKFLOW_CHECKPOINT_DIR = previousCheckpointDir
  if (previousArchiveDir === undefined) delete process.env.DSH_WORKFLOW_MEMORY_DIR
  else process.env.DSH_WORKFLOW_MEMORY_DIR = previousArchiveDir
  rmSync(scratch, { recursive: true, force: true })
})

describe('a settled run writes one record', () => {
  it('names the run, its verdict and the report it left', async () => {
    const session = Session.create('settle-record' as never)
    const agent = wokenCaller(session)
    const ctx = new FakeContext()
    ctx.engine.autoRun = true
    apply(ctx as never, {})
    const started = await ctx.tool!.execute({ objective: 'do the thing', tasks: [callerTask('a')] }, exec(agent)) as unknown as { runId: string }
    const record = await settled(session)
    expect(settledRecords(session)).toHaveLength(1)
    expect(record.v).toBe(1)
    expect(record.runId).toBe(started.runId)
    expect(record.status).toBe('completed')
    expect(record.report).toBe(true)
    expect(record.tasks).toEqual({ total: 1, verified: 1 })
    expect(record.notice).toBe('wake')
    expect(record.elapsedMs).toBeGreaterThanOrEqual(0)
    expect(record.startedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    await ctx.dispose()
  })

  it('writes nothing while the run is still going', async () => {
    const session = Session.create('settle-running' as never)
    const agent = wokenCaller(session)
    const ctx = new FakeContext()
    apply(ctx as never, {})
    await ctx.tool!.execute({ objective: 'still going' }, exec(agent))
    await vi.waitFor(() => { if (ctx.engine.runs.length === 0) throw new Error('run did not start') })
    expect(settledRecords(session)).toHaveLength(0)
    expect(agent.followup).not.toHaveBeenCalled()
    expect(agent.inject).not.toHaveBeenCalled()
    await ctx.dispose()
  })
})

describe('the caller is told, instead of having to ask', () => {
  it('wakes an idle caller with one notice naming the run and the read', async () => {
    const session = Session.create('settle-wake' as never)
    const agent = wokenCaller(session)
    const ctx = new FakeContext()
    ctx.engine.autoRun = true
    apply(ctx as never, {})
    const started = await ctx.tool!.execute({ objective: 'do the thing', tasks: [callerTask('a')] }, exec(agent)) as unknown as { runId: string }
    await settled(session)
    expect(agent.followup).toHaveBeenCalledTimes(1)
    expect(agent.inject).not.toHaveBeenCalled()
    const message = agent.followup.mock.calls[0]![0] as { content: { text: string }[], source: { kind: string, form?: string } }
    expect(message.source.kind).toBe('dsh-workflow')
    expect(message.source.form).toBe('notice')
    const text = message.content[0]!.text
    expect(text).toContain(started.runId)
    expect(text).toContain('dsh_workflow_status')
    expect(text).toContain('do the thing')
    await ctx.dispose()
  })

  it('does not spend a turn on a busy caller: the notice waits for its next step', async () => {
    const session = Session.create('settle-busy' as never)
    const agent: CallerAgent = { session, status: 'running', followup: vi.fn(), inject: vi.fn() }
    const ctx = new FakeContext()
    ctx.engine.autoRun = true
    apply(ctx as never, {})
    await ctx.tool!.execute({ objective: 'do the thing', tasks: [callerTask('a')] }, exec(agent))
    const record = await settled(session)
    expect(agent.followup).toHaveBeenCalledTimes(0)
    expect(agent.inject).toHaveBeenCalledTimes(1)
    expect(record.notice).toBe('step')
    await ctx.dispose()
  })

  it('does not tell a caller that is already waiting for the result', async () => {
    const session = Session.create('settle-waited' as never)
    const agent = wokenCaller(session)
    const ctx = new FakeContext()
    ctx.engine.autoRun = true
    let release!: () => void
    ctx.engine.startGate = new Promise<void>(resolve => { release = resolve })
    apply(ctx as never, {})
    const started = await ctx.tool!.execute({ objective: 'do the thing', tasks: [callerTask('a')] }, exec(agent)) as unknown as { runId: string }
    // The bounded wait is the documented fallback for a caller that would rather
    // wait than be woken; parking it first is what makes this run "watched".
    const waited = ctx.status!.execute({ run_id: started.runId, wait_ms: 5_000 }, exec(agent)) as Promise<{ status: string }>
    release()
    const view = await waited
    expect(view.status).toBe('completed')
    const record = await settled(session)
    expect(agent.followup).not.toHaveBeenCalled()
    expect(agent.inject).not.toHaveBeenCalled()
    // The record is still written: a reader of the log still learns the run ended.
    expect(record.notice).toBe('none')
    expect(record.runId).toBe(started.runId)
    await ctx.dispose()
  })

  it('still announces the settlement when the bounded wait timed out first', async () => {
    const session = Session.create('settle-wait-timeout' as never)
    const agent = wokenCaller(session)
    const ctx = new FakeContext()
    ctx.engine.autoRun = true
    let release!: () => void
    ctx.engine.startGate = new Promise<void>(resolve => { release = resolve })
    apply(ctx as never, {})
    const started = await ctx.tool!.execute({ objective: 'do the thing', tasks: [callerTask('a')] }, exec(agent)) as unknown as { runId: string }
    // The wait gives up first: the caller is told "still running", so it is holding nothing
    // and the settlement still has to reach it.
    const view = await (ctx.status!.execute({ run_id: started.runId, wait_ms: 1 }, exec(agent)) as Promise<{ status: string }>)
    expect(view.status).toBe('running')
    release()
    const record = await settled(session)
    expect(record.notice).not.toBe('none')
    expect(vi.mocked(agent.followup).mock.calls.length + vi.mocked(agent.inject).mock.calls.length).toBeGreaterThan(0)
    await ctx.dispose()
  })

  it('finishes the run when nobody can be told, and still leaves the record', async () => {
    const session = Session.create('settle-no-consumer' as never)
    const bare: CallerAgent = { session }
    const ctx = new FakeContext()
    ctx.engine.autoRun = true
    apply(ctx as never, {})
    const started = await ctx.tool!.execute({ objective: 'nobody to tell', tasks: [callerTask('a')] }, exec(bare)) as unknown as { runId: string }
    const record = await settled(session)
    expect(record.notice).toBe('none')
    // The run itself is unaffected: the report is where it always was.
    const view = await ctx.status!.execute({ run_id: started.runId }, exec(bare)) as unknown as { status: string, report?: { status: string } }
    expect(view.status).toBe('completed')
    expect(view.report?.status).toBe('completed')
    expect(ctx.warnings.filter(line => line.includes('settlement'))).toEqual([])
    await ctx.dispose()
  })
})

describe('the notice text', () => {
  /** A settled run with a report; the notice reads only that the report exists. */
  const withReport: BackgroundRunView = {
    runId: 'wfg-9',
    status: 'completed',
    startedAt: '2026-12-14T00:00:00.000Z',
    elapsedMs: 2_000,
    objective: 'ship the verified result',
    report: { status: 'completed', tasks: [] } as unknown as WorkflowReport,
  }

  /** The same run with nothing to read: no report, only the cause that says so. */
  const bare: BackgroundRunView = {
    runId: 'wfg-9',
    status: 'failed',
    startedAt: '2026-12-14T00:00:00.000Z',
    elapsedMs: 2_000,
    objective: 'ship the verified result',
  }

  it('names the run, the verdict, the elapsed time and the read that returns the report', () => {
    const text = settledNoticeText(withReport, '2s', 'dsh_workflow_status')
    expect(text).toBe('Workflow run wfg-9 settled (completed, 2s): "ship the verified result". Read the report with dsh_workflow_status using run_id=wfg-9.')
  })

  it('says a run produced no report, with the cause it recorded', () => {
    const text = settledNoticeText({ ...bare, error: 'engine refused to start' }, '2s', 'dsh_workflow_status')
    expect(text).toContain('wfg-9')
    expect(text).toContain('No report was produced (engine refused to start)')
    expect(text).toContain('run_id=wfg-9')
  })

  it('does not promise a report for a run the unload cancelled', () => {
    const text = settledNoticeText({ ...bare, cancelled: true }, '2s', 'dsh_workflow_status')
    expect(text).toContain('was unloaded while it ran')
    expect(text).not.toContain('Read the report')
  })
})
