
import { redactError } from './redact.js'
import type { WorkflowLogger } from './run.js'

export const LOOP_TASK_TITLE = 'Loop heartbeat'

export const LOOP_PROMPT_PREFIX = '[dsh-workflow loop]'

export function isLoopHeartbeat(text: string): boolean {
  const trimmed = text.trimStart()
  if (trimmed.startsWith(LOOP_PROMPT_PREFIX)) return true
  return trimmed.includes(`reminder_prompt_json: "${LOOP_PROMPT_PREFIX}`)
}

export const DEFAULT_LOOP_INTERVAL_MINUTES = 60

export const MAX_LOOP_INTERVAL_MINUTES = 7 * 24 * 60

export const MAX_LOOP_PROMPT_CHARS = 4000

export const LOOP_ROUTE_PATH = '/dsh-workflow/loop'

export const ITERATE_TASK_TITLE = 'RSI heartbeat'

export const ITERATE_ROUTE_PATH = '/dsh-workflow/iterate'

export const LOOP_TOOL_NAME = 'dsh_loop'

export type LoopErrorCode =
  | 'loop/user-only'
  | 'loop/session'
  | 'loop/interval'
  | 'loop/prompt'
  | 'loop/unavailable'
  | 'loop/action'
  | 'loop/schedule-refused'

export class LoopError extends Error {
  readonly code: LoopErrorCode

  constructor(code: LoopErrorCode, message: string) {
    super(message)
    this.name = 'LoopError'
    this.code = code
  }
}

export interface LoopScheduleTarget {
  readonly kind: string
  readonly sessionId?: string
}

export interface LoopScheduleTask {
  readonly id: string
  readonly title: string
  readonly prompt: string
  readonly kind: string
  readonly rrule?: string
  readonly scheduledAt: string
  readonly status: 'active' | 'paused' | 'ended'
  readonly createdAt?: string
  readonly target: LoopScheduleTarget
  readonly lastDelivery?: { readonly scheduledAt: string; readonly deliveredAt: string }
}

export interface LoopScheduleCreate {
  readonly title: string
  readonly prompt: string
  readonly timing: { readonly kind: 'rrule'; readonly rrule: string }
  readonly target: { readonly kind: 'session'; readonly sessionId: string }
}

export type LoopScheduleEdit =
  | {
    readonly id: string
    readonly action: 'update'
    readonly patch: {
      readonly prompt?: string
      readonly active?: boolean
      readonly timing?: { readonly kind: 'rrule'; readonly rrule: string }
    }
  }
  | { readonly id: string; readonly action: 'delete' }

export interface LoopScheduleLike {
  create(request: LoopScheduleCreate, actorSessionId?: string, signal?: AbortSignal): Promise<LoopScheduleTask>
  catalog(): Promise<LoopScheduleTask[]>
  edit(request: LoopScheduleEdit, actorSessionId?: string, signal?: AbortSignal): Promise<unknown>
}

export interface LoopSnapshot {
  readonly open: boolean
  readonly sessionId: string
  readonly taskId?: string
  readonly intervalMinutes?: number
  readonly rounds?: number
  readonly nextAt?: string
  readonly taskStatus?: 'active' | 'paused' | 'ended'
  readonly createdAt?: string
  readonly lastDeliveredAt?: string
  readonly promptCurrent?: boolean
}

export interface LoopOpenRequest {
  readonly sessionId: string
  readonly intervalMinutes?: number
  readonly prompt?: string
}

export interface LoopSessionRequest {
  readonly sessionId: string
}

export interface LoopPolicy {
  readonly intervalMinutes: number
  readonly rounds: number
  readonly failStreak: number
}

export interface LoopServiceDeps {
  readonly schedule: () => LoopScheduleLike | undefined
  readonly logger: WorkflowLogger
  readonly policy?: () => LoopPolicy
  readonly now?: () => number
  readonly identity?: LoopIdentity
}

export interface LoopIdentity {
  readonly title: string
  readonly promptPrefix?: string
  readonly defaultPrompt?: (policy: LoopPolicy) => string
}

