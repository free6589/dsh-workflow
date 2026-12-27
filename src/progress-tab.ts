
import { NAMING_LANGUAGES, SYNTHESIS_FINAL_MARK, synthesisDraftLabel } from './naming.js'
import {
  PROGRESS_AGENT_END,
  PROGRESS_AGENT_IMAGE,
  PROGRESS_AGENT_START,
  PROGRESS_AGENT_TITLE,
  PROGRESS_TASK_TITLE_CHARS,
  PROGRESS_GUARDIAN_END,
  PROGRESS_GUARDIAN_FINDING,
  PROGRESS_GUARDIAN_START,
  PROGRESS_IMAGE_LIMIT,
  PROGRESS_IMAGE_MEDIA_TYPES,
  PROGRESS_PLAN_ANNOUNCE,
  PROGRESS_RUN_START,
  PROGRESS_VIOLATION,
  normalizeProgressRecord,
} from './records.js'
import type { ProgressImageRef, ProgressPlanAnnounceTask } from './records.js'

export const PROGRESS_EVENT_TYPES = [
  'plugin:dsh-workflow/progress/run-start',
  'plugin:dsh-workflow/progress/agent-start',
  'plugin:dsh-workflow/progress/agent-end',
  'plugin:dsh-workflow/progress/summary-final',
  'plugin:dsh-workflow/progress/summary-rejected',
  'plugin:dsh-workflow/progress/plan-announce',
  'plugin:dsh-workflow/progress/guardian-start',
  'plugin:dsh-workflow/progress/guardian-finding',
  'plugin:dsh-workflow/progress/guardian-end',
  'plugin:dsh-workflow/progress/agent-image',
  'plugin:dsh-workflow/progress/agent-title',
  'plugin:dsh-workflow/progress/violation',
  'plugin:dsh-workflow/progress/run-end',
] as const

export const PROGRESS_DETAIL_EVENT_TYPE = 'tool-workflow/stage-detail'

export const PROGRESS_SUMMARY_FINAL_EVENT_TYPE = 'plugin:dsh-workflow/progress/summary-final'

export const PROGRESS_SUMMARY_REJECTED_EVENT_TYPE = 'plugin:dsh-workflow/progress/summary-rejected'

export const PROGRESS_VIEW_TARGET = 'dsh-workflow-progress'

export const PROGRESS_NODE_KIND = 'dsh-workflow-progress-run'

export type ProgressState = 'pending' | 'doing' | 'done' | 'blocked' | 'cancelled' | 'failed'

export type DetailSource = 'stage-detail' | 'coordination' | 'not-reported'

export const DETAIL_FIELDS = [
  'workCommit',
  'changes',
  'testsRun',
  'results',
  'localRuntimeVerified',
  'blockers',
  'nextAction',
] as const

export type DetailFieldKey = (typeof DETAIL_FIELDS)[number]

const DETAIL_FIELD_BY_TOKEN: Readonly<Record<string, DetailFieldKey>> = {
  workcommit: 'workCommit',
  changes: 'changes',
  change: 'changes',
  testsrun: 'testsRun',
  tests: 'testsRun',
  results: 'results',
  result: 'results',
  testresults: 'results',
  localruntimeverified: 'localRuntimeVerified',
  blockers: 'blockers',
  blocker: 'blockers',
  nextaction: 'nextAction',
  next: 'nextAction',
}

function canonicalDetailField(name: string): DetailFieldKey | undefined {
  return DETAIL_FIELD_BY_TOKEN[name.toLowerCase().replace(/[^a-z0-9]/g, '')]
}

export interface ProgressEventRecord {
  readonly type: string
  readonly seq?: number
  readonly time?: number
  readonly data: Readonly<Record<string, unknown>>
}

export interface ProgressMemberFact {
  seq: number
  label: string
  phase?: string
  childId: string
  title?: string
  order: number
  startedAt?: number
  endedAt?: number
  outcome?: string
  images?: ProgressImageRef[]
}

export function readProgressImages(value: unknown): ProgressImageRef[] {
  if (!Array.isArray(value)) return []
  const out: ProgressImageRef[] = []
  for (const entry of value) {
    if (out.length >= PROGRESS_IMAGE_LIMIT) break
    const record = asRecord(entry)
    if (record === undefined) continue
    const attachmentId = typeof record['attachmentId'] === 'string' ? record['attachmentId'].trim() : ''
    const mediaType = typeof record['mediaType'] === 'string' ? record['mediaType'] : ''
    if (attachmentId === '' || !PROGRESS_IMAGE_MEDIA_TYPES.includes(mediaType)) continue
    const bytes = Number(record['bytes'])
    const width = Number(record['width'])
    const height = Number(record['height'])
    const positive = (numeric: number): boolean => Number.isSafeInteger(numeric) && numeric > 0
    if (!positive(bytes) || !positive(width) || !positive(height)) continue
    if (out.some((known) => known.attachmentId === attachmentId)) continue
    const rawName = record['name']
    const name = typeof rawName === 'string' ? rawName.replace(/\s+/g, ' ').trim() : ''
    const image: ProgressImageRef = { attachmentId, mediaType, bytes, width, height }
    if (name !== '') image.name = name.slice(0, 120)
    out.push(image)
  }
  return out
}

export interface ProgressGuardianFindingFact {
  seq: number
  label: string
  signal: 'timeout' | 'heartbeat-loss'
  action: 'cancel-run' | 'rescue' | 'observe'
  reason: string
  atMs?: number
}

export interface ProgressGuardianFacts {
  started: boolean
  armed: boolean
  budgetMs: number
  ended: boolean
  cancelled: boolean
  findings: ProgressGuardianFindingFact[]
}

export interface ProgressViolationFact {
  childId: string
  label: string
  atMs?: number
}

export interface ProgressRunFacts {
  runId: string
  name: string
  anchorSeq: number
  startedAt?: number
  endedAt?: number
  stopReason?: string
  members: ProgressMemberFact[]
  plan?: ProgressPlanAnnounceTask[]
  guardian?: ProgressGuardianFacts
  violations?: ProgressViolationFact[]
  details: ProgressStageDetailFact[]
  summaryFinalDraft?: number
  summaryRejected?: { drafts: number, stage: 'check' | 'verify', reason: string }
}

export interface ProgressStageDefinition {
  key: string
  tokens: readonly string[]
  edge: boolean
}

export const PROGRESS_STAGES: readonly ProgressStageDefinition[] = [
  { key: 'start', tokens: [], edge: true },
  { key: 'plan', tokens: ['规划', 'plan'], edge: false },
  { key: 'execute', tokens: ['执行', 'execute'], edge: false },
  { key: 'verify', tokens: ['检查', '核验', 'verify'], edge: false },
  { key: 'synthesize', tokens: ['汇总', 'synthesize'], edge: false },
  { key: 'end', tokens: [], edge: true },
]

export interface ProgressChainStageDefinition {
  key: 'execute' | 'check' | 'review'
  tokens: readonly string[]
}

export const PROGRESS_CHAIN: readonly ProgressChainStageDefinition[] = [
  { key: 'execute', tokens: ['执行', 'execute', 'worker'] },
  { key: 'check', tokens: ['检查', '核验', 'verify', 'check', 'verifier'] },
  { key: 'review', tokens: ['复核', 'review', 'supervisor', 'reviewer'] },
]

export interface ProgressChainSlot {
  key: ProgressChainStageDefinition['key']
  members: ProgressMemberFact[]
  state: ProgressState
  reached: boolean
}

export interface ProgressStageDetailFact {
  phase?: string
  fields: Partial<Record<DetailFieldKey, string>>
  coordinationText?: string
}

export interface ProgressNodeModel {
  key: string
  kind: 'edge' | 'stage' | 'extra'
  label: string
  state: ProgressState
  members: ProgressMemberFact[]
  evidence: ProgressMemberFact[]
  phases: string[]
  derived: boolean
  reason?: 'runEndedUnsettled' | 'outcomeUnsettled'
  stageDetail?: ProgressStageDetailFact
  taskNumber?: number
  guardian?: true
  chain?: ProgressChainSlot[]
}

export interface ProgressPercent {
  settled: number
  declared: number
  value?: number
}

export interface ProgressTrackModel {
  runId: string
  name: string
  ended: boolean
  stopReason?: string
  nodes: ProgressNodeModel[]
  percent?: ProgressPercent
  stageDetail?: ProgressStageDetailFact
}

export interface DeriveOptions {
  labelFor?: (stageKey: string) => string
}

export interface DetailField {
  key: DetailFieldKey
  value?: string
  source: DetailSource
}

export interface DetailReport {
  fields: DetailField[]
  coordinationRaw?: string
}

export interface CoordinationBlock {
  fields: Partial<Record<DetailFieldKey, string>>
  raw: string
}

export interface DetailSources {
  readonly stageDetail?: Readonly<Record<string, unknown>>
  readonly coordinationText?: string
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  return value as Record<string, unknown>
}

function fieldText(value: unknown): string | undefined {
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed === '' ? undefined : trimmed
  }
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  if (Array.isArray(value)) {
    const parts = value.map(fieldText).filter((part): part is string => part !== undefined)
    return parts.length === 0 ? undefined : parts.join(' · ')
  }
  return undefined
}

function pickDetailFields(source: Readonly<Record<string, unknown>>): Partial<Record<DetailFieldKey, string>> {
  const fields: Partial<Record<DetailFieldKey, string>> = {}
  for (const [name, raw] of Object.entries(source)) {
    const key = canonicalDetailField(name)
    if (key === undefined || fields[key] !== undefined) continue
    const text = fieldText(raw)
    if (text !== undefined) fields[key] = text
  }
  return fields
}

function readPlanTasks(value: unknown): ProgressPlanAnnounceTask[] | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined
  const tasks: ProgressPlanAnnounceTask[] = []
  for (const entry of value) {
    const task = asRecord(entry)
    if (task === undefined) return undefined
    const id = typeof task['id'] === 'string' ? task['id'] : ''
    const phase = typeof task['phase'] === 'string' ? task['phase'] : ''
    if (id.trim() === '' || phase.trim() === '') return undefined
    tasks.push({ id, phase })
  }
  return tasks
}


function readProgressTaskTitle(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const title = value.replace(/\s+/g, ' ').trim()
  if (title === '') return undefined
  return Array.from(title).slice(0, PROGRESS_TASK_TITLE_CHARS).join('')
}

export function foldProgressRuns(records: readonly ProgressEventRecord[]): ProgressRunFacts[] {
  interface Draft {
    runId: string
    name: string
    anchorSeq: number
    startedAt?: number
    endedAt?: number
    stopReason?: string
    members: Map<number, ProgressMemberFact>
    order: number[]
    settlements: Map<number, string>
    titles: Map<number, string>
    details: ProgressStageDetailFact[]
    plan?: ProgressPlanAnnounceTask[]
    guardian?: ProgressGuardianFacts
    violations?: ProgressViolationFact[]
    summaryFinalDraft?: number
    summaryRejected?: { drafts: number, stage: 'check' | 'verify', reason: string }
  }
  const drafts = new Map<string, Draft>()
  let index = 0
  for (const record of records) {
    const seq = typeof record.seq === 'number' && Number.isFinite(record.seq) ? record.seq : index
    index += 1
    if (normalizeProgressRecord(record.type) !== PROGRESS_RUN_START) continue
    const data = asRecord(record.data) ?? {}
    const runId = typeof data['runId'] === 'string' ? data['runId'] : undefined
    if (runId === undefined || drafts.has(runId)) continue
    drafts.set(runId, {
      runId,
      name: typeof data['name'] === 'string' ? data['name'] : '',
      anchorSeq: seq,
      members: new Map(),
      order: [],
      settlements: new Map(),
      titles: new Map(),
      details: [],
      ...record.time === undefined ? {} : { startedAt: record.time },
    })
  }
  index = 0
  for (const record of records) {
    const seq = typeof record.seq === 'number' && Number.isFinite(record.seq) ? record.seq : index
    index += 1
    const type = normalizeProgressRecord(record.type)
    const data = asRecord(record.data) ?? {}
    const runId = typeof data['runId'] === 'string' ? data['runId'] : undefined
    const isDetail = type === PROGRESS_DETAIL_EVENT_TYPE
    const isSummaryFinal = type === PROGRESS_SUMMARY_FINAL_EVENT_TYPE
    const isSummaryRejected = type === PROGRESS_SUMMARY_REJECTED_EVENT_TYPE
    const isPlanAnnounce = type === PROGRESS_PLAN_ANNOUNCE
    if (!isDetail && !isSummaryFinal && !isSummaryRejected && !isPlanAnnounce && !(PROGRESS_EVENT_TYPES as readonly string[]).includes(type)) continue
    if (runId === undefined) continue
    if (type === PROGRESS_RUN_START) continue
    const draft = drafts.get(runId)
    if (draft === undefined) continue
    if (seq < draft.anchorSeq) draft.anchorSeq = seq
    if (isDetail) {
      const fields = pickDetailFields(data)
      const coordinationText = typeof data['coordination'] === 'string' ? data['coordination'] : undefined
      if (Object.keys(fields).length === 0 && coordinationText === undefined) continue
      const phase = typeof data['phase'] === 'string' ? data['phase'] : undefined
      draft.details.push({
        fields,
        ...phase === undefined ? {} : { phase },
        ...coordinationText === undefined ? {} : { coordinationText },
      })
      continue
    }
    if (isSummaryFinal) {
      const draftNumber = Number(data['draft'])
      if (!Number.isFinite(draftNumber) || Math.trunc(draftNumber) < 1) continue
      if (draft.summaryFinalDraft === undefined) draft.summaryFinalDraft = Math.trunc(draftNumber)
      continue
    }
    if (isSummaryRejected) {
      const drafts = Number(data['drafts'])
      if (!Number.isFinite(drafts) || Math.trunc(drafts) < 1) continue
      const stage = data['stage']
      if (stage !== 'check' && stage !== 'verify') continue
      const reason = typeof data['reason'] === 'string' ? data['reason'].trim() : ''
      if (reason === '') continue
      if (draft.summaryRejected === undefined) draft.summaryRejected = { drafts: Math.trunc(drafts), stage, reason }
      continue
    }
    if (isPlanAnnounce) {
      const plan = readPlanTasks(data['tasks'])
      if (plan === undefined) continue
      draft.plan = plan
      continue
    }
    if (type === PROGRESS_GUARDIAN_START) {
      const previous = draft.guardian
      const budget = Number(data['budgetMs'])
      draft.guardian = {
        started: true,
        armed: data['armed'] === true,
        budgetMs: Number.isFinite(budget) && budget > 0 ? Math.trunc(budget) : 0,
        ended: previous?.ended ?? false,
        cancelled: previous?.cancelled ?? false,
        findings: previous?.findings ?? [],
      }
      continue
    }
    if (type === PROGRESS_GUARDIAN_FINDING) {
      const memberSeq = Number(data['seq'])
      if (!Number.isFinite(memberSeq)) continue
      const guardian: ProgressGuardianFacts = draft.guardian ?? {
        started: false, armed: false, budgetMs: 0, ended: false, cancelled: false, findings: [],
      }
      guardian.findings.push({
        seq: memberSeq,
        label: typeof data['label'] === 'string' ? data['label'] : '',
        signal: data['signal'] === 'heartbeat-loss' ? 'heartbeat-loss' : 'timeout',
        action: data['action'] === 'rescue' ? 'rescue' : data['action'] === 'cancel-run' ? 'cancel-run' : 'observe',
        reason: typeof data['reason'] === 'string' ? data['reason'] : '',
        ...typeof data['atMs'] === 'number' && Number.isFinite(data['atMs']) ? { atMs: data['atMs'] } : {},
      })
      draft.guardian = guardian
      continue
    }
    if (type === PROGRESS_GUARDIAN_END) {
      const previous: ProgressGuardianFacts = draft.guardian ?? {
        started: false, armed: false, budgetMs: 0, ended: false, cancelled: false, findings: [],
      }
      draft.guardian = { ...previous, ended: true, cancelled: data['cancelled'] === true }
      continue
    }
    if (type === PROGRESS_AGENT_TITLE) {
      const memberSeq = Number(data['seq'])
      const title = readProgressTaskTitle(data['title'])
      if (!Number.isFinite(memberSeq) || title === undefined) continue
      const member = draft.members.get(memberSeq)
      if (member !== undefined) {
        if (member.title === undefined) member.title = title
      } else if (!draft.titles.has(memberSeq)) {
        draft.titles.set(memberSeq, title)
      }
      continue
    }
    if (type === PROGRESS_AGENT_IMAGE) {
      const memberSeq = Number(data['seq'])
      if (!Number.isFinite(memberSeq)) continue
      const member = draft.members.get(memberSeq)
      if (member === undefined) continue
      const images = readProgressImages(data['images'])
      if (images.length === 0) continue
      const existing = member.images ?? []
      for (const image of images) {
        if (existing.length >= PROGRESS_IMAGE_LIMIT) break
        if (existing.some((known) => known.attachmentId === image.attachmentId)) continue
        existing.push(image)
      }
      member.images = existing
      continue
    }
    if (type === PROGRESS_VIOLATION) {
      const childId = typeof data['childId'] === 'string' ? data['childId'].trim() : ''
      if (childId === '') continue
      const violations = draft.violations ?? (draft.violations = [])
      if (violations.some((known) => known.childId === childId)) continue
      violations.push({
        childId,
        label: typeof data['label'] === 'string' ? data['label'] : '',
        ...record.time === undefined ? {} : { atMs: record.time },
      })
      continue
    }
    if (type === PROGRESS_AGENT_START) {
      const memberSeq = Number(data['seq'])
      if (!Number.isFinite(memberSeq)) continue
      if (draft.members.has(memberSeq)) continue
      const phase = typeof data['phase'] === 'string' ? data['phase'] : undefined
      draft.members.set(memberSeq, {
        seq: memberSeq,
        label: typeof data['label'] === 'string' ? data['label'] : '',
        childId: typeof data['childId'] === 'string' ? data['childId'] : '',
        order: draft.order.length,
        ...phase === undefined ? {} : { phase },
        ...draft.titles.has(memberSeq) ? { title: draft.titles.get(memberSeq)! } : {},
        ...record.time === undefined ? {} : { startedAt: record.time },
      })
      draft.order.push(memberSeq)
      continue
    }
    if (type === PROGRESS_AGENT_END) {
      const memberSeq = Number(data['seq'])
      if (!Number.isFinite(memberSeq)) continue
      draft.settlements.set(memberSeq, typeof data['outcome'] === 'string' ? data['outcome'] : 'failed')
      const member = draft.members.get(memberSeq)
      if (member !== undefined && record.time !== undefined) member.endedAt = record.time
      continue
    }
    if (draft.stopReason === undefined) {
      draft.stopReason = typeof data['stopReason'] === 'string' ? data['stopReason'] : 'error'
      if (record.time !== undefined) draft.endedAt = record.time
    }
  }
  const runs: ProgressRunFacts[] = []
  for (const draft of drafts.values()) {
    for (const [memberSeq, outcome] of draft.settlements) {
      const member = draft.members.get(memberSeq)
      if (member !== undefined) member.outcome = outcome
    }
    if (draft.summaryFinalDraft !== undefined) markFinalDraft(draft.members.values(), draft.summaryFinalDraft)
    const members = draft.order.map((memberSeq) => draft.members.get(memberSeq)).filter((member): member is ProgressMemberFact => member !== undefined)
    runs.push({
      runId: draft.runId,
      name: draft.name,
      anchorSeq: draft.anchorSeq,
      members,
      details: draft.details,
      ...draft.plan === undefined ? {} : { plan: draft.plan },
      ...draft.guardian === undefined ? {} : { guardian: draft.guardian },
      ...draft.violations === undefined ? {} : { violations: draft.violations },
      ...draft.startedAt === undefined ? {} : { startedAt: draft.startedAt },
      ...draft.endedAt === undefined ? {} : { endedAt: draft.endedAt },
      ...draft.stopReason === undefined ? {} : { stopReason: draft.stopReason },
      ...draft.summaryFinalDraft === undefined ? {} : { summaryFinalDraft: draft.summaryFinalDraft },
      ...draft.summaryRejected === undefined ? {} : { summaryRejected: draft.summaryRejected },
    })
  }
  return runs.sort((left, right) => left.anchorSeq - right.anchorSeq)
}

function markFinalDraft(members: Iterable<ProgressMemberFact>, draft: number): void {
  for (const language of NAMING_LANGUAGES) {
    const name = synthesisDraftLabel(draft, language)
    let landed: ProgressMemberFact | undefined
    for (const member of members) {
      if (member.label !== name) continue
      if (landed === undefined || member.order > landed.order) landed = member
    }
    if (landed === undefined) continue
    landed.label = synthesisDraftLabel(draft, language, true)
    return
  }
}

export function selectActiveRun(runs: readonly ProgressRunFacts[]): ProgressRunFacts | undefined {
  let best: ProgressRunFacts | undefined
  for (const run of runs) {
    if (best === undefined) { best = run; continue }
    if (run.anchorSeq > best.anchorSeq) { best = run; continue }
    if (run.anchorSeq === best.anchorSeq && best.stopReason !== undefined && run.stopReason === undefined) best = run
  }
  return best
}

function attemptBaseLabel(label: string | undefined): string {
  const text = typeof label === 'string' ? label.trim() : ''
  const match = /^(.*?)\s*[（(][^（()）]*\d[^（()）]*[)）]$/u.exec(text)
  if (match === null) return text
  return (match[1] ?? '').trim()
}

function attemptUnitOf(member: ProgressMemberFact): string {
  return `${member.phase ?? ''}\u0000${attemptBaseLabel(member.label)}`
}

export function recoveredFailureSeqs(members: readonly ProgressMemberFact[]): Set<number> {
  const recovered = new Set<number>()
  for (const member of members) {
    if (member.outcome !== 'failed') continue
    const unit = attemptUnitOf(member)
    for (const later of members) {
      if (later.order <= member.order) continue
      if (later.outcome !== 'completed' && later.outcome !== undefined) continue
      if (attemptUnitOf(later) !== unit) continue
      recovered.add(member.seq)
      break
    }
  }
  return recovered
}

export function currentFailureCount(members: readonly ProgressMemberFact[]): number {
  const recovered = recoveredFailureSeqs(members)
  let count = 0
  for (const member of members) {
    if (member.outcome === 'failed' && !recovered.has(member.seq)) count += 1
  }
  return count
}

export function nodeState(
  members: readonly ProgressMemberFact[],
  ended: boolean,
  cancelled = false,
): ProgressState {
  const recovered = recoveredFailureSeqs(members)
  const current = recovered.size === 0 ? members : members.filter((member) => !recovered.has(member.seq))
  const settled = current.filter((member) => member.outcome !== undefined)
  const unsettled = current.length - settled.length
  if (settled.some((member) => member.outcome === 'failed')) return 'failed'
  if (!ended && unsettled > 0) return 'doing'
  if (settled.length > 0 && settled.length === current.length && settled.every((member) => member.outcome === 'completed')) return 'done'
  if (ended && unsettled > 0) return cancelled ? 'cancelled' : 'blocked'
  if (settled.some((member) => member.outcome === 'cancelled')) return 'cancelled'
  if (settled.some((member) => member.outcome !== 'completed' && member.outcome !== 'cancelled')) return 'blocked'
  return 'pending'
}

function blockedReason(members: readonly ProgressMemberFact[], ended: boolean): 'runEndedUnsettled' | 'outcomeUnsettled' {
  const unsettled = members.length - members.filter((member) => member.outcome !== undefined).length
  return ended && unsettled > 0 ? 'runEndedUnsettled' : 'outcomeUnsettled'
}

export function percentOf(members: readonly ProgressMemberFact[]): ProgressPercent | undefined {
  const declared = members.length
  if (declared === 0) return undefined
  const settled = members.filter((member) => member.outcome !== undefined).length
  return { settled, declared, value: Math.round((settled / declared) * 100) }
}

function isWordChar(character: string): boolean {
  return character !== '' && /[a-z0-9_]/i.test(character)
}

function phaseCarriesToken(haystack: string, token: string): boolean {
  const needle = token.toLowerCase()
  if (needle === '') return false
  if (!/[a-z0-9]/i.test(needle)) return haystack.includes(needle)
  let from = 0
  for (;;) {
    const at = haystack.indexOf(needle, from)
    if (at === -1) return false
    const before = at === 0 ? '' : haystack.slice(at - 1, at)
    const after = haystack.slice(at + needle.length, at + needle.length + 1)
    if (!isWordChar(before) && !isWordChar(after)) return true
    from = at + 1
  }
}

export function stageForPhase(phase: string): ProgressStageDefinition | undefined {
  if (taskNumberIn(phase) !== undefined) return undefined
  const haystack = phase.toLowerCase()
  for (const stage of PROGRESS_STAGES) {
    if (stage.edge) continue
    if (stage.tokens.some((token) => phaseCarriesToken(haystack, token))) return stage
  }
  return undefined
}

const STAGE_ROLE_LABELS: Readonly<Record<string, readonly string[]>> = {
  plan: ['规划助手', '规划', 'planner'],
  execute: ['执行', 'execute', 'worker'],
  verify: ['检查', '核验', 'verify', 'check', 'verifier'],
  synthesize: ['汇总助手', '汇总', 'summarize', 'synthesizer'],
}

function stageForRoleLabel(label: string): ProgressStageDefinition | undefined {
  const haystack = label.toLowerCase()
  for (const stage of PROGRESS_STAGES) {
    const labels = STAGE_ROLE_LABELS[stage.key]
    if (labels === undefined) continue
    if (labels.some((token) => phaseCarriesToken(haystack, token))) return stage
  }
  return undefined
}

function chainStageForLabel(label: string): ProgressChainStageDefinition | undefined {
  const haystack = label.toLowerCase()
  for (const slot of PROGRESS_CHAIN) {
    if (slot.tokens.some((token) => phaseCarriesToken(haystack, token))) return slot
  }
  return undefined
}

export function chainOf(members: readonly ProgressMemberFact[], ended: boolean): ProgressChainSlot[] {
  const bySlot = new Map<string, ProgressMemberFact[]>()
  for (const member of members) {
    const slot = chainStageForLabel(member.label)
    if (slot === undefined) continue
    const list = bySlot.get(slot.key)
    if (list === undefined) bySlot.set(slot.key, [member])
    else list.push(member)
  }
  return PROGRESS_CHAIN.map((slot): ProgressChainSlot => {
    const rows = bySlot.get(slot.key) ?? []
    return {
      key: slot.key,
      members: rows,
      state: rows.length === 0 ? 'pending' : nodeState(rows, ended),
      reached: rows.length > 0,
    }
  })
}

export function taskNumberIn(phase: string | undefined): number | undefined {
  if (typeof phase !== 'string') return undefined
  const match = /^\s*(?:任务|task)\s*(\d+)/iu.exec(phase)
  if (match === null) return undefined
  const value = Number(match[1])
  return Number.isInteger(value) && value > 0 ? value : undefined
}

export function isGuardianCard(text: string | undefined): boolean {
  if (typeof text !== 'string') return false
  return /^(?:guardian|守卫)/iu.test(text.trim())
}

export interface ProgressTaskCardDraft {
  phase: string
  members: ProgressMemberFact[]
}

export function orderTaskCards<T extends ProgressTaskCardDraft>(cards: readonly T[]): T[] {
  const ordered = [...cards]
  const numbered = ordered
    .map((card, index) => ({ card, index, number: taskNumberIn(card.phase) }))
    .filter((entry): entry is { card: T, index: number, number: number } => entry.number !== undefined)
  numbered.sort((left, right) => left.number - right.number || left.index - right.index)
  numbered.forEach((entry, position) => { ordered[entry.index] = numbered[position]!.card })
  const guardianAt = ordered.findIndex((card) => isGuardianCard(card.phase))
  const lastNumbered = ordered.reduce((last, card, index) => (taskNumberIn(card.phase) === undefined ? last : index), -1)
  if (guardianAt !== -1 && lastNumbered !== -1 && guardianAt < lastNumbered) {
    const [guardian] = ordered.splice(guardianAt, 1)
    if (guardian !== undefined) ordered.splice(lastNumbered, 0, guardian)
  }
  return ordered
}

export function deriveTrack(run: ProgressRunFacts, options: DeriveOptions = {}): ProgressTrackModel {
  const labelFor = options.labelFor ?? ((stageKey: string) => stageKey)
  const ended = run.stopReason !== undefined
  const byStage = new Map<string, ProgressMemberFact[]>()
  const byStagePhases = new Map<string, string[]>()
  const evidenceByStage = new Map<string, ProgressMemberFact[]>()
  const extras: ProgressTaskCardDraft[] = []
  const unphased: ProgressMemberFact[] = []
  for (const member of run.members) {
    const phase = member.phase
    if (phase === undefined) {
      unphased.push(member)
      continue
    }
    const stage = stageForPhase(phase)
    if (stage === undefined) {
      const existing = extras.find((entry) => entry.phase === phase)
      if (existing === undefined) extras.push({ phase, members: [member] })
      else existing.members.push(member)
      const roleStage = stageForRoleLabel(member.label)
      if (roleStage !== undefined) {
        const evidence = evidenceByStage.get(roleStage.key)
        if (evidence === undefined) evidenceByStage.set(roleStage.key, [member])
        else evidence.push(member)
      }
      continue
    }
    const list = byStage.get(stage.key)
    if (list === undefined) {
      byStage.set(stage.key, [member])
      byStagePhases.set(stage.key, [phase])
    } else {
      list.push(member)
      const phases = byStagePhases.get(stage.key)
      if (phases !== undefined && !phases.includes(phase)) phases.push(phase)
    }
  }
  const edgeState = (stageKey: string): ProgressState => {
    if (stageKey === 'start') return 'done'
    if (!ended) return 'doing'
    if (run.stopReason === 'cancelled') return 'cancelled'
    if (run.stopReason === 'completed') return 'done'
    return 'failed'
  }
  const detailByPhase = new Map<string, ProgressStageDetailFact>()
  let runDetail: ProgressStageDetailFact | undefined
  for (const detail of Array.isArray(run.details) ? run.details : []) {
    if (detail === undefined) continue
    if (detail.phase === undefined) {
      runDetail = detail
      continue
    }
    if (!detailByPhase.has(detail.phase)) detailByPhase.set(detail.phase, detail)
  }
  const detailOf = (phases: readonly string[]): ProgressStageDetailFact | undefined => {
    for (const phase of phases) {
      const detail = detailByPhase.get(phase)
      if (detail !== undefined) return detail
    }
    return undefined
  }
  const node = (definition: ProgressStageDefinition | undefined, key: string, kind: ProgressNodeModel['kind'], members: ProgressMemberFact[], phases: string[], label?: string, evidence: ProgressMemberFact[] = []): ProgressNodeModel => {
    const rows = members.length > 0 ? members : evidence
    const state = definition !== undefined && definition.edge ? edgeState(definition.key) : nodeState(rows, ended)
    const reason = state === 'blocked' ? blockedReason(rows, ended) : undefined
    const detail = detailOf(phases)
    return {
      key,
      kind,
      label: label ?? (definition === undefined ? key : labelFor(definition.key)),
      state,
      members,
      evidence,
      phases,
      derived: state === 'blocked',
      ...reason === undefined ? {} : { reason },
      ...detail === undefined ? {} : { stageDetail: detail },
    }
  }
  const cardNode = (card: ProgressTaskCardDraft): ProgressNodeModel => {
    const phases = card.phase === '' ? [] : [card.phase]
    const base = node(undefined, `phase:${card.phase}`, 'extra', card.members, phases, card.phase)
    if (isGuardianCard(card.phase)) return { ...base, guardian: true }
    const taskNumber = taskNumberIn(card.phase)
    return {
      ...base,
      ...taskNumber === undefined ? {} : { taskNumber },
      chain: chainOf(card.members, ended),
    }
  }
  const nodes: ProgressNodeModel[] = []
  for (const stage of PROGRESS_STAGES) {
    nodes.push(node(stage, `stage:${stage.key}`, stage.edge ? 'edge' : 'stage', byStage.get(stage.key) ?? [], byStagePhases.get(stage.key) ?? [], undefined, evidenceByStage.get(stage.key) ?? []))
    if (stage.key === 'execute') {
      const cards: ProgressTaskCardDraft[] = []
      for (const task of Array.isArray(run.plan) ? run.plan : []) {
        if (cards.some((card) => card.phase === task.phase)) continue
        cards.push({ phase: task.phase, members: [] })
      }
      for (const extra of extras) {
        const planned = cards.find((card) => card.phase === extra.phase)
        if (planned === undefined) cards.push(extra)
        else planned.members.push(...extra.members)
      }
      if (unphased.length > 0) cards.push({ phase: '', members: unphased })
      for (const card of orderTaskCards(cards)) nodes.push(cardNode(card))
    }
  }
  const percent = percentOf(run.members)
  return {
    runId: run.runId,
    name: run.name,
    ended,
    nodes,
    ...percent === undefined ? {} : { percent },
    ...run.stopReason === undefined ? {} : { stopReason: run.stopReason },
    ...runDetail === undefined ? {} : { stageDetail: runDetail },
  }
}

export type ProgressStoryState = 'waiting' | 'running' | 'done' | 'failed' | 'cancelled'

export type ProgressFlowKind = 'start' | 'plan' | 'execute' | 'check' | 'review' | 'summarize' | 'end'

export interface ProgressFlowRejected {
  drafts: number
  stage: 'check' | 'verify'
  reason: string
}

export interface ProgressFlowSubNode {
  key: string
  taskNumber: number
  title: string
  state: ProgressState
  members: ProgressMemberFact[]
}

export interface ProgressFlowNode {
  key: string
  kind: ProgressFlowKind
  ordinal: number
  state: ProgressState
  members: ProgressMemberFact[]
  subs?: ProgressFlowSubNode[]
  rejected?: ProgressFlowRejected
}

export interface ProgressFlow {
  state: ProgressStoryState
  nodes: ProgressFlowNode[]
  at: number
  total: number
  remaining: number
  final?: { draft: number; seq: number }
}

const FLOW_LEG_TOKENS: ReadonlyArray<{ kind: ProgressFlowKind, tokens: readonly string[] }> = [
  { kind: 'plan', tokens: ['规划助手', '规划', 'planner', 'plan'] },
  { kind: 'execute', tokens: ['执行', 'execute', 'worker'] },
  { kind: 'check', tokens: ['检查', '核验', 'check', 'verifier', 'verify'] },
  { kind: 'review', tokens: ['复核', 'review', 'supervisor', 'reviewer'] },
  { kind: 'summarize', tokens: ['汇总助手', '汇总', 'summarize', 'synthesizer'] },
]

function flowLegOf(label: string): ProgressFlowKind | undefined {
  const haystack = label.toLowerCase()
  for (const leg of FLOW_LEG_TOKENS) {
    if (leg.tokens.some((token) => phaseCarriesToken(haystack, token))) return leg.kind
  }
  return undefined
}

function firstNumberIn(text: string): number | undefined {
  const match = /\d+/u.exec(text)
  if (match === null) return undefined
  const value = Number(match[0])
  return Number.isInteger(value) && value > 0 ? value : undefined
}

export function rowState(member: ProgressMemberFact): ProgressState {
  if (member.outcome === undefined) return 'doing'
  if (member.outcome === 'completed') return 'done'
  if (member.outcome === 'cancelled') return 'cancelled'
  if (member.outcome === 'failed') return 'failed'
  return 'blocked'
}

function withoutFinalMark(text: string): string {
  for (const language of NAMING_LANGUAGES) {
    const mark = SYNTHESIS_FINAL_MARK[language]
    const bare = mark.trim()
    for (const suffix of [mark, bare]) {
      if (suffix === '' || !text.endsWith(suffix)) continue
      return text.slice(0, text.length - suffix.length).trim()
    }
  }
  return text
}

export function storyRoleOf(member: ProgressMemberFact): string {
  return withoutFinalMark(attemptBaseLabel(member.label))
}

function shippedDraftRow(members: readonly ProgressMemberFact[], draft: number): ProgressMemberFact | undefined {
  const latestNamed = (name: string): ProgressMemberFact | undefined => {
    let named: ProgressMemberFact | undefined
    for (const member of members) {
      if (member.label !== name) continue
      if (named === undefined || member.order > named.order) named = member
    }
    return named
  }
  for (const language of NAMING_LANGUAGES) {
    const marked = latestNamed(synthesisDraftLabel(draft, language, true))
    if (marked !== undefined) return marked
  }
  for (const language of NAMING_LANGUAGES) {
    const bare = latestNamed(synthesisDraftLabel(draft, language))
    if (bare !== undefined) return bare
  }
  return undefined
}

export function deriveProgressFlow(run: ProgressRunFacts): ProgressFlow {
  const ended = run.stopReason !== undefined
  const state: ProgressStoryState = !ended
    ? (run.members.length === 0 ? 'waiting' : 'running')
    : run.stopReason === 'completed' ? 'done' : run.stopReason === 'cancelled' ? 'cancelled' : 'failed'
  const rows = [...run.members].sort((left, right) => left.seq - right.seq)
  const start: ProgressFlowNode = { key: 'flow:start', kind: 'start', ordinal: 0, state: 'done', members: [] }
  const middle: Array<Pick<ProgressFlowNode, 'key' | 'kind' | 'ordinal' | 'members'>> = []
  for (const member of rows) {
    if (isGuardianCard(member.label)) continue
    const kind = flowLegOf(member.label)
    if (kind === undefined) {
      const previous = middle[middle.length - 1] ?? start
      previous.members.push(member)
      continue
    }
    const number = firstNumberIn(member.label)
    const previous = middle[middle.length - 1]
    if (previous !== undefined && previous.kind === kind && (number === undefined || number === previous.ordinal)) {
      previous.members.push(member)
      continue
    }
    middle.push({ key: `flow:${middle.length}:${kind}:${number ?? 1}`, kind, ordinal: number ?? 1, members: [member] })
  }
  const end: ProgressFlowNode = {
    key: 'flow:end',
    kind: 'end',
    ordinal: 0,
    state: !ended ? 'pending' : run.stopReason === 'completed' ? 'done' : run.stopReason === 'cancelled' ? 'cancelled' : 'failed',
    members: [],
  }
  const nodes: ProgressFlowNode[] = [
    start,
    ...middle.map((node): ProgressFlowNode => {
      const cancelled = run.stopReason === 'cancelled'
      const flowNode: ProgressFlowNode = { ...node, state: nodeState(node.members, ended, cancelled) }
      if (flowNode.kind !== 'execute' && flowNode.kind !== 'check' && flowNode.kind !== 'review') return flowNode
      const buckets = new Map<number, ProgressMemberFact[]>()
      const loose: ProgressMemberFact[] = []
      for (const member of node.members) {
        const taskNumber = taskNumberIn(member.phase)
        if (taskNumber === undefined) {
          loose.push(member)
          continue
        }
        const bucket = buckets.get(taskNumber)
        if (bucket === undefined) buckets.set(taskNumber, [member])
        else bucket.push(member)
      }
      if (buckets.size === 0) return flowNode
      const subs: ProgressFlowSubNode[] = [...buckets.entries()]
        .sort(([left], [right]) => left - right)
        .map(([taskNumber, rows]) => ({
          key: `${node.key}:t${taskNumber}`,
          taskNumber,
          title: rows[0]!.phase ?? rows[0]!.label,
          state: nodeState(rows, ended),
          members: rows,
        }))
      return { ...flowNode, members: loose, subs }
    }),
    end,
  ]
  const rejected = run.summaryFinalDraft === undefined ? run.summaryRejected : undefined
  if (rejected !== undefined) {
    const summary = nodes.findLast((node) => node.kind === 'summarize')
    if (summary === undefined) {
      nodes.splice(nodes.length - 1, 0, {
        key: `flow:${middle.length}:summarize:1`,
        kind: 'summarize',
        ordinal: 1,
        state: 'failed',
        members: [],
        rejected,
      })
    } else {
      nodes[nodes.indexOf(summary)] = { ...summary, state: 'failed', rejected }
    }
  }
  const total = nodes.length
  let open = 0
  for (const member of rows) {
    if (member.outcome !== undefined) continue
    const index = nodes.findIndex((node) => node.members.includes(member)
      || (node.subs?.some((sub) => sub.members.includes(member)) ?? false))
    if (index !== -1) {
      open = index + 1
      break
    }
  }
  const broken = nodes.findIndex((node) => node.state === 'failed' || node.state === 'blocked')
  let at: number
  if (open !== 0) at = open
  else if (!ended) at = middle.length === 0 ? 1 : total
  else at = broken === -1 ? total : broken + 1
  const shipped = run.summaryFinalDraft === undefined ? undefined : shippedDraftRow(run.members, run.summaryFinalDraft)
  return {
    state,
    nodes,
    at,
    total,
    remaining: total - at,
    ...shipped === undefined || run.summaryFinalDraft === undefined ? {} : { final: { draft: run.summaryFinalDraft, seq: shipped.seq } },
  }
}

const COORDINATION_LABEL_LINE = /^[ \t>*_`-]*([A-Za-z][A-Za-z_ -]*?)[ \t]*[:：][ \t]*(.*?)[ \t]*$/

function labelledFieldValues(body: string): Partial<Record<DetailFieldKey, string>> {
  const fields: Partial<Record<DetailFieldKey, string>> = {}
  for (const line of body.split(/\r?\n/)) {
    const match = COORDINATION_LABEL_LINE.exec(line)
    if (match === null) continue
    const key = canonicalDetailField(match[1] ?? '')
    if (key === undefined || fields[key] !== undefined) continue
    const value = (match[2] ?? '').replace(/^`+|`+$/g, '').trim()
    if (value !== '') fields[key] = value
  }
  return fields
}

function jsonFieldValues(language: string, body: string): Partial<Record<DetailFieldKey, string>> | undefined {
  if (language !== 'dsh-workflow-coordination' && language !== 'json') return undefined
  let parsed: unknown
  try {
    parsed = JSON.parse(body)
  } catch {
    return undefined
  }
  const record = asRecord(parsed)
  if (record === undefined) return undefined
  const nested = asRecord(record['coordination'])
  const fields = pickDetailFields(nested ?? record)
  const known = Object.keys(fields).length
  if (known === 0) return undefined
  if (nested === undefined && language !== 'dsh-workflow-coordination' && known < 2) return undefined
  return fields
}

export function parseCoordinationBlock(text: string | undefined): CoordinationBlock | undefined {
  if (typeof text !== 'string' || text === '') return undefined
  const fenced = /```([A-Za-z-]*)[^\n]*\n([\s\S]*?)```/g
  let match: RegExpExecArray | null
  while ((match = fenced.exec(text)) !== null) {
    const language = (match[1] ?? '').toLowerCase()
    const body = match[2] ?? ''
    const fromJson = jsonFieldValues(language, body)
    if (fromJson !== undefined) return { fields: fromJson, raw: body.trim() }
    const fromLabels = labelledFieldValues(body)
    if (Object.keys(fromLabels).length >= 2) return { fields: fromLabels, raw: body.trim() }
  }
  const unfenced = labelledFieldValues(text)
  if (Object.keys(unfenced).length >= 2) return { fields: unfenced, raw: text.trim() }
  return undefined
}

export function detailFor(sources: DetailSources = {}): DetailReport {
  const stageDetail = sources.stageDetail === undefined ? undefined : pickDetailFields(sources.stageDetail)
  const coordination = parseCoordinationBlock(sources.coordinationText)
  const fields: DetailField[] = []
  for (const key of DETAIL_FIELDS) {
    const fromEvent = stageDetail === undefined ? undefined : stageDetail[key]
    if (fromEvent !== undefined) {
      fields.push({ key, value: fromEvent, source: 'stage-detail' })
      continue
    }
    const fromBlock = coordination === undefined ? undefined : coordination.fields[key]
    if (fromBlock !== undefined) {
      fields.push({ key, value: fromBlock, source: 'coordination' })
      continue
    }
    fields.push({ key, source: 'not-reported' })
  }
  return {
    fields,
    ...coordination === undefined ? {} : { coordinationRaw: coordination.raw },
  }
}

export function detailSourcesOf(
  track: ProgressTrackModel,
  node: ProgressNodeModel,
  injected: DetailSources = {},
): DetailSources {
  const payload = node.stageDetail ?? track.stageDetail
  const stageDetail = injected.stageDetail ?? payload?.fields
  const coordinationText = injected.coordinationText ?? payload?.coordinationText
  return {
    ...stageDetail === undefined ? {} : { stageDetail },
    ...coordinationText === undefined ? {} : { coordinationText },
  }
}

export function formatDuration(ms: number | undefined): string | undefined {
  if (ms === undefined || !Number.isFinite(ms) || ms < 0) return undefined
  if (ms < 1000) return `${Math.round(ms)} ms`
  const seconds = ms / 1000
  if (seconds < 60) return `${seconds.toFixed(1)} s`
  const minutes = Math.floor(seconds / 60)
  const rest = Math.round(seconds - minutes * 60)
  return `${minutes} m ${rest} s`
}
