/**
 * Report → task-board card projection.
 *
 * A run that settled `partial` or `failed` already knows which tasks did not pass and
 * why: `src/report.ts` refuses to keep a failed or blocked task without exactly one
 * non-empty incomplete entry, so every card here is a projection of facts the report
 * already holds. Nothing in this module decides that work is needed; it only restates
 * what the report says in the shape one card needs.
 *
 * Pure on purpose: no I/O, no knowledge of the task board, no model call. The board is
 * reached in `./board.ts`, which keeps this file testable without one.
 */
import type { WorkflowReport } from '../types.js';
/** What one card carries. Mirrors the board's create input, minus everything we do not set. */
export interface HandoffCardInput {
    title: string;
    description: string;
    prompt: string;
    tags?: {
        name: string;
    }[];
    freeze?: {
        goal: string;
        progress: string;
        next: string;
    };
    handover?: {
        references: string[];
    };
}
/** One card, with the two ids that make re-export idempotent. */
export interface HandoffCard {
    /** Task in the report this card came from. */
    taskId: string;
    /** Card id on the board: derived, so the same run and task never make two cards. */
    cardId: string;
    /** Idempotency key the board's `apply` de-duplicates on. */
    requestId: string;
    input: HandoffCardInput;
}
/** A task the plan would have exported, with the reason it was left out. */
export interface HandoffSkip {
    taskId: string;
    why: string;
}
export interface HandoffPlan {
    cards: HandoffCard[];
    skipped: HandoffSkip[];
}
export interface HandoffOptions {
    /** The run the cards come from; part of both ids. */
    runId: string;
    /**
     * Upper bound on cards. Defaults to `DEFAULT_MAX_CARDS`; clamped to
     * `HARD_MAX_CARDS`. A value that is not a finite number means the default,
     * because NaN never compares and would quietly remove the cap.
     */
    maxCards?: number;
}
/** Cards one export makes unless the caller asks for fewer. */
export declare const DEFAULT_MAX_CARDS = 8;
/** Ceiling no caller can raise: one run must not flood a board. */
export declare const HARD_MAX_CARDS = 16;
/**
 * Ceiling for one `freeze` field.
 *
 * The board refuses a freeze field over 8 KiB, and a task can carry twenty criteria of a
 * thousand characters each, so a list that is copied whole can make the card itself
 * unacceptable — the run would export nothing for a task it had a great deal to say about.
 * Cutting here keeps the card applicable; the cut names itself so the reader is never told
 * that a partial list is the whole definition of done.
 */
export declare const FREEZE_MAX = 2000;
/** The words a cut `freeze.next` uses, so the importer can tell the list is partial. */
export declare const CRITERIA_OMITTED_MARKER = "criteria were not listed here";
/**
 * Build the cards one report earns.
 *
 * Blocked tasks come first: they never ran, so nothing about them has been disproven yet.
 * Failed tasks follow, in plan order. Nothing else is exported — a task the run verified
 * is not work, and `completed` with no incomplete item exports nothing at all.
 * @param report - the validated report of a settled run.
 * @param opts - the run id, and how many cards the caller will accept.
 * @returns the cards, and one line per task that was left out and why.
 */
export declare function buildHandoffCards(report: WorkflowReport, opts: HandoffOptions): HandoffPlan;
//# sourceMappingURL=cards.d.ts.map