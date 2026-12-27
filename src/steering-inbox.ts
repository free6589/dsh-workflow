
import { steeringForSession } from './steering.js'
import type { SteeringQueue } from './steering.js'

export const STEERING_INBOX_EVENT = 'agent/inbox/inserted' as const

export const STEERING_INBOX_SEEN = 64

export interface SteeringInboxInput {
  ctx: unknown
  logger: { warn(message: string): void, info?(message: string): void }
  now?: () => number
}

interface InsertedPayload {
  agent?: { session?: { id?: unknown } }
  message?: {
    id?: unknown
    role?: unknown
    source?: { kind?: unknown }
    content?: unknown
  }
}

function textOf(content: unknown): string {
  if (!Array.isArray(content)) return ''
  const parts: string[] = []
  for (const block of content) {
    if (block === null || typeof block !== 'object') continue
    const candidate = block as { type?: unknown, text?: unknown }
    if (candidate.type !== 'text' || typeof candidate.text !== 'string') continue
    parts.push(candidate.text)
  }
  return parts.join('\n').trim()
}

function isHumanPrompt(message: InsertedPayload['message']): boolean {
  if (message === undefined) return false
  if (message.role !== 'user') return false
  const kind = message.source?.kind
  return kind === 'user'
}

export function installSteeringInbox(input: SteeringInboxInput): () => void {
  const { ctx, logger } = input
  const now = input.now ?? (() => Date.now())
  const host = ctx as { on?: (event: string, handler: unknown) => unknown }
  if (typeof host.on !== 'function') return () => {}

  const seen = new Set<string>()
  const seenOrder: string[] = []

  const remember = (id: string): void => {
    seen.add(id)
    seenOrder.push(id)
    while (seenOrder.length > STEERING_INBOX_SEEN) {
      const dropped = seenOrder.shift()
      if (dropped !== undefined) seen.delete(dropped)
    }
  }

  const handle = (payload: InsertedPayload): void => {
    try {
      if (!isHumanPrompt(payload?.message)) return
      const sessionId = payload.agent?.session?.id
      if (typeof sessionId !== 'string' || sessionId === '') return
      const queue: SteeringQueue | undefined = steeringForSession(sessionId)
      if (queue === undefined) return
      const id = payload.message?.id
      if (typeof id === 'string' && id !== '') {
        if (seen.has(id)) return
        remember(id)
      }
      const text = textOf(payload.message?.content)
      if (text === '') return
      if (!queue.push(text, now())) return
      logger.info?.(`steering: a message in this session joined the running workflow's queue (${queue.size} pending)`)
    } catch (error) {
      logger.warn(`steering: could not queue a message for the running workflow: ${String(error)}`)
    }
  }

  const dispose = host.on(STEERING_INBOX_EVENT, handle)
  return typeof dispose === 'function' ? dispose as () => void : () => {}
}
