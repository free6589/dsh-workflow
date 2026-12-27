import type { RoleName, WorkflowReport } from '../types.js';
import type { CheckpointGit, CheckpointInput, CheckpointLimits, CheckpointPhase, WorkflowCheckpoint } from './schema.js';
export declare const CHECKPOINT_WIRING_LIMITS: {
    readonly intervalMs: {
        readonly min: 1000;
        readonly max: 300000;
        readonly default: 30000;
    };
    readonly maxConsecutiveFailures: 3;
    readonly rememberedRuns: 4;
    readonly observedCalls: 512;
    readonly unloadWriteTimeoutMs: 3000;
    readonly staleAfterMs: {
        readonly min: 1000;
        readonly max: 86400000;
        readonly default: 120000;
    };
    readonly resumeAgeMs: {
        readonly min: 3600000;
        readonly max: 2592000000;
        readonly default: 604800000;
    };
    readonly statusScan: 24;
};
export declare const HOST_ROLES: readonly ["planner", "worker", "verifier", "supervisor", "synthesizer"];
export declare function isHostRole(value: unknown): value is RoleName;
export interface CheckpointDirectoryOptions {
    dir?: string;
}
export declare function checkpointDir(options?: CheckpointDirectoryOptions): string;
export declare function checkpointFile(runId: string, options?: CheckpointDirectoryOptions): string;
export declare function readLatestCheckpointSync(options?: StatusReadOptions): {
    path: string;
    checkpoint: WorkflowCheckpoint;
} | undefined;
export interface StatusReadOptions extends CheckpointDirectoryOptions {
    sessionId?: string;
    runId?: string;
}
export declare function phaseFromTitle(title: unknown): CheckpointPhase | undefined;
export type ResumeAction = 'resume' | 'wait' | 'none';
export interface ResumeDecision {
    action: ResumeAction;
    reason: string;
    runId: string;
    unfinished: string[];
    seed: string;
}
export interface ResumeOptions {
    now?: number;
    staleAfterMs?: number;
}
export declare const RESUME_DECISION_WIRING: {
    readonly wired: true;
    readonly entry: string | undefined;
    readonly note: "runWorkflow scans the checkpoint directory at startup and carries a resume seed as carry-over context";
};
export declare function resumeDecision(checkpoint: WorkflowCheckpoint, options?: ResumeOptions): ResumeDecision;
export interface ResumableCheckpoint {
    path: string;
    checkpoint: WorkflowCheckpoint;
    decision: ResumeDecision;
}
export interface CheckpointLister {
    listCheckpointFiles(dir: string): Promise<string[]>;
    checkpointMtimeMs(path: string): Promise<number | undefined>;
}
export interface FindResumableOptions extends ResumeOptions, CheckpointDirectoryOptions {
    sessionId?: string;
    logger?: CheckpointLogger;
    maxResumeAgeMs?: number;
    lister?: CheckpointLister;
    scanTimeoutMs?: number;
}
export declare const RESUME_SCAN_TIMEOUT_MS = 2000;
export declare function findResumableCheckpoint(options?: FindResumableOptions): Promise<ResumableCheckpoint | undefined>;
export declare function resumeCarryover(callerCarryover: string | undefined, resumed: ResumableCheckpoint | undefined): string | undefined;
export interface CheckpointLogger {
    warn(message: string): void;
    info?(message: string): void;
}
export interface CheckpointEventSource {
    on?: unknown;
}
export interface CheckpointRunHandle {
    id?: unknown;
    meta?: {
        name?: unknown;
    };
}
export interface CheckpointWriteSuccess {
    ok: true;
    path: string;
    bytes: number;
    checksum: string;
    terminal: boolean;
}
export interface CheckpointWriteFailure {
    ok: false;
    reason: string;
    detail?: string;
    terminal: boolean;
}
export type CheckpointWriteOutcome = CheckpointWriteSuccess | CheckpointWriteFailure;
export interface CheckpointFinish {
    report?: WorkflowReport;
    stopReason?: string;
    cause?: string;
    unloaded?: boolean;
}
export interface CheckpointObservedAgents {
    started: number;
    failed: number;
    cancelled: number;
}
export interface RunCheckpointRecorder {
    adopt(run: CheckpointRunHandle): void;
    noteDeadline(reason?: string): void;
    noteCancel(reason: string): void;
    finish(outcome?: CheckpointFinish): Promise<CheckpointWriteOutcome | undefined>;
    unload(reason: string): Promise<CheckpointWriteOutcome | undefined>;
    tick(): Promise<CheckpointWriteOutcome | undefined>;
    snapshot(): CheckpointInput | undefined;
    readonly stats: CheckpointRecorderStats;
    dispose(): void;
}
export interface CheckpointRecorderStats {
    runId?: string;
    runName?: string;
    disposed: boolean;
    unloaded: boolean;
    writes: number;
    failures: number;
    lastPath?: string;
    timerArmed: boolean;
    listeners: number;
    writesStopped: boolean;
    inFlight: number;
    agents: CheckpointObservedAgents;
}
export interface CheckpointRecorderOptions {
    eventSource?: CheckpointEventSource;
    logger?: CheckpointLogger;
    state?: object;
    directory?: string;
    intervalMs?: number;
    objective: string;
    sessionId?: string;
    startedAtMs?: number;
    limits?: Partial<CheckpointLimits> & {
        maxTotalAgents?: number;
    };
    git?: () => CheckpointGit | undefined;
    minContextDigest?: string;
    now?: () => number;
    schedule?: (fn: () => void, ms: number) => unknown;
    cancelSchedule?: (handle: unknown) => void;
    prune?: boolean;
    maxResumeAgeMs?: number;
}
export declare function createCheckpointRecorder(options: CheckpointRecorderOptions): RunCheckpointRecorder;
export declare function registerCheckpointRecorder(state: object, recorder: RunCheckpointRecorder): void;
export declare function unregisterCheckpointRecorder(state: object, recorder: RunCheckpointRecorder): void;
export declare function registeredCheckpointRecorders(state: object): number;
export declare function unloadCheckpointRecorders(state: object, cause: string, logger?: CheckpointLogger): Promise<number>;
//# sourceMappingURL=wiring.d.ts.map