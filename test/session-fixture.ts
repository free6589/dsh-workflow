import { buildSessionHeader, checkSessionLog } from '@deepseek-ai/dsh-session'
import type { SessionEvent, SessionHeader, SessionId } from '@deepseek-ai/dsh-session'
import { ArraySessionData } from '@deepseek-ai/dsh-session-data'
import { Session } from '@deepseek-ai/dsh-session-store'

export interface SessionFixtureOptions {
  readonly header?: SessionHeader
  readonly seed?: readonly SessionEvent[]
}

export function createSession(id: string, options: SessionFixtureOptions = {}): Session {
  const header = options.header ?? buildSessionHeader(id as SessionId)
  const log = checkSessionLog(id as SessionId, header, options.seed, undefined, 'snapshot')
  const data = new ArraySessionData(log, {} as never)
  return Session.fromData(data, { mode: 'create' })
}
