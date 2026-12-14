/**
 * Cards → the tasks one run is given.
 *
 * A card is not a task, and the gap is the whole point of this module: the run needs a
 * title, an objective, a concrete deliverable and non-empty acceptance criteria, and a
 * card carries prose. Everything here is a reading of the card's own text — nothing is
 * invented. When a card has no acceptance criteria that can be read out of it, it is
 * skipped with that reason instead of being given a made-up definition of done: a task
 * with a fabricated criterion is a task the verifier would pass for the wrong reason.
 *
 * The projection is the inverse of `./card-export/cards.ts` where that is possible: an
 * exported card writes `Objective:`, `Expected output:`, a `Constraints:` block, the
 * unmet criteria as bullets, and `Write only these paths:`, and each of those is read
 * back here. A card a person wrote carries none of those labels, so the same fields fall
 * back to the card's description and prompt paragraphs.
 */
import { criterionKey, TASK_LIMITS } from '../input.js'
import { CRITERIA_OMITTED_MARKER } from '../card-export/cards.js'
import { WRITE_PATH_LIMITS } from '../paths.js'
import type { TaskInput } from '../types.js'
import type { BoardCard } from './select.js'

/** Upper bound on cards one plan turns into tasks. Mirrors the run's own aggregate budget. */
export const AGGREGATE_BUDGET = TASK_LIMITS.aggregateChars

/**
 * Cards one board run takes unless the caller asks for fewer.
 *
 * Deliberately smaller than the export side: a card is prose, so the tasks carry more text
 * each than a planner's one-line tasks, and the run's aggregate budget is the same.
 */
export const DEFAULT_CARD_RUN_LIMIT = 5

/** One card, projected into the task the run will carry. */
export interface PlannedCard {
  /** The board card this task came from; also the task's id. */
  cardId: string
  /** The card's title, as the board shows it. */
  title: string
  task: TaskInput
  /** Which part of the card the acceptance criteria were read from. */
  criteriaFrom: 'freeze.next' | 'prompt'
  /** Bounds the projection had to apply, said rather than hidden. */
  notes: string[]
}

/** A selected card that could not become a task, and why. */
export interface CardSkip {
  cardId: string
  title: string
  why: string
}

/** What one plan produced. */
export interface CardRunPlan {
  cards: PlannedCard[]
  skipped: CardSkip[]
}

/** Task id shape the run's own input validation accepts. */
const TASK_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/

/** A list marker at the start of one line: `- `, `* `, `• `, `1. `, `1) `, `1、`. */
const BULLET = /^(?:[-*•]|\d+[.)、])\s+/

/**
 * Section headers that introduce acceptance criteria.
 *
 * The first three are this plugin's own export wording; the Chinese one is what a
 * person writing a card in Chinese tends to use; the last two are the plain names.
 */
// A section header, not a mention. Prose that happens to contain the words ("the
// acceptance criteria are described in the report") introduces no list, and treating the
// bullet that follows it as a criterion would invent a definition of done — the one thing
// this module refuses to do. Every real header ends the line with a colon.
const CRITERIA_HEADER = /(?:必须逐条满足|must be satisfied with evidence|satisfied with evidence|acceptance criteria|验收标准|验收条件)[^:：]*[:：]\s*$/i

/** The exported card's own labelled fields, read back. */
const OBJECTIVE_LINE = /^objective:\s*(.*)$/i
const EXPECTED_LINE = /^expected output:\s*(.*)$/i
const WHY_BACK_LINE = /^why it is back:/i
const CONSTRAINTS_HEADER = /^constraints:\s*$/i
const WRITES_LINE = /^write only these paths:\s*(.*)$/i
const NO_WRITES_LINE = /^the plan declared no write paths/i

/** The exporter's own "nothing is known yet" sentences: prose, never a definition of done. */
const NOT_A_CRITERION = /^no criterion|^treat the whole objective|^every criterion/i

/** Flatten to one line and cut at a word-ish boundary. */
function clipLine(value: string, max: number): string {
  const flat = value.replace(/\s+/g, ' ').trim()
  if (flat.length <= max) return flat
  const cut = flat.slice(0, max - 1)
  const at = cut.lastIndexOf(' ')
  return (at > max / 2 ? cut.slice(0, at) : cut).trimEnd() + '\u2026'
}

