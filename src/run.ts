/**
 * Shared workflow-run lifecycle used by both entry points.
 *
 * The tool path (model-initiated) and the mandatory-entry gate (host-initiated)
 * must behave identically: same deadline handling, same active-run cap, same
 * report validation, same redaction, and the same honest failure reporting.
 */

import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { Session } from '@deepseek-ai/dsh-session'
import { appendPluginRecord } from '@deepseek-ai/dsh-session'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { WorkflowRun, WorkflowStartRequest, WorkflowStopReason } from '@deepseek-ai/dsh-workflow'
import { statSync } from 'node:fs'
import { join } from 'node:path'
import { getSyncedWebUiLanguage, namingLanguageFromSettings, taskGroupTitle } from './naming.js'
import type { NamingLanguage } from './naming.js'
import {
  FIXED_MAX_ACTIVE_RUNS, FIXED_MAX_ACTIVE_RUNS_TOTAL, FIXED_RECORD_LIMIT, FIXED_RECORD_RUNS,
  FIXED_SHOW_DIAGNOSTICS, FIXED_SHOW_PROGRESS, FIXED_UNLOAD_DRAIN_MS, FIXED_UNLOAD_DRAIN_QUIET_MS,
  FIXED_UNLOAD_DRAIN_STEP_MS, MAX_TIMER_DELAY_MS,
} from './config.js'
import { BackgroundRuns } from './background.js'
import { buildWorkflowRequest } from './script.js'
import { inheritanceForSession } from './carryover.js'
import { childOutcomeCause, childOutcomeLog, subagentPoolCapacity, teamWorkflowEngine, workflowEngineMaxTotalAgents } from './team-engine.js'
import { reclassifyNullCollapses } from './child-outcomes.js'
import { createCheckpointRecorder, findResumableCheckpoint, unloadCheckpointRecorders, resumeCarryover } from './checkpoint/wiring.js'
import { createRunGuardian, guardianChildBudgetMs, guardianReportFindings, openRunGuardianChildren, unloadRunGuardians } from './guardian.js'
import type { FileHeartbeat, GuardianSettlement, SessionHeartbeat } from './guardian.js'
import { deliverReport } from './delivery/index.js'
import type { DeliveryView } from './delivery/index.js'
import { assertWorkflowReport, failureReport, guardOf, shippedSummaryDraft, summaryGateOutcome } from './report.js'
import {
  appendUnloadNotice,
  boundPlanAnnounceTasks,
  callSiteFrames,
  classifyDisposeTrigger,
  createWorkflowProgressRecorder,
  PLAN_ANNOUNCE_MARKER,
  PROGRESS_GUARDIAN_END,
  PROGRESS_GUARDIAN_FINDING,
  PROGRESS_GUARDIAN_START,
  progressStopReason,
  recordDispose,
  recordRouting,
} from './records.js'
import type { DisposeDrain, DisposeRecord, DisposeRunInfo, ProgressPlanAnnounceTask } from './records.js'
import { createMemoryArchiver, memberFromEnd, memberFromStart, roundArchiveEvidence, roundArchiveSummary } from './memory/recorder.js'
import { RELAY_SOURCE_KIND } from './answer.js'
import { redactDeep, redactError, redactSecrets } from './redact.js'
import { closeSteering, mintSteeringToken, openSteering } from './steering.js'
import type { FailureCategory, FinalStatus, GuardianReportFinding, IncompleteItem, NormalizedTask, ResolvedConfig, StopCause, WorkflowReport } from './types.js'
import { countOf } from './plural.js'

/**
 * Arm a run deadline without passing an overflowing delay to Node's timer API.
 *
 * Node clamps delays above {@link MAX_TIMER_DELAY_MS} to a near-immediate timer.
 * The config contract intentionally permits any safe non-negative integer, so long
 * deadlines are split into legal timer slices instead of silently becoming
 * unlimited. Returns a disposer that cancels the current slice and all future slices.
 */
export function armRunDeadline(deadlineMs: number, onDeadline: () => void): (() => void) | undefined {
  if (!Number.isFinite(deadlineMs) || deadlineMs <= 0) return undefined
  let remaining = Math.floor(deadlineMs)
  let cancelled = false
  let timer: ReturnType<typeof setTimeout> | undefined

  const schedule = (): void => {
    if (cancelled) return
    const slice = Math.min(remaining, MAX_TIMER_DELAY_MS)
    remaining -= slice
    timer = setTimeout(() => {
      timer = undefined
      if (remaining <= 0) {
        onDeadline()
        return
      }
      schedule()
    }, slice)
    timer.unref?.()
  }

  schedule()
  return () => {
    cancelled = true
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
  }
}

/** Minimal logger surface used by the runtime modules. */
export interface WorkflowLogger {
  warn(message: string): void
  /** Diagnostics channel; absent on a logger that only carries warnings. */
  info?(message: string): void
}

/** Identity and timing of one run, kept so an unload can name what it cancelled. */
export interface ActiveRunInfo {
  runId: string
  /** Session that owns the run; also the key of the per-session cap (P1-3). */
  sessionId: string
  /** Session object, so a disposal can write the interrupted run's notice. */
  session?: Session
  startedAtMs: number
  /**
   * Route labels this run configured (C1 cross-run hint snapshot source).
   * Run-level estimate only: which chains exist, not live sub-call counts
   * (A16 — exact in-flight counts are invisible host-side).
   */
  routes?: string[]
}

/** Lifetime-scoped state shared by the tool and the gate. */
export interface ActiveState {
  disposed: boolean
  pending: number
  /** Epoch milliseconds at which the plugin instance was applied. */
  readonly createdAt: number
  readonly controller: AbortController
  readonly runs: Set<WorkflowRun>
  /** Identity of every live run, keyed by the run the engine handed back. */
  readonly active: Map<WorkflowRun, ActiveRunInfo>
  /** Admitted-but-not-yet-started runs per session id (the cap counts these too). */
  readonly starting: Map<string, number>
  /** Set by {@link disposeActiveState}; read by the cancelled exit to name the cause. */
  unloadedAt?: number
  /**
   * Runs admitted through the tool's background mode (requirement §8). The tool
   * returns a run number before the engine settles; this registry keeps that
   * run's result readable and is what the disposer closes so no record outlives
   * the plugin instance.
   */
  readonly background: BackgroundRuns
  /**
   * Shutdown signals seen before disposal (t45). Empty means the unload happened
   * inside a live process — a settings toggle, a reload or a test — which is the
   * distinction the dispose record and the notice need.
   */
  signals?: string[]
}

/** Create the lifetime state owned by one plugin instance. */
export function createActiveState(): ActiveState {
  return {
    disposed: false,
    pending: 0,
    createdAt: Date.now(),
    controller: new AbortController(),
    runs: new Set<WorkflowRun>(),
    active: new Map<WorkflowRun, ActiveRunInfo>(),
    starting: new Map<string, number>(),
    background: new BackgroundRuns(),
  }
}

/** Human-shaped elapsed time for a message a user may read (`14m38s`, `820ms`). */
export function formatElapsed(ms: number): string {
  const bounded = Math.max(0, Math.trunc(ms))
  if (bounded < 1_000) return `${bounded}ms`
  const totalSeconds = Math.trunc(bounded / 1_000)
  const hours = Math.trunc(totalSeconds / 3_600)
  const minutes = Math.trunc((totalSeconds % 3_600) / 60)
  const seconds = totalSeconds % 60
  if (hours > 0) return `${hours}h${String(minutes).padStart(2, '0')}m`
  if (minutes > 0) return `${minutes}m${String(seconds).padStart(2, '0')}s`
  return `${seconds}s`
}

/** Session key used by the per-session cap when the runtime exposes no session. */
const UNKNOWN_SESSION = 'unknown-session'

/** Session id of an agent, without throwing on a partial agent. */
function sessionIdOf(agent: Agent): string {
  const session = sessionOfAgent(agent)
  if (session === undefined) return UNKNOWN_SESSION
  const id = String(session.id ?? '')
  return id === '' ? UNKNOWN_SESSION : id
}

/** Live runs that belong to one session, oldest first. */
function runsOfSession(state: ActiveState, sessionId: string): ActiveRunInfo[] {
  const infos: ActiveRunInfo[] = []
  for (const info of state.active.values()) {
    if (info.sessionId === sessionId) infos.push(info)
  }
  return infos.sort((left, right) => left.startedAtMs - right.startedAtMs)
}

/** How many runs (started + starting) one session holds against its cap. */
export function activeCountOfSession(state: ActiveState, sessionId: string): number {
  return (state.starting.get(sessionId) ?? 0) + runsOfSession(state, sessionId).length
}

/**
 * Route labels one config puts into play, flattened across roles (C1 hint source).
 *
 * Five routed roles, in report order (`src/report.ts` `ROLE_NAMES`, the same
 * order `src/settings.ts` `ROLE_ORDER` uses): a run with a `roles.supervisor`
 * chain must contribute those labels too, or a busy supervisor lane is never
 * flagged to the next run (R8-hint).
 */
export function configRouteLabels(config: ResolvedConfig): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const role of ['planner', 'worker', 'verifier', 'supervisor', 'synthesizer'] as const) {
    for (const route of config.roles[role] ?? []) {
      const model = typeof route.model === 'string' ? route.model.trim() : ''
      if (model === '') continue
      const provider = typeof route.provider === 'string' ? route.provider.trim() : ''
      const label = provider === '' ? model : `${provider}/${model}`
      if (seen.has(label)) continue
      seen.add(label)
      out.push(label.slice(0, 120))
      if (out.length >= 64) return out
    }
  }
  return out
}

/**
 * Approximate global busy snapshot (C1): route labels other live runs
 * configured, oldest run first. Run-level only — exact in-flight sub-call
 * counts are invisible host-side (A16), so this never claims semaphore
 * precision; the script only deprioritizes, never removes, flagged routes.
 */
export function snapshotBusyRoutes(state: ActiveState): string[] {
  const infos = [...state.active.values()].sort((left, right) => left.startedAtMs - right.startedAtMs)
  const out: string[] = []
  const seen = new Set<string>()
  for (const info of infos) {
    for (const label of info.routes ?? []) {
      if (typeof label !== 'string') continue
      const trimmed = label.trim().slice(0, 120)
      if (trimmed === '' || seen.has(trimmed)) continue
      seen.add(trimmed)
      out.push(trimmed)
      if (out.length >= 64) return out
    }
  }
  return out
}

/** `run <id> (running 14m38s)` — the detail a refusal has to carry to be actionable. */
function describeHolder(info: ActiveRunInfo, now: number): string {
  return `run ${info.runId} (running ${formatElapsed(now - info.startedAtMs)})`
}

/** Short label used in thrown messages and rendered failures. */
export function workflowLabel(config: ResolvedConfig): string {
  return config.toolName
}

/**
 * Rebuild a child's task-declared write paths from its phase header (B2 host
 * leg). Phase headers number tasks in plan order in both languages
 * (`任务 n · …` / `Task n · …`), and the caller-plan array is that order.
 * Unknown phases and planner-built (null) plans yield no paths — those
 * children keep the old budget-only rule, never a false alive.
 */
