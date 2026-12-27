
import {
  DISPATCHER_OPS,
  decideIntent,
  decideRawIntent,
  isAddressPath,
  isFullSubagentPath,
  resultRecipient,
  type DispatcherDecision,
  type DispatcherIntent,
  type DispatcherLifecycle,
  type DispatcherOp,
  type DispatcherRefusalCode,
  type DispatcherTask,
  type DispatcherTaskPatch,
  type TaskReader,
} from './policy.js'
import { DispatcherSession, type DispatcherResumeResult } from './session.js'
import { boardReader } from './board-reader.js'

export type {
  DispatcherDecision,
  DispatcherIntent,
  DispatcherLifecycle,
  DispatcherOp,
  DispatcherRefusalCode,
  DispatcherResumeResult,
  DispatcherTask,
  DispatcherTaskPatch,
  TaskReader,
}
export {
  DISPATCHER_OPS,
  decideIntent,
  decideRawIntent,
  DispatcherSession,
  boardReader,
  isAddressPath,
  isFullSubagentPath,
  resultRecipient,
}

export function createDispatcherSession(boardDir?: string): DispatcherSession {
  const session = new DispatcherSession(boardDir)
  session.start()
  return session
}

export function handleDispatcherIntent(
  session: DispatcherSession,
  intent: DispatcherIntent,
): Promise<DispatcherDecision> {
  return session.handle(intent)
}

export function handleDispatcherRawIntent(
  session: DispatcherSession,
  raw: Record<string, unknown>,
): Promise<DispatcherDecision> {
  return session.handleRaw(raw)
}

export function stopDispatcherSession(session: DispatcherSession): Promise<void> {
  return session.stop()
}

export function resumeDispatcherBoard(session: DispatcherSession): Promise<DispatcherResumeResult> {
  return session.resume()
}
