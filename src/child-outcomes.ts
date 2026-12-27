
import { parseMemberLabel } from './naming.js'
import type { AttemptFailure, FailureCategory, FailureClass, RoleName, WorkflowReport } from './types.js'

export const CHILD_OUTCOME_LIMIT = 512
export const CHILD_CAUSE_CHARS = 200
export const NULL_COLLAPSE_REASON = 'no valid structured result'
export const CHILD_DEATH_MARKER = 'CHILD_DEATH:'
export const CHILD_DEATH_FAMILIES: readonly FailureClass[] = ['timeout', 'connection', 'server-error', 'rate-limit', 'model-unavailable']
export const CHILD_CAUSE_UNKNOWN = 'the child ended abnormally (cause unknown)'

export interface ChildTerminal {
  stopReason: string
  diagnostic?: string
  code?: string
}

export interface ChildOutcome extends ChildTerminal {
  seq: number
  childId?: string
  label?: string
  role?: RoleName
  attempt?: number
  route?: string
}

export interface ChildOutcomeLog {
  mark(): number
  since(mark: number): ChildOutcome[]
  of(childId: string): ChildOutcome | undefined
  add(outcome: Omit<ChildOutcome, 'seq'>): void
}

const EMPTY_LOG: ChildOutcomeLog = {
  mark: () => 0,
  since: () => [],
  of: () => undefined,
  add: () => {},
}

export function createChildOutcomeLog(): ChildOutcomeLog {
  const entries: ChildOutcome[] = []
  let seq = 0
  let base = 0
  return {
    mark: () => base + entries.length,
    since(mark) {
      const from = Math.max(0, mark - base)
      return entries.slice(from)
    },
    of(childId) {
      for (let index = entries.length - 1; index >= 0; index -= 1) {
        if (entries[index]!.childId === childId) return entries[index]
      }
      return undefined
    },
    add(outcome) {
      seq += 1
      entries.push({ ...outcome, seq })
      if (entries.length > CHILD_OUTCOME_LIMIT) {
        const drop = entries.length - CHILD_OUTCOME_LIMIT
        entries.splice(0, drop)
        base += drop
      }
    },
  }
}

export function emptyChildOutcomeLog(): ChildOutcomeLog {
  return EMPTY_LOG
}

export function failureClassForCode(code: string | undefined): FailureClass | undefined {
  if (code === undefined) return undefined
  const byCode: Record<string, FailureClass> = {
    AUTH: 'model-unavailable',
    INVALID_CREDENTIAL: 'model-unavailable',
    MISSING_CREDENTIAL: 'model-unavailable',
    NO_CREDENTIAL_STORE: 'model-unavailable',
    ACCOUNT_SIGN_IN_REQUIRED: 'model-unavailable',
    ACCOUNT_TOKEN_INVALID: 'model-unavailable',
    MODEL_UNSUPPORTED: 'model-unavailable',
    UNKNOWN_MODEL: 'model-unavailable',
    NO_ADAPTER: 'model-unavailable',
    INVALID_MODEL_CONTEXT: 'model-unavailable',
    INVALID_MODEL_MAX_TOKENS: 'model-unavailable',
    INVALID_MODEL_REASONING: 'model-unavailable',
    DISCOVERY_UNSUPPORTED: 'model-unavailable',
    RATE_LIMIT: 'rate-limit',
    QUOTA: 'rate-limit',
    ACCOUNT_QUOTA: 'rate-limit',
    TIMEOUT: 'timeout',
    SERVER: 'server-error',
    TRANSPORT: 'connection',
    STREAM_CLOSED: 'connection',
    ABORTED: 'cancelled',
  }
  const exact = byCode[code]
  if (exact !== undefined) return exact
  const http = /^HTTP_(\d{3})$/.exec(code)
  if (http === null) return undefined
  const status = Number(http[1])
  if (status === 401 || status === 403 || status === 404) return 'model-unavailable'
  if (status === 408 || status === 504) return 'timeout'
  if (status === 429) return 'rate-limit'
  if (status >= 500) return 'server-error'
  return undefined
}