export function writesPathsForPhase(tasks: NormalizedTask[] | null, phase: string): string[] {
  if (tasks === null) return []
  const match = /(?:任务|Task)\s*(\d+)/.exec(phase)
  if (match === null) return []
  const paths = tasks[Number(match[1]) - 1]?.writesPaths
  return Array.isArray(paths) ? paths.filter((entry): entry is string => typeof entry === 'string') : []
}

/** Inputs the plugin disposer can offer about how it was reached. */
export interface DisposalContext {
  logger?: WorkflowLogger
  /** Stack of the disposer call, used for attribution (t45, P0-1). */
  callSite?: string
  /** Bounded drain performed before anything is cancelled. */
  drain?: Partial<UnloadDrainPolicy>
  /**
   * How many child calls are still open. Defaults to the guardians registered
   * for `state` (`openRunGuardianChildren`); a test seam, never a switch.
   */
  openChildren?: (state: ActiveState) => number
  /** The wait between two probes. Defaults to a real, `unref`ed timer. */
  sleep?: (ms: number) => Promise<void>
}

/**
 * How long an unload lets work already in flight finish before it cancels.
 *
 * The disposer used to cancel every live run on its first line, so an in-process
 * reload — a settings toggle, an upgrade — threw away a ten-minute child call
 * that was about to report. Now the disposer first closes the door (no new run
 * is admitted), then waits while any child call is still open, bounded by
 * `maxMs`. A child that settles inside the window is settled for real: its
 * result is in the session before the run is cut. Whatever is still open when
 * the window closes is cancelled and named in the dispose record, so "the unload
 * waited" and "the unload waited and killed it anyway" never look the same.
 *
 * `maxMs <= 0` disables the window (the old behaviour). A shutdown signal always
 * skips it: `kill -9` cannot be saved, and a SIGTERM'd process gains nothing from
 * holding its own exit open for a child the supervisor already killed.
 */
export interface UnloadDrainPolicy {
  /** Hard ceiling on the window, in milliseconds. */
  maxMs: number
  /** How long with no open child before the drain believes it is done. */
  quietMs: number
  /** How often the open-child count is re-read. */
  stepMs: number
}

/** The drain's outcome for one unload, as recorded and as logged. */
interface DrainOutcome extends DisposeDrain {
  /** False when the drain never engaged (nothing in flight, or skipped). */
  engaged: boolean
}

/** Notice text for a session whose run was cut by an unload. */
function unloadNoticeText(record: DisposeRecord, interrupted: number): string {
  const runs = interrupted === 1 ? '1 workflow run' : `${interrupted} workflow runs`
  // Two facts, both observed rather than guessed: how many runs are being cut, and
  // whether the process received a shutdown signal (empty for an in-process
  // unload, where the host does not disclose who asked for it).
  const cause = record.signals.length > 0
    ? `Cause: the process is shutting down (${record.signals.join(', ')}), so this is not a deadline, not a manual stop and not a plugin setting.`
    : 'Cause: the plugin was unloaded inside a running process (a settings toggle, a reload or an upgrade);'
      + ' the host does not disclose which, and the disposal call path is recorded in this session for whoever asks.'
  // A drain that engaged is part of what happened, so it is part of what the user
  // is told: "we waited, and here is what still had to be cut" is a different
  // situation from "we cut it immediately", and the difference is the only thing
  // that explains why the unload took a few seconds.
  const drained = record.drain === undefined
    ? ''
    : ` Before cancelling, it waited ${formatElapsed(record.drain.waitedMs)} for ${record.drain.openAtStart} `
      + `${countOf(record.drain.openAtStart, 'subagent call')} in flight (${record.drain.openAtEnd} ${record.drain.openAtEnd === 1 ? 'was' : 'were'} still open when the window closed`
      + (record.drain.runsSettled === 0 ? '' : `, and ${countOf(record.drain.runsSettled, 'run')} finished inside it`)
      + ').'
  return [
    `[dsh-workflow] The plugin was unloaded while this session had ${runs} in flight, so that work was cancelled.`,
    cause,
    drained,
    'This notice is written once, at unload time. Messages sent until the plugin is enabled again are answered',
    'directly and are no longer forced through the mandatory workflow.',
  ].filter(line => line !== '').join(' ')
}

/** Timer the drain sleeps on, unless a test injects its own. `unref`ed: a window must not hold a process open. */
function defaultDrainSleep(ms: number): Promise<void> {
  return new Promise(resolve => {
    const timer = setTimeout(resolve, ms)
    timer.unref?.()
  })
}

/** One duration from the drain policy, floored and never `NaN`. */
function drainMs(value: number | undefined, fallback: number, min: number): number {
  const parsed = typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : fallback
  return Math.max(min, parsed)
}

/** Resolve the policy an unload actually runs with: every field bounded, nothing unbounded. */
function drainPolicyOf(overrides: Partial<UnloadDrainPolicy> | undefined): UnloadDrainPolicy {
  return {
    maxMs: drainMs(overrides?.maxMs, FIXED_UNLOAD_DRAIN_MS, 0),
    quietMs: drainMs(overrides?.quietMs, FIXED_UNLOAD_DRAIN_QUIET_MS, 0),
    stepMs: drainMs(overrides?.stepMs, FIXED_UNLOAD_DRAIN_STEP_MS, 25),
  }
}

/**
 * Wait, bounded, for the child calls already in flight to settle.
 *
 * The loop is counted in steps rather than measured against a wall clock, so the
 * ceiling holds even when a caller-supplied sleep returns early: `maxMs / stepMs`
 * is the hard iteration bound. It stops on whichever comes first —
 *
 * - **Quiet.** No open child for `quietMs`. The quiet window exists because one
 *   `agent-end` is not the end of a run: the engine starts the next child a
 *   moment later, so a drain that returned the instant the count hit zero would
 *   cancel a run in the gap between the planner and its workers.
 * - **Ceiling.** `maxMs` elapsed. `deadlineHit` is then true and the work still
 *   open is what the unload cancels.
 * - **Nothing left to save.** No run is live any more, so the window closes
 *   early instead of waiting out the quiet period for a plugin with nothing in it.
 *
 * A throwing probe or sleep ends the window instead of escaping the disposer.
 */
async function drainInFlightChildren(
  state: ActiveState,
  runsAtStart: number,
  policy: UnloadDrainPolicy,
  probe: (state: ActiveState) => number,
  sleep: (ms: number) => Promise<void>,
  logger: WorkflowLogger,
): Promise<DrainOutcome> {
  const idle: DrainOutcome = { engaged: false, waitedMs: 0, openAtStart: 0, openAtEnd: 0, runsSettled: 0, deadlineHit: false }
  if (policy.maxMs <= 0) return idle
  let openAtStart = 0
  try {
    openAtStart = probe(state)
  } catch {
    return idle
  }
  if (openAtStart <= 0) return idle

  const startedAt = Date.now()
  const maxSteps = Math.max(1, Math.ceil(policy.maxMs / policy.stepMs))
  const quietSteps = Math.max(1, Math.ceil(policy.quietMs / policy.stepMs))
  logger.info?.(
    `dsh-workflow: unloading with ${openAtStart} subagent call(s) in flight; ` +
    `waiting up to ${formatElapsed(policy.maxMs)} for them to settle before cancelling`,
  )
  let open = openAtStart
  let quiet = 0
  let steps = 0
  while (steps < maxSteps) {
    try {
      await sleep(policy.stepMs)
    } catch {
      break
    }
    steps += 1
    try {
      open = probe(state)
    } catch {
      break
    }
    if (open > 0) {
      quiet = 0
      continue
    }
    if (state.runs.size === 0) break
    quiet += 1
    if (quiet >= quietSteps) break
  }
  return {
    engaged: true,
    waitedMs: Math.max(0, Date.now() - startedAt),
    openAtStart,
    openAtEnd: open,
    runsSettled: Math.max(0, runsAtStart - state.runs.size),
    deadlineHit: open > 0,
  }
}

/**
 * Cancel every live run; called from the plugin disposer.
 *
 * Two obligations that t41 showed were missing (t45, P0):
 *
 * 1. **Be observable.** Before anything is aborted this writes one
 *    `plugin:dsh-workflow/dispose` record per affected session (time, uptime,
 *    shutdown signals, trigger class, redacted call site, run count and per-run
 *    elapsed) and one diagnostics line, so "who unloaded the plugin" is answerable
 *    from the log.
 * 2. **Say what it broke, once.** A session whose run is interrupted gets one
 *    user-visible notice; an *idle* unload — what a user does on purpose when
 *    disabling the plugin from the settings surface — stays silent, because a
 *    direct answer is the expected behaviour there and a per-message banner
 *    would be noise.
 *
 * 3. **Give in-flight work a bounded window first.** The disposer used to cancel
 *    on its first line, which is what threw away a long child call on an
 *    in-process reload. Now nothing is cancelled until the children already
 *    running have settled or the window closes (see {@link UnloadDrainPolicy}),
 *    and the record says which of the two happened.
 *
 * Every write is contained: this runs inside a disposer, where the session
 * service may already be gone, and a refused record must never stop the
 * cancellation that follows it.
 */
