/**
 * The "进度" conversation tab: the pure half.
 *
 * The tab renders the nine `plugin:dsh-workflow/progress/*` records this plugin's own recorder
 * writes (`src/records.ts`, `createWorkflowProgressRecorder`) as one horizontal track of
 * stage nodes, plus the two optional payloads a stream may carry:
 * `tool-workflow/stage-detail` (field values, read-only) and
 * `plugin:dsh-workflow/progress/summary-final` (which
 * summary draft the run actually shipped). Both only ever *add* to what a stream
 * without them renders. This module is the fold, the state precedence, the percentage and the detail
 * provenance, with no React, no DOM, no clock and no estimate, so every rule the browser
 * half applies can be tested here; `src/client/index.js` carries the same rules as
 * hand-written JavaScript (the host serves that bundle verbatim, so it cannot import this
 * file) and `test/client.spec.ts` pins the two apart from drifting.
 *
 * What the data can and cannot say (measured against DSH 0.2.1-rc.2, see
 * `docs/knowledge/DESIGN-progress-tab.md`):
 *
 * - `run-start` names the run; `agent-start` declares one child call (seq, label, phase,
 *   childId); `agent-end` settles one call by seq; `run-end` closes the run.
 * - Nothing in the stream declares a *plan*: there is no task total, no ETA, no verdict.
 *   The percentage is therefore settled rows over **declared rows** — the members the
 *   engine actually announced — and the copy says so. When no row was declared it is
 *   absent, never 0 %.
 * - A run that ended with a row it never settled is `blocked` and says so in its tooltip:
 *   the stream cannot tell a cancellation from a crash, so the tab does not guess one.
 * - `cancelled` is the engine's own outcome word, kept verbatim rather than re-derived.
 * - `failed` is a *current* failure. Attempts are rows, so a task that failed attempt 1 and
 *   verified on attempt 2 carries both rows; the later attempt replaces the earlier
 *   failure for the aggregate (card, segment, bar) the moment it starts — completing is
 *   not required — while the failed row keeps its own mark
 *   (`recoveredFailureSeqs`). Red therefore means "still broken now", never "was broken".
 */
import type { ProgressImageRef, ProgressPlanAnnounceTask } from './records.js';
/**
 * The twelve progress records the tab folds — and, in the bundle, the whitelist the host
 * routes the tab by.
 *
 * One name, two homes, one list: this copy is what {@link foldProgressRuns} reads, and
 * `src/client/index.js` carries the same constant (served verbatim, so it cannot import this
 * table) where it serves both its mirror of the fold and the tab's event routing, which
 * drops any event this list does not name. The two must agree entry for entry, and neither
 * half can see the other: an event named only here is routed away before the fold ever sees
 * it, an event named only there is handed over and silently ignored. Both failures are
 * invisible on screen, so `test/progress-tab.spec.ts` compares the shipped list with this
 * one and fails on a single missing or extra entry.
 *
 * Not every entry is a lifecycle step: `summary-final`, `summary-rejected` and
 * `plan-announce` only ever *add* a reading of a run (the draft that shipped, the verdict
 * that stopped it, the plan it will walk), and `agent-image` only ever *adds* pictures to
 * a row a foreign child already opened, and `violation` only *adds* a house-rule mark to a run. All five are still routed, because an event the
 * host never hands the tab cannot add anything either.
 *
 * The names moved house (from `tool-workflow/*` session events to
 * `plugin:dsh-workflow/progress/*` plugin records — same facts, same shapes, a channel
 * the harness never rejects); the semantics did not. Old sessions still carry the old
 * names, so {@link foldProgressRuns} folds every record through
 * `normalizeProgressRecord` (from `src/records.ts`) before it reads anything.
 *
 * `tool-workflow/stage-detail` is deliberately **not** here: it only ever *adds* field
 * values to a node and never decides a state, so it is not a lifecycle event and does not
 * belong in the routing list ({@link PROGRESS_DETAIL_EVENT_TYPE}).
 */
export declare const PROGRESS_EVENT_TYPES: readonly ["plugin:dsh-workflow/progress/run-start", "plugin:dsh-workflow/progress/agent-start", "plugin:dsh-workflow/progress/agent-end", "plugin:dsh-workflow/progress/summary-final", "plugin:dsh-workflow/progress/summary-rejected", "plugin:dsh-workflow/progress/plan-announce", "plugin:dsh-workflow/progress/guardian-start", "plugin:dsh-workflow/progress/guardian-finding", "plugin:dsh-workflow/progress/guardian-end", "plugin:dsh-workflow/progress/agent-image", "plugin:dsh-workflow/progress/agent-title", "plugin:dsh-workflow/progress/violation", "plugin:dsh-workflow/progress/run-end"];
/**
 * The optional detail payload, kept apart from {@link PROGRESS_EVENT_TYPES} on purpose.
 *
 * Track state comes from progress lifecycle events; Guardian findings only populate its side lane. This
 * one only ever *adds* field values to a node, so a stream without it renders exactly
 * what it rendered before. `createWorkflowProgressRecorder` does not write it today; the
 * tab reads it so that a recorder (or another bundle) that does write it is used instead
 * of being ignored — the detail ladder's level 1 is a real read path, not a placeholder.
 */