export interface LoopService {
  available(): boolean
  open(request: LoopOpenRequest, actorSessionId?: string): Promise<LoopSnapshot>
  close(request: LoopSessionRequest, actorSessionId?: string): Promise<LoopSnapshot>
  status(request: LoopSessionRequest): Promise<LoopSnapshot>
  stopAll(reason: string): Promise<number>
  forgetSession(sessionId: string): Promise<number>
}

export function isLoopSlot(task: LoopScheduleTask, sessionId?: string): boolean {
  if (task.kind !== 'rrule') return false
  if (task.title !== LOOP_TASK_TITLE) return false
  if (sessionId !== undefined && task.target.sessionId !== sessionId) return false
  return true
}

export function isLoopTask(task: LoopScheduleTask, sessionId?: string): boolean {
  if (!isLoopSlot(task, sessionId)) return false
  return task.prompt.startsWith(LOOP_PROMPT_PREFIX)
}

export function loopPolicyFromConfig(
  timeoutMs: number,
  intervalMinutes: number,
  rounds: number,
  failStreak: number,
): LoopPolicy {
  const worstRoundMinutes = timeoutMs > 0 ? Math.ceil(timeoutMs / 60_000) : 0
  const effective = Math.max(DEFAULT_LOOP_INTERVAL_MINUTES, worstRoundMinutes, Math.ceil(intervalMinutes))
  return {
    intervalMinutes: Math.min(effective, MAX_LOOP_INTERVAL_MINUTES),
    rounds: clampInteger(rounds, 1, 1000, 10),
    failStreak: clampInteger(failStreak, 1, 1000, 3),
  }
}

export function loopRrule(intervalMinutes: number, rounds: number, now: number): string {
  const start = new Date(Math.ceil(now / 1000) * 1000 + intervalMinutes * 60_000)
  const stamp = start.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')
  return `DTSTART:${stamp}\nRRULE:FREQ=MINUTELY;INTERVAL=${intervalMinutes};COUNT=${rounds}`
}

export function intervalMinutesOf(rrule: string): number | undefined {
  const frequency = /\bFREQ=([A-Z]+)/.exec(rrule)?.[1]
  const interval = Number(/\bINTERVAL=(\d+)/.exec(rrule)?.[1] ?? '1')
  if (!Number.isFinite(interval) || interval <= 0) return undefined
  if (frequency === 'MINUTELY') return interval
  if (frequency === 'HOURLY') return interval * 60
  if (frequency === 'DAILY') return interval * 24 * 60
  return undefined
}

export function roundsOf(rrule: string): number | undefined {
  const count = /\bCOUNT=(\d+)/.exec(rrule)?.[1]
  const value = Number(count ?? Number.NaN)
  return Number.isFinite(value) && value > 0 ? value : undefined
}

export function defaultLoopPrompt(failStreak: number): string {
  return [
    `${LOOP_PROMPT_PREFIX} Loop heartbeat: the previous round has ended.`,
    "Continue this session's unfinished work from where it stopped; do not redo completed steps.",
    'If the work is finished, report the final result and stop instead of starting anything new.',
    `If the last ${failStreak} rounds failed in a row, stop and report why rather than trying again.`,
  ].join(' ')
}

