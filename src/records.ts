/**
 * Durable delivery records for the mandatory-entry gate.
 *
 * `appendPluginRecord` writes an `ignorable` event that never enters the
 * model-visible surface, survives fork/resume, and can be read back with
 * `pluginRecordOf` (measured in DSH 0.2.1-rc.2). Records are plugin-owned
 * state: every reader revalidates `data`, because a restored record may carry
 * whatever an earlier build wrote.
 */

import type { Session } from '@deepseek-ai/dsh-session'
import type { WorkflowAgentOutcome, WorkflowStopReason } from '@deepseek-ai/dsh-workflow'
import { appendPluginRecord } from '@deepseek-ai/dsh-session'
import { redactError, redactSecrets } from './redact.js'
import { boundContextSummary, createAssistantMessage, createUserMessage } from '@deepseek-ai/dsh-llm'
import type { UserMessage } from '@deepseek-ai/dsh-llm'
import type { BackgroundRunStatus, BackgroundRunView } from './background.js'
import type { WorkflowLogger } from './run.js'
import type { FinalStatus, RouteTrailEntry, RoleName, SynthesisMode } from './types.js'

/**
 * Record type owned by this plugin: a turn terminal the transcript could not carry.
 *
 * A cancelled turn is rejected before any `step/start`, so its terminal cannot be
 * an assistant row (see {@link appendAssistantInStep}). The words still matter —
 * they say why the run stopped and what verified work survives — so they are kept
 * here: one ignorable record, redacted and bounded, readable from the session log.
 */
export const TERMINAL_RECORD = 'plugin:dsh-workflow/terminal'

/** Payload stored for one turn terminal that had no open step to attach to. */
export interface TerminalRecord {
  /** Record schema version owned by this plugin. */
  v: 1
  /** Terminal text as composed for the reader; redacted and bounded. */
  text: string
}

/** Record type owned by this plugin: the model-route ledger of one run. */
export const ROUTING_RECORD = 'plugin:dsh-workflow/routing'

/**
 * Payload stored for one run's routing ledger.
 *
 * Only *switches* and *failures* are kept (a successful first-route call is not
 * a switch), every free-text field is redacted and bounded, and the whole entry
 * list is capped so a long run cannot grow the record without limit.
 */
export interface RoutingRecord {
  v: 1
  /** Run objective, redacted and bounded; correlates the ledger with a report. */
  objective: string
  /** Effective chains at run time (`provider/model`, or empty for inherit). */
  routing: Record<RoleName, string[]>
  synthesis: SynthesisMode
  /** One entry per route switch, failed call, or concurrency overflow. */
  switches: {
    role: RoleName
    chainIndex: number
    route: string
    attempt: number
    outcome: 'ok' | 'failed'
    failureClass?: string
    reason?: string
    /** Routes skipped as full when this call was placed (overflow, not failure). */
    skippedBusy?: string[]
    /** Milliseconds this call waited for a full route to drain. */
    queuedMs?: number
  }[]
}

/** Record type owned by this plugin: one observation of the plugin being unloaded. */
export const DISPOSE_RECORD = 'plugin:dsh-workflow/dispose'

/** Identity and timing of one run that was live when the plugin went away. */
export interface DisposeRunInfo {
  /** Engine run id; correlates the record with a report and the GUI node. */
  runId: string
  /** Session that owned the run (absent when the runtime exposed none). */
  sessionId?: string
  /** Epoch milliseconds at which the run was admitted. */
  startedAtMs: number
  /** Milliseconds the run had been active when the plugin was disposed. */
  elapsedMs: number
}

/**
 * A durable, self-contained description of one plugin disposal.
 *
 * t41's largest blind spot was that "who unloaded the plugin" was unanswerable
 * after the fact: two runs in two workspaces were cancelled 573 ms apart and the
 * only trace was a `cancelled` stop reason with no cause. This record is written
 * *before* anything is aborted, so a run that dies from an unload can always be
 * explained from the session log alone.
 */
export interface DisposeRecord {
  /** Record schema version owned by this plugin. */
  v: 1
  /** When the disposer ran (ISO 8601, host clock). */
  at: string
  /** Milliseconds since the plugin was applied. */
  uptimeMs: number
  /** Best-effort attribution of the disposer's call path. */
  trigger: DisposeTrigger
  /** Redacted, bounded top frames of the stack that reached the disposer. */
  callSite: string[]
  /** Runs that had started and were live when the disposer ran. */
  activeRuns: number
  /** Runs still starting (admitted, `engine.start` unresolved). */
  pending: number
  /** Identity of each live run, oldest first, bounded. */
  runs: DisposeRunInfo[]
  /** Sessions that received the one-shot interruption notice. */
  notices: number
  /** Shutdown signals received before disposal; empty for an in-process unload. */
  signals: string[]
  /**
   * What the bounded drain did before anything was cancelled.
   *
   * Omitted when no child call was open at disposal, when a shutdown signal
   * skipped the window, and when the window was configured away — "absent" means
   * nothing was in flight to save, which is the honest answer for an idle
   * unload. A reader who needs to know whether the grace window helped looks
   * here: `runsSettled > 0` is work the unload did not throw away.
   */
  drain?: DisposeDrain
}

/**
 * The bounded grace window an unload gives child calls already in flight.
 *
 * Recorded because the difference between "the unload waited and the child
 * finished" and "the unload waited and the child was killed anyway" is the
 * whole point of the window, and neither is visible afterwards from the runs
 * alone.
 */
export interface DisposeDrain {
  /** How long the window stayed open (real elapsed time, bounded by the policy). */
  waitedMs: number
  /** Child calls that had started and not ended when the disposer ran. */
  openAtStart: number
  /** Child calls still open when the window closed; those were cancelled. */
  openAtEnd: number
  /** Runs live at the start that settled inside the window, so nothing was cut. */
  runsSettled: number
  /** True when the window ran out with work still in flight. */
  deadlineHit: boolean
}

/**
 * What kind of event disposed the plugin, inferred from the disposal call path.
 *
 * `unknown` is a first-class value, not a failure: the record still carries the
 * raw stack frames, so a reader can attribute the event later from the log.
 */
export type DisposeTrigger =
  /** A plugin-manager/settings action reloaded or disabled the entry. */
  | 'management'
  /** The process is shutting down (signal or exit path). */
  | 'shutdown'
  /** A test harness disposed the context. */
  | 'test'
  /** Nothing in the stack identified the caller. */
  | 'unknown'

/** Frames kept from the disposal stack: enough for a reader, small enough for a record. */
/**
 * How many call-site frames to keep.
 *
 * Measured (t45, real instance): cordis spends four frames of its own
 * (`dispose` → `finalizeDisposal` → …) before the *caller* appears, so a six-frame
 * budget recorded only cordis internals and every real disposal classified as
 * `unknown`. Twelve reaches the caller (the plugin manager's entry disposal or the
 * CLI's shutdown path) without turning the record into a dump.
 */
const CALL_SITE_FRAMES = 12

/**
 * Attribute a disposal to one cause, without pretending to certainty.
 *
 * Stack scraping alone is not enough and this was measured, not assumed: on a real
 * instance both the SIGTERM path and a settings-page toggle produce a stack whose
 * visible frames are **all cordis internals** (`dispose` → `finalizeDisposal` → …),
 * with the caller above the 12-frame budget — so a stack-only classifier answered
 * `unknown` for both, which is exactly the ambiguity t41 complained about.
 *
 * The reliable signal is a fact the process itself records: a shutdown signal that
 * arrived before disposal. {@link installShutdownProbe} subscribes to the signals
 * at `apply` time, so `signals` is non-empty for shutdown and empty for an
 * in-process unload. The stack is then only a tie-breaker, and `unknown` remains a
 * first-class answer for the case the host does not disclose.
 */