export declare const PROGRESS_DETAIL_EVENT_TYPE = "tool-workflow/stage-detail";
/**
 * The event that names the summary draft the run shipped.
 *
 * It is a member of {@link PROGRESS_EVENT_TYPES} — a tab the host never hands the event to
 * cannot mark the draft — but it is not a lifecycle step like the others: a chat row's label
 * is fixed at `agent-start` (the panel only ever matches an `agent-end` to it by `seq`), so
 * "this draft is the final one" cannot be said by renaming a row after the fact. It arrives
 * as its own fact once the gate has passed a draft, and the fold settles it onto the row
 * that landed. A stream without it renders exactly what it rendered before.
 */
export declare const PROGRESS_SUMMARY_FINAL_EVENT_TYPE = "plugin:dsh-workflow/progress/summary-final";
/**
 * The event that says the gate rejected every draft, with the last stage that failed.
 *
 * The sibling of {@link PROGRESS_SUMMARY_FINAL_EVENT_TYPE} and never its alternative: a
 * run either handed one draft in or handed none, so a stream carrying both is not ours
 * (the fold still has to read one, see {@link deriveProgressFlow}). A tab that has never
 * heard of this event renders a rejected run exactly as it did before — as a run with no
 * final draft — because the event only ever adds a reading of a gap it already saw.
 */
export declare const PROGRESS_SUMMARY_REJECTED_EVENT_TYPE = "plugin:dsh-workflow/progress/summary-rejected";
/** Registered conversation target of the progress view (namespaced so a collision throws). */
export declare const PROGRESS_VIEW_TARGET = "dsh-workflow-progress";
/** Conversation node kind owned by the tab (namespaced for the same reason). */
export declare const PROGRESS_NODE_KIND = "dsh-workflow-progress-run";
/** The five states the track colours; `cancelled` reuses the blocked colour. */
export type ProgressState = 'pending' | 'doing' | 'done' | 'blocked' | 'cancelled' | 'failed';
/** Where one detail field's value came from. */
export type DetailSource = 'stage-detail' | 'coordination' | 'not-reported';
/** The seven fields an AGENTS.md coordination block reports, in render order. */
export declare const DETAIL_FIELDS: readonly ["workCommit", "changes", "testsRun", "results", "localRuntimeVerified", "blockers", "nextAction"];
/** One of {@link DETAIL_FIELDS}. */
export type DetailFieldKey = (typeof DETAIL_FIELDS)[number];
/** One recorded `plugin:dsh-workflow/progress/*` record, in the shape a session reader gets it back. */
export interface ProgressEventRecord {
    readonly type: string;
    /** Session sequence number of the enclosing event, when known. */
    readonly seq?: number;
    /** Session time (epoch ms) of the enclosing event, when known. */
    readonly time?: number;
    readonly data: Readonly<Record<string, unknown>>;
}
/** One declared child call, with whatever settlement the stream carried. */
export interface ProgressMemberFact {
    /** Engine sequence number inside the run; the settlement key. */
    seq: number;
    /** Label recorded on `agent-start` (`执行`, `检查`, `任务 1 · …`). */
    label: string;
    /** Exact phase header recorded on `agent-start`, when the call declared one. */
    phase?: string;
    /** Child session the call opened. */
    childId: string;
    /** First meaningful line of the child's incoming task message, when available. */
    title?: string;
    /** Arrival order of the `agent-start`, used to keep plan order stable. */
    order: number;
    /** Session time of the start event, when known. */
    startedAt?: number;
    /** Session time of the settlement, when known. */
    endedAt?: number;
    /** Engine outcome (`completed` / `failed` / `cancelled` / …); absent while running. */
    outcome?: string;
    /**
     * Durable pictures this row produced, in arrival order.
     *
     * Only a foreign child's row carries them today: the engine's own children answer in
     * prose and their pictures live in the child's transcript, while a subagent another
     * entrance opened leaves its pictures as attachment references the bridge forwards
     * (`src/external.ts`). Absent — never `[]` — when the row produced none, so a stream
     * without them folds and renders exactly as it did before this record existed.
     */
    images?: ProgressImageRef[];
}
/**
 * Read the `images` array of one `agent-image` record, bounded and validated.
 *
 * A restored record may carry whatever an earlier build wrote, so nothing is trusted: a
 * reference short of its six facts, a media type the attachment service never stores, or a
 * duplicate id is dropped. A half-read reference would draw a thumbnail that can only fail
 * to load, which is worse than the honest absence the page already handles.
 * @param value - the record's `images` field.
 * @returns the valid references, in order, at most {@link PROGRESS_IMAGE_LIMIT}.
 */
