import { type CheckpointInput, type WorkflowCheckpoint } from './schema.js';
export interface CheckpointWriteResult {
    path: string;
    bytes: number;
    checksum: string;
}
export declare function checkpointFileName(runId: string): string;
export declare function writeCheckpoint(filePath: string, input: CheckpointInput): Promise<CheckpointWriteResult>;
export declare function readCheckpoint(filePath: string): Promise<WorkflowCheckpoint>;
export declare const CHECKPOINT_PRUNE_LIMITS: {
    readonly retainMs: {
        readonly default: number;
        readonly min: 60000;
    };
    readonly resumeAgeMs: {
        readonly default: 604800000;
    };
    readonly minAgeMs: {
        readonly default: number;
        readonly min: 0;
    };
    readonly maxFiles: {
        readonly default: 128;
        readonly min: 1;
    };
    readonly maxScanEntries: 4096;
};
export interface CheckpointPruneOptions {
    dir: string;
    now?: number;
    retainMs?: number;
    resumeAgeMs?: number;
    minAgeMs?: number;
    maxFiles?: number;
    maxScanEntries?: number;
    dryRun?: boolean;
}
export interface CheckpointPruneResult {
    dir: string;
    dryRun: boolean;
    removed: string[];
    kept: number;
    failed: {
        path: string;
        reason: string;
    }[];
    truncated: boolean;
    error?: string;
}
export declare function pruneCheckpoints(options: CheckpointPruneOptions): Promise<CheckpointPruneResult>;
//# sourceMappingURL=writer.d.ts.map