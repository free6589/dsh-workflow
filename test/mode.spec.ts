import { describe, expect, it, vi } from 'vitest'
import { appendPluginRecord, pluginRecordOf } from '@deepseek-ai/dsh-session-store'
import type { Session } from '@deepseek-ai/dsh-session'
import { createSession } from './session-fixture.js'
import { MODE_RECORD, isModeRecord, readModeRecord, setMode } from '../src/mode.js'
import type { ModeRecord, SetModeResult } from '../src/mode.js'

function modeRecord(enabled: boolean, turn = 1, setBy = 'command:/workflow'): ModeRecord {
  return { v: 1, enabled, turn, setBy }
}

function warningLogger(): { messages: string[], logger: { warn: (message: string) => void } } {
  const messages: string[] = []
  return { messages, logger: { warn: (message: string) => { messages.push(message) } } }
}

describe('readModeRecord', () => {
  it('returns undefined when nothing is recorded or no session exists', () => {
    expect(readModeRecord(undefined)).toBeUndefined()
    expect(readModeRecord(createSession('sess-mode-empty' as never))).toBeUndefined()
    const bare = { ownEvents: () => [] } as unknown as Session
    expect(readModeRecord(bare)).toBeUndefined()
  })

  it('whole-value-replace: the last write wins (on then off)', () => {
    const session = createSession('sess-mode-on-off' as never)
    setMode(session, modeRecord(true, 1, 'command:/workflow'))
    setMode(session, modeRecord(false, 2, 'command:/workflow off'))
    const current = readModeRecord(session)
    expect(current).toEqual({ v: 1, enabled: false, turn: 2, setBy: 'command:/workflow off' })
  })

  it('whole-value-replace: the last write wins (off then on)', () => {
    const session = createSession('sess-mode-off-on' as never)
    setMode(session, modeRecord(false, 1, 'config:default'))
    setMode(session, modeRecord(true, 2, 'command:/workflow'))
    expect(readModeRecord(session)).toEqual(modeRecord(true, 2, 'command:/workflow'))
  })

  it('ignores records a revalidation rejects and keeps the last valid one', () => {
    const session = createSession('sess-mode-malformed' as never)
    setMode(session, modeRecord(false, 3, 'command:/workflow off'))
    const malformed: unknown[] = [
      { v: 2, enabled: true, turn: 4, setBy: 'command:/workflow' },
      { v: 0, enabled: true, turn: 4, setBy: 'command:/workflow' },
      { v: 1, enabled: 'yes', turn: 4, setBy: 'command:/workflow' },
      { v: 1, enabled: true, turn: '4', setBy: 'command:/workflow' },
      { v: 1, enabled: true, turn: null, setBy: 'command:/workflow' },
      { v: 1, enabled: true, turn: 4, setBy: 7 },
      { v: 1, enabled: true, turn: 4 },
      'not a record',
      null,
    ]
    for (const data of malformed) appendPluginRecordUnchecked(session, data)
    const current = readModeRecord(session)
    expect(current).toEqual(modeRecord(false, 3, 'command:/workflow off'))
    expect(current?.turn).toBe(3)
  })

  it('returns undefined when only malformed records exist', () => {
    const session = createSession('sess-mode-only-bad' as never)
    appendPluginRecordUnchecked(session, { v: 2, enabled: true, turn: 1, setBy: 'command:/workflow' })
    expect(readModeRecord(session)).toBeUndefined()
  })
})

describe('isModeRecord', () => {
  it('accepts a well-formed record', () => {
    expect(isModeRecord(modeRecord(true))).toBe(true)
  })

  it('rejects every malformed shape', () => {
    const rejected: unknown[] = [
      undefined,
      null,
      'workflow',
      42,
      { v: 0, enabled: true, turn: 1, setBy: 'x' },
      { v: '1', enabled: true, turn: 1, setBy: 'x' },
      { v: 1, enabled: 'yes', turn: 1, setBy: 'x' },
      { v: 1, turn: 1, setBy: 'x' },
      { v: 1, enabled: true, turn: Number.NaN, setBy: 'x' },
      { v: 1, enabled: true, turn: Number.POSITIVE_INFINITY, setBy: 'x' },
      { v: 1, enabled: true, turn: '1', setBy: 'x' },
      { v: 1, enabled: true, turn: 1, setBy: 7 },
      { v: 1, enabled: true, turn: 1 },
    ]
    for (const value of rejected) expect(isModeRecord(value)).toBe(false)
  })
})

