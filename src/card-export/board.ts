import type { Context } from '@deepseek-ai/cordis'
import type { HandoffCard } from './cards.js'

export const TASK_BOARD_SERVICE = 'taskBoard'

export interface TaskBoardFace {
  apply(requestId: string, action: { kind: 'create'; id: string; input: unknown }, initiator?: string): unknown
  snapshot?(): unknown
}

export interface HandoffDelivery {
  created: string[]
  already: string[]
  refused: { cardId: string; message: string }[]
}

export function boardOf(ctx: Context): TaskBoardFace | undefined {
  try {
    const get = (ctx as unknown as { get?: unknown }).get
    if (typeof get !== 'function') return undefined
    const board = (get as (key: string) => unknown).call(ctx, TASK_BOARD_SERVICE) as Partial<TaskBoardFace> | null | undefined
    if (board === undefined || board === null) return undefined
    return typeof board.apply === 'function' ? board as TaskBoardFace : undefined
  } catch {
    return undefined
  }
}

const ALREADY = /already\s+exists|duplicate/i

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message
  return typeof error === 'string' ? error : String(error)
}

function idsOn(board: TaskBoardFace): Set<string> | undefined {
  const snapshot = board.snapshot
  if (typeof snapshot !== 'function') return undefined
  try {
    const value = (snapshot as () => unknown).call(board)
    if (value === null || typeof value !== 'object') return undefined
    const tasks = (value as { tasks?: unknown }).tasks
    if (!Array.isArray(tasks)) return undefined
    const ids = new Set<string>()
    for (const task of tasks) {
      if (task === null || typeof task !== 'object') continue
      const id = (task as { id?: unknown }).id
      if (typeof id === 'string') ids.add(id)
    }
    return ids
  } catch {
    return undefined
  }
}

export async function createCards(
  board: TaskBoardFace,
  cards: HandoffCard[],
  initiator?: string,
): Promise<HandoffDelivery> {
  const delivery: HandoffDelivery = { created: [], already: [], refused: [] }
  const present = idsOn(board)
  for (const card of cards) {
    if (present !== undefined && present.has(card.cardId)) {
      delivery.already.push(card.cardId)
      continue
    }
    try {
      await board.apply(card.requestId, { kind: 'create', id: card.cardId, input: card.input }, initiator)
      delivery.created.push(card.cardId)
    } catch (error) {
      const message = messageOf(error)
      if (ALREADY.test(message)) delivery.already.push(card.cardId)
      else delivery.refused.push({ cardId: card.cardId, message })
    }
  }
  return delivery
}
