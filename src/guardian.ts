
import type { WorkflowAgentOutcome, WorkflowStopReason } from './workflow-engine.js'
import { redactError } from './redact.js'
import { GUARDIAN_MAX_WAITS, GUARDIAN_WAIT_MS } from './timeout.js'
import type { WorkflowLogger } from './run.js'
import type { GuardianReportFinding } from './types.js'

export const GUARDIAN_LIMITS = {
  maxChildren: 256,
  maxFindings: 32,
  labelChars: 160,
  reasonChars: 400,
  childTimeoutCapMs: 7_200_000,
  childTimeoutFloorMs: 5_000,
  checkIntervalMs: 10_000,
  unloadTimeoutMs: 3_000,
} as const

export type GuardianSignal = 'timeout' | 'heartbeat-loss'

export interface GuardianFinding {
  seq: number
  label: string
  signal: GuardianSignal
  action: 'observe' | 'rescue'
  reason: string
  atMs: number
}

export interface GuardianSettlement {
  findings: GuardianFinding[]
  cancelled: boolean
}

export function guardianReportFindings(findings: readonly GuardianFinding[]): GuardianReportFinding[] {
  return findings.slice(0, GUARDIAN_LIMITS.maxFindings).map(finding => ({
    seq: finding.seq,
    label: finding.label,
    signal: finding.signal,
    action: finding.action,
    reason: finding.reason,
    atMs: finding.atMs,
  }))
}

export interface GuardianRunHandle {
  readonly id: string
  cancel(reason?: string): void
}

interface WatchedChild {
  seq: number
  label: string
  childId: string
  startedAtMs: number
  lastEventAtMs: number
  settled: boolean
  outcome?: WorkflowAgentOutcome
  timedOut: boolean
  writesPaths: string[]
  lastFileActivityMs: number
}

export interface FileHeartbeat {
  path: string
  atMs: number
}

export type FileHeartbeatReader = (writesPaths: readonly string[]) => FileHeartbeat | undefined

export interface SessionHeartbeat {
  atMs: number
}

export type SessionHeartbeatReader = (childId: string) => SessionHeartbeat | undefined

export interface GuardianOptions {
  runId: string
  childBudgetMs: number
  now?: () => number
  schedule?: (fn: () => void, ms: number) => unknown
  cancelSchedule?: (handle: unknown) => void
  logger?: WorkflowLogger
  state?: object
  fileHeartbeat?: FileHeartbeatReader
  writesPathsForPhase?: (phase: string) => string[]
  sessionHeartbeat?: SessionHeartbeatReader
  rescue?: (childId: string, guidance: string) => void
  onFinding?: (finding: GuardianFinding) => void
}

export function guardianChildBudgetMs(timeoutMs: number, childTimeoutMs?: number): number {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return 0
  let budget = Math.min(Math.trunc(timeoutMs), GUARDIAN_LIMITS.childTimeoutCapMs)
  if (childTimeoutMs !== undefined && Number.isFinite(childTimeoutMs) && childTimeoutMs > 0) {
    const scriptBudget = Math.trunc(childTimeoutMs)
    const waitExtension = GUARDIAN_MAX_WAITS * (GUARDIAN_WAIT_MS + 60_000) + GUARDIAN_LIMITS.checkIntervalMs
    budget = Math.min(Math.trunc(timeoutMs), Math.max(budget, scriptBudget + waitExtension))
    budget = Math.min(budget, GUARDIAN_LIMITS.childTimeoutCapMs + waitExtension)
  }
  if (budget < GUARDIAN_LIMITS.childTimeoutFloorMs) return 0
  return budget
}

function findingText(value: string, max: number): string {
  try {
    return redactError(value).replace(/\s+/g, ' ').trim().slice(0, max)
  } catch {
    return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
  }
}

interface AgentStartInfo {
  id?: unknown
  seq?: unknown
  label?: unknown
  childId?: unknown
  phase?: unknown
  writesPaths?: unknown
}

interface AgentEndInfo extends AgentStartInfo {
  outcome?: unknown
}

function writesPathsOf(payload: AgentStartInfo): string[] {
  const raw = payload.writesPaths
  if (!Array.isArray(raw)) return []
  const out: string[] = []
  for (const entry of raw) {
    if (typeof entry !== 'string') continue
    const trimmed = entry.trim()
    if (trimmed === '' || trimmed.length > 300) continue
    if (out.length >= 16) break
    out.push(trimmed)
  }
  return out
}

