/**
 * The foreign-child bridge: other entrances' subagents, translated into progress rows.
 *
 * The progress page reads one thing only — the `plugin:dsh-workflow/progress/*` records
 * this plugin's recorder writes (`src/records.ts`). A child the engine opened is paired
 * with `agent-start`/`agent-end` by the engine's own events, so the page draws it. A child
 * opened by another entrance has none of that: the `subagent` tool, an agent team, a
 * skill's headless run — each keeps its whole life in its own session log, and the parent
 * conversation gains not one progress record. On screen that is "work is running, the page
 * is empty", and "the child rendered pictures the page never shows".
 *
 * This layer pays that debt from the outside, with three rules:
 *
 * - **Only a child, and only a foreign one.** A session is translated when the harness
 *   itself classifies it as a subagent child (`header.origin === 'subagent'`) *and* names
 *   its parent (`header.parentSession`). A child this plugin's engine opened is skipped:
 *   `records.ts` claims every child id it writes a row for ({@link isOwnedChild}), and this
 *   layer also claims a child id the moment it sees that row go by, so one call can never
 *   be two rows. A claim lands after the engine's row, though, and a child's first event
 *   can beat that row: while the engine's spawn seam has an activation in flight for the
 *   parent (`hasPendingEngineSpawn`), this layer holds an unknown child's row instead of
 *   racing the claim — the race that wrote one 外部子代理 row beside every engine row in
 *   the panel-fixes-37 sample.
 * - **Join the run the reader is looking at, or open one.** When the parent has a workflow
 *   run still open, the child becomes one more row inside it (its own phase, so the page
 *   draws it as a card of its own) instead of displacing it — the page shows one run at a
 *   time. With nothing open, the child gets a standalone `external:<childId>` run, which
 *   this layer closes when the child's turn ends.
 * - **Nothing is rewritten, nothing is replayed.** The bridge writes only while an event
 *   arrives, and it reads the parent's own facts from the same event feed it is already
 *   listening to rather than by scanning a log. A conversation with no foreign child keeps
 *   byte-for-byte the page it had.
 *
 * Pictures travel as **references** (`agent-image`: attachment id plus intrinsic size), so
 * the record stays small and the page resolves the bytes through the session's own
 * attachment authorization — the same call the chat's image rows use.
 *
 * @module dsh-workflow/external
 */
import type { WorkflowAgentOutcome, WorkflowStopReason } from '@deepseek-ai/dsh-workflow';
import type { ProgressImageRef } from './records.js';
/** Prefix of the run id this layer opens for a child that had no run to join. */
export declare const EXTERNAL_RUN_PREFIX = "external:";
/**
 * The lowest member `seq` this layer allocates.
 *
 * The engine numbers its own calls from 1 inside a run, and both writers append to one log
 * the fold keys by `seq`. Starting far above the engine's range keeps a translated row from
 * ever merging with a real call; the counter then follows whatever this layer has already
 * written into that conversation.
 */
export declare const EXTERNAL_SEQ_BASE = 1000000;
/** Children tracked at once (the oldest is forgotten; its records stay in the log). */
export declare const EXTERNAL_CHILD_LIMIT = 32;
/** Conversations whose run state is remembered at once (bounded for a long-lived host). */
export declare const EXTERNAL_SESSION_LIMIT = 64;
/** What one live session's header says about where it came from. */
export interface ExternalSessionHeader {
    readonly origin?: string;
    readonly parentSession?: string;
}
/** The host seams this layer uses: an event feed and the session store. */
export interface ExternalBridgeHost {
    on?: (event: string, handler: (...args: unknown[]) => void) => unknown;
    get?: (name: string) => unknown;
}
/** What the bridge needs from the plugin that installs it. */
export interface ExternalBridgeInput {
    /** Plugin context: `on` for the host's events, `get` for the session store. */
    ctx: ExternalBridgeHost;
    /** Warning sink; a failed translation is reported, never thrown into the turn. */
    logger: {
        warn(message: string): void;
    };
    /** The row label this composition's copy uses (`外部子代理` / `External subagent`). */
    label: () => string;
}
/**
 * The parent session of one foreign child, or `undefined` for anything else.
 *
 * `origin === 'subagent'` is the harness's own classification and `parentSession` is the
 * conversation the child hangs under; both are needed. A top-level session, an ordinary
 * fork, and a child with no recorded parent are all refused — there is no conversation to
 * write a row into, and guessing one would put somebody else's call in a reader's page.
 * @param header - the session header, when it can be read.
 * @returns the parent session id, or `undefined`.
 */