export function childFailureClass(outcome: ChildTerminal): FailureClass {
  const stop = outcome.stopReason
  if (stop === 'completed') return 'format-error'
  if (stop === 'aborted' || stop === 'cancelled') return 'cancelled'
  if (stop === 'max-tokens' || stop === 'refusal') return 'unknown'
  return failureClassForCode(outcome.code) ?? classifyChildFailureText(outcome.diagnostic)
}

export function classifyChildFailureText(value: unknown): FailureClass {
  const message = String(value ?? '')
  if (/rate.?limit|too many requests|\b429\b|quota exceeded|resource[_ ]exhausted/i.test(message)) return 'rate-limit'
  if (/\b5\d{2}\b|internal server error|bad gateway|service unavailable|gateway time|overloaded/i.test(message)) return 'server-error'
  if (/ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|socket hang up|network error|fetch failed|connection (reset|refused|closed|dropped)/i.test(message)) return 'connection'
  if (/timed? ?out|timeout|deadline exceeded|aborted/i.test(message)) return 'timeout'
  if (/model .*(not found|not available|does not exist|is unavailable)|unknown model|no adapter|NO_ADAPTER|unsupported model|model_not_found/i.test(message)) return 'model-unavailable'
  if (/\b40[13]\b|unauthorized|forbidden|invalid api key|invalid_api_key|permission denied/i.test(message)) return 'model-unavailable'
  if (/structured[_ ]output|schema (violation|mismatch|mismatched)|invalid (json|output|response)|could not parse|format error|expected ','|expected '}'|expected ':'|expected double-quoted property name|unexpected (end of json|token)/i.test(message)) return 'format-error'
  return 'unknown'
}

export function childDeathRejection(outcome: ChildTerminal): string | undefined {
  if (outcome.stopReason === 'completed') return undefined
  const failureClass = childFailureClass(outcome)
  if (CHILD_DEATH_FAMILIES.indexOf(failureClass) === -1) return undefined
  return `${CHILD_DEATH_MARKER} ${failureClass}: ${childStopPhrase(outcome)}`
}

export function categoryForFailureClass(failureClass: FailureClass): FailureCategory {
  if (failureClass === 'cancelled') return 'cancelled'
  if (failureClass === 'task-failed' || failureClass === 'verification-failed') return 'quality'
  if (failureClass === 'budget-exhausted') return 'configuration'
  if (failureClass === 'unknown') return 'unknown'
  return 'infrastructure'
}

function oneLine(value: unknown, limit: number = CHILD_CAUSE_CHARS): string {
  const text = String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
  if (text.length <= limit) return text
  return `${text.slice(0, Math.max(0, limit - 1))}…`
}

export function childStopPhrase(outcome: ChildTerminal): string {
  const stop = outcome.stopReason
  const detail = oneLine(outcome.diagnostic, CHILD_CAUSE_CHARS - 40)
  let cause: string
  if (stop === 'aborted' || stop === 'cancelled') cause = 'the child run was cancelled'
  else if (stop === 'max-tokens') cause = 'the child hit its own token ceiling'
  else if (stop === 'refusal') cause = 'the child declined the task'
  else if (stop === 'completed') cause = 'the child finished without submitting a structured result'
  else if (detail === '') return CHILD_CAUSE_UNKNOWN
  else if (/timed? ?out|timeout|deadline exceeded/i.test(detail)) cause = 'the child run timed out'
  else cause = 'the child run ended abnormally'
  return detail === '' ? cause : `${cause} (${detail})`
}

export function childFailureReason(role: string, outcome: ChildTerminal): string {
  return oneLine(`${role} call produced no result: ${childStopPhrase(outcome)}`)
}

