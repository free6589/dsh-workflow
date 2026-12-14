/**
 * Background run registry (requirement §8: `dsh_workflow` only runs in the background).
 *
 * The tool used to own the whole run: `execute()` awaited `runWorkflow`, so the
 * conversation was busy for the entire run (a measured 12½ minutes) and the user
 * could not say anything else. The contract is now one mode only — the tool admits
 * a run, hands back a run number immediately, and the run continues on the plugin's
 * own lifetime (`ActiveState.controller`). There is no foreground variant to choose
 * from.
 *
 * What this module owns, and why it is a separate module:
 *
 * - **The run number.** It is minted here, before the engine has a run id of its
 *   own, because "return immediately" cannot wait for `workflowEngine.start` to
 *   finish its planner phase. The engine id is attached later, when known.
 * - **The result.** `runWorkflow` still resolves with a validated `RunOutcome`;
 *   this registry holds it so the query tool can answer after the turn is gone.
 *   Retention is bounded: finished runs beyond the window are dropped, so a
 *   long-lived profile cannot accumulate reports forever.
 * - **The announcement.** A settled run used to be discoverable only by asking
 *   (`dsh_workflow_status`), as often as the caller liked. An admission may now
 *   carry one callback, invoked exactly once when the run reaches its final
 *   state: that is the seam the plugin uses to tell its caller the run is done
 *   and to write the settlement record. This registry has no session, no logger
 *   and no policy about who to tell; what it guarantees is narrower and enough —
 *   once, after the verdict is final, and never at the cost of the run.
 *
 * - **Cancellation.** A run is cancelled by the plugin disposer (through
 *   `state.controller`), never by the turn that started it — that is the whole
 *   point of background mode. `shutdown()` marks whatever is still live as
 *   cancelled and clears the registry, so an unloaded plugin leaves no ownerless
 *   record behind and a pending query cannot hang on a dead run.
 * - **The declared write paths of a live run (P1-8).** When the switch
 *   `warnOnCrossRunWriteOverlap` is on, an admission carries the caller plan's
 *   declared write paths, and a later admission compares its own set against every
 *   run still going. This registry never blocks and never queues a run: the
 *   serialization this plugin performs stays inside one run (`mapLimitIsolated`),
 *   and the warning says so instead of implying a queue that does not exist.
 *
 * The registry never throws into the run: a rejection is recorded as the run's
 * error, which is what makes a failed admission queryable instead of lost.
 */
import type { RunOutcome } from './run.js';
import type { FinalStatus, WorkflowReport } from './types.js';
/** How many finished runs stay queryable. Active runs are never dropped. */
export declare const FIXED_BACKGROUND_RETENTION = 20;
/** `running` until the run settles, then the report's own verdict. */
export type BackgroundRunStatus = 'running' | FinalStatus;
/** What the query tool reads: one run, whether it is still going or already done. */
export interface BackgroundRunView {
    /** The run number the admission handed back; the key every later query uses. */
    runId: string;
    status: BackgroundRunStatus;
    /** ISO timestamp of admission. */
    startedAt: string;
    /** Wall-clock milliseconds since admission (frozen once settled). */
    elapsedMs: number;
    /** The objective as the caller sent it, bounded by the input limit already. */
    objective: string;
    /** The conversation that owns the run, when the agent exposed one. */
    sessionId?: string;
    /** The validated report, present only after the run settled with one. */
    report?: WorkflowReport;
    /**
     * Why the run produced no report (a refused admission, a start failure).
     * A settled run with a report never carries this: the report's `errors` are
     * the account there, and two accounts would let a reader pick the kinder one.
     */
    error?: string;
    /** True when the plugin unloaded while this run was live. */
    cancelled?: boolean;
    /**
     * Cross-run write-overlap warnings raised at admission (P1-8). Present only when
     * the switch is on and a run still in progress declared an overlapping path;
     * absent otherwise, so an ordinary run's view is byte-for-byte what it was.
     */
    warnings?: string[];
}
/** What an admission needs to know before the run starts. */
export interface BackgroundAdmission {
    sessionId: string;
    objective: string;
    /**
     * Declared write paths of the caller plan, already normalized, or absent when the
     * run declared none. Absent is **not** "writes everything": a run that declared
     * nothing is never compared, because silence is not evidence of an overlap.
     */
    writesPaths?: string[];
}
/**
 * One settlement callback: the run reached its final state, here is the view.
 *
 * Called once per run, after the view is final and before finished records are
 * pruned. A run cancelled by {@link BackgroundRuns.shutdown} is *not* announced:
 * the plugin is unloading, so there is nobody left to tell.
 *
 * `alreadyWatched` answers "was a caller parked on this run's settlement when it
 * landed?" — a bounded wait (`wait_ms`) is a read in flight, so its tool result
 * carries the settlement and a notice would only repeat it.
 */
