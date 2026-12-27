
import type { Session } from '@deepseek-ai/dsh-session'
import { readModeRecord } from './mode.js'

export const QUESTION_REPLY_SOURCE_KIND = 'user-question-reply'

type Source = { kind?: unknown } | undefined

export function isUserAuthoredSource(source: Source): boolean {
  return source?.kind === 'user' || source?.kind === QUESTION_REPLY_SOURCE_KIND
}

export function isQuestionReplySource(source: Source): boolean {
  return source?.kind === QUESTION_REPLY_SOURCE_KIND
}

export function startsTurn(source: Source): boolean {
  return source?.kind === 'user'
}

export const BLOCK_ADMISSION_ENFORCED = true

export function canAcceptBlock(session: Session | undefined): boolean {
  if (!BLOCK_ADMISSION_ENFORCED) return true
  return canAcceptBlockWhenEnforced(session)
}

export function canAcceptBlockWhenEnforced(session: Session | undefined): boolean {
  const record = readModeRecord(session)
  if (record === undefined || record.enabled !== true) return false
  const mode: string | undefined = record.workflowMode
  return mode !== 'off'
}
