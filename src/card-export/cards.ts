/**
 * Report → task-board card projection.
 *
 * A run that settled `partial` or `failed` already knows which tasks did not pass and
 * why: `src/report.ts` refuses to keep a failed or blocked task without exactly one
 * non-empty incomplete entry, so every card here is a projection of facts the report
 * already holds. Nothing in this module decides that work is needed; it only restates
 * what the report says in the shape one card needs.
 *
 * Pure on purpose: no I/O, no knowledge of the task board, no model call. The board is
 * reached in `./board.ts`, which keeps this file testable without one.
 */
import type { ConfirmedEvidence, CriterionVerification, TaskReport, WorkflowReport } from '../types.js'

/** What one card carries. Mirrors the board's create input, minus everything we do not set. */
export interface HandoffCardInput {
  title: string
  description: string
  prompt: string
  tags?: { name: string }[]
  freeze?: { goal: string; progress: string; next: string }
  handover?: { references: string[] }
}

/** One card, with the two ids that make re-export idempotent. */
export interface HandoffCard {
  /** Task in the report this card came from. */
  taskId: string
  /** Card id on the board: derived, so the same run and task never make two cards. */
  cardId: string
  /** Idempotency key the board's `apply` de-duplicates on. */
  requestId: string
  input: HandoffCardInput
}

/** A task the plan would have exported, with the reason it was left out. */
export interface HandoffSkip {
  taskId: string
  why: string
}

export interface HandoffPlan {
  cards: HandoffCard[]
  skipped: HandoffSkip[]
}

export interface HandoffOptions {
  /** The run the cards come from; part of both ids. */
  runId: string
  /**
   * Upper bound on cards. Defaults to `DEFAULT_MAX_CARDS`; clamped to
   * `HARD_MAX_CARDS`. A value that is not a finite number means the default,
   * because NaN never compares and would quietly remove the cap.
   */
  maxCards?: number
}

/** Cards one export makes unless the caller asks for fewer. */
export const DEFAULT_MAX_CARDS = 8

/** Ceiling no caller can raise: one run must not flood a board. */
export const HARD_MAX_CARDS = 16

const TITLE_MAX = 120
const REFERENCE_MAX = 32
const PROMPT_MAX = 6000

/**
 * Ceiling for one `freeze` field.
 *
 * The board refuses a freeze field over 8 KiB, and a task can carry twenty criteria of a
 * thousand characters each, so a list that is copied whole can make the card itself
 * unacceptable — the run would export nothing for a task it had a great deal to say about.
 * Cutting here keeps the card applicable; the cut names itself so the reader is never told
 * that a partial list is the whole definition of done.
 */
export const FREEZE_MAX = 2000

/** The words a cut `freeze.next` uses, so the importer can tell the list is partial. */
export const CRITERIA_OMITTED_MARKER = 'criteria were not listed here'

/** Room kept for the trailer a cut list appends to itself. */
const OMIT_TRAILER_ROOM = 160

/**
 * Join whole lines while they fit, then say how many were left out.
 *
 * Whole lines only: half a criterion reads like a criterion, and the reader has no way to
 * tell it was cut. When even the first line does not fit it is clipped, because a card with
 * a shortened list beats a card the board refuses.
 * @param lines - one line per item, in order.
 * @param max - ceiling for the result, trailer included.
 * @returns the joined lines, cut and labelled if they did not all fit.
 */
function joinedWithin(lines: string[], max: number): string {
  let kept = ''
  let count = 0
  for (const line of lines) {
    const candidate = kept === '' ? line : kept + '\n' + line
    if (candidate.length > max - OMIT_TRAILER_ROOM) break
    kept = candidate
    count += 1
  }
  if (count === lines.length) return kept
  if (count === 0) kept = clip(lines[0] ?? '', max - OMIT_TRAILER_ROOM)
  const omitted = lines.length - (count === 0 ? 1 : count)
  return kept + '\n\u2026' + String(omitted) + ' more ' + CRITERIA_OMITTED_MARKER + '; this card\u2019s prompt carries them.'
}

/** Flatten to one paragraph and cut at a word-ish boundary, so a title stays a title. */
function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  if (flat.length <= max) return flat
  const cut = flat.slice(0, max - 1)
  const at = cut.lastIndexOf(' ')
  return (at > max / 2 ? cut.slice(0, at) : cut).trimEnd() + '…'
}