export function classifyDisposeTrigger(stack: string, signals: readonly string[] = []): DisposeTrigger {
  if (signals.length > 0) return 'shutdown'
  const text = stack.toLowerCase()
  if (text.includes('plugin-manager') || text.includes('plugin_manager') || text.includes('pluginmanager')) return 'management'
  // The manager's own entry is reached through the plugin loader's update path.
  if (text.includes('cordis-plugin-loader') || text.includes('updatePlugin') || text.includes('plugin-loader')) return 'management'
  if (text.includes('sigterm') || text.includes('sigint') || text.includes('process.exit') || text.includes('beforeexit')) return 'shutdown'
  if (text.includes('vitest') || text.includes('node:internal/test') || text.includes('fakecontext')) return 'test'
  return 'unknown'
}

/**
 * Record the shutdown signals this process receives, for disposal attribution.
 *
 * Every handler is `once` and merely appends a name, so it cannot interfere with
 * DSH's own signal handling (our listener runs after the host's, but it is
 * synchronous, while the host's teardown awaits — the flag is therefore set before
 * the disposer runs). Returns the disposer that removes the handlers again, so a
 * reload leaves no listeners behind.
 */
export function installShutdownProbe(state: { signals?: string[] }): () => void {
  const process_ = (globalThis as { process?: { once?: (signal: string, listener: () => void) => unknown, off?: (signal: string, listener: () => void) => unknown } }).process
  if (process_?.once === undefined) return () => {}
  const record = (signal: string) => () => {
    const signals = state.signals ?? (state.signals = [])
    if (!signals.includes(signal)) signals.push(signal)
  }
  const signals = ['SIGTERM', 'SIGINT', 'SIGHUP'] as const
  const listeners = signals.map(signal => [signal, record(signal)] as const)
  for (const [signal, listener] of listeners) process_.once!(signal, listener)
  return () => {
    for (const [signal, listener] of listeners) process_.off?.(signal, listener)
  }
}

/** Keep the head of a stack, redacted and bounded, skipping the throw site itself. */
export function callSiteFrames(stack: string | undefined, limit: number = CALL_SITE_FRAMES): string[] {
  if (typeof stack !== 'string') return []
  return stack
    .split('\n')
    .map(line => line.trim())
    .filter(line => line.startsWith('at '))
    .slice(0, limit)
    .map(line => ledgerText(line, 160))
}

/** Maximum switches kept in one ledger record. */
const ROUTING_RECORD_LIMIT = 64

declare module '@deepseek-ai/dsh-session' {
  interface PluginRecordMap {
    /** The model-route ledger written after a workflow run. */
    'plugin:dsh-workflow/routing': RoutingRecord
    /** One observation of this plugin being unloaded (t45, P0-1). */
    'plugin:dsh-workflow/dispose': DisposeRecord
    /** A turn terminal the transcript could not carry (no open step). */
    'plugin:dsh-workflow/terminal': TerminalRecord
    /** One settled background run, as a reader who did not poll can still find it (P1-4). */
    'plugin:dsh-workflow/run-settled': SettledRecord
  }
}

/** Roles in report order; also the closed set a ledger switch may name. */
const ROLES: readonly RoleName[] = ['planner', 'worker', 'verifier', 'supervisor', 'synthesizer']

/** Coerce a possibly-missing numeric field into a non-negative integer. */
function counter(value: unknown, fallback: number): number {
  const numeric = typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : fallback
  return numeric < 0 ? fallback : numeric
}

/** Redact and bound one free-text ledger field. */
function ledgerText(value: string, max: number): string {
  return redactSecrets(value).replace(/\s+/g, ' ').trim().slice(0, max)
}

/**
 * Record the model-route ledger of one run.
 *
 * A run may switch routes many times, so the ledger is one plugin record (not
 * one record per switch): bounded, redacted, and never allowed to throw into
 * the caller that is delivering a workflow answer.
 */
export function recordRouting(
  session: Session | undefined,
  entry: {
    objective: string
    routing: Record<RoleName, string[]>
    synthesis: SynthesisMode
    routes: readonly RouteTrailEntry[]
  },
  logger?: WorkflowLogger,
  limit: number = ROUTING_RECORD_LIMIT,
): void {
  if (session === undefined) return
  // The caller's `recordLimit` bounds the ledger; 0 means "write nothing".
  const cap = Math.max(0, Math.min(limit, ROUTING_RECORD_LIMIT))
  if (cap === 0) return
  // Every field is coerced: one malformed route entry (a missing `attempt`, a
  // non-string route id) must not cost the whole ledger, because the ledger is
  // the only record of how a run picked its models (t28/F3).
  const safeRoute = (route: RouteTrailEntry): RoutingRecord['switches'][number] => ({
    role: ROLES.includes(route.role as RoleName) ? route.role as RoleName : 'worker',
    chainIndex: counter(route.chainIndex, 0),
    route: typeof route.route === 'string' ? route.route.slice(0, 160) : 'inherit',
    attempt: Math.max(1, counter(route.attempt, 1)),
    outcome: route.outcome === 'ok' ? 'ok' : 'failed',
    ...typeof route.failureClass === 'string' ? { failureClass: route.failureClass.slice(0, 60) } : {},
    ...typeof route.reason === 'string' ? { reason: ledgerText(route.reason, 200) } : {},
    // Overflow evidence rides along: a full lane is not a failure, but the
    // ledger is the only durable record of which lane a call actually took.
    ...Array.isArray(route.skippedBusy) && route.skippedBusy.length > 0
      ? { skippedBusy: route.skippedBusy.filter(item => typeof item === 'string').map(item => item.slice(0, 160)).slice(0, 16) }
      : {},
    ...typeof route.queuedMs === 'number' && Number.isFinite(route.queuedMs) ? { queuedMs: Math.max(0, Math.trunc(route.queuedMs)) } : {},
  })
  // Sanitize first, then select: filtering the raw entries would drop a route
  // whose fields were malformed instead of recording its coerced form.
  // Overflow evidence (skippedBusy/queuedMs) is kept too: a yielded lane is
  // neither a switch nor a failure, but the ledger is the only durable record
  // of which lane a call actually took.
  const switches = entry.routes
    .map(safeRoute)
    .filter(route => route.outcome === 'failed' || route.chainIndex > 0 || (route.skippedBusy !== undefined && route.skippedBusy.length > 0) || route.queuedMs !== undefined)
    .slice(0, cap)
  if (switches.length === 0) return
  const routing: Record<RoleName, string[]> = { planner: [], worker: [], verifier: [], supervisor: [], synthesizer: [] }
  for (const role of ROLES) {
    const chain = (entry.routing as Record<string, unknown> | undefined)?.[role]
    routing[role] = Array.isArray(chain) ? chain.filter(item => typeof item === 'string').map(item => item.slice(0, 160)) : []
  }
  const payload: RoutingRecord = {
    v: 1,
    objective: ledgerText(typeof entry.objective === 'string' ? entry.objective : '', 400),
    routing,
    // The report's synthesis.mode is `deterministic | model` (the schema refuses
    // anything else, src/report.ts), so this ternary is full fidelity, never a
    // lossy fold: a layered run that shipped the deterministic narrative or fell
    // back to it reports `deterministic`, and one whose polish shipped reports
    // `model`. `SynthesisPolicy` additionally carries `layered`, but the policy
    // name never reaches the ledger — the record says which layer wrote the
    // narrative, not which policy was configured.
    synthesis: entry.synthesis === 'model' ? 'model' : 'deterministic',
    switches,
  }
  try {
    appendPluginRecord(session, ROUTING_RECORD, payload)
  } catch (error) {
    logger?.warn(`could not record the routing ledger: ${redactError(error)}`)
  }
}

// ---------------------------------------------------------------------------
// Progress records: the Web GUI's workflow-run node
// ---------------------------------------------------------------------------

