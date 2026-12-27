import type { WorkflowReport } from '../types.js';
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
export interface HandoffCard {
    taskId: string;
    cardId: string;
    requestId: string;
    input: HandoffCardInput;
}
export interface HandoffSkip {
    taskId: string;
    why: string;
}
export interface HandoffPlan {
    cards: HandoffCard[];
    skipped: HandoffSkip[];
}
export interface HandoffOptions {
    runId: string;
    maxCards?: number;
}
export declare const DEFAULT_MAX_CARDS = 8;
export declare const HARD_MAX_CARDS = 16;
export declare const FREEZE_MAX = 2000;
export declare const CRITERIA_OMITTED_MARKER = "criteria were not listed here";
export declare function buildHandoffCards(report: WorkflowReport, opts: HandoffOptions): HandoffPlan;
//# sourceMappingURL=cards.d.ts.map