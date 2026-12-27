
import type { Context } from '@deepseek-ai/cordis'
import type { WorkflowAgentEndInfo, WorkflowAgentInfo, WorkflowAgentOutcome } from '../workflow-engine.js'
import { redactError } from '../redact.js'
import type { WorkflowReport } from '../types.js'
import type { ArchiveEntry, ArchiveKind, ArchiveOptions } from './archive.js'
import { appendArchiveEntry, appendSupersedeEntry, readArchive, supersessionMap } from './archive.js'
import { appendCaptainExperience } from '../captain-memory.js'

export interface ArchiveLogger {
  warn(message: string): void
}

export interface ArchiveMemberStart {
  seq: number
  label: string
  phase?: string
  childId?: string
}

export interface ArchiveMemberEnd {
  seq: number
  outcome: WorkflowAgentOutcome
}

export interface RoundArchiveInput {
  runId: string
  runName?: string
  sessionId?: string
  objective: string
  status?: string
  cause?: string
  summary: string
  evidence?: string[]
  turn?: number
}

export interface MemoryArchiver {
  adopt(runId: string, runName?: string): void
  agentStart(runId: string, member: ArchiveMemberStart): void
  agentEnd(runId: string, member: ArchiveMemberEnd): void
  round(input: RoundArchiveInput): boolean
  dispose(): void
}

const ARCHIVE_LIMITS_READ = 40

const PENDING_RUN_LIMIT = 8
const PENDING_EVENT_LIMIT = 32
const MEMBER_LIMIT = 64

function sessionStoreOf(ctx: Context | undefined): { get?: (id: string) => unknown } | undefined {
  if (ctx === undefined) return undefined
  try {
    const read = (ctx as unknown as { get?: (name: string) => unknown }).get
    if (typeof read !== 'function') return undefined
    const store = read.call(ctx, 'sessions') as { get?: (id: string) => unknown } | undefined
    if (store !== undefined && store !== null) return store
  } catch {
  }
  try {
    return (ctx as unknown as { sessions?: { get?: (id: string) => unknown } }).sessions ?? undefined
  } catch {
    return undefined
  }
}

function sessionOfChild(ctx: Context | undefined, childId: string | undefined): unknown {
  if (ctx === undefined || childId === undefined || childId === '') return undefined
  try {
    const store = sessionStoreOf(ctx)
    if (store === undefined || typeof store.get !== 'function') return undefined
    return store.get(childId) ?? undefined
  } catch {
    return undefined
  }
}

export interface ArchiveRecorderOptions {
  ctx?: Context
  sessionId?: string
  dir?: string
  logger: ArchiveLogger
  now?: () => number
  childCause?: (childId: string) => string | undefined
}

type PendingArchiveEvent =
  | { type: 'start', member: ArchiveMemberStart }
  | { type: 'end', member: ArchiveMemberEnd }

export function childResultText(ctx: Context | undefined, childId: string | undefined): string | undefined {
  return childFinding(ctx, childId).text
}

export interface ChildFinding {
  text?: string
  submitted?: string
  evidence: string[]
}

const FINDING_CHARS = 2_000
const FINDING_EVIDENCE = 8

function oneLine(value: unknown, limit = FINDING_CHARS): string | undefined {
  if (typeof value !== 'string') return undefined
  const flat = value.replace(/\s+/g, ' ').trim()
  if (flat === '') return undefined
  return flat.length <= limit ? flat : `${flat.slice(0, limit)}…`
}

function locatorsOf(submission: Record<string, unknown>): string[] {
  const out: string[] = []
  const push = (value: unknown): void => {
    const text = oneLine(value, 300)
    if (text !== undefined && !out.includes(text) && out.length < FINDING_EVIDENCE) out.push(text)
  }
  const arrays: Array<[string, string]> = [
    ['evidence', 'source'],
    ['checkedEvidence', 'locator'],
    ['deliverables', 'locator'],
  ]
  for (const [field, key] of arrays) {
    const list = submission[field]
    if (!Array.isArray(list)) continue
    for (const item of list) {
      const record = item as Record<string, unknown>
      if (record === null || typeof record !== 'object') continue
      push(record[key])
    }
  }
  return out
}