export declare function readProgressImages(value: unknown): ProgressImageRef[];
/** A liveness intervention recorded by the Guardian (not a task-quality verdict). */
export interface ProgressGuardianFindingFact {
    seq: number;
    label: string;
    signal: 'timeout' | 'heartbeat-loss';
    action: 'cancel-run' | 'rescue' | 'observe';
    reason: string;
    atMs?: number;
}
/** The monitor's recorded lifecycle for one workflow run. */
export interface ProgressGuardianFacts {
    started: boolean;
    armed: boolean;
    budgetMs: number;
    ended: boolean;
    cancelled: boolean;
    findings: ProgressGuardianFindingFact[];
}
/** One house-rule violation: a foreign child worked while the switch was on. */
export interface ProgressViolationFact {
    /** Child session that did the work. */
    childId: string;
    /** Row label the page drew for it (`外部子代理` / `External subagent`). */
    label: string;
    /** Session time of the violation record, when known. */
    atMs?: number;
}
/** One run as the stream describes it. */
export interface ProgressRunFacts {
    runId: string;
    /** Run title from `run-start` (`任务团队`, `任务团队 · 3 个任务`). */
    name: string;
    /** Lowest session seq this run touched; the multi-run ordering key. */
    anchorSeq: number;
    /** Session time of `run-start`, when known. */
    startedAt?: number;
    /** Session time of `run-end`, when known. */
    endedAt?: number;
    /** Engine stop reason from `run-end`; absent while the run is open. */
    stopReason?: string;
    members: ProgressMemberFact[];
    /**
     * The plan the run announced, when the stream said so (see {@link PROGRESS_PLAN_ANNOUNCE}).
     *
     * Absent — never an empty list — when no announcement arrived: a run that never declared a
     * plan must render the band its calls built, and `plan: []` would claim a plan of no tasks.
     */
    plan?: ProgressPlanAnnounceTask[];
    /** Guardian liveness state, present only when this build recorded it. */
    guardian?: ProgressGuardianFacts;
    /**
     * House-rule violations recorded while this run was open.
     *
     * Absent — never an empty list — when none was recorded: a stream without them folds
     * and renders exactly as it did before this fact existed. The page shows the row the
     * child already owns plus one line saying it bypassed the rule; the record itself is
     * what makes the bypass durable across a reload.
     */
    violations?: ProgressViolationFact[];
    /** Level-1 detail payloads the stream carried for this run, in arrival order. */
    details: ProgressStageDetailFact[];
    /**
     * Draft number that passed the summary gate, when the stream said so.
     *
     * The row it names already carries the mark in its label (see
     * {@link PROGRESS_SUMMARY_FINAL_EVENT_TYPE}); the number stays here so a caller can
     * tell "no final draft was recorded" from "draft 1 was final".
     */
    summaryFinalDraft?: number;
    /**
     * The gate's all-rejected verdict, when the stream said so.
     *
     * The other half of the same story slot: "no final draft" and "every draft was
     * rejected, at this stage, for this reason" are different readings of a run that
     * handed in nothing, and only the second one lets the page say why.
     */
    summaryRejected?: {
        drafts: number;
        stage: 'check' | 'verify';
        reason: string;
    };
}
/** One spine stage of the track, in render order. */
export interface ProgressStageDefinition {
    /** Copy key suffix; also the stage identity in the model. */
    key: string;
    /**
     * Words that bind a recorded phase to this stage.
     *
     * A CJK token matches anywhere (`规划` is a word on its own). A token with Latin
     * letters matches **whole words only**, because a substring test reads `ui` inside
     * `build`, `tag` inside `stage`/`target` and `sync` inside `async` — the three false
     * hits measured on real phase headers.
     */
    tokens: readonly string[];
    /** The two ends of the track: process marks, never work. */
    edge: boolean;
}
/**
 * The track's fixed spine: this engine's own phases, in the order it runs them.
 *
 * The four work stages are the phase headers `src/naming.ts` actually emits for a staged
 * delivery job — `规划` / `执行` / `检查` / `汇总` (`phaseLabel`: plan, execute,
 * verify, synthesize) — plus one slot for the plan tasks themselves, which the
 * engine announces as `任务 n · 标题` (`taskGroupTitle`) and which land between `执行`
 * and `检查` because that is where the workers run. The final answer is relayed in the
 * turn's own message, never as a workflow child call,
 * so no `回答` event can ever reach this track — the spine does not list a stage no
 * event can fill. A stage whose token no recorded phase carries stays `pending` and
 * says it was not reported; a phase that names no stage becomes a node of its own, so
 * the spine never hides a declared phase.
 */