describe('workflowMode', () => {
  it('accepts absent, full and triage, and rejects any other value', () => {
    expect(isModeRecord(modeRecord(true))).toBe(true)
    expect(isModeRecord({ ...modeRecord(true), workflowMode: 'full' })).toBe(true)
    expect(isModeRecord({ ...modeRecord(true), workflowMode: 'triage' })).toBe(true)
    expect(isModeRecord({ ...modeRecord(true), workflowMode: 'front-desk' })).toBe(false)
    expect(isModeRecord({ ...modeRecord(true), workflowMode: null })).toBe(false)
  })

  it('reads back the shape a command wrote', () => {
    const session = createSession('sess-mode-shape' as never)
    setMode(session, { v: 1, enabled: true, turn: 1, setBy: 'command:/workflow', workflowMode: 'full' })
    expect(readModeRecord(session)?.workflowMode).toBe('full')
  })
})

describe('setMode', () => {
  it('commits one durable plugin record the readers can revalidate', () => {
    const session = createSession('sess-mode-commit' as never)
    setMode(session, modeRecord(true, 1, 'command:/workflow'))
    const committed = session.ownEvents()
      .map(event => pluginRecordOf(event))
      .filter(record => record !== undefined && record.type === MODE_RECORD)
      .map(record => record!.data)
    expect(committed).toHaveLength(1)
    expect(isModeRecord(committed[0])).toBe(true)
  })

  it('reports ok only for a write the readers can see', () => {
    const session = createSession('sess-mode-ok' as never)
    const result = setMode(session, { v: 1, enabled: true, turn: 1, setBy: 'command:/workflow', workflowMode: 'full' })
    expect(result).toEqual({ ok: true })
    expect(readModeRecord(session)?.enabled).toBe(true)
  })

  it('warns and continues when the session refuses the record', () => {
    const broken = {
      ownEvents: () => [],
      append() {
        throw new Error('read-only session')
      },
    } as unknown as Session
    const { messages, logger } = warningLogger()
    let result: SetModeResult | undefined
    expect(() => { result = setMode(broken, modeRecord(true, 1, 'command:/workflow'), logger) }).not.toThrow()
    expect(messages.some(message => message.includes('mode record not persisted'))).toBe(true)
    expect(messages.some(message => message.includes('command:/workflow'))).toBe(true)
    expect(result?.ok).toBe(false)
    expect(result?.reason).toContain('instance of class Session')
  })

  it('reports failure when the append is accepted but the record is not readable back', () => {
    const session = createSession('sess-mode-unreadable' as never)
    Object.defineProperty(session, 'ownEvents', { value: () => [], configurable: true })
    const { messages, logger } = warningLogger()
    const result = setMode(session, { v: 1, enabled: true, turn: 1, setBy: 'command:/workflow' }, logger)
    expect(result).toEqual({ ok: false, reason: 'the record was not readable back' })
    expect(messages.some(message => message.includes('the record was not readable back'))).toBe(true)
  })

  it('reports failure when the readers still show the previous record', () => {
    const session = createSession('sess-mode-stale' as never)
    setMode(session, modeRecord(false, 1, 'command:/workflow off'))
    const staleLog = session.ownEvents()
    Object.defineProperty(session, 'ownEvents', { value: () => staleLog, configurable: true })
    const result = setMode(session, modeRecord(true, 2, 'command:/workflow'))
    expect(result.ok).toBe(false)
    expect(result.reason).toBe('the session still reads a different record')
    expect(readModeRecord(session)?.enabled).toBe(false)
  })

  it('never throws when the logger itself is absent or minimal', () => {
    const broken = {
      ownEvents: () => [],
      append() {
        throw new Error('read-only session')
      },
    } as unknown as Session
    expect(() => setMode(broken, modeRecord(true))).not.toThrow()
    expect(() => setMode(broken, modeRecord(true), {})).not.toThrow()
  })

  it('returns silently when the session is unavailable or cannot append', () => {
    const warn = vi.fn()
    expect(setMode(undefined, modeRecord(true), { warn })).toEqual({
      ok: false,
      reason: 'the session cannot persist plugin records',
    })
    const bare = { ownEvents: () => [] } as unknown as Session
    expect(setMode(bare, modeRecord(true), { warn })).toEqual({
      ok: false,
      reason: 'the session cannot persist plugin records',
    })
    expect(warn).not.toHaveBeenCalled()
  })
})

function appendPluginRecordUnchecked(session: Session, data: unknown): void {
  appendPluginRecord(session, MODE_RECORD, data as ModeRecord)
}