/**
 * Progress records: the plugin-record channel the Web GUI's workflow-run node folds.
 *
 * These are written with `appendPluginRecord`, so each event lands as `ignorable` and
 * never enters the model-visible surface: an older reader that has never heard of a
 * type skips it instead of refusing the whole log, and fork/resume carry the records
 * with the rest of the journal. The old `tool-workflow/*` names for the same facts
 * polluted the session: the harness rejects a log whose `ignorable != true` event has
 * a type outside its known set, so two real sessions stopped opening. The payload
 * shapes are unchanged — only the channel moved — and `test/progress.spec.ts` and
 * `test/progress-tab.spec.ts` pin them, so a DSH upgrade that renames a field fails a
 * test instead of silently emptying the panel. {@link PROGRESS_SUMMARY_FINAL} is the
 * one addition,
 * and it is optional by construction: a reader that has never heard of it ignores it.
 *
 * `run-start` opens the node, `agent-start`/`agent-end` add and settle one member
 * row each, `run-end` fixes the terminal status. This plugin talks to the engine
 * directly (`src/run.ts`), so without these events the panel has nothing to fold
 * and the user sees an empty window for the whole run: t43 measured **zero**
 * session events between the user message and the report, and the only visible
 * effect was child sessions appearing.
 */
export const PROGRESS_RUN_START = 'plugin:dsh-workflow/progress/run-start'
export const PROGRESS_AGENT_START = 'plugin:dsh-workflow/progress/agent-start'
export const PROGRESS_AGENT_END = 'plugin:dsh-workflow/progress/agent-end'
export const PROGRESS_RUN_END = 'plugin:dsh-workflow/progress/run-end'

/**
 * The plan a run will execute, announced once per run.
 *
 * Neither a lifecycle nor a member fact: it settles nothing and renames no row, so a
 * reader that has never heard of it renders exactly what it rendered before. It exists
 * because the panel can only know a task exists once some call names its group, which
 * means a plan task whose worker has not started yet is invisible — and a task that
 * never runs at all (a blocked dependency, a cancelled run) is invisible forever.
 * One announcement up front lets the panel draw the whole task ladder before the first
 * child call and keep a never-started task on it.
 *
 * Two writers, one fact: the host announces the caller's own plan right after
 * `run-start` (`src/run.ts`), and the script announces the plan it finalized on the log
 * bus (the guest realm has no record channel), which the host parses back into this same
 * event. Both carry the run id, and a reader keys the ladder by it, so a second
 * announcement for the same run replaces the first instead of adding a second ladder.
 */
export const PROGRESS_PLAN_ANNOUNCE = 'plugin:dsh-workflow/progress/plan-announce'

/** Tasks one announcement may carry; a longer plan is cut at this bound. */
export const PLAN_ANNOUNCE_TASKS_LIMIT = 100

/** Code points one announced group header may occupy; longer headers are cut. */
export const PLAN_ANNOUNCE_PHASE_CHARS = 200

/**
 * The marker the guest script prefixes its announcement with on the log bus.
 *
 * The script realm has `log` and nothing else, so the announcement travels as one log
 * line: this marker followed by a JSON array. `src/run.ts` parses a line that starts
 * with it and drops any line that does not parse — a half-read plan is never recorded.
 */
export const PLAN_ANNOUNCE_MARKER = '__plan_announce__'

/**
 * The optional event that names the summary draft the run actually ships.
 *
 * Not a lifecycle event: it announces no call and settles nothing, so a stream
 * without it renders exactly what it rendered before. It exists because a child's
 * row cannot be renamed after the fact (the chat panel folds `agent-start` into a
 * row and only ever matches `agent-end` to it by `seq`), so "this draft is the
 * final one" has to arrive as its own fact — which the gate only learns once it
 * has passed a draft.
 */
export const PROGRESS_SUMMARY_FINAL = 'plugin:dsh-workflow/progress/summary-final'

/**
 * The optional event that says the gate rejected every draft, and why.
 *
 * A separate event from {@link PROGRESS_SUMMARY_FINAL} because the two facts are never
 * both true and are not two readings of one value: a rejected run has no "final" draft
 * at all, so writing its verdict as a `summary-final` payload would either need a
 * second `draft` meaning ("the count, not a winner") or a card that contradicts itself.
 * Keeping them apart also means every reader that predates this event keeps rendering
 * a rejected run exactly as it did — as a run that handed in nothing — instead of
 * misreading a count as a winning draft number.
 */
export const PROGRESS_SUMMARY_REJECTED = 'plugin:dsh-workflow/progress/summary-rejected'

/**
 * The Guardian monitor announcement for one run.
 *
 * Same channel as the six progress events above: an ignorable plugin record the
 * panel folds into the run's Guardian lane, never a `tool-workflow/*` session
 * event (see the channel note on the progress constants).
 */
export const PROGRESS_GUARDIAN_START = 'plugin:dsh-workflow/progress/guardian-start'

/**
 * One Guardian liveness intervention for one run (not a task-quality verdict).
 *
 * Same channel as the progress events: ignorable plugin record, old
 * `tool-workflow/guardian-finding` name retired for the reason above.
 */
export const PROGRESS_GUARDIAN_FINDING = 'plugin:dsh-workflow/progress/guardian-finding'

/**
 * The Guardian monitor settlement for one run.
 *
 * Same channel as the progress events: ignorable plugin record, old
 * `tool-workflow/guardian-end` name retired for the reason above.
 */
export const PROGRESS_GUARDIAN_END = 'plugin:dsh-workflow/progress/guardian-end'

/**
 * One recorded house-rule violation: a foreign child did work while the switch was on.
 *
 * The house rule is a prompt-layer instruction and cannot veto a tool call, so the
 * plugin's honest half is after the fact: `src/external.ts` already sees every child
 * another entrance opened, and when the parent session's own toggle is on and the child
 * opened with no workflow run to join, it writes this record into the standalone run it
 * draws for that child. The progress page then shows the row together with the fact that
 * it bypassed the rule. Absent for a session whose switch is off, and for a child that
 * joined a running workflow — that work did go through the plugin.
 */
export const PROGRESS_VIOLATION = 'plugin:dsh-workflow/progress/violation'

/** Payload of a Guardian monitor announcement for one run. */
export interface ProgressGuardianStart {
  runId: string
  armed: boolean
  budgetMs: number
}

/** Payload of one Guardian liveness intervention (not a task-quality verdict). */
export interface ProgressGuardianFinding {
  runId: string
  seq: number
  label: string
  signal: 'timeout' | 'heartbeat-loss'
  action: 'rescue' | 'cancel-run' | 'observe'
  reason: string
  atMs?: number
}

/** Payload of a Guardian monitor settlement for one run. */
export interface ProgressGuardianEnd {
  runId: string
  cancelled: boolean
  findingCount: number
}

/** Payload of one house-rule violation (see {@link PROGRESS_VIOLATION}). */
export interface ProgressViolation {
  runId: string
  /** Child session that did the work. */
  childId: string
  /** Row label the page drew for it (`外部子代理` / `External subagent`). */
  label: string
}

/**
 * The pictures one member row produced, attached to that row.
 *
 * A child this plugin's engine did not open — a `subagent` call, an agent team, a skill's
 * headless run — has no `agent-start` of ours, no report and no settled row to hang a
 * result on: its only durable trace is its own session log, where an image tool leaves the
 * attachment reference of every picture it rendered. The foreign-child bridge
 * (`src/external.ts`) copies those references into the parent's progress stream as this
 * record, so the progress page can draw the picture under the call row that produced it.
 *
 * References only: an attachment id and its intrinsic facts, resolved for display by the
 * session's own attachment authorization. No bytes, no path, no URL — the record stays
 * small, it survives a fork like every other record, and the picture is never readable by
 * anyone the conversation was not already readable by.
 */
export const PROGRESS_AGENT_IMAGE = 'plugin:dsh-workflow/progress/agent-image'

/** A foreign child row's first meaningful incoming task line, added after its start event. */
export const PROGRESS_AGENT_TITLE = 'plugin:dsh-workflow/progress/agent-title'
/** Maximum length accepted for a task title copied into the progress journal. */
export const PROGRESS_TASK_TITLE_CHARS = 96

/** Payload of {@link PROGRESS_AGENT_TITLE}: the title for an existing member row. */
export interface ProgressAgentTitle {
  runId: string
  seq: number
  title: string
}

/** One durable image reference, in the shape the attachment service reads back. */
export interface ProgressImageRef {
  attachmentId: string
  mediaType: string
  bytes: number
  width: number
  height: number
  /** Display name stripped of local paths, when the producer supplied one. */
  name?: string
}

