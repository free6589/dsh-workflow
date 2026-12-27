
export interface ChildFailureFact {
  message: string
  code?: string
  status?: number
}

export interface ChildSessionVerdict {
  stopReason?: string
  failure?: ChildFailureFact
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : undefined
}

function readString(value: unknown, key: string): string | undefined {
  const record = asRecord(value)
  const read = record?.[key]
  return typeof read === 'string' && read !== '' ? read : undefined
}

function readStatus(value: unknown): number | undefined {
  const record = asRecord(value)
  const read = record?.['status']
  return typeof read === 'number' && Number.isFinite(read) ? read : undefined
}

export function failureFact(value: unknown): ChildFailureFact | undefined {
  const message = readString(value, 'message')
  if (message === undefined) return undefined
  const code = readString(value, 'code')
  const status = readStatus(value)
  return {
    message,
    ...code === undefined ? {} : { code },
    ...status === undefined ? {} : { status },
  }
}

function stopWordOf(reason: unknown): string | undefined {
  const kind = readString(reason, 'kind')
  switch (kind) {
    case 'completed': return 'completed'
    case 'aborted':
    case 'interrupted': return 'aborted'
    case 'blocked': return 'refusal'
    case 'max-tokens': return 'max-tokens'
    case 'error': return 'error'
    case 'forked': return 'aborted'
    case undefined: return undefined
    default: return 'error'
  }
}

function failureOfTurnEnd(reason: unknown): ChildFailureFact | undefined {
  return failureFact(asRecord(reason)?.['error'])
}

function failureOfAttempt(data: unknown): ChildFailureFact | undefined {
  const stream = asRecord(data)?.['stream']
  if (!Array.isArray(stream)) return undefined
  let found: ChildFailureFact | undefined
  for (const entry of stream) {
    const chunk = asRecord(asRecord(entry)?.['chunk'])
    if (chunk === undefined || chunk['type'] !== 'finish') continue
    const reason = asRecord(chunk['reason'])
    if (reason === undefined || reason['kind'] !== 'error') continue
    const fact = failureFact(reason['failure']) ?? failureFact(reason['error'])
    if (fact !== undefined) found = fact
  }
  return found
}

function eventsOf(session: unknown, fromSeq: number | undefined): readonly unknown[] {
  const read = asRecord(session)?.['snapshotEvents']
  if (typeof read === 'function') {
    try {
      const events = fromSeq === undefined
        ? (read as () => unknown).call(session)
        : (read as (from: number) => unknown).call(session, fromSeq)
      if (Array.isArray(events)) return events
    } catch {
    }
  }
  const own = asRecord(session)?.['ownEvents']
  if (typeof own !== 'function') return []
  try {
    const events = (own as () => unknown).call(session)
    return Array.isArray(events) ? events : []
  } catch {
    return []
  }
}

function foldVerdict(events: readonly unknown[]): ChildSessionVerdict | undefined {
  let verdict: ChildSessionVerdict | undefined
  let attemptFailure: ChildFailureFact | undefined
  for (const event of events) {
    const record = asRecord(event)
    if (record === undefined) continue
    const type = record['type']
    if (type === 'turn/end') {
      const reason = asRecord(record['data'])?.['reason']
      const stop = stopWordOf(reason)
      if (stop === undefined) continue
      const failure = failureOfTurnEnd(reason)
      verdict = { stopReason: stop, ...(failure === undefined ? {} : { failure }) }
      attemptFailure = undefined
      continue
    }
    if (type === 'assistant/attempt') {
      const fact = failureOfAttempt(record['data'])
      if (fact !== undefined) attemptFailure = fact
    }
  }
  if (verdict === undefined && attemptFailure !== undefined) {
    return { stopReason: 'error', failure: attemptFailure }
  }
  if (verdict !== undefined && verdict.failure === undefined && attemptFailure !== undefined) {
    return { ...verdict, failure: attemptFailure }
  }
  return verdict
}

export function sessionVerdict(session: unknown, fromSeq?: number): ChildSessionVerdict | undefined {
  if (session === undefined || session === null) return undefined
  try {
    const bounded = fromSeq === undefined ? undefined : foldVerdict(eventsOf(session, fromSeq))
    if (bounded !== undefined) return bounded
    return foldVerdict(eventsOf(session, undefined))
  } catch {
    return undefined
  }
}

export function sessionPosition(session: unknown): number | undefined {
  const read = asRecord(session)?.['seq']
  return typeof read === 'number' && Number.isFinite(read) ? read : undefined
}