export function childFinding(
  ctx: Context | undefined,
  childId: string | undefined,
  captured?: unknown,
): ChildFinding {
  const empty: ChildFinding = { evidence: [] }
  if (captured === undefined && (ctx === undefined || childId === undefined || childId === '')) return empty
  let events: readonly unknown[]
  try {
    let session = captured
    if (session === undefined) {
      const store = sessionStoreOf(ctx)
      if (store === undefined || typeof store.get !== 'function') return empty
      session = store.get(childId as string)
    }
    if (session === undefined || session === null) return empty
    const read = (session as { ownEvents?: () => readonly unknown[] }).ownEvents
    events = typeof read === 'function' ? read.call(session) : []
  } catch {
    return empty
  }
  const finding: ChildFinding = { evidence: [] }
  try {
    for (const event of events) {
      const record = event as { type?: unknown, data?: { message?: { content?: unknown } } }
      if (record.type !== 'assistant/message') continue
      const content = record.data?.message?.content
      if (!Array.isArray(content)) continue
      const parts: string[] = []
      for (const part of content) {
        const piece = part as { type?: unknown, text?: unknown, arguments?: unknown }
        if (piece.type === 'text' && typeof piece.text === 'string' && piece.text.trim() !== '') {
          parts.push(piece.text)
          continue
        }
        if (piece.type !== 'tool-call' || typeof piece.arguments !== 'string') continue
        let parsed: unknown
        try {
          parsed = JSON.parse(piece.arguments)
        } catch {
          continue
        }
        if (parsed === null || typeof parsed !== 'object') continue
        const submission = parsed as Record<string, unknown>
        const summary = oneLine(submission.summary)
        const verdict = oneLine(submission.verdict, 40)
        const criteria = Array.isArray(submission.criteria) ? submission.criteria.length : undefined
        const tasks = Array.isArray(submission.tasks) ? submission.tasks : undefined
        const composed = summary ?? (verdict === undefined
          ? tasks === undefined
            ? undefined
            : `plan: ${tasks.length} task(s)`
          : `verdict ${verdict}${criteria === undefined ? '' : ` · ${criteria} criterion/criteria checked`}`)
        if (composed === undefined) continue
        finding.submitted = composed
        const locators = locatorsOf(submission)
        if (locators.length > 0) finding.evidence = locators
      }
      if (parts.length > 0) finding.text = parts.join('\n')
    }
  } catch {
    return finding
  }
  return finding
}

function missingReason(session: unknown, childId: string | undefined, cause?: string): string {
  const gap = childId === undefined
    ? 'the engine reported no child session id'
    : session === undefined
      ? 'its child session was not reachable from this context'
      : 'its transcript carried neither assistant text nor a structured submission'
  return cause === undefined ? gap : `${gap}; ${cause}`
}