export declare const PROGRESS_STAGES: readonly ProgressStageDefinition[];
/** One capsule of the fixed chain a plan-task card shows. */
export interface ProgressChainStageDefinition {
    key: 'execute' | 'check' | 'review';
    /** Role labels (`naming.ts` `memberLabel`) that fill this capsule. */
    tokens: readonly string[];
}
/**
 * The fixed per-task chain, in render order: `执行` → `检查` → `复核`
 * (`worker` → `verifier` → `supervisor`).
 *
 * A task's rows arrive as role calls, so a card can say which gates a task actually
 * reached. The chain is fixed rather than derived from what arrived: a capsule no row
 * reached renders `pending` with a dashed border, because "the verify call never ran" is
 * a fact a reader needs, and a missing capsule would hide it.
 */
export declare const PROGRESS_CHAIN: readonly ProgressChainStageDefinition[];
/** One rendered capsule of a plan-task card's fixed chain. */
export interface ProgressChainSlot {
    key: ProgressChainStageDefinition['key'];
    /** Rows of the card that fill this capsule, in plan order (more than one on a retry). */
    members: ProgressMemberFact[];
    /** The capsule's aggregate state; `pending` when no row reached it. */
    state: ProgressState;
    /** Whether at least one row reached the capsule (false is the dashed pending look). */
    reached: boolean;
}
/** One `tool-workflow/stage-detail` payload, as the stream carried it. */
export interface ProgressStageDetailFact {
    /** Phase header the payload names, when it names one. */
    phase?: string;
    /** The fields it carries, already folded to canonical keys. */
    fields: Partial<Record<DetailFieldKey, string>>;
    /** Exact coordination text it carried (a fenced or labelled block), when it carried one. */
    coordinationText?: string;
}
/** One rendered node of the track. */
export interface ProgressNodeModel {
    /** Stable render key (`stage:plan`, `phase:任务 2 · …`). */
    key: string;
    kind: 'edge' | 'stage' | 'extra';
    /** Copy key suffix for spine nodes; the recorded phase header for extra nodes. */
    label: string;
    state: ProgressState;
    /** Rows behind this node, in plan order. */
    members: ProgressMemberFact[];
    /**
     * Rows that ran under this stage and are rendered as their own plan-task nodes.
     *
     * A cross-reference, never a second home: `members` stays the one place a row is
     * counted, so the track and the percentage cannot disagree. It exists because the
     * engine records the plan-task group title (`任务 1 · 标题`) as a worker's `phase`, so
     * matching rows by phase alone left `执行` and `检查` — the two stages every run
     * performs — empty and "not reported".
     */
    evidence: ProgressMemberFact[];
    /** Exact phase headers aggregated here (empty for an unmatched spine stage). */
    phases: string[];
    /** Whether the state was derived from the run's end rather than from a settlement. */
    derived: boolean;
    /** Tooltip copy key suffix explaining a derived state (only for `blocked`). */
    reason?: 'runEndedUnsettled' | 'outcomeUnsettled';
    /** Level-1 detail payload for this node, when the stream carried one for its phase. */
    stageDetail?: ProgressStageDetailFact;
    /** Plan-task position the phase header names (`任务 3 · 标题` → 3); absent when it names none. */
    taskNumber?: number;
    /** Set for the guardian adjudication card, which is a call of its own, not a plan task. */
    guardian?: true;
    /**
     * The fixed Execute-Check-Review chain of a plan-task card, in render order.
     *
     * Absent on a stage segment and on the guardian card: neither is a plan task, so neither
     * has a worker → verifier → supervisor chain to show.
     */
    chain?: ProgressChainSlot[];
}
/** Rows settled over rows declared; the tab's only percentage. */
export interface ProgressPercent {
    settled: number;
    declared: number;
    /** `settled / declared * 100`, rounded to an integer; absent when `declared` is 0. */
    value?: number;
}
/** The whole track for one run. */
export interface ProgressTrackModel {
    runId: string;
    name: string;
    /** Whether `run-end` was seen. */
    ended: boolean;
    stopReason?: string;
    nodes: ProgressNodeModel[];
    percent?: ProgressPercent;
    /** Level-1 payload that named no phase: the run-level fallback for any node. */
    stageDetail?: ProgressStageDetailFact;
}
/** Options for {@link deriveTrack}. */
export interface DeriveOptions {
    /**
     * Copy resolver for spine nodes. The default keeps the key itself, so a caller that
     * forgets it renders an identifier rather than inventing a language.
     */
    labelFor?: (stageKey: string) => string;
}
/** One resolved detail field. */
export interface DetailField {
    key: DetailFieldKey;
    /** Normalized text, absent when not reported at any level. */
    value?: string;
    source: DetailSource;
}
/** The detail popover's stage section. */
export interface DetailReport {
    fields: DetailField[];
    /** Exact coordination-block body, when one was parsed (the copy button's payload). */
    coordinationRaw?: string;
}
/** A parsed coordination block: whichever of the seven fields it carried. */
export interface CoordinationBlock {
    fields: Partial<Record<DetailFieldKey, string>>;
    /** Exact block body, preserved for the copy action. */
    raw: string;
}
/** Inputs the detail resolver may draw on, weakest last. */
export interface DetailSources {
    /** A `tool-workflow/stage-detail` payload, when such an event exists in the session. */
    readonly stageDetail?: Readonly<Record<string, unknown>>;
    /** Child-session text that may contain a fenced coordination block. */
    readonly coordinationText?: string;
}
export declare function foldProgressRuns(records: readonly ProgressEventRecord[]): ProgressRunFacts[];
/**
 * Pick the run the tab shows: the latest announced run.
 *
 * A workflow can run more than once in one session, so the tab follows the newest
 * `run-start` (highest `anchorSeq`). When two runs share the anchor (impossible from the
 * recorder, possible from a hand-written session) the still-open one wins, because it is
 * the one a reader can still watch.
 * @param runs - folded runs.
 * @returns the active run, or undefined when the session has none.
 */
