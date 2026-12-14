/**
 * 报告文案：中英两版 / the report's copy, in both shipped languages.
 *
 * The rendered report used to be English only — every field label, every status
 * word, the audit trail's whole scaffolding — so an operator whose interface runs
 * in Chinese got a Chinese progress page and an English result. That is the
 * mixed-language delivery this module exists to end: the report is now written in
 * the interface's language, and both variants are defined here, side by side, so a
 * label can never be added to one and forgotten in the other.
 *
 * Two rules decide what belongs here and what does not:
 *
 * - **Prose and labels are copy; record values are data.** A status word a reader
 *   reads (`verified`), a plan provenance (`caller`), a failure category
 *   (`infrastructure`) are translated. A route label, a command, a path, a digest,
 *   a `check=pass verify=pass` marker are record values: they are quoted verbatim
 *   in both languages, because a translated command is a wrong command.
 * - **The English variant is byte-identical to what the report printed before.**
 *   `src/carryover.ts` parses a rendered report back out of the transcript by its
 *   English signatures (`DSH Workflow: STATUS`, `Objective:`, `Confirmed
 *   evidence:`, …), and `renderReport` therefore defaults to `en`. The Chinese
 *   variant is display text on the tool surface: it is what a caller reads, it is
 *   never appended to a session as a `dsh-workflow` report message, so
 *   cross-round carry-over keeps reading the one shape it was written for.
 *
 * @see renderReport in `src/report.ts`
 * @see renderAuditTrail in `src/report-audit.ts`
 */
import type { FailureCategory, FailureClass, FinalStatus, PlanReport, StopCause } from './types.js';
/** Language a rendered report is written in. */
export type ReportLang = 'zh' | 'en';
/** The two shipped languages, in the order the settings page lists them. */
export declare const REPORT_LANGUAGES: readonly ReportLang[];
/** Resolve a language from an untrusted value; anything but `en` stays Chinese. */
export declare function resolveReportLang(value: unknown): ReportLang;
/** The status words a report row may print. */
type TaskStatus = 'verified' | 'failed' | 'blocked';
/**
 * Every string the report and the audit trail print.
 *
 * Functions rather than templates where the two languages order the sentence
 * differently (Chinese joins a name to its reason with `：`, English with `: ` and
 * a space before the reason), so neither variant has to bend around the other's
 * grammar.
 */
