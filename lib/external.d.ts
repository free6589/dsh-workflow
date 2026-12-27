import type { WorkflowAgentOutcome, WorkflowStopReason } from './workflow-engine.js';
import type { ProgressImageRef } from './records.js';
export declare const EXTERNAL_RUN_PREFIX = "external:";
export declare const EXTERNAL_SEQ_BASE = 1000000;
export declare const EXTERNAL_CHILD_LIMIT = 32;
export declare const EXTERNAL_SESSION_LIMIT = 64;
export interface ExternalSessionHeader {
    readonly origin?: string;
    readonly parentSession?: string;
}
export interface ExternalBridgeHost {
    on?: (event: string, handler: (...args: unknown[]) => void) => unknown;
    get?: (name: string) => unknown;
}
export interface ExternalBridgeInput {
    ctx: ExternalBridgeHost;
    logger: {
        warn(message: string): void;
    };
    label: () => string;
}
export declare function externalParentOf(header: ExternalSessionHeader | undefined | null): string | undefined;
export declare function externalRunId(childId: string): string;
export declare function isExternalRunId(runId: string): boolean;
export declare function nextExternalSeq(highestSeq: number): number;
export declare function externalImageRefOf(value: unknown): ProgressImageRef | undefined;
export declare const EXTERNAL_TASK_TITLE_CHARS = 96;
export declare function externalTaskTitleOf(data: unknown): string | undefined;
export declare function externalCatalogTitleOf(data: unknown): string | undefined;
export declare function externalImagesOf(data: unknown): ProgressImageRef[];
export declare function externalTurnOutcome(data: unknown): WorkflowAgentOutcome | undefined;
export declare function externalStopReason(outcome: WorkflowAgentOutcome): WorkflowStopReason;
export declare function installExternalBridge(input: ExternalBridgeInput): () => void;
//# sourceMappingURL=external.d.ts.map