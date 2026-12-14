/**
 * Engine wiring: checkpointing attached to the workflow-run lifecycle.
 *
 * This module is the only place that connects the checkpoint schema
 * (`./schema.js`) and its atomic writer (`./writer.js`) to a live run started
 * through `ctx.workflowEngine.start` and to the plugin's disposal path. It owns
 * five obligations, and nothing else:
 *
 * 1. **Periodic checkpoints.** While a run is live, one host timer rewrites the
 *    run's checkpoint file on a fixed interval. The timer is `unref()`ed, so a
 *    checkpoint never keeps the process alive, and it exists only between
 *    `adopt()` and `finish()`/`unload()`/`dispose()` — an idle plugin (or an
 *    unmounted bundle row) owns no timer at all.
 * 2. **Terminal checkpoints.** `finish()` writes the run's final status and the
 *    report-derived rows (tasks, agents, evidence); `unload()` writes the
 *    `cancelled` shape that a plugin unload produces, before the runs are
 *    cancelled, because afterwards there is no run left to describe. A run cut
 *    before any report existed still carries the child calls the engine
 *    announced (see {@link ObservedChildCall}), so the file names the work that
 *    ran instead of saying nothing about it.
 * 3. **Host-side watchdog evidence.** Deadline and cancellation facts flow into
 *    `watchdog` from the host: the recorder's own clock against the deadline it
 *    was given, the engine's `workflow/end` stop reason, and the caller's own
 *    statements (`noteDeadline`/`noteCancel`/`finish`). Nothing is inferred from
 *    a child's self-report.
 * 4. **Five roles, no new ones.** Everything recorded about children comes from
 *    host-observable data — the report's own route trail — and a row whose role
 *    is not one of {@link HOST_ROLES planner, worker, verifier, supervisor, synthesizer} is
 *    dropped rather than given a label. Wiring never calls `agent()` and never
 *    starts a model turn: it costs zero model calls and adds zero roles.
 * 5. **Bounded retention.** The first adopted run in a process sweeps its own
 *    checkpoint directory once (`pruneCheckpoints`), removing only files past
 *    the retention window and temporary files a crashed write left behind. The
 *    sweep is fire-and-forget, warned-once and narrower than the resume window
 *    it must never undercut, so tidying cannot cost a run its seed or its start.
 *
 * What wiring deliberately does NOT do:
 * - It never touches the engine. It subscribes to the observe-only
 *   `workflow/*` events (`@deepseek-ai/dsh-workflow`) and reads the run object
 *   it is handed; it never starts, cancels or disposes a run. Cancellation stays
 *   with `src/run.ts` and `disposeActiveState`.
 * - It never claims engine-level resume. The shipped engine has no journaling or
 *   resume (`dsh-workflow/README.md`, limitations), so {@link resumeDecision}
 *   answers a *host* question — "should a new run be started from this file, and
 *   with which unfinished tasks?" — and says so in its reason string.
 * - It never writes what it cannot observe. Before a report exists the
 *   checkpoint says `plan.source: 'unavailable'` with no plan tasks — the plan
 *   lives inside the script — and records no evidence, which needs a verifier's
 *   verdict no host-side event carries. The one thing it *can* observe is the
 *   engine's `agent-start`/`agent-end` stream, and those calls are recorded as
 *   they were announced: no stage is guessed at, no outcome is invented, and no
 *   role is named that the call's own label did not name. `git` is written only
 *   when the caller supplies a provider; otherwise the schema default is recorded
 *   and must not be read as an observation.
 *
 * Durability and failure policy: every write goes through `writeCheckpoint`
 * (atomic rename + checksum) and at most one write per run is in flight at a
 * time, so a periodic tick and the terminal write can never race on the same
 * file. A failed write is a warning and a counter, never a failed run — recording
 * must not be able to break the work it records. After
 * {@link CHECKPOINT_WIRING_LIMITS.maxConsecutiveFailures} consecutive failures the
 * recorder stops retrying for that run **and says so once** (a read-only or full
 * disk then costs one explicit give-up line instead of a silent stop), so the
 * state is never mistakable for a healthy run.
 *
 * The limits a run records are held to the documented engine-hook envelope
 * ({@link ENGINE_HOOK_LIMITS}, derived from `HARD_LIMITS` in `src/config.ts`): a
 * caller that bypasses the config schema and hands the recorder a wider value gets
 * one visible warning at `adopt`, and the write itself is refused by
 * `buildCheckpoint`.
 */
