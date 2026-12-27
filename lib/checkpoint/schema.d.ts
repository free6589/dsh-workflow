import type { RoleName } from '../types.js';
export declare const CHECKPOINT_VERSION = "dsh-workflow.checkpoint/v1";
export declare const CHECKPOINT_LIMITS: {
    readonly maxBytes: 1048576;
    readonly objectiveChars: 4000;
    readonly causeChars: 600;
    readonly titleChars: 600;
    readonly errorChars: 1000;
    readonly criterionChars: 600;
    readonly claimChars: 1000;
    readonly locatorChars: 400;
    readonly digestChars: 12000;
    readonly branchChars: 200;
    readonly idChars: 120;
    readonly routeChars: 200;
    readonly digestRows: 64;
    readonly writesPathItems: 16;
    readonly writesPathChars: 300;
    readonly maxTasks: 128;
    readonly maxAgents: 512;
    readonly maxStages: 16;
    readonly maxEvidence: 1024;
    readonly attemptsCeiling: 16;
    readonly countCeiling: 1000000;
    readonly msCeiling: number;
};
export declare const ENGINE_HOOK_LIMITS: {
    readonly maxConcurrency: {
        readonly default: 10;
        readonly max: 100;
    };
    readonly maxRetries: {
        readonly default: 1;
        readonly max: 3;
    };
};
export type CheckpointStatus = 'running' | 'completed' | 'partial' | 'failed' | 'cancelled';
export type CheckpointTaskStatus = 'pending' | 'running' | 'verified' | 'failed' | 'cancelled';
export type CheckpointPlanSource = 'caller' | 'planner' | 'fallback' | 'unavailable';
declare const PHASE_NAMES: readonly ["plan", "execute", "verify", "synthesize", "answer"];
export type CheckpointPhase = (typeof PHASE_NAMES)[number];
export interface CheckpointRun {
    runId: string;
    sessionId?: string;
    name?: string;
    objective: string;
    status: CheckpointStatus;
    cause?: string;
}
export interface CheckpointPlanTask {
    id: string;
    title: string;
    writesPaths: string[] | null;
}
export interface CheckpointPlan {
    source: CheckpointPlanSource;
    taskCount: number;
    tasks: CheckpointPlanTask[];
}
export interface CheckpointTask {
    id: string;
    title: string;
    status: CheckpointTaskStatus;
    attempts: number;
    error?: string;
}
export interface CheckpointAgent {
    role: RoleName;
    outcome: 'ok' | 'failed';
    taskId?: string;
    attempt?: number;
    route?: string;
    failureClass?: string;
    reason?: string;
    startedAtMs?: number;
    durationMs?: number;
}
export interface CheckpointInFlight {
    seq: number;
    childId?: string;
    lastStep: string;
    taskId?: string;
    startedAtMs?: number;
}
export interface CheckpointStage {
    phase: CheckpointPhase;
    status: CheckpointStatus;
    startedAtMs?: number;
    endedAtMs?: number;
    error?: string;
}
export interface CheckpointEvidence {
    taskId: string;
    criterion: string;
    claim: string;
    locator?: string;
}
export interface CheckpointGit {
    branch?: string;
    head?: string;
    dirty: boolean;
    ahead?: number;
    behind?: number;
}
export interface CheckpointTime {
    startedAtMs: number;
    updatedAtMs: number;
    durationMs?: number;
    deadlineAtMs?: number;
}
export interface CheckpointMinContext {
    objective: string;
    digest: string;
    source: 'auto' | 'caller';
}
export interface CheckpointLimits {
    maxConcurrency: number;
    maxRetries: number;
    maxTasks: number;
    timeoutMs?: number;
}
export interface CheckpointWatchdog {
    deadlineHit: boolean;
    cancelled: boolean;
    deadlineMs?: number;
    cancelReason?: string;
}
export interface CheckpointIntegrity {
    algorithm: 'sha256';
    checksum: string;
    bytes: number;
}
export interface WorkflowCheckpoint {
    version: typeof CHECKPOINT_VERSION;
    run: CheckpointRun;
    plan: CheckpointPlan;
    tasks: CheckpointTask[];
    agents: CheckpointAgent[];
    stages: CheckpointStage[];
    inFlight?: CheckpointInFlight[];
    evidence: CheckpointEvidence[];
    git: CheckpointGit;
    time: CheckpointTime;
    minContext: CheckpointMinContext;
    limits: CheckpointLimits;
    watchdog: CheckpointWatchdog;
    integrity?: CheckpointIntegrity;
}
export interface CheckpointInput {
    run: {
        runId: string;
        objective: string;
        status: CheckpointStatus;
        sessionId?: string;
        name?: string;
        cause?: string;
    };
    plan: {
        source: CheckpointPlanSource;
        tasks: {
            id: string;
            title: string;
            writesPaths?: unknown;
        }[];
    };
    tasks?: {
        id: string;
        title: string;
        status: CheckpointTaskStatus;
        attempts: number;
        error?: string;
    }[];
    agents?: {
        role: RoleName;
        outcome: 'ok' | 'failed';
        taskId?: string;
        attempt?: number;
        route?: string;
        failureClass?: string;
        reason?: string;
        startedAtMs?: number;
        durationMs?: number;
    }[];
    stages?: {
        phase: CheckpointPhase;
        status: CheckpointStatus;
        startedAtMs?: number;
        endedAtMs?: number;
        error?: string;
    }[];
    inFlight?: {
        seq: number;
        childId?: string;
        lastStep: string;
        taskId?: string;
        startedAtMs?: number;
    }[];
    evidence?: {
        taskId: string;
        criterion: string;
        claim: string;
        locator?: string;
    }[];
    git?: {
        branch?: string;
        head?: string;
        dirty: boolean;
        ahead?: number;
        behind?: number;
    };
    time?: {
        startedAtMs?: number;
        updatedAtMs?: number;
        durationMs?: number;
        deadlineAtMs?: number;
    };
    minContext?: {
        objective?: string;
        digest: string;
    };
    limits?: Partial<CheckpointLimits>;
    watchdog?: {
        deadlineHit?: boolean;
        cancelled?: boolean;
        deadlineMs?: number;
        cancelReason?: string;
    };
}
export declare class CheckpointError extends Error {
    readonly reason: 'invalid' | 'too-large' | 'integrity' | 'io';
    constructor(reason: CheckpointError['reason'], message: string);
}
export declare function canonicalJson(value: unknown): string;
export declare function stripIntegrity(checkpoint: WorkflowCheckpoint): WorkflowCheckpoint;
export declare function sealCheckpoint(checkpoint: WorkflowCheckpoint): WorkflowCheckpoint;
export declare function verifyCheckpointIntegrity(checkpoint: WorkflowCheckpoint): {
    ok: boolean;
    detail?: string;
};
export declare function buildMinContextDigest(input: {
    objective: string;
    tasks: readonly {
        id: string;
        title: string;
        status: CheckpointTaskStatus;
    }[];
    evidence?: readonly {
        taskId: string;
        criterion: string;
        claim: string;
    }[];
    open?: readonly string[];
    uncertain?: readonly string[];
}): string;
export declare function buildCheckpoint(input: CheckpointInput, now?: number): WorkflowCheckpoint;
export declare function assertCheckpoint(value: unknown): WorkflowCheckpoint;
export declare function limitContractViolations(limits: Pick<CheckpointLimits, 'maxConcurrency' | 'maxRetries'>): string[];
export {};
//# sourceMappingURL=schema.d.ts.map