/**
 * Task-board snapshot → the cards one run should take.
 *
 * The board is another plugin's service, so the snapshot is read structurally and every
 * field is checked before it is used: an unknown shape answers `unreadable` instead of
 * throwing, because a missing board must not take the caller's turn down with it.
 *
 * Selection has one job: keep the cards that can be run now, in a stable order, and say
 * why each card that could have been run was not. It decides nothing about what a card
 * means — `./plan.ts` reads the card's own text for that.
 */

/** The slice of one board task this module reads. Anything else on the record is ignored. */
export interface BoardCard {
  id: string
  title: string
  description: string
  prompt: string
  status: string
  tags?: { name?: unknown }[]
  freeze?: { goal?: unknown; progress?: unknown; next?: unknown }
  archivedAt?: unknown
  hidden?: unknown
}

/** What the caller asked to take. Every field is optional; no field means "every `todo` card". */
export interface SelectOptions {
  /** Exact card ids, in the order the run should take them. Overrides the board-order scan. */
  cardIds?: readonly string[]
  /** Only cards carrying this tag name (trimmed, exact). */
  tag?: string
  /** Only cards whose id starts with this prefix. */
  idPrefix?: string
  /**
   * Upper bound on cards. A value below 1, or one that is not finite, means no bound:
   * the caller's own cap is applied by the run's configuration, never guessed here.
   */
  limit?: number
}

/** A card this call did not run, with the reason stated in the board's own terms. */
export interface SelectSkip {
  cardId: string
  title: string
  why: string
}

/** What one selection found. */
export interface Selection {
  /** Cards to run, in the order the run should take them. */
  cards: BoardCard[]
  /**
   * Cards the call left out, each with a reason.
   *
   * A board scan considers every card on the board, so a card on another column, an
   * archived or hidden one, one a filter did not match and one over the cap are all named
   * here: nothing is dropped without a line. A named-id call considers only the ids it was
   * given — a card it did not name is not a skip, it is simply not part of the question.
   */
  skipped: SelectSkip[]
  /** Why the snapshot could not be read at all, when it could not. */
  unreadable?: string
}

/** One trimmed string, or '' for anything that is not a string. */
function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * The board's own tag list, kept only as names.
 *
 * A tag's `promptPrefix` is the board's business: this module filters on the label the
 * reader sees and never re-applies a prefix the board would have prepended itself.
 */
function tagNamesOf(value: unknown): { name?: unknown }[] | undefined {
  if (!Array.isArray(value)) return undefined
  return value.filter((tag): tag is { name?: unknown } => tag !== null && typeof tag === 'object')
}

/**
 * One task record, normalized.
 * @param value - a task from the board snapshot.
 * @returns the card, or undefined when it carries no usable id.
 */
function cardOf(value: unknown): BoardCard | undefined {
  if (value === null || typeof value !== 'object') return undefined
  const record = value as Record<string, unknown>
  const id = text(record.id)
  if (id === '') return undefined
  const freeze = record.freeze !== null && typeof record.freeze === 'object'
    ? record.freeze as Record<string, unknown>
    : undefined
  const tags = tagNamesOf(record.tags)
  return {
    id,
    title: text(record.title),
    description: typeof record.description === 'string' ? record.description : '',
    prompt: typeof record.prompt === 'string' ? record.prompt : '',
    status: text(record.status),
    ...tags === undefined ? {} : { tags },
    ...freeze === undefined ? {} : { freeze: { goal: freeze.goal, progress: freeze.progress, next: freeze.next } },
    ...record.archivedAt === undefined ? {} : { archivedAt: record.archivedAt },
    ...record.hidden === undefined ? {} : { hidden: record.hidden },
  }
}

/**
 * The task list inside a board snapshot.
 * @param snapshot - whatever the board's `snapshot()` answered.
 * @returns the cards, or undefined when the shape is not one this module can read.
 */
function cardsOf(snapshot: unknown): BoardCard[] | undefined {
  if (snapshot === null || typeof snapshot !== 'object') return undefined
  const tasks = (snapshot as { tasks?: unknown }).tasks
  if (!Array.isArray(tasks)) return undefined
  const cards: BoardCard[] = []
  for (const task of tasks) {
    const card = cardOf(task)
    if (card !== undefined) cards.push(card)
  }
  return cards
}

/** Whether a card is on a column at all: an archived or hidden card is not on the board. */
function offBoard(card: BoardCard): string | undefined {
  if (card.archivedAt !== undefined && card.archivedAt !== null) return 'the card is archived'
  if (card.hidden === true) return 'the card is hidden off the board'
  return undefined
}