import type { RoleName, WorkflowReport } from '../types.js';
import type { CheckpointGit, CheckpointInput, CheckpointLimits, CheckpointPhase, WorkflowCheckpoint } from './schema.js';
/** Wiring's own bounds. They bound the *rate* and *retention* of writes. */
export declare const CHECKPOINT_WIRING_LIMITS: {
    /** Periodic checkpoint interval; clamped into this range at construction. */
    readonly intervalMs: {
        readonly min: 1000;
        readonly max: 300000;
        readonly default: 30000;
    };
    /** Consecutive failed writes after which a recorder stops retrying. */
    readonly maxConsecutiveFailures: 3;
    /** How many distinct run ids one recorder keeps event rows for. */
    readonly rememberedRuns: 4;
    /**
     * Upper bound on child calls kept per run, so a runaway script cannot grow the
     * recorder's memory. The schema's own `maxAgents` bound is the ceiling a file
     * can carry, and the task rows are sliced to `maxTasks` separately; this is the
     * raw observation list both are derived from.
     */
    readonly observedCalls: 512;
    /**
     * Upper bound on the wait for the unload checkpoint. A disposer must finish;
     * an abandoned write is dropped (it never retries and starts no timer).
     */
    readonly unloadWriteTimeoutMs: 3000;
    /**
     * How recent a `running` checkpoint must be to count as possibly live, on its
     * own bounds: one second is the smallest age that says anything at all, and one
     * day is the longest a run may plausibly still be alive. It is deliberately
     * **not** the interval range: the interval bounds how often a file is rewritten
     * (seconds to minutes), while staleness asks a different question, and reusing
     * one clamp for both silently reinterpreted a caller's 10-minute staleness as
     * 5 minutes.
     */
    readonly staleAfterMs: {
        readonly min: 1000;
        readonly max: 86400000;
        readonly default: 120000;
    };
    /**
     * How old a checkpoint may be and still be replayed as a resume seed.
     *
     * This is the window, and it answers a question neither `staleAfterMs` nor
     * retention answers: `staleAfterMs` only asks whether a `running` file may
     * still be owned by a live process (seconds to a day), while retention
     * (`CHECKPOINT_PRUNE_LIMITS.retainMs` in `./writer.ts`, 30 days) only asks when
     * a file may be deleted. A crash is worth continuing for a week — days later
     * the code, the branch and the request have moved on, and replaying its seed
     * would tell a fresh run to re-drive work nobody asked for any more.
     * Deliberately narrower than retention, so a file the scan accepts is never one
     * the sweep is about to delete.
     */
    readonly resumeAgeMs: {
        readonly min: 3600000;
        readonly max: 2592000000;
        readonly default: 604800000;
    };
    /**
     * Files the synchronous status reader parses per call, newest mtime first.
     *
     * `/workflow status` identifies the newest window by statting directory entries, then
     * parses only that bounded window rather than walking a long history; the newest
     * run is the one being asked about, and an older file outside the window is not a
     * status answer worth stalling a command for.
     */
    readonly statusScan: 24;
};
/**
 * The only roles a checkpoint may name: the five the plugin already runs.
 *
 * Wiring records child calls from the report's route trail, so this list is a
 * guard, not a taxonomy: a route entry with any other role is dropped instead of
 * being recorded under an invented name (AGENTS.md: no new agent role).
 */
export declare const HOST_ROLES: readonly ["planner", "worker", "verifier", "supervisor", "synthesizer"];
/** Whether a value is one of {@link HOST_ROLES}. */
export declare function isHostRole(value: unknown): value is RoleName;
/** Caller-supplied location; an explicit `dir` wins over everything else. */
export interface CheckpointDirectoryOptions {
    dir?: string;
}
/**
 * Resolve the checkpoint directory.
 *
 * Same three-step rule as the memory archive (`src/memory/archive.ts`
 * `archiveDir`), for the same reason: a test, an e2e lane and a real operator all
 * need to point checkpoints at a scratch directory without a config key, and the
 * suite must never write into an operator's real `$DSH_HOME`.
 * @param options - caller options; `dir` wins over the environment.
 * @returns The absolute checkpoint directory.
 */