export declare function externalParentOf(header: ExternalSessionHeader | undefined | null): string | undefined;
/** The run id this layer opens for a child that had no open run to join. */
export declare function externalRunId(childId: string): string;
/** Whether one run id is a standalone run this layer opened. */
export declare function isExternalRunId(runId: string): boolean;
/**
 * The member `seq` a translated row may use next.
 *
 * Above {@link EXTERNAL_SEQ_BASE} and above everything this layer already wrote into the
 * same conversation, so two translated rows never share a `seq` and neither can collide
 * with an engine call.
 * @param highestSeq - the highest member `seq` seen in that conversation so far.
 * @returns the `seq` to use.
 */
export declare function nextExternalSeq(highestSeq: number): number;
/**
 * One durable image reference, read from either spelling a producer may have written.
 *
 * Image tools write camelCase (`attachmentId`) inside a message block and snake_case
 * (`attachment_id`) in tool meta; both name the same stored object, and the progress record
 * has one shape. Anything short of the six required facts — or a media type the attachment
 * service would never store — is dropped rather than carried as a thumbnail that can only
 * render broken.
 * @param value - one candidate reference.
 * @returns the reference, or `undefined`.
 */
export declare function externalImageRefOf(value: unknown): ProgressImageRef | undefined;
/** Maximum visible title length for one foreign child task. */
export declare const EXTERNAL_TASK_TITLE_CHARS = 96;
/**
 * The first meaningful text line of a child's incoming task message.
 *
 * This is deliberately a title, not a transcript: only one line is copied into the
 * parent session, secrets are redacted, and fenced code is never promoted to a title.
 * Delegation envelope lines are skipped first, so a wrapped task message titles
 * the row with its own first line rather than with the lead-in.
 */
export declare function externalTaskTitleOf(data: unknown): string | undefined;
/**
 * The display title one `subagent/catalog` record names for its child.
 *
 * The parent session records one `subagent/catalog` per spawned child, carrying
 * the child's short label (`手机端缓存下载路修一个真bug`). That record is the
 * parent's own fact — not a line scraped from the child's transcript — so it is
 * the primary title source; the scraped `user/message` line is the fallback for
 * producers that never write a catalog entry.
 * @param data - the catalog record payload.
 * @returns the bounded title, or `undefined` when the record names none.
 */
export declare function externalCatalogTitleOf(data: unknown): string | undefined;
/**
 * The pictures one child session event carries, in reading order, deduplicated.
 *
 * Three carriers are read because three producers exist and none of them is privileged:
 * a tool result keeps its own projection in `meta.images` (snake_case), a message keeps
 * them as `content` blocks (an `image` block naming an `attachment`), and `/edit_image`
 * writes its result as a user message whose blocks carry them. Reading all three means this
 * layer does not depend on which tool rendered the picture — an image tool, a screenshot, a
 * skill, a command.
 * @param data - the event payload.
 * @returns at most {@link PROGRESS_IMAGE_LIMIT} distinct references.
 */
export declare function externalImagesOf(data: unknown): ProgressImageRef[];
/**
 * The outcome one `turn/end` really reported.
 *
 * The harness spells the reasons; the progress rows spell outcomes, and the two sets are
 * not the same size. Everything that ended the child's turn without finishing its work is
 * `failed`, `aborted` is the reader's own cancellation, and a reason this build does not
 * know — `forked` is a fork-seed marker, never a live ending — settles nothing, so the row
 * keeps waiting instead of being claimed done or broken.
 * @param data - the `turn/end` payload.
 * @returns the outcome, or `undefined` when the reason is not one this build maps.
 */
export declare function externalTurnOutcome(data: unknown): WorkflowAgentOutcome | undefined;
/** The run-end word for one settled member outcome. */
export declare function externalStopReason(outcome: WorkflowAgentOutcome): WorkflowStopReason;
/**
 * Install the bridge for the life of the plugin.
 *
 * Every step is best-effort and contained: a foreign event shape, a session that cannot be
 * read, a refused append each cost one row on a page, never the turn that produced the
 * event. Both listeners go away with the returned disposer, so a plugin reload leaves no
 * ownerless work behind.
 * @param input - the host seams, a warning sink and the row label.
 * @returns a disposer that drops the listeners and the tracking state.
 */
export declare function installExternalBridge(input: ExternalBridgeInput): () => void;
//# sourceMappingURL=external.d.ts.map