/** Payload of {@link PROGRESS_AGENT_IMAGE}: the pictures one member row carries. */
export interface ProgressAgentImage {
  runId: string
  /** `seq` of the member row these pictures belong to. */
  seq: number
  images: ProgressImageRef[]
}

/** Pictures one member row keeps: one generation batch, bounded for a restored log. */
export const PROGRESS_IMAGE_LIMIT = 6

/**
 * The media types the attachment service admits.
 *
 * Pinned here rather than imported from the attachment package: a reference naming any
 * other type is by construction not something `imageUrl` can resolve, and dropping it at
 * the writer keeps a broken thumbnail out of a restored log.
 */
export const PROGRESS_IMAGE_MEDIA_TYPES: readonly string[] = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']

/** One planned task as the panel's task ladder needs it. */
export interface ProgressPlanAnnounceTask {
  /** Plan task id (the report's `tasks[].id`), which keys the task's rows. */
  id: string
  /** That task's progress group, already user-visible (`任务 1 · 标题`). */
  phase: string
}

/** Payload of {@link PROGRESS_PLAN_ANNOUNCE}: the plan this run will execute. */
export interface ProgressPlanAnnounce {
  runId: string
  tasks: ProgressPlanAnnounceTask[]
}

/**
 * Apply the announcement bounds to one plan: at most
 * {@link PLAN_ANNOUNCE_TASKS_LIMIT} tasks, each a non-empty id and a single-line
 * header of at most {@link PLAN_ANNOUNCE_PHASE_CHARS} code points.
 *
 * The bounds live here, not at the two writers, because one of the writers is a log
 * line the script realm produced: whatever reaches the record channel is bounded the
 * same way whether it came from the host's own caller plan or from parsed text.
 * @param tasks - the tasks to announce, in plan order.
 * @returns the tasks that fit the bounds, in plan order.
 */
export function boundPlanAnnounceTasks(
  tasks: readonly ProgressPlanAnnounceTask[],
): ProgressPlanAnnounceTask[] {
  const out: ProgressPlanAnnounceTask[] = []
  for (const task of tasks) {
    if (out.length >= PLAN_ANNOUNCE_TASKS_LIMIT) break
    if (task === null || typeof task !== 'object') continue
    const id = typeof task.id === 'string' ? task.id.trim() : ''
    // A header with no id or no group cannot name a row: recording it would add a
    // task the panel can never match to a call.
    if (id === '') continue
    const phase = typeof task.phase === 'string' ? task.phase.replace(/\s+/g, ' ').trim() : ''
    if (phase === '') continue
    const characters = Array.from(phase)
    out.push({
      id,
      phase: characters.length <= PLAN_ANNOUNCE_PHASE_CHARS
        ? phase
        : characters.slice(0, PLAN_ANNOUNCE_PHASE_CHARS).join(''),
    })
  }
  return out
}

declare module '@deepseek-ai/dsh-session' {
  interface PluginRecordMap {
    /** Progress: the run announcement that creates the GUI node. */
    'plugin:dsh-workflow/progress/run-start': ProgressRunStart
    /** Progress: one member row added to the run's node. */
    'plugin:dsh-workflow/progress/agent-start': ProgressAgentStart
    /** Progress: one member row settled (matched by `seq`). */
    'plugin:dsh-workflow/progress/agent-end': ProgressAgentEnd
    /** Progress: the node closed with its terminal status. */
    'plugin:dsh-workflow/progress/run-end': ProgressRunEnd
    /** Progress: which summary draft the run shipped (the one that passed the gate). */
    'plugin:dsh-workflow/progress/summary-final': ProgressSummaryFinal
    /** Progress: the gate rejected every draft, with the last failing stage and its reason. */
    'plugin:dsh-workflow/progress/summary-rejected': ProgressSummaryRejected
    /** Progress: the Guardian monitor announced for one run. */
    'plugin:dsh-workflow/progress/guardian-start': ProgressGuardianStart
    /** Progress: one Guardian liveness intervention for one run. */
    'plugin:dsh-workflow/progress/guardian-finding': ProgressGuardianFinding
    /** Progress: the Guardian monitor settled for one run. */
    'plugin:dsh-workflow/progress/guardian-end': ProgressGuardianEnd
    /** Progress: the plan the run will execute, announced once before its first call. */
    'plugin:dsh-workflow/progress/plan-announce': ProgressPlanAnnounce
    /** Progress: the pictures one member row produced (a foreign child's own result). */
    'plugin:dsh-workflow/progress/agent-image': ProgressAgentImage
    /** Progress: the first meaningful task line a foreign child received. */
    'plugin:dsh-workflow/progress/agent-title': ProgressAgentTitle
    /** Progress: a foreign child worked while the house rule was on (no run to join). */
    'plugin:dsh-workflow/progress/violation': ProgressViolation
  }
}

/**
 * The old `tool-workflow/*` names for the nine facts above, retired when the
 * channel moved to plugin records.
 *
 * The harness rejects a log whose `ignorable != true` event has a type outside
 * its known set, so those old names can no longer be written — but old sessions
 * already carry them, and the fold must still read them. This maps each old name
 * to its replacement; anything unmapped is returned unchanged.
 */
const PROGRESS_RECORD_RENAMES: Readonly<Record<string, string>> = {
  'tool-workflow/run-start': PROGRESS_RUN_START,
  'tool-workflow/agent-start': PROGRESS_AGENT_START,
  'tool-workflow/agent-end': PROGRESS_AGENT_END,
  'tool-workflow/run-end': PROGRESS_RUN_END,
  'tool-workflow/summary-final': PROGRESS_SUMMARY_FINAL,
  'tool-workflow/summary-rejected': PROGRESS_SUMMARY_REJECTED,
  'tool-workflow/guardian-start': PROGRESS_GUARDIAN_START,
  'tool-workflow/guardian-finding': PROGRESS_GUARDIAN_FINDING,
  'tool-workflow/guardian-end': PROGRESS_GUARDIAN_END,
}

/**
 * Fold one recorded progress type to its current name.
 *
 * @param type - the type a session event carries.
 * @returns the `plugin:dsh-workflow/progress/*` replacement for a retired
 * `tool-workflow/*` name, or the input unchanged for anything else.
 */
export function normalizeProgressRecord(type: string): string {
  return PROGRESS_RECORD_RENAMES[type] ?? type
}

/** Payload of {@link PROGRESS_RUN_START} (`ToolWorkflowRunStartData`). */
export interface ProgressRunStart {
  runId: string
  name: string
}

/** Payload of {@link PROGRESS_AGENT_START} (`ToolWorkflowAgentStartData`). */
export interface ProgressAgentStart {
  runId: string
  seq: number
  label: string
  phase?: string
  childId: string
}

/** Payload of {@link PROGRESS_AGENT_END} (`ToolWorkflowAgentEndData`). */
export interface ProgressAgentEnd {
  runId: string
  seq: number
  outcome: WorkflowAgentOutcome
}

/** Payload of {@link PROGRESS_RUN_END} (`ToolWorkflowRunEndData`). */
export interface ProgressRunEnd {
  runId: string
  stopReason: WorkflowStopReason
}

/** Payload of {@link PROGRESS_SUMMARY_FINAL}: which summary draft is the shipped one. */
export interface ProgressSummaryFinal {
  runId: string
  /** 1-based draft number that passed the summary gate. */
  draft: number
}

/** Payload of {@link PROGRESS_SUMMARY_REJECTED}: the gate rejected every draft. */
export interface ProgressSummaryRejected {
  runId: string
  /** How many drafts the gate judged and rejected (1-based count, never a winner). */
  drafts: number
  /** The last stage that failed, in the gate's own two words. */
  stage: 'check' | 'verify'
  /** That stage's reason, one bounded line. */
  reason: string
}

/** The reason bound on {@link PROGRESS_SUMMARY_REJECTED}: the same one the marker uses. */
export const PROGRESS_SUMMARY_REJECTED_REASON_CHARS = 300