export declare function checkpointDir(options?: CheckpointDirectoryOptions): string;
/** Path of one run's checkpoint file. One file per run, atomically replaced. */
export declare function checkpointFile(runId: string, options?: CheckpointDirectoryOptions): string;
/**
 * Read the freshest readable checkpoint synchronously.
 *
 * `/workflow status` is a command handler: it settles a string in the same tick, so it
 * cannot await the async reader. The read is the same file, the same schema check
 * and the same integrity check the async path uses, just synchronous. Directory
 * entries are statted to establish true mtime order, but only the bounded newest
 * window is parsed; every failure (unreadable directory, half-written file,
 * checksum mismatch) returns `undefined` instead of throwing into the command.
 * @param options - directory override plus optional session/run filters.
 * @returns The newest whole checkpoint, or undefined when none is readable.
 */
export declare function readLatestCheckpointSync(options?: StatusReadOptions): {
    path: string;
    checkpoint: WorkflowCheckpoint;
} | undefined;
/** Options for the synchronous status reader. */
export interface StatusReadOptions extends CheckpointDirectoryOptions {
    /** Keep only a checkpoint written for this session. */
    sessionId?: string;
    /** When present, locate only this run instead of another concurrent run's checkpoint. */
    runId?: string;
}
/**
 * Map a script phase *title* (what `phase()` actually emits) to a checkpoint
 * phase, or `undefined` when the title is not one of this plugin's own labels.
 *
 * Both shipping languages are accepted because the title carries the localized
 * copy (`src/naming.ts` `phaseLabel`), and the bare English kind is accepted
 * because that is what the script source uses. An unrecognized title is dropped:
 * a stage row is evidence, and inventing one would make the file lie.
 * @param title - the `workflow/phase` title, verbatim.
 * @returns The matching checkpoint phase, or `undefined`.
 */
export declare function phaseFromTitle(title: unknown): CheckpointPhase | undefined;
/** What the host should do with a checkpoint it found. */
export type ResumeAction = 'resume' | 'wait' | 'none';
/** The host's answer, with the facts it was derived from. */
export interface ResumeDecision {
    action: ResumeAction;
    /** Why, in the shape a smoke note or a log line can quote verbatim. */
    reason: string;
    runId: string;
    /** Tasks that were not `verified` when the checkpoint was taken. */
    unfinished: string[];
    /** Context a fresh run may carry instead of restoring engine state. */
    seed: string;
}
export interface ResumeOptions {
    now?: number;
    /** Override how recent a `running` checkpoint must be to count as live. */
    staleAfterMs?: number;
}
/**
 * Whether {@link resumeDecision} is reached from a production entry point.
 *
 * **WIRED**: `src/run.ts` asks this question at startup (`findResumableCheckpoint`
 * below scans the run's checkpoint directory, and `runWorkflow` carries a `resume`
 * decision's `seed` as the run's carry-over context). The visible entry is
 * `runWorkflow` — every shipped path (the tool, the gate, a loop round) runs
 * through it, so it covers `/workflow` too.
 */
export declare const RESUME_DECISION_WIRING: {
    readonly wired: true;
    readonly entry: string | undefined;
    readonly note: "runWorkflow scans the checkpoint directory at startup and carries a resume seed as carry-over context";
};
/**
 * Decide what a host should do with one checkpoint.
 *
 * The engine cannot resume a run (no journaling, no resume — see the module
 * header), so `resume` never means "restore engine state". It means: start a new
 * run carrying `seed` as its context and re-drive `unfinished`, because the
 * verified rows in the file say which work is already done. `wait` is the honest
 * answer for a `running` checkpoint that may still be owned by a live process.
 *
 * Scope: this reads a *run* checkpoint (`dsh-workflow.checkpoint/v1`, written by
 * this module) and answers "should a host re-drive this run?". It is not the
 * task-by-task restore policy that `src/resume/` once held over a separate
 * document. That tree had no production caller and has been deleted; this
 * run checkpoint is the only artifact a "resume" here reads.
 *
 * A run the caller stopped is not re-driven. `run.cause` records how a run ended
 * early, and `cancelled` is the one value that means a person chose to stop it;
 * `unloaded` and `timeout` are accidents of the environment, where a later attempt
 * can legitimately succeed. A checkpoint that carries no cause keeps the older
 * answer (re-drive), because a missing field is not evidence of a deliberate stop.
 *
 * Wiring state: `runWorkflow` in `src/run.ts` calls
 * {@link findResumableCheckpoint} at startup and carries a `resume` decision's
 * `seed` as the run's carry-over context (see {@link RESUME_DECISION_WIRING}).
 * @param checkpoint - a verified checkpoint (as returned by `readCheckpoint`).
 * @param options - clock and staleness overrides.
 * @returns The decision, its reason, and the task ids a resume would re-drive.
 */
