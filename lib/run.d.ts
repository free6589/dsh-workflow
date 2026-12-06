/**
 * Shared workflow-run lifecycle used by both entry points.
 *
 * The tool path (model-initiated) and the mandatory-entry gate (host-initiated)
 * must behave identically: same deadline handling, same active-run cap, same
 * report validation, same redaction, and the same honest failure reporting.
 */
import type { Context } from '@deepseek-ai/cordis';
import type { Agent } from '@deepseek-ai/dsh-agent';
import type { Session } from '@deepseek-ai/dsh-session';
import type { WorkflowRun } from '@deepseek-ai/dsh-workflow';
import type { NamingLanguage } from './naming.js';
import { BackgroundRuns } from './background.js';
import type { DeliveryView } from './delivery/index.js';
import type { DisposeRecord, ProgressPlanAnnounceTask } from './records.js';
import type { NormalizedTask, ResolvedConfig, WorkflowReport } from './types.js';
/**
 * Arm a run deadline without passing an overflowing delay to Node's timer API.
 *
 * Node clamps delays above {@link MAX_TIMER_DELAY_MS} to a near-immediate timer.
 * The config contract intentionally permits any safe non-negative integer, so long
 * deadlines are split into legal timer slices instead of silently becoming
 * unlimited. Returns a disposer that cancels the current slice and all future slices.
 */
export declare function armRunDeadline(deadlineMs: number, onDeadline: () => void): (() => void) | undefined;
/** Minimal logger surface used by the runtime modules. */
export interface WorkflowLogger {
    warn(message: string): void;
    /** Diagnostics channel; absent on a logger that only carries warnings. */
    info?(message: string): void;
}
/** Identity and timing of one run, kept so an unload can name what it cancelled. */
export interface ActiveRunInfo {
    runId: string;
    /** Session that owns the run; also the key of the per-session cap (P1-3). */
    sessionId: string;
    /** Session object, so a disposal can write the interrupted run's notice. */
    session?: Session;
    startedAtMs: number;
    /**
     * Route labels this run configured (C1 cross-run hint snapshot source).
     * Run-level estimate only: which chains exist, not live sub-call counts
     * (A16 — exact in-flight counts are invisible host-side).
     */
    routes?: string[];
}
/** Lifetime-scoped state shared by the tool and the gate. */
export interface ActiveState {
    disposed: boolean;
    pending: number;
    /** Epoch milliseconds at which the plugin instance was applied. */
    readonly createdAt: number;
    readonly controller: AbortController;
    readonly runs: Set<WorkflowRun>;
    /** Identity of every live run, keyed by the run the engine handed back. */
    readonly active: Map<WorkflowRun, ActiveRunInfo>;
    /** Admitted-but-not-yet-started runs per session id (the cap counts these too). */
    readonly starting: Map<string, number>;
    /** Set by {@link disposeActiveState}; read by the cancelled exit to name the cause. */
    unloadedAt?: number;
    /**
     * Runs admitted through the tool's background mode (requirement §8). The tool
     * returns a run number before the engine settles; this registry keeps that
     * run's result readable and is what the disposer closes so no record outlives
     * the plugin instance.
     */
    readonly background: BackgroundRuns;
    /**
     * Shutdown signals seen before disposal (t45). Empty means the unload happened
     * inside a live process — a settings toggle, a reload or a test — which is the
     * distinction the dispose record and the notice need.
     */
    signals?: string[];
}
/** Create the lifetime state owned by one plugin instance. */
export declare function createActiveState(): ActiveState;
/** Human-shaped elapsed time for a message a user may read (`14m38s`, `820ms`). */
export declare function formatElapsed(ms: number): string;
/** How many runs (started + starting) one session holds against its cap. */
export declare function activeCountOfSession(state: ActiveState, sessionId: string): number;
/**
 * Route labels one config puts into play, flattened across roles (C1 hint source).
 *
 * Five routed roles, in report order (`src/report.ts` `ROLE_NAMES`, the same
 * order `src/settings.ts` `ROLE_ORDER` uses): a run with a `roles.supervisor`
 * chain must contribute those labels too, or a busy supervisor lane is never
 * flagged to the next run (R8-hint).
 */
export declare function configRouteLabels(config: ResolvedConfig): string[];
/**
 * Approximate global busy snapshot (C1): route labels other live runs
 * configured, oldest run first. Run-level only — exact in-flight sub-call
 * counts are invisible host-side (A16), so this never claims semaphore
 * precision; the script only deprioritizes, never removes, flagged routes.
 */
export declare function snapshotBusyRoutes(state: ActiveState): string[];
/** Short label used in thrown messages and rendered failures. */
export declare function workflowLabel(config: ResolvedConfig): string;
/**
 * Rebuild a child's task-declared write paths from its phase header (B2 host
 * leg). Phase headers number tasks in plan order in both languages
 * (`任务 n · …` / `Task n · …`), and the caller-plan array is that order.
 * Unknown phases and planner-built (null) plans yield no paths — those
 * children keep the old budget-only rule, never a false alive.
 */