/** Keep a block multi-line; only the ends are trimmed. */
function clipBlock(value: string, max: number): string {
  const trimmed = value.trim()
  return trimmed.length <= max ? trimmed : trimmed.slice(0, max - 1).trimEnd() + '\u2026'
}

/** A line's criterion text, or '' when the line is not a criterion line. */
function bulletText(line: string): string {
  return line.replace(BULLET, '').trim()
}

/** Lines of a block, trimmed at the ends and otherwise untouched. */
function linesOf(value: string): string[] {
  return value.split('\n').map(line => line.trim())
}

/**
 * Deduplicate and bound criterion text.
 *
 * The run compares a verifier's criterion against the task's by `criterionKey`, so two
 * lines that differ only in case or a trailing period are one criterion here — keeping
 * both would make the run refuse its own input.
 * @param items - candidate criteria, in the card's own order.
 * @param notes - collects what had to be dropped or clipped.
 * @returns at most `TASK_LIMITS.criteriaItems` distinct criteria.
 */
function normalizeCriteria(items: readonly string[], notes: string[]): string[] {
  const seen = new Set<string>()
  const kept: string[] = []
  let clipped = 0
  for (const item of items) {
    const text = clipLine(item, TASK_LIMITS.criteriaChars)
    if (text === '') continue
    if (text.length < item.replace(/\s+/g, ' ').trim().length) clipped++
    const key = criterionKey(text)
    if (key === '' || seen.has(key)) continue
    seen.add(key)
    kept.push(text)
  }
  if (clipped > 0) notes.push('clipped ' + String(clipped) + ' acceptance criterion item(s) to ' + String(TASK_LIMITS.criteriaChars) + ' characters')
  if (kept.length > TASK_LIMITS.criteriaItems) {
    notes.push('kept the first ' + String(TASK_LIMITS.criteriaItems) + ' of ' + String(kept.length) + ' acceptance criteria')
    return kept.slice(0, TASK_LIMITS.criteriaItems)
  }
  return kept
}

/**
 * Criteria carried by a card's `freeze.next`.
 *
 * The next step is written as a list (`- criterion` per line) by this plugin's exporter and
 * as a sentence by hand-written cards. Both are read: bullets when there are any, one
 * criterion per remaining non-blank line otherwise.
 * @param next - the card's `freeze.next`, when it has one.
 * @returns the criteria in the card's order; empty when the field says nothing usable.
 */
/**
 * Whether a card's own summary says it was cut.
 *
 * The exporter writes one fixed sentence into a `freeze.next` too long to carry whole, and
 * the words are the contract between the two sides: a partial list that does not say it is
 * partial is the failure this check exists to prevent, so the sentence is matched exactly
 * rather than guessed at.
 * @param next - the card's `freeze.next`, of any shape a board may hand back.
 * @returns true when the summary states that criteria were left out.
 */
/**
 * How many criteria a card says it did not carry.
 *
 * Both the summary and the prompt can be cut, and each cut names its own count. Reading
 * that number is what turns a narrow task from a silent one into a stated one: the worker
 * is told the definition of done is shorter than the run's, and where the rest lives.
 * @param text - a card summary or prompt, of any shape a board may hand back.
 * @returns the number the cut names, or undefined when nothing was cut.
 */
export function criteriaOmittedCount(text: unknown): number | undefined {
  if (typeof text !== 'string') return undefined
  const match = new RegExp('(\\d+) more ' + CRITERIA_OMITTED_MARKER).exec(text)
  if (match === null) return undefined
  const count = Number(match[1])
  return Number.isFinite(count) && count > 0 ? count : undefined
}

export function saysCriteriaWereOmitted(next: unknown): boolean {
  return typeof next === 'string' && next.includes(CRITERIA_OMITTED_MARKER)
}

export function criteriaFromNext(next: unknown): string[] {
  if (typeof next !== 'string' || next.trim() === '') return []
  const lines = linesOf(next).filter(line => line !== '')
  const bullets = lines.filter(line => BULLET.test(line)).map(bulletText).filter(text => text !== '')
  if (bullets.length > 0) return bullets
  // A sentence that explains rather than lists is not a definition of done: this plugin's
  // own exporter writes "no criterion was verified; treat the whole objective as open" when
  // it knows nothing, and a task built on that sentence would verify whatever it felt like.
  return lines.filter(line => !NOT_A_CRITERION.test(line))
}