export declare function resumeDecision(checkpoint: WorkflowCheckpoint, options?: ResumeOptions): ResumeDecision;
/** One resumable checkpoint found on disk, with the decision it produced. */
export interface ResumableCheckpoint {
    /** Absolute path of the checkpoint file that answered `resume`. */
    path: string;
    /** The verified checkpoint itself (checksum already checked by the reader). */
    checkpoint: WorkflowCheckpoint;
    /** The `resume` answer for this file. */
    decision: ResumeDecision;
}
export interface CheckpointLister {
    /** File names directly inside the checkpoint directory (no recursion). */
    listCheckpointFiles(dir: string): Promise<string[]>;
    /** Modification time of one checkpoint file, in epoch milliseconds. `undefined` = skip the file. */
    checkpointMtimeMs(path: string): Promise<number | undefined>;
}
export interface FindResumableOptions extends ResumeOptions, CheckpointDirectoryOptions {
    /** Only consider checkpoints recorded for this session; others belong to other chats. */
    sessionId?: string;
    logger?: CheckpointLogger;
    /**
     * How old (by file mtime) a checkpoint may be and still seed a run. Defaults to
     * {@link CHECKPOINT_WIRING_LIMITS.resumeAgeMs}; a non-finite value falls back to
     * that default, and a finite one is clamped into the documented range.
     */
    maxResumeAgeMs?: number;
    /**
     * Filesystem access for the scan. Production passes nothing (real `readdir`
     * + `stat`, same as the recorder's writer). Tests pass a stub or an empty
     * directory, so a suite with fake timers or a shared home directory never
     * pays for — or sees — the real checkpoint folder.
     *
     * The scan also races itself against `timeoutMs` (default 2 s): the directory
     * listing and every file read share one budget, and a scan that cannot finish
     * in time answers "start fresh" instead of holding the run's startup open.
     * Fake-timer suites cannot advance past an in-flight fs syscall, and a cold
     * disk must never be able to starve the run's own deadline — so a slow scan
     * is a skipped scan, never a stuck start.
     */
    lister?: CheckpointLister;
    /**
     * Wall-clock budget for the whole scan in milliseconds. Defaults to 2 000;
     * `0` or negative disables the scan (answers `undefined` immediately), and
     * non-finite values fall back to the default. Tests with fake timers pass
     * `0` to skip the filesystem entirely; a shared home directory passes a
     * stub lister instead of the real folder.
     */
    scanTimeoutMs?: number;
}
/** Default wall-clock budget for one resume scan. */
export declare const RESUME_SCAN_TIMEOUT_MS = 2000;
/**
 * Scan the checkpoint directory for a file that answers `resume`.
 *
 * Read-only and fail-closed: an unreadable directory, a torn file, a
 * version the schema no longer accepts, or a file whose checksum no longer
 * matches is skipped, never thrown — the absence of a usable checkpoint is a
 * normal answer ("start fresh"), not a failed start.
 *
 * Files are read newest-first (by mtime, then by name for a stable order), and
 * the answer is decided by the **newest readable file that belongs to this
 * session**: `resume` replays its seed, and anything else (`completed`, `wait`,
 * nothing left to re-drive) ends the scan. Stepping past a finished run to an
 * older unfinished file would replay a seed whose outage is already over, on
 * every later run of the chat — the failure this rule exists to prevent. A file
 * older than {@link CHECKPOINT_WIRING_LIMITS.resumeAgeMs} is history and is not
 * replayed at all.
 *
 * When `sessionId` is given, files recorded for other sessions are skipped: one
 * chat's crash must never seed another chat's run, and another chat's newer file
 * must not end this chat's scan. A file with no recorded session (older builds
 * did not write one) is skipped when a session filter is active, for the same
 * reason.
 *
 * @param options - checkpoint directory (`dir`), clock, staleness and window overrides.
 * @returns the newest resumable checkpoint, or `undefined` when there is none.
 */
