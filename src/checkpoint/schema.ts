
import { createHash } from 'node:crypto'
import { DEFAULT_MAX_CONCURRENCY, DEFAULT_MAX_TASKS, FIXED_MAX_RETRIES, HARD_LIMITS } from '../config.js'
import { normalizeWritesPaths } from '../paths.js'
import { redactSecrets } from '../redact.js'
import type { RoleName } from '../types.js'

export const CHECKPOINT_VERSION = 'dsh-workflow.checkpoint/v1'

export const CHECKPOINT_LIMITS = {
  maxBytes: 1_048_576,
  objectiveChars: 4_000,
  causeChars: 600,
  titleChars: 600,
  errorChars: 1_000,
  criterionChars: 600,
  claimChars: 1_000,
  locatorChars: 400,
  digestChars: 12_000,
  branchChars: 200,
  idChars: 120,
  routeChars: 200,
  digestRows: 64,
  writesPathItems: 16,
  writesPathChars: 300,
  maxTasks: 128,
  maxAgents: 512,
  maxStages: 16,
  maxEvidence: 1_024,
  attemptsCeiling: 16,
  countCeiling: 1_000_000,
  msCeiling: Number.MAX_SAFE_INTEGER,
} as const

export const ENGINE_HOOK_LIMITS = {
  maxConcurrency: { default: DEFAULT_MAX_CONCURRENCY, max: HARD_LIMITS.maxConcurrency },
  maxRetries: { default: FIXED_MAX_RETRIES, max: HARD_LIMITS.maxRetries },
} as const

export type CheckpointStatus = 'running' | 'completed' | 'partial' | 'failed' | 'cancelled'

export type CheckpointTaskStatus = 'pending' | 'running' | 'verified' | 'failed' | 'cancelled'

export type CheckpointPlanSource = 'caller' | 'planner' | 'fallback' | 'unavailable'

const RUN_STATUSES: readonly CheckpointStatus[] = ['running', 'completed', 'partial', 'failed', 'cancelled']
const TASK_STATUSES: readonly CheckpointTaskStatus[] = ['pending', 'running', 'verified', 'failed', 'cancelled']
const PLAN_SOURCES: readonly CheckpointPlanSource[] = ['caller', 'planner', 'fallback', 'unavailable']
const ROLE_NAMES = ['planner', 'worker', 'verifier', 'supervisor', 'synthesizer'] as const
const PHASE_NAMES = ['plan', 'execute', 'verify', 'synthesize', 'answer'] as const
export type CheckpointPhase = (typeof PHASE_NAMES)[number]
const AGENT_OUTCOMES: readonly ('ok' | 'failed')[] = ['ok', 'failed']
const MIN_CONTEXT_SOURCES: readonly ('auto' | 'caller')[] = ['auto', 'caller']

export interface CheckpointRun {
  runId: string
  sessionId?: string
  name?: string
  objective: string
  status: CheckpointStatus
  cause?: string
}

export interface CheckpointPlanTask {
  id: string
  title: string
  writesPaths: string[] | null
}

export interface CheckpointPlan {
  source: CheckpointPlanSource
  taskCount: number
  tasks: CheckpointPlanTask[]
}

export interface CheckpointTask {
  id: string
  title: string
  status: CheckpointTaskStatus
  attempts: number
  error?: string
}

export interface CheckpointAgent {
  role: RoleName
  outcome: 'ok' | 'failed'
  taskId?: string
  attempt?: number
  route?: string
  failureClass?: string
  reason?: string
  startedAtMs?: number
  durationMs?: number
}

export interface CheckpointInFlight {
  seq: number
  childId?: string
  lastStep: string
  taskId?: string
  startedAtMs?: number
}

export interface CheckpointStage {
  phase: CheckpointPhase
  status: CheckpointStatus
  startedAtMs?: number
  endedAtMs?: number
  error?: string
}

export interface CheckpointEvidence {
  taskId: string
  criterion: string
  claim: string
  locator?: string
}

export interface CheckpointGit {
  branch?: string
  head?: string
  dirty: boolean
  ahead?: number
  behind?: number
}

export interface CheckpointTime {
  startedAtMs: number
  updatedAtMs: number
  durationMs?: number
  deadlineAtMs?: number
}

export interface CheckpointMinContext {
  objective: string
  digest: string
  source: 'auto' | 'caller'
}

export interface CheckpointLimits {
  maxConcurrency: number
  maxRetries: number
  maxTasks: number
  timeoutMs?: number
}

export interface CheckpointWatchdog {
  deadlineHit: boolean
  cancelled: boolean
  deadlineMs?: number
  cancelReason?: string
}

export interface CheckpointIntegrity {
  algorithm: 'sha256'
  checksum: string
  bytes: number
}

export interface WorkflowCheckpoint {
  version: typeof CHECKPOINT_VERSION
  run: CheckpointRun
  plan: CheckpointPlan
  tasks: CheckpointTask[]
  agents: CheckpointAgent[]
  stages: CheckpointStage[]
  inFlight?: CheckpointInFlight[]
  evidence: CheckpointEvidence[]
  git: CheckpointGit
  time: CheckpointTime
  minContext: CheckpointMinContext
  limits: CheckpointLimits
  watchdog: CheckpointWatchdog
  integrity?: CheckpointIntegrity
}