export async function disposeActiveState(
  state: ActiveState,
  context: DisposalContext = {},
): Promise<DisposeRecord> {
  const logger: WorkflowLogger = context.logger ?? { warn: () => {} }
  const now = Date.now()
  state.disposed = true
  state.unloadedAt = now

  const runs = [...state.runs]
  // The pairing is kept because the drain can settle a run mid-disposal: after it,
  // liveness is a question about the *run*, not about the info snapshot taken here.
  const entries = runs
    .map(run => ({ run, info: state.active.get(run) }))
    .filter((entry): entry is { run: WorkflowRun, info: ActiveRunInfo } => entry.info !== undefined)
  const infos = entries.map(entry => entry.info)
  const record: DisposeRecord = {
    v: 1,
    at: new Date(now).toISOString(),
    uptimeMs: Math.max(0, now - state.createdAt),
    signals: [...state.signals ?? []],
    trigger: classifyDisposeTrigger(context.callSite ?? '', state.signals ?? []),
    callSite: callSiteFrames(context.callSite),
    activeRuns: runs.length,
    pending: state.pending,
    runs: infos
      .map((info): DisposeRunInfo => ({
        runId: info.runId,
        // Only a real session id is worth recording: the placeholder used by the
        // cap would read like an identity that exists.
        ...info.sessionId === UNKNOWN_SESSION ? {} : { sessionId: info.sessionId },
        startedAtMs: info.startedAtMs,
        elapsedMs: Math.max(0, now - info.startedAtMs),
      }))
      .sort((left, right) => left.startedAtMs - right.startedAtMs)
      .slice(0, 32),
    notices: 0,
  }

  // Bounded drain, before anything is written and before anything is aborted.
  //
  // Order matters twice over. It has to precede the abort or there is nothing
  // left to save, and it has to precede the notice because the notice's whole
  // claim is "this work was cut" — a run that finished inside the window was not
  // cut, and naming it as interrupted would be a lie the next reader cannot
  // check. A shutdown signal skips the window: the process is leaving, so the
  // only thing a wait could do is delay the exit.
  const drain = record.signals.length > 0
    ? { engaged: false, waitedMs: 0, openAtStart: 0, openAtEnd: 0, runsSettled: 0, deadlineHit: false }
    : await drainInFlightChildren(
        state,
        runs.length,
        drainPolicyOf(context.drain),
        context.openChildren ?? openRunGuardianChildren,
        context.sleep ?? defaultDrainSleep,
        logger,
      )
  if (drain.engaged) {
    record.drain = {
      waitedMs: drain.waitedMs,
      openAtStart: drain.openAtStart,
      openAtEnd: drain.openAtEnd,
      runsSettled: drain.runsSettled,
      deadlineHit: drain.deadlineHit,
    }
  }

  // What is still live once the window closed. Only these runs are cancelled, and
  // only their sessions are told that work was interrupted.
  const remaining = [...state.runs]
  const liveRuns = new Set(remaining)

  // One record and at most one notice per affected session, written *before* the
  // abort: afterwards every session is racing its own turn teardown.
  const bySession = new Map<string, { session?: Session; interrupted: number }>()
  for (const entry of entries) {
    const bucket = bySession.get(entry.info.sessionId)
      ?? { ...entry.info.session === undefined ? {} : { session: entry.info.session }, interrupted: 0 }
    // A drained run still gets its session a record — the unload happened and the
    // record says what it did — but it counts nothing as interrupted.
    if (liveRuns.has(entry.run)) bucket.interrupted += 1
    bySession.set(entry.info.sessionId, bucket)
  }
  if (bySession.size === 0) {
    // Idle unload: nothing was damaged, so nothing is written into any session.
    // A user who disables the plugin on purpose gets a direct answer, silently —
    // a per-message banner there would be noise, and there is no run to explain.
    logger.info?.(
      `dsh-workflow: disposed with no active run (trigger=${record.trigger}, uptime=${formatElapsed(record.uptimeMs)})`,
    )
  } else {
    const interrupted = remaining.length
    logger.warn(
      `dsh-workflow: disposing with ${record.activeRuns} active and ${record.pending} starting run(s) ` +
      `(trigger=${record.trigger}, uptime=${formatElapsed(record.uptimeMs)}, sessions=${bySession.size})` +
      (drain.engaged
        ? `; waited ${formatElapsed(drain.waitedMs)} for ${drain.openAtStart} in-flight subagent call(s) `
          + `(${drain.openAtEnd} still open, ${drain.runsSettled} run(s) settled inside the window)`
        : '') +
      (interrupted === 0
        ? '; nothing is left to cancel'
        : '; the remaining runs are cancelled and each affected session receives one interruption notice'),
    )
    let notices = 0
    for (const [sessionId, entry] of bySession) {
      const scoped: DisposeRecord = {
        ...record,
        runs: record.runs.filter(run => run.sessionId === sessionId),
        notices: 0,
      }
      if (entry.interrupted === 0) {
        // Every run this session had settled inside the window: no damage, so no
        // banner, but the unload itself is still recorded on the session.
        recordDispose(entry.session, scoped, logger)
        continue
      }
      const wrote = appendUnloadNotice(entry.session, unloadNoticeText(scoped, entry.interrupted), logger)
      if (wrote) notices += 1
      recordDispose(entry.session, { ...scoped, notices: wrote ? 1 : 0 }, logger)
    }
    record.notices = notices
  }

  // One terminal checkpoint per live run, written *before* the abort for the same
  // reason the notice is: after the abort the run is gone and the file would have
  // nothing true left to describe. The recorder bounds this itself (one small
  // atomic file per run, a fixed timeout), and a refusal is a warning line — an
  // unwritable disk must never be able to stop an unload.
  try {
    const described = await unloadCheckpointRecorders(state, 'the plugin was unloaded while the run was in flight', logger)
    if (described > 0) {
      logger.info?.(`dsh-workflow: wrote ${described} unload checkpoint(s) before cancelling ${runs.length} run(s)`)
    }
  } catch (error) {
    logger.warn(`checkpoint unload hook failed: ${redactError(error)}`)
  }

  state.controller.abort('dsh-workflow plugin unloaded')
  // Background runs are cancelled by the same abort; closing the registry here
  // means no run number outlives the instance and a query waiting on a live
  // run is released instead of hanging on work that no longer has an owner.
  state.background.shutdown()
  state.runs.clear()
  state.active.clear()
  state.starting.clear()
  await Promise.allSettled(remaining.map(async run => {
    try {
      run.cancel('dsh-workflow plugin unloaded')
    } catch (error) {
      logger.warn(`run cancel failed during unload: ${redactError(error)}`)
    }
    await run.dispose()
  }))
  // Guardians own one `unref()`ed interval each while their run is live; they
  // are disposed with the runs above so no supervision outlives the unload.
  try {
    const guardians = unloadRunGuardians(state)
    if (guardians > 0) {
      logger.info?.(`dsh-workflow: disposed ${guardians} workflow guardian(s) during unload`)
    }
  } catch (error) {
    logger.warn(`guardian unload failed: ${redactError(error)}`)
  }
  return record
}

/** A combined signal plus the hook that releases its listeners. */
export interface CombinedSignal {
  signal: AbortSignal
  dispose: () => void
}

/**
 * Combine signals without depending on `AbortSignal.any` availability.
 *
 * The manual path registers one listener per source, so it also returns a
 * disposer: a long-lived plugin controller would otherwise accumulate a listener
 * per run and eventually trip the EventEmitter warning.
 */
export function anySignal(signals: AbortSignal[]): CombinedSignal {
  const anyFn = (AbortSignal as unknown as { any?: (values: AbortSignal[]) => AbortSignal }).any
  if (typeof anyFn === 'function') return { signal: anyFn(signals), dispose: () => {} }
  const controller = new AbortController()
  const abort = (): void => controller.abort()
  const bound: AbortSignal[] = []
  for (const signal of signals) {
    if (signal.aborted) {
      abort()
      break
    }
    signal.addEventListener('abort', abort, { once: true })
    bound.push(signal)
  }
  return {
    signal: controller.signal,
    dispose: () => {
      for (const signal of bound) signal.removeEventListener('abort', abort)
    },
  }
}

/** Inputs for one workflow run. */
export interface RunWorkflowOptions {
  ctx: Context
  config: ResolvedConfig
  state: ActiveState
  logger: WorkflowLogger
  /** Agent that owns the run; it is the engine's parent and result surface. */
  agent: Agent
  /** Fully composed objective (already redacted by the caller). */
  objective: string
  /** Optional caller-supplied plan. */
  callerTasks?: NormalizedTask[]
  /**
   * Compiled earlier rounds of this session (v0.5), produced by
   * `src/carryover.ts`. Absent/empty on a first round, which keeps the request
   * payload identical to the pre-0.5 one.
   */
  carryover?: string
  /** Extra cancellation sources (the tool's exec signal, or the gate's own). */
  signals?: AbortSignal[]
  /**
   * W-P2-1: with no deadline armed (`timeoutMs: 0`), how long the run waits for
   * the engine to settle after a caller abort before returning its own
   * cancelled report. Default {@link DEFAULT_CANCEL_SETTLE_MS}; tests set a
   * small value to keep the suite fast. Never used when a deadline is armed —
   * the deadline itself is the bound there.
   */
  cancelSettleMs?: number
  /**
   * The conversation this run may be steered from (L2), or absent for no channel.
   *
   * A mid-run demand (`dsh_steer`) is resolved by session id, so the caller — the
   * one place that knows which conversation the tool call happened in — names it
   * here. The run then owns the whole channel: it mints the token (the request
   * payload budgets the boundary calls from it), registers the queue just before
   * the engine is asked to start, and closes it in `finally`.
   *
   * Absent means **no channel at all**: no queue, no `replan` token, no boundary
   * call, and a request payload byte-identical to the pre-L2 one. Every existing
   * caller and every spec that does not ask for a channel therefore keeps its old
   * shape, which is what makes the switch testable at all.
   */
  steering?: { sessionId: string }
  /**
   * The captain's three sheets (round-071), compiled and bounded by
   * `src/captain-memory.ts`. The planner and the boundary planner read it as
   * context; absent/empty on a first round, which keeps the request payload
   * byte-identical to the pre-memory one.
   */
  captainBrief?: string
  /**
   * Filesystem access for the broken-run resume scan (see
   * `findResumableCheckpoint` in `src/checkpoint/wiring.ts`). Absent in
   * production: the real checkpoint directory is scanned. Tests pass an empty
   * stub or a scratch directory, so a suite with fake timers — or a shared
   * home directory full of other sessions' checkpoints — never pays for or
   * sees the real folder.
   */
  resumeLister?: import('./checkpoint/wiring.js').CheckpointLister | 'skip'
  /**
   * How non-timeout failures leave this function: the tool contract throws so a
   * caller sees an error, while the gate converts every failure into an explicit
   * failure report that it can show the user.
   */
  failureMode?: 'throw' | 'report'
}

/** Outcome of one run attempt: a validated report, or an explicit failure report. */
export interface RunOutcome {
  report: WorkflowReport
  /** True when the run produced a validated `completed`/`partial` report. */
  ok: boolean
  /** Failure cause for logs and record keeping, when `ok` is false. */
  cause?: string
  /**
   * The relay-ready delivery view for whatever this outcome carries: the human
   * conclusion first, the machine ledger only when the live `showDiagnostics`
   * switch asks for it.
   *
   * Composed here rather than in each caller because *every* exit of
   * {@link runWorkflow} — a validated report, a kept cancellation, a deadline or
   * an engine error — hands the same thing to a relay turn, and a caller that
   * forgot to compose it would deliver the raw report with no plain-language
   * conclusion. The caller still decides *whether* to send it; this only makes
   * the human-first text exist on every path.
   */
  delivery?: DeliveryView
}

/**
 * Start one workflow run and resolve with a report. Throws only for conditions
 * the caller can classify (busy/unavailable); engine failures become an explicit
 * failure report so that no caller can silently answer without the workflow.
 */
/** Read the session attached to an agent, when the runtime exposes one. */
function sessionOfAgent(agent: Agent): Session | undefined {
  try {
    return (agent as unknown as { session?: Session }).session
  } catch {
    return undefined
  }
}

/**
 * Copy language for every user-visible progress string (Issue #22, P1-3).
 *
 * Read from the Host's own settings projection, never guessed: the DSH locale
 * plugin owns the `locale` namespace and stores the selection in its `preference`
 * field (`@deepseek-ai/dsh-client-locale/lib/index.js:4-14`), and this plugin
 * already reads the same projection for its settings page (`src/settings.ts`).
 * An absent stored preference is covered by the browser's authenticated locale sync;
 * before that arrives, DSH's shipped locale fallback is English.
 * @param ctx - plugin context.
 * @returns the language the panel should render in.
 */
export function progressNamingLanguage(ctx: Context): NamingLanguage {
  try {
    const get = (ctx as unknown as { get?: unknown }).get
    if (typeof get !== 'function') return getSyncedWebUiLanguage() ?? 'zh'
    const settings = (get as (key: string) => unknown).call(ctx, 'settings') as
      { describe?: (options?: { redactSecrets?: boolean }) => { ns?: unknown, value?: unknown }[] } | undefined
    if (settings === undefined || typeof settings.describe !== 'function') return getSyncedWebUiLanguage() ?? 'zh'
    const fromSettings = namingLanguageFromSettings(settings.describe({ redactSecrets: true }))
    return getSyncedWebUiLanguage() ?? fromSettings
  } catch {
    return getSyncedWebUiLanguage() ?? 'zh'
  }
}

