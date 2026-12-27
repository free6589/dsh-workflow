
import type { Session } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-session/types'
import { appendPluginRecord, pluginRecordOf } from '@deepseek-ai/dsh-session-store'

export const MODE_RECORD = 'plugin:dsh-workflow/mode'

export interface ModeRecord {
  v: 1
  enabled: boolean
  turn: number
  setBy: string
  workflowMode?: 'full' | 'triage'
}

declare module '@deepseek-ai/dsh-session/types' {
  interface PluginRecordMap {
    'plugin:dsh-workflow/mode': ModeRecord
  }
}

export function isModeRecord(value: unknown): value is ModeRecord {
  if (typeof value !== 'object' || value === null) return false
  const record = value as Partial<ModeRecord>
  return record.v === 1
    && typeof record.enabled === 'boolean'
    && typeof record.turn === 'number'
    && Number.isFinite(record.turn)
    && typeof record.setBy === 'string'
    && (record.workflowMode === undefined || record.workflowMode === 'full' || record.workflowMode === 'triage')
}

export function readModeRecord(session: Session | undefined): ModeRecord | undefined {
  if (session === undefined || typeof session.ownEvents !== 'function') return undefined
  let current: ModeRecord | undefined
  for (const event of session.ownEvents()) {
    const record = pluginRecordOf(event)
    if (record === undefined || record.type !== MODE_RECORD) continue
    const data = (record as { data?: unknown }).data
    if (isModeRecord(data)) current = data
  }
  return current
}

export interface SetModeResult {
  ok: boolean
  reason?: string
}

function sameModeRecord(left: ModeRecord, right: ModeRecord): boolean {
  return left.v === right.v
    && left.enabled === right.enabled
    && left.turn === right.turn
    && left.setBy === right.setBy
    && (left.workflowMode ?? undefined) === (right.workflowMode ?? undefined)
}

export function setMode(
  session: Session | undefined,
  record: ModeRecord,
  logger?: { warn?(message: string): void },
): SetModeResult {
  if (session === undefined || typeof session.append !== 'function') {
    return { ok: false, reason: 'the session cannot persist plugin records' }
  }
  try {
    appendPluginRecord(session, MODE_RECORD, record)
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    logger?.warn?.(`mode record not persisted (${record.setBy}): ${detail}`)
    return { ok: false, reason: detail }
  }
  const current = readModeRecord(session)
  const detail = current === undefined
    ? 'the record was not readable back'
    : sameModeRecord(current, record) ? undefined : 'the session still reads a different record'
  if (detail !== undefined) {
    logger?.warn?.(`mode record not persisted (${record.setBy}): ${detail}`)
    return { ok: false, reason: detail }
  }
  return { ok: true }
}
