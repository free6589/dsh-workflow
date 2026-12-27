import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { hostname, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { openTaskboard, TaskboardError, TASKBOARD_LOCK_FILE } from '../src/taskboard/index.js'


let scratch: string

beforeAll(async () => {
  scratch = await mkdtemp(join(tmpdir(), 'taskboard-owner-'))
})

afterAll(async () => {
  await rm(scratch, { recursive: true, force: true })
})

function isTaskboardError(error: unknown, code: string): error is TaskboardError {
  return error instanceof TaskboardError && error.code === code
}

function captureWarnings(): { codes: string[], stop: () => void } {
  const codes: string[] = []
  const listener = (warning: Error): void => {
    codes.push((warning as Error & { code?: string }).code ?? warning.name)
  }
  process.on('warning', listener)
  return { codes, stop: () => process.off('warning', listener) }
}

async function flushWarnings(): Promise<void> {
  await new Promise((resolve) => setImmediate(resolve))
}

async function waitFor<T>(check: () => Promise<T | undefined> | T | undefined, what: string, timeoutMs = 10_000): Promise<T> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const value = await check()
    if (value !== undefined) return value
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`)
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

async function ageLock(path: string): Promise<void> {
  const ancient = new Date(0)
  await utimes(path, ancient, ancient)
}

async function lockExists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

function selfStartedAt(): number {
  return Date.now() - Math.round(process.uptime() * 1000)
}

describe('taskboard lock ownership', () => {
  it('reclaims a legacy bare-PID lock whose number now belongs to a live, unrelated process', async () => {
    const dir = join(scratch, 'legacy-live-pid')
    await mkdir(dir, { recursive: true })
    const lockPath = join(dir, TASKBOARD_LOCK_FILE)
    await writeFile(lockPath, `${process.pid}\n`, 'utf8')
    await ageLock(lockPath)

    const warnings = captureWarnings()
    try {
      const board = await openTaskboard(dir, { lockStaleMs: 50, lockTimeoutMs: 2_000 })
      const created = await board.create({ id: 'after-legacy', title: 'After legacy lock' })
      expect(created).toMatchObject({ status: 'pending', version: 1 })
      expect(await lockExists(lockPath)).toBe(false)
      expect((await openTaskboard(dir)).has('after-legacy')).toBe(true)
      await flushWarnings()
      expect(warnings.codes).toContain('legacy-lock')
    } finally {
      warnings.stop()
    }
  })

  it('reclaims a record whose PID was reused: same number, different nonce and start time', async () => {
    const dir = join(scratch, 'reused-pid-record')
    await mkdir(dir, { recursive: true })
    const lockPath = join(dir, TASKBOARD_LOCK_FILE)
    const stale = {
      pid: process.pid,
      nonce: 'faded0ldwriternonce',
      startedAt: selfStartedAt() - 60_000,
      host: hostname(),
    }
    await writeFile(lockPath, `${JSON.stringify(stale)}\n`, 'utf8')

    const board = await openTaskboard(dir, { lockStaleMs: 60_000, lockTimeoutMs: 200 })
    const created = await board.create({ id: 'after-reuse', title: 'After pid reuse' })
    expect(created.status).toBe('pending')
    expect(await lockExists(lockPath)).toBe(false)
    expect((await openTaskboard(dir)).has('after-reuse')).toBe(true)
  })

  it('does not steal an aged lock from a writer that is still running', async () => {
    const dir = join(scratch, 'live-record')
    await mkdir(dir, { recursive: true })
    const lockPath = join(dir, TASKBOARD_LOCK_FILE)
    const ready = join(scratch, 'live-record.ready')
    const holder = [
      "const { mkdirSync, readFileSync, writeFileSync } = require('node:fs')",
      "const { join } = require('node:path')",
      "const { hostname } = require('node:os')",
      'const dir = process.env.HOLD_DIR',
      'mkdirSync(dir, { recursive: true })',
      "const stat = readFileSync(`/proc/${process.pid}/stat`, 'utf8')",
      "const close = stat.lastIndexOf(')')",
      "const startTicks = stat.slice(close + 1).trim().split(/\\s+/)[19]",
      "const bootId = readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim()",
      'const record = {',
      '  pid: process.pid,',
      "  nonce: 'l1veh0lder000000',",
      '  startedAt: Date.now() - Math.round(process.uptime() * 1000),',
      '  host: hostname(),',
      '  bootId,',
      '  startTicks,',
      '}',
      "writeFileSync(join(dir, '.store.jsonl.lock'), `${JSON.stringify(record)}\\n`, 'utf8')",
      "writeFileSync(process.env.HOLD_READY, 'ready\\n', 'utf8')",
      'setInterval(() => {}, 60000)',
    ].join('\n')
    const child = spawn(process.execPath, ['-e', holder], {
      stdio: 'ignore',
      env: { ...process.env, HOLD_DIR: dir, HOLD_READY: ready },
    })
    const exited = new Promise((resolve) => child.once('exit', resolve))
    try {
      await waitFor(async () => (await lockExists(ready) ? true : undefined), 'the live lock holder')
      expect(await lockExists(lockPath)).toBe(true)
      await ageLock(lockPath)

      const board = await openTaskboard(dir, { lockStaleMs: 10, lockTimeoutMs: 120 })
      const blocked = await board.create({ id: 'must-not-steal', title: 'Must not steal' }).catch((cause: unknown) => cause)
      expect(isTaskboardError(blocked, 'io')).toBe(true)
      expect((blocked as TaskboardError).message).toContain('held by another writer')
      expect(await lockExists(lockPath)).toBe(true)
    } finally {
      child.kill('SIGKILL')
      await exited
      await rm(lockPath, { force: true })
    }
  })

  it('leaves a lock another writer replaced instead of deleting it on release', async () => {
    const dir = join(scratch, 'release-foreign')
    const board = await openTaskboard(dir)
    await mkdir(dir, { recursive: true })
    const lockPath = join(dir, TASKBOARD_LOCK_FILE)
    const mine = { pid: process.pid, nonce: 'myownacquire01', startedAt: selfStartedAt(), host: hostname() }
    const theirs = { ...mine, nonce: 'somebodyelse02' }
    await writeFile(lockPath, `${JSON.stringify(theirs)}\n`, 'utf8')

    const warnings = captureWarnings()
    try {
      const release = (board as unknown as { releaseLock(record: unknown): Promise<void> }).releaseLock.bind(board)
      await release(mine)
      expect(await lockExists(lockPath)).toBe(true)
      await flushWarnings()
      expect(warnings.codes).toContain('release-skipped')

      await writeFile(lockPath, 'halfwritten', 'utf8')
      await release(mine)
      expect(await lockExists(lockPath)).toBe(true)

      await writeFile(lockPath, `${JSON.stringify(theirs)}\n`, 'utf8')
      await release(theirs)
      expect(await lockExists(lockPath)).toBe(false)
      await release(theirs)
    } finally {
      warnings.stop()
      await rm(lockPath, { force: true })
    }
  })

  it('does not remove a lock that changed between the verdict and the removal', async () => {
    const dir = join(scratch, 'reap-changed')
    const board = await openTaskboard(dir)
    await mkdir(dir, { recursive: true })
    const lockPath = join(dir, TASKBOARD_LOCK_FILE)
    const abandoned = { pid: process.pid, nonce: 'abandonedwrite', startedAt: selfStartedAt() - 60_000, host: hostname() }
    const fresh = { pid: process.pid, nonce: 'freshwriter0000', startedAt: selfStartedAt(), host: hostname() }
    const api = board as unknown as {
      snapshotLock(): Promise<{ text: string, ino: number, dev: number, mtimeMs: number }>
      reapLock(record: unknown, seen: unknown): Promise<boolean>
    }

    await writeFile(lockPath, `${JSON.stringify(abandoned)}\n`, 'utf8')
    const seen = await api.snapshotLock()
    expect(await api.reapLock(abandoned, seen)).toBe(true)
    expect(await lockExists(lockPath)).toBe(false)

    await writeFile(lockPath, `${JSON.stringify(abandoned)}\n`, 'utf8')
    const stale = await api.snapshotLock()
    await writeFile(lockPath, `${JSON.stringify(fresh)}\n`, 'utf8')
    expect(await api.reapLock(abandoned, stale)).toBe(false)
    expect(await lockExists(lockPath)).toBe(true)

    await writeFile(lockPath, '1234\n', 'utf8')
    const legacySeen = await api.snapshotLock()
    await writeFile(lockPath, '5678\n', 'utf8')
    expect(await api.reapLock(undefined, legacySeen)).toBe(false)
    expect(await lockExists(lockPath)).toBe(true)
    await rm(lockPath, { force: true })
  })

  it('reloads for an observer, and applies an unguarded mutation to the row on disk', async () => {
    const dir = join(scratch, 'unguarded-cas')
    const first = await openTaskboard(dir)
    await first.create({ id: 'task-1', title: 'Honest CAS' })
    const observer = await openTaskboard(dir)

    await first.claim('task-1', 'agent-a')
    expect(observer.get('task-1').version).toBe(1)
    await observer.reload()
    expect(observer.get('task-1').version).toBe(2)

    await first.blockTask('task-1', { detail: 'waiting' })
    const applied = await observer.requeue('task-1')
    expect(applied).toMatchObject({ status: 'pending', owner: null, version: 4 })

    await first.create({ id: 'task-2', title: 'Guarded' })
    await observer.reload()
    await first.claim('task-2', 'agent-a')
    const stale = await observer.complete('task-2', 1).catch((cause: unknown) => cause)
    expect(isTaskboardError(stale, 'version-conflict')).toBe(true)
    expect((stale as TaskboardError).expectedVersion).toBe(1)
    expect((stale as TaskboardError).actualVersion).toBe(2)
  })
})