export function createMemoryArchiver(options: ArchiveRecorderOptions): MemoryArchiver {
  const owned = new Map<string, { runName?: string }>()
  const members = new Map<string, Map<number, { member: ArchiveMemberStart, session?: unknown }>>()
  const pending = new Map<string, PendingArchiveEvent[]>()
  const roundsWritten = new Set<string>()
  let disposed = false
  const now = options.now ?? (() => Date.now())
  const archiveOptions = (): ArchiveOptions => ({
    ...options.dir === undefined ? {} : { dir: options.dir },
    logger: options.logger,
    now,
  })

  const memberStore = (runId: string): Map<number, { member: ArchiveMemberStart, session?: unknown }> => {
    const existing = members.get(runId)
    if (existing !== undefined) return existing
    const fresh = new Map<number, { member: ArchiveMemberStart, session?: unknown }>()
    if (members.size >= PENDING_RUN_LIMIT) {
      const oldest = members.keys().next()
      if (!oldest.done) members.delete(oldest.value)
    }
    members.set(runId, fresh)
    return fresh
  }

  const recordStart = (runId: string, member: ArchiveMemberStart): void => {
    const store = memberStore(runId)
    if (store.size >= MEMBER_LIMIT) return
    const captured = sessionOfChild(options.ctx, member.childId)
    store.set(member.seq, {
      member,
      ...captured === undefined ? {} : { session: captured },
    })
  }

  const recordEnd = (runId: string, member: ArchiveMemberEnd): void => {
    try {
      recordEndUnsafe(runId, member)
    } catch (error) {
      options.logger.warn(`memory archive skipped an agent settlement: ${redactError(error)}`)
    }
  }

  const recordEndUnsafe = (runId: string, member: ArchiveMemberEnd): void => {
    const known = members.get(runId)?.get(member.seq)
    const label = owned.get(runId)?.runName
    const childId = known?.member.childId
    const finding = childFinding(options.ctx, childId, known?.session)
    let cause: string | undefined
    try {
      cause = childId === undefined ? undefined : options.childCause?.(childId)
    } catch {
      cause = undefined
    }
    const summary = finding.submitted ?? finding.text
    const atMs = now()
    appendArchiveEntry({
      v: 1,
      id: `run:${runId}:agent:${member.seq}`,
      kind: 'agent' as ArchiveKind,
      at: new Date(atMs).toISOString(),
      atMs,
      runId,
      ...options.sessionId === undefined ? {} : { sessionId: options.sessionId },
      seq: member.seq,
      status: member.outcome,
      ...known?.member.phase === undefined ? {} : { phase: known.member.phase },
      label: known?.member.label ?? (label === undefined ? `agent ${member.seq}` : `${label} · agent ${member.seq}`),
      ...summary === undefined
        ? { summary: `child ${member.seq} settled as ${member.outcome}; ${missingReason(known?.session, childId, cause)}` }
        : { summary },
      ...finding.evidence.length === 0 ? {} : { evidence: finding.evidence },
    }, archiveOptions())
  }

  const deliver = (runId: string, event: PendingArchiveEvent): void => {
    if (event.type === 'start') recordStart(runId, event.member)
    else recordEnd(runId, event.member)
  }

  const buffer = (runId: string, event: PendingArchiveEvent): void => {
    const current = pending.get(runId)
    if (current === undefined) {
      if (pending.size >= PENDING_RUN_LIMIT) {
        const oldest = pending.keys().next()
        if (!oldest.done) pending.delete(oldest.value)
      }
      pending.set(runId, [event])
      return
    }
    if (current.length < PENDING_EVENT_LIMIT) current.push(event)
  }

  const supersedeEarlierRound = (input: RoundArchiveInput): void => {
    if (input.status !== 'completed' && input.status !== 'partial') return
    try {
      const options = archiveOptions()
      const entries: ArchiveEntry[] = readArchive({ ...options, limit: ARCHIVE_LIMITS_READ })
      const corrections = supersessionMap(entries)
      const candidate = entries
        .filter(entry => entry.kind === 'round'
          && entry.runId !== undefined
          && entry.runId !== input.runId
          && entry.atMs <= now()
          && (entry.status === 'cancelled' || entry.status === 'failed')
          && !corrections.has(entry.id)
          && (input.sessionId === undefined || entry.sessionId === undefined || entry.sessionId === input.sessionId))
        .sort((left, right) => right.atMs - left.atMs)[0]
      if (candidate === undefined) return
      appendSupersedeEntry({
        supersedes: candidate.id,
        supersededBy: `run:${input.runId}`,
        ...input.sessionId === undefined ? {} : { sessionId: input.sessionId },
        ...input.objective === undefined ? {} : { objective: input.objective },
        reason: `a later round ended ${input.status}`,
      }, options)
    } catch (error) {
      options.logger.warn(`archive supersession not written: ${redactError(error)}`)
    }
  }

  return {
    adopt(runId, runName) {
      if (disposed) return
      owned.set(runId, runName === undefined ? {} : { runName })
      const buffered = pending.get(runId)
      if (buffered === undefined) return
      pending.delete(runId)
      for (const event of buffered) deliver(runId, event)
    },
    agentStart(runId, member) {
      if (disposed) return
      if (!owned.has(runId)) {
        buffer(runId, { type: 'start', member })
        return
      }
      recordStart(runId, member)
    },
    agentEnd(runId, member) {
      if (disposed) return
      if (!owned.has(runId)) {
        buffer(runId, { type: 'end', member })
        return
      }
      recordEnd(runId, member)
    },
    round(input) {
      if (disposed) return false
      if (roundsWritten.has(input.runId)) return false
      roundsWritten.add(input.runId)
      const atMs = now()
      const written = appendArchiveEntry({
        v: 1,
        id: `run:${input.runId}`,
        kind: 'round',
        at: new Date(atMs).toISOString(),
        atMs,
        runId: input.runId,
        ...input.sessionId === undefined ? {} : { sessionId: input.sessionId },
        ...input.turn === undefined ? {} : { turn: input.turn },
        ...input.status === undefined ? {} : { status: input.status },
        ...input.runName === undefined ? {} : { label: input.runName },
        objective: input.objective,
        summary: input.cause === undefined ? input.summary : `${input.summary} (cause: ${input.cause})`,
        ...input.evidence === undefined ? {} : { evidence: input.evidence },
      }, archiveOptions()).written
      if (written) {
        supersedeEarlierRound(input)
        appendCaptainExperience({
          runId: input.runId,
          ...input.status === undefined ? {} : { status: input.status },
          objective: input.objective,
          summary: input.summary,
          ...input.evidence === undefined ? {} : { evidence: input.evidence },
        }, archiveOptions())
      }
      return written
    },
    dispose() {
      disposed = true
      pending.clear()
      members.clear()
      owned.clear()
      roundsWritten.clear()
    },
  }
}

