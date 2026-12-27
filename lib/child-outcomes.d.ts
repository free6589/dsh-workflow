import type { FailureCategory, FailureClass, RoleName, WorkflowReport } from './types.js';
export declare const CHILD_OUTCOME_LIMIT = 512;
export declare const CHILD_CAUSE_CHARS = 200;
export declare const NULL_COLLAPSE_REASON = "no valid structured result";
export declare const CHILD_DEATH_MARKER = "CHILD_DEATH:";
export declare const CHILD_DEATH_FAMILIES: readonly FailureClass[];
export declare const CHILD_CAUSE_UNKNOWN = "the child ended abnormally (cause unknown)";
export interface ChildTerminal {
    stopReason: string;
    diagnostic?: string;
    code?: string;
}
export interface ChildOutcome extends ChildTerminal {
    seq: number;
    childId?: string;
    label?: string;
    role?: RoleName;
    attempt?: number;
    route?: string;
}
export interface ChildOutcomeLog {
    mark(): number;
    since(mark: number): ChildOutcome[];
    of(childId: string): ChildOutcome | undefined;
    add(outcome: Omit<ChildOutcome, 'seq'>): void;
}
export declare function createChildOutcomeLog(): ChildOutcomeLog;
export declare function emptyChildOutcomeLog(): ChildOutcomeLog;
export declare function failureClassForCode(code: string | undefined): FailureClass | undefined;
export declare function childFailureClass(outcome: ChildTerminal): FailureClass;
export declare function classifyChildFailureText(value: unknown): FailureClass;
export declare function childDeathRejection(outcome: ChildTerminal): string | undefined;
export declare function categoryForFailureClass(failureClass: FailureClass): FailureCategory;
export declare function childStopPhrase(outcome: ChildTerminal): string;
export declare function childFailureReason(role: string, outcome: ChildTerminal): string;
export declare function reclassifyNullCollapses(report: WorkflowReport, outcomes: readonly ChildOutcome[]): number;
export declare function roleOfChildTitle(title: string): {
    role: RoleName;
    attempt: number;
} | undefined;
//# sourceMappingURL=child-outcomes.d.ts.map