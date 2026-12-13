/**
 * Checkpoint retention and the stale-seed window (offline, deterministic).
 *
 * Two things are pinned here, because they are two halves of the same rule: a
 * checkpoint directory may not grow forever, and a file that survives must not
 * become a standing instruction to re-drive work nobody asked for any more.
 *
 * 1. `pruneCheckpoints` removes only what is *provably* dead — a checkpoint past
 *    the retention window, a temporary file left behind by a crashed write — and
 *    the oldest tail past the resume window when the directory is over its count
 *    cap. It never touches a file the resume scan could still replay, a live
 *    writer's file, a symlink, a directory or any entry whose name the writer
 *    did not produce.
 * 2. `findResumableCheckpoint` replays a seed only from a file inside the resume
 *    window **and** only when that file is the newest readable checkpoint for the
 *    session. The regression test at the top of §2 is the one that was red before
 *    this change: a finished run's file used to be skipped, so the scan fell
 *    through to an older unfinished file and replayed its seed on every later run
 *    of the same chat.
 *
 * Real files, real writer, no model and no clock dependency beyond file mtimes
 * that the test sets itself with `utimes`.
 */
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
/** One clock reading for the whole file; every mtime below is relative to it. */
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

/** Set a file's mtime to `NOW - ageMs`, which is the only clock the sweep reads. */
async function ageFile(path: string, ageMs: number): Promise<void> {
  const stamp = new Date(NOW - ageMs)
  await utimes(path, stamp, stamp)
}

interface SeedOptions {
  status?: CheckpointStatus
  tasks?: { id: string, status: CheckpointTaskStatus }[]
  sessionId?: string
  /** Age of the file's mtime, in milliseconds before `NOW`. */
  ageMs?: number
}

/** Write one real checkpoint through the real writer, then age it. */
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

/** Poll until the path is gone, so a fire-and-forget sweep is still testable. */
async function waitForGone(path: string, budgetMs = 5_000): Promise<void> {
  const deadline = Date.now() + budgetMs
  while (Date.now() < deadline) {
    if (!existsSync(path)) return
    await new Promise(resolve => { setTimeout(resolve, 20) })
  }
  throw new Error(`expected ${path} to be pruned within ${budgetMs} ms`)
}

/**
 * Poll until the notes the recorder logged contain a matching line.
 *
 * The sweep is fire-and-forget, and the note is logged in the promise
 * continuation of the unlink, so "the file is gone" does not mean "the note is
 * in the array": the unlink is visible to a synchronous `existsSync` before the
 * `rm` promise has resolved on the event loop. Asserting the log straight after
 * `waitForGone` therefore reads whatever turn the loop happened to be on.
 */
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

