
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

export interface SelectOptions {
  cardIds?: readonly string[]
  tag?: string
  idPrefix?: string
  limit?: number
}

export interface SelectSkip {
  cardId: string
  title: string
  why: string
}

export interface Selection {
  cards: BoardCard[]
  skipped: SelectSkip[]
  unreadable?: string
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function tagNamesOf(value: unknown): { name?: unknown }[] | undefined {
  if (!Array.isArray(value)) return undefined
  return value.filter((tag): tag is { name?: unknown } => tag !== null && typeof tag === 'object')
}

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

function offBoard(card: BoardCard): string | undefined {
  if (card.archivedAt !== undefined && card.archivedAt !== null) return 'the card is archived'
  if (card.hidden === true) return 'the card is hidden off the board'
  return undefined
}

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

function limitOf(limit: number | undefined): number | undefined {
  return limit !== undefined && Number.isFinite(limit) && limit >= 1 ? Math.trunc(limit) : undefined
}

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
    const seen = new Set<string>()
    for (const entry of wanted) {
      const id = entry.id
      if (id === '') {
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