/**
 * Criteria carried by a card's prompt.
 *
 * Only a section introduced by a criteria header counts, and only its bullet lines: prose
 * around the list (the objective, the failure reason) is not a definition of done, and
 * reading it as one would hand the verifier a criterion nobody wrote.
 * @param prompt - the card's prompt.
 * @returns the criteria in the card's order; empty when no such section exists.
 */
export function criteriaFromPrompt(prompt: string): string[] {
  if (prompt.trim() === '') return []
  const lines = linesOf(prompt)
  const start = lines.findIndex(line => CRITERIA_HEADER.test(line) && !BULLET.test(line))
  if (start === -1) return []
  const items: string[] = []
  for (const line of lines.slice(start + 1)) {
    if (line === '') {
      if (items.length > 0) break
      continue
    }
    if (!BULLET.test(line)) break
    const text = bulletText(line)
    if (text !== '') items.push(text)
  }
  return items
}

/** The first paragraph of a block: its meaningful lines up to the first blank one. */
/**
 * Lines that are a field of the card, not the thing the card asks for.
 *
 * The objective reader falls back to the prompt when the description states none, and the
 * prompt's opening line is often one of these — an exported card starts some of its
 * sections with a label, and the importer's own provenance block starts with one too. A
 * fallback that took `Expected output: e` as the objective would hand the worker a
 * sentence that names a different field, which is the same failure as inventing a
 * criterion: the task would be held to something nobody asked for.
 */
const LABELLED_FIELD = /^(?:objective|expected output|why it is back|card title|card goal|card progress|acceptance criteria read from|from task-board card|constraints|already verified|write only these paths|the plan declared no write paths)(?:\b|:)/i

/**
 * The first paragraph of a prompt that is not a labelled field or a list.
 * @param value - the prompt text.
 * @returns the paragraph, or an empty string when every paragraph is a field.
 */
function firstUnlabelledParagraph(value: string): string {
  for (const block of value.split(/\n\s*\n/)) {
    const paragraph = firstParagraph(block)
    if (paragraph === '') continue
    // Judged by its first line: a paragraph is one field or one list, so the line that
    // opens it decides what the whole block is. Testing the joined text would read
    // "Every item below …: - a - b" as prose and hand it back as an objective.
    const opening = linesOf(block).find(line => line !== '') ?? ''
    if (LABELLED_FIELD.test(opening) || BULLET.test(opening) || CRITERIA_HEADER.test(opening)) continue
    return paragraph
  }
  return ''
}

function firstParagraph(value: string): string {
  const kept: string[] = []
  for (const line of linesOf(value)) {
    if (line === '') {
      if (kept.length > 0) break
      continue
    }
    kept.push(line)
  }
  return kept.join(' ')
}

/** The value after one labelled line, or '' when the label is not there. */
function labelled(block: string, label: RegExp): string {
  for (const line of linesOf(block)) {
    const match = label.exec(line)
    if (match !== null) return (match[1] ?? '').trim()
  }
  return ''
}

/**
 * The objective the card states, without the exporter's own tail.
 * @param card - one selected card.
 * @returns the objective text, or '' when the card says nothing usable.
 */
function objectiveOf(card: BoardCard): string {
  const description = card.description.trim()
  if (description !== '') {
    const lines = linesOf(description)
    const cut = lines.findIndex(line => WHY_BACK_LINE.test(line))
    const head = (cut === -1 ? lines : lines.slice(0, cut)).join('\n').trim()
    // A description that opens with a field label carries no objective of its own: the
    // provenance block this plugin itself writes is such a text, and taking it would hand
    // the worker a paragraph about the card instead of what the card asks for.
    if (head !== '' && !LABELLED_FIELD.test(lines[0] ?? '')) return head
  }
  const stated = labelled(card.prompt, OBJECTIVE_LINE)
  if (stated !== '') return stated
  return firstUnlabelledParagraph(card.prompt)
}