export declare function findResumableCheckpoint(options?: FindResumableOptions): Promise<ResumableCheckpoint | undefined>;
/**
 * The carry-over context one run starts with, from a caller value and a resume.
 *
 * Precedence is the whole rule and it is deliberately one-way:
 *
 * - a caller's non-blank `carryover` wins — it names this round's context, and a
 *   checkpoint from an older crash must not overwrite it;
 * - otherwise a `resume` answer turns into three lines (its measured reason, the
 *   unfinished task ids, the seed) so the planner sees what was already done;
 * - no resume, or a resume with a blank seed, means `undefined` and the request
 *   payload stays byte-identical to a first round.
 *
 * Lives here rather than inline in `runWorkflow` so the second half of the item
 * ("出事后不会自己接着跑") is testable without a whole run harness: the scan
 * (`findResumableCheckpoint`) and this composition are the two halves that have
 * to agree.
 *
 * @param callerCarryover - context the caller already compiled, if any.
 * @param resumed - the checkpoint the startup scan answered with, if any.
 * @returns the carry-over text, or `undefined` when the run starts fresh.
 */
export declare function resumeCarryover(callerCarryover: string | undefined, resumed: ResumableCheckpoint | undefined): string | undefined;
/** Minimal logger surface; matches `WorkflowLogger` in `src/run.ts` structurally. */
export interface CheckpointLogger {
    warn(message: string): void;
    info?(message: string): void;
}
/**
 * The observe-only side of a cordis context: `ctx.on(name, listener)` returning
 * a disposer function.
 *
 * Typed loosely on purpose. The concrete context types its events per plugin, and
 * naming them here would either duplicate that surface or force every caller to
 * cast; this module only ever needs "subscribe and get a disposer back", and it
 * contains every failure of that.
 */