/**
 * The stop reason the GUI node is closed with, derived from the *task-level* result.
 *
 * `run-end` is the only progress event whose payload this plugin authors, and the
 * stock panel turns it straight into the node's status word
 * (`statusFromStopReason`, `@deepseek-ai/dsh-client-ui-workflow-run/lib/client.js:508-514`:
 * `completed` → 已完成). The engine's own stop reason says only that *the program
 * finished*, which is exactly the case where a verifier rejected the work: the script
 * returns a `failed` report through the normal return path, so the engine reports
 * `completed` while no task passed. Forwarding that stop reason unchanged is what
 * would render "任务已完成" for a rejected run (Issue #22, P1-1 semantic red line).
 *
 * The rule therefore reads the report, which is the only source of a task verdict:
 *
 * - every task verified (`status: 'completed'`) → `completed`, so the node reads 已完成;
 * - a report exists but is `partial`/`failed` → `error` (the node reads 失败, never 已完成);
 * - no report at all (invalid report, engine error, timeout) → `error`, because a run
 *   that produced nothing a user can read has not passed anything;
 * - `cancelled` / `error` from the engine are kept verbatim: they are already truthful.
 *
 * `partial` has no word of its own in the stock dictionary, so it is reported as
 * `error`: a task team where one task failed must never read as a finished one.
 * @param engineStop - the stop reason the engine settled on.
 * @param reportStatus - final status of the report this run returned, when it returned one.
 * @returns the stop reason to record on `run-end`.
 */
export function progressStopReason(
  engineStop: WorkflowStopReason,
  reportStatus: FinalStatus | undefined,
): WorkflowStopReason {
  if (engineStop !== 'completed') return engineStop
  return reportStatus === 'completed' ? 'completed' : 'error'
}

/** One member row as the engine reports it. */
export interface ProgressMember {
  seq: number
  label: string
  /** Progress group; omitted when the call declares none. */
  phase?: string
  childId: string
}

/** One member settlement. */
export interface ProgressMemberEnd {
  seq: number
  outcome: WorkflowAgentOutcome
}

/** The recording surface one run uses; every method is safe to call and never throws. */
export interface WorkflowProgressRecorder {
  /** Announce the run; this is the event that creates the GUI node. */
  runStart(run: { readonly id: string, readonly meta: { readonly name: string } }): void
  /** Announce the plan this run will execute; a run this recorder did not announce is dropped. */
  planAnnounce(runId: string, tasks: readonly ProgressPlanAnnounceTask[]): void
  /** Add one member row to the run's node. */
  agentStart(runId: string, member: ProgressMember): void
  /** Settle one member row (matched by `seq`). */
  agentEnd(runId: string, member: ProgressMemberEnd): void
  /** Close the node with its terminal status. */
  runEnd(runId: string, stopReason: WorkflowStopReason): void
  /** Mark which summary draft the run shipped (the one that passed the gate). */
  summaryFinal(runId: string, draft: number): void
  /** Announce that every draft was rejected, with the last failing stage and its reason. */
  summaryRejected(runId: string, rejected: { drafts: number, stage: 'check' | 'verify', reason: string }): void
  /** Stop recording and drop any buffered events. */
  dispose(): void
}

/**
 * A buffered engine event that arrived before its run was adopted.
 *
 * `engine.start()` is synchronous in 0.2.1-rc.2, but the caller awaits it, so a
 * microtask can run the script's first `agent()` call before the returned run is
 * ours to record. Buffering by run id closes that window without guessing: an
 * event for a run that is never adopted is simply dropped, because another
 * plugin instance owns it.
 */
type PendingEvent =
  | { type: typeof PROGRESS_AGENT_START, member: ProgressMember }
  | { type: typeof PROGRESS_AGENT_END, member: ProgressMemberEnd }

/** Runs kept in the pre-adoption buffer; bounded because foreign runs pass through it. */
const PENDING_RUN_LIMIT = 8
/** Engine events kept per buffered run, in arrival order. */
const PENDING_EVENT_LIMIT = 64

/**
 * Child sessions this plugin's own engine opened.
 *
 * The foreign-child bridge (`src/external.ts`) reads every live subagent session's events,
 * and the engine's children are subagents too: without this set each workflow call would
 * appear twice on the progress page — once as the member row this recorder wrote, once as
 * a translated "foreign" child.
 *
 * The registry is process-wide and keyed by child id because the two writers never meet:
 * the recorder learns a child id while writing its row, the bridge sees the child's events
 * in its own session. It is bounded and never shrinks otherwise: the engine disposes a
 * child before the batched `agent-end` reaches this recorder, so a set built at settlement
 * time would already have lost the id it needs to answer.
 */
const OWNED_CHILD_LIMIT = 256
const ownedChildren = new Set<string>()
const ownedChildOrder: string[] = []

/** Remember one child session the workflow engine opened (bounded, oldest forgotten first). */
export function rememberOwnedChild(childId: string): void {
  if (typeof childId !== 'string' || childId === '' || ownedChildren.has(childId)) return
  ownedChildren.add(childId)
  ownedChildOrder.push(childId)
  while (ownedChildOrder.length > OWNED_CHILD_LIMIT) {
    const dropped = ownedChildOrder.shift()
    if (dropped !== undefined) ownedChildren.delete(dropped)
  }
}

/** Whether one child session was opened by this plugin's own workflow engine. */
export function isOwnedChild(childId: string): boolean {
  return ownedChildren.has(childId)
}

/**
 * Parent sessions with a workflow-engine child spawn in flight, counted per parent.
 *
 * The registry above answers only after the engine's row lands, and a child's first
 * event can beat that row — the race that wrote one 外部子代理 row beside every engine
 * row in the panel-fixes-37 sample. The spawn seam (`labeledSubagents` in
 * `src/team-engine.ts`) marks the parent here before it starts a child and releases
 * after the receipt names the child, so the foreign-child bridge can hold an unknown
 * child's row across that window instead of racing the claim.
 */
const pendingSpawns = new Map<string, number>()
const pendingSpawnReleaseListeners = new Set<(parentId: string) => void>()

/** Subscribe to the moment one parent's complete engine-spawn window closes. */
export function onPendingEngineSpawnReleased(listener: (parentId: string) => void): () => void {
  pendingSpawnReleaseListeners.add(listener)
  return () => {
    pendingSpawnReleaseListeners.delete(listener)
  }
}

/** One engine child spawn began under this parent; the bridge holds unknown children until it settles. */
export function rememberPendingEngineSpawn(parentId: string): void {
  if (typeof parentId !== 'string' || parentId === '') return
  pendingSpawns.set(parentId, (pendingSpawns.get(parentId) ?? 0) + 1)
}

/** One engine child spawn settled (receipt or failure); the window closes at zero. */
export function releasePendingEngineSpawn(parentId: string): void {
  if (typeof parentId !== 'string' || parentId === '') return
  const count = pendingSpawns.get(parentId) ?? 0
  if (count <= 0) return
  if (count > 1) {
    pendingSpawns.set(parentId, count - 1)
    return
  }
  pendingSpawns.delete(parentId)
  // A snapshot, not the live set: a listener that unsubscribes another must not
  // change the iteration this release is walking.
  for (const listener of Array.from(pendingSpawnReleaseListeners)) {
    try {
      listener(parentId)
    } catch {
      // A recorder-specific replay failure must never break the engine's spawn path.
    }
  }
}

/** Whether a workflow-engine child spawn is in flight under this parent. */
export function hasPendingEngineSpawn(parentId: string): boolean {
  return typeof parentId === 'string' && pendingSpawns.has(parentId)
}

/**
 * Create the progress recorder for one run.
 *
 * Three rules, all inherited from the in-tree recorder and from t43:
 *
 * 1. **Only our own run id is written.** The engine's events are process-wide, so
 *    a concurrent or nested run (a subagent that starts its own workflow in its
 *    own session) shares this bus. Events are appended only for a run this
 *    recorder adopted, and each run gets its own session, so one run can never
 *    write a member row into another run's conversation.
 * 2. **A recording failure never affects the run.** Every append is contained;
 *    a session that refuses the write costs the panel entry, not the workflow.
 *    After a refusal that run stops recording (retrying a permanently failing
 *    append would spam the log for the rest of the run).
 * 3. **Concurrent and recursive runs stay independent.** State is per recorder,
 *    and one recorder owns exactly one run.
 *
 * Every fact goes through the plugin-record channel (`appendPluginRecord`): the
 * same shapes the old `tool-workflow/*` recorder wrote, but as ignorable records
 * the harness never rejects. The payload shapes are pinned by tests instead of a
 * dependency on the tool layer (which would drag the tool layer into the plugin's
 * dependency tree just to borrow type names).
 */