/** Keep multi-line text multi-line: only trim the ends. */
function clipBlock(text: string, max: number): string {
  const trimmed = text.trim()
  return trimmed.length <= max ? trimmed : trimmed.slice(0, max - 1).trimEnd() + '…'
}

function lastVerification(task: TaskReport): CriterionVerification[] {
  const attempt = task.attempts.length === 0 ? undefined : task.attempts[task.attempts.length - 1]
  return attempt?.verification?.criteria ?? []
}

/**
 * The criteria the next attempt still has to satisfy.
 *
 * A verifier row is not the only place a criterion lives: a blocked task never ran, and a
 * worker that died before verification leaves no rows at all, so reading only the last
 * attempt would hand over a card with no definition of done. Every declared criterion the
 * last attempt did not mark met is unmet — with the verifier's own evidence when there is
 * a row, and as a bare criterion when there is none.
 * @param task - the task the card comes from.
 * @returns one row per unmet criterion, in the task's declared order.
 */
function unmetCriteria(task: TaskReport): CriterionVerification[] {
  const rows = new Map(lastVerification(task).map(row => [row.criterion, row] as const))
  const unmet: CriterionVerification[] = []
  for (const criterion of task.acceptanceCriteria) {
    const row = rows.get(criterion)
    rows.delete(criterion)
    if (row === undefined) unmet.push({ criterion, met: false, evidence: '' })
    else if (!row.met) unmet.push(row)
  }
  // A verifier that judged a criterion the task no longer lists still said something.
  for (const row of rows.values()) if (!row.met) unmet.push(row)
  return unmet
}

function doneCriteria(report: WorkflowReport, task: TaskReport): ConfirmedEvidence[] {
  return report.confirmed.filter(item => item.taskId === task.id)
}

function promptFor(task: TaskReport, why: string, unmet: CriterionVerification[], done: ConfirmedEvidence[]): string {
  const head: string[] = []
  head.push('Exported by a dsh_workflow run: task ' + task.id + ' ("' + task.title + '") did not pass acceptance.')
  head.push('')
  head.push('Objective: ' + task.objective)
  head.push('Expected output: ' + task.expectedOutput)
  if (why !== '') head.push('Why it did not pass last time: ' + why)
  if (done.length > 0) {
    head.push('')
    head.push('Already verified in that run \u2014 do not redo:')
    for (const item of done) head.push('- ' + item.criterion + ': ' + item.evidence)
  }
  if (task.constraints.length > 0) {
    head.push('')
    head.push('Constraints:')
    for (const constraint of task.constraints) head.push('- ' + constraint)
  }

  const criteria: string[] = []
  if (unmet.length > 0) {
    criteria.push('')
    criteria.push('Every item below must be satisfied with evidence of its own:')
    for (const criterion of unmet) {
      criteria.push('- ' + criterion.criterion + (criterion.evidence === '' ? '' : ' (last evidence: ' + criterion.evidence + ')'))
    }
  }

  const tail: string[] = [
    '',
    task.writesPaths === null
      ? 'The plan declared no write paths; keep the change as narrow as the objective.'
      : 'Write only these paths: ' + task.writesPaths.join(', '),
  ]

  // The criteria are dropped as whole items, never cut mid-sentence, and the cut says how
  // many were left out. Clipping the assembled block instead would turn the last criterion
  // into half a sentence, which reads like a criterion and cannot be judged.
  const budget = PROMPT_MAX - head.join('\n').length - tail.join('\n').length - OMIT_TRAILER_ROOM
  const kept: string[] = []
  let length = 0
  let dropped = 0
  for (const line of criteria) {
    if (line === '' || line.startsWith('- ') === false) { kept.push(line); length += line.length + 1; continue }
    if (length + line.length + 1 > budget) { dropped += 1; continue }
    kept.push(line)
    length += line.length + 1
  }
  if (dropped > 0) {
    kept.push('\u2026' + String(dropped) + ' more ' + CRITERIA_OMITTED_MARKER + '; the run report holds them.')
  }
  return clipBlock([...head, ...kept, ...tail].join('\n'), PROMPT_MAX)
}

