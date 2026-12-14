import type { TaskInput } from '../types.js';
import type { BoardCard } from './select.js';
/** Upper bound on cards one plan turns into tasks. Mirrors the run's own aggregate budget. */
export declare const AGGREGATE_BUDGET: 48000;
/**
 * Cards one board run takes unless the caller asks for fewer.
 *
 * Deliberately smaller than the export side: a card is prose, so the tasks carry more text
 * each than a planner's one-line tasks, and the run's aggregate budget is the same.
 */
export declare const DEFAULT_CARD_RUN_LIMIT = 5;
/** One card, projected into the task the run will carry. */
export interface PlannedCard {
    /** The board card this task came from; also the task's id. */
    cardId: string;
    /** The card's title, as the board shows it. */
    title: string;
    task: TaskInput;
    /** Which part of the card the acceptance criteria were read from. */
    criteriaFrom: 'freeze.next' | 'prompt';
    /** Bounds the projection had to apply, said rather than hidden. */
    notes: string[];
}
/** A selected card that could not become a task, and why. */
export interface CardSkip {
    cardId: string;
    title: string;
    why: string;
}
/** What one plan produced. */
export interface CardRunPlan {
    cards: PlannedCard[];
    skipped: CardSkip[];
}
/**
 * Criteria carried by a card's `freeze.next`.
 *
 * The next step is written as a list (`- criterion` per line) by this plugin's exporter and
 * as a sentence by hand-written cards. Both are read: bullets when there are any, one
 * criterion per remaining non-blank line otherwise.
 * @param next - the card's `freeze.next`, when it has one.
 * @returns the criteria in the card's order; empty when the field says nothing usable.
 */
export declare function criteriaFromNext(next: unknown): string[];
/**
 * Criteria carried by a card's prompt.
 *
 * Only a section introduced by a criteria header counts, and only its bullet lines: prose
 * around the list (the objective, the failure reason) is not a definition of done, and
 * reading it as one would hand the verifier a criterion nobody wrote.
 * @param prompt - the card's prompt.
 * @returns the criteria in the card's order; empty when no such section exists.
 */
export declare function criteriaFromPrompt(prompt: string): string[];
/**
 * Turn every selected card into one run's tasks.
 * @param cards - cards from `selectCards`, in run order.
 * @returns the tasks, and one line per card that could not become one.
 */
export declare function planCardRun(cards: readonly BoardCard[]): CardRunPlan;
//# sourceMappingURL=plan.d.ts.map