export function createWorkflowProgressRecorder(
  session: Session | undefined,
  logger: WorkflowLogger,
): WorkflowProgressRecorder {
  /** Run ids this recorder owns, mapped to the session they are recorded into. */
  const owned = new Map<string, Session>()
  /** Events that arrived before their run was adopted, in arrival order. */
  const pending = new Map<string, PendingEvent[]>()
  let disposed = false
  const append = (
    target: Session,
    type: typeof PROGRESS_RUN_START | typeof PROGRESS_AGENT_START | typeof PROGRESS_AGENT_END | typeof PROGRESS_RUN_END | typeof PROGRESS_SUMMARY_FINAL | typeof PROGRESS_SUMMARY_REJECTED | typeof PROGRESS_PLAN_ANNOUNCE,
    data: Record<string, unknown>,
  ): boolean => {
    try {
      appendPluginRecord(target, type, data as never)
      return true
    } catch (error) {
      logger.warn(`progress record dropped after ${type} append failed: ${redactError(error)}`)
      return false
    }
  }
  const adopt = (): Session | undefined => {
    if (session === undefined || typeof session.append !== 'function') return undefined
    return session
  }
  const deliver = (target: Session, runId: string, event: PendingEvent): boolean => {
    if (event.type === PROGRESS_AGENT_START) {
      const { seq, label, phase, childId } = event.member
      const delivered = append(target, PROGRESS_AGENT_START, {
        runId,
        seq,
        label,
        ...phase === undefined ? {} : { phase },
        childId,
      })
      // Claimed only after the row really landed: a refused append leaves the child looking
      // foreign, which costs one surplus card instead of hiding a real call.
      if (delivered) rememberOwnedChild(childId)
      return delivered
    }
    return append(target, PROGRESS_AGENT_END, { runId, seq: event.member.seq, outcome: event.member.outcome })
  }
  const buffer = (runId: string, event: PendingEvent): void => {
    const current = pending.get(runId)
    if (current === undefined) {
      // Oldest first: a foreign run never becomes ours, so its buffer is only
      // ever discarded — keep the map bounded so a busy process cannot grow it.
      if (pending.size >= PENDING_RUN_LIMIT) {
        const oldest = pending.keys().next()
        if (!oldest.done) pending.delete(oldest.value)
      }
      pending.set(runId, [event])
      return
    }
    if (current.length < PENDING_EVENT_LIMIT) current.push(event)
  }
  return {
    runStart(run) {
      if (disposed) return
      const target = adopt()
      if (target === undefined) return
      if (!append(target, PROGRESS_RUN_START, { runId: run.id, name: run.meta.name })) return
      owned.set(run.id, target)
      const buffered = pending.get(run.id)
      if (buffered !== undefined) {
        pending.delete(run.id)
        // Replay in arrival order: the panel matches `agent-end` to a member row
        // by `seq`, so a settlement that overtook its start still lands.
        for (const event of buffered) {
          if (!deliver(target, run.id, event)) {
            owned.delete(run.id)
            return
          }
        }
      }
    },
    agentStart(runId, member) {
      if (disposed) return
      const target = owned.get(runId)
      if (target === undefined) {
        buffer(runId, { type: PROGRESS_AGENT_START, member })
        return
      }
      if (!deliver(target, runId, { type: PROGRESS_AGENT_START, member })) owned.delete(runId)
    },
    agentEnd(runId, member) {
      if (disposed) return
      const target = owned.get(runId)
      if (target === undefined) {
        buffer(runId, { type: PROGRESS_AGENT_END, member })
        return
      }
      if (!deliver(target, runId, { type: PROGRESS_AGENT_END, member })) owned.delete(runId)
    },
    planAnnounce(runId, tasks) {
      if (disposed) return
      const target = owned.get(runId)
      // Same rule as `run-end`: a run this recorder did not announce gains no fact.
      // No buffering either, unlike `agent-start`: the announcement is ours (a host
      // call, or a log line parsed by its owner), never a process-wide engine event,
      // so it cannot arrive before `run-start`.
      if (target === undefined) return
      const bounded = boundPlanAnnounceTasks(Array.isArray(tasks) ? tasks : [])
      if (bounded.length === 0) return
      if (!append(target, PROGRESS_PLAN_ANNOUNCE, { runId, tasks: bounded })) owned.delete(runId)
    },
    runEnd(runId, stopReason) {
      if (disposed) return
      const target = owned.get(runId)
      // Never open a node here: a run we did not announce must not gain a `run-end`
      // the panel would fold into nothing.
      if (target === undefined) return
      append(target, PROGRESS_RUN_END, { runId, stopReason })
      owned.delete(runId)
    },
    summaryFinal(runId, draft) {
      if (disposed) return
      const target = owned.get(runId)
      // Same rule as `run-end`: only a run this recorder announced gains a fact.
      if (target === undefined) return
      const position = Number.isFinite(draft) ? Math.trunc(draft) : 0
      if (position < 1) return
      if (!append(target, PROGRESS_SUMMARY_FINAL, { runId, draft: position })) owned.delete(runId)
    },
    summaryRejected(runId, rejected) {
      if (disposed) return
      const target = owned.get(runId)
      // Same rule as `summaryFinal`: no announced run, no fact.
      if (target === undefined) return
      const drafts = Number.isFinite(rejected.drafts) ? Math.trunc(rejected.drafts) : 0
      if (drafts < 1) return
      if (rejected.stage !== 'check' && rejected.stage !== 'verify') return
      const reason = typeof rejected.reason === 'string' ? rejected.reason.trim() : ''
      // A rejection with no reason is the half-fact this event exists to replace: drop it
      // rather than claim "every draft was rejected, and we will not say why".
      if (reason === '') return
      const bounded = reason.length <= PROGRESS_SUMMARY_REJECTED_REASON_CHARS
        ? reason
        : reason.slice(0, PROGRESS_SUMMARY_REJECTED_REASON_CHARS)
      if (!append(target, PROGRESS_SUMMARY_REJECTED, { runId, drafts, stage: rejected.stage, reason: bounded })) owned.delete(runId)
    },
    dispose() {
      disposed = true
      owned.clear()
      pending.clear()
    },
  }
}

/**
 * Persist one dispose observation, then announce it on the diagnostics channel.
 *
 * Best effort by construction: this runs *inside* the plugin disposer, where the
 * session service may already be gone, so a refusal costs the record and never
 * the cancellation that follows it.
 */
export function recordDispose(
  session: Session | undefined,
  record: DisposeRecord,
  logger: WorkflowLogger,
): boolean {
  if (session === undefined || typeof session.append !== 'function') return false
  try {
    appendPluginRecord(session, DISPOSE_RECORD, record)
    return true
  } catch (error) {
    logger.warn(`dispose record not persisted: ${redactError(error)}`)
    return false
  }
}

/** A step a plugin-written assistant row may attach to. */
export interface OpenStep {
  turn: number
  step: number
}

/**
 * The step currently open in the session log, or `undefined` when none is.
 *
 * DSH's token meter replays the journal with one hard pairing rule: an
 * `assistant/message` is legal only between a `step/start` and its `step/end` for
 * the same `(turn, step)` (`@deepseek-ai/dsh-token-meter` 0.2.1-rc.2,
 * `advanceMeasurement`: `assistant/message at seq N has no matching step/start
 * event`). A row written outside one is not a cosmetic oddity: the first replay
 * throws, and because the fold cursor never advances past the offending seq, every
 * later replay throws at that same seq.
 *
 * That is the whole of the `/compact` failure measured in
 * `scripts/repro-compact.mjs`: `BasicCompactionEngine.compactNow()` measures
 * before it selects a range, so a single out-of-step row makes `/compact` fail on
 * a session that otherwise looks healthy, and makes automatic compaction fail the
 * same way (silently — `agent/pre-step` only warns and continues the turn).
 *
 * `turn/end` and any `step/end` close the pair: the plugin's question is "may I
 * append *now*", so anything short of an unambiguously open step counts as closed.
 *
 * @param session - session whose own log is read; a session without `ownEvents`
 *   (a test double) reports no open step.
 * @returns the open `(turn, step)`, or `undefined`.
 */
