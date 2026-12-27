export declare const COMMAND_TIMEOUT_SECONDS = 120;
export declare const DEFAULT_CHILD_TIMEOUT_MS = 7200000;
export declare const CHILD_TIMEOUT_MAX_MS = 7200000;
export type TimeoutTier = 'command' | 'task' | 'run';
export interface TimeoutBudget {
    commandMs: number;
    taskMs: number;
    runMs?: number;
}
export declare function timeoutTierAt(elapsedMs: number, budget: TimeoutBudget): TimeoutTier | undefined;
export declare function resolveChildTimeoutMs(value: unknown): number;
export declare function childTimeoutReason(role: string, childTimeoutMs: number): string;
export declare function budgetLabel(ms: number): string;
export declare const GUARDIAN_WAIT_MS = 300000;
export declare const GUARDIAN_MAX_WAITS = 2;
export declare const GUARDIAN_ADJUDICATION_MS = 60000;
export type GuardianVerdict = 'wait' | 'kill' | 'rescue';
export declare function parseGuardianVerdict(value: unknown): GuardianVerdict | undefined;
export declare function guardianWaitMs(deadlineRemainingMs: number): number;
export declare function guardianDecision(verdict: GuardianVerdict | undefined, waitsUsed: number, deadlineRemainingMs: number): GuardianVerdict;
//# sourceMappingURL=timeout.d.ts.map