/* ------------------------------------------------- 1. retention (pruning) -- */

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

    // Only the regular, writer-produced checkpoint is gone; the symlink is left
    // alone (a sweep never follows or unlinks a link), and nothing else matches.
    expect(result.removed).toEqual([target])
    for (const name of unrelated) expect(existsSync(join(dir, name))).toBe(true)
    // The link is checked by name: its target was pruned, so `existsSync` would
    // follow the dangling link and answer about the target, not the link.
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

    // The cap (2) is exceeded, but only the two files past the resume window
    // (7 days by default) are reclaimable: `run-3` and `run-4` sit inside the
    // window, so the cap cannot touch them however few files it allows.
    expect(result.removed.sort()).toEqual([oldest, second].sort())
    expect(result.kept).toBe(2)
    expect(existsSync(third)).toBe(true)
    expect(existsSync(newest)).toBe(true)
  })

  it('keeps a directory over the default count cap when every checkpoint is still resumable', async () => {
    const dir = await makeDir('cap-128')
    // 130 real checkpoints aged between one hour and seven days: the whole
    // directory is a live resume candidate, so the default cap of 128 files
    // must not delete either of the two oldest.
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

    // 130 files against a cap of 128: the two index positions past the cap are
    // the stale files (the oldest tail), and both are past the resume window,
    // so they are exactly what the cap reclaims.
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
    // One file past the resume window but inside retention: on a complete
    // listing under the cap it would be reclaimable; on a truncated one the
    // index is meaningless, so it must stay.
    const stale = await seedCheckpoint(dir, 'run-truncated-stale', { ageMs: 8 * DAY_MS })

    const result = await pruneCheckpoints({ dir, now: NOW, maxFiles: 2, maxScanEntries: 3 })

    // An index taken over a partial listing names an arbitrary subset, so a cut
    // by index could drop a recent file while keeping an ancient one: only age
    // decides on a truncated sweep, and none of these is past retention.
    expect(result.truncated).toBe(true)
    expect(result.removed).toEqual([])
    for (const path of [...paths, stale]) expect(existsSync(path)).toBe(true)
  })

  it('never removes a recent file even when it is over the count cap', async () => {
    const dir = await makeDir('cap-floor')
    const fresh = await seedCheckpoint(dir, 'run-fresh', { ageMs: 60_000 })

    const result = await pruneCheckpoints({ dir, now: NOW, maxFiles: 1, retainMs: 60_000 })

    // Younger than `minAgeMs`: the age floor wins over both the window and the cap.
    expect(result.removed).toEqual([])
    expect(existsSync(fresh)).toBe(true)
  })

  it('collects a legacy-named file past the resume window under the count cap', async () => {
    // Older builds wrote `checkpoint-<runId>.json` without the digest. The
    // sweep's name rule matches both forms, and the cap path must be no
    // exception: an upgrade cannot leave the previous build's stale files
    // forever uncollectable just because retention has not elapsed yet.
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
    // Removing an entry needs write permission on the *directory*, not the
    // file: with the directory read-only every unlink fails, which is the
    // seam for "the sweep could not reclaim this" without faking the OS.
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
    // A pruned file can never be a resume candidate, and a resume candidate can
    // never be older than the retention window: the two defaults have to agree.
    expect(CHECKPOINT_PRUNE_LIMITS.retainMs.default).toBeGreaterThan(CHECKPOINT_WIRING_LIMITS.resumeAgeMs.default)
    // `writer.ts` repeats the resume-window default because importing
    // `./wiring.js` would be a dependency cycle; the copy is pinned here so the
    // two cannot drift apart silently.
    expect(CHECKPOINT_PRUNE_LIMITS.resumeAgeMs.default).toBe(CHECKPOINT_WIRING_LIMITS.resumeAgeMs.default)
  })
})

/* -------------------------------------- 2. the stale-seed replay guard ------ */

describe('resume window and stale-seed replay', () => {
  it('does not replay an older unfinished seed once a newer run in the same session finished', async () => {
    const dir = await makeDir('replay')
    // The outage: an unfinished run ten minutes ago.
    await seedCheckpoint(dir, 'run-crashed', {
      status: 'cancelled',
      tasks: [{ id: 'task-open', status: 'pending' }],
      sessionId: 'sess-replay',
      ageMs: 10 * 60_000,
    })
    // A later run in the same chat finished, so there is no pending outage left.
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
    // Older builds wrote `checkpoint-<runId>.json`; today's writer appends a
    // digest. Neither the scan nor the sweep may depend on the digest, or an
    // upgrade would strand the previous build's files forever.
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

    // The same file, once past retention, is collectable like any other.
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

/* ------------------------- 3. the production sweep on the run path --------- */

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
      // No real timer: the sweep is what this test drives, not the periodic write.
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
      // Give a sweep every chance to happen before asserting it did not.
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
    // Removing an entry needs write permission on the *directory*: read-only
    // makes every unlink fail. It must be in place before `adopt`, because the
    // sweep is fire-and-forget and would otherwise outrun the chmod.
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
    // The wiring hands the sweep the recorder's `maxResumeAgeMs` through
    // `boundedResumeAge`; this is the one case that drives that seam with a
    // window other than the 7-day default. 129 files against the default cap
    // of 128 leaves exactly one reclaimable slot, and it goes to the oldest
    // tail — the 9-day file — because 9 days is past the 2-day window this
    // recorder was built with (and still inside the 30-day retention window,
    // so the cap, not retention, is what reclaims it). The 3-day files are
    // also past the 2-day window, but the cap reclaims just enough slots,
    // oldest first, so every one of them stays.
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
    // A file that lands after the first sweep: the second recorder on the same
    // directory must not run another sweep, so this file stays whatever its age.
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
