import type { TaskInput } from '../types.js';
import type { BoardCard } from './select.js';
export declare const AGGREGATE_BUDGET: 48000;
export declare const DEFAULT_CARD_RUN_LIMIT = 5;
export interface PlannedCard {
    cardId: string;
    title: string;
    task: TaskInput;
    criteriaFrom: 'freeze.next' | 'prompt';
    notes: string[];
}
export interface CardSkip {
    cardId: string;
    title: string;
    why: string;
}
export interface CardRunPlan {
    cards: PlannedCard[];
    skipped: CardSkip[];
}
export declare function criteriaOmittedCount(text: unknown): number | undefined;
export declare function saysCriteriaWereOmitted(next: unknown): boolean;
export declare function criteriaFromNext(next: unknown): string[];
export declare function criteriaFromPrompt(prompt: string): string[];
export declare function planCardRun(cards: readonly BoardCard[]): CardRunPlan;
//# sourceMappingURL=plan.d.ts.map