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
import { pathsOverlap } from './paths.js';
import { redactError } from './redact.js';
/** How many finished runs stay queryable. Active runs are never dropped. */
export const FIXED_BACKGROUND_RETENTION = 20;
/** One registry per plugin instance, created with the lifetime state. */
export class BackgroundRuns {
    records = new Map();
    seq = 0;
    retention;
    constructor(retention = FIXED_BACKGROUND_RETENTION) {
        this.retention = Math.max(1, Math.trunc(retention));
    }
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
    admit(admission, start, settle) {
        const runId = `wfg-${++this.seq}`;
        let resolveDone;
        const done = new Promise(resolve => { resolveDone = resolve; });
        // Cross-run overlap (P1-8): compared against the runs still going *before* this
        // record joins them, so a run is never matched against itself. A run that
        // declared no paths is compared against nothing and nothing is compared with it.
        const warnings = admission.writesPaths === undefined
            ? []
            : this.crossRunOverlaps(runId, admission.writesPaths);
        const record = {
            runId,
            sessionId: admission.sessionId,
            objective: admission.objective,
            startedAtMs: Date.now(),
            settled: false,
            cancelled: false,
            done,
            resolveDone,
            promise: Promise.resolve(),
            ...admission.writesPaths === undefined ? {} : { writesPaths: admission.writesPaths },
            ...warnings.length === 0 ? {} : { warnings },
            ...settle === undefined ? {} : { settle },
        };
        this.records.set(runId, record);
        record.promise = this.run(record, start);
        return this.viewOf(record);
    }
    /** The detached body: never throws, always settles the record once. */
    async run(record, start) {
        try {
            const outcome = await start();
            record.outcome = outcome;
        }
        catch (error) {
            record.error = redactError(error);
        }
        finally {
            record.settled = true;
            record.finishedAtMs = Date.now();
            // A shutdown may have removed the record while this run was settling; the
            // record still resolves its own promise so a waiter is released.
            record.resolveDone();
            this.announce(record);
            this.prune();
        }
    }
    /**
     * Tell the admission's one listener that this run is done.
     *
     * The listener is the plugin's own announcement path, documented not to throw;
     * if it does anyway the containment is still right, because the run has already
     * produced its result and a failed announcement must not turn a completed run
     * into a failed one.
     * @param record - the record that just settled.
     */
    announce(record) {
        const settle = record.settle;
        if (settle === undefined)
            return;
        // An unload already settled this record and dropped it (see shutdown()): the
        // plugin is going away, so there is nobody left to tell. The interruption is
        // recorded elsewhere (plugin:dsh-workflow/dispose).
        if (record.cancelled)
            return;
        try {
            settle(this.viewOf(record), (record.watchers ?? 0) > 0);
        }
        catch {
            // Nothing to say here: this registry has no logger, and the run is already final.
        }
    }
    /** Drop the oldest finished records past the retention window. */
    prune() {
        const finished = [...this.records.values()].filter(record => record.settled);
        if (finished.length <= this.retention)
            return;
        finished
            .sort((left, right) => (left.finishedAtMs ?? 0) - (right.finishedAtMs ?? 0))
            .slice(0, finished.length - this.retention)
            .forEach(record => this.records.delete(record.runId));
    }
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
    crossRunOverlaps(runId, writesPaths) {
        if (writesPaths.length === 0)
            return [];
        const out = [];
        for (const record of this.records.values()) {
            if (record.settled)
                continue;
            const theirs = record.writesPaths;
            if (theirs === undefined || theirs.length === 0)
                continue;
            const shared = [];
            for (const mine of writesPaths) {
                for (const other of theirs) {
                    if (!pathsOverlap(mine, other))
                        continue;
                    if (!shared.includes(mine))
                        shared.push(mine);
                }
            }
            if (shared.length === 0)
                continue;
            out.push(`run ${runId} declares writes to ${listPaths(shared)}, overlapping run ${record.runId} `
                + `(started ${new Date(record.startedAtMs).toISOString()}) which declares ${listPaths(theirs)}; `
                + 'the plugin serializes tasks inside one run only, so these two runs can write the same path at the same time '
                + '(nothing was blocked and nothing was queued)');
            if (out.length >= CROSS_RUN_WARNING_LIMIT)
                break;
        }
        return out;
    }
    /**
     * Read one run.
     * @param runId - the run number from the admission.
     * @returns the view, or `undefined` when no such run is retained.
     */
    view(runId) {
        const record = this.records.get(runId);
        return record === undefined ? undefined : this.viewOf(record);
    }
    /** Every retained run: live ones first, then the most recently finished. */
    list() {
        return [...this.records.values()]
            .sort((left, right) => {
            if (left.settled !== right.settled)
                return left.settled ? 1 : -1;
            return right.startedAtMs - left.startedAtMs;
        })
            .map(record => this.viewOf(record));
    }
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
    async wait(runId, waitMs) {
        const record = this.records.get(runId);
        if (record === undefined)
            return undefined;
        if (record.settled || waitMs <= 0)
            return this.viewOf(record);
        // A caller parked here receives the settlement in its own tool result, so the
        // announcement is suppressed for this run: one settlement, one delivery. The count
        // comes back off in the `finally`, whether the run settled or the wait timed out: a
        // caller whose wait timed out was told "still running" and is holding nothing.
        record.watchers = (record.watchers ?? 0) + 1;
        let timer;
        try {
            await Promise.race([
                record.done,
                new Promise(resolve => {
                    timer = setTimeout(resolve, waitMs);
                    timer.unref?.();
                }),
            ]);
        }
        finally {
            if (timer !== undefined)
                clearTimeout(timer);
            record.watchers = Math.max(0, (record.watchers ?? 1) - 1);
        }
        return this.viewOf(record);
    }
    /**
     * Close the registry with the plugin: whatever is still live is marked
     * cancelled and every record is dropped.
     *
     * The cancellation itself is the disposer's job (`state.controller.abort()`
     * plus `run.cancel()` for started runs); this only makes the registry tell the
     * truth afterwards and releases any query waiting on a run that will never
     * settle under this instance.
     */
    shutdown() {
        for (const record of this.records.values()) {
            if (record.settled)
                continue;
            record.cancelled = true;
            record.settled = true;
            record.finishedAtMs = Date.now();
            record.resolveDone();
        }
        this.records.clear();
    }
    /** How many runs are still live; read by diagnostics only. */
    get activeCount() {
        let count = 0;
        for (const record of this.records.values())
            if (!record.settled)
                count += 1;
        return count;
    }
    viewOf(record) {
        const end = record.finishedAtMs ?? Date.now();
        const view = {
            runId: record.runId,
            status: record.settled
                ? record.outcome === undefined ? 'failed' : record.outcome.report.status
                : 'running',
            startedAt: new Date(record.startedAtMs).toISOString(),
            elapsedMs: Math.max(0, end - record.startedAtMs),
            objective: record.objective,
            ...record.sessionId === '' ? {} : { sessionId: record.sessionId },
            ...record.cancelled ? { cancelled: true } : {},
        };
        if (record.outcome !== undefined)
            view.report = record.outcome.report;
        else if (record.error !== undefined)
            view.error = record.error;
        if (record.warnings !== undefined && record.warnings.length > 0)
            view.warnings = record.warnings;
        return view;
    }
}
/** How many overlapping runs one admission may warn about. */
export const CROSS_RUN_WARNING_LIMIT = 3;
/** At most three paths, then a count, so a long declaration cannot flood a log line. */
function listPaths(paths) {
    const head = paths.slice(0, 3).join(', ');
    return paths.length <= 3 ? head : `${head} (+${paths.length - 3} more)`;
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
export function declaredWritePaths(tasks) {
    if (tasks === undefined || tasks.length === 0)
        return undefined;
    const out = [];
    for (const task of tasks) {
        const declared = task.writesPaths;
        if (!Array.isArray(declared))
            continue;
        for (const path of declared) {
            if (typeof path !== 'string' || path.trim() === '')
                continue;
            if (!out.includes(path))
                out.push(path);
        }
    }
    return out.length === 0 ? undefined : out;
}
//# sourceMappingURL=background.js.map