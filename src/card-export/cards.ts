import type { ConfirmedEvidence, CriterionVerification, TaskReport, WorkflowReport } from '../types.js'

export interface HandoffCardInput {
  title: string
  description: string
  prompt: string
  tags?: { name: string }[]
  freeze?: { goal: string; progress: string; next: string }
  handover?: { references: string[] }
}

export interface HandoffCard {
  taskId: string
  cardId: string
  requestId: string
  input: HandoffCardInput
}

export interface HandoffSkip {
  taskId: string
  why: string
}

export interface HandoffPlan {
  cards: HandoffCard[]
  skipped: HandoffSkip[]
}

export interface HandoffOptions {
  runId: string
  maxCards?: number
}

export const DEFAULT_MAX_CARDS = 8

export const HARD_MAX_CARDS = 16

const TITLE_MAX = 120
const REFERENCE_MAX = 32
const PROMPT_MAX = 6000

export const FREEZE_MAX = 2000

export const CRITERIA_OMITTED_MARKER = 'criteria were not listed here'

const OMIT_TRAILER_ROOM = 160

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

function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  if (flat.length <= max) return flat
  const cut = flat.slice(0, max - 1)
  const at = cut.lastIndexOf(' ')
  return (at > max / 2 ? cut.slice(0, at) : cut).trimEnd() + '…'
}

function clipBlock(text: string, max: number): string {
  const trimmed = text.trim()
  return trimmed.length <= max ? trimmed : trimmed.slice(0, max - 1).trimEnd() + '…'
}

function lastVerification(task: TaskReport): CriterionVerification[] {
  const attempt = task.attempts.length === 0 ? undefined : task.attempts[task.attempts.length - 1]
  return attempt?.verification?.criteria ?? []
}

function unmetCriteria(task: TaskReport): CriterionVerification[] {
  const rows = new Map(lastVerification(task).map(row => [row.criterion, row] as const))
  const unmet: CriterionVerification[] = []
  for (const criterion of task.acceptanceCriteria) {
    const row = rows.get(criterion)
    rows.delete(criterion)
    if (row === undefined) unmet.push({ criterion, met: false, evidence: '' })
    else if (!row.met) unmet.push(row)
  }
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
  const last = task.attempts.length === 0 ? undefined : task.attempts[task.attempts.length - 1]
  const verdict = last === undefined ? 'no attempt' : (last.passed ? 'passed' : 'not passed')
  return 'attempts=' + String(task.attempts.length) + ' last=' + verdict
}

function nextStepFor(task: TaskReport, unmet: CriterionVerification[]): string {
  if (unmet.length > 0) return joinedWithin(unmet.map(criterion => '- ' + criterion.criterion), FREEZE_MAX)
  const last = task.attempts.length === 0 ? undefined : task.attempts[task.attempts.length - 1]
  const checked = last?.verification ?? null
  if (checked === null || checked.criteria.length === 0) {
    return 'No criterion was verified for the last attempt; treat the whole objective as open.'
  }
  return 'Every criterion in the last attempt was marked met, yet the task was not accepted; the description carries the reason it was stopped, so re-check that evidence.'
}

export function buildHandoffCards(report: WorkflowReport, opts: HandoffOptions): HandoffPlan {
  const requested = opts.maxCards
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