export declare function selectActiveRun(runs: readonly ProgressRunFacts[]): ProgressRunFacts | undefined;
/**
 * The rows whose failure a later attempt of the same unit has already replaced — by
 * completing, or by simply taking the work over.
 *
 * Red means *still broken now*, so a failure is only current while nothing later in its
 * own unit exists: a later attempt that settled `completed` replaced it (a retry, or a
 * resubmit that produced the structured result the first call missed), and — since §11 —
 * a later attempt still in flight has taken the work over, so the aggregate reads `doing`
 * the moment a re-run starts instead of staying yellow until it settles. A failure in
 * another unit, however recently that other unit completed or however busy it is now,
 * stays current. The row itself keeps its own mark either way: this decides what the
 * card, the segment and the bar colour, not what the row says.
 * @param members - rows aggregated by one node.
 * @returns the `seq` of every recovered failure row.
 */
export declare function recoveredFailureSeqs(members: readonly ProgressMemberFact[]): Set<number>;
/**
 * How many of a node's rows are failing *now* — recovered history excluded.
 *
 * This is the count the red badge shows. The failure badge names work that is still
 * broken; a failure a later attempt replaced is visible on its own row pill, which is
 * the row-level trace the card keeps.
 * @param members - rows aggregated by one node.
 * @returns the number of unrecovered failed rows.
 */
export declare function currentFailureCount(members: readonly ProgressMemberFact[]): number;
/**
 * The state of one node, in the precedence the design fixes:
 * `failed` → `doing` → `done` → `blocked` → `cancelled` → `pending`.
 *
 * `failed` is a *current* failure: a row whose failure a later attempt of the same unit
 * replaced no longer colours the aggregate (see {@link recoveredFailureSeqs}), because red
 * has to mean "still broken now" — one task that failed and then verified cleanly must not
 * dye the stage that ran it, the bar, or its own card. The row keeps its own red mark; only
 * the aggregate clears.
 *
 * `blocked` is the only derived state: the run ended (or the engine reported an outcome
 * that is neither a completion nor a cancellation) while a row was still unsettled. The
 * stream cannot say why, so the node says "blocked" and its tooltip names the evidence.
 * @param members - rows aggregated by this node.
 * @param ended - whether `run-end` was seen for the run.
 * @returns the node state.
 */
export declare function nodeState(members: readonly ProgressMemberFact[], ended: boolean, 
/** Whether the run was cancelled: its unfinished rows went with it, they were not blocked. */
cancelled?: boolean): ProgressState;
/**
 * Rows settled over rows declared.
 * @param members - any set of declared rows.
 * @returns the percentage, absent when nothing was declared.
 */