/**
 * The deliverable the card asks for.
 *
 * An exported card names it on its own `Expected output:` line, which is the faithful
 * inverse of the export; anything else is the prompt's opening paragraph, because on the
 * board the prompt is what the card asks dsh to produce.
 */
function expectedOutputOf(card: BoardCard): string {
  const stated = labelled(card.prompt, EXPECTED_LINE)
  if (stated !== '') return stated
  const opening = firstParagraph(card.prompt)
  if (opening !== '') return opening
  return firstParagraph(card.description)
}

/** The constraints block of a prompt, as the exporter writes it. */
function constraintsOf(prompt: string): string[] {
  const lines = linesOf(prompt)
  const start = lines.findIndex(line => CONSTRAINTS_HEADER.test(line))
  if (start === -1) return []
  const items: string[] = []
  for (const line of lines.slice(start + 1)) {
    if (line === '') {
      if (items.length > 0) break
      continue
    }
    if (!BULLET.test(line)) break
    const text = bulletText(line)
    if (text !== '') items.push(clipLine(text, TASK_LIMITS.constraintChars))
    if (items.length >= TASK_LIMITS.constraintItems) break
  }
  return items
}

/**
 * The write scope a card declares.
 *
 * Read from the exporter's `Write only these paths:` line. A card that says the plan
 * declared none keeps that silence: the run then treats the task as possibly writing
 * anything, which is what "unknown" means to the scheduler. A declaration too large or too
 * long to read back becomes that same silence rather than a shortened list — a narrowed
 * write scope would let two overlapping tasks run at once, which is worse than no claim.
 * @param prompt - the card's prompt.
 * @param notes - collects the declaration it had to drop.
 * @returns the paths, or undefined when the card declares no usable write scope.
 */
function writesPathsOf(prompt: string, notes: string[]): string[] | undefined {
  if (linesOf(prompt).some(line => NO_WRITES_LINE.test(line))) return undefined
  const stated = labelled(prompt, WRITES_LINE)
  if (stated === '') return undefined
  const paths = stated.split(',').map(path => path.trim()).filter(path => path !== '')
  if (paths.length === 0) return undefined
  if (paths.length > WRITE_PATH_LIMITS.items || paths.some(path => path.length > WRITE_PATH_LIMITS.chars)) {
    notes.push('its declared write scope was too large to read back, so the run treats the write set as unknown')
    return undefined
  }
  return paths
}

/**
 * What the run is told about where this task came from.
 *
 * The provenance is the only context a card gives for free, and a worker that knows it is
 * continuing a board card neither re-derives the goal nor repeats finished work.
 */
function contextOf(card: BoardCard, criteriaFrom: string, whyBack: string): string {
  const lines: string[] = []
  lines.push('From task-board card ' + card.id + ' (status ' + card.status + ').')
  if (card.title !== '') lines.push('Card title: ' + card.title)
  if (whyBack !== '') lines.push('Why the card is back: ' + whyBack)
  const goal = typeof card.freeze?.goal === 'string' ? card.freeze.goal.trim() : ''
  if (goal !== '') lines.push('Card goal: ' + goal)
  const progress = typeof card.freeze?.progress === 'string' ? card.freeze.progress.trim() : ''
  if (progress !== '') lines.push('Card progress: ' + progress)
  lines.push('Acceptance criteria read from the card\u2019s ' + criteriaFrom + '.')
  return clipBlock(lines.join('\n'), TASK_LIMITS.taskTextChars)
}

/** The exporter's "Why it is back" tail of a description, without its label. */
function whyBackOf(card: BoardCard): string {
  for (const line of linesOf(card.description)) {
    if (WHY_BACK_LINE.test(line)) return line.replace(WHY_BACK_LINE, '').trim()
  }
  return ''
}

/**
 * Project one card into a task, or say why it cannot be one.
 * @param card - one selected card.
 * @returns the planned task, or the reason this card is skipped.
 */
