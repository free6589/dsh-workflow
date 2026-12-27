export interface WorkflowMetaPhase {
    readonly title: string;
    readonly detail?: string;
}
export interface WorkflowMeta {
    readonly name: string;
    readonly description: string;
    readonly phases: readonly WorkflowMetaPhase[];
}
export interface WorkflowStartRequest {
    script: string;
    meta: unknown;
    args?: Record<string, unknown>;
    parent: unknown;
    signal?: AbortSignal;
    maxTotalAgents?: number;
    subagentProvider?: string;
}
export type WorkflowStopReason = 'completed' | 'error' | 'cancelled';
export type WorkflowAgentOutcome = 'completed' | 'failed' | 'cancelled';
export interface WorkflowResult {
    value: unknown;
    stopReason: WorkflowStopReason;
    error?: string;
    agentsStarted: number;
}
export interface WorkflowAgentInfo {
    seq: number;
    label: string;
    phase?: string;
    childId: string;
}
export interface WorkflowAgentEndInfo extends WorkflowAgentInfo {
    outcome: WorkflowAgentOutcome;
}
export interface WorkflowRun {
    readonly id: string;
    readonly meta: WorkflowMeta;
    readonly result: Promise<WorkflowResult>;
    cancel(reason?: string): void;
    dispose(): Promise<void>;
}
export type WorkflowErrorCode = 'SCRIPT_PARSE' | 'META_INVALID' | 'INVALID_ARGUMENT' | 'UNSUPPORTED_OPTION' | 'UNSUPPORTED_SCHEMA' | 'AGENT_CAP' | 'ITEM_CAP' | 'AGENT_START' | 'AGENT_RESULT' | 'RESULT_UNSERIALIZABLE' | 'CANCELLED';
export declare class WorkflowError extends Error {
    readonly code: WorkflowErrorCode;
    readonly fatal: boolean;
    constructor(message: string, code: WorkflowErrorCode, options?: {
        cause?: unknown;
    });
}
export declare function isFatalWorkflowError(error: unknown): boolean;
export declare class MaterializeError extends Error {
    readonly path: string;
    readonly reason: string;
    constructor(path: string, reason: string);
}
export declare function materializeFromRealm(value: unknown, root?: string): unknown;
export declare function validateWorkflowMeta(value: unknown): WorkflowMeta;
export interface WorkflowActivationResult {
    output: readonly {
        type?: string;
        text?: string;
    }[];
    stopReason: string;
    diagnostic?: string;
}
export interface WorkflowActivation {
    childId?: string;
    name?: string;
    result: Promise<WorkflowActivationResult>;
    dispose(): Promise<void>;
}
export interface WorkflowActivationSpec {
    provider: string;
    label: string;
    prompt: [{
        type: 'text';
        text: string;
    }];
    parent: unknown;
    signal: AbortSignal;
    delivery: 'caller';
    agentOptions?: {
        provider?: string;
        model?: string;
    };
}
export interface WorkflowEngineHost {
    startActivation(spec: WorkflowActivationSpec): Promise<WorkflowActivation>;
    emit?(eventName: string, ...args: unknown[]): unknown;
    logger?: {
        warn(message: string): void;
    };
}
export interface WorkflowEngineOptions {
    provider?: string;
    maxConcurrentAgents?: number;
    maxTotalAgents?: number;
    maxItemsPerCall?: number;
    syncTimeoutMs?: number;
}
export interface WorkflowEngine {
    start(request: WorkflowStartRequest): WorkflowRun;
}
export declare function createWorkflowEngine(host: WorkflowEngineHost, options?: WorkflowEngineOptions): WorkflowEngine;
//# sourceMappingURL=workflow-engine.d.ts.map