export type BackgroundSettlement = (view: BackgroundRunView, alreadyWatched: boolean) => void;
/** One registry per plugin instance, created with the lifetime state. */
export declare class BackgroundRuns {
    private readonly records;
    private seq;
    private readonly retention;
    constructor(retention?: number);
    /**
     * Admit one run and start it detached.
     *
     * `start` is invoked synchronously, so admission work that happens before the
     * first `await` inside `runWorkflow` (capacity, unload) is already accounted
     * for by the time this returns; the caller's capacity pre-check is what turns
     * those into a thrown tool error instead of a phantom run number.
     * @param admission - session and objective the run belongs to.
     * @param start - the real run, usually `() => runWorkflow({...})`.
     * @param settle - called once with the final view; its failure is never the run's.
     * @returns the immediate view: a run number and `running`.
     */
    admit(admission: BackgroundAdmission, start: () => Promise<RunOutcome>, settle?: BackgroundSettlement): BackgroundRunView;
    /** The detached body: never throws, always settles the record once. */
    private run;
    /**
     * Tell the admission's one listener that this run is done.
     *
     * The listener is the plugin's own announcement path, documented not to throw;
     * if it does anyway the containment is still right, because the run has already
     * produced its result and a failed announcement must not turn a completed run
     * into a failed one.
     * @param record - the record that just settled.
     */
    private announce;
    /** Drop the oldest finished records past the retention window. */
    private prune;
    /**
     * Warnings for a run whose declared write paths overlap a run still in progress.
     *
     * One line per other run (`CROSS_RUN_WARNING_LIMIT` of them at most), naming the
     * paths that overlap so the reader sees which file is at risk. Only a *live* run
     * can overlap: a settled one is no longer writing, and a dropped record is gone.
     * This never blocks and never queues — the plugin serializes tasks inside one run
     * only — so the line says the two runs can write the same file at the same time
     * rather than implying somebody is waiting for a turn.
     * @param runId - the run being admitted.
     * @param writesPaths - its declared, normalized paths.
     * @returns The warning lines; empty when nothing overlaps.
     */
    private crossRunOverlaps;
    /**
     * Read one run.
     * @param runId - the run number from the admission.
     * @returns the view, or `undefined` when no such run is retained.
     */
    view(runId: string): BackgroundRunView | undefined;
    /** Every retained run: live ones first, then the most recently finished. */
    list(): BackgroundRunView[];
    /**
     * Wait up to `waitMs` for one run to settle, then answer with its view.
     *
     * This is the query tool's opt-in wait: the run is still background work, and a
     * caller that does not want to poll can ask for a bounded wait instead. The
     * timer is cleared when the run settles first, so a fake-timer test that
     * asserts on the remaining timer count is not tripped by a parked wait.
     * @param runId - the run number.
     * @param waitMs - maximum wait; `0` reads without waiting.
     * @returns the view, or `undefined` when the run is unknown.
     */
    wait(runId: string, waitMs: number): Promise<BackgroundRunView | undefined>;
    /**
     * Close the registry with the plugin: whatever is still live is marked
     * cancelled and every record is dropped.
     *
     * The cancellation itself is the disposer's job (`state.controller.abort()`
     * plus `run.cancel()` for started runs); this only makes the registry tell the
     * truth afterwards and releases any query waiting on a run that will never
     * settle under this instance.
     */
    shutdown(): void;
    /** How many runs are still live; read by diagnostics only. */
    get activeCount(): number;
    private viewOf;
}
/** How many overlapping runs one admission may warn about. */
export declare const CROSS_RUN_WARNING_LIMIT = 3;
/** One task's declaration as `normalizeCallerTasks` left it: normalized paths, or null. */
export interface DeclaredWriter {
    writesPaths?: string[] | null;
}
/**
 * The declared write paths of a caller plan, or `undefined` when it declared none.
 *
 * `undefined` is the "not compared" answer, and it is deliberately the same answer
 * for three different situations: no caller plan at all (the planner builds the
 * plan inside the run, so the host never sees its paths), no task carrying a
 * declaration, or every task declaring `[]`. Silence is not evidence of an
 * overlap — treating it as "writes everything" would fire a warning on every
 * planner-built run, which is the noise this switch must not add.
 *
 * A task that declared nothing inside a plan that declared something contributes
 * no paths: the comparison covers what was declared, and the warning never claims
 * the two runs together write nothing else.
 * @param tasks - the normalized caller plan, or `undefined`.
 * @returns Deduplicated normalized paths, or `undefined` when there is nothing to compare.
 */
export declare function declaredWritePaths(tasks: readonly DeclaredWriter[] | undefined): string[] | undefined;
//# sourceMappingURL=background.d.ts.map