export interface ReportCopy {
    /** `DSH Workflow: COMPLETED` */
    header(status: FinalStatus): string;
    /** `Objective: …` */
    objective(text: string): string;
    /** `Plan: caller; 3 tasks; 2 verified` (singular at one) */
    plan(source: PlanReport['source'], tasks: number, verified: number): string;
    /** `Wave reason: …` */
    waveReason(reason: string): string;
    /** `Failures: 1 infrastructure, 2 quality` */
    failures(entries: string): string;
    /** One entry of the failures line: `2 quality`. */
    failureEntry(count: number, category: FailureCategory): string;
    /** `Plan failure: budget-exhausted (configuration)` */
    planFailure(klass: FailureClass, category?: FailureCategory): string;
    /** `Wave 2/3:` */
    wave(at: number, total: number): string;
    /** `- a: verified (2 attempts) — title` */
    taskRow(id: string, status: TaskStatus, attempts: number, title: string): string;
    /** `  incomplete (quality): reason` */
    incompleteRow(category: FailureCategory | undefined, reason: string): string;
    /** `(no failure reason recorded)` — a failed row with an empty error. */
    failureReasonMissing: string;
    /** `(the synthesizer returned no text)` — a blank summary under `Final answer:`. */
    summaryEmpty: string;
    /** `Confirmed evidence:` */
    confirmedHeading: string;
    /** `- a: criterion → evidence` */
    confirmedRow(taskId: string, criterion: string, evidence: string): string;
    /** `Incomplete:` */
    incompleteHeading: string;
    /** `- a (quality): reason` */
    incompleteItem(taskId: string, category: FailureCategory | undefined, reason: string): string;
    /** `Final answer:` */
    finalAnswerHeading: string;
    /** `Summary review: …` */
    summaryReview(review: string, suffix: string): string;
    /** The shipped/rejected suffix of the summary review line. */
    summaryShipped(draft: number): string;
    /** The rejected suffix, naming the stage and its reason. */
    summaryRejected(drafts: number, stage: string, reason: string): string;
    /** `Synthesis: model narrative unavailable (…); the report above is complete` */
    synthesisUnavailable(error: string): string;
    /** `Model routes: …` */
    modelRoutes(entries: string): string;
    /** `Deadline: 900000 ms per run (enforced by the plugin)` */
    deadline(ms: number): string;
    /** `Child budget: … ms per call (…)` */
    childBudget(ms: number): string;
    /** `Route switches:` */
    routeSwitchesHeading: string;
    /** One failed-switch row. */
    routeSwitchRow(role: string, attempt: number, route: string, klass: string, reason: string): string;
    /** `Dead routes (two consecutive transport failures; live routes are tried first):` */
    deadRoutesHeading: string;
    /** One dead-route row. */
    deadRouteRow(route: string, klass: string, streak: number): string;
    /** `Route overflows (full lane yielded, not failures):` */
    overflowLocalHeading: string;
    /** `Route overflows (cross-run hint):` */
    overflowHintHeading: string;
    /** One local-yield row. */
    overflowRow(role: string, attempt: number, route: string, kind: 'full' | 'busy', skipped: string, waited: string): string;
    /** `Errors:` */
    errorsHeading: string;
    /** One error row. */
    errorRow(phase: string, category: FailureCategory | undefined, message: string): string;
    /** `Uncertainties:` */
    uncertaintiesHeading: string;
    /** `- a: text` */
    uncertaintyRow(taskId: string, text: string): string;
    /** `Stop: …` */
    stop(narration: string): string;
    /** The `- … +N more (see the canonical structured result)` line. */
    moreRows(count: number): string;
    /** The truncation marker that closes a report cut at `MAX_RENDER_CHARS`. */
    truncated: string;
    /** `inherit`, the route word for a role with no chain. */
    inherit: string;
    /** A status word for the report header. */
    statusWord(status: FinalStatus): string;
    /** A task row's status word. */
    taskStatusWord(status: TaskStatus): string;
    /** A plan provenance word. */
    planSourceWord(source: PlanReport['source']): string;
    /** A failure category word. */
    categoryWord(category: FailureCategory): string;
    /** A failure class word. */
    failureClassWord(klass: FailureClass): string;
    /** A stop cause word, for the audit trail's data line. */
    stopCauseWord(cause: StopCause): string;
    audit: {
        /** The trail's opening sentence. */
        title: string;
        /** `Status: PARTIAL` */
        status(text: string): string;
        /** `Objective (full): …` */
        objectiveFull(text: string): string;
        /** `Schema: dsh-workflow/v1` */
        schema(text: string): string;
        /** `Plan: source=…; tasks=…` */
        plan(text: string): string;
        /** `Plan failure: …` */
        planFailure(klass: string, category: string, reason: string): string;
        /** `Plan splits (3):` */
        planSplits(count: number): string;
        /** `Plan waves` section heading. */
        planWaves: string;
        /** `Plan replans` section heading. */
        planReplans: string;
        /** `Limits: …` */
        limits(text: string): string;
        /** `Chains: …` */
        chains(text: string): string;
        /** `Calls (12 recorded child calls, in order):` */
        calls(count: number): string;
        /** `Synthesis: …` */
        synthesis(text: string): string;
        /** `Stop cause: deadline` */
        stopCause(cause: string): string;
        /** `Guard settlement: …` */
        guardSettlement(findings: number, terminated: number): string;
        /** `Guardian findings` section heading: the rows behind the settlement count. */
        guardianFindings: string;
        /** One finding row: `seq 3 "执行 3" — timeout — rescue — at 1765… ms — reason`. */
        guardianFindingRow(seq: number, label: string, signal: string, action: string, atMs: number, reason: string): string;
        /** `Tasks (3):` */
        tasks(count: number): string;
        /** `Dead routes` section heading. */
        deadRoutes: string;
        /** `Confirmed evidence` section heading. */
        confirmed: string;
        /** `Incomplete` section heading. */
        incomplete: string;
        /** `Errors` section heading. */
        errors: string;
        /** `Uncertainties` section heading. */
        uncertainties: string;
        /** The closing line of an untruncated trail. */
        complete: string;
        /** The closing line of a truncated trail. */
        truncatedAt(max: number): string;
        /** The `Attempt N` word that opens one attempt row. */
        attempt(number: number): string;
        /** `Execution: completed — summary` */
        execution(status: string, summary: string): string;
        /** `Verification: pass — confidence high` */
        verification(verdict: string, confidence: string): string;
        /** `Failure: x (category) — reason` */
        failure(klass: string, category: string, reason: string): string;
        /** `Attempt error: …` */
        attemptError(detail: string): string;
        /** `Task a — title — VERIFIED` */
        task(id: string, title: string, status: string): string;
        /** `  Task objective: …` */
        taskObjective(text: string): string;
        /** `  Expected output: …` */
        expectedOutput(text: string): string;
        /** `  Acceptance criteria (2): …` */
        acceptance(count: number, text: string): string;
        /** `  Context: …` */
        context(text: string): string;
        /** `  Constraints: …` */
        constraints(text: string): string;
        /** `  Writes paths: …` / unlisted / none declared */
        writesPaths(value: string): string;
        /** The two fixed values of {@link writesPaths}. */
        writesPathsUnlisted: string;
        writesPathsNone: string;
        /** `  Origin goal: …` */
        originGoal(text: string): string;
        /** `  Task error: …` */
        taskError(text: string): string;
        /** `- plan task a "title": objective=…; expected output=…` */
        planTask(id: string, title: string, objective: string, expected: string): string;
        /** `  wave=2` */
        wave(value: number): string;
        /** `depends on=…` */
        dependsOn(text: string): string;
        /** `origin goal=…` */
        originGoalInline(text: string): string;
        /** `version 2 at wave 1 — applied — reason — added: …` */
        replan(version: number, wave: number, decision: string, reason: string, added: string, updated: string, removed: string, reordered: string): string;
        /** The two words of the replan row's `reordered` field. */
        yes: string;
        no: string;
        /** `none`, the empty id-list value. */
        none: string;
        /** `(no reason recorded)` */
        noReason: string;
        /** `(empty)`, the empty wave value. */
        emptyWave: string;
        /** `wave 1: a, b` */
        waveRow(at: number, ids: string): string;
        /** `Audit trail complete.`'s counterpart for a trail that is not truncated. */
        executionStatus(status: string): string;
        /** A verifier criterion's met/not-met word. */
        met(met: boolean): string;
        /** A test or command row's status word. */
        commandStatus(status: string): string;
        /** A trail route-call outcome word. */
        outcome(ok: boolean, klass: string): string;
        /** The `task a` suffix of a call-trail row. */
        callTask(taskId: string): string;
        /** The `queued N ms` suffix of a call-trail row. */
        callQueued(ms: number): string;
        /** The `skipped busy: …` suffix of a call-trail row. */
        callSkipped(labels: string): string;
        /** A confidence word. */
        confidence(word: string): string;
        /** A verdict word (`pass` / `fail`). */
        verdict(word: string): string;
        /** A section heading for the audit trail's `section()` helper. */
        sectionHeading(heading: string, count: number): string;
        /** The children of one attempt row, one word each. */
        deliverables: string;
        evidence: string;
        tests: string;
        filesChanged: string;
        executionUncertainties: string;
        criteria: string;
        checkedEvidence: string;
        commands: string;
        issues: string;
        /** `planner chain 0 attempt 1 via a/b — ok` */
        callRow(role: string, chainIndex: number, attempt: number, route: string): string;
        /** One dead-route row of the audit trail: `a/b: server-error (2 in a row)` */
        deadRouteRow(route: string, klass: string, streak: number): string;
        /** `route a/b` */
        routeWord(route: string): string;
        /** `same-attempt resubmit` */
        resubmit: string;
        /** `judge re-fired` */
        judgeRetried: string;
        /** `passed` / `not passed` */
        passed(passed: boolean): string;
        /** The `criteria: a | b` entry of a plan task's inline field list. */
        criteriaInline(text: string): string;
        /** The `context=…`, `constraints=…` entries of the same list. */
        contextInline(text: string): string;
        constraintsInline(text: string): string;
        /** The `writes paths=…` entries of the same list. */
        writesPathsInline(value: string): string;
        writesPathsInlineUnlisted: string;
        writesPathsInlineNone: string;
    };
}
/** The copy table, by language. */
export declare const REPORT_COPY: Record<ReportLang, ReportCopy>;
/**
 * The sentences the two tools print *around* a report.
 *
 * These are not part of the report: they are the receipt a caller reads when
 * there is no report yet (`still running`), when the run ended without one, or
 * when a list of retained runs is asked for. They used to be English-only
 * template strings, which put an English receipt on a Chinese page even after the
 * report itself was translated — the exact mixed-language delivery this module
 * exists to end.
 */