/**
 * Parse one plan-announcement log line into the tasks it carries.
 *
 * The guest script has `log` and no record channel, so the plan it finalized travels
 * as {@link PLAN_ANNOUNCE_MARKER} followed by a JSON array of `{ id, phase }`. The
 * whole line is the unit of trust: a line that does not parse, that is not an array,
 * or that holds an entry which is not a string id plus a string phase yields nothing.
 * A half-read plan would put tasks on the panel that the run never had, which is worse
 * than a plan the panel learns late from the calls themselves.
 * @param line - one `workflow/log` message.
 * @returns the announced tasks (bounded), or `undefined` when the line is not a complete announcement.
 */
export function parsePlanAnnounce(line: string): ProgressPlanAnnounceTask[] | undefined {
  if (!line.startsWith(PLAN_ANNOUNCE_MARKER)) return undefined
  const payload = line.slice(PLAN_ANNOUNCE_MARKER.length).trim()
  if (payload === '') return undefined
  let parsed: unknown
  try {
    parsed = JSON.parse(payload)
  } catch {
    return undefined
  }
  if (!Array.isArray(parsed)) return undefined
  const tasks: ProgressPlanAnnounceTask[] = []
  for (const entry of parsed as unknown[]) {
    if (entry === null || typeof entry !== 'object') return undefined
    const { id, phase } = entry as { id?: unknown, phase?: unknown }
    if (typeof id !== 'string' || typeof phase !== 'string') return undefined
    tasks.push({ id, phase })
  }
  return boundPlanAnnounceTasks(tasks)
}

/**
 * Repair the parts of a stopped run's value that the report format insists on.
 *
 * Two shapes are legal in a report but not guaranteed when the engine was stopped
 * mid-flight: every task needs at least one attempt row (and sequential numbers from
 * 1), and every `failed` task must appear exactly once in `incomplete` with a
 * non-empty reason. Repairing the shape keeps the report — and with it the verified
 * work — instead of throwing the whole run away; nothing is invented about what a
 * child did, because a never-started task becomes `attempt: 1` with
 * `execution: null` and a `not started` reason, and its id is returned so the caller
 * can label it.
 * @param value - the engine's value, still untrusted.
 * @returns the value to validate, plus the ids of tasks that never started.
 */
function repairStoppedShape(value: unknown): { value: unknown, notStarted: string[] } {
  if (typeof value !== 'object' || value === null) return { value, notStarted: [] }
  const root = value as { tasks?: unknown, incomplete?: unknown }
  if (!Array.isArray(root.tasks)) return { value, notStarted: [] }
  const notStarted: string[] = []
  const tasks = root.tasks.map(item => {
    if (typeof item !== 'object' || item === null) return item
    const attempts = (item as { attempts?: unknown }).attempts
    if (Array.isArray(attempts) && attempts.length > 0) return item
    const id = String((item as { id?: unknown }).id ?? '')
    if (id !== '') notStarted.push(id)
    return {
      ...item as object,
      attempts: [{
        attempt: 1,
        execution: null,
        verification: null,
        passed: false,
        error: 'not started: the run was stopped before this task began',
      }],
    }
  })
  const incomplete: unknown[] = Array.isArray(root.incomplete) ? [...root.incomplete] : []
  for (const item of tasks) {
    if (typeof item !== 'object' || item === null) continue
    const reportTask = item as { id?: unknown, status?: unknown, error?: unknown }
    // A blocked task is accounted for the same way: "did not run" still needs one
    // reason row, and a stopped run must not lose it.
    if (reportTask.status !== 'failed' && reportTask.status !== 'blocked') continue
    const id = String(reportTask.id ?? '')
    if (id === '') continue
    const listed = incomplete.some(entry => {
      if (typeof entry !== 'object' || entry === null) return false
      const row = entry as { taskId?: unknown, reason?: unknown }
      return String(row.taskId ?? '') === id && typeof row.reason === 'string' && row.reason !== ''
    })
    if (listed) continue
    const error = typeof reportTask.error === 'string' && reportTask.error !== '' ? reportTask.error : ''
    incomplete.push({
      taskId: id,
      reason: error === '' ? 'the run was stopped before this task produced a result' : error,
      category: 'cancelled' as FailureCategory,
    })
  }
  return { value: { ...value as object, tasks, incomplete }, notStarted }
}

export function keepCancelledWork(
  value: unknown,
  objective: string,
  config: ResolvedConfig,
  phase: string,
  message: string,
): WorkflowReport | undefined {
  if (value === undefined || value === null) return undefined
  let kept: WorkflowReport
  let notStarted: string[] = []
  try {
    // A stopped value is repaired to the report's required shape, and the ids of
    // tasks that never started are remembered so they can be labelled below.
    const repaired = repairStoppedShape(value)
    notStarted = repaired.notStarted
    kept = assertWorkflowReport(repaired.value, objective, config)
  } catch {
    // A half-written value is not evidence: report the stop instead of guessing.
    return undefined
  }
  const tasks = kept.tasks.map(reportTask => {
    if (reportTask.status === 'verified') return reportTask
    // `blocked` survives the settlement unchanged (thin design §3): the upstream
    // task still did not verify, so rewriting it as `failed` would report "did the
    // work and fell short" for a task that never ran. Only its wording is fixed up
    // when the engine stopped before it could record a reason.
    if (reportTask.status === 'blocked') {
      return reportTask.error === undefined || reportTask.error === ''
        ? { ...reportTask, error: 'blocked: an upstream task did not verify, so this task did not run' }
        : reportTask
    }
    const started = !notStarted.includes(reportTask.id)
    const reason = started
      ? 'interrupted: the run was stopped before this task produced a verified result'
      : 'not started: the run was stopped before this task began'
    const existing = reportTask.error ?? ''
    return {
      ...reportTask,
      status: 'failed' as const,
      // A task that never started still needs one attempt row: the report format
      // requires it, and `attempt: 0` is already the "no child call happened"
      // marker this codebase uses in the route trail (`RouteTrailEntry`).
      attempts: reportTask.attempts,
      error: existing === '' ? reason : `${existing} (${reason})`,
    }
  })
  const unfinished = tasks.filter(reportTask => reportTask.status !== 'verified')
  // Each unfinished task is named exactly once (the report format enforces it), so a
  // row the engine already carried is kept rather than duplicated.
  const listed = new Set(kept.incomplete.map(item => item.taskId))
  const incomplete: IncompleteItem[] = [
    ...kept.incomplete,
    ...unfinished.filter(reportTask => !listed.has(reportTask.id)).map(reportTask => ({
      taskId: reportTask.id,
      reason: reportTask.error === undefined || reportTask.error === '' ? 'the run was stopped before this task finished' : reportTask.error,
      category: 'cancelled' as FailureCategory,
    })),
  ]
  return redactDeep({
    ...kept,
    // Never `completed`: a stopped run is a stop, however much of it finished.
    // `partial` is the only status the report format allows beside a verified task
    // ("failed cannot contain a verified task"), so it is what a stop with kept work
    // reports; a stop with nothing verified stays `failed`.
    status: tasks.some(reportTask => reportTask.status === 'verified') ? 'partial' : 'failed',
    tasks,
    incomplete: incomplete.length > 0
      ? incomplete
      : [{ taskId: 'workflow', reason: message, category: 'cancelled' as FailureCategory }],
    errors: [...kept.errors, { phase, message, category: 'cancelled' as FailureCategory }],
  })
}

/**
 * Refuse admission when a run cap is already reached.
 *
 * Extracted so the tool can make the same refusal *synchronously*, before it
 * mints a run number: background mode returns before `runWorkflow` reaches its
 * first await, and a run number that was never admitted would be a promise the
 * plugin cannot keep. `runWorkflow` still checks again on its own path, because
 * a hand-built caller may reach it directly.
 * @param state - lifetime state holding the live runs.
 * @param config - resolved configuration, used for the message label.
 * @param agent - the agent whose session the per-session cap counts.
 */
export function assertRunCapacity(state: ActiveState, config: ResolvedConfig, agent: Agent): void {
  const sessionId = sessionIdOf(agent)
  const sessionActive = activeCountOfSession(state, sessionId)
  if (sessionActive >= FIXED_MAX_ACTIVE_RUNS) {
    const now = Date.now()
    const holders = runsOfSession(state, sessionId).map(info => describeHolder(info, now))
    throw new Error(
      workflowLabel(config) + ' already has ' + sessionActive + ' active run(s) in this session; ' +
      'maxActiveRuns is ' + FIXED_MAX_ACTIVE_RUNS + ' per session' +
      (holders.length === 0 ? '' : ' (holding: ' + holders.slice(0, 3).join(', ') + ')'),
    )
  }
  const totalActive = state.runs.size + state.pending
  if (totalActive >= FIXED_MAX_ACTIVE_RUNS_TOTAL) {
    const now = Date.now()
    const holders: string[] = []
    const seen = new Set<string>()
    for (const info of [...state.active.values()].sort((left, right) => left.startedAtMs - right.startedAtMs)) {
      if (seen.has(info.sessionId)) continue
      seen.add(info.sessionId)
      const count = runsOfSession(state, info.sessionId).length
      holders.push('session ' + info.sessionId + ' (' + count + ' run(s), oldest ' + formatElapsed(now - info.startedAtMs) + ')')
    }
    throw new Error(
      workflowLabel(config) + ' already has ' + totalActive + ' active run(s) across ' +
      (seen.size || 'several') + ' session(s); ' +
      'maxActiveRunsTotal is ' + FIXED_MAX_ACTIVE_RUNS_TOTAL +
      (holders.length === 0 ? '' : ' (holding: ' + holders.slice(0, 3).join(', ') + ')'),
    )
  }
}

/**
 * W-P2-1: how long a run with no deadline armed (timeoutMs = 0) waits for the
 * engine to settle after a caller abort. The abort listener has already asked
 * the engine to cancel; if the engine honours it, the normal cancelled branch
 * keeps whatever finished. A hung engine must not hang the caller with it, so
 * past this window the run returns its own cancelled report. Tests override
 * the window through {@link RunWorkflowOptions.cancelSettleMs}.
 */
export const DEFAULT_CANCEL_SETTLE_MS = 15_000

