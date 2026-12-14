/**
 * The block-intake ledger: shapes and bounds.
 *
 * A "block intake" is one user-approved split of an objective into 1..3 blocks.
 * The ledger is append-only and lives next to the task board
 * (`$DSH_HOME/taskboards/dsh-workflow`), in the three files below. The same
 * directory also holds a fourth file, `heartbeats-listen.jsonl`, which is *not*
 * part of this ledger: the narrow heartbeat listener (`src/heartbeat-listen.ts`)
 * owns it, and its rows answer what a beat did, not what an intake holds. Only
 * these three belong to the intake desk's ledger:
 *
 * - `blocks.jsonl` — one line per *version* of one intake row. Re-reading the
 *   same row id later appends a higher `version`; nothing is ever rewritten in
 *   place, so "who accepted what, when" survives every restart.
 * - `verdicts.jsonl` — one line per supervisor verdict. Append-only, never
 *   updated, never deleted: a veto is a fact about an attempt, not a mutable
 *   status.
 * - `heartbeats.jsonl` — one line per heartbeat delivery observed on a session
 *   that still owes block work (written by `./brakes.ts`, which also owns the
 *   file's name and reader; capped at `HEARTBEAT_OBSERVATION_LIMIT` = 200 lines
 *   because a beat is not a decision). It is kept out of the other two on
 *   purpose: `verdicts.jsonl` records judgements, and a beat is not one, while a
 *   `blocks.jsonl` version slot is capped at `versionsPerBlock` (20), so charging
 *   heartbeats against it would retire a real block after 20 beats.
 *
 * Every row carries a `rowHash` (block rows) so a hand-edited or torn line is
 * detectable, and the reader skips such a line instead of failing the whole
 * ledger (see `./store.ts`).
 *
 * This module holds no logic — only the vocabulary the store, the preview, and
 * the tool layer share.
 */
/** Ledger schema tag; a row carrying anything else is not this ledger's row. */
export declare const BLOCK_LEDGER_VERSION = 1;
/**
 * Hard bounds for one intake. They exist so a malformed or hostile preview
 * cannot make an unbounded ledger row, an unbounded prompt, or an unbounded
 * number of live previews.
 */
export declare const BLOCK_INTAKE_LIMITS: {
    /** Blocks one preview may hold. */
    readonly blocksPerPreview: 3;
    /** How long a preview stays startable. */
    readonly previewTtlMs: 600000;
    /** Previews retained across all sessions; expired entries stay until capacity eviction. */
    readonly previewsTotal: 256;
    /** Live previews remembered per session; the oldest is dropped first. */
    readonly previewsPerSession: 20;
    /** Appended versions per block id before the ledger refuses more. */
    readonly versionsPerBlock: 20;
    readonly titleChars: 120;
    readonly objectiveChars: 2000;
    readonly deliverableChars: 2000;
    readonly criteriaPerBlock: 8;
    readonly criterionChars: 300;
    readonly writesPathsPerBlock: 16;
    readonly pathChars: 300;
    readonly quoteChars: 2000;
    readonly ownerChars: 80;
};
/**
 * What kind of approval let this intake through.
 *
 * The distinction is kept because "the user said it in this session" and "a
 * policy allowed it" are different facts about the same row, and a later audit
 * has to be able to tell them apart.
 *
 * `question-reply` is the user's own words too — an answered question card — but
 * it is written as its own kind so a row says how the nod arrived: a card the
 * Host logged under `user-question-reply` is not a typed turn, and after the fact
 * the quote alone cannot tell the two apart (D-172).
 */
export type ApprovalKind = 'preview' | 'user' | 'question-reply' | 'request' | 'operator' | 'policy';
/** One recorded approval: who/what, the verbatim words, and when. */
export interface BlockApproval {
    kind: ApprovalKind;
    /** The user's own words, verbatim — this is what `startBlock` matches. */
    quote: string;
    /** ISO timestamp of the approval. */
    at: string;
    sourceMessageId?: string;
}
/**
 * Lifecycle of one block inside an intake row.
 *
 * `vetoed` is retired: no code writes it and the writer refuses it. A row on disk may
 * still carry it, so the reader admits it (`LEGACY_BLOCK_STATUSES` in `./store.ts`) and
 * the tools count such a block under `progress.legacy` instead of dropping it. It is not
 * in this union: nothing can hand a caller a new `vetoed` block.
 */
