
import { REPLAN_LIMITS } from './replan.js'

export const STEERING_TOOL_NAME = 'workflow_replan_intents'

export const STEERING_LIMITS = {
  maxQueued: REPLAN_LIMITS.maxIntents,
  intentChars: REPLAN_LIMITS.intentChars,
} as const

export interface SteeringIntent {
  id: string
  text: string
  atMs: number
}

export interface SteeringPull {
  intents: SteeringIntent[]
  dropped: number
}

export class SteeringQueue {
  private readonly pending: SteeringIntent[] = []
  private droppedCount = 0
  private sequence = 0

  constructor(readonly token: string) {}

  get size(): number {
    return this.pending.length
  }

  get dropped(): number {
    return this.droppedCount
  }

  push(text: string, nowMs: number = Date.now()): boolean {
    const trimmed = text.trim()
    if (trimmed === '') return false
    if (this.pending.length >= STEERING_LIMITS.maxQueued) {
      this.pending.shift()
      this.droppedCount += 1
    }
    this.sequence += 1
    this.pending.push({
      id: this.token + '-' + this.sequence,
      text: trimmed.slice(0, STEERING_LIMITS.intentChars),
      atMs: nowMs,
    })
    return true
  }

  take(): SteeringPull {
    const intents = this.pending.splice(0, this.pending.length)
    return { intents, dropped: this.droppedCount }
  }
}

const queues = new Map<string, SteeringQueue>()

const bySession = new Map<string, SteeringQueue>()

let tokenCounter = 0

export function mintSteeringToken(): string {
  tokenCounter += 1
  return `steer-${Date.now().toString(36)}-${tokenCounter}`
}

export function openSteering(
  sessionId: string,
  token: string = mintSteeringToken(),
): { token: string, queue: SteeringQueue } {
  const queue = new SteeringQueue(token)
  queues.set(token, queue)
  bySession.set(sessionId, queue)
  return { token, queue }
}

export function closeSteering(token: string): void {
  queues.delete(token)
  for (const [sessionId, queue] of bySession) {
    if (queue.token === token) bySession.delete(sessionId)
  }
}

export function closeAllSteering(): void {
  queues.clear()
  bySession.clear()
}

export function steeringForSession(sessionId: string): SteeringQueue | undefined {
  return bySession.get(sessionId)
}

export function pullSteering(token: unknown): SteeringPull {
  if (typeof token !== 'string' || token === '') return { intents: [], dropped: 0 }
  const queue = queues.get(token)
  if (queue === undefined) return { intents: [], dropped: 0 }
  return queue.take()
}
