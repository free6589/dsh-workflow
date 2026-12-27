import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  DispatcherSession,
  createDispatcherSession,
  handleDispatcherIntent,
  resumeDispatcherBoard,
} from '../src/dispatcher/dispatcher.js'
import { openTaskboard } from '../src/taskboard/index.js'

let scratch: string

beforeAll(async () => {
  scratch = await mkdtemp(join(tmpdir(), 'dispatcher-board-'))
})

afterAll(async () => {
  await rm(scratch, { recursive: true, force: true })
})

describe('DispatcherSession on the TaskBoard store', () => {
  it('persists creates to store.jsonl (never board.json) and reloads them', async () => {
    const dir = join(scratch, 'persist')
    const session = createDispatcherSession(dir)
    const created = await handleDispatcherIntent(session, {
      op: 'create',
      id: 't1',
      title: 'Fake persist me',
      owner: 'lead/agent-a',
      objective: 'fake objective',
    })
    expect(created.ok).toBe(true)
    expect(session.get('t1')).toMatchObject({ id: 't1', objective: 'fake objective' })

    const files = await readdir(dir)
    expect(files).toContain('store.jsonl')
    expect(files).not.toContain('board.json')

    const raw = await openTaskboard(dir)
    expect(raw.get('t1')).toMatchObject({
      id: 't1',
      title: 'Fake persist me',
      status: 'pending',
      owner: 'lead/agent-a',
    })

    const second = new DispatcherSession(dir)
    const resumed = await resumeDispatcherBoard(second)
    expect(resumed).toMatchObject({ restored: true, tasks: 1 })
    expect(second.get('t1')).toMatchObject({
      id: 't1',
      title: 'Fake persist me',
      status: 'pending',
      owner: 'lead/agent-a',
    })
  })

  it('reads a missing id as undefined through the adapter', async () => {
    const session = createDispatcherSession(join(scratch, 'missing'))
    const created = await handleDispatcherIntent(session, {
      op: 'create',
      id: 't1',
      title: 'Fake present',
    })
    expect(created.ok).toBe(true)
    expect(session.has('ghost')).toBe(false)
    expect(session.get('ghost')).toBeUndefined()
  })

  it('keeps a mark-blocked reason across a reload via the board detail', async () => {
    const dir = join(scratch, 'blocked-reason')
    const session = createDispatcherSession(dir)
    expect((await handleDispatcherIntent(session, {
      op: 'create',
      id: 't9',
      title: 'Fake stuck',
    })).ok).toBe(true)
    const blocked = await handleDispatcherIntent(session, {
      op: 'mark-blocked',
      id: 't9',
      reason: 'fake waiting on store',
    })
    expect(blocked.ok).toBe(true)
    expect(session.get('t9')).toMatchObject({
      status: 'blocked',
      blockedReason: 'fake waiting on store',
    })

    const second = new DispatcherSession(dir)
    await resumeDispatcherBoard(second)
    expect(second.get('t9')).toMatchObject({
      status: 'blocked',
      blockedReason: 'fake waiting on store',
    })
  })

  it('refuses a second mark-blocked on an already-blocked row without throwing or changing its reason', async () => {
    const session = createDispatcherSession()
    expect((await handleDispatcherIntent(session, {
      op: 'create',
      id: 'blocked-twice',
      title: 'Blocked twice',
    })).ok).toBe(true)
    expect((await handleDispatcherIntent(session, {
      op: 'mark-blocked',
      id: 'blocked-twice',
      reason: 'first reason',
    })).ok).toBe(true)

    const second = await handleDispatcherIntent(session, {
      op: 'mark-blocked',
      id: 'blocked-twice',
      reason: 'replacement reason',
    })
    expect(second.ok).toBe(false)
    if (second.ok) return
    expect(second.code).toBe('invalid:already-blocked')
    expect(session.get('blocked-twice')).toMatchObject({
      status: 'blocked',
      blockedReason: 'first reason',
    })
  })

  it('clears the floor on stop: reads empty until resume restores truth', async () => {
    const dir = join(scratch, 'stop-clears')
    const session = createDispatcherSession(dir)
    expect((await handleDispatcherIntent(session, {
      op: 'create',
      id: 't1',
      title: 'Fake staged',
      owner: 'lead/agent-a',
      objective: 'fake objective',
    })).ok).toBe(true)
    await session.stop()
    expect(session.list()).toEqual([])
    expect(session.get('t1')).toBeUndefined()

    const resumed = await resumeDispatcherBoard(session)
    expect(resumed).toMatchObject({ restored: true, tasks: 1 })
    expect(session.get('t1')).toMatchObject({
      id: 't1',
      title: 'Fake staged',
      status: 'pending',
      owner: 'lead/agent-a',
    })
  })
})