function seqOf(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0) return value
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    if (Number.isInteger(parsed) && parsed >= 0) return parsed
  }
  return undefined
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

export function createRunGuardian(options: GuardianOptions): RunGuardian {
  const clock = options.now ?? (() => Date.now())
  const schedule = options.schedule ?? ((fn: () => void, ms: number): unknown => setInterval(fn, ms))
  const cancelSchedule = options.cancelSchedule ?? ((handle: unknown): void => {
    clearInterval(handle as ReturnType<typeof setTimeout>)
  })
  const logger: WorkflowLogger = options.logger ?? { warn: () => {} }
  const configuredRunId = String(options.runId ?? '').trim()
  let runId = configuredRunId
  const budgetMs = options.childBudgetMs

  const children = new Map<number, WatchedChild>()
  const findings: GuardianFinding[] = []
  const pendingStarts: Array<{ runId: string, seq: number, label: string, childId: string, writesPaths: string[], at: number }> = []
  const pendingEnds: Array<{ runId: string, seq: number, label: string, outcome: WorkflowAgentOutcome, at: number }> = []
  const pendingRescues: Array<{ runId: string, message: string }> = []
  const PENDING_LIMIT = 64
  let run: GuardianRunHandle | undefined
  let timer: unknown
  let disposed = false
  let stopReason: WorkflowStopReason | undefined
  let runHeartbeatAtMs = 0
  const listeners: (() => void)[] = []

  const sessionHeartbeatOf = (child: WatchedChild): SessionHeartbeat | undefined => {
    const reader = options.sessionHeartbeat
    if (reader === undefined || child.childId === '') return undefined
    try {
      const beat = reader(child.childId)
      if (beat === undefined) return undefined
      if (!Number.isFinite(beat.atMs) || beat.atMs <= 0) return undefined
      return beat
    } catch {
      return undefined
    }
  }

  const armed = Number.isFinite(budgetMs) && (budgetMs as number) > 0

  const appendFinding = (finding: GuardianFinding): void => {
    if (findings.length >= GUARDIAN_LIMITS.maxFindings) return
    findings.push(finding)
    try {
      options.onFinding?.(finding)
    } catch (error) {
      logger.warn(`workflow guardian finding observer failed: ${findingText(error instanceof Error ? error.message : String(error), GUARDIAN_LIMITS.reasonChars)}`)
    }
  }

  const fireFor = (child: WatchedChild, signal: GuardianSignal, at: number, evidence?: string): void => {
    if (child.timedOut) return
    child.timedOut = true
    const who = child.label === '' ? `#${child.seq}` : `"${child.label}" (seq ${child.seq})`
    const reason = evidence === undefined || evidence === ''
      ? `workflow guardian: child ${who} made no progress within ${budgetMs} ms (${signal})`
      : `workflow guardian: child ${who} made no progress within ${budgetMs} ms (${signal}); last life: ${evidence}`
    const canRescue = child.childId !== '' && options.rescue !== undefined
    const guidance = [
      'You appear to have stopped making observable progress.',
      'Do not terminate the workflow or abandon the task.',
      'First inspect the current command/tool state and determine whether it is still running, waiting for input, or genuinely stuck.',
      'If it is waiting, continue or resolve that wait. If it failed, recover from the last known-good state.',
      'Preserve completed work, save a concise checkpoint, then continue toward the original acceptance criteria.',
      'If you cannot finish, return a precise partial result and the remaining blocker instead of hanging.',
    ].join(' ')
    appendFinding({
      seq: child.seq,
      label: child.label.slice(0, GUARDIAN_LIMITS.labelChars),
      signal,
      action: canRescue ? 'rescue' : 'observe',
      reason: findingText(reason, GUARDIAN_LIMITS.reasonChars),
      atMs: at,
    })
    if (canRescue) {
      try {
        options.rescue?.(child.childId, guidance)
      } catch (error) {
        logger.warn(`workflow guardian rescue failed for child seq ${child.seq}: ${findingText(error instanceof Error ? error.message : String(error), GUARDIAN_LIMITS.reasonChars)}`)
      }
    }
  }

  const check = (at: number = clock()): void => {
    if (disposed || !armed) return
    if (stopReason !== undefined) return
    const snapshots = new Map<number, { sessionBeat: SessionHeartbeat | undefined, fileBeat: FileHeartbeat | undefined }>()
    let latestActivity = runHeartbeatAtMs
    for (const child of children.values()) {
      if (child.settled || child.timedOut) continue
      if (child.lastEventAtMs > latestActivity) latestActivity = child.lastEventAtMs
      const fileBeat = fileHeartbeatOf(child, at)
      if (fileBeat !== undefined) {
        child.lastFileActivityMs = Math.max(child.lastFileActivityMs, fileBeat.atMs)
        if (fileBeat.atMs > latestActivity) latestActivity = fileBeat.atMs
      }
      const sessionBeat = sessionHeartbeatOf(child)
      if (sessionBeat !== undefined && sessionBeat.atMs > latestActivity) latestActivity = sessionBeat.atMs
      snapshots.set(child.seq, { sessionBeat, fileBeat })
    }
    for (const child of children.values()) {
      if (child.settled || child.timedOut) continue
      const snap = snapshots.get(child.seq)
      const sessionBeat = snap?.sessionBeat
      if (sessionBeat !== undefined) {
        if (at - sessionBeat.atMs < budgetMs) continue
      }
      const beatAt = snap?.fileBeat?.atMs ?? child.lastFileActivityMs
      if (beatAt > 0 && at - beatAt < budgetMs) continue
      const silentFor = at - child.startedAtMs
      if (silentFor < budgetMs) continue
      const runSilentFor = latestActivity === 0 ? silentFor : at - latestActivity
      const signal: GuardianSignal = runSilentFor >= budgetMs ? 'heartbeat-loss' : 'timeout'
      const evidence = sessionBeat !== undefined && at - sessionBeat.atMs < budgetMs * 2
        ? `session ${Math.round((at - sessionBeat.atMs) / 1000)}s ago`
        : (beatAt > 0
          ? `file ${Math.round((at - beatAt) / 1000)}s ago`
          : (latestActivity > 0 ? `run narration ${Math.round((at - latestActivity) / 1000)}s ago` : undefined))
      fireFor(child, signal, at, evidence)
    }
  }

  const armTimer = (): void => {
    if (disposed || timer !== undefined || !armed) return
    try {
      const handle = schedule(() => { check() }, GUARDIAN_LIMITS.checkIntervalMs)
      const unref = (handle as { unref?: () => void } | null)?.unref
      if (typeof unref === 'function') unref.call(handle)
      timer = handle
    } catch (error) {
      logger.warn(`workflow guardian timer could not start: ${findingText(error instanceof Error ? error.message : String(error), GUARDIAN_LIMITS.reasonChars)}`)
    }
  }

  const disarmTimer = (): void => {
    if (timer === undefined) return
    const handle = timer
    timer = undefined
    try {
      cancelSchedule(handle)
    } catch (error) {
      logger.warn(`workflow guardian timer could not be cleared: ${findingText(error instanceof Error ? error.message : String(error), GUARDIAN_LIMITS.reasonChars)}`)
    }
  }

  const release = (): void => {
    if (disposed) return
    disposed = true
    disarmTimer()
    for (const off of listeners) {
      try {
        off()
      } catch {
      }
    }
    listeners.length = 0
    if (options.state !== undefined) unregisterRunGuardian(options.state, guardian)
  }

  const noteStart = (info: unknown, member: unknown): void => {
    const infoId = (info as { id?: unknown } | null)?.id
    if (typeof infoId !== 'string' && typeof infoId !== 'number') return
    const eventRunId = String(infoId).trim()
    if (eventRunId === '') return
    const payload = (member ?? info) as AgentStartInfo
    const seq = seqOf(payload.seq ?? (info as AgentStartInfo).seq)
    if (seq === undefined) return
    const at = clock()
    const label = findingText(textOf(payload.label ?? (info as AgentStartInfo).label).trim(), GUARDIAN_LIMITS.labelChars)
    const childId = textOf(payload.childId ?? (info as AgentStartInfo).childId)
    const phase = textOf(payload.phase ?? (info as AgentStartInfo).phase)
    let writesPaths = writesPathsOf(payload)
    if (writesPaths.length === 0 && phase !== '' && options.writesPathsForPhase !== undefined) {
      try {
        writesPaths = writesPathsOf({ writesPaths: options.writesPathsForPhase(phase) })
      } catch {
        writesPaths = []
      }
    }
    if (run === undefined) {
      if (runId !== '' && eventRunId !== runId) return
      if (pendingStarts.length >= PENDING_LIMIT) pendingStarts.shift()
      pendingStarts.push({ runId: eventRunId, seq, label, childId, writesPaths, at })
      return
    }
    if (eventRunId !== runId) return
    const existing = children.get(seq)
    if (existing !== undefined) {
      if (!existing.settled) existing.lastEventAtMs = at
      return
    }
    if (children.size >= GUARDIAN_LIMITS.maxChildren) return
    const openLabel = findingText(label, GUARDIAN_LIMITS.labelChars)
    const openChildId = childId
    children.set(seq, {
      seq,
      label: openLabel,
      childId: openChildId,
      startedAtMs: at,
      lastEventAtMs: at,
      settled: false,
      timedOut: false,
      writesPaths,
      lastFileActivityMs: 0,
    })
  }

  const noteEnd = (info: unknown, member: unknown): void => {
    const infoId = (info as { id?: unknown } | null)?.id
    if (typeof infoId !== 'string' && typeof infoId !== 'number') return
    const eventRunId = String(infoId).trim()
    if (eventRunId === '') return
    const payload = (member ?? info) as AgentEndInfo
    const seq = seqOf(payload.seq ?? (info as AgentEndInfo).seq)
    if (seq === undefined) return
    const at = clock()
    const outcomeRaw = textOf(payload.outcome)
    const outcome: WorkflowAgentOutcome =
      outcomeRaw === 'completed' || outcomeRaw === 'failed' || outcomeRaw === 'cancelled' ? outcomeRaw : 'failed'
    const endLabel = findingText(textOf(payload.label ?? (info as AgentEndInfo).label).trim(), GUARDIAN_LIMITS.labelChars)
    if (run === undefined) {
      if (runId !== '' && eventRunId !== runId) return
      if (pendingEnds.length >= PENDING_LIMIT) pendingEnds.shift()
      pendingEnds.push({ runId: eventRunId, seq, label: endLabel, outcome, at })
      return
    }
    if (eventRunId !== runId) return
    const child = children.get(seq)
    if (child === undefined) {
      if (children.size >= GUARDIAN_LIMITS.maxChildren) return
      children.set(seq, {
        seq,
        label: findingText(textOf(payload.label).trim(), GUARDIAN_LIMITS.labelChars),
        childId: '',
        startedAtMs: at,
        lastEventAtMs: at,
        settled: true,
        outcome,
        timedOut: false,
        writesPaths: [],
        lastFileActivityMs: 0,
      })
      return
    }
    if (child.settled) return
    child.settled = true
    child.lastEventAtMs = at
    child.outcome = outcome
  }

  const noteRunEnd = (info: unknown): void => {
    if (runId === '') return
    const infoId = (info as { id?: unknown } | null)?.id
    if (typeof infoId !== 'string' && typeof infoId !== 'number') return
    if (String(infoId).trim() !== runId) return
    const result = (info as { result?: unknown }).result
    void result
    stopReason = 'completed'
    disarmTimer()
  }

  const noteRunHeartbeat = (info: unknown, at?: number): void => {
    if (disposed) return
    const infoId = (info as { id?: unknown } | null)?.id
    if (typeof infoId !== 'string' && typeof infoId !== 'number') return
    if (runId !== '' && String(infoId).trim() !== runId) return
    const stamp = typeof at === 'number' && Number.isFinite(at) ? at : clock()
    if (stamp > runHeartbeatAtMs) runHeartbeatAtMs = stamp
  }

  const noteRescue = (info: unknown, message: unknown): void => {
    if (disposed) return
    const text = typeof message === 'string' ? message : ''
    if (text === '' || !text.includes('guardian rescue')) return
    const infoId = (info as { id?: unknown } | null)?.id
    const eventRunId = typeof infoId === 'string' || typeof infoId === 'number' ? String(infoId).trim() : ''
    if (run === undefined) {
      if (runId !== '' && eventRunId !== runId) return
      if (pendingRescues.length >= PENDING_LIMIT) pendingRescues.shift()
      pendingRescues.push({ runId: eventRunId !== '' ? eventRunId : runId, message: text })
      return
    }
    if (eventRunId !== '' && eventRunId !== runId) return
    fireRescue(text)
  }

  const fireRescue = (text: string): void => {
    const seqMatch = /seq=(\d+)/.exec(text)
    if (seqMatch === null) return
    const seq = Number(seqMatch[1])
    if (!Number.isInteger(seq) || seq < 0) return
    const child = children.get(seq)
    if (child === undefined || child.settled || child.timedOut) return
    const guidanceMatch = /guidance=([\s\S]*)$/.exec(text)
    const guidance = (guidanceMatch?.[1] ?? '').trim().slice(0, 200)
    if (guidance === '') return
    if (child.childId === '') return
    const executor = options.rescue
    if (executor === undefined) return
    try {
      executor(child.childId, guidance)
    } catch (error) {
      logger.warn(`workflow guardian rescue failed for child seq ${seq}: ${findingText(error instanceof Error ? error.message : String(error), GUARDIAN_LIMITS.reasonChars)}`)
      return
    }
    appendFinding({
      seq,
      label: child.label.slice(0, GUARDIAN_LIMITS.labelChars),
      signal: 'timeout',
      action: 'rescue',
      reason: findingText(`workflow guardian: rescued child "${child.label}" (seq ${seq}) with guidance: ${guidance}`, GUARDIAN_LIMITS.reasonChars),
      atMs: clock(),
    })
  }

  const fileHeartbeatOf = (child: WatchedChild, at: number): FileHeartbeat | undefined => {
    const reader = options.fileHeartbeat
    if (reader === undefined || child.writesPaths.length === 0) return undefined
    try {
      const beat = reader(child.writesPaths)
      if (beat === undefined) return undefined
      if (!Number.isFinite(beat.atMs) || beat.atMs <= 0 || beat.atMs > at) return undefined
      return beat
    } catch {
      return undefined
    }
  }

  const guardian: RunGuardian = {
    get runId() { return runId },
    get findings() { return [...findings] },
    get cancelled() { return false },
    adopt(handle: GuardianRunHandle): void {
      if (disposed) return
      if (run !== undefined) return
      const handleId = String(handle?.id ?? '').trim()
      if (handleId !== '') runId = handleId
      run = handle
      for (const row of pendingStarts.splice(0)) {
        if (row.runId !== runId) continue
        if (children.has(row.seq)) continue
        if (children.size >= GUARDIAN_LIMITS.maxChildren) break
        children.set(row.seq, {
          seq: row.seq,
          label: row.label,
          childId: row.childId,
          startedAtMs: row.at,
          lastEventAtMs: row.at,
          settled: false,
          timedOut: false,
          writesPaths: row.writesPaths,
          lastFileActivityMs: 0,
        })
      }
      for (const row of pendingRescues.splice(0)) {
        if (row.runId !== runId) continue
        fireRescue(row.message)
      }
      for (const row of pendingEnds.splice(0)) {
        if (row.runId !== runId) continue
        const child = children.get(row.seq)
        if (child === undefined) {
          if (children.size >= GUARDIAN_LIMITS.maxChildren) break
          children.set(row.seq, {
            seq: row.seq,
            label: row.label,
            childId: '',
            startedAtMs: row.at,
            lastEventAtMs: row.at,
            settled: true,
            outcome: row.outcome,
            timedOut: false,
            writesPaths: [],
            lastFileActivityMs: 0,
          })
          continue
        }
        if (child.settled) continue
        child.settled = true
        child.lastEventAtMs = Math.max(child.lastEventAtMs, row.at)
        child.outcome = row.outcome
      }
      if (options.state !== undefined) registerRunGuardian(options.state, guardian)
      armTimer()
      check()
    },
    agentStart(info: unknown, member?: unknown): void {
      if (disposed) return
      noteStart(info, member)
    },
    agentEnd(info: unknown, member?: unknown): void {
      if (disposed) return
      noteEnd(info, member)
    },
    runEnd(info: unknown): void {
      if (disposed) return
      noteRunEnd(info)
    },
    runHeartbeat(info: unknown, at?: number): void {
      if (disposed) return
      noteRunHeartbeat(info, at)
    },
    noteRescue(info: unknown, message: unknown): void {
      if (disposed) return
      noteRescue(info, message)
    },
    check(now?: number): GuardianFinding[] {
      check(now ?? clock())
      return [...findings]
    },
    finish(stop?: WorkflowStopReason): GuardianSettlement {
      if (stop !== undefined) stopReason = stop
      disarmTimer()
      const settlement: GuardianSettlement = {
        findings: [...findings],
        cancelled: false,
      }
      release()
      return settlement
    },
    dispose(): void {
      release()
    },
    get stats() {
      let open = 0
      let settled = 0
      for (const child of children.values()) {
        if (child.settled) settled += 1
        else open += 1
      }
      return {
        runId,
        armed,
        budgetMs: armed ? budgetMs : 0,
        children: children.size,
        open,
        settled,
        findings: findings.length,
        cancelled: false,
        timerArmed: timer !== undefined,
        listeners: listeners.length,
        disposed,
      }
    },
  }

  const subscribe = (
    source: { on?: unknown } | undefined,
    name: 'workflow/agent-start' | 'workflow/agent-end' | 'workflow/end',
    listener: (...args: unknown[]) => void,
  ): void => {
    const on = source?.on
    if (typeof on !== 'function') return
    try {
      const off = (on as (event: string, fn: (...args: unknown[]) => void) => unknown).call(source, name, listener)
      if (typeof off === 'function') listeners.push(off as () => void)
    } catch (error) {
      logger.warn(`workflow guardian could not subscribe to ${name}: ${findingText(error instanceof Error ? error.message : String(error), GUARDIAN_LIMITS.reasonChars)}`)
    }
  }

  const eventSource = (globalThis as { __dshWorkflowGuardianEventSource?: never }).__dshWorkflowGuardianEventSource as
    | { on?: unknown }
    | undefined
  void eventSource
  void subscribe

  return guardian
}