export function createLoopService(deps: LoopServiceDeps): LoopService {
  const now = deps.now ?? Date.now
  const policy = deps.policy ?? (() => loopPolicyFromConfig(0, 0, 10, 3))
  const identity = deps.identity ?? { title: LOOP_TASK_TITLE, promptPrefix: LOOP_PROMPT_PREFIX }
  const slotOf = (task: LoopScheduleTask, sessionId?: string): boolean => {
    if (task.kind !== 'rrule') return false
    if (task.title !== identity.title) return false
    if (sessionId !== undefined && task.target.sessionId !== sessionId) return false
    return true
  }
  const markedOf = (task: LoopScheduleTask): boolean =>
    identity.promptPrefix === undefined || task.prompt.startsWith(identity.promptPrefix)
  let tail: Promise<unknown> = Promise.resolve()

  const serialized = <T>(work: () => Promise<T>): Promise<T> => {
    const next = tail.then(() => work(), () => work())
    tail = next.then(() => undefined, () => undefined)
    return next
  }

  const schedule = (): LoopScheduleLike => {
    const service = deps.schedule()
    if (service === undefined) {
      throw new LoopError('loop/unavailable', 'the Host Schedule service is not composed; a loop heartbeat needs it')
    }
    return service
  }

  const callSchedule = async <T>(what: string, work: () => Promise<T>): Promise<T> => {
    try {
      return await work()
    } catch (error) {
      if (error instanceof LoopError) throw error
      throw new LoopError('loop/schedule-refused', `the Host Schedule refused ${what}: ${redactError(error)}`)
    }
  }

  const expectedPromptOf = (): string | undefined => {
    if (identity.defaultPrompt === undefined) return undefined
    try {
      return identity.defaultPrompt(policy())
    } catch {
      return undefined
    }
  }

  const open = async (request: LoopOpenRequest, actorSessionId?: string): Promise<LoopSnapshot> => {
    if (actorSessionId !== undefined) {
      throw new LoopError(
        'loop/user-only',
        "a loop heartbeat can be opened only by the user from the composer switch; an agent cannot open one on the user's behalf",
      )
    }
    const sessionId = requireSessionId(request.sessionId)
    const current = policy()
    const interval = resolveInterval(request.intervalMinutes, current.intervalMinutes)
    const prompt = request.prompt === undefined
      ? (identity.defaultPrompt !== undefined ? identity.defaultPrompt(current) : defaultLoopPrompt(current.failStreak))
      : requirePrompt(request.prompt)
    const service = schedule()
    const rrule = loopRrule(interval, current.rounds, now())
    return serialized(async () => {
      const owned = (await callSchedule('the task catalog', () => service.catalog())).filter(task => slotOf(task, sessionId))
      const live = owned.find(task => task.status === 'active')
      if (live !== undefined) {
        const changed = intervalMinutesOf(live.rrule ?? '') !== interval || roundsOf(live.rrule ?? '') !== current.rounds
        const needsPrompt = !markedOf(live) || prompt !== live.prompt
        if (!changed && !needsPrompt) {
          await dropDuplicates(service, sessionId, live.id)
          return snapshotOf(live, sessionId)
        }
        const updated = await callSchedule('the task update', () => service.edit({
          id: live.id,
          action: 'update',
          patch: {
            prompt,
            ...changed ? { timing: { kind: 'rrule' as const, rrule } } : {},
          },
        }))
        await dropDuplicates(service, sessionId, live.id)
        return snapshotOf(asTask(updated) ?? live, sessionId)
      }
      const paused = owned.find(task => task.status === 'paused')
      if (paused !== undefined) {
        const updated = await callSchedule('the task resume', () => service.edit({
          id: paused.id,
          action: 'update',
          patch: { prompt, active: true, timing: { kind: 'rrule', rrule } },
        }))
        await dropDuplicates(service, sessionId, paused.id)
        return snapshotOf(asTask(updated) ?? paused, sessionId)
      }
      for (const stale of owned) await deleteTask(service, stale.id, deps.logger)
      const survivor = (await callSchedule('the task catalog', () => service.catalog()))
        .filter(task => slotOf(task, sessionId) && task.status === 'active')[0]
      if (survivor !== undefined) {
        const updated = await callSchedule('the task update', () => service.edit({
          id: survivor.id,
          action: 'update',
          patch: { prompt, timing: { kind: 'rrule', rrule } },
        }))
        deps.logger.info?.(
          `loop opened for session ${sessionId} (reclaimed task ${survivor.id}, every ${interval} min, ${current.rounds} rounds)`,
        )
        return snapshotOf(asTask(updated) ?? survivor, sessionId)
      }
      const created = await callSchedule('the task creation', () => service.create({
        title: identity.title,
        prompt,
        timing: { kind: 'rrule', rrule },
        target: { kind: 'session', sessionId },
      }))
      deps.logger.info?.(`loop opened for session ${sessionId} (task ${created.id}, every ${interval} min, ${current.rounds} rounds)`)
      return snapshotOf(created, sessionId)
    })
  }

  const dropDuplicates = async (service: LoopScheduleLike, sessionId: string, keepId: string): Promise<void> => {
    for (const task of (await callSchedule('the task catalog', () => service.catalog()))
      .filter(row => slotOf(row, sessionId) && row.id !== keepId)) {
      await deleteTask(service, task.id, deps.logger)
    }
  }

  const close = async (request: LoopSessionRequest, _actorSessionId?: string): Promise<LoopSnapshot> => {
    const sessionId = requireSessionId(request.sessionId)
    const service = schedule()
    return serialized(async () => {
      const tasks = (await callSchedule('the task catalog', () => service.catalog())).filter(task => slotOf(task, sessionId))
      if (tasks.length === 0) return { open: false, sessionId }
      for (const task of tasks) await deleteTask(service, task.id, deps.logger)
      const remaining = (await callSchedule('the task catalog', () => service.catalog())).filter(task => slotOf(task, sessionId))
      const stillStored = remaining.find(task => task.status === 'active') ?? remaining[0]
      if (stillStored !== undefined) {
        deps.logger.warn(`loop close for session ${sessionId} left ${remaining.length} heartbeat${remaining.length === 1 ? '' : 's'} stored`)
        return snapshotOf(stillStored, sessionId)
      }
      deps.logger.info?.(`loop closed for session ${sessionId} (${tasks.length} task${tasks.length === 1 ? '' : 's'} deleted)`)
      return { open: false, sessionId }
    })
  }

  const status = async (request: LoopSessionRequest): Promise<LoopSnapshot> => {
    const sessionId = requireSessionId(request.sessionId)
    const service = schedule()
    const tasks = (await callSchedule('the task catalog', () => service.catalog())).filter(task => slotOf(task, sessionId))
    const chosen = tasks.find(task => task.status === 'active') ?? tasks[0]
    const expected = expectedPromptOf()
    return snapshotOf(chosen, sessionId, expected)
  }

  const stopAll = async (reason: string): Promise<number> => {
    const service = deps.schedule()
    if (service === undefined) return 0
    return serialized(async () => {
      const tasks = (await callSchedule('the task catalog', () => service.catalog())).filter(task => slotOf(task))
      if (tasks.length === 0) return 0
      for (const task of tasks) await deleteTask(service, task.id, deps.logger)
      const left = (await callSchedule('the task catalog', () => service.catalog())).filter(task => slotOf(task)).length
      const deleted = Math.max(0, tasks.length - left)
      if (deleted > 0) deps.logger.info?.(`loop cleanup (${reason}): deleted ${deleted} heartbeat${deleted === 1 ? '' : 's'}`)
      if (left > 0) deps.logger.warn(`loop cleanup (${reason}) left ${left} heartbeat${left === 1 ? '' : 's'} stored`)
      return deleted
    })
  }

  const forgetSession = async (sessionId: string): Promise<number> => {
    const service = deps.schedule()
    if (service === undefined) return 0
    return serialized(async () => callSchedule('the task catalog', () => deleteSessionHeartbeats(service, sessionId, deps.logger, slotOf)))
  }

  return {
    available: () => deps.schedule() !== undefined,
    open,
    close,
    status,
    stopAll,
    forgetSession,
  }
}