export declare function writesPathsForPhase(tasks: NormalizedTask[] | null, phase: string): string[];
/** Inputs the plugin disposer can offer about how it was reached. */
export interface DisposalContext {
    logger?: WorkflowLogger;
    /** Stack of the disposer call, used for attribution (t45, P0-1). */
    callSite?: string;
    /** Bounded drain performed before anything is cancelled. */
    drain?: Partial<UnloadDrainPolicy>;
    /**
     * How many child calls are still open. Defaults to the guardians registered
     * for `state` (`openRunGuardianChildren`); a test seam, never a switch.
     */
    openChildren?: (state: ActiveState) => number;
    /** The wait between two probes. Defaults to a real, `unref`ed timer. */
    sleep?: (ms: number) => Promise<void>;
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
    maxMs: number;
    /** How long with no open child before the drain believes it is done. */
    quietMs: number;
    /** How often the open-child count is re-read. */
    stepMs: number;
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
export declare function disposeActiveState(state: ActiveState, context?: DisposalContext): Promise<DisposeRecord>;
/** A combined signal plus the hook that releases its listeners. */
export interface CombinedSignal {
    signal: AbortSignal;
    dispose: () => void;
}
/**
 * Combine signals without depending on `AbortSignal.any` availability.
 *
 * The manual path registers one listener per source, so it also returns a
 * disposer: a long-lived plugin controller would otherwise accumulate a listener
 * per run and eventually trip the EventEmitter warning.
 */
export declare function anySignal(signals: AbortSignal[]): CombinedSignal;
/** Inputs for one workflow run. */
export interface RunWorkflowOptions {
    ctx: Context;
    config: ResolvedConfig;
    state: ActiveState;
    logger: WorkflowLogger;
    /** Agent that owns the run; it is the engine's parent and result surface. */
    agent: Agent;
    /** Fully composed objective (already redacted by the caller). */
    objective: string;
    /** Optional caller-supplied plan. */
    callerTasks?: NormalizedTask[];
    /**
     * Compiled earlier rounds of this session (v0.5), produced by
     * `src/carryover.ts`. Absent/empty on a first round, which keeps the request
     * payload identical to the pre-0.5 one.
     */
    carryover?: string;
    /** Extra cancellation sources (the tool's exec signal, or the gate's own). */
    signals?: AbortSignal[];
    /**
     * W-P2-1: with no deadline armed (`timeoutMs: 0`), how long the run waits for
     * the engine to settle after a caller abort before returning its own
     * cancelled report. Default {@link DEFAULT_CANCEL_SETTLE_MS}; tests set a
     * small value to keep the suite fast. Never used when a deadline is armed —
     * the deadline itself is the bound there.
     */
    cancelSettleMs?: number;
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
    steering?: {
        sessionId: string;
    };
    /**
     * The captain's three sheets (round-071), compiled and bounded by
     * `src/captain-memory.ts`. The planner and the boundary planner read it as
     * context; absent/empty on a first round, which keeps the request payload
     * byte-identical to the pre-memory one.
     */
    captainBrief?: string;
    /**
     * Filesystem access for the broken-run resume scan (see
     * `findResumableCheckpoint` in `src/checkpoint/wiring.ts`). Absent in
     * production: the real checkpoint directory is scanned. Tests pass an empty
     * stub or a scratch directory, so a suite with fake timers — or a shared
     * home directory full of other sessions' checkpoints — never pays for or
     * sees the real folder.
     */
    resumeLister?: import('./checkpoint/wiring.js').CheckpointLister | 'skip';
    /**
     * How non-timeout failures leave this function: the tool contract throws so a
     * caller sees an error, while the gate converts every failure into an explicit
     * failure report that it can show the user.
     */
    failureMode?: 'throw' | 'report';
}
/** Outcome of one run attempt: a validated report, or an explicit failure report. */
export interface RunOutcome {
    report: WorkflowReport;
    /** True when the run produced a validated `completed`/`partial` report. */
    ok: boolean;
    /** Failure cause for logs and record keeping, when `ok` is false. */
    cause?: string;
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
    delivery?: DeliveryView;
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
export declare function progressNamingLanguage(ctx: Context, mode?: NonNullable<ResolvedConfig['taskTitleLanguage']>, objective?: string): NamingLanguage;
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
export declare function parsePlanAnnounce(line: string): ProgressPlanAnnounceTask[] | undefined;
export declare function keepCancelledWork(value: unknown, objective: string, config: ResolvedConfig, phase: string, message: string): WorkflowReport | undefined;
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
export declare function assertRunCapacity(state: ActiveState, config: ResolvedConfig, agent: Agent): void;
/**
 * W-P2-1: how long a run with no deadline armed (timeoutMs = 0) waits for the
 * engine to settle after a caller abort. The abort listener has already asked
 * the engine to cancel; if the engine honours it, the normal cancelled branch
 * keeps whatever finished. A hung engine must not hang the caller with it, so
 * past this window the run returns its own cancelled report. Tests override
 * the window through {@link RunWorkflowOptions.cancelSettleMs}.
 */
export declare const DEFAULT_CANCEL_SETTLE_MS = 15000;
export declare function runWorkflow(options: RunWorkflowOptions): Promise<RunOutcome>;
//# sourceMappingURL=run.d.ts.map