export function openStepOf(session: Session): OpenStep | undefined {
  try {
    const events = (session as unknown as { ownEvents?: () => unknown[] }).ownEvents?.() ?? []
    let open: OpenStep | undefined
    for (const event of events) {
      const type = (event as { type?: unknown }).type
      const data = (event as { data?: { turn?: unknown, step?: unknown } }).data
      if (type === 'step/start' && typeof data?.turn === 'number' && typeof data?.step === 'number') {
        open = { turn: data.turn, step: data.step }
      } else if (type === 'step/end' || type === 'turn/end') {
        open = undefined
      }
    }
    return open
  } catch {
    return undefined
  }
}

/** The assistant source a plugin row carries; `model` names which row it is. */
export interface PluginRowSource {
  provider: string
  model: string
}

/**
 * Append one assistant row attributed to this plugin, but only inside an open step.
 *
 * Every assistant row this plugin writes goes through here, so the token meter's
 * pairing rule (see {@link openStepOf}) has exactly one place to hold. When no step
 * is open the row is *refused*, not relocated: the `(turn, step)` a closed turn
 * recorded is not an open pair either, and a row invented under a later step would
 * read as model output the model never produced.
 *
 * A refused row costs the reader one line; writing it costs the session its
 * compaction, which is the trade this function exists to make in the other
 * direction.
 *
 * @param session - target session; absent means nothing to write.
 * @param text - row text, already composed and redacted by the caller.
 * @param source - attribution carried on the row.
 * @param logger - receives one line either way; never a silent drop.
 * @param label - which row this is, for the log line.
 * @returns true when the row is in the session surface.
 */
export function appendAssistantInStep(
  session: Session | undefined,
  text: string,
  source: PluginRowSource,
  logger: WorkflowLogger,
  label: string,
): boolean {
  if (session === undefined || typeof session.append !== 'function') return false
  const step = openStepOf(session)
  if (step === undefined) {
    logger.info?.(`${label} skipped: no open step to attach an assistant row to`)
    return false
  }
  try {
    session.append('assistant/message', {
      turn: step.turn,
      step: step.step,
      message: createAssistantMessage({
        content: [{ type: 'text', text }],
        source,
      }),
      stream: [],
    }, { surfaceOp: 'append' })
    return true
  } catch (error) {
    logger.warn(`${label} not written: ${redactError(error)}`)
    return false
  }
}

/**
 * Persist a turn terminal that had no open step to attach to.
 *
 * Written only as the fallback for a refused assistant row: the reader loses the
 * rendered line either way, but the reason and any verified partial work stay in
 * the session log instead of being dropped on the floor. Best effort, like every
 * other record here — a session that refuses the write costs the record only.
 *
 * @param session - target session; absent means nothing to write.
 * @param text - terminal text; redacted and bounded before it is stored.
 * @param logger - receives the failure when the record cannot be written.
 * @returns true when the record is in the session log.
 */
export function recordTerminal(
  session: Session | undefined,
  text: string,
  logger: WorkflowLogger,
): boolean {
  if (session === undefined || typeof session.append !== 'function') return false
  try {
    appendPluginRecord(session, TERMINAL_RECORD, { v: 1, text: ledgerText(text, 4000) })
    return true
  } catch (error) {
    logger.warn(`terminal record not persisted: ${redactError(error)}`)
    return false
  }
}

/**
 * Write the one-shot interruption notice into the session whose run was cut.
 *
 * Two shapes were considered and one was measured (t45):
 *
 * - `user/message` with this plugin's own source kind is the durable, honest
 *   shape, and it is what the gate uses for a relayed report — but the stock Web
 *   conversation **does not render** a user row whose source is not `user`
 *   (measured: the event is in the log at seq 13 with `surfaceOp: 'append'`, and
 *   the transcript shows nothing between the last turn and DSH's own "Task
 *   stopped" block).
 * - `assistant/message` is the shape this plugin already uses to deliver a
 *   composed answer outside a live turn (`deliverAppend`), and the transcript
 *   renders it as an ordinary assistant row.
 *
 * So the notice is written as an assistant row attributed to the plugin
 * (`provider: 'dsh-workflow'`, `model: 'workflow-notice'`) and carries a
 * `[dsh-workflow]` prefix, so a reader can tell it apart from anything the model
 * generated. It also enters the surface, which is deliberate: the next turn then
 * knows the mandatory workflow is off instead of silently assuming it ran.
 *
 * What that shape may not do is land outside an open step (see
 * {@link appendAssistantInStep}): a disposal runs after the turn ended, so the row
 * is refused there and the interruption survives only in the dispose record
 * (`DISPOSE_RECORD`: trigger, call site, interrupted run ids). Losing the rendered
 * line is the deliberate half of that trade — the rendered line used to cost the
 * session its compaction, permanently.
 */
export function appendUnloadNotice(
  session: Session | undefined,
  text: string,
  logger: WorkflowLogger,
): boolean {
  const written = appendAssistantInStep(
    session,
    text,
    { provider: 'dsh-workflow', model: 'workflow-notice' },
    logger,
    'unload notice',
  )
  // A disposal runs after the turn ended, so the row is normally refused; the
  // notice's own sentence is then kept in the terminal record rather than dropped.
  // The return value answers "did the notice reach the session", not "was a chat
  // row rendered", so the dispose record's notice count stays truthful.
  return written || recordTerminal(session, text, logger)
}

// ---------------------------------------------------------------------------
// Settlement: telling the caller, instead of leaving it to poll (P1-4)
// ---------------------------------------------------------------------------

/**
 * Record type owned by this plugin: one background run's settlement.
 *
 * The registry keeps a settled run queryable, but a query is a read the caller
 * has to remember to make, as often as it likes. A record is a fact the
 * conversation owns instead: it survives a fork, it outlives the registry's
 * retention window, and a reader of the session log (the progress page, an
 * operator, the next turn) sees that a run ended without asking the plugin
 * anything. The payload names the three things such a reader needs — which run,
 * what verdict, and where the report is — and nothing else.
 */
export const SETTLED_RECORD = 'plugin:dsh-workflow/run-settled'

/**
 * How the caller was told about a settlement.
 *
 * `wake` means an idle caller was woken with a new turn; `step` means a busy
 * caller has the notice queued for its next step, so no extra turn was spent;
 * `none` means nobody was told — no agent, no inbox, a delivery the runtime
 * refused, or a caller that was already parked on this run with a bounded wait
 * and received the settlement in its own tool result. Recorded beside the run
 * because "was this pushed, or is a reader expected to poll" is exactly the
 * question this record exists to answer.
 */
export type SettledNotice = 'wake' | 'step' | 'none'

/** Payload of {@link SETTLED_RECORD}: one settled background run, as a reader can use it. */
export interface SettledRecord {
  /** Record schema version owned by this plugin. */
  v: 1
  /** Run number the admission handed back; the id every later read uses. */
  runId: string
  /** The conversation that owns the run, when the call carried one. */
  sessionId?: string
  /** The run's own verdict. `running` is never a settlement and is never written. */
  status: Exclude<BackgroundRunStatus, 'running'>
  /** ISO 8601 admission time. */
  startedAt: string
  /** Wall-clock milliseconds from admission to settlement. */
  elapsedMs: number
  /** The objective the run was given, redacted and bounded. */
  objective: string
  /** True when the run returned a validated report; the report itself stays in the registry. */
  report: boolean
  /** That report's task tally; absent when the run returned no report at all. */
  tasks?: { total: number, verified: number }
  /** Why the run produced no report; present only when it produced none. */
  error?: string
  /** True when the plugin unloaded while the run was live. */
  cancelled?: boolean
  /** How the caller was told (see {@link SettledNotice}). */
  notice: SettledNotice
}

