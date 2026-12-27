import type { Context } from '@deepseek-ai/cordis';
import type { Agent } from '@deepseek-ai/dsh-agent';
import type { Session } from '@deepseek-ai/dsh-session';
import type { WorkflowRun } from './workflow-engine.js';
import type { NamingLanguage } from './naming.js';
import { BackgroundRuns } from './background.js';
import type { DeliveryView } from './delivery/index.js';
import type { DisposeRecord, ProgressPlanAnnounceTask } from './records.js';
import type { NormalizedTask, ResolvedConfig, WorkflowReport } from './types.js';
export declare function armRunDeadline(deadlineMs: number, onDeadline: () => void): (() => void) | undefined;
export interface WorkflowLogger {
    warn(message: string): void;
    info?(message: string): void;
}
export interface ActiveRunInfo {
    runId: string;
    sessionId: string;
    session?: Session;
    startedAtMs: number;
    routes?: string[];
}
export interface ActiveState {
    disposed: boolean;
    pending: number;
    readonly createdAt: number;
    readonly controller: AbortController;
    readonly runs: Set<WorkflowRun>;
    readonly active: Map<WorkflowRun, ActiveRunInfo>;
    readonly starting: Map<string, number>;
    unloadedAt?: number;
    readonly background: BackgroundRuns;
    signals?: string[];
}
export declare function createActiveState(): ActiveState;
export declare function formatElapsed(ms: number): string;
export declare function activeCountOfSession(state: ActiveState, sessionId: string): number;
export declare function configRouteLabels(config: ResolvedConfig): string[];
export declare function snapshotBusyRoutes(state: ActiveState): string[];
export declare function workflowLabel(config: ResolvedConfig): string;
export declare function writesPathsForPhase(tasks: NormalizedTask[] | null, phase: string): string[];
export interface DisposalContext {
    logger?: WorkflowLogger;
    callSite?: string;
    drain?: Partial<UnloadDrainPolicy>;
    openChildren?: (state: ActiveState) => number;
    sleep?: (ms: number) => Promise<void>;
}
export interface UnloadDrainPolicy {
    maxMs: number;
    quietMs: number;
    stepMs: number;
}
export declare function disposeActiveState(state: ActiveState, context?: DisposalContext): Promise<DisposeRecord>;
export interface CombinedSignal {
    signal: AbortSignal;
    dispose: () => void;
}
export declare function anySignal(signals: AbortSignal[]): CombinedSignal;
export interface RunWorkflowOptions {
    ctx: Context;
    config: ResolvedConfig;
    state: ActiveState;
    logger: WorkflowLogger;
    agent: Agent;
    objective: string;
    callerTasks?: NormalizedTask[];
    carryover?: string;
    signals?: AbortSignal[];
    cancelSettleMs?: number;
    steering?: {
        sessionId: string;
    };
    captainBrief?: string;
    resumeLister?: import('./checkpoint/wiring.js').CheckpointLister | 'skip';
    failureMode?: 'throw' | 'report';
}
export interface RunOutcome {
    report: WorkflowReport;
    ok: boolean;
    cause?: string;
    delivery?: DeliveryView;
}
export declare function progressNamingLanguage(ctx: Context): NamingLanguage;
export declare function parsePlanAnnounce(line: string): ProgressPlanAnnounceTask[] | undefined;
export declare function keepCancelledWork(value: unknown, objective: string, config: ResolvedConfig, phase: string, message: string): WorkflowReport | undefined;
export declare function assertRunCapacity(state: ActiveState, config: ResolvedConfig, agent: Agent): void;
export declare const DEFAULT_CANCEL_SETTLE_MS = 15000;
export declare function runWorkflow(options: RunWorkflowOptions): Promise<RunOutcome>;
//# sourceMappingURL=run.d.ts.map