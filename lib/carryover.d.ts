import type { Session } from '@deepseek-ai/dsh-session';
export declare const CARRYOVER_LIMITS: {
    readonly rounds: 24;
    readonly chars: 12000;
    readonly objectiveChars: 300;
    readonly itemChars: 240;
    readonly summaryChars: 400;
    readonly itemsPerSection: 6;
    readonly locators: 6;
    readonly locatorChars: 200;
    readonly tasks: 32;
};
export declare const INHERITANCE_LIMITS: {
    readonly chars: 8000;
    readonly taskChars: 2000;
};
export interface CarryoverBounds {
    rounds: number;
    chars: number;
}
export interface CarryoverRound {
    status: string;
    objective: string;
    confirmed: string[];
    incomplete: string[];
    uncertainties: string[];
    summary?: string;
    locators: string[];
    tasks?: CarryoverTaskRow[];
}
export interface CarryoverTaskRow {
    id: string;
    status: string;
    title: string;
    conclusion?: string;
}
export declare function parseReportRound(text: string): CarryoverRound | null;
export declare function clampBounds(bounds: Partial<CarryoverBounds> | undefined): CarryoverBounds;
export declare function carryoverBounds(config: {
    historyTurns?: number;
    historyChars?: number;
}): CarryoverBounds;
export declare function collectCarryoverRounds(session: Session | undefined, bounds?: Partial<CarryoverBounds>): CarryoverRound[];
export declare function buildCarryoverDigest(rounds: readonly CarryoverRound[], bounds?: Partial<CarryoverBounds>): string;
export declare function carryoverForSession(session: Session | undefined, bounds?: Partial<CarryoverBounds>): {
    digest: string;
    rounds: number;
};
export type ResumeKind = 'retain' | 'redrive' | 'reverify' | 'replan';
export interface ResumeDecision {
    taskId: string;
    decision: ResumeKind;
    generation: number;
    reason: string;
    changedFields: string[];
}
export interface ResumeOptions {
    replan?: boolean;
    reverify?: readonly string[];
    changedFields?: readonly string[];
}
export declare function resumeDecisions(rounds: readonly CarryoverRound[], options?: ResumeOptions): ResumeDecision[];
export declare const INHERITANCE_HEADER = "INHERITED WORK FROM EARLIER ROUNDS (verified work is carried forward, not redone):";
export declare const INHERITANCE_PREFIX = "INHERITED WORK FROM EARLIER ROUNDS";
export declare function buildInheritanceDigest(rounds: readonly CarryoverRound[], bounds?: {
    chars?: number;
}, options?: ResumeOptions): string;
export declare function inheritanceForSession(session: Session | undefined, bounds?: {
    chars?: number;
}, options?: ResumeOptions): string;
//# sourceMappingURL=carryover.d.ts.map