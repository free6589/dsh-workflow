/**
 * The one place that talks to the task board.
 *
 * The board is another plugin's Cordis service, not this package's dependency, so the
 * face is described structurally and resolved at call time: absent board means "export
 * the drafts and say so", never a crash on load. Nothing here imports the board's
 * package, because that would pin this plugin to another plugin's version.
 */
import type { Context } from '@deepseek-ai/cordis'
import type { HandoffCard } from './cards.js'

/** The board's service name (`@linxin666/dsh-client-ui-task-board` provides it). */
export const TASK_BOARD_SERVICE = 'taskBoard'

/** The slice of the board this plugin uses. Everything else on it is none of our business. */
export interface TaskBoardFace {
  /**
   * Apply one create. The board may answer synchronously or with a promise, which is
   * why the result is `unknown`: callers `await` it either way.
   */
  apply(requestId: string, action: { kind: 'create'; id: string; input: unknown }, initiator?: string): unknown
  /**
   * The board's own state, when the face exposes it. Read only to tell a card that is
   * already there from one this call just created: a board that replays a request id
   * answers normally, so "no throw" alone cannot mean "created".
   */
  snapshot?(): unknown
}

/** What one export did, as the tool answers it. */
export interface HandoffDelivery {
  /** Cards this call created. */
  created: string[]
  /**
   * Cards the board already held under that id: read from its snapshot, or reported by
   * the board itself when it refuses a duplicate id.
   */
  already: string[]
  /** Cards the board refused, and the board's own words. */
  refused: { cardId: string; message: string }[]
}

/**
 * Resolve the board, or nothing.
 *
 * A context that cannot look services up (a bare test context) and a profile without the
 * board both answer `undefined`; the caller degrades to drafts.
 * @param ctx - plugin context.
 * @returns the board face, or undefined when it is not there.
 */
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

/** The board's words for a taken card id. One classification; nothing else is parsed out of a refusal. */
const ALREADY = /already\s+exists|duplicate/i

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message
  return typeof error === 'string' ? error : String(error)
}

/**
 * The card ids the board already holds, when it can be asked.
 *
 * `apply` replays a repeated `requestId` and answers normally, so a second export of the
 * same run gets no error and would otherwise be counted as a fresh create. Reading the
 * board's own task list is what keeps that receipt truthful. A face without `snapshot`, a
 * board that throws, and a shape this plugin does not recognise all answer `undefined`,
 * which puts `createCards` back on "apply it and see".
 */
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

/**
 * Create every card, one `apply` each.
 *
 * A card the board already holds is reported as such without a second `apply`, so the
 * receipt says what happened rather than what was attempted. One refusal does not stop
 * the rest: a board that rejects one task's card has said nothing about the others, and a
 * half-delivered export is worth more than none.
 * @param board - the resolved board face.
 * @param cards - cards from `buildHandoffCards`.
 * @param initiator - the conversation the cards belong to, when the run had one.
 * @returns what was created, what was already there, and what was refused.
 */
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