export declare function percentOf(members: readonly ProgressMemberFact[]): ProgressPercent | undefined;
/** The first spine stage whose token the phase header carries.
 *
 * Numbered plan tasks (`任务 7 · 标题`) always win over stage tokens: a title that
 * mentions a stage word (`任务 7 · 合并为干净可并发执行计划`) names a plan task,
 * not the `执行` stage. Without this, the extra task lands as a stage row under
 * `规划`.
 */
export declare function stageForPhase(phase: string): ProgressStageDefinition | undefined;
/**
 * The fixed chain of one task card: three capsules, in render order, filled by the rows
 * whose role label names them.
 *
 * The list is never shorter than {@link PROGRESS_CHAIN}: an unreached capsule is part of
 * the answer (`reached: false`, `pending`), not a gap. A row whose label names no capsule
 * — the planner, a synthesizer call, a child with no role word — stays in the card's
 * `members` and renders after the chain, so no declared row is dropped.
 * @param members - the card's rows, in plan order.
 * @param ended - whether `run-end` was seen, which turns an unsettled capsule into `blocked`.
 * @returns one slot per chain step.
 */
export declare function chainOf(members: readonly ProgressMemberFact[], ended: boolean): ProgressChainSlot[];
/**
 * The plan-task position a phase header names (`任务 3 · 标题` → 3, `Task 10 · x` → 10).
 *
 * This is the number the engine puts in `taskGroupTitle`, read back as a number so that
 * `任务 10` sorts after `任务 2` instead of before it.
 * @param phase - the recorded phase header.
 * @returns the position, or undefined when the header names none.
 */
export declare function taskNumberIn(phase: string | undefined): number | undefined;
/**
 * Whether a recorded phase (or label) names the guardian adjudication call.
 *
 * The engine records that call as `phase: 'Guardian'` / `label: 'guardian adjudication'`,
 * so it is a card of its own beside the plan tasks: not a numbered task, and not a step of
 * any task's chain. Matching is anchored, so a plan task that merely mentions the guardian
 * in its title (`任务 1 · Guardian 判停`) stays a plan task.
 * @param text - a phase header or a row label.
 * @returns whether this is the guardian card.
 */
export declare function isGuardianCard(text: string | undefined): boolean;
/** One task-band card before it becomes a node: the phase it was recorded under and its rows. */
export interface ProgressTaskCardDraft {
    phase: string;
    members: ProgressMemberFact[];
}
/**
 * Order the task band: plan tasks by their number, then the guardian card, the rest where
 * they were.
 *
 * Three rules, applied in this order:
 *
 * 1. **Numbered cards sort by number.** The slots numbered cards already hold are refilled
 *    in ascending order, so `任务 10` follows `任务 2` and a run that announced its tasks out
 *    of order reads in plan order.
 * 2. **The guardian card sits after the numbered cards.** It is not a plan task, so it may
 *    not land between `任务 2` and `任务 3`.
 * 3. **An unnumbered card keeps its position.** A phase this build reads no number from (an
 *    unphased row, a phase of its own) stays where the run put it: moving it would claim an
 *    order the stream never declared.
 * @param cards - the band's cards, in arrival order.
 * @returns the cards in render order (the same card objects, never copies).
 */
export declare function orderTaskCards<T extends ProgressTaskCardDraft>(cards: readonly T[]): T[];
/**
 * Derive the track one run renders.
 * Every recorded phase is either aggregated into the spine stage it names or appended as
 * a node of its own. The spine therefore never hides a phase, and a template stage with
 * no recorded phase stays `pending` rather than borrowing a neighbour's state.
 * @param run - folded run facts.
 * @param options - copy resolver for spine labels.
 * @returns the track model.
 */
export declare function deriveTrack(run: ProgressRunFacts, options?: DeriveOptions): ProgressTrackModel;
/** The five words a run can be described by on the one-page flow (the header chip). */
export type ProgressStoryState = 'waiting' | 'running' | 'done' | 'failed' | 'cancelled';
/**
 * The leg a node of the flow stands for.
 *
 * The two ends are structure — the run opened, the run closed. The five in between are the
 * calls that wrote the plan, did the work, checked it, reviewed it, or wrote the answer
 * down.
 */
export type ProgressFlowKind = 'start' | 'plan' | 'execute' | 'check' | 'review' | 'summarize' | 'end';
/**
 * The gate's all-rejected verdict: how many drafts went in, where the last one stopped, why.
 *
 * It is the same reading `ProgressRunFacts.summaryRejected` records; the flow keeps it on the
 * summary leg's node because that leg is what the verdict is about, and the node's opened
 * call list is where a reader looks for that leg's calls.
 */