function isCollapse(failureClass: FailureClass | undefined, reason: string | undefined): boolean {
  return failureClass === 'format-error' && typeof reason === 'string' && reason.includes(NULL_COLLAPSE_REASON)
}

function roleFromReason(reason: string): RoleName | undefined {
  const match = /^(planner|worker|verifier|supervisor|synthesizer)\b/.exec(reason.trim())
  return match === null ? undefined : match[1] as RoleName
}

function attemptKey(value: number | undefined): number {
  const number = Number(value)
  if (!Number.isFinite(number) || number < 1) return 1
  return Math.trunc(number)
}

interface Groups {
  attempt: Map<string, ChildOutcome[]>
  role: Map<string, ChildOutcome[]>
}

function groupOutcomes(outcomes: readonly ChildOutcome[]): Groups {
  const attempt = new Map<string, ChildOutcome[]>()
  const role = new Map<string, ChildOutcome[]>()
  for (const outcome of outcomes) {
    if (outcome.role === undefined) continue
    for (const [map, key] of [
      [attempt, `${outcome.role}|${attemptKey(outcome.attempt)}`],
      [role, outcome.role],
    ] as [Map<string, ChildOutcome[]>, string][]) {
      const bucket = map.get(key)
      if (bucket === undefined) map.set(key, [outcome])
      else bucket.push(outcome)
    }
  }
  return { attempt, role }
}

function resolveGroup(role: RoleName, entries: readonly ChildOutcome[]): AttemptFailure | undefined {
  if (entries.length === 0) return undefined
  if (entries.some(entry => entry.stopReason === 'completed')) return undefined
  const classes = new Set(entries.map(entry => childFailureClass(entry)))
  if (classes.size !== 1) return undefined
  const failureClass = [...classes][0]!
  const spoken = entries.find(entry => typeof entry.diagnostic === 'string' && entry.diagnostic.trim() !== '') ?? entries[0]!
  return {
    class: failureClass,
    reason: childFailureReason(role, spoken),
    category: categoryForFailureClass(failureClass),
  }
}

function resolveOutcome(groups: Groups, role: RoleName, attempt: number): AttemptFailure | undefined {
  const exact = groups.attempt.get(`${role}|${attemptKey(attempt)}`)
  if (exact !== undefined) return resolveGroup(role, exact)
  const byRole = groups.role.get(role)
  return byRole === undefined ? undefined : resolveGroup(role, byRole)
}

interface Repair {
  before: string
  after: string
  class: FailureClass
  category: FailureCategory
}

function repairText(
  value: string | undefined,
  repairs: readonly Repair[],
): { text: string | undefined, category?: FailureCategory } {
  if (value === undefined || repairs.length === 0) return { text: value }
  let text = value
  let category: FailureCategory | undefined
  for (const repair of repairs) {
    if (!text.includes(repair.before)) continue
    text = text.split(repair.before).join(repair.after).split('[format-error]').join(`[${repair.class}]`)
    category = repair.category
  }
  return category === undefined ? { text } : { text, category }
}