export async function runWorkflow(options: RunWorkflowOptions): Promise<RunOutcome> {
  const { ctx, config, state, logger, agent, objective } = options
  if (state.disposed) throw new Error(`${workflowLabel(config)} is unavailable: plugin has been unloaded`)
  const callerTasks = options.callerTasks
  const mode = options.failureMode ?? 'throw'
  // C1 cross-run hint: snapshot which route labels other live runs configured
  // (approximate, run-level only — see snapshotBusyRoutes/A16). Taken before
  // admission so the snapshot never includes this run itself; omitted from the
  // payload when empty so a solitary run stays byte-identical to before.
  const busyHint = snapshotBusyRoutes(state)
  // L1 inheritance (Q2, v0.13): a task-level "what is already done" summary with its
  // own 8K budget, compiled from the same session the conversation digest reads. It
  // is computed here rather than by each caller so every entry point — the tool, the
  // gate, a loop round — inherits identically, and so a steering round never redoes
  // work the previous round verified.
  // Two independent caps (t41, P1-3): the per-session one is what a user can
  // reason about ("this conversation already runs two workflows"), and the
  // process-wide one only exists so a fleet of sessions cannot unbounded the
  // child-agent count. Before t45 there was a single process-wide cap, and two
  // long runs in one workspace starved every other workspace: four refusals in
  // three different sessions, all with "already has 2 active run(s)".
  const sessionId = sessionIdOf(agent)
  assertRunCapacity(state, config, agent)
  // Broken-run resume: before admitting anything, ask the checkpoint
  // directory whether a previous run left unfinished work. `resume` never
  // means engine-level resume (the engine journals nothing) — it means the
  // seed of the interrupted run travels as this run's carry-over context, so
  // the planner sees what was done and which task ids are still open. A
  // missing directory, a torn file, a `completed`/`wait` file, or an explicit
  // caller `carryover` all mean "start fresh": nothing throws, nothing blocks.
  //
  // The scan is real filesystem IO (readdir + stat + read per candidate) under
  // a 2 s budget (a slow scan answers "start fresh" instead of holding startup
  // open). It is also skipped whenever the answer cannot change the run: an
  // explicit caller `carryover` already names the context, a run that can name
  // no session id starts fresh by construction, and a caller-passed
  // `resumeLister: 'skip'` (the fake-timer seam — fake timers cannot advance
  // past an in-flight fs syscall) skips the filesystem entirely.
  const callerSeed = options.carryover !== undefined && options.carryover.trim() !== '' ? options.carryover : undefined
  // The recorder below writes the session id into each checkpoint, so the
  // scan can stay inside this chat: an "unknown session" run (no session on
  // the agent) must never inherit a stranger's crash — it starts fresh by
  // construction, with no directory scan at all. An explicit caller
  // `carryover` already names the context, so it also skips the scan.
  const resumed = callerSeed !== undefined || sessionIdOf(agent) === 'unknown-session' || options.resumeLister === 'skip'
    ? undefined
    : await findResumableCheckpoint({
      logger,
      sessionId: sessionIdOf(agent),
      // Test seam: suites on a shared home directory pass a stub lister or a
      // scratch dir instead of the real checkpoint folder.
      ...options.resumeLister === undefined ? {} : { lister: options.resumeLister },
    })
  // Precedence (caller context wins, then the resume seed, then nothing) lives in
  // `resumeCarryover`, where it is unit-tested; this call site only supplies the
  // two inputs.
  const carryover = resumeCarryover(options.carryover, resumed)
  if (resumed !== undefined && carryover !== options.carryover) {
    logger.info?.(
      `dsh-workflow resume: continuing ${resumed.decision.runId} ` +
      `(${resumed.decision.unfinished.length} unfinished task(s): ${resumed.decision.unfinished.join(', ')})`,
    )
  }

  const inheritance = inheritanceForSession(sessionOfAgent(agent))
  // L2 live steering: the token exists before the request is built, because the
  // payload budgets one boundary call per wave visit from it. The queue the token
  // belongs to is registered later — immediately before the engine is asked to
  // start — so a run that never gets that far (a recorder or the guardian throws
  // while being created) leaves no channel behind for `dsh_steer` to queue into.
  // `replan` is the switch: off means every message is its own round, and that is
  // exactly "no channel".
  const steeringSession = options.steering !== undefined && config.replan
    ? options.steering.sessionId.trim()
    : ''
  const steeringToken = steeringSession === '' ? undefined : mintSteeringToken()
  // One read of the copy language: the request names the run and its phases with it,
  // and the plan announcement below spells its group headers with the same words.
  const namingLanguage = progressNamingLanguage(ctx)
  const request = buildWorkflowRequest(
    objective,
    callerTasks,
    config,
    namingLanguage,
    carryover,
    busyHint,
    inheritance,
    // L2: the token the boundary planner child quotes to pull queued demands.
    steeringToken,
    // Round-071: what the captain remembers about this user and this history.
    options.captainBrief,
    workflowEngineMaxTotalAgents(ctx),
    // P1-5: the shared subagent pool's ceiling for this tree, when the host
    // publishes one (undefined otherwise, which keeps the request byte-identical
    // to what it was before this key existed). Read once, here, so the script can
    // clamp its own width instead of meeting the ceiling as failed starts.
    subagentPoolCapacity(ctx, agent),
  )

  const timeoutController = new AbortController()
  let timedOut = false
  // t47: the deadline is a plugin-owned bound, not a hint to the engine. The
  // t46 acceptance round measured a run that was still working five minutes after a
  // 60 s deadline: the timer aborted the signal and asked the engine to cancel, and
  // the turn then waited for the engine to settle. This promise lets the caller stop
  // waiting, so a deadline always produces a report on time whether or not the
  // engine honours the abort.
  //
  // The deadline is user-configurable (0 = unlimited). Long deadlines are split
  // into legal timer slices so a value above Node's timer ceiling is still enforced.
  const deadlineMs = config.timeoutMs
  const deadlineArmed = deadlineMs > 0
  let hitDeadline: (() => void) | undefined
  const deadline = new Promise<'deadline'>(resolve => { hitDeadline = () => resolve('deadline') })
  const cancelDeadline = deadlineArmed
    ? armRunDeadline(deadlineMs, () => {
      timedOut = true
      timeoutController.abort()
      hitDeadline?.()
    })
    : undefined
  const combined = anySignal([state.controller.signal, timeoutController.signal, ...options.signals ?? []])
  const signal = combined.signal
  // W-P2-1: the caller's abort as a promise, so the post-start wait can race
  // the engine result against it even when no deadline is armed (the deadline
  // promise plays this role when one is). Same ordering rule as the startup
  // race below: when the deadline also fired, the deadline branch must win, so
  // a deadline is never misreported as a caller cancellation. The listener is
  // removed in the outer `finally` with the other abort wiring.
  let removeCallerAbort: (() => void) | undefined
  const callerCancelled = new Promise<'cancelled'>(resolve => {
    const onAbort = (): void => {
      if (!timedOut) resolve('cancelled')
    }
    if (signal.aborted) onAbort()
    else {
      signal.addEventListener('abort', onAbort, { once: true })
      removeCallerAbort = () => signal.removeEventListener('abort', onAbort)
    }
  })
  // The category tells a reader who failed: a deadline or a broken engine is
  // infrastructure (a retry may succeed), while a deliberate stop or a report
  // we could not validate is a configuration/runtime problem of ours (G-4).
  const categoryFor = (cause: string): FailureCategory => {
    if (cause === 'timeout' || cause === 'engine-error') return 'infrastructure'
    // A deliberate stop is neither a broken provider nor bad work: it is the
    // caller's decision, so it gets its own category instead of being filed as a
    // configuration fault nobody can fix (t14, F4).
    if (cause === 'cancelled' || cause === 'unloaded') return 'cancelled'
    return 'configuration'
  }
  /**
   * Translate the internal stop cause into the report's stop vocabulary.
   *
   * The strings here are the ones this function itself passes to `failure`/
   * `keepCancelledWork` (`unloaded`, `cancelled`, `timeout`, `engine-error`); a
   * cause outside them (a report that failed validation) is a configuration fault
   * of ours, not a stop a reader needs to have explained.
   */
  const stopCauseOf = (cause: string | undefined): StopCause | undefined =>
    cause === 'unloaded' ? 'unloaded'
      : cause === 'cancelled' ? 'caller'
        : cause === 'timeout' ? 'deadline'
          : cause === 'engine-error' ? 'engine'
            : undefined
  // The report this run will return, captured for the archive write in `finally`:
  // the round entry is written exactly once, from the authoritative verdict.
  let lastReport: WorkflowReport | undefined
  let lastCause: string | undefined
  /**
   * Reads the live guardian's settlement, once the guardian exists.
   *
   * A function slot rather than a direct reference because the guardian is created
   * below (it needs the resolved request and deadline), while the exits that settle
   * a report — including "the run never started" — reach this code first. `undefined`
   * means "no guard was watching yet", which is a fact and not an error.
   */
  let guardSettlement: (() => { findings: number, terminated: number, detail: GuardianReportFinding[] } | undefined) | undefined
  /**
   * Child calls still in flight, read from the checkpoint recorder once it exists.
   *
   * A slot for the same reason as `guardSettlement`: the recorder is created below,
   * and an exit before that has no in-flight children by definition.
   */
  let inFlightNow: () => number = () => 0
  /**
   * Relay handoff for one report (phase 1 of the output rework).
   *
   * Every exit below hands its report to a relay turn through this one composer,
   * so no path can deliver a bare machine report: the human conclusion is always
   * first, and the ledger follows only when the live `showDiagnostics` switch is
   * on (default off — a reader who never asked for routing bookkeeping never
   * sees it). Composition is pure text over an already-validated report, so it
   * costs no engine call and cannot change what the run did.
   */
  const deliver = (report: WorkflowReport): DeliveryView => {
    // The guard settlement and the in-flight child count are host facts: the report
    // carries them as data (`settle` below), and handing them to the composer is
    // what puts the fixed guard line and the "N child call(s) were still running"
    // clause in the answer itself.
    const guard = guardOf(report)
    // Same window as the guardian: a stop that arrives before the recorders exist
    // has no child calls to count, and reading the recorder then would be reading an
    // uninitialised binding rather than answering a question.
    const inFlight = inFlightNow()
    return deliverReport(report, {
      diagnostics: FIXED_SHOW_DIAGNOSTICS,
      // C-P2-1: the copy language was already read once per run for the panel
      // naming; the human block used to miss it and fall back to the shipped
      // zh default, so an en-locale host got a Chinese answer under an English
      // panel. Same value, same fallback semantics (zh when no preference).
      lang: namingLanguage,
      ...guard === undefined ? {} : { guard },
      ...inFlight === 0 ? {} : { inFlight },
    })
  }
  /**
   * Attach the two host-settled facts a report cannot know by itself: why the run
   * stopped (when it did) and what the liveness guard saw.
   *
   * Both are recorded as data, not only as prose, so any later renderer — this
   * run's delivery, the read-only report tool, a PTC call — reaches the same
   * wording (round 70: the unloaded cause used to survive only inside an error
   * message, and the guard's findings only inside the progress panel).
   */
  const settle = (report: WorkflowReport, cause?: string): WorkflowReport => {
    const stop = stopCauseOf(cause)
    // The guardian is created later in this function (the run needs a request and a
    // deadline first), and an exit before that — a stop that arrives before the run
    // exists — has nothing for a guard to have seen. So a report settled in that
    // window simply carries no guard record rather than reading an uninitialised one.
    const guard = guardSettlement?.()
    const guardianFindings = guard?.detail ?? []
    return {
      ...report,
      ...stop === undefined ? {} : { stop: { cause: stop } },
      // `guard` stays exactly the two numbers it has always been: the fixed tail
      // line and `guardOf` read that shape, and a report written by an older build
      // carries no more.
      ...guard === undefined ? {} : { guard: { findings: guard.findings, terminated: guard.terminated } },
      // Item 12: the findings themselves, as data. A run that only finished because
      // the guardian steered a stalled child now says so in the report instead of
      // only in the progress journal — while `status`, `errors` and every rendered
      // default line stay exactly what they were. Absent when nothing fired.
      ...guardianFindings.length === 0 ? {} : { guardian: { findings: guardianFindings } },
    }
  }
  const asReport = (phase: string, message: string, cause: string): RunOutcome => {
    const report = settle(redactDeep(failureReport(objective, config, phase, message, categoryFor(cause))), cause)
    lastReport = report
    lastCause = cause
    return { report, ok: false, cause, delivery: deliver(report) }
  }
  // A deadline always yields a report: the caller asked for work and must learn
  // that it stopped, not receive an exception the transport may swallow.
  const timeout = (message: string): RunOutcome => asReport('Timeout', message, 'timeout')
  const failure = (phase: string, message: string, cause: string): RunOutcome => {
    if (mode === 'throw') throw new Error(`${workflowLabel(config)} ${cause}: ${message}`)
    return asReport(phase, message, cause)
  }
  // P0-4: a stop that arrives before the run exists must not start it. Starting
  // first and cancelling after is how a cancelled turn used to spend one engine
  // call, one planner and one worker before noticing (the `signal.aborted` check
  // below the start only ever ran after `workflowEngine.start` returned).
  if (signal.aborted) {
    return failure(
      state.disposed ? 'Unloaded' : 'Cancelled',
      state.disposed
        ? `${workflowLabel(config)} was cancelled before it started because the plugin was unloaded; no agent was launched`
        : `${workflowLabel(config)} was cancelled before it started, so no agent was launched`,
      state.disposed ? 'unloaded' : 'cancelled',
    )
  }
  state.pending += 1
  state.starting.set(sessionId, (state.starting.get(sessionId) ?? 0) + 1)
  let run: WorkflowRun | undefined
  let cancelOnAbort: (() => void) | undefined
  let removeStartupAbort: (() => void) | undefined
  // The stop reason the engine settled on; `run-end` reports it, and a run that
  // never settles (an engine throw) is reported as an error rather than silently
  // left open in the GUI.
  let settledStop: WorkflowStopReason | undefined
  // Final status of the report this run actually returned. `run-end` is closed with
  // the *task-level* result, not with the engine's stop reason: a verifier that
  // rejects the work ends the program normally, so `completed` from the engine would
  // render "任务已完成" for a task nobody verified (Issue #22, P1-1).
  let reportStatus: FinalStatus | undefined
  // Progress recording is a presentation switch: one GUI node with a member row
  // per subagent. It is subscribed *before* the run exists so the first
  // `agent-start` cannot be missed, and it never affects the run itself.
  const progressSession = FIXED_SHOW_PROGRESS ? sessionOfAgent(agent) : undefined
  const progress = FIXED_SHOW_PROGRESS
    ? createWorkflowProgressRecorder(progressSession, logger)
    : undefined
  // Guardian events share the parent session journal with the progress track,
  // through the plugin-record channel: ignorable records the harness skips.
  // A read-only or disposed session must never turn a presentation failure into a failed run.
  const recordGuardianProgress = (
    type: typeof PROGRESS_GUARDIAN_START | typeof PROGRESS_GUARDIAN_FINDING | typeof PROGRESS_GUARDIAN_END,
    data: Record<string, unknown>,
  ): void => {
    if (progressSession === undefined || run === undefined) return
    try {
      appendPluginRecord(progressSession, type, { runId: String(run.id), ...data } as never)
    } catch (error) {
      logger.warn(`progress record dropped after ${type} append failed: ${redactError(error)}`)
    }
  }
  const stopProgressListeners: (() => void)[] = []
  /**
   * The child-outcome ledger for this run (T1).
   *
   * The engine's guest sees only `null` for a child that did not finish cleanly;
   * the twin this plugin drives records what each child actually settled as
   * (`src/team-engine.ts`), and the mark taken here is what makes the evidence
   * this run's own rather than the context's whole history.
   */
  const childOutcomes = childOutcomeLog(ctx)
  const childOutcomeMark = childOutcomes.mark()
  /**
   * The incremental memory archive for this run.
   *
   * Unlike the progress panel this is NOT a presentation switch: it is the durable
   * record a later session reads, so it is created on every run. It subscribes to
   * the engine's own settlement events, which is what makes a finished round a
   * durable fact *at the moment it finishes* rather than at session exit: the child
   * that just answered is archived by `workflow/agent-end`, and the round's verdict
   * is archived when this function settles. Every write is contained — a disk that
   * refuses it costs a warning line, never the run.
   */
  const archiver = createMemoryArchiver({
    ctx,
    logger,
    ...sessionId === undefined ? {} : { sessionId },
    // A child that left no text left a cause: without it the archive says only
    // that its transcript was empty, which reads as the child's fault.
    childCause: childId => childOutcomeCause(childOutcomes, childId),
  })
  /**
   * The run's checkpoint recorder: host-side durability, again not a switch.
   *
   * Created *before* the engine starts so its `workflow/*` subscription cannot
   * miss the first phase, and adopted with the run the engine hands back — until
   * then it arms no timer and writes nothing. It observes only: it never calls
   * `agent()`, so it costs zero model calls and introduces no fifth role, and its
   * writes are contained like the archiver's. On unload the recorder is reached
   * through the plugin instance's registry (`unloadCheckpointRecorders`), which is
   * what turns a disposal into one terminal `cancelled` checkpoint per live run.
   */
  const checkpoints = createCheckpointRecorder({
    eventSource: ctx,
    logger,
    state,
    objective,
    ...sessionId === undefined ? {} : { sessionId },
    limits: {
      maxConcurrency: config.maxConcurrency,
      maxRetries: config.maxRetries,
      maxTasks: config.maxTasks,
      timeoutMs: deadlineMs,
    },
    // The resumed seed travels as this run's own MIN context too: the file the
    // next crash leaves behind names what this run re-drove, not only what the
    // caller carried.
    ...carryover === undefined || carryover.trim() === '' ? {} : { minContextDigest: carryover },
  })
  inFlightNow = () => checkpoints.stats.inFlight
  /**
   * The resident parallel guardian for this run.
   *
   * Created before the engine starts — like the progress recorder and the
   * checkpoint recorder — so the first `workflow/agent-start` cannot be
   * missed, and adopted with the run the engine hands back. It observes only:
   * it never calls `agent()`, so it costs zero model calls and introduces no
   * agent role. Its stall budget is derived from the run's own deadline, so a
   * run with an explicit `0` (unlimited) deadline disarms it rather than being
   * second-guessed. On unload the guardian is reached through the plugin
   * instance's registry (`unloadRunGuardians`), mirroring the checkpoint path.
   */
  const guardian = createRunGuardian({
    runId: '',
    // The script races every agent() against the configured per-call budget and,
    // with a guardian route configured, may extend one stalled call through
    // adjudication before settling it. The host budget covers that window so
    // it never cancels the run out from under the script's own verdict —
    // the race that killed a healthy 10-minute child in session-77a3f6fb.
    // The budget always follows config.childTimeoutMs (default 120 minutes):
    // whether a guardian route is configured only decides if a stalled call
    // gets adjudication slices, never how long one call may run.
    childBudgetMs: guardianChildBudgetMs(deadlineMs, config.childTimeoutMs),
    logger,
    state,
    onFinding: finding => recordGuardianProgress(PROGRESS_GUARDIAN_FINDING, {
      seq: finding.seq,
      label: finding.label,
      signal: finding.signal,
      action: finding.action,
      reason: finding.reason,
      atMs: finding.atMs,
    }),
    // B2 file heartbeat: the engine only forwards {seq,label,phase,childId},
    // so the script's declared paths cannot ride the event. The host rebuilds
    // them from the caller plan via writesPathsForPhase. Planner-built plans
    // are null here — those children keep the old budget-only rule, never a
    // false alive. A stat that throws (deleted file, no permission) is no signal.
    writesPathsForPhase: (phase: string): string[] => writesPathsForPhase(request.args.tasks, phase),
    fileHeartbeat: (writesPaths: readonly string[]): FileHeartbeat | undefined => {
      if (writesPaths.length === 0) return undefined
      const root = process.cwd()
      let freshest: FileHeartbeat | undefined
      for (const declared of writesPaths) {
        if (typeof declared !== 'string' || declared.trim() === '') continue
        // Absolute declarations are used as-is; anything else is relative to
        // the run's shared working directory (every child shares one cwd, so
        // there is exactly one place to look — no global sweep, no false hits
        // from another task's files).
        const absolute = declared.startsWith('/') ? declared : join(root, declared)
        let mtimeMs: number | undefined
        try {
          const stat = statSync(absolute, { throwIfNoEntry: false })
          if (stat === undefined) continue
          mtimeMs = stat.mtimeMs
        } catch {
          continue
        }
        if (mtimeMs === undefined || !Number.isFinite(mtimeMs)) continue
        if (freshest === undefined || mtimeMs > freshest.atMs) freshest = { path: declared, atMs: mtimeMs }
      }
      return freshest
    },
    // C3 rescue executor: deliver recovery guidance without interrupting the
    // child's active turn. The message is queued in the child session, so a
    // long-running command is allowed to finish instead of being killed.
    // Each rescue is recorded in the terminal report. Never throws into the run.
    rescue: (childId: string, guidance: string): void => {
      try {
        const subagents = (ctx as unknown as {
          subagents?: {
            sendMessage?: (sender: unknown, targetId: string, content: unknown[], options: unknown) => Promise<unknown>
          }
        }).subagents
        if (subagents === undefined || subagents === null) return
        if (typeof subagents.sendMessage === 'function') {
          const content = [createUserMessage({
            content: [{
              type: 'text',
              text: `Guardian recovery notice (your task is still running; do not abandon or restart active work): ${guidance}`,
            }],
            source: { kind: RELAY_SOURCE_KIND },
          })]
          const delivered = subagents.sendMessage(agent, childId, content as never, { signal: combined.signal } as never)
          if (delivered !== undefined && typeof (delivered as Promise<unknown>).catch === 'function') {
            (delivered as Promise<unknown>).catch((error: unknown) => {
              logger.warn(`workflow guardian rescue message not admitted for ${childId}: ${redactError(error)}`)
            })
          }
        }
      } catch (error) {
        logger.warn(`workflow guardian rescue executor failed for ${childId}: ${redactError(error)}`)
        throw error
      }
    },
    // C1 session heartbeat: ask the child's own session when its turn last
    // moved, through the subagent timing projection (active.through). Only
    // the timestamp travels — never message content. Anything unreadable
    // (released session, unregistered projection, no open turn) is no
    // signal, and the older rules below still apply. The lookup is
    // best-effort: a context without a session store costs the signal,
    // never the run.
    sessionHeartbeat: (childId: string): SessionHeartbeat | undefined => {
      try {
        const sessions = (ctx as unknown as { session?: { get?: (id: string) => unknown } }).session
        const get = sessions?.get
        if (typeof get !== 'function') return undefined
        const child = get.call(sessions, childId) as object | undefined
        if (child === undefined || child === null) return undefined
        const projections = (ctx as unknown as {
          sessionProjections?: { stateOf?: (session: object, key: string) => unknown }
        }).sessionProjections
        const stateOf = projections?.stateOf
        if (typeof stateOf !== 'function') return undefined
        const timing = stateOf.call(projections, child, 'subagentTiming') as
          | { active?: { through?: unknown } }
          | undefined
        const through = timing?.active?.through
        return typeof through === 'number' && Number.isFinite(through) && through > 0
          ? { atMs: through }
          : undefined
      } catch {
        return undefined
      }
    },
  })
  /** Guardian findings folded into the terminal report, when the run settles. */
  let guardianSettlement: GuardianSettlement | undefined
  /**
   * Subscribe one engine event and keep its disposer.
   *
   * Subscribing is part of "recording never affects the run": a context with no
   * event bus (a bare unit-test context) or one that refuses the listener costs
   * the panel entry, never the workflow.
   */
  const listen = (register: () => unknown): void => {
    try {
      const off = register()
      if (typeof off === 'function') stopProgressListeners.push(off as () => void)
    } catch (error) {
      logger.warn(`engine event subscription is unavailable: ${redactError(error)}`)
    }
  }
  if (typeof ctx.on === 'function') {
    if (progress !== undefined) {
      listen(() => ctx.on('workflow/agent-start', (info, member) => { progress.agentStart(String(info.id), member) }))
      listen(() => ctx.on('workflow/agent-end', (info, member) => { progress.agentEnd(String(info.id), member) }))
    }
    // Memory subscriptions are separate from the panel's: archiving is not optional.
    listen(() => ctx.on('workflow/agent-start', (info, member) => { archiver.agentStart(String(info.id), memberFromStart(member)) }))
    listen(() => ctx.on('workflow/agent-end', (info, member) => { archiver.agentEnd(String(info.id), memberFromEnd(member)) }))
    // Guardian subscriptions are separate from both: supervision is resident,
    // not a presentation switch and not a durability record. It starts
    // observing before the run exists and binds the run id at adoption.
    listen(() => ctx.on('workflow/agent-start', (info, member) => { guardian.agentStart(info, member) }))
    listen(() => ctx.on('workflow/agent-end', (info, member) => { guardian.agentEnd(info, member) }))
    listen(() => ctx.on('workflow/end', (info) => { guardian.runEnd(info) }))
    // B1 run heartbeat: the script narrates phase/log while its children work.
    // A narrating run is a progressing run — one quiet child beside fresh
    // narration is a lone stall, not a silent run. Listeners are contained
    // like every other `listen()` row: a bus without these events costs the
    // signal, never the run.
    listen(() => ctx.on('workflow/phase', (info) => { guardian.runHeartbeat(info) }))
    // C3 rescue channel: the script broadcasts `guardian rescue …` on the
    // same log bus the B1 heartbeat already hears. The heartbeat keeps the
    // signal; the rescue line is additionally parsed for seq + guidance and
    // executed (a queued recovery message, without interrupting active work). A bus without log events costs
    // both, never the run.
    // The same bus also carries the script's plan announcement: the guest realm has
    // `log` and no record channel, so the plan it finalized arrives as one marked
    // line and is recorded as the same event the caller-plan path writes above.
    listen(() => ctx.on('workflow/log', (info, message) => {
      guardian.runHeartbeat(info)
      if (typeof message !== 'string') return
      if (message.includes('guardian rescue')) guardian.noteRescue(info, message)
      if (progress === undefined || !message.startsWith(PLAN_ANNOUNCE_MARKER)) return
      const announced = parsePlanAnnounce(message)
      if (announced !== undefined) progress.planAnnounce(String(info.id), announced)
    }))
  }
  // Registration is the last step before the run's own `try`: everything that can
  // still throw here is the engine's start, and the `finally` below owns the
  // channel from the moment it exists.
  const steering = steeringToken === undefined ? undefined : openSteering(steeringSession, steeringToken)
  try {
    try {
      const start: WorkflowStartRequest = {
        script: request.script,
        meta: request.meta,
        args: request.args,
        parent: agent,
        signal,
        maxTotalAgents: request.maxTotalAgents,
        
      }
      // Startup is part of the run's deadline. Racing only `run.result` left
      // the caller blocked forever when workflowEngine.start() itself never settled.
      const startingPromise = Promise.resolve().then(() => teamWorkflowEngine(ctx, logger).start(start))
      const startupCancelled = new Promise<'cancelled'>(resolve => {
        const onAbort = (): void => {
          // The deadline aborts the same combined signal. Let the deadline
          // branch win so timeout is not misreported as a caller cancellation.
          if (!timedOut) resolve('cancelled')
        }
        if (signal.aborted) onAbort()
        else {
          signal.addEventListener('abort', onAbort, { once: true })
          removeStartupAbort = () => signal.removeEventListener('abort', onAbort)
        }
      })
      const startup = deadlineArmed
        ? await Promise.race([
          startingPromise.then(
            value => ({ kind: 'started' as const, run: value }),
            error => ({ kind: 'error' as const, error }),
          ),
          deadline.then(() => ({ kind: 'deadline' as const })),
          startupCancelled.then(() => ({ kind: 'cancelled' as const })),
        ])
        : await Promise.race([
          startingPromise.then(
            value => ({ kind: 'started' as const, run: value }),
            error => ({ kind: 'error' as const, error }),
          ),
          startupCancelled.then(() => ({ kind: 'cancelled' as const })),
        ])
      if (startup.kind === 'deadline' || (startup.kind === 'cancelled' && timedOut)) {
        const reason = 'workflow deadline exceeded after ' + deadlineMs + ' ms during startup'
        // The caller can return now, but the engine may still hand back a run later.
        // Observe the pending promise and dispose that late resource immediately.
        void startingPromise.then(async lateRun => {
          try { await lateRun.cancel(reason) } catch (error) {
            logger.warn('late workflow startup cancellation failed: ' + redactError(error))
          }
          try { await lateRun.dispose() } catch (error) {
            logger.warn('late workflow startup dispose failed: ' + redactError(error))
          }
        }, () => {})
        return timeout('workflow exceeded the ' + deadlineMs + ' ms deadline during startup')
      }
      if (startup.kind === 'cancelled') {
        const reason = state.disposed
          ? workflowLabel(config) + ' was unloaded during workflow startup'
          : workflowLabel(config) + ' was cancelled by its caller during workflow startup'
        settledStop = 'cancelled'
        void startingPromise.then(async lateRun => {
          try { await lateRun.cancel(reason) } catch (error) {
            logger.warn('late cancelled workflow startup cancellation failed: ' + redactError(error))
          }
          try { await lateRun.dispose() } catch (error) {
            logger.warn('late cancelled workflow startup dispose failed: ' + redactError(error))
          }
        }, () => {})
        return failure(state.disposed ? 'Unloaded' : 'Cancelled', reason, state.disposed ? 'unloaded' : 'cancelled')
      }
      if (startup.kind === 'error') {
        if (timedOut) return timeout('workflow exceeded the ' + deadlineMs + ' ms deadline during startup')
        if (signal.aborted) {
          const reason = state.disposed
            ? workflowLabel(config) + ' was unloaded during workflow startup'
            : workflowLabel(config) + ' was cancelled by its caller during workflow startup'
          settledStop = 'cancelled'
          return failure(state.disposed ? 'Unloaded' : 'Cancelled', reason, state.disposed ? 'unloaded' : 'cancelled')
        }
        throw startup.error
      }
      run = startup.run
      // The node is announced before the script can produce anything, which is
      // what turns "several minutes of empty window" into a live row (t43).
      progress?.runStart(run)
      // A caller plan is known here, before the first child call, so the panel can
      // draw every one of its tasks without waiting for a worker to name the group.
      // A planner plan does not exist yet: the script announces that one on the log
      // bus, which the listener above parses into this same event.
      const callerPlan = request.args.tasks
      if (Array.isArray(callerPlan) && callerPlan.length > 0) {
        progress?.planAnnounce(run.id, callerPlan.map((task, index) => ({
          id: task.id,
          // Same header the worker row carries (`taskGroupTitle`), so the plan row
          // and the calls that fill it land in one group.
          phase: taskGroupTitle(index + 1, task.title, namingLanguage),
        })))
      }
      // Persist the Guardian header before adopt(), whose first sweep can
      // synchronously discover a stale child buffered before run adoption.
      recordGuardianProgress(PROGRESS_GUARDIAN_START, {
        armed: guardian.stats.armed,
        budgetMs: guardian.stats.budgetMs,
      })
      // Adopt before the script can settle anything: `agent-start`/`agent-end` are
      // process-wide, and only a run this archiver owns may write entries.
      archiver.adopt(String(run.id), String(run.meta.name))
      // Same window, same reason: from here the recorder arms its periodic timer
      // and joins the unload registry, so a disposal can describe this run.
      checkpoints.adopt(run)
      // Same window, same reason: the resident guardian binds the live run id
      // (replaying rows that arrived before adoption), arms its single
      // periodic liveness check, and joins the unload registry — so a stall
      // that starts in this window is still observed, and an unload disposes
      // the supervision with the run it watches.
      guardian.adopt(run)
      // From the moment a run exists, every exit can say what the guard saw. Bound
      // here rather than at guardian creation so a pre-start exit stays honest
      // ("nothing was watching yet") instead of reporting an empty watch.
      guardSettlement = () => {
        // One read of the live journal, so the count and the rows it explains
        // cannot disagree even if a sweep lands between two lines.
        const findings = guardian.findings
        return {
          findings: findings.length,
          terminated: guardian.cancelled ? 1 : 0,
          detail: guardianReportFindings(findings),
        }
      }
      if (state.disposed) {
        run.cancel('dsh-workflow plugin unloaded')
        settledStop = 'cancelled'
        // An unload can land between `start()` returning and this registration. It
        // used to throw here, which is the one exit that answered "the plugin was
        // unloaded underneath the run" with an exception instead of a report: no
        // `stop.cause`, nothing for a later reader to check, and the same shape a
        // caller stop would have thrown. Every other stop above returns a report, so
        // this one does too (throw mode still throws, through `failure`).
        return failure(
          'Unloaded',
          `${workflowLabel(config)} was cancelled because the plugin was unloaded while the run was starting; the engine produced no report for it, and resending the same request continues from here`,
          'unloaded',
        )
      }
      state.runs.add(run)
      const owner = sessionOfAgent(agent)
      state.active.set(run, {
        runId: run.id,
        sessionId,
        ...owner === undefined ? {} : { session: owner },
        startedAtMs: Date.now(),
        // C1 hint source: what this run configured, so a later admission can
        // deprioritize the same labels. Run-level only, never live counts.
        routes: configRouteLabels(config),
      })
      // Belt and braces for in-turn delivery: `start({signal})` documents that an
      // aborted signal cancels the run, but an in-turn wait lives inside the open
      // turn, so a forgotten cancel would hang the turn until the deadline. This
      // listener makes the guarantee independent of the engine's implementation.
      const active = run
      cancelOnAbort = () => {
        // The reason string is what the engine echoes back, so it has to name the
        // real cause: an unload and a caller cancellation are indistinguishable
        // once only `cancelled` survives (t41, P0-2). t47 added the third cause:
        // the deadline used to be announced as "cancelled by its caller", which
        // pointed the reader at the wrong actor.
        const reason = state.disposed
          ? 'dsh-workflow plugin unloaded'
          : timedOut
            ? `workflow deadline exceeded after ${deadlineMs} ms`
            : 'workflow cancelled by its caller'
        void active.cancel(reason)
      }
      signal.addEventListener('abort', cancelOnAbort, { once: true })
      if (signal.aborted) cancelOnAbort()
      if (timedOut) {
        run.cancel('workflow deadline exceeded during startup')
        settledStop = 'cancelled'
        return timeout(`workflow exceeded the ${deadlineMs} ms deadline and was cancelled`)
      }
    } finally {
      state.pending -= 1
      const startingHere = (state.starting.get(sessionId) ?? 1) - 1
      if (startingHere <= 0) state.starting.delete(sessionId)
      else state.starting.set(sessionId, startingHere)
    }

    const activeRun = run
    // The deadline wins the race even when the engine keeps working: the caller asked
    // for bounded work and must be told the bound was hit, not left waiting for an
    // engine that ignores `cancel`. With no deadline armed the run simply settles.
    //
    // W-P2-1: "simply settles" used to mean "no matter how long". A caller abort
    // with no deadline armed raced nothing: the abort listener asked the engine
    // to cancel, and if the engine never settled its result the caller hung
    // forever with no report. Now the abort races the result; on an abort the
    // run waits one bounded window for the engine to settle (so finished work
    // still reaches the normal cancelled branch) and past the window returns its
    // own cancelled report. With a deadline armed the deadline race already
    // bounds everything, so the old path is untouched.
    const cancelSettleMs = options.cancelSettleMs ?? DEFAULT_CANCEL_SETTLE_MS
    let raced: 'deadline' | 'cancel-window' | Awaited<typeof activeRun.result>
    if (deadlineArmed) {
      raced = await Promise.race([activeRun.result, deadline])
    } else {
      const aborted = await Promise.race([
        activeRun.result.then(() => false as const),
        callerCancelled.then(() => true as const),
      ])
      if (!aborted) {
        raced = await activeRun.result
      } else {
        let settleTimer: ReturnType<typeof setTimeout> | undefined
        try {
          const settled = await Promise.race([
            activeRun.result.then(value => ({ kind: 'settled' as const, value })),
            new Promise<{ kind: 'window' }>(resolve => {
              settleTimer = setTimeout(() => resolve({ kind: 'window' }), cancelSettleMs)
            }),
          ])
          if (settled.kind === 'settled') {
            raced = settled.value
          } else {
            // The engine ignored the cancel and the window closed. No result will
            // ever arrive from it, so this report is the authoritative one — the
            // caller-abort counterpart of the deadline branch above.
            const phase = state.unloadedAt !== undefined ? 'Unloaded' : 'Cancelled'
            const cause = state.unloadedAt !== undefined ? 'unloaded' : 'cancelled'
            const message = state.unloadedAt !== undefined
              ? `${workflowLabel(config)} was unloaded while the run was in flight and the engine did not settle within ${cancelSettleMs} ms; finished tasks could not be kept because the engine produced no result, and resending the same request continues from here`
              : `${workflowLabel(config)} was cancelled by its caller and the engine did not settle within ${cancelSettleMs} ms; no engine report will arrive, so this report is the authoritative result, and resending the same request continues from here`
            settledStop = 'cancelled'
            return asReport(phase, message, cause)
          }
        } finally {
          if (settleTimer !== undefined) clearTimeout(settleTimer)
        }
      }
    }
    if (raced === 'deadline') {
      void activeRun.cancel(`workflow deadline exceeded after ${deadlineMs} ms`)
      settledStop = 'cancelled'
      return timeout(`workflow exceeded the ${deadlineMs} ms deadline and was cancelled; the engine had not settled, so this report is the authoritative result`)
    }
    const result = raced
    settledStop = result.stopReason
    if (timedOut) {
      return timeout(`workflow exceeded the ${deadlineMs} ms deadline and was cancelled`)
    }
    if (result.stopReason === 'completed') {
      try {
        const validated = assertWorkflowReport(result.value, objective, config)
        // T1: the script reported every child that did not submit as a format
        // error, because that is all the engine's null told it. Rewrite those rows
        // with the cause each child actually died of, before the report is redacted
        // and delivered (a provider's own diagnostic is redacted with everything
        // else). Reporting only: routing and attempt counts are already decided.
        const repaired = reclassifyNullCollapses(validated, childOutcomes.since(childOutcomeMark))
        if (repaired > 0) logger.warn(`null-collapse repair: ${repaired} report row(s) rewritten with the child's real failure cause`)
        const report = settle(redactDeep(validated))
        reportStatus = report.status
        // The one row the panel may call final: the draft that passed the gate. The
        // recorder writes it as its own event, because a chat row's label cannot be
        // rewritten after `agent-start`.
        const finalDraft = shippedSummaryDraft(report.synthesis.review)
        if (run !== undefined && finalDraft !== undefined) progress?.summaryFinal(run.id, finalDraft)
        // The other outcome, in the same breath: every draft was rejected, so the page can
        // say the run handed nothing in and what the last failure was. It is never both —
        // `summaryRejected` only runs when no draft passed.
        const rejected = finalDraft === undefined ? summaryGateOutcome(report.synthesis.review) : undefined
        if (run !== undefined && rejected !== undefined && rejected.kind === 'rejected') {
          progress?.summaryRejected(run.id, { drafts: rejected.drafts, stage: rejected.stage, reason: rejected.reason })
        }
        // The ledger is plugin-owned state: the deterministic report is the truth,
        // the record survives for diagnostics and for the next run's audit trail.
        // Run records are a configuration switch: a user who does not want the
        // plugin appending ledger entries to the session can turn them off, and
        // `recordLimit` bounds what is written.
        if (FIXED_RECORD_RUNS) {
          recordRouting(sessionOfAgent(agent), {
            objective,
            routing: report.routing,
            synthesis: report.synthesis.mode,
            routes: report.routes,
          }, logger, FIXED_RECORD_LIMIT)
        }
        lastReport = report
        lastCause = undefined
        return { report, ok: true, delivery: deliver(report) }
      } catch (error) {
        const detail = redactError(error)
        logger.warn(`report validation failed: ${detail}`)
        return failure('Report validation', detail, 'report-invalid')
      }
    }
    if (result.stopReason === 'cancelled') {
      // Split by cause (t45, P0-2). Before t45 both exits read "was cancelled
      // before it produced a report", so a maintainer could not tell a user stop
      // from the plugin being unloaded underneath the run — which is exactly what
      // happened twice in t41, in two workspaces, 573 ms apart.
      //
      // P0-4: whatever the engine already finished is kept. A stop is a terminal
      // state, not a licence to delete verified work.
      const phase = state.unloadedAt !== undefined ? 'Unloaded' : 'Cancelled'
      // Round 70: the wording says the cause in everyday words and, crucially, tells
      // the reader that the work is not lost — the plugin's dispose record in this
      // session says when and by what, and the delivery layer adds the plain
      // account (why it stopped, what finished, that resending continues).
      const message = state.unloadedAt !== undefined
        ? `${workflowLabel(config)} was cancelled because the plugin was unloaded (or upgraded) while the run was in flight ` +
          `(not a deadline and not a manual stop); work already finished is kept, unfinished items are marked, and resending the same request continues from here`
        : `${workflowLabel(config)} was cancelled by its caller before the whole run finished; finished tasks are kept, unfinished ones are marked, and resending the same request continues from here`
      const cause = state.unloadedAt !== undefined ? 'unloaded' : 'cancelled'
      const kept = keepCancelledWork(result.value, objective, config, phase, message)
      if (kept !== undefined) {
        // A cancelled run is where a child's own `aborted` state matters most: the
        // rows the engine's null turned into format errors are the children this
        // stop killed, not children that mis-formatted their answer.
        reclassifyNullCollapses(kept, childOutcomes.since(childOutcomeMark))
        const report = settle(kept, cause)
        const keptDraft = shippedSummaryDraft(report.synthesis.review)
        if (run !== undefined && keptDraft !== undefined) progress?.summaryFinal(run.id, keptDraft)
        // A cancelled run's gate can end the same way: every draft judged and rejected.
        const keptRejected = keptDraft === undefined ? summaryGateOutcome(report.synthesis.review) : undefined
        if (run !== undefined && keptRejected !== undefined && keptRejected.kind === 'rejected') {
          progress?.summaryRejected(run.id, { drafts: keptRejected.drafts, stage: keptRejected.stage, reason: keptRejected.reason })
        }
        lastReport = report
        lastCause = cause
        return { report, ok: false, cause, delivery: deliver(report) }
      }
      return failure(phase, message, cause)
    }
    const detail = redactSecrets(String(result.error ?? 'unknown workflow failure'))
    return failure('Engine error', detail, 'engine-error')
  } finally {
    // The channel closes with the run, first thing: from here on `dsh_steer` finds
    // no queue and says so, instead of queueing into a run that has already
    // settled. A demand that arrived after the last boundary is counted, never
    // handed to a later run under this token — and never silently swallowed.
    if (steering !== undefined) {
      const unmerged = steering.queue.size
      closeSteering(steering.token)
      if (unmerged > 0) {
        logger.warn(
          `steering: ${unmerged} demand(s) were queued after this run's last wave boundary and could not be merged into it`,
        )
      }
    }
    cancelDeadline?.()
    if (cancelOnAbort !== undefined) signal.removeEventListener('abort', cancelOnAbort)
    // Settle the resident guardian first. Its findings are diagnostic
    // supervision events, not task failures, so they remain in the progress
    // journal and are not injected into the workflow report's errors.
    try {
      guardianSettlement = guardian.finish(settledStop)
    } catch (error) {
      logger.warn(`workflow guardian finalisation failed: ${redactError(error)}`)
      guardian.dispose()
    }
    recordGuardianProgress(PROGRESS_GUARDIAN_END, {
      cancelled: guardianSettlement?.cancelled ?? guardian.cancelled,
      findingCount: guardianSettlement?.findings.length ?? guardian.findings.length,
    })
    // Close the node even when this function throws: an abandoned node would read
    // as "still running" in the panel until the turn ends.
    if (run !== undefined) progress?.runEnd(run.id, progressStopReason(settledStop ?? 'error', reportStatus))
    progress?.dispose()
    // The round is archived here — before this function returns to the turn — so a
    // later round that "checks memory" finds it, whether or not the session that
    // produced it ever reaches its own end.
    if (run !== undefined) {
      archiver.round({
        runId: String(run.id),
        runName: String(run.meta.name),
        ...sessionId === undefined ? {} : { sessionId },
        objective,
        ...lastReport === undefined ? {} : { status: lastReport.status },
        ...lastCause === undefined ? {} : { cause: lastCause },
        summary: roundArchiveSummary(lastReport, lastCause),
        evidence: roundArchiveEvidence(lastReport),
      })
    }
    archiver.dispose()
    // The terminal checkpoint is written here, with everything the run now knows:
    // the report's tasks/agents/evidence, the engine's stop reason, and — through
    // the recorder's own registry entry — whether an unload cut the run. It is
    // contained for the same reason the archive is: a refused disk costs a
    // warning line, never the report this function is about to return.
    try {
      await checkpoints.finish({
        ...lastReport === undefined ? {} : { report: lastReport },
        ...settledStop === undefined ? {} : { stopReason: settledStop },
        ...lastCause === undefined ? {} : { cause: lastCause },
        ...state.unloadedAt === undefined ? {} : { unloaded: true },
      })
    } catch (error) {
      logger.warn(`checkpoint finalisation failed: ${redactError(error)}`)
      checkpoints.dispose()
    }
    for (const off of stopProgressListeners ?? []) off()
    removeStartupAbort?.()
    removeCallerAbort?.()
    combined.dispose()
    if (run !== undefined) {
      state.runs.delete(run)
      state.active.delete(run)
      try {
        await run.dispose()
      } catch (error) {
        logger.warn(`run disposal failed: ${redactError(error)}`)
      }
    }
  }
}
