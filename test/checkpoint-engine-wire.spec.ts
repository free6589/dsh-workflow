import { mkdtemp, readdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createSession } from './session-fixture.js'
import { resolveConfig } from '../src/config.js'
import { HOST_ROLES, checkpointFile, resumeDecision } from '../src/checkpoint/wiring.js'
import type { WorkflowCheckpoint } from '../src/checkpoint/schema.js'
import { readCheckpoint, writeCheckpoint } from '../src/checkpoint/writer.js'
import { createActiveState, runWorkflow } from '../src/run.js'
import type { RunOutcome, WorkflowLogger } from '../src/run.js'
import type { NormalizedTask } from '../src/types.js'
import { createEngineHarness } from './engine-harness.js'
import type { ChildCall, EngineHarness } from './engine-harness.js'


const harnesses: EngineHarness[] = []
const scratchDirs: string[] = []

afterEach(async () => {
  for (const created of harnesses.splice(0)) await created.dispose()
  for (const dir of scratchDirs.splice(0)) await rm(dir, { recursive: true, force: true })
})

function logger(): WorkflowLogger {
  return { warn: () => {}, info: () => {} }
}

const task: NormalizedTask = {
  id: 'a',
  title: 'Task a',
  objective: 'Do a',
  expectedOutput: 'Output a',
  acceptanceCriteria: ['a works'],
  context: '',
  constraints: [],
  writesPaths: null,
}

const execution = {
  summary: 'worker done',
  status: 'completed',
  deliverables: [{ description: 'output', locator: 'file:///tmp/out' }],
  evidence: [{ claim: 'implemented', source: 'src/index.ts' }],
  testsRun: [{ command: 'npm test', status: 'passed', detail: 'ok' }],
  filesChanged: [],
  uncertainties: [],
}

function verification(met: boolean) {
  return {
    verdict: met ? 'pass' : 'fail',
    criteria: [{ criterion: 'a works', met, evidence: met ? 'checked a works' : 'a does not work' }],
    checkedEvidence: [{ kind: 'file', locator: 'file:///tmp/out', finding: 'observed output' }],
    commandsRun: [{ command: 'npm test', status: met ? 'passed' : 'failed', detail: 'ok' }],
    issues: met ? [] : ['a does not work'],
    confidence: 'high',
  }
}

async function checkpointRoot(): Promise<string> {
  const configured = process.env.DSH_WORKFLOW_CHECKPOINT_DIR
  if (configured !== undefined && configured.trim() !== '') return configured
  const created = await mkdtemp(join(tmpdir(), 'checkpoint-smoke-'))
  scratchDirs.push(created)
  return created
}

async function checkpointFor(dir: string, objective: string): Promise<{ file: string, checkpoint: WorkflowCheckpoint }> {
  const names = (await readdir(dir)).filter(name => name.startsWith('checkpoint-') && name.endsWith('.json'))
  let best: { file: string, checkpoint: WorkflowCheckpoint, mtimeMs: number } | undefined
  for (const name of names) {
    const file = join(dir, name)
    const checkpoint = await readCheckpoint(file)
    if (checkpoint.run.objective !== objective) continue
    const { mtimeMs } = await stat(file)
    if (best === undefined || mtimeMs > best.mtimeMs) best = { file, checkpoint, mtimeMs }
  }
  if (best === undefined) throw new Error(`no checkpoint for ${objective} in ${dir} (saw ${names.join(', ')})`)
  return { file: best.file, checkpoint: best.checkpoint }
}