export type BlockStatus = 'open' | 'accepted';
/** How one block runs: a dispatcher owns it, or a workflow script does. */
export type BlockExecution = 'foreman' | 'workflow';
/** One task the dispatcher (or the workflow) creates for a block. */
export interface BlockTaskRow {
    id: string;
    title: string;
    objective: string;
    acceptanceCriteria: string[];
    writesPaths: string[];
}
/** One block of an approved intake, as it stands in the ledger. */
export interface BlockEntry {
    /** Block-local id, `blk-1`.. — unique inside this row, not globally. */
    id: string;
    title: string;
    objective: string;
    deliverable: string;
    acceptance: string[];
    writesPaths: string[];
    /** Titles of other blocks in the same split this block waits on. */
    dependsOn: string[];
    execution: BlockExecution;
    /** Subagent name for `workflow` blocks; absent for `foreman` blocks. */
    owner?: string;
    status: BlockStatus;
    planId?: string;
    tasks: BlockTaskRow[];
    runId?: string;
    checkpoint?: string;
}
/**
 * One version of one intake row.
 *
 * `splitHash` ties the row to the exact split the user previewed and approved:
 * a row whose hash does not match what is being started cannot exist, because
 * `startBlock` refuses the mismatch before writing.
 */
export interface BlockRow {
    v: 1;
    /** Row id (random); stable across every appended version of this row. */
    id: string;
    sessionId: string;
    objective: string;
    splitHash: string;
    /**
     * The absolute, canonical session directory this split was approved in.
     *
     * A declared write path is relative to the directory the user approved the split
     * in, not to wherever the plugin process happens to stand — the host may stand in
     * another checkout, and a restart loses any cwd it had. Recording the directory on
     * the row is what lets a close in another session (or after a restart) resolve a
     * path like `notes/a.md` against the tree the work really lives in.
     *
     * Absent on rows written before this field existed, and when no directory could be
     * resolved. It is deliberately not part of `splitHash` (the hash answers "which
     * work", not "which tree") and is inside `rowHash` automatically.
     */
    root?: string;
    approval: BlockApproval;
    blocks: BlockEntry[];
    /**
     * The verification switches the user set when the block was ordered
     * (`dsh_open_block`'s `verify`), carried on the row so a resume after a
     * restart reads back the same policy instead of letting the model re-declare
     * it at hand-off time.
     *
     * It is deliberately not part of `splitHash` and absent (not `{}`) when the
     * caller said nothing, so a row written before this field existed stays
     * byte-identical.
     */
    verify?: {
        blockSupervisor?: boolean;
    };
    /** 1 for the first line of this id, +1 for every later line. */
    version: number;
    createdAt: string;
    updatedAt: string;
    /** sha-256 of the canonical JSON of this row without `rowHash`. */
    rowHash: string;
}
/** What the user is shown before anything is written. */
export interface BlockPreview {
    previewId: string;
    splitHash: string;
    /** Plain text for the user: one block after another, ending with the prompt. */
    render: string;
    warnings: string[];
    /** A preview is never self-approving; the field is a literal `true`. */
    requiresUserApproval: true;
    expiresAt: string;
}
/** What `startBlock` hands back to the caller (and to the dispatcher). */
export interface BlockStartResult {
    blockId: string;
    status: BlockStatus;
    ledgerPath: string;
    /** One plain-text line describing the dispatch; never JSON. */
    dispatchEnvelope: string;
    /** True when an existing row for the same split was returned instead of a new one. */
    reused: boolean;
}
/** Machine-readable failure reasons; `startBlock`/the store throw only these. */
export type BlockIntakeErrorCode = 'approval-required' | 'not-found' | 'not-approval' | 'split-changed' | 'preview-expired' | 'version-limit' | 'invalid';
/** The one error type of this subsystem, with a stable `code`. */
export declare class BlockIntakeError extends Error {
    readonly code: BlockIntakeErrorCode;
    constructor(code: BlockIntakeErrorCode, message: string);
}
/**
 * How one close ended.
 *
 * `skipped` is the third outcome: the caller turned the judge off
 * (`verify.blockSupervisor: false`) and the deterministic checks were clean, so the
 * close is recorded **without** a judgement — neither a pass nor a veto. A per-criterion
 * `met` has no third value, so a skipped row keeps `met: true` with the skip note as its
 * evidence; that pair is a statement about the record, not a verdict, and readers must
 * read `outcome` (or `judged`) rather than `met` on such a row.
 */
export type VerdictOutcome = 'pass' | 'veto' | 'skipped';
/** One acceptance criterion and whether the supervisor saw it met. */
export interface VerdictCriterion {
    text: string;
    met: boolean;
    evidence: string[];
}
/** One reason a supervisor gave for a failed criterion (or an override). */
export interface VerdictReason {
    criterion: string;
    evidence: string;
    why: string;
}
/**
 * One supervisor verdict on one attempt of one block.
 *
 * Append-only: a later attempt appends a new row with a higher `attempt`; the
 * earlier rows stay exactly as written, because a veto that was overridden is
 * still part of the record.
 */
export interface VerdictRow {
    v: 1;
    verdictId: string;
    blockId: string;
    attempt: number;
    kind: 'supervisor';
    route: string;
    outcome: VerdictOutcome;
    criteria: VerdictCriterion[];
    reasons: VerdictReason[];
    evidenceHash: string;
    at: string;
    by: 'plugin:block-supervisor';
    override?: {
        who: string;
        why: string;
    };
}
//# sourceMappingURL=types.d.ts.map