function planOne(card: BoardCard): PlannedCard | CardSkip {
  const notes: string[] = []
  const objective = objectiveOf(card)
  if (objective === '') {
    return { cardId: card.id, title: card.title, why: 'the card states no objective in its description or prompt' }
  }
  const fromNext = criteriaFromNext(card.freeze?.next)
  // A card whose summary had to be cut says so in its own text. Then the summary is a
  // partial list, and taking it as the definition of done would verify a subset: the
  // prompt is read as well, and the union is what the task is held to.
  const nextCut = saysCriteriaWereOmitted(card.freeze?.next)
  const fromPrompt = fromNext.length > 0 && !nextCut ? [] : criteriaFromPrompt(card.prompt)
  const raw = nextCut
    ? Array.from(new Set([...fromNext, ...fromPrompt]))
    : fromNext.length > 0 ? fromNext : fromPrompt
  if (nextCut && fromPrompt.length > 0) {
    notes.push('its summary listed only part of the acceptance set, so the criteria were read from the card\u2019s prompt as well')
  }
  const omitted = criteriaOmittedCount(card.prompt) ?? criteriaOmittedCount(card.freeze?.next)
  if (omitted !== undefined) {
    notes.push('this card could not carry the whole acceptance set: ' + String(omitted)
      + ' more criteria are only in the run report, so passing here does not cover them')
  }
  if (raw.length === 0) {
    return {
      cardId: card.id,
      title: card.title,
      why: 'no parseable acceptance criteria: freeze.next carries none and the prompt has no criteria section',
    }
  }
  const criteria = normalizeCriteria(raw, notes)
  if (criteria.length === 0) {
    return { cardId: card.id, title: card.title, why: 'every acceptance criterion the card carries is blank after trimming' }
  }
  const criteriaFrom = fromNext.length > 0 ? 'freeze.next' : 'prompt'
  const title = clipLine(card.title === '' ? card.id : card.title, TASK_LIMITS.titleChars)
  const expected = expectedOutputOf(card)
  if (expected === '') {
    return { cardId: card.id, title: card.title, why: 'the card states no expected output in its prompt or description' }
  }
  const clippedObjective = clipBlock(objective, TASK_LIMITS.taskTextChars)
  if (clippedObjective.length < objective.length) notes.push('its objective was clipped to ' + String(TASK_LIMITS.taskTextChars) + ' characters')
  const constraints = constraintsOf(card.prompt)
  const writesPaths = writesPathsOf(card.prompt, notes)
  return {
    cardId: card.id,
    title,
    criteriaFrom,
    notes,
    task: {
      // A board id is a uuid in practice; a card whose id is not a legal task id keeps a
      // derived one so the run can start, and the answer still names the card.
      id: TASK_ID.test(card.id) ? card.id : 'card-' + String(Math.abs(hashOf(card.id))),
      title,
      objective: clippedObjective,
      expectedOutput: clipBlock(expected, TASK_LIMITS.taskTextChars),
      acceptanceCriteria: criteria,
      context: contextOf(card, criteriaFrom, whyBackOf(card)),
      ...constraints.length === 0 ? {} : { constraints },
      ...writesPaths === undefined || writesPaths.length === 0 ? {} : { writesPaths },
    },
  }
}

/** A stable small number for a card id that cannot be a task id. */
function hashOf(value: string): number {
  let hash = 0
  for (const char of value) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) | 0
  return hash
}

/**
 * Turn every selected card into one run's tasks.
 * @param cards - cards from `selectCards`, in run order.
 * @returns the tasks, and one line per card that could not become one.
 */
export function planCardRun(cards: readonly BoardCard[]): CardRunPlan {
  const plan: CardRunPlan = { cards: [], skipped: [] }
  const taken = new Set<string>()
  for (const card of cards) {
    const planned = planOne(card)
    if (!('task' in planned)) {
      plan.skipped.push(planned)
      continue
    }
    if (taken.has(planned.task.id as string)) {
      plan.skipped.push({ cardId: card.id, title: card.title, why: 'another card already took the task id ' + String(planned.task.id) })
      continue
    }
    // The run refuses a plan over one aggregate budget, and a card that blew it would
    // take the whole run down with it: stop before the budget instead, and say so.
    const projected = JSON.stringify([...plan.cards.map(entry => entry.task), planned.task]).length
    if (projected > AGGREGATE_BUDGET) {
      plan.skipped.push({
        cardId: card.id,
        title: card.title,
        why: 'adding this card would exceed the ' + String(AGGREGATE_BUDGET) + '-character budget for one run',
      })
      continue
    }
    taken.add(planned.task.id as string)
    plan.cards.push(planned)
  }
  return plan
}