export interface ProgressFlowRejected {
    /** How many drafts the gate turned back; at least 1. */
    drafts: number;
    /** The gate the last draft failed: the check, or the review after it. */
    stage: 'check' | 'verify';
    /** The gate's own words, verbatim. */
    reason: string;
}
/**
 * One plan task's calls inside one work leg: the calls a single step of the plan walked.
 *
 * A work leg (`execute` / `check` / `review`) is one *visit*, however many plan tasks it
 * served, so its rows are the calls of every task that step touched. The sub-nodes are that
 * same set split by the task number the row's phase carries (`任务 2 · 写文档` → 2) — not a
 * second fold, and not a second set of rows: each row sits in exactly one place, either in a
 * task's sub-node or, when its phase names no task, on the leg itself.
 *
 * They are not steps. `total`, `at` and `remaining` count legs only, and the leg's own state
 * is read off all of its rows before the split, so hanging tasks under a step never changes
 * where the reader is or what colour the step is.
 */
export interface ProgressFlowSubNode {
    /** Stable identity: `<parent key>:t<n>`. */
    key: string;
    /** Plan-task number from the row's phase, ≥ 1; strictly ascending inside one `subs`. */
    taskNumber: number;
    /** The task's phase on this leg, verbatim, off its earliest call; never truncated. */
    title: string;
    /** `nodeState` over this task's own rows — the same states, and colours, as the leg's. */
    state: ProgressState;
    /** This task's calls on this leg, in `seq` order. */
    members: ProgressMemberFact[];
}
/** One node of the flow: one leg of the run, with the calls that spoke for it. */
export interface ProgressFlowNode {
    /** Stable identity: `flow:start` / `flow:end` / `flow:<position>:<kind>:<ordinal>`. */
    key: string;
    kind: ProgressFlowKind;
    /** Which visit of this leg this is, counting from 1; both ends are 0. */
    ordinal: number;
    /** Aggregate state (see {@link nodeState}); the start is always `done`, the end follows the run. */
    state: ProgressState;
    /**
     * The calls this node speaks for, in `seq` order; both ends carry none of their own.
     *
     * On a work leg these are the rows whose phase named no plan task (see
     * {@link ProgressFlowNode.subs}); every other row of the leg sits in its task's sub-node.
     * The two together are exactly the rows the leg held, each once.
     */
    members: ProgressMemberFact[];
    /**
     * The plan tasks this leg served, one sub-node each, in task-number order.
     *
     * Only a work leg (`execute` / `check` / `review`) can carry them, and only when at least
     * one of its rows named a task: a leg whose rows named none keeps §21's shape exactly, so
     * the field is *absent* rather than an empty list. Neither end, the plan or the summary
     * ever carries it — those legs are about one role, not about a plan task's calls.
     */
    subs?: ProgressFlowSubNode[];
    /**
     * Set on the summary leg when every draft was rejected — nothing shipped.
     *
     * The verdict rides here instead of in a card of its own: the page keeps one drawing, and
     * the words are only read once the node is opened. A node carrying it is always `failed`
     * and never `done`, and it is the only node this field can appear on.
     */
    rejected?: ProgressFlowRejected;
}
/** One run as a flow: every node, the one being worked on, and how far that leaves it. */
export interface ProgressFlow {
    /** The whole run's word (`waiting` / `running` / `done` / `failed` / `cancelled`), as the chip says it. */
    state: ProgressStoryState;
    nodes: ProgressFlowNode[];
    /** 1-based index of the node being worked on, in `nodes`; never below 1. */
    at: number;
    /** `nodes.length`. */
    total: number;
    /** `total - at`. */
    remaining: number;
    /** The row `summary-final` named — the draft that shipped: its number and its `seq`. */
    final?: {
        draft: number;
        seq: number;
    };
}
/**
 * The state of one declared call: the row-level half of {@link nodeState}.
 *
 * A row is the smallest thing the stream settles, so its own state is its outcome and
 * nothing else — an unsettled row is `doing` (`正在看`), and an outcome that is neither a
 * completion, a cancellation nor a failure stays `blocked` rather than being renamed.
 *
 * The flow's nodes carry these rows and their opened list shows one per call, so the row
 * keeps saying its own word even where the node above it aggregates several.
 * @param member - one folded row.
 * @returns the row's own state.
 */
export declare function rowState(member: ProgressMemberFact): ProgressState;
/**
 * The role a row is spoken as: `执行（尝试 2）` → `执行`, `汇总·第2稿（定稿）` → `汇总·第2稿`.
 * @param member - one folded row.
 * @returns the role word, without the retry suffix or the shipped mark.
 */