export interface CheckpointEventSource {
    on?: unknown;
}
/** The engine run object, reduced to the identity wiring needs. */
export interface CheckpointRunHandle {
    id?: unknown;
    meta?: {
        name?: unknown;
    };
}
/** Successful write. */
export interface CheckpointWriteSuccess {
    ok: true;
    path: string;
    bytes: number;
    checksum: string;
    /** `true` when this write was the run's terminal one. */
    terminal: boolean;
}
/** Refused or failed write; the run continues regardless. */
export interface CheckpointWriteFailure {
    ok: false;
    /** `io`/`too-large`/`invalid`/`integrity` from the writer, or a wiring reason. */
    reason: string;
    detail?: string;
    terminal: boolean;
}
export type CheckpointWriteOutcome = CheckpointWriteSuccess | CheckpointWriteFailure;
/** What the caller knows when a run ends. */
export interface CheckpointFinish {
    /** The report the run produced, when it produced one. */
    report?: WorkflowReport;
    /** Engine stop reason, verbatim (`completed`/`cancelled`/`error`). */
    stopReason?: string;
    /** Cause the caller already classified (unloaded/cancelled/…). */
    cause?: string;
    /** True when the plugin unloaded underneath this run. */
    unloaded?: boolean;
}
/** Host-observed child counts. Diagnostics only; never a schema field. */
export interface CheckpointObservedAgents {
    started: number;
    failed: number;
    cancelled: number;
}
/** The recorder for one run. */
export interface RunCheckpointRecorder {
    /** Adopt the live engine run; starts the periodic timer. Idempotent. */
    adopt(run: CheckpointRunHandle): void;
    /** Record that the caller's deadline fired (host fact, not a child's claim). */
    noteDeadline(reason?: string): void;
    /** Record that the caller cancelled the run. */
    noteCancel(reason: string): void;
    /** Write the terminal checkpoint, then release the timer and listeners. */
    finish(outcome?: CheckpointFinish): Promise<CheckpointWriteOutcome | undefined>;
    /** Write the unload (`cancelled`) checkpoint, then release everything. */
    unload(reason: string): Promise<CheckpointWriteOutcome | undefined>;
    /** One periodic write. Called by the timer; exposed so a test can drive it. */
    tick(): Promise<CheckpointWriteOutcome | undefined>;
    /** The input the next write would use. Read-only snapshot for notes/tests. */
    snapshot(): CheckpointInput | undefined;
    /** Subscribe/dispose bookkeeping, for tests and notes. */
    readonly stats: CheckpointRecorderStats;
    /** Release the timer and every listener. Idempotent, never throws. */
    dispose(): void;
}
/** Observable recorder state. */
export interface CheckpointRecorderStats {
    runId?: string;
    /** Durable task identity latched at `adopt` (`run.meta.name`), redacted. */
    runName?: string;
    disposed: boolean;
    unloaded: boolean;
    writes: number;
    failures: number;
    lastPath?: string;
    /** Whether a periodic timer is currently armed. */
    timerArmed: boolean;
    /** Engine listeners currently held. */
    listeners: number;
    /**
     * `true` once the periodic loop gave up after
     * {@link CHECKPOINT_WIRING_LIMITS.maxConsecutiveFailures} consecutive failures.
     * Exposed so the give-up is a state a test can read, not only a log line.
     */
    writesStopped: boolean;
    /** Child calls announced and not yet settled (what an unload checkpoint records). */
    inFlight: number;
    agents: CheckpointObservedAgents;
}
export interface CheckpointRecorderOptions {
    /** The cordis context, for `workflow/*` subscription only. */
    eventSource?: CheckpointEventSource;
    logger?: CheckpointLogger;
    /** The plugin instance's `ActiveState`; enables the unload registry. */
    state?: object;
    /** Explicit directory (tests, e2e lanes); else the env/`$DSH_HOME` rule. */
    directory?: string;
    /** Periodic interval in milliseconds; clamped to the wiring range. */
    intervalMs?: number;
    /** The run's objective, already redacted by the caller. */
    objective: string;
    sessionId?: string;
    startedAtMs?: number;
    /** Limits the run actually used; recorded as data, never enforced here. */
    limits?: Partial<CheckpointLimits> & {
        maxTotalAgents?: number;
    };
    /** Host-side git facts, only when a caller can actually observe them. */
    git?: () => CheckpointGit | undefined;
    /** Carry-over digest the run was given; recorded as `minContext.source: caller`. */
    minContextDigest?: string;
    /** Clock seam. Defaults to `Date.now`. */
    now?: () => number;
    /** Timer seam. Defaults to `setInterval`/`clearInterval`. */
    schedule?: (fn: () => void, ms: number) => unknown;
    cancelSchedule?: (handle: unknown) => void;
    /**
     * Whether the first adopted run sweeps expired checkpoints out of its own
     * directory. Defaults to `true`; `false` is the seam for a caller that wants
     * the files kept (a suite inspecting a directory, an operator archiving runs).
     * The sweep is conservative and never deletes a recent file — see
     * {@link pruneCheckpoints}.
     */
    prune?: boolean;
    /**
     * The resume window the sweep's count cap must respect, matching what a
     * caller passes to `findResumableCheckpoint` (`maxResumeAgeMs` there).
     * Defaults to {@link CHECKPOINT_WIRING_LIMITS.resumeAgeMs} — the window the
     * scanner itself uses — so a sweep can never delete a checkpoint the scan
     * would still replay, whatever the directory count.
     */
    maxResumeAgeMs?: number;
}
/**
 * Create the checkpoint recorder for one run.
 *
 * The recorder subscribes to the engine's observe-only events immediately, but
 * attributes every row by the `info.id` in the event payload — so a record whose
 * run is not the adopted one is dropped instead of mis-filed, and no timer or
 * file exists until a run is actually adopted. When `state` is supplied the
 * recorder also joins that instance's unload registry, so
 * `disposeActiveState` can write one `cancelled` checkpoint per live run.
 * @param options - identity, location, limits and test seams.
 * @returns The recorder.
 */
export declare function createCheckpointRecorder(options: CheckpointRecorderOptions): RunCheckpointRecorder;
/** Join one instance's unload registry. Idempotent. */
export declare function registerCheckpointRecorder(state: object, recorder: RunCheckpointRecorder): void;
/** Leave one instance's unload registry. */
export declare function unregisterCheckpointRecorder(state: object, recorder: RunCheckpointRecorder): void;
/** How many recorders are currently registered for an instance (tests/diagnostics). */
export declare function registeredCheckpointRecorders(state: object): number;
/**
 * Write one terminal `cancelled` checkpoint per live run, then release every
 * recorder for this plugin instance.
 *
 * Called from `disposeActiveState` *before* the runs are cancelled, because after
 * the abort there is no longer a live run to describe. Never throws: an
 * unwritable checkpoint must not be able to stop an unload, and the timeout keeps
 * a slow disk from holding the disposer open.
 * @param state - the plugin instance's `ActiveState`.
 * @param cause - how the unload happened, recorded as `run.cause` and `watchdog.cancelReason`.
 * @param logger - optional diagnostics sink.
 * @returns How many recorders were unloaded (0 for an idle plugin).
 */
export declare function unloadCheckpointRecorders(state: object, cause: string, logger?: CheckpointLogger): Promise<number>;
//# sourceMappingURL=wiring.d.ts.map