describe('engine wiring writes real checkpoints', () => {
  it('records a verified run with no extra child calls from the resume scan', async () => {
    const engine = createEngineHarness(call => (call.prompt.includes('You are the execution agent')
      ? { structured: execution }
      : { structured: verification(true) }))
    harnesses.push(engine)
    const dir = await checkpointRoot()
    const objective = 'smoke: ship the verified result'

    const outcome = await runWorkflow({
      ctx: engine.ctx as never,
      config: resolveConfig({ maxConcurrency: 1, maxTasks: 6} as never),
      state: createActiveState(),
      logger: logger(),
      agent: { session: createSession('sess-smoke-ok' as never) } as never,
      objective,
      callerTasks: [task],
      failureMode: 'report',
    })
    expect(outcome.ok).toBe(true)
    expect(outcome.report.status).toBe('completed')

    const { file, checkpoint } = await checkpointFor(dir, objective)
    expect(engine.children.length).toBe(2)
    expect(checkpoint.run.status).toBe('completed')
    expect(checkpoint.tasks.map(row => [row.id, row.status, row.attempts])).toEqual([['a', 'verified', 1]])
    expect(checkpoint.agents.length).toBeGreaterThan(0)
    for (const row of checkpoint.agents) expect(HOST_ROLES as readonly string[]).toContain(row.role)
    expect(checkpoint.evidence.length).toBeGreaterThan(0)
    expect(checkpoint.evidence[0]?.taskId).toBe('a')
    expect(checkpoint.stages.map(stage => stage.phase)).toContain('plan')
    expect(checkpoint.plan.source).toBe('caller')
    expect(checkpoint.watchdog).toEqual({ deadlineHit: false, cancelled: false })

    const decision = resumeDecision(checkpoint)
    expect(decision.action).toBe('none')
    // eslint-disable-next-line no-console -- the smoke note quotes this line
    console.log(`[smoke] status=completed file=${file} resume=${decision.action} reason=${decision.reason}`)
  })

  it('records a rejected run and answers the resume question with what to re-drive', async () => {
    const engine = createEngineHarness(call => (call.prompt.includes('You are the execution agent')
      ? { structured: execution }
      : { structured: verification(false) }))
    harnesses.push(engine)
    const dir = await checkpointRoot()
    const objective = 'smoke: ship the rejected result'

    const outcome = await runWorkflow({
      ctx: engine.ctx as never,
      config: resolveConfig({ maxConcurrency: 1, maxTasks: 6} as never),
      state: createActiveState(),
      logger: logger(),
      agent: { session: createSession('sess-smoke-fail' as never) } as never,
      objective,
      callerTasks: [task],
      failureMode: 'report',
    })
    expect(outcome.report.status).toBe('failed')

    const { file, checkpoint } = await checkpointFor(dir, objective)
    expect(checkpoint.run.status).toBe('failed')
    expect(checkpoint.tasks.map(row => [row.id, row.status])).toEqual([['a', 'failed']])
    const decision = resumeDecision(checkpoint)
    expect(decision.action).toBe('resume')
    expect(decision.unfinished).toEqual(['a'])
    expect(decision.seed.length).toBeGreaterThan(0)
    // eslint-disable-next-line no-console -- the smoke note quotes this line
    console.log(`[smoke] status=failed file=${file} resume=${decision.action} unfinished=${decision.unfinished.join(',')}`)
  })
})



async function scratchCheckpointDir(): Promise<string> {
  const created = await mkdtemp(join(tmpdir(), 'checkpoint-resume-e2e-'))
  scratchDirs.push(created)
  return created
}

const SEED_DIGEST = 'SEED-DIGEST-7c1e'
const CALLER_CONTEXT = 'CALLER-CONTEXT-5b'
const E2E_SESSION = 'sess-resume-e2e'

async function leftover(
  dir: string,
  input: {
    runId: string
    status: 'cancelled' | 'running'
    sessionId: string
    updatedAtMs: number
  },
): Promise<{ file: string, checksum: string }> {
  const file = checkpointFile(input.runId, { dir })
  const written = await writeCheckpoint(file, {
    run: { runId: input.runId, objective: 'finish the parser', status: input.status, sessionId: input.sessionId },
    plan: { source: 'planner', tasks: [] },
    tasks: [
      { id: 'a', title: 'Task a', status: 'verified', attempts: 1 },
      { id: 'b', title: 'Task b', status: 'pending', attempts: 1 },
    ],
    time: { startedAtMs: input.updatedAtMs - 60_000, updatedAtMs: input.updatedAtMs },
    minContext: { objective: 'finish the parser', digest: SEED_DIGEST },
  })
  return { file, checksum: written.checksum }
}

