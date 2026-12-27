import type { WorkflowStopReason } from './workflow-engine.js';
import type { WorkflowLogger } from './run.js';
import type { GuardianReportFinding } from './types.js';
export declare const GUARDIAN_LIMITS: {
    readonly maxChildren: 256;
    readonly maxFindings: 32;
    readonly labelChars: 160;
    readonly reasonChars: 400;
    readonly childTimeoutCapMs: 7200000;
    readonly childTimeoutFloorMs: 5000;
    readonly checkIntervalMs: 10000;
    readonly unloadTimeoutMs: 3000;
};
export type GuardianSignal = 'timeout' | 'heartbeat-loss';
export interface GuardianFinding {
    seq: number;
    label: string;
    signal: GuardianSignal;
    action: 'observe' | 'rescue';
    reason: string;
    atMs: number;
}
export interface GuardianSettlement {
    findings: GuardianFinding[];
    cancelled: boolean;
}
export declare function guardianReportFindings(findings: readonly GuardianFinding[]): GuardianReportFinding[];
export interface GuardianRunHandle {
    readonly id: string;
    cancel(reason?: string): void;
}
export interface FileHeartbeat {
    path: string;
    atMs: number;
}
export type FileHeartbeatReader = (writesPaths: readonly string[]) => FileHeartbeat | undefined;
export interface SessionHeartbeat {
    atMs: number;
}
export type SessionHeartbeatReader = (childId: string) => SessionHeartbeat | undefined;
export interface GuardianOptions {
    runId: string;
    childBudgetMs: number;
    now?: () => number;
    schedule?: (fn: () => void, ms: number) => unknown;
    cancelSchedule?: (handle: unknown) => void;
    logger?: WorkflowLogger;
    state?: object;
    fileHeartbeat?: FileHeartbeatReader;
    writesPathsForPhase?: (phase: string) => string[];
    sessionHeartbeat?: SessionHeartbeatReader;
    rescue?: (childId: string, guidance: string) => void;
    onFinding?: (finding: GuardianFinding) => void;
}
export declare function guardianChildBudgetMs(timeoutMs: number, childTimeoutMs?: number): number;
export declare function createRunGuardian(options: GuardianOptions): RunGuardian;
export interface RunGuardian {
    readonly runId: string;
    readonly findings: GuardianFinding[];
    readonly cancelled: boolean;
    adopt(handle: GuardianRunHandle): void;
    agentStart(info: unknown, member?: unknown): void;
    agentEnd(info: unknown, member?: unknown): void;
    runEnd(info: unknown): void;
    runHeartbeat(info: unknown, at?: number): void;
    noteRescue(info: unknown, message: unknown): void;
    check(now?: number): GuardianFinding[];
    finish(stop?: WorkflowStopReason): GuardianSettlement;
    dispose(): void;
    readonly stats: {
        runId: string;
        armed: boolean;
        budgetMs: number;
        children: number;
        open: number;
        settled: number;
        findings: number;
        cancelled: boolean;
        timerArmed: boolean;
        listeners: number;
        disposed: boolean;
    };
}
export declare function registerRunGuardian(state: object, guardian: RunGuardian): void;
export declare function unregisterRunGuardian(state: object, guardian: RunGuardian): void;
export declare function registeredRunGuardians(state: object): number;
export declare function openRunGuardianChildren(state: object): number;
export declare function unloadRunGuardians(state: object): number;
//# sourceMappingURL=guardian.d.ts.map