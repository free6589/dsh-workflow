import { mkdtemp, rm, utimes } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, describe, expect, it, vi } from 'vitest'

const readdirSyncMock = vi.hoisted(() => vi.fn())

vi.mock('node:fs', async () => {
  const actual = await vi.importActual<typeof import('node:fs')>('node:fs')
  return { ...actual, readdirSync: readdirSyncMock }
})

import { checkpointFile, readLatestCheckpointSync } from '../src/checkpoint/wiring.js'
import { writeCheckpoint } from '../src/checkpoint/writer.js'

const scratch: string[] = []

afterEach(async () => {
  readdirSyncMock.mockReset()
  await Promise.all(scratch.splice(0).map(dir => rm(dir, { recursive: true, force: true })))
})

async function makeCheckpoint(dir: string, runId: string, sessionId?: string): Promise<string> {
  const path = checkpointFile(runId, { dir })
  await writeCheckpoint(path, {
    run: {
      runId,
      objective: runId,
      status: 'cancelled',
      ...(sessionId === undefined ? {} : { sessionId }),
    },
    plan: { source: 'planner', tasks: [] },
    tasks: [{ id: runId + '-task', title: runId, status: 'pending', attempts: 1 }],
    time: { startedAtMs: 1, updatedAtMs: 1 },
    minContext: { objective: runId, digest: runId + '-digest' },
  })
  return path
}

describe('checkpoint status scan', () => {
  it('chooses the newest checkpoint even when directory enumeration puts it after the status window', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'workflow-checkpoint-status-'))
    scratch.push(dir)

    const names: string[] = []
    for (let index = 0; index < 24; index += 1) {
      const path = await makeCheckpoint(dir, 'old-' + String(index))
      names.push(path.split('/').pop()!)
    }
    const newest = await makeCheckpoint(dir, 'newest')
    names.push(newest.split('/').pop()!)

    const base = Date.now() - 100_000
    for (let index = 0; index < names.length; index += 1) {
      const path = join(dir, names[index]!)
      const stamp = new Date(base + index * 1_000)
      await utimes(path, stamp, stamp)
    }

    readdirSyncMock.mockReturnValue(names)
    const found = readLatestCheckpointSync({ dir })

    expect(found?.checkpoint.run.runId).toBe('newest')
  })

  it('reads a known run directly without scanning the checkpoint directory', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'workflow-checkpoint-status-direct-'))
    scratch.push(dir)

    const path = await makeCheckpoint(dir, 'direct-run', 'sess-direct')
    readdirSyncMock.mockImplementation(() => {
      throw new Error('directory scan should not happen')
    })

    const found = readLatestCheckpointSync({ dir, sessionId: 'sess-direct', runId: 'direct-run' })

    expect(found?.path).toBe(path)
    expect(found?.checkpoint.run.runId).toBe('direct-run')
  })

  it('does not accept a legacy checkpoint with no session id for a session-scoped status query', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'workflow-checkpoint-status-session-'))
    scratch.push(dir)

    const legacy = await makeCheckpoint(dir, 'legacy-without-session')
    const mine = await makeCheckpoint(dir, 'mine', 'sess-mine')

    const now = Date.now()
    await utimes(legacy, new Date(now + 10_000), new Date(now + 10_000))
    await utimes(mine, new Date(now), new Date(now))

    readdirSyncMock.mockReturnValue([
      legacy.split('/').pop()!,
      mine.split('/').pop()!,
    ])

    const found = readLatestCheckpointSync({ dir, sessionId: 'sess-mine' })

    expect(found?.checkpoint.run.runId).toBe('mine')
  })
})