async function runWithLeftover(options: {
  dir: string
  objective: string
  callerCarryover?: string
}): Promise<{ outcome: RunOutcome, children: ChildCall[], prompts: string, infos: string[] }> {
  const previous = process.env.DSH_WORKFLOW_CHECKPOINT_DIR
  process.env.DSH_WORKFLOW_CHECKPOINT_DIR = options.dir
  try {
    const engine = createEngineHarness(call => (call.prompt.includes('You are the execution agent')
      ? { structured: execution }
      : { structured: verification(true) }))
    harnesses.push(engine)
    const infos: string[] = []
    const outcome = await runWorkflow({
      ctx: engine.ctx as never,
      config: resolveConfig({ maxConcurrency: 1, maxTasks: 6 } as never),
      state: createActiveState(),
      logger: { warn: () => {}, info: (message: string) => { infos.push(message) } },
      agent: { session: createSession(E2E_SESSION as never) } as never,
      objective: options.objective,
      callerTasks: [task],
      ...options.callerCarryover === undefined ? {} : { carryover: options.callerCarryover },
      failureMode: 'report',
    })
    return {
      outcome,
      children: engine.children,
      prompts: engine.children.map(child => child.prompt).join('\n'),
      infos,
    }
  } finally {
    if (previous === undefined) delete process.env.DSH_WORKFLOW_CHECKPOINT_DIR
    else process.env.DSH_WORKFLOW_CHECKPOINT_DIR = previous
  }
}

describe('startup resume scan (restart self-heal)', () => {
  it('carries this session\'s cancelled checkpoint into the next run', async () => {
    const dir = await scratchCheckpointDir()
    const { checksum } = await leftover(dir, {
      runId: 'run-crashed-1',
      status: 'cancelled',
      sessionId: E2E_SESSION,
      updatedAtMs: Date.now() - 600_000,
    })

    const { outcome, children, prompts, infos } = await runWithLeftover({ dir, objective: 'finish the parser' })
    expect(outcome.ok).toBe(true)
    expect(children.length).toBe(2)

    expect(prompts).toContain(SEED_DIGEST)
    expect(prompts).toContain('unfinished: b')
    expect(infos.some(line => line.includes('dsh-workflow resume: continuing run-crashed-1'))).toBe(true)

    const files = (await readdir(dir)).filter(name => name.startsWith('checkpoint-') && name.endsWith('.json'))
    expect(files.length).toBe(2)
    const untouched = await readCheckpoint(checkpointFile('run-crashed-1', { dir }))
    expect(untouched.run.runId).toBe('run-crashed-1')
    expect(untouched.run.status).toBe('cancelled')
    expect(untouched.integrity?.checksum).toBe(checksum)
  })

  it('starts fresh when the leftover may still be live', async () => {
    const dir = await scratchCheckpointDir()
    await leftover(dir, {
      runId: 'run-still-live',
      status: 'running',
      sessionId: E2E_SESSION,
      updatedAtMs: Date.now(),
    })

    const { outcome, prompts } = await runWithLeftover({ dir, objective: 'finish the parser' })
    expect(outcome.ok).toBe(true)
    expect(prompts).not.toContain(SEED_DIGEST)
  })

  it('does not inherit another session\'s crash', async () => {
    const dir = await scratchCheckpointDir()
    await leftover(dir, {
      runId: 'run-other-chat',
      status: 'cancelled',
      sessionId: 'sess-someone-else',
      updatedAtMs: Date.now() - 600_000,
    })

    const { outcome, prompts } = await runWithLeftover({ dir, objective: 'finish the parser' })
    expect(outcome.ok).toBe(true)
    expect(prompts).not.toContain(SEED_DIGEST)
  })

  it('lets an explicit caller carry-over outrank the leftover', async () => {
    const dir = await scratchCheckpointDir()
    await leftover(dir, {
      runId: 'run-crashed-2',
      status: 'cancelled',
      sessionId: E2E_SESSION,
      updatedAtMs: Date.now() - 600_000,
    })

    const { outcome, prompts } = await runWithLeftover({
      dir,
      objective: 'finish the parser',
      callerCarryover: CALLER_CONTEXT,
    })
    expect(outcome.ok).toBe(true)
    expect(prompts).toContain(CALLER_CONTEXT)
    expect(prompts).not.toContain(SEED_DIGEST)
  })
})