export function reclassifyNullCollapses(report: WorkflowReport, outcomes: readonly ChildOutcome[]): number {
  const groups = groupOutcomes(outcomes)
  if (groups.attempt.size === 0) return 0
  const repairs: Repair[] = []
  const byTask = new Map<string, AttemptFailure>()
  let rewritten = 0

  for (const entry of report.routes) {
    if (!isCollapse(entry.failureClass, entry.reason)) continue
    const next = resolveOutcome(groups, entry.role, entry.attempt)
    if (next === undefined) continue
    repairs.push({ before: entry.reason!, after: next.reason, class: next.class, category: next.category ?? 'unknown' })
    entry.failureClass = next.class
    entry.reason = next.reason
    rewritten += 1
  }

  for (const task of report.tasks) {
    for (const attempt of task.attempts) {
      const failure = attempt.failure
      if (failure === undefined || !isCollapse(failure.class, failure.reason)) continue
      const role = roleFromReason(failure.reason) ?? 'worker'
      const next = resolveOutcome(groups, role, attempt.attempt)
      if (next === undefined) continue
      repairs.push({ before: failure.reason, after: next.reason, class: next.class, category: next.category ?? 'unknown' })
      attempt.failure = next
      byTask.set(task.id, next)
      rewritten += 1
    }
  }

  const planFailure = report.plan.failure
  if (planFailure !== undefined && planFailure !== null && isCollapse(planFailure.class, planFailure.reason)) {
    const next = resolveOutcome(groups, 'planner', 1)
    if (next !== undefined) {
      repairs.push({ before: planFailure.reason, after: next.reason, class: next.class, category: next.category ?? 'unknown' })
      report.plan.failure = next
      rewritten += 1
    }
  }
  if (rewritten === 0) return 0

  for (const item of report.incomplete) {
    const repaired = repairText(item.reason, repairs)
    item.reason = repaired.text ?? item.reason
    if (repaired.category !== undefined) item.category = repaired.category
  }
  for (const item of report.errors) {
    const repaired = repairText(item.message, repairs)
    item.message = repaired.text ?? item.message
    if (repaired.category !== undefined) item.category = repaired.category
  }
  for (const task of report.tasks) {
    const taskText = repairText(task.error, repairs).text
    if (taskText !== undefined) task.error = taskText
    for (const attempt of task.attempts) {
      const attemptText = repairText(attempt.error, repairs).text
      if (attemptText !== undefined) attempt.error = attemptText
    }
  }
  const planText = repairText(report.plan.error, repairs).text
  if (planText !== undefined) report.plan.error = planText
  const synthesisText = repairText(report.synthesis.error, repairs).text
  if (synthesisText !== undefined) report.synthesis.error = synthesisText
  const answered = repairAnswerNotes(report.synthesis.summary, byTask, repairs)
  if (answered !== undefined) report.synthesis.summary = answered
  return rewritten
}

const INCOMPLETE_MARKERS = ['仍未完成（来自报告）', 'Still incomplete (from the report)']
const NOTES_REASON_CHARS = 160

function boundCause(reason: string): string {
  const raw = reason.trim()
  if (raw.length <= NOTES_REASON_CHARS) return raw
  return `${raw.slice(0, Math.max(0, NOTES_REASON_CHARS - 1))}…`
}

function repairAnswerNotes(
  summary: string | undefined,
  rows: ReadonlyMap<string, AttemptFailure>,
  repairs: readonly Repair[],
): string | undefined {
  if (summary === undefined) return undefined
  const exact = repairText(summary, repairs).text ?? summary
  if (rows.size === 0) return exact
  const lines = exact.split('\n')
  let inBlock = false
  let changed = false
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!
    const trimmed = line.trim()
    if (INCOMPLETE_MARKERS.some(marker => trimmed.startsWith(marker))) {
      inBlock = true
      continue
    }
    if (!inBlock) continue
    if (!trimmed.startsWith('-')) {
      inBlock = false
      continue
    }
    const match = /^(\s*-\s*(?:任务|task)\s+)(\S+?)(\s*[：:]\s*)(.*)$/u.exec(line)
    if (match === null) continue
    const next = rows.get(match[2]!)
    if (next === undefined) continue
    const rebuilt = `${match[1]}${match[2]}${match[3]}${boundCause(next.reason)}`
    if (rebuilt === line) continue
    lines[index] = rebuilt
    changed = true
  }
  return changed ? lines.join('\n') : exact
}

export function roleOfChildTitle(title: string): { role: RoleName, attempt: number } | undefined {
  const head = title.split('·')[0]?.trim() ?? ''
  return parseMemberLabel(title.trim(), 'zh')
    ?? parseMemberLabel(title.trim(), 'en')
    ?? parseMemberLabel(head, 'zh')
    ?? parseMemberLabel(head, 'en')
}