function statusTally(task: TaskReport): string {
  // `noUncheckedIndexedAccess` types every `attempts[i]` as possibly undefined; read the
  // last attempt once and let its absence carry "no attempt" instead of an assertion.
  const last = task.attempts.length === 0 ? undefined : task.attempts[task.attempts.length - 1]
  const verdict = last === undefined ? 'no attempt' : (last.passed ? 'passed' : 'not passed')
  return 'attempts=' + String(task.attempts.length) + ' last=' + verdict
}

/**
 * What the card hands over as its next step.
 *
 * An attempt can fail with every criterion met: a supervisor's veto keeps the verifier's
 * pass result in the report and only sets the attempt's error. Telling the next agent
 * that "no criterion passed" there would be false, so each case gets its own sentence.
 */
function nextStepFor(task: TaskReport, unmet: CriterionVerification[]): string {
  if (unmet.length > 0) return joinedWithin(unmet.map(criterion => '- ' + criterion.criterion), FREEZE_MAX)
  const last = task.attempts.length === 0 ? undefined : task.attempts[task.attempts.length - 1]
  const checked = last?.verification ?? null
  if (checked === null || checked.criteria.length === 0) {
    return 'No criterion was verified for the last attempt; treat the whole objective as open.'
  }
  return 'Every criterion in the last attempt was marked met, yet the task was not accepted; the description carries the reason it was stopped, so re-check that evidence.'
}

/**
 * Build the cards one report earns.
 *
 * Blocked tasks come first: they never ran, so nothing about them has been disproven yet.
 * Failed tasks follow, in plan order. Nothing else is exported — a task the run verified
 * is not work, and `completed` with no incomplete item exports nothing at all.
 * @param report - the validated report of a settled run.
 * @param opts - the run id, and how many cards the caller will accept.
 * @returns the cards, and one line per task that was left out and why.
 */
export function buildHandoffCards(report: WorkflowReport, opts: HandoffOptions): HandoffPlan {
  const requested = opts.maxCards
  // `Math.min(NaN, …)` is NaN, and every `cards.length >= NaN` is false: a NaN here
  // would not cap anything. Fall back to the default instead of losing the ceiling.
  const limit = requested === undefined || !Number.isFinite(requested)
    ? DEFAULT_MAX_CARDS
    : Math.max(1, Math.min(Math.trunc(requested), HARD_MAX_CARDS))
  const runId = opts.runId

  const incompleteOf = (taskId: string): { reason: string; category?: string } | undefined =>
    report.incomplete.find(item => item.taskId === taskId)

  const blocked: TaskReport[] = []
  const failed: TaskReport[] = []
  for (const task of report.tasks) {
    if (task.status === 'blocked') blocked.push(task)
    else if (task.status === 'failed') failed.push(task)
  }

  const cards: HandoffCard[] = []
  const skipped: HandoffSkip[] = []
  for (const task of [...blocked, ...failed]) {
    const entry = incompleteOf(task.id)
    const why = entry?.reason ?? ''
    if (cards.length >= limit) {
      skipped.push({ taskId: task.id, why: 'over the ' + String(limit) + '-card limit for one export' })
      continue
    }
    if (why === '') {
      // Unreachable for a validated report; kept so a hand-built report cannot export
      // a card that says nothing about why the work is back.
      skipped.push({ taskId: task.id, why: 'the report carries no incomplete reason for this task' })
      continue
    }
    const unmet = unmetCriteria(task)
    const done = doneCriteria(report, task)
    const cardId = 'wf-' + runId + '-' + task.id
    const references = done.slice(0, REFERENCE_MAX).map(item => item.evidence)
    cards.push({
      taskId: task.id,
      cardId,
      requestId: 'wf-export:' + runId + ':' + task.id,
      input: {
        title: clip('[wf:' + runId + '] ' + task.title, TITLE_MAX),
        description: clipBlock(
          task.objective
          + '\n\nWhy it is back: ' + why
          + (entry?.category === undefined ? '' : ' (' + entry.category + ')'),
          PROMPT_MAX,
        ),
        prompt: promptFor(task, why, unmet, done),
        tags: [{ name: 'dsh-workflow' }],
        freeze: {
          goal: clip(task.objective, TITLE_MAX),
          progress: statusTally(task) + (entry?.category === undefined ? '' : ' category=' + entry.category),
          next: nextStepFor(task, unmet),
        },
        ...(references.length === 0 ? {} : { handover: { references } }),
      },
    })
  }
  return { cards, skipped }
}