export interface ReceiptCopy {
    /** `Workflow run wfg-3 is still running (12s). Check its result with dsh_workflow_status using run_id=wfg-3.` */
    stillRunning(runId: string, elapsed: string, statusTool: string): string;
    /** The admission's short form, where the caller already has the status tool. */
    stillRunningShort(runId: string, elapsed: string): string;
    /**
     * The clause added when a bounded wait ended with the run still going.
     * @param waited - how long the wait lasted.
     * @param asked - what the caller asked for, when it was longer than the cap.
     */
    waitEnded(waited: string, asked?: string): string;
    /** `Workflow run wfg-3 ended without a report: <cause>` */
    endedWithoutReport(runId: string, cause: string): string;
    /** `Workflow run wfg-3 produced no report: <cause>` */
    producedNoReport(runId: string, cause: string): string;
    /** `No workflow run is retained by this plugin instance.` */
    noneRetained: string;
    /** The settled run's heading: `Workflow run wfg-3 (completed, 12s):` */
    settled(runId: string, status: string, elapsed: string): string;
    /** The list row of one retained run. */
    listRow(runId: string, status: string, elapsed: string, objective: string): string;
    /** The fallback cause word when a view records none. */
    unknownCause: string;
    /** A report status word, matching the report's own vocabulary. */
    statusWord(status: FinalStatus): string;
}
/** The receipt copy table, by language. */
export declare const RECEIPT_COPY: Record<ReportLang, ReceiptCopy>;
export {};
//# sourceMappingURL=report-copy.d.ts.map