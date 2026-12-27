import { existsSync } from 'node:fs'
import { chmod, mkdir, mkdtemp, readdir, rm, symlink, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { CheckpointInput, CheckpointStatus, CheckpointTaskStatus } from '../src/checkpoint/schema.js'
import {
  CHECKPOINT_PRUNE_LIMITS,
  pruneCheckpoints,
  writeCheckpoint,
} from '../src/checkpoint/writer.js'
import {
  CHECKPOINT_WIRING_LIMITS,
  checkpointFile,
  createCheckpointRecorder,
  findResumableCheckpoint,
} from '../src/checkpoint/wiring.js'

const DAY_MS = 86_400_000
const HOUR_MS = 3_600_000
const NOW = Date.now()

let scratch = ''
let sequence = 0

beforeAll(async () => {
  scratch = await mkdtemp(join(tmpdir(), 'checkpoint-prune-'))
})

afterAll(async () => {
  await rm(scratch, { recursive: true, force: true })
})

async function makeDir(label: string): Promise<string> {
  sequence += 1
  return await mkdtemp(join(scratch, `${label}-${sequence}-`))
}

async function ageFile(path: string, ageMs: number): Promise<void> {
  const stamp = new Date(NOW - ageMs)
  await utimes(path, stamp, stamp)
}

interface SeedOptions {
  status?: CheckpointStatus
  tasks?: { id: string, status: CheckpointTaskStatus }[]
  sessionId?: string
  ageMs?: number
}

async function seedCheckpoint(dir: string, runId: string, options: SeedOptions = {}): Promise<string> {
  const tasks = options.tasks ?? [{ id: 'task-1', status: 'verified' as CheckpointTaskStatus }]
  const objective = `objective for ${runId}`
  const input: CheckpointInput = {
    run: {
      runId,
      objective,
      status: options.status ?? 'completed',
      ...options.sessionId === undefined ? {} : { sessionId: options.sessionId },
    },
    plan: { source: 'planner', tasks: [] },
    tasks: tasks.map(task => ({ id: task.id, title: task.id, status: task.status, attempts: 1 })),
    time: { startedAtMs: 1_000_000, updatedAtMs: 1_000_000 },
    minContext: { objective, digest: `DIGEST-${runId}` },
  }
  const path = checkpointFile(runId, { dir })
  await writeCheckpoint(path, input)
  if (options.ageMs !== undefined) await ageFile(path, options.ageMs)
  return path
}

async function waitForGone(path: string, budgetMs = 5_000): Promise<void> {
  const deadline = Date.now() + budgetMs
  while (Date.now() < deadline) {
    if (!existsSync(path)) return
    await new Promise(resolve => { setTimeout(resolve, 20) })
  }
  throw new Error(`expected ${path} to be pruned within ${budgetMs} ms`)
}

async function waitForNote(notes: string[], predicate: (line: string) => boolean, budgetMs = 5_000): Promise<void> {
  const deadline = Date.now() + budgetMs
  while (Date.now() < deadline) {
    if (notes.some(predicate)) return
    await new Promise(resolve => { setTimeout(resolve, 20) })
  }
  const received = notes.length === 0
    ? '  (no line was logged)'
    : notes.map((line, index) => `  ${index + 1}. ${line}`).join('\n')
  throw new Error(`expected a matching log line within ${budgetMs} ms; received ${notes.length}:\n${received}`)
}


describe('checkpoint pruning', () => {
  it('removes a checkpoint past the retention window and keeps a fresh one', async () => {
    const dir = await makeDir('expired')
    const expired = await seedCheckpoint(dir, 'run-expired', { ageMs: CHECKPOINT_PRUNE_LIMITS.retainMs.default + DAY_MS })
    const fresh = await seedCheckpoint(dir, 'run-fresh', { ageMs: 2 * HOUR_MS })

    const result = await pruneCheckpoints({ dir, now: NOW })

    expect(result.removed).toEqual([expired])
    expect(result.failed).toEqual([])
    expect(result.kept).toBe(1)
    expect(existsSync(expired)).toBe(false)
    expect(existsSync(fresh)).toBe(true)
  })

  it('keeps everything when no file is past the window', async () => {
    const dir = await makeDir('young')
    const young = await seedCheckpoint(dir, 'run-young', { ageMs: 2 * HOUR_MS })
    const older = await seedCheckpoint(dir, 'run-older', { ageMs: 20 * DAY_MS })

    const result = await pruneCheckpoints({ dir, now: NOW })

    expect(result.removed).toEqual([])
    expect(result.kept).toBe(2)
    expect(existsSync(young)).toBe(true)
    expect(existsSync(older)).toBe(true)
  })

  it('removes a temporary file a crashed write left behind, and only an old one', async () => {
    const dir = await makeDir('stray')
    await mkdir(dir, { recursive: true })
    const leftBehind = join(dir, '.checkpoint-run-a-0123abcd.json.4242.0011aabbccdd.tmp')
    const inFlight = join(dir, '.checkpoint-run-b-89ef0123.json.4243.0011aabbccde.tmp')
    await writeFile(leftBehind, '{"partial":')
    await writeFile(inFlight, '{"partial":')
    await ageFile(leftBehind, 3 * HOUR_MS)

    const result = await pruneCheckpoints({ dir, now: NOW })

    expect(result.removed).toEqual([leftBehind])
    expect(existsSync(leftBehind)).toBe(false)
    expect(existsSync(inFlight)).toBe(true)
  })

  it('never touches entries the writer did not produce', async () => {
    const dir = await makeDir('foreign')
    const target = await seedCheckpoint(dir, 'run-linked', { ageMs: CHECKPOINT_PRUNE_LIMITS.retainMs.default + DAY_MS })
    const link = join(dir, 'checkpoint-link.json')
    await symlink(target, link)
    const unrelated = ['notes.txt', 'store.jsonl', 'checkpoint-run-x.json.bak', 'other.json']
    for (const name of unrelated) await writeFile(join(dir, name), 'keep me')
    const nested = join(dir, 'archive')
    await mkdir(nested, { recursive: true })
    const nestedFile = join(nested, 'checkpoint-run-older.json')
    await writeFile(nestedFile, '{"nested":true}')

    const result = await pruneCheckpoints({ dir, now: NOW })

    expect(result.removed).toEqual([target])
    for (const name of unrelated) expect(existsSync(join(dir, name))).toBe(true)
    expect(await readdir(dir)).toContain('checkpoint-link.json')
    expect(existsSync(nestedFile)).toBe(true)
  })

  it('reports without deleting when asked to dry-run', async () => {
    const dir = await makeDir('dry')
    const expired = await seedCheckpoint(dir, 'run-dry', { ageMs: CHECKPOINT_PRUNE_LIMITS.retainMs.default + DAY_MS })

    const result = await pruneCheckpoints({ dir, now: NOW, dryRun: true })

    expect(result.dryRun).toBe(true)
    expect(result.removed).toEqual([expired])
    expect(existsSync(expired)).toBe(true)
  })

  it('removes past-window checkpoints under the count cap, oldest first, keeping everything in the resume window', async () => {
    const dir = await makeDir('window')
    const oldest = await seedCheckpoint(dir, 'run-1', { ageMs: 9 * DAY_MS })
    const second = await seedCheckpoint(dir, 'run-2', { ageMs: 8 * DAY_MS })
    const third = await seedCheckpoint(dir, 'run-3', { ageMs: 3 * DAY_MS })
    const newest = await seedCheckpoint(dir, 'run-4', { ageMs: 2 * HOUR_MS })

    const result = await pruneCheckpoints({ dir, now: NOW, maxFiles: 2 })

    expect(result.removed.sort()).toEqual([oldest, second].sort())
    expect(result.kept).toBe(2)
    expect(existsSync(third)).toBe(true)
    expect(existsSync(newest)).toBe(true)
  })

  it('keeps a directory over the default count cap when every checkpoint is still resumable', async () => {
    const dir = await makeDir('cap-128')
    const paths: string[] = []
    for (let index = 0; index < 130; index += 1) {
      paths.push(await seedCheckpoint(dir, `run-c${index}`, { ageMs: HOUR_MS + 60_000 + index * 60_000 }))
    }

    const result = await pruneCheckpoints({ dir, now: NOW })

    expect(result.truncated).toBe(false)
    expect(result.removed).toEqual([])
    expect(result.kept).toBe(130)
    for (const path of paths) expect(existsSync(path)).toBe(true)
  })

  it('trims past-window files from a directory over the default cap, and leaves the rest', async () => {
    const dir = await makeDir('cap-trim')
    const paths: string[] = []
    for (let index = 0; index < 128; index += 1) {
      paths.push(await seedCheckpoint(dir, `run-k${index}`, { ageMs: 3 * DAY_MS }))
    }
    const staleA = await seedCheckpoint(dir, 'run-stale-a', { ageMs: 9 * DAY_MS })
    const staleB = await seedCheckpoint(dir, 'run-stale-b', { ageMs: 8 * DAY_MS })

    const result = await pruneCheckpoints({ dir, now: NOW })

    expect(result.removed.sort()).toEqual([staleA, staleB].sort())
    expect(result.kept).toBe(128)
    for (const path of paths) expect(existsSync(path)).toBe(true)
  })

  it('does not apply the count cap when the directory outgrew the scan bound', async () => {
    const dir = await makeDir('truncated')
    const paths: string[] = []
    for (let index = 0; index < 5; index += 1) {
      paths.push(await seedCheckpoint(dir, `run-t${index}`, { ageMs: (5 - index) * HOUR_MS + 30 * 60_000 }))
    }
    const stale = await seedCheckpoint(dir, 'run-truncated-stale', { ageMs: 8 * DAY_MS })

    const result = await pruneCheckpoints({ dir, now: NOW, maxFiles: 2, maxScanEntries: 3 })

    expect(result.truncated).toBe(true)
    expect(result.removed).toEqual([])
    for (const path of [...paths, stale]) expect(existsSync(path)).toBe(true)
  })

  it('never removes a recent file even when it is over the count cap', async () => {
    const dir = await makeDir('cap-floor')
    const fresh = await seedCheckpoint(dir, 'run-fresh', { ageMs: 60_000 })

    const result = await pruneCheckpoints({ dir, now: NOW, maxFiles: 1, retainMs: 60_000 })

    expect(result.removed).toEqual([])
    expect(existsSync(fresh)).toBe(true)
  })

  it('collects a legacy-named file past the resume window under the count cap', async () => {
    const dir = await makeDir('legacy-cap')
    const legacy = join(dir, 'checkpoint-run-legacy.json')
    const objective = 'objective for run-legacy'
    await writeCheckpoint(legacy, {
      run: { runId: 'run-legacy', objective, status: 'completed' },
      plan: { source: 'planner', tasks: [] },
      tasks: [{ id: 'task-legacy', title: 'legacy', status: 'verified', attempts: 1 }],
      time: { startedAtMs: 1_000_000, updatedAtMs: 1_000_000 },
      minContext: { objective, digest: 'LEGACY-DIGEST' },
    })
    await ageFile(legacy, 8 * DAY_MS)
    const fresh = await seedCheckpoint(dir, 'run-legacy-fresh', { ageMs: 2 * HOUR_MS })

    const result = await pruneCheckpoints({ dir, now: NOW, maxFiles: 1 })

    expect(result.removed).toEqual([legacy])
    expect(existsSync(legacy)).toBe(false)
    expect(existsSync(fresh)).toBe(true)
  })

  it('reports a file it cannot delete as failed instead of silent success', async () => {
    const dir = await makeDir('undeletable')
    const stuck = await seedCheckpoint(dir, 'run-stuck', { ageMs: CHECKPOINT_PRUNE_LIMITS.retainMs.default + DAY_MS })
    await chmod(dir, 0o555)
    try {
      const result = await pruneCheckpoints({ dir, now: NOW })
      expect(result.removed).toEqual([])
      expect(result.failed).toHaveLength(1)
      expect(result.failed[0]?.path).toBe(stuck)
      expect(result.failed[0]?.reason).not.toBe('')
      expect(existsSync(stuck)).toBe(true)
    } finally {
      await chmod(dir, 0o755)
    }
  })

  it('answers "nothing to prune" for a missing directory instead of failing', async () => {
    const missing = join(scratch, 'no-such-checkpoint-dir', `absent-${Date.now()}`)
    const result = await pruneCheckpoints({ dir: missing })
    expect(result.removed).toEqual([])
    expect(result.error).toBeUndefined()
  })

  it('keeps the retention window wider than the resume window it must not undercut', () => {
    expect(CHECKPOINT_PRUNE_LIMITS.retainMs.default).toBeGreaterThan(CHECKPOINT_WIRING_LIMITS.resumeAgeMs.default)
    expect(CHECKPOINT_PRUNE_LIMITS.resumeAgeMs.default).toBe(CHECKPOINT_WIRING_LIMITS.resumeAgeMs.default)
  })
})


describe('resume window and stale-seed replay', () => {
  it('does not replay an older unfinished seed once a newer run in the same session finished', async () => {
    const dir = await makeDir('replay')
    await seedCheckpoint(dir, 'run-crashed', {
      status: 'cancelled',
      tasks: [{ id: 'task-open', status: 'pending' }],
      sessionId: 'sess-replay',
      ageMs: 10 * 60_000,
    })
    await seedCheckpoint(dir, 'run-finished', { status: 'completed', sessionId: 'sess-replay', ageMs: 60_000 })

    expect(await findResumableCheckpoint({ dir, sessionId: 'sess-replay', now: NOW })).toBeUndefined()
  })

  it('does not replay a seed older than the resume window', async () => {
    const dir = await makeDir('stale')
    await seedCheckpoint(dir, 'run-stale', {
      status: 'cancelled',
      tasks: [{ id: 'task-open', status: 'pending' }],
      sessionId: 'sess-stale',
      ageMs: CHECKPOINT_WIRING_LIMITS.resumeAgeMs.default + DAY_MS,
    })

    expect(await findResumableCheckpoint({ dir, sessionId: 'sess-stale', now: NOW })).toBeUndefined()
  })

  it('still resumes a seed inside the window (the guard must not over-refuse)', async () => {
    const dir = await makeDir('inside')
    await seedCheckpoint(dir, 'run-recent', {
      status: 'cancelled',
      tasks: [
        { id: 'task-done', status: 'verified' },
        { id: 'task-open', status: 'pending' },
      ],
      sessionId: 'sess-inside',
      ageMs: 2 * HOUR_MS,
    })

    const found = await findResumableCheckpoint({ dir, sessionId: 'sess-inside', now: NOW })

    expect(found?.decision.action).toBe('resume')
    expect(found?.decision.runId).toBe('run-recent')
    expect(found?.decision.unfinished).toEqual(['task-open'])
  })

  it('still reads, resumes and retires a checkpoint filed under the pre-digest name', async () => {
    const dir = await makeDir('legacy')
    const legacy = join(dir, 'checkpoint-run-legacy.json')
    const objective = 'objective for run-legacy'
    await writeCheckpoint(legacy, {
      run: { runId: 'run-legacy', objective, status: 'cancelled', sessionId: 'sess-legacy' },
      plan: { source: 'planner', tasks: [] },
      tasks: [{ id: 'task-legacy', title: 'legacy', status: 'pending', attempts: 1 }],
      time: { startedAtMs: 1_000_000, updatedAtMs: 1_000_000 },
      minContext: { objective, digest: 'LEGACY-DIGEST' },
    })
    await ageFile(legacy, 2 * HOUR_MS)

    const found = await findResumableCheckpoint({ dir, sessionId: 'sess-legacy', now: NOW })
    expect(found?.path).toBe(legacy)
    expect(found?.decision.unfinished).toEqual(['task-legacy'])

    await ageFile(legacy, CHECKPOINT_PRUNE_LIMITS.retainMs.default + DAY_MS)
    const result = await pruneCheckpoints({ dir, now: NOW })
    expect(result.removed).toEqual([legacy])
  })

  it('lets another chat\'s newer finished run through without blocking this chat', async () => {
    const dir = await makeDir('session-window')
    await seedCheckpoint(dir, 'run-stale-other', {
      status: 'cancelled',
      tasks: [{ id: 'task-other', status: 'pending' }],
      sessionId: 'sess-other',
      ageMs: CHECKPOINT_WIRING_LIMITS.resumeAgeMs.default + DAY_MS,
    })
    await seedCheckpoint(dir, 'run-mine', {
      status: 'cancelled',
      tasks: [{ id: 'task-mine', status: 'pending' }],
      sessionId: 'sess-mine',
      ageMs: 3 * HOUR_MS,
    })

    expect((await findResumableCheckpoint({ dir, sessionId: 'sess-mine', now: NOW }))?.decision.runId).toBe('run-mine')
  })
})


describe('the sweep the recorder runs', () => {
  const quietLogger = { warn: (): void => {}, info: (): void => {} }

  it('reclaims expired files once a run is adopted, and leaves recent ones alone', async () => {
    const dir = await makeDir('adopt-sweep')
    const expired = await seedCheckpoint(dir, 'run-expired', {
      status: 'completed',
      ageMs: CHECKPOINT_PRUNE_LIMITS.retainMs.default + DAY_MS,
    })
    const fresh = await seedCheckpoint(dir, 'run-fresh', { status: 'completed', ageMs: 60_000 })
    const notes: string[] = []
    const recorder = createCheckpointRecorder({
      objective: 'prune sweep',
      directory: dir,
      intervalMs: 60_000,
      logger: { warn: (message: string) => { notes.push(message) }, info: (message: string) => { notes.push(message) } },
      schedule: () => 0,
      cancelSchedule: () => {},
    })
    try {
      recorder.adopt({ id: 'run-adopt-sweep' })
      await waitForGone(expired)
      expect(existsSync(fresh)).toBe(true)
      await waitForNote(notes, line => line.includes('prune') && line.includes('1 expired'))
      expect(notes.some(line => line.includes('prune') && line.includes('1 expired'))).toBe(true)
    } finally {
      recorder.dispose()
    }
  })

  it('keeps every file when pruning is switched off for the recorder', async () => {
    const dir = await makeDir('adopt-noprune')
    const expired = await seedCheckpoint(dir, 'run-expired', {
      status: 'completed',
      ageMs: CHECKPOINT_PRUNE_LIMITS.retainMs.default + DAY_MS,
    })
    const recorder = createCheckpointRecorder({
      objective: 'prune off',
      directory: dir,
      intervalMs: 60_000,
      logger: quietLogger,
      prune: false,
      schedule: () => 0,
      cancelSchedule: () => {},
    })
    try {
      recorder.adopt({ id: 'run-adopt-noprune' })
      await new Promise(resolve => { setTimeout(resolve, 200) })
      expect(existsSync(expired)).toBe(true)
    } finally {
      recorder.dispose()
    }
  })

  it('warns when the sweep cannot remove a file instead of treating it as success', async () => {
    const dir = await makeDir('adopt-stuck')
    await seedCheckpoint(dir, 'run-stuck', { status: 'completed', ageMs: CHECKPOINT_PRUNE_LIMITS.retainMs.default + DAY_MS })
    const notes: string[] = []
    const recorder = createCheckpointRecorder({
      objective: 'prune stuck',
      directory: dir,
      intervalMs: 60_000,
      logger: { warn: (message: string) => { notes.push(message) } },
      schedule: () => 0,
      cancelSchedule: () => {},
    })
    await chmod(dir, 0o555)
    try {
      recorder.adopt({ id: 'run-adopt-stuck' })
      const deadline = Date.now() + 5_000
      while (Date.now() < deadline) {
        if (notes.some(line => line.includes('could not remove'))) break
        await new Promise(resolve => { setTimeout(resolve, 20) })
      }
      expect(notes.some(line => line.includes('prune') && line.includes('could not remove'))).toBe(true)
    } finally {
      recorder.dispose()
      await chmod(dir, 0o755)
    }
  })

  it('sweeps with the recorder\'s own resume window: the cap reclaims only the oldest tail past it', async () => {
    const dir = await makeDir('adopt-window')
    const nineDays = await seedCheckpoint(dir, 'run-window-stale', { status: 'completed', ageMs: 9 * DAY_MS })
    const threeDays: string[] = []
    for (let index = 0; index < 128; index += 1) {
      threeDays.push(await seedCheckpoint(dir, `run-window-${index}`, { status: 'completed', ageMs: 3 * DAY_MS }))
    }
    const notes: string[] = []
    const recorder = createCheckpointRecorder({
      objective: 'prune window',
      directory: dir,
      intervalMs: 60_000,
      maxResumeAgeMs: 2 * DAY_MS,
      logger: { warn: (message: string) => { notes.push(message) }, info: (message: string) => { notes.push(message) } },
      schedule: () => 0,
      cancelSchedule: () => {},
    })
    try {
      recorder.adopt({ id: 'run-adopt-window' })
      await waitForGone(nineDays)
      await waitForNote(notes, line => line.includes('prune') && line.includes('1 expired'))
      expect(notes.some(line => line.includes('prune') && line.includes('1 expired'))).toBe(true)
      for (const path of threeDays) expect(existsSync(path)).toBe(true)
    } finally {
      recorder.dispose()
    }
  })

  it('sweeps a directory once per process: a second recorder on the same directory does not sweep again', async () => {
    const dir = await makeDir('adopt-second')
    const first = await seedCheckpoint(dir, 'run-first-expired', {
      status: 'completed',
      ageMs: CHECKPOINT_PRUNE_LIMITS.retainMs.default + DAY_MS,
    })
    const logger = { warn: (): void => {}, info: (): void => {} }
    const recorderOne = createCheckpointRecorder({
      objective: 'prune once',
      directory: dir,
      intervalMs: 60_000,
      logger,
      schedule: () => 0,
      cancelSchedule: () => {},
    })
    try {
      recorderOne.adopt({ id: 'run-second-one' })
      await waitForGone(first)
    } finally {
      recorderOne.dispose()
    }
    const second = await seedCheckpoint(dir, 'run-second-expired', {
      status: 'completed',
      ageMs: CHECKPOINT_PRUNE_LIMITS.retainMs.default + DAY_MS,
    })
    const recorderTwo = createCheckpointRecorder({
      objective: 'prune twice',
      directory: dir,
      intervalMs: 60_000,
      logger,
      schedule: () => 0,
      cancelSchedule: () => {},
    })
    try {
      recorderTwo.adopt({ id: 'run-second-two' })
      await new Promise(resolve => { setTimeout(resolve, 300) })
      expect(existsSync(second)).toBe(true)
    } finally {
      recorderTwo.dispose()
    }
  })
})