/**
 * Why this card cannot be taken right now, ignoring the caller's filters.
 * @param card - one board card.
 * @returns the reason, or undefined when the card is runnable.
 */
function blockedBy(card: BoardCard): string | undefined {
  const off = offBoard(card)
  if (off !== undefined) return off
  if (card.status === '') return 'the card carries no status'
  if (card.status !== 'todo') return 'its status is ' + card.status + ', not todo'
  return undefined
}

function hasTag(card: BoardCard, tag: string): boolean {
  return (card.tags ?? []).some(entry => text(entry.name) === tag)
}

/** The caller's cap, or undefined when it named no usable one. */
function limitOf(limit: number | undefined): number | undefined {
  return limit !== undefined && Number.isFinite(limit) && limit >= 1 ? Math.trunc(limit) : undefined
}

/**
 * Select the cards one run should take.
 * @param snapshot - the board's `snapshot()` value.
 * @param opts - ids, tag, prefix and cap; empty means every `todo` card, in board order.
 * @returns the cards in run order, and one line per card left out and why.
 */
export function selectCards(snapshot: unknown, opts: SelectOptions = {}): Selection {
  const cards = cardsOf(snapshot)
  if (cards === undefined) {
    return { cards: [], skipped: [], unreadable: 'the board snapshot carries no task array' }
  }
  const byId = new Map(cards.map(card => [card.id, card] as const))
  const picked: BoardCard[] = []
  const skipped: SelectSkip[] = []

  const wanted = (opts.cardIds ?? []).map(id => ({ id: text(id), raw: id }))
  const wantedTag = text(opts.tag)
  const wantedPrefix = text(opts.idPrefix)
  if (wanted.length > 0) {
    // A named list is the caller's own order: it says what to run first, and a card that
    // cannot run must not silently reorder the rest.
    const seen = new Set<string>()
    for (const entry of wanted) {
      const id = entry.id
      if (id === '') {
        // A number or a null is not an empty string: saying so sends the caller to the
        // wrong fix. The value itself is named when it can be printed.
        const shown = typeof entry.raw === 'string' ? 'an empty string' : JSON.stringify(entry.raw) ?? 'nothing'
        skipped.push({ cardId: '', title: '', why: 'this id is not a usable card id: it is ' + shown })
        continue
      }
      const card = byId.get(id)
      if (card === undefined) {
        skipped.push({ cardId: id, title: '', why: 'the board holds no card with this id' })
        continue
      }
      if (seen.has(id)) {
        skipped.push({ cardId: id, title: card.title, why: 'named twice; one run takes it once' })
        continue
      }
      seen.add(id)
      const blocked = blockedBy(card)
      if (blocked !== undefined) {
        skipped.push({ cardId: id, title: card.title, why: blocked })
        continue
      }
      // The two filters are asked for by name, so they are honoured on a named list too:
      // a card that does not match would otherwise run as if the filter had not been given.
      if (wantedTag !== '' && !hasTag(card, wantedTag)) {
        skipped.push({ cardId: id, title: card.title, why: 'it does not carry the tag ' + wantedTag })
        continue
      }
      if (wantedPrefix !== '' && !card.id.startsWith(wantedPrefix)) {
        skipped.push({ cardId: id, title: card.title, why: 'its id does not start with ' + wantedPrefix })
        continue
      }
      picked.push(card)
    }
  } else {
    const tag = text(opts.tag)
    const prefix = text(opts.idPrefix)
    for (const card of cards) {
      const blocked = blockedBy(card)
      if (blocked !== undefined) {
        skipped.push({ cardId: card.id, title: card.title, why: blocked })
        continue
      }
      if (tag !== '' && !hasTag(card, tag)) {
        skipped.push({ cardId: card.id, title: card.title, why: 'it does not carry the tag ' + tag })
        continue
      }
      if (prefix !== '' && !card.id.startsWith(prefix)) {
        skipped.push({ cardId: card.id, title: card.title, why: 'its id does not start with ' + prefix })
        continue
      }
      picked.push(card)
    }
  }

  const limit = limitOf(opts.limit)
  if (limit === undefined || picked.length <= limit) return { cards: picked, skipped }
  for (const card of picked.slice(limit)) {
    skipped.push({ cardId: card.id, title: card.title, why: 'over the ' + String(limit) + '-card cap for one run' })
  }
  return { cards: picked.slice(0, limit), skipped }
}