export declare function storyRoleOf(member: ProgressMemberFact): string;
/**
 * Derive the flow one run draws: the two ends, one node per leg, and the one being worked on.
 *
 * Everything comes off the run facts the fold already produced — no plan, no estimate, and
 * no reading of what the run "probably" did. A leg is read off a row's **label**, never its
 * phase (a phase names the task), and the grouping has four rules:
 *
 * 1. a leg that ran again under its own number (`规划（第2次）`, `汇总·第2稿`,
 *    `执行（尝试 2）`) is a node of its own, so two visits stay two steps;
 * 2. a leg that ran again with no number of its own (two workers of one wave) folds into
 *    the node beside it, so one step is one leg however many calls it took;
 * 3. a row whose label names no leg is kept on the step before it — on the start when no
 *    step has opened yet — because a declared call is a fact, not a gap;
 * 4. the guardian call is not a leg: its own monitor speaks for it.
 *
 * A work leg (`execute` / `check` / `review`) then splits its own rows by the plan task
 * their **phase** names (`任务 2 · 写文档` → 2), one sub-node per task, in number order: the
 * step is one visit and the tasks are what it worked on. The split moves no row out of the
 * step — the rows left on it are the ones whose phase names no task, and the step keeps the
 * state it read off all of them before the split (see {@link ProgressFlowNode.subs}). No
 * other leg splits: the plan and the summary are about one role, not about a plan task's
 * calls, and both ends are structure.
 *
 * The current node (`at`) is the one a reader is waiting on: the node holding the earliest
 * unsettled call, else the end of a run that is still open, else the first step that is
 * failed or blocked, else the end. Before the run declares any step it is the start. A call
 * that moved into a sub-node is still that step's call, so the reader's place does not slide
 * off it; the sub-nodes themselves are never a place (they are not steps).
 *
 * The summary is the one leg a run can end without shipping anything: `summary-final` names
 * the draft that shipped, and `summary-rejected` says the gate turned every draft back. Only
 * the second one, and only when no draft shipped, leaves a mark on the drawing — the summary
 * node turns `failed` and carries the verdict for its opened call list (see
 * {@link ProgressFlowNode.rejected}).
 * @param run - folded run facts.
 * @returns the flow model.
 */
export declare function deriveProgressFlow(run: ProgressRunFacts): ProgressFlow;
/**
 * Parse a coordination block out of a stage's text.
 *
 * Three shapes are accepted, and nothing else:
 *
 * 1. a fenced `json` / `dsh-workflow-coordination` block carrying the canonical fields (or a
 *    `coordination` object) — at least two fields, unless the language says it is one;
 * 2. any fenced block whose body is a labelled block — the `LABEL: value` form `AGENTS.md`
 *    prescribes (`WORK_COMMIT: …`, `CHANGES: …`, `BLOCKERS: …`) — with at least two
 *    known labels;
 * 3. an unfenced labelled block, because the coordination protocol is posted as the
 *    message body itself and not always inside a fence.
 *
 * Prose that merely mentions a field is not a report: the caller falls through to "not
 * reported" and the tab never treats text as structured data.
 * @param text - child-session or stage text that may contain a block.
 * @returns the parsed block, or undefined when no well-formed block exists.
 */
export declare function parseCoordinationBlock(text: string | undefined): CoordinationBlock | undefined;
/**
 * Resolve the seven detail fields, strongest source first.
 *
 * 1. a `tool-workflow/stage-detail` payload (the recorder writes none today; when it
 *    does, this is the authoritative source);
 * 2. a coordination block parsed out of the child session's text;
 * 3. "not reported" — the value is absent and the row renders an em dash plus the source
 *    badge, because a blank would read as "nothing happened" rather than "no evidence".
 * @param sources - available sources.
 * @returns one row per field, plus the copyable block when there was one.
 */
export declare function detailFor(sources?: DetailSources): DetailReport;
/**
 * Where one node's detail values actually come from.
 *
 * A view cannot read a child session's text, so the ladder is fed from the only channel
 * that exists in the stream: the run's own `stage-detail` payloads, matched to the node by
 * the phase they name, with a phase-less payload standing in for the whole run. A caller
 * that *can* read a child session passes its own source in `injected`, which wins over the
 * payload for the level it supplies — so wiring a stronger source later needs no UI change.
 * @param track - the derived track (its phase-less payload is the fallback).
 * @param node - the selected node.
 * @param injected - a caller-supplied source, strongest where it speaks.
 * @returns the sources the ladder resolves.
 */
export declare function detailSourcesOf(track: ProgressTrackModel, node: ProgressNodeModel, injected?: DetailSources): DetailSources;
/** Format one duration in milliseconds for the engine-facts section (`1.2 s`, `2 m 3 s`). */
export declare function formatDuration(ms: number | undefined): string | undefined;
//# sourceMappingURL=progress-tab.d.ts.map