export function scheduleServiceOf(ctx: { readonly get?: (name: string) => unknown }): LoopScheduleLike | undefined {
  const candidate = ctx.get?.('schedule')
  if (typeof candidate !== 'object' || candidate === null) return undefined
  const service = candidate as Partial<LoopScheduleLike>
  if (typeof service.create !== 'function' || typeof service.catalog !== 'function' || typeof service.edit !== 'function') {
    return undefined
  }
  return candidate as LoopScheduleLike
}

function snapshotOf(
  task: LoopScheduleTask | undefined,
  sessionId: string,
  expectedPrompt?: string,
): LoopSnapshot {
  if (task === undefined) return { open: false, sessionId }
  const intervalMinutes = intervalMinutesOf(task.rrule ?? '')
  const rounds = roundsOf(task.rrule ?? '')
  const deliveredAt = task.lastDelivery?.deliveredAt
  return {
    open: task.status === 'active',
    sessionId,
    taskId: task.id,
    taskStatus: task.status,
    ...intervalMinutes === undefined ? {} : { intervalMinutes },
    ...rounds === undefined ? {} : { rounds },
    ...task.status === 'active' ? { nextAt: task.scheduledAt } : {},
    ...task.createdAt === undefined ? {} : { createdAt: task.createdAt },
    ...deliveredAt === undefined ? {} : { lastDeliveredAt: deliveredAt },
    ...expectedPrompt === undefined ? {} : { promptCurrent: task.prompt.trim() === expectedPrompt.trim() },
  }
}