export interface CheckpointInput {
  run: {
    runId: string
    objective: string
    status: CheckpointStatus
    sessionId?: string
    name?: string
    cause?: string
  }
  plan: {
    source: CheckpointPlanSource
    tasks: { id: string; title: string; writesPaths?: unknown }[]
  }
  tasks?: { id: string; title: string; status: CheckpointTaskStatus; attempts: number; error?: string }[]
  agents?: {
    role: RoleName
    outcome: 'ok' | 'failed'
    taskId?: string
    attempt?: number
    route?: string
    failureClass?: string
    reason?: string
    startedAtMs?: number
    durationMs?: number
  }[]
  stages?: { phase: CheckpointPhase; status: CheckpointStatus; startedAtMs?: number; endedAtMs?: number; error?: string }[]
  inFlight?: { seq: number; childId?: string; lastStep: string; taskId?: string; startedAtMs?: number }[]
  evidence?: { taskId: string; criterion: string; claim: string; locator?: string }[]
  git?: { branch?: string; head?: string; dirty: boolean; ahead?: number; behind?: number }
  time?: { startedAtMs?: number; updatedAtMs?: number; durationMs?: number; deadlineAtMs?: number }
  minContext?: { objective?: string; digest: string }
  limits?: Partial<CheckpointLimits>
  watchdog?: { deadlineHit?: boolean; cancelled?: boolean; deadlineMs?: number; cancelReason?: string }
}

export class CheckpointError extends Error {
  readonly reason: 'invalid' | 'too-large' | 'integrity' | 'io'
  constructor(reason: CheckpointError['reason'], message: string) {
    super(message)
    this.name = 'CheckpointError'
    this.reason = reason
  }
}


function record(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new CheckpointError('invalid', `checkpoint ${path} must be an object`)
  }
  return value as Record<string, unknown>
}

function string(value: unknown, path: string): string {
  if (typeof value !== 'string') throw new CheckpointError('invalid', `checkpoint ${path} must be a string`)
  return value
}

function integer(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new CheckpointError('invalid', `checkpoint ${path} must be a safe integer`)
  }
  return value
}

function boolean(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') throw new CheckpointError('invalid', `checkpoint ${path} must be a boolean`)
  return value
}

function enumeration<T extends string>(value: unknown, allowed: readonly T[], path: string): T {
  const text = string(value, path)
  if (!(allowed as readonly string[]).includes(text)) {
    throw new CheckpointError('invalid', `checkpoint ${path} must be one of ${allowed.join('/')} (got "${text}")`)
  }
  return text as T
}

function bounded(value: string, max: number, path: string): string {
  if (value.length > max) throw new CheckpointError('invalid', `checkpoint ${path} exceeds ${max} characters`)
  return value
}

function inRange(value: number, min: number, max: number, path: string): number {
  if (value < min || value > max) {
    throw new CheckpointError('invalid', `checkpoint ${path} must be between ${min} and ${max}`)
  }
  return value
}


function text(value: unknown, max: number, path: string): string {
  const redacted = redactSecrets(string(value, path))
  if (redacted.length <= max) return redacted
  let cut = Math.max(0, max - 1)
  const code = redacted.charCodeAt(cut - 1)
  if (cut > 0 && code >= 0xd800 && code <= 0xdbff) cut -= 1
  return `${redacted.slice(0, cut)}…`
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonical(value, 0))
}

function canonical(value: unknown, depth: number): unknown {
  if (depth > 64) throw new CheckpointError('invalid', 'checkpoint nesting deeper than 64 levels')
  if (value === null) return null
  switch (typeof value) {
    case 'string':
    case 'boolean':
      return value
    case 'number':
      if (!Number.isFinite(value)) throw new CheckpointError('invalid', 'checkpoint contains a non-finite number')
      return value
    case 'object': {
      if (Array.isArray(value)) return value.map(item => canonical(item, depth + 1))
      const source = value as Record<string, unknown>
      const out: Record<string, unknown> = {}
      for (const key of Object.keys(source).sort()) {
        const child = source[key]
        if (child === undefined) continue
        out[key] = canonical(child, depth + 1)
      }
      return out
    }
    default:
      throw new CheckpointError('invalid', `checkpoint contains a ${typeof value}, which is not JSON`)
  }
}

function sha256Hex(payload: string): string {
  return createHash('sha256').update(payload, 'utf8').digest('hex')
}

export function stripIntegrity(checkpoint: WorkflowCheckpoint): WorkflowCheckpoint {
  const { integrity: _omitted, ...rest } = checkpoint
  void _omitted
  return rest
}

export function sealCheckpoint(checkpoint: WorkflowCheckpoint): WorkflowCheckpoint {
  const payload = canonicalJson(stripIntegrity(checkpoint))
  const bytes = Buffer.byteLength(payload, 'utf8')
  if (bytes > CHECKPOINT_LIMITS.maxBytes) {
    throw new CheckpointError('too-large', `checkpoint payload is ${bytes} bytes, above the ${CHECKPOINT_LIMITS.maxBytes} bound`)
  }
  return { ...checkpoint, integrity: { algorithm: 'sha256', checksum: sha256Hex(payload), bytes } }
}