export interface RunGuardian {
  readonly runId: string
  readonly findings: GuardianFinding[]
  readonly cancelled: boolean
  adopt(handle: GuardianRunHandle): void
  agentStart(info: unknown, member?: unknown): void
  agentEnd(info: unknown, member?: unknown): void
  runEnd(info: unknown): void
  runHeartbeat(info: unknown, at?: number): void
  noteRescue(info: unknown, message: unknown): void
  check(now?: number): GuardianFinding[]
  finish(stop?: WorkflowStopReason): GuardianSettlement
  dispose(): void
  readonly stats: {
    runId: string
    armed: boolean
    budgetMs: number
    children: number
    open: number
    settled: number
    findings: number
    cancelled: boolean
    timerArmed: boolean
    listeners: number
    disposed: boolean
  }
}


const UNLOAD_REGISTRY = new WeakMap<object, Set<RunGuardian>>()

export function registerRunGuardian(state: object, guardian: RunGuardian): void {
  const existing = UNLOAD_REGISTRY.get(state)
  if (existing === undefined) {
    UNLOAD_REGISTRY.set(state, new Set([guardian]))
    return
  }
  existing.add(guardian)
}

export function unregisterRunGuardian(state: object, guardian: RunGuardian): void {
  const existing = UNLOAD_REGISTRY.get(state)
  if (existing === undefined) return
  existing.delete(guardian)
  if (existing.size === 0) UNLOAD_REGISTRY.delete(state)
}

export function registeredRunGuardians(state: object): number {
  return UNLOAD_REGISTRY.get(state)?.size ?? 0
}

export function openRunGuardianChildren(state: object): number {
  const registered = UNLOAD_REGISTRY.get(state)
  if (registered === undefined || registered.size === 0) return 0
  let open = 0
  for (const guardian of registered) {
    try {
      const stats = guardian.stats
      if (typeof stats.open === 'number' && Number.isFinite(stats.open) && stats.open > 0) open += stats.open
    } catch {
    }
  }
  return open
}

export function unloadRunGuardians(state: object): number {
  const registered = UNLOAD_REGISTRY.get(state)
  if (registered === undefined || registered.size === 0) return 0
  const guardians = [...registered]
  UNLOAD_REGISTRY.delete(state)
  let disposed = 0
  for (const guardian of guardians) {
    try {
      guardian.dispose()
      disposed += 1
    } catch {
    }
  }
  return disposed
}