function asTask(result: unknown): LoopScheduleTask | undefined {
  if (typeof result !== 'object' || result === null) return undefined
  const candidate = result as Partial<LoopScheduleTask>
  return typeof candidate.id === 'string' && typeof candidate.status === 'string' && typeof candidate.kind === 'string'
    ? candidate as LoopScheduleTask
    : undefined
}

async function deleteTask(service: LoopScheduleLike, id: string, logger: WorkflowLogger): Promise<void> {
  try {
    await service.edit({ id, action: 'delete' })
  } catch (error) {
    logger.warn(`could not delete loop heartbeat ${id}: ${redactError(error)}`)
  }
}

export async function deleteSessionHeartbeats(
  service: LoopScheduleLike,
  sessionId: string,
  logger: WorkflowLogger,
  slot: (task: LoopScheduleTask, sessionId?: string) => boolean = isLoopSlot,
): Promise<number> {
  const tasks = (await service.catalog()).filter(task => slot(task, sessionId))
  if (tasks.length === 0) return 0
  for (const task of tasks) await deleteTask(service, task.id, logger)
  const left = (await service.catalog()).filter(task => slot(task, sessionId)).length
  const deleted = Math.max(0, tasks.length - left)
  if (deleted > 0) logger.info?.(`loop archived with session ${sessionId}: deleted ${deleted} heartbeat${deleted === 1 ? '' : 's'}`)
  if (left > 0) logger.warn(`loop archive cleanup for session ${sessionId} left ${left} heartbeat${left === 1 ? '' : 's'} stored`)
  return deleted
}

function resolveInterval(requested: number | undefined, floor: number): number {
  if (requested === undefined) return floor
  if (!Number.isInteger(requested) || requested < 1) {
    throw new LoopError('loop/interval', `intervalMinutes must be a whole number of minutes, got ${String(requested)}`)
  }
  const effective = Math.max(floor, requested)
  if (effective > MAX_LOOP_INTERVAL_MINUTES) {
    throw new LoopError('loop/interval', `intervalMinutes must be at most ${MAX_LOOP_INTERVAL_MINUTES}`)
  }
  return effective
}

function requireSessionId(value: unknown): string {
  if (typeof value !== 'string') throw new LoopError('loop/session', 'sessionId is required')
  const trimmed = value.trim()
  if (trimmed === '' || trimmed.length > 128 || /[\s\p{Cc}]/u.test(trimmed)) {
    throw new LoopError('loop/session', 'sessionId is not a usable Session id')
  }
  return trimmed
}

function requirePrompt(value: unknown): string {
  if (typeof value !== 'string') throw new LoopError('loop/prompt', 'prompt must be a string')
  const trimmed = value.trim()
  if (trimmed === '') throw new LoopError('loop/prompt', 'prompt must not be empty')
  if (trimmed.length > MAX_LOOP_PROMPT_CHARS) {
    throw new LoopError('loop/prompt', `prompt must be at most ${MAX_LOOP_PROMPT_CHARS} characters`)
  }
  return trimmed
}

function clampInteger(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.trunc(value)))
}