/**
 * The message source a settlement notice carries.
 *
 * A producer declares its own kind — the harness has no shared `plugin` kind —
 * and the chat renders an unknown kind as an ordinary trigger row rather than as
 * something the human typed. `form: 'notice'` with a one-line `summary` is the
 * harness's own vocabulary for "a one-off account of something that just
 * happened", which is exactly what this is.
 */
/** How much of the objective a settlement notice quotes back to the caller. */
export const SETTLED_NOTICE_OBJECTIVE_CHARS = 120

/**
 * The party a settlement notice is delivered to: the caller's live agent.
 *
 * Structural rather than the `Agent` type on purpose. This plugin is a bundle
 * that ships against one released host and is loaded by others, so every member
 * it uses is optional here and checked at the call site: a host whose agent has
 * no inbox costs the notice, never the run. The two methods mirror
 * `@deepseek-ai/dsh-agent`'s runtime face (`followup` wakes an idle driver,
 * `inject` queues for the next pre-step without waking one).
 */
export interface SettledNoticeAgent {
  /** `idle` or `running`; only an idle agent is woken with a new turn. */
  readonly status?: string
  /** Queue the notice as its own follow-up turn and wake the driver. */
  followup?(message: UserMessage): void
  /** Queue the notice for the next pre-step without waking the driver. */
  inject?(message: UserMessage): void
}

/** Everything one settlement announcement needs; every field is already resolved by the caller. */
export interface SettledAnnouncement {
  /** The session the run belongs to; the settlement record is written here. */
  session: Session | undefined
  /** The caller's live agent, or absent when the runtime exposes none. */
  agent: SettledNoticeAgent | undefined
  /** The settled view, read from the registry after the run reached its final state. */
  view: BackgroundRunView
  /** That view's elapsed time, formatted by the caller so one formatter owns the wording. */
  elapsed: string
  /** The query tool's name, so the notice names the read that gets the report. */
  statusToolName: string
  /**
   * True when a bounded wait was parked on this run when it landed.
   *
   * That caller's tool result carries the settlement, so a notice would repeat
   * it: the record is still written (a reader of the log still learns the run
   * ended) but nobody is told a second time.
   */
  alreadyWatched: boolean
  logger: WorkflowLogger
}

/** Keep one notice line short enough to read and long enough to identify the run. */
function noticeText(value: string, max: number): string {
  return redactSecrets(value).replace(/\s+/g, ' ').trim().slice(0, max)
}

/**
 * The one line a caller reads when its run settles.
 *
 * It always names the run id and the read that returns the report, because the
 * notice's whole job is to replace "call the query tool again and see". The
 * objective is quoted back, bounded, so a caller holding several live runs knows
 * which one this is — that correlation used to cost a query per run.
 * @param view - the settled run.
 * @param elapsed - its elapsed time, already formatted.
 * @param statusToolName - the query tool's registered name.
 * @returns the notice text.
 */
export function settledNoticeText(view: BackgroundRunView, elapsed: string, statusToolName: string): string {
  const objective = noticeText(view.objective, SETTLED_NOTICE_OBJECTIVE_CHARS)
  const head = `Workflow run ${view.runId} settled (${view.status}, ${elapsed})${objective === '' ? '' : `: "${objective}"`}.`
  if (view.cancelled === true) {
    return `${head} The plugin was unloaded while it ran, so its state is gone.`
  }
  if (view.report === undefined) {
    const cause = noticeText(view.error ?? '', 200)
    return `${head} No report was produced${cause === '' ? '' : ` (${cause})`}; `
      + `read what the plugin kept with ${statusToolName} using run_id=${view.runId}.`
  }
  return `${head} Read the report with ${statusToolName} using run_id=${view.runId}.`
}

/**
 * The record one settlement writes, or nothing when there was no settlement.
 *
 * Pure and exported: the payload is the contract between this plugin and every
 * reader of the session log, so it can be checked without building a session.
 * @param view - the settled run.
 * @param notice - how the caller was told.
 * @returns the payload, or `undefined` for a run that is still going.
 */
export function settledRecordOf(view: BackgroundRunView, notice: SettledNotice): SettledRecord | undefined {
  // Narrowed through a const, so the verdict this payload states is the view's own
  // narrowed type rather than a second declaration of it.
  const status = view.status === 'running' ? undefined : view.status
  if (status === undefined) return undefined
  const tasks = view.report === undefined
    ? undefined
    : {
        total: view.report.tasks.length,
        verified: view.report.tasks.filter(task => task.status === 'verified').length,
      }
  return {
    v: 1,
    runId: view.runId,
    ...view.sessionId === undefined ? {} : { sessionId: view.sessionId },
    status,
    startedAt: view.startedAt,
    elapsedMs: Math.max(0, Math.trunc(view.elapsedMs)),
    objective: ledgerText(view.objective, 400),
    report: view.report !== undefined,
    ...tasks === undefined ? {} : { tasks },
    ...view.error === undefined ? {} : { error: ledgerText(view.error, 400) },
    ...view.cancelled === true ? { cancelled: true } : {},
    notice,
  }
}

/**
 * Compose the notice message the caller receives, or nothing when the runtime
 * refuses the shape (a source union this host does not extend, say).
 * @param input - the announcement.
 * @returns the message, or `undefined` when it could not be composed.
 */
function composeSettledNotice(input: SettledAnnouncement): UserMessage | undefined {
  try {
    return createUserMessage({
      content: [{ type: 'text', text: settledNoticeText(input.view, input.elapsed, input.statusToolName) }],
      source: {
        kind: 'dsh-workflow',
        form: 'notice',
        summary: boundContextSummary(`workflow run ${input.view.runId} settled: ${input.view.status}`),
      },
    })
  } catch (error) {
    input.logger.warn(`settlement notice not composed: ${redactError(error)}`)
    return undefined
  }
}

/**
 * Deliver the notice to the caller, and say how it went.
 *
 * Two deliveries, one rule: an idle caller is woken, because a completion the
 * model never learns about is the polling problem this change exists to remove;
 * a busy caller has the notice queued for its next step instead, because that
 * step is already going to happen and spending a whole extra turn on it would
 * be the plugin's choice, not the caller's. This is the host's own mechanism —
 * `@deepseek-ai/dsh-agent`'s runtime face, the same one the host's background
 * job tool uses to announce its settlements — not a bus this plugin invents.
 *
 * Nothing here can throw into the run: a delivery the runtime refuses costs the
 * notice (and is logged as such), not the result the run already produced.
 * @param input - the announcement.
 * @returns how the caller was told.
 */
function deliverSettledNotice(input: SettledAnnouncement): SettledNotice {
  const agent = input.agent
  if (agent === undefined) return 'none'
  const message = composeSettledNotice(input)
  if (message === undefined) return 'none'
  try {
    if (agent.status === 'idle' && typeof agent.followup === 'function') {
      agent.followup(message)
      return 'wake'
    }
    if (typeof agent.inject === 'function') {
      agent.inject(message)
      return 'step'
    }
  } catch (error) {
    input.logger.warn(`settlement notice not delivered: ${redactError(error)}`)
    return 'none'
  }
  return 'none'
}

/**
 * Announce one settled run: tell the caller, then write the fact down.
 *
 * Both halves are best effort and independent — a session that refuses the
 * record still delivers the notice, and an agent that refuses the notice still
 * leaves the record — so a reader can always find out that the run ended, and
 * usually also finds out why they were told.
 * @param input - the announcement.
 * @returns how the caller was told.
 */
export function announceSettledRun(input: SettledAnnouncement): SettledNotice {
  if (input.view.status === 'running') return 'none'
  const notice = input.alreadyWatched ? 'none' : deliverSettledNotice(input)
  const record = settledRecordOf(input.view, notice)
  if (record === undefined) return notice
  const session = input.session
  if (session === undefined || typeof session.append !== 'function') return notice
  try {
    appendPluginRecord(session, SETTLED_RECORD, record)
  } catch (error) {
    input.logger.warn(`settlement record not persisted: ${redactError(error)}`)
  }
  return notice
}