export function memberFromStart(info: WorkflowAgentInfo): ArchiveMemberStart {
  return {
    seq: info.seq,
    label: info.label,
    ...info.phase === undefined ? {} : { phase: info.phase },
    ...info.childId === undefined ? {} : { childId: String(info.childId) },
  }
}

export function memberFromEnd(info: WorkflowAgentEndInfo): ArchiveMemberEnd {
  return { seq: info.seq, outcome: info.outcome }
}


const EXCERPT_CHARS = 900

function excerpt(text: string, limit = EXCERPT_CHARS): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length <= limit ? flat : `${flat.slice(0, limit)}…`
}

export function roundArchiveSummary(report: WorkflowReport | undefined, cause: string | undefined): string {
  if (report === undefined) {
    return cause === undefined
      ? 'round settled without a report; no finding was archived for it'
      : `round produced no report: ${cause}`
  }
  const verified = report.tasks.filter(task => task.status === 'verified').length
  const parts: string[] = [
    `status ${report.status}`,
    `verified ${verified}/${report.tasks.length} task(s)`,
    `confirmed ${report.confirmed.length} criterion/criteria`,
  ]
  if (report.synthesis.summary !== undefined && report.synthesis.summary.trim() !== '') {
    parts.push(`answer: ${excerpt(report.synthesis.summary)}`)
  }
  for (const task of report.tasks) {
    const reason = task.error ?? report.incomplete.find(item => item.taskId === task.id)?.reason
    parts.push(`task ${task.id} ${task.status}: ${excerpt(task.title, 160)}${reason === undefined ? '' : ` — ${excerpt(reason, 240)}`}`)
  }
  for (const uncertainty of report.uncertainties.slice(0, 4)) {
    parts.push(`uncertain: ${excerpt(uncertainty.text, 240)}`)
  }
  for (const error of report.errors.slice(0, 4)) {
    parts.push(`error ${error.phase}: ${excerpt(error.message, 240)}`)
  }
  if (cause !== undefined) parts.push(`cause: ${cause}`)
  return parts.join(' · ')
}

export function roundArchiveEvidence(report: WorkflowReport | undefined): string[] {
  if (report === undefined) return []
  return report.confirmed.map(item => `[${item.taskId}] ${item.criterion}: ${item.evidence}`)
}
