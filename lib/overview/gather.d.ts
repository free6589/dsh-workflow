/**
 * One read-only progress view over two registries that used to need two places.
 *
 * "What is still going?" is answered partly by this plugin's background registry
 * (`state.background.list()`) and partly by the host task board's card columns. An
 * operator had to open both. This module joins them into one answer without ever
 * merging them: each half keeps its own grouping and its own counts, and nothing
 * is added across the seam — a run is not a card, and "3 runs, 4 cards" must never
 * become "7 things".
 *
 * The board is another plugin's Cordis service. It is read structurally and never
 * imported (importing it would pin this package to another package's version), so
 * the view has to be honest about three different answers:
 *
 * - no board mounted: the text says the board is not mounted and that this column
 *   is empty. It does not pretend the merge happened.
 * - a board whose snapshot is missing, throws, or has a shape this module does not
 *   recognise: `present: true, readable: false`. The board exists; its card list
 *   could not be read, and the text says that instead of "0 cards".
 * - a readable snapshot: cards carry the board's own column words.
 *
 * Everything here is a function of the values handed in — no run is started, no
 * card is moved, nothing is written — which is also what makes every state an
 * operator can be in testable without a context, a workflow, or a board.
 */
import type { BackgroundRunStatus, BackgroundRunView } from '../background.js';
import type { TaskBoardFace } from '../card-export/board.js';
import type { ReportLang } from '../report-copy.js';
/** One run, flattened to the fields the view shows. */
export interface OverviewRun {
    /** The run number the admission handed back. */
    runId: string;
    status: BackgroundRunStatus;
    /** ISO timestamp of admission. */
    startedAt: string;
    elapsedMs: number;
    /** The objective as the caller sent it; the text row clips it, this keeps it whole. */
    objective: string;
    /** The conversation that owns the run, when the agent exposed one. */
    sessionId?: string;
    /**
     * True when the plugin's own unload closed the run rather than the run failing.
     *
     * The registry already separates these (`BackgroundRunView.cancelled`), and the rest of
     * the plugin reports them differently, so a view that dropped the field would read a
     * shutdown as a failure.
     */
    cancelled?: boolean;
    /** Why the run ended without a report, when the registry recorded a reason. */
    error?: string;
    /** What the run warned about, when it warned at all. */
    warnings?: string[];
}
/** One card, flattened to the fields the view shows. */
export interface OverviewCard {
    id: string;
    title: string;
    /** The board's own column word, verbatim; never folded into another column. */
    status: string;
    /** Present only on a subtask. */
    parentId?: string;
    /** The board's own archive stamp, when it carries one: such a card is off the board. */
    archivedAt?: unknown;
    /** True when the board hides the card; hidden is off the board too. */
    hidden?: unknown;
}
/** The column words this module knows by name. */
export declare const OVERVIEW_COLUMNS: readonly ["backlog", "todo", "running", "done", "failed"];
/** One column this module counts by name. */
export type OverviewColumn = typeof OVERVIEW_COLUMNS[number];
/** What the board half of the view knows. */
export interface OverviewBoard {
    /** True when the profile exposes the `taskBoard` service at all. */
    present: boolean;
    /** True when a snapshot was read and its shape understood. */
    readable: boolean;
    /** Every card the snapshot held, one row each; empty when there was nothing to read. */
    cards: OverviewCard[];
    /** Cards in the board's `todo` column: the work waiting to be picked up. */
    waiting: number;
    /** Cards per column this module knows; a card is counted once, in its own column. */
    columns: Record<OverviewColumn, number>;
    /** Cards whose column word this module does not know, counted apart from the rest. */
    unknownColumns: number;
    /**
     * Cards the board no longer shows — archived, or hidden off it.
     *
     * `src/card-import/select.ts` refuses to take one of these for the same reason: an
     * archived card is not work waiting to be picked up. Counting them here would tell a
     * reader there is work on a board that shows none, so they are counted apart.
     */
    offBoard: number;
}
/** The unified answer: two groups, side by side, never added together. */
export interface Overview {
    runs: {
        /** Runs still going, in registry order. */
        running: OverviewRun[];
        /** Settled runs this instance still retains; empty when the caller left them out. */
        finished: OverviewRun[];
        /** How many settled runs the registry holds, whether or not their rows were requested. */
        finishedCount: number;
        /**
         * How many of those settled cleanly (status `completed`). Counted here rather than
         * derived from `finished`, because leaving the rows out must not change the answer.
         */
        completedCount: number;
    };
    board: OverviewBoard;
}
/** What the caller managed to read from the board: nothing, or one snapshot value. */
export type BoardRead = {
    present: false;
} | {
    present: true;
    snapshot: unknown;
};
/**
 * Read the board's own state, or say there is none.
 *
 * A profile without the board (no service, or an object that is not a board) answers
 * `{ present: false }`. A board that cannot answer this time — no `snapshot`, or one
 * that throws — answers `{ present: true }` with an `undefined` snapshot, which the
 * gather turns into `readable: false` rather than an invented empty board.
 * @param face - the resolved board face, or `undefined` when there is none.
 * @returns what could be read.
 */
export declare function readBoard(face: TaskBoardFace | undefined): BoardRead;
/**
 * Join the two registries into one read-only view.
 *
 * The two halves are counted separately and stay separate: `runs.finishedCount` is a
 * count of runs, `board.waiting` is a count of cards, and no field is the sum of the
 * two. A `finished` list is left out on request, but its count is still reported —
 * leaving the rows out is a display choice, not a claim that the runs never happened.
 * @param input - the run views, what could be read from the board, and the display switch.
 * @returns the unified view.
 */
export declare function gatherOverview(input: {
    runs: readonly BackgroundRunView[];
    board: BoardRead;
    includeFinished?: boolean;
}): Overview;
/**
 * The short human rendering: what is running, what settled, what the board waits for,
 * and whether a board answered at all.
 *
 * Deliberately not a copy of the JSON: the counts and the leading card titles are the
 * answer to "what is still going", and the structured value carries the rest.
 * @param view - the gathered view.
 * @param lang - the interface language.
 * @returns one short block of text.
 */
export declare function renderOverview(view: Overview, lang: ReportLang): string;
//# sourceMappingURL=gather.d.ts.map