export function verifyCheckpointIntegrity(checkpoint: WorkflowCheckpoint): { ok: boolean; detail?: string } {
  if (checkpoint.integrity === undefined) return { ok: false, detail: 'checkpoint carries no integrity record' }
  const payload = canonicalJson(stripIntegrity(checkpoint))
  const bytes = Buffer.byteLength(payload, 'utf8')
  if (checkpoint.integrity.algorithm !== 'sha256') {
    return { ok: false, detail: `unsupported integrity algorithm "${checkpoint.integrity.algorithm}"` }
  }
  const checksum = sha256Hex(payload)
  if (checkpoint.integrity.checksum !== checksum) {
    return { ok: false, detail: `checksum mismatch: stored ${checkpoint.integrity.checksum}, computed ${checksum}` }
  }
  if (checkpoint.integrity.bytes !== bytes) {
    return { ok: false, detail: `payload byte count mismatch: stored ${checkpoint.integrity.bytes}, computed ${bytes}` }
  }
  return { ok: true }
}


export function buildMinContextDigest(input: {
  objective: string
  tasks: readonly { id: string; title: string; status: CheckpointTaskStatus }[]
  evidence?: readonly { taskId: string; criterion: string; claim: string }[]
  open?: readonly string[]
  uncertain?: readonly string[]
}): string {
  const lines: string[] = [`objective: ${text(input.objective, CHECKPOINT_LIMITS.objectiveChars, 'minContext.objective')}`]
  const done = input.tasks.filter(task => task.status === 'verified' || task.status === 'failed' || task.status === 'cancelled')
  lines.push(`plan: ${input.tasks.length} task(s), ${done.length} finished`)
  const taskRows = input.tasks.slice(0, CHECKPOINT_LIMITS.digestRows)
  for (const task of taskRows) lines.push(`- ${task.id} ${task.status} ${text(task.title, CHECKPOINT_LIMITS.titleChars, 'minContext.task')}`)
  if (input.tasks.length > taskRows.length) lines.push(`[truncated: ${input.tasks.length - taskRows.length} more task row(s)]`)
  const evidence = (input.evidence ?? []).slice(0, CHECKPOINT_LIMITS.digestRows)
  if (evidence.length > 0) {
    lines.push('confirmed:')
    for (const row of evidence) {
      lines.push(`- [${row.taskId}] ${text(row.criterion, CHECKPOINT_LIMITS.criterionChars, 'minContext.evidence')} :: ${text(row.claim, CHECKPOINT_LIMITS.claimChars, 'minContext.evidence')}`)
    }
    if ((input.evidence ?? []).length > evidence.length) {
      lines.push(`[truncated: ${(input.evidence ?? []).length - evidence.length} more evidence row(s)]`)
    }
  }
  for (const [name, rows] of [['open', input.open ?? []], ['uncertain', input.uncertain ?? []]] as const) {
    const kept = rows.slice(0, CHECKPOINT_LIMITS.digestRows)
    if (kept.length === 0) continue
    lines.push(`${name}:`)
    for (const row of kept) lines.push(`- ${text(row, CHECKPOINT_LIMITS.claimChars, `minContext.${name}`)}`)
    if (rows.length > kept.length) lines.push(`[truncated: ${rows.length - kept.length} more ${name} row(s)]`)
  }
  let digest = lines.join('\n')
  if (digest.length > CHECKPOINT_LIMITS.digestChars) {
    digest = `${digest.slice(0, CHECKPOINT_LIMITS.digestChars - 3)}...`
  }
  return digest
}


export function buildCheckpoint(input: CheckpointInput, now: number = Date.now()): WorkflowCheckpoint {
  if (!Number.isSafeInteger(now)) throw new CheckpointError('invalid', 'checkpoint clock value must be a safe integer')
  const runId = text(input.run.runId, CHECKPOINT_LIMITS.idChars, 'run.runId')
  if (runId === '') throw new CheckpointError('invalid', 'checkpoint run.runId must not be empty')
  const runName = input.run.name === undefined || input.run.name.trim() === ''
    ? undefined
    : text(input.run.name, CHECKPOINT_LIMITS.titleChars, 'run.name').trim()
  const run: CheckpointRun = {
    runId,
    status: enumeration(input.run.status, RUN_STATUSES, 'run.status'),
    objective: text(input.run.objective, CHECKPOINT_LIMITS.objectiveChars, 'run.objective'),
    ...(input.run.sessionId === undefined ? {} : { sessionId: text(input.run.sessionId, CHECKPOINT_LIMITS.idChars, 'run.sessionId') }),
    ...runName === undefined ? {} : { name: runName },
    ...(input.run.cause === undefined ? {} : { cause: text(input.run.cause, CHECKPOINT_LIMITS.causeChars, 'run.cause') }),
  }

  const planTasks: CheckpointPlanTask[] = input.plan.tasks.slice(0, CHECKPOINT_LIMITS.maxTasks).map((task, index) => ({
    id: text(task.id, CHECKPOINT_LIMITS.idChars, `plan.tasks[${index}].id`),
    title: text(task.title, CHECKPOINT_LIMITS.titleChars, `plan.tasks[${index}].title`),
    writesPaths: normalizeWritesPaths(task.writesPaths) ?? null,
  }))
  const plan: CheckpointPlan = {
    source: enumeration(input.plan.source, PLAN_SOURCES, 'plan.source'),
    taskCount: planTasks.length,
    tasks: planTasks,
  }

  type TaskRowInput = NonNullable<CheckpointInput['tasks']>
  const taskSource: TaskRowInput = input.tasks
    ?? planTasks.map(task => ({ id: task.id, title: task.title, status: 'pending' as const, attempts: 0 }))
  const taskRows: CheckpointTask[] = taskSource
    .slice(0, CHECKPOINT_LIMITS.maxTasks)
    .map((task, index) => ({
      id: text(task.id, CHECKPOINT_LIMITS.idChars, `tasks[${index}].id`),
      title: text(task.title, CHECKPOINT_LIMITS.titleChars, `tasks[${index}].title`),
      status: enumeration(task.status, TASK_STATUSES, `tasks[${index}].status`),
      attempts: inRange(integer(task.attempts, `tasks[${index}].attempts`), 0, CHECKPOINT_LIMITS.attemptsCeiling, `tasks[${index}].attempts`),
      ...(task.error === undefined ? {} : { error: text(task.error, CHECKPOINT_LIMITS.errorChars, `tasks[${index}].error`) }),
    }))

  const agents: CheckpointAgent[] = (input.agents ?? []).slice(0, CHECKPOINT_LIMITS.maxAgents).map((agent, index) => {
    const path = `agents[${index}]`
    const row: CheckpointAgent = {
      role: enumeration(agent.role, ROLE_NAMES, `${path}.role`),
      outcome: enumeration(agent.outcome, AGENT_OUTCOMES, `${path}.outcome`),
      ...(agent.taskId === undefined ? {} : { taskId: text(agent.taskId, CHECKPOINT_LIMITS.idChars, `${path}.taskId`) }),
      ...(agent.attempt === undefined ? {} : { attempt: inRange(integer(agent.attempt, `${path}.attempt`), 0, CHECKPOINT_LIMITS.attemptsCeiling, `${path}.attempt`) }),
      ...(agent.route === undefined ? {} : { route: text(agent.route, CHECKPOINT_LIMITS.routeChars, `${path}.route`) }),
      ...(agent.failureClass === undefined ? {} : { failureClass: text(agent.failureClass, 40, `${path}.failureClass`) }),
      ...(agent.reason === undefined ? {} : { reason: text(agent.reason, CHECKPOINT_LIMITS.errorChars, `${path}.reason`) }),
      ...(agent.startedAtMs === undefined ? {} : { startedAtMs: integer(agent.startedAtMs, `${path}.startedAtMs`) }),
      ...(agent.durationMs === undefined ? {} : { durationMs: inRange(integer(agent.durationMs, `${path}.durationMs`), 0, CHECKPOINT_LIMITS.msCeiling, `${path}.durationMs`) }),
    }
    return row
  })

  const stages: CheckpointStage[] = (input.stages ?? []).slice(0, CHECKPOINT_LIMITS.maxStages).map((stage, index) => {
    const path = `stages[${index}]`
    return {
      phase: enumeration(stage.phase, PHASE_NAMES, `${path}.phase`),
      status: enumeration(stage.status, RUN_STATUSES, `${path}.status`),
      ...(stage.startedAtMs === undefined ? {} : { startedAtMs: integer(stage.startedAtMs, `${path}.startedAtMs`) }),
      ...(stage.endedAtMs === undefined ? {} : { endedAtMs: integer(stage.endedAtMs, `${path}.endedAtMs`) }),
      ...(stage.error === undefined ? {} : { error: text(stage.error, CHECKPOINT_LIMITS.errorChars, `${path}.error`) }),
    }
  })

  const inFlight: CheckpointInFlight[] = (input.inFlight ?? []).slice(0, CHECKPOINT_LIMITS.maxAgents).map((row, index) => {
    const path = `inFlight[${index}]`
    return {
      seq: inRange(integer(row.seq, `${path}.seq`), 0, CHECKPOINT_LIMITS.countCeiling, `${path}.seq`),
      ...(row.childId === undefined || row.childId === '' ? {} : { childId: text(row.childId, CHECKPOINT_LIMITS.idChars, `${path}.childId`) }),
      lastStep: text(row.lastStep, CHECKPOINT_LIMITS.titleChars, `${path}.lastStep`),
      ...(row.taskId === undefined || row.taskId === '' ? {} : { taskId: text(row.taskId, CHECKPOINT_LIMITS.idChars, `${path}.taskId`) }),
      ...(row.startedAtMs === undefined ? {} : { startedAtMs: integer(row.startedAtMs, `${path}.startedAtMs`) }),
    }
  })

  const evidence: CheckpointEvidence[] = (input.evidence ?? []).slice(0, CHECKPOINT_LIMITS.maxEvidence).map((row, index) => {
    const path = `evidence[${index}]`
    return {
      taskId: text(row.taskId, CHECKPOINT_LIMITS.idChars, `${path}.taskId`),
      criterion: text(row.criterion, CHECKPOINT_LIMITS.criterionChars, `${path}.criterion`),
      claim: text(row.claim, CHECKPOINT_LIMITS.claimChars, `${path}.claim`),
      ...(row.locator === undefined ? {} : { locator: text(row.locator, CHECKPOINT_LIMITS.locatorChars, `${path}.locator`) }),
    }
  })

  const gitRaw = input.git ?? { dirty: false }
  const git: CheckpointGit = {
    dirty: boolean(gitRaw.dirty, 'git.dirty'),
    ...(gitRaw.branch === undefined ? {} : { branch: text(gitRaw.branch, CHECKPOINT_LIMITS.branchChars, 'git.branch') }),
    ...(gitRaw.head === undefined ? {} : { head: validateHead(gitRaw.head) }),
    ...(gitRaw.ahead === undefined ? {} : { ahead: inRange(integer(gitRaw.ahead, 'git.ahead'), 0, CHECKPOINT_LIMITS.countCeiling, 'git.ahead') }),
    ...(gitRaw.behind === undefined ? {} : { behind: inRange(integer(gitRaw.behind, 'git.behind'), 0, CHECKPOINT_LIMITS.countCeiling, 'git.behind') }),
  }

  const startedAtMs = integer(input.time?.startedAtMs ?? now, 'time.startedAtMs')
  const updatedAtMs = integer(input.time?.updatedAtMs ?? now, 'time.updatedAtMs')
  const time: CheckpointTime = {
    startedAtMs,
    updatedAtMs,
    ...(input.time?.durationMs === undefined ? {} : { durationMs: inRange(integer(input.time.durationMs, 'time.durationMs'), 0, CHECKPOINT_LIMITS.msCeiling, 'time.durationMs') }),
    ...(input.time?.deadlineAtMs === undefined ? {} : { deadlineAtMs: integer(input.time.deadlineAtMs, 'time.deadlineAtMs') }),
  }

  const minContext: CheckpointMinContext = input.minContext === undefined
    ? {
        objective: text(input.run.objective, CHECKPOINT_LIMITS.objectiveChars, 'minContext.objective'),
        digest: buildMinContextDigest({ objective: input.run.objective, tasks: taskRows, evidence }),
        source: 'auto',
      }
    : {
        objective: text(input.minContext.objective ?? input.run.objective, CHECKPOINT_LIMITS.objectiveChars, 'minContext.objective'),
        digest: text(input.minContext.digest, CHECKPOINT_LIMITS.digestChars, 'minContext.digest'),
        source: 'caller',
      }

  const rawLimits = {
    maxConcurrency: inRange(integer(input.limits?.maxConcurrency ?? ENGINE_HOOK_LIMITS.maxConcurrency.default, 'limits.maxConcurrency'), 1, CHECKPOINT_LIMITS.countCeiling, 'limits.maxConcurrency'),
    maxRetries: inRange(integer(input.limits?.maxRetries ?? ENGINE_HOOK_LIMITS.maxRetries.default, 'limits.maxRetries'), 0, CHECKPOINT_LIMITS.countCeiling, 'limits.maxRetries'),
    maxTasks: inRange(integer(input.limits?.maxTasks ?? DEFAULT_MAX_TASKS, 'limits.maxTasks'), 1, CHECKPOINT_LIMITS.countCeiling, 'limits.maxTasks'),
  }
  const limitViolations = limitContractViolations(rawLimits)
  if (limitViolations.length > 0) {
    throw new CheckpointError(
      'invalid',
      `checkpoint limits are outside the documented engine-hook contract (AGENTS.md, D-003): ${limitViolations.join('; ')}`,
    )
  }
  const limits: CheckpointLimits = {
    ...rawLimits,
    ...(input.limits?.timeoutMs === undefined ? {} : { timeoutMs: inRange(integer(input.limits.timeoutMs, 'limits.timeoutMs'), 0, CHECKPOINT_LIMITS.msCeiling, 'limits.timeoutMs') }),
  }

  const watchdog: CheckpointWatchdog = {
    deadlineHit: boolean(input.watchdog?.deadlineHit ?? false, 'watchdog.deadlineHit'),
    cancelled: boolean(input.watchdog?.cancelled ?? false, 'watchdog.cancelled'),
    ...(input.watchdog?.deadlineMs === undefined ? {} : { deadlineMs: inRange(integer(input.watchdog.deadlineMs, 'watchdog.deadlineMs'), 0, CHECKPOINT_LIMITS.msCeiling, 'watchdog.deadlineMs') }),
    ...(input.watchdog?.cancelReason === undefined ? {} : { cancelReason: text(input.watchdog.cancelReason, CHECKPOINT_LIMITS.causeChars, 'watchdog.cancelReason') }),
  }

  return assertCheckpoint({
    version: CHECKPOINT_VERSION,
    run,
    plan,
    tasks: taskRows,
    agents,
    stages,
    ...inFlight.length === 0 ? {} : { inFlight },
    evidence,
    git,
    time,
    minContext,
    limits,
    watchdog,
  })
}

function validateHead(value: string): string {
  const head = value.trim().toLowerCase()
  if (!/^[0-9a-f]{7,64}$/.test(head)) throw new CheckpointError('invalid', `checkpoint git.head must be 7-64 hex characters (got "${value}")`)
  return head
}


export function assertCheckpoint(value: unknown): WorkflowCheckpoint {
  const root = record(value, '')
  const version = string(root['version'], 'version')
  if (version !== CHECKPOINT_VERSION) {
    throw new CheckpointError('invalid', `checkpoint version must be "${CHECKPOINT_VERSION}" (got "${version}")`)
  }

  const runRaw = record(root['run'], 'run')
  const run: CheckpointRun = {
    runId: bounded(string(runRaw['runId'], 'run.runId'), CHECKPOINT_LIMITS.idChars, 'run.runId'),
    status: enumeration(runRaw['status'], RUN_STATUSES, 'run.status'),
    objective: bounded(string(runRaw['objective'], 'run.objective'), CHECKPOINT_LIMITS.objectiveChars, 'run.objective'),
    ...(runRaw['sessionId'] === undefined ? {} : { sessionId: bounded(string(runRaw['sessionId'], 'run.sessionId'), CHECKPOINT_LIMITS.idChars, 'run.sessionId') }),
    ...(runRaw['name'] === undefined ? {} : { name: bounded(string(runRaw['name'], 'run.name'), CHECKPOINT_LIMITS.titleChars, 'run.name') }),
    ...(runRaw['cause'] === undefined ? {} : { cause: bounded(string(runRaw['cause'], 'run.cause'), CHECKPOINT_LIMITS.causeChars, 'run.cause') }),
  }
  if (run.runId === '') throw new CheckpointError('invalid', 'checkpoint run.runId must not be empty')

  const planRaw = record(root['plan'], 'plan')
  const planTasksRaw = planRaw['tasks']
  if (!Array.isArray(planTasksRaw)) throw new CheckpointError('invalid', 'checkpoint plan.tasks must be an array')
  if (planTasksRaw.length > CHECKPOINT_LIMITS.maxTasks) throw new CheckpointError('invalid', `checkpoint plan.tasks exceeds ${CHECKPOINT_LIMITS.maxTasks} rows`)
  const planTasks: CheckpointPlanTask[] = planTasksRaw.map((item, index) => {
    const raw = record(item, `plan.tasks[${index}]`)
    const writesPathsRaw = raw['writesPaths']
    if (writesPathsRaw !== null && !Array.isArray(writesPathsRaw)) {
      throw new CheckpointError('invalid', `checkpoint plan.tasks[${index}].writesPaths must be an array or null`)
    }
    if (Array.isArray(writesPathsRaw) && writesPathsRaw.length > CHECKPOINT_LIMITS.writesPathItems) {
      throw new CheckpointError('invalid', `checkpoint plan.tasks[${index}].writesPaths exceeds ${CHECKPOINT_LIMITS.writesPathItems} paths`)
    }
    return {
      id: bounded(string(raw['id'], `plan.tasks[${index}].id`), CHECKPOINT_LIMITS.idChars, `plan.tasks[${index}].id`),
      title: bounded(string(raw['title'], `plan.tasks[${index}].title`), CHECKPOINT_LIMITS.titleChars, `plan.tasks[${index}].title`),
      writesPaths: writesPathsRaw === null
        ? null
        : (writesPathsRaw as unknown[]).map((entry, pathIndex) =>
            bounded(string(entry, `plan.tasks[${index}].writesPaths[${pathIndex}]`), CHECKPOINT_LIMITS.writesPathChars, `plan.tasks[${index}].writesPaths[${pathIndex}]`),
          ),
    }
  })
  const plan: CheckpointPlan = {
    source: enumeration(planRaw['source'], PLAN_SOURCES, 'plan.source'),
    taskCount: inRange(integer(planRaw['taskCount'], 'plan.taskCount'), 0, CHECKPOINT_LIMITS.maxTasks, 'plan.taskCount'),
    tasks: planTasks,
  }
  if (plan.taskCount !== plan.tasks.length) {
    throw new CheckpointError('invalid', `checkpoint plan.taskCount (${plan.taskCount}) does not match plan.tasks length (${plan.tasks.length})`)
  }

  const tasksRaw = root['tasks']
  if (!Array.isArray(tasksRaw)) throw new CheckpointError('invalid', 'checkpoint tasks must be an array')
  if (tasksRaw.length > CHECKPOINT_LIMITS.maxTasks) throw new CheckpointError('invalid', `checkpoint tasks exceeds ${CHECKPOINT_LIMITS.maxTasks} rows`)
  const tasks: CheckpointTask[] = tasksRaw.map((item, index) => {
    const raw = record(item, `tasks[${index}]`)
    return {
      id: bounded(string(raw['id'], `tasks[${index}].id`), CHECKPOINT_LIMITS.idChars, `tasks[${index}].id`),
      title: bounded(string(raw['title'], `tasks[${index}].title`), CHECKPOINT_LIMITS.titleChars, `tasks[${index}].title`),
      status: enumeration(raw['status'], TASK_STATUSES, `tasks[${index}].status`),
      attempts: inRange(integer(raw['attempts'], `tasks[${index}].attempts`), 0, CHECKPOINT_LIMITS.attemptsCeiling, `tasks[${index}].attempts`),
      ...(raw['error'] === undefined ? {} : { error: bounded(string(raw['error'], `tasks[${index}].error`), CHECKPOINT_LIMITS.errorChars, `tasks[${index}].error`) }),
    }
  })

  const agentsRaw = root['agents']
  if (!Array.isArray(agentsRaw)) throw new CheckpointError('invalid', 'checkpoint agents must be an array')
  if (agentsRaw.length > CHECKPOINT_LIMITS.maxAgents) throw new CheckpointError('invalid', `checkpoint agents exceeds ${CHECKPOINT_LIMITS.maxAgents} rows`)
  const agents: CheckpointAgent[] = agentsRaw.map((item, index) => {
    const raw = record(item, `agents[${index}]`)
    return {
      role: enumeration(raw['role'], ROLE_NAMES, `agents[${index}].role`),
      outcome: enumeration(raw['outcome'], AGENT_OUTCOMES, `agents[${index}].outcome`),
      ...(raw['taskId'] === undefined ? {} : { taskId: bounded(string(raw['taskId'], `agents[${index}].taskId`), CHECKPOINT_LIMITS.idChars, `agents[${index}].taskId`) }),
      ...(raw['attempt'] === undefined ? {} : { attempt: inRange(integer(raw['attempt'], `agents[${index}].attempt`), 0, CHECKPOINT_LIMITS.attemptsCeiling, `agents[${index}].attempt`) }),
      ...(raw['route'] === undefined ? {} : { route: bounded(string(raw['route'], `agents[${index}].route`), CHECKPOINT_LIMITS.routeChars, `agents[${index}].route`) }),
      ...(raw['failureClass'] === undefined ? {} : { failureClass: bounded(string(raw['failureClass'], `agents[${index}].failureClass`), 40, `agents[${index}].failureClass`) }),
      ...(raw['reason'] === undefined ? {} : { reason: bounded(string(raw['reason'], `agents[${index}].reason`), CHECKPOINT_LIMITS.errorChars, `agents[${index}].reason`) }),
      ...(raw['startedAtMs'] === undefined ? {} : { startedAtMs: integer(raw['startedAtMs'], `agents[${index}].startedAtMs`) }),
      ...(raw['durationMs'] === undefined ? {} : { durationMs: inRange(integer(raw['durationMs'], `agents[${index}].durationMs`), 0, CHECKPOINT_LIMITS.msCeiling, `agents[${index}].durationMs`) }),
    }
  })

  const stagesRaw = root['stages']
  if (!Array.isArray(stagesRaw)) throw new CheckpointError('invalid', 'checkpoint stages must be an array')
  if (stagesRaw.length > CHECKPOINT_LIMITS.maxStages) throw new CheckpointError('invalid', `checkpoint stages exceeds ${CHECKPOINT_LIMITS.maxStages} rows`)
  const stages: CheckpointStage[] = stagesRaw.map((item, index) => {
    const raw = record(item, `stages[${index}]`)
    return {
      phase: enumeration(raw['phase'], PHASE_NAMES, `stages[${index}].phase`),
      status: enumeration(raw['status'], RUN_STATUSES, `stages[${index}].status`),
      ...(raw['startedAtMs'] === undefined ? {} : { startedAtMs: integer(raw['startedAtMs'], `stages[${index}].startedAtMs`) }),
      ...(raw['endedAtMs'] === undefined ? {} : { endedAtMs: integer(raw['endedAtMs'], `stages[${index}].endedAtMs`) }),
      ...(raw['error'] === undefined ? {} : { error: bounded(string(raw['error'], `stages[${index}].error`), CHECKPOINT_LIMITS.errorChars, `stages[${index}].error`) }),
    }
  })

  const inFlightRaw = root['inFlight']
  if (inFlightRaw !== undefined && !Array.isArray(inFlightRaw)) {
    throw new CheckpointError('invalid', 'checkpoint inFlight must be an array')
  }
  if (Array.isArray(inFlightRaw) && inFlightRaw.length > CHECKPOINT_LIMITS.maxAgents) {
    throw new CheckpointError('invalid', `checkpoint inFlight exceeds ${CHECKPOINT_LIMITS.maxAgents} rows`)
  }
  const inFlight: CheckpointInFlight[] | undefined = inFlightRaw === undefined
    ? undefined
    : (inFlightRaw as unknown[]).map((item, index) => {
      const raw = record(item, `inFlight[${index}]`)
      return {
        seq: inRange(integer(raw['seq'], `inFlight[${index}].seq`), 0, CHECKPOINT_LIMITS.countCeiling, `inFlight[${index}].seq`),
        ...(raw['childId'] === undefined ? {} : { childId: bounded(string(raw['childId'], `inFlight[${index}].childId`), CHECKPOINT_LIMITS.idChars, `inFlight[${index}].childId`) }),
        lastStep: bounded(string(raw['lastStep'], `inFlight[${index}].lastStep`), CHECKPOINT_LIMITS.titleChars, `inFlight[${index}].lastStep`),
        ...(raw['taskId'] === undefined ? {} : { taskId: bounded(string(raw['taskId'], `inFlight[${index}].taskId`), CHECKPOINT_LIMITS.idChars, `inFlight[${index}].taskId`) }),
        ...(raw['startedAtMs'] === undefined ? {} : { startedAtMs: integer(raw['startedAtMs'], `inFlight[${index}].startedAtMs`) }),
      }
    })

  const evidenceRaw = root['evidence']
  if (!Array.isArray(evidenceRaw)) throw new CheckpointError('invalid', 'checkpoint evidence must be an array')
  if (evidenceRaw.length > CHECKPOINT_LIMITS.maxEvidence) throw new CheckpointError('invalid', `checkpoint evidence exceeds ${CHECKPOINT_LIMITS.maxEvidence} rows`)
  const evidence: CheckpointEvidence[] = evidenceRaw.map((item, index) => {
    const raw = record(item, `evidence[${index}]`)
    return {
      taskId: bounded(string(raw['taskId'], `evidence[${index}].taskId`), CHECKPOINT_LIMITS.idChars, `evidence[${index}].taskId`),
      criterion: bounded(string(raw['criterion'], `evidence[${index}].criterion`), CHECKPOINT_LIMITS.criterionChars, `evidence[${index}].criterion`),
      claim: bounded(string(raw['claim'], `evidence[${index}].claim`), CHECKPOINT_LIMITS.claimChars, `evidence[${index}].claim`),
      ...(raw['locator'] === undefined ? {} : { locator: bounded(string(raw['locator'], `evidence[${index}].locator`), CHECKPOINT_LIMITS.locatorChars, `evidence[${index}].locator`) }),
    }
  })

  const gitRaw = record(root['git'], 'git')
  const git: CheckpointGit = {
    dirty: boolean(gitRaw['dirty'], 'git.dirty'),
    ...(gitRaw['branch'] === undefined ? {} : { branch: bounded(string(gitRaw['branch'], 'git.branch'), CHECKPOINT_LIMITS.branchChars, 'git.branch') }),
    ...(gitRaw['head'] === undefined ? {} : { head: validateHead(string(gitRaw['head'], 'git.head')) }),
    ...(gitRaw['ahead'] === undefined ? {} : { ahead: inRange(integer(gitRaw['ahead'], 'git.ahead'), 0, CHECKPOINT_LIMITS.countCeiling, 'git.ahead') }),
    ...(gitRaw['behind'] === undefined ? {} : { behind: inRange(integer(gitRaw['behind'], 'git.behind'), 0, CHECKPOINT_LIMITS.countCeiling, 'git.behind') }),
  }

  const timeRaw = record(root['time'], 'time')
  const time: CheckpointTime = {
    startedAtMs: integer(timeRaw['startedAtMs'], 'time.startedAtMs'),
    updatedAtMs: integer(timeRaw['updatedAtMs'], 'time.updatedAtMs'),
    ...(timeRaw['durationMs'] === undefined ? {} : { durationMs: inRange(integer(timeRaw['durationMs'], 'time.durationMs'), 0, CHECKPOINT_LIMITS.msCeiling, 'time.durationMs') }),
    ...(timeRaw['deadlineAtMs'] === undefined ? {} : { deadlineAtMs: integer(timeRaw['deadlineAtMs'], 'time.deadlineAtMs') }),
  }

  const minContextRaw = record(root['minContext'], 'minContext')
  const minContext: CheckpointMinContext = {
    objective: bounded(string(minContextRaw['objective'], 'minContext.objective'), CHECKPOINT_LIMITS.objectiveChars, 'minContext.objective'),
    digest: bounded(string(minContextRaw['digest'], 'minContext.digest'), CHECKPOINT_LIMITS.digestChars, 'minContext.digest'),
    source: enumeration(minContextRaw['source'], MIN_CONTEXT_SOURCES, 'minContext.source'),
  }

  const limitsRaw = record(root['limits'], 'limits')
  const limits: CheckpointLimits = {
    maxConcurrency: inRange(integer(limitsRaw['maxConcurrency'], 'limits.maxConcurrency'), 1, CHECKPOINT_LIMITS.countCeiling, 'limits.maxConcurrency'),
    maxRetries: inRange(integer(limitsRaw['maxRetries'], 'limits.maxRetries'), 0, CHECKPOINT_LIMITS.countCeiling, 'limits.maxRetries'),
    maxTasks: inRange(integer(limitsRaw['maxTasks'], 'limits.maxTasks'), 1, CHECKPOINT_LIMITS.countCeiling, 'limits.maxTasks'),
    ...(limitsRaw['timeoutMs'] === undefined ? {} : { timeoutMs: inRange(integer(limitsRaw['timeoutMs'], 'limits.timeoutMs'), 0, CHECKPOINT_LIMITS.msCeiling, 'limits.timeoutMs') }),
  }

  const watchdogRaw = record(root['watchdog'], 'watchdog')
  const watchdog: CheckpointWatchdog = {
    deadlineHit: boolean(watchdogRaw['deadlineHit'], 'watchdog.deadlineHit'),
    cancelled: boolean(watchdogRaw['cancelled'], 'watchdog.cancelled'),
    ...(watchdogRaw['deadlineMs'] === undefined ? {} : { deadlineMs: inRange(integer(watchdogRaw['deadlineMs'], 'watchdog.deadlineMs'), 0, CHECKPOINT_LIMITS.msCeiling, 'watchdog.deadlineMs') }),
    ...(watchdogRaw['cancelReason'] === undefined ? {} : { cancelReason: bounded(string(watchdogRaw['cancelReason'], 'watchdog.cancelReason'), CHECKPOINT_LIMITS.causeChars, 'watchdog.cancelReason') }),
  }

  const integrityRaw = root['integrity']
  let integrity: CheckpointIntegrity | undefined
  if (integrityRaw !== undefined && integrityRaw !== null) {
    const raw = record(integrityRaw, 'integrity')
    const algorithm = string(raw['algorithm'], 'integrity.algorithm')
    if (algorithm !== 'sha256') throw new CheckpointError('invalid', `checkpoint integrity.algorithm must be "sha256" (got "${algorithm}")`)
    const checksum = string(raw['checksum'], 'integrity.checksum')
    if (!/^[0-9a-f]{64}$/.test(checksum)) throw new CheckpointError('invalid', 'checkpoint integrity.checksum must be 64 lowercase hex characters')
    integrity = {
      algorithm,
      checksum,
      bytes: inRange(integer(raw['bytes'], 'integrity.bytes'), 1, CHECKPOINT_LIMITS.maxBytes, 'integrity.bytes'),
    }
  }

  return {
    version,
    run,
    plan,
    tasks,
    agents,
    stages,
    ...inFlight === undefined ? {} : { inFlight },
    evidence,
    git,
    time,
    minContext,
    limits,
    watchdog,
    ...(integrity === undefined ? {} : { integrity }),
  }
}


export function limitContractViolations(limits: Pick<CheckpointLimits, 'maxConcurrency' | 'maxRetries'>): string[] {
  const violations: string[] = []
  const { maxConcurrency, maxRetries } = ENGINE_HOOK_LIMITS
  if (limits.maxConcurrency > maxConcurrency.max) {
    violations.push(`maxConcurrency ${limits.maxConcurrency} exceeds the documented maximum ${maxConcurrency.max}`)
  }
  if (limits.maxRetries > maxRetries.max) {
    violations.push(`maxRetries ${limits.maxRetries} exceeds the documented maximum ${maxRetries.max}`)
  }
  return violations
}
