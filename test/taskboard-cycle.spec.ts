import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { openTaskboard, TaskboardError, TASKBOARD_SCHEMA } from '../src/taskboard/index.js'


let scratch: string

beforeAll(async () => {
  scratch = await mkdtemp(join(tmpdir(), 'taskboard-cycle-'))
})

afterAll(async () => {
  await rm(scratch, { recursive: true, force: true })
})

function isTaskboardError(error: unknown, code: string): error is TaskboardError {
  return error instanceof TaskboardError && error.code === code
}

function canonical(value: unknown): string {
  if (value === null || value === undefined) return 'null'
  if (typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
  return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`).join(',')}}`
}

function lineChecksum(task: unknown): string {
  return createHash('sha256').update(canonical(task), 'utf8').digest('hex')
}

describe('taskboard dependency cycles', () => {
  it('refuses the edge that closes an A↔B loop and leaves the board unchanged', async () => {
    const dir = join(scratch, 'cycle-two')
    const board = await openTaskboard(dir)
    await board.create({ id: 'a', title: 'A' })
    await board.create({ id: 'b', title: 'B', blocked_by: ['a'] })
    const before = board.get('a')

    const error = await board.setDependencies('a', ['b']).catch((cause: unknown) => cause)
    expect(isTaskboardError(error, 'dependency-cycle')).toBe(true)
    expect((error as TaskboardError).cycle).toEqual(['a', 'b', 'a'])
    expect((error as TaskboardError).message).toContain('a -> b -> a')

    const after = board.get('a')
    expect(after.blocked_by).toEqual([])
    expect(after.version).toBe(before.version)
    expect((await openTaskboard(dir)).get('a').blocked_by).toEqual([])
  })

  it('refuses a three-node loop and names the whole path', async () => {
    const dir = join(scratch, 'cycle-three')
    const board = await openTaskboard(dir)
    await board.create({ id: 'a', title: 'A' })
    await board.create({ id: 'b', title: 'B', blocked_by: ['a'] })
    await board.create({ id: 'c', title: 'C', blocked_by: ['b'] })

    const error = await board.setDependencies('a', ['c']).catch((cause: unknown) => cause)
    expect(isTaskboardError(error, 'dependency-cycle')).toBe(true)
    expect((error as TaskboardError).cycle).toEqual(['a', 'b', 'c', 'a'])
    expect(board.get('a').blocked_by).toEqual([])
    expect((await openTaskboard(dir)).size).toBe(3)
  })

  it('refuses a loop that a newly created id would close onto an earlier row', async () => {
    const dir = join(scratch, 'cycle-create')
    const board = await openTaskboard(dir)
    await board.create({ id: 'x', title: 'X', blocked_by: ['ghost'] })

    const error = await board.create({ id: 'ghost', title: 'Ghost', blocked_by: ['x'] }).catch((cause: unknown) => cause)
    expect(isTaskboardError(error, 'dependency-cycle')).toBe(true)
    expect((error as TaskboardError).cycle).toEqual(['ghost', 'x', 'ghost'])
    expect(board.has('ghost')).toBe(false)
    expect((await openTaskboard(dir)).has('ghost')).toBe(false)
  })

  it('still allows a diamond, which is a shared predecessor and not a loop', async () => {
    const board = await openTaskboard(join(scratch, 'cycle-diamond'))
    await board.create({ id: 'a', title: 'A' })
    await board.create({ id: 'b', title: 'B', blocked_by: ['a'] })
    await board.create({ id: 'c', title: 'C', blocked_by: ['a'] })
    const joined = await board.create({ id: 'd', title: 'D', blocked_by: ['b', 'c'] })
    expect(joined.blocked_by).toEqual(['b', 'c'])
    const rewired = await board.setDependencies('d', ['c', 'b'])
    expect(rewired.blocked_by).toEqual(['c', 'b'])
  })

  it('lets a pending row in an old on-disk loop drop the edge that closes it', async () => {
    const dir = join(scratch, 'cycle-legacy')
    await mkdir(dir, { recursive: true })
    const stamp = '2026-12-01T00:00:00.000Z'
    const rows = [
      { id: 'a', title: 'A', blocked_by: ['b'] },
      { id: 'b', title: 'B', blocked_by: ['a'] },
      { id: 'c', title: 'C', blocked_by: [] },
    ].map(({ id, title, blocked_by }, index) => ({
      id,
      title,
      status: 'pending',
      owner: null,
      blocked_by,
      version: 1,
      seq: index + 1,
      createdAt: stamp,
      updatedAt: stamp,
      detail: null,
    }))
    const text = rows
      .map((task) => JSON.stringify({ schema: TASKBOARD_SCHEMA, checksum: lineChecksum(task), task }))
      .join('\n')
    await writeFile(join(dir, 'store.jsonl'), `${text}\n`, 'utf8')

    const board = await openTaskboard(dir)
    expect(board.size).toBe(3)
    for (const id of ['a', 'b']) {
      const stuck = await board.claim(id, 'agent-a').catch((cause: unknown) => cause)
      expect(isTaskboardError(stuck, 'dependency-blocked')).toBe(true)
    }

    const repaired = await board.setDependencies('a', [])
    expect(repaired.blocked_by).toEqual([])
    expect((await openTaskboard(dir)).get('a').blocked_by).toEqual([])

    await board.claim('a', 'agent-a')
    await board.complete('a')
    const released = await board.claim('b', 'agent-b')
    expect(released).toMatchObject({ status: 'in_progress', owner: 'agent-b' })
  })
})
