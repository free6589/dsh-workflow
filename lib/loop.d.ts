import type { WorkflowLogger } from './run.js';
export declare const LOOP_TASK_TITLE = "Loop heartbeat";
export declare const LOOP_PROMPT_PREFIX = "[dsh-workflow loop]";
export declare function isLoopHeartbeat(text: string): boolean;
export declare const DEFAULT_LOOP_INTERVAL_MINUTES = 60;
export declare const MAX_LOOP_INTERVAL_MINUTES: number;
export declare const MAX_LOOP_PROMPT_CHARS = 4000;
export declare const LOOP_ROUTE_PATH = "/dsh-workflow/loop";
export declare const ITERATE_TASK_TITLE = "RSI heartbeat";
export declare const ITERATE_ROUTE_PATH = "/dsh-workflow/iterate";
export declare const LOOP_TOOL_NAME = "dsh_loop";
export type LoopErrorCode = 'loop/user-only' | 'loop/session' | 'loop/interval' | 'loop/prompt' | 'loop/unavailable' | 'loop/action' | 'loop/schedule-refused';
export declare class LoopError extends Error {
    readonly code: LoopErrorCode;
    constructor(code: LoopErrorCode, message: string);
}
export interface LoopScheduleTarget {
    readonly kind: string;
    readonly sessionId?: string;
}
export interface LoopScheduleTask {
    readonly id: string;
    readonly title: string;
    readonly prompt: string;
    readonly kind: string;
    readonly rrule?: string;
    readonly scheduledAt: string;
    readonly status: 'active' | 'paused' | 'ended';
    readonly createdAt?: string;
    readonly target: LoopScheduleTarget;
    readonly lastDelivery?: {
        readonly scheduledAt: string;
        readonly deliveredAt: string;
    };
}
export interface LoopScheduleCreate {
    readonly title: string;
    readonly prompt: string;
    readonly timing: {
        readonly kind: 'rrule';
        readonly rrule: string;
    };
    readonly target: {
        readonly kind: 'session';
        readonly sessionId: string;
    };
}
export type LoopScheduleEdit = {
    readonly id: string;
    readonly action: 'update';
    readonly patch: {
        readonly prompt?: string;
        readonly active?: boolean;
        readonly timing?: {
            readonly kind: 'rrule';
            readonly rrule: string;
        };
    };
} | {
    readonly id: string;
    readonly action: 'delete';
};
export interface LoopScheduleLike {
    create(request: LoopScheduleCreate, actorSessionId?: string, signal?: AbortSignal): Promise<LoopScheduleTask>;
    catalog(): Promise<LoopScheduleTask[]>;
    edit(request: LoopScheduleEdit, actorSessionId?: string, signal?: AbortSignal): Promise<unknown>;
}
export interface LoopSnapshot {
    readonly open: boolean;
    readonly sessionId: string;
    readonly taskId?: string;
    readonly intervalMinutes?: number;
    readonly rounds?: number;
    readonly nextAt?: string;
    readonly taskStatus?: 'active' | 'paused' | 'ended';
    readonly createdAt?: string;
    readonly lastDeliveredAt?: string;
    readonly promptCurrent?: boolean;
}
export interface LoopOpenRequest {
    readonly sessionId: string;
    readonly intervalMinutes?: number;
    readonly prompt?: string;
}
export interface LoopSessionRequest {
    readonly sessionId: string;
}
export interface LoopPolicy {
    readonly intervalMinutes: number;
    readonly rounds: number;
    readonly failStreak: number;
}
export interface LoopServiceDeps {
    readonly schedule: () => LoopScheduleLike | undefined;
    readonly logger: WorkflowLogger;
    readonly policy?: () => LoopPolicy;
    readonly now?: () => number;
    readonly identity?: LoopIdentity;
}
export interface LoopIdentity {
    readonly title: string;
    readonly promptPrefix?: string;
    readonly defaultPrompt?: (policy: LoopPolicy) => string;
}
export interface LoopService {
    available(): boolean;
    open(request: LoopOpenRequest, actorSessionId?: string): Promise<LoopSnapshot>;
    close(request: LoopSessionRequest, actorSessionId?: string): Promise<LoopSnapshot>;
    status(request: LoopSessionRequest): Promise<LoopSnapshot>;
    stopAll(reason: string): Promise<number>;
    forgetSession(sessionId: string): Promise<number>;
}
export declare function isLoopSlot(task: LoopScheduleTask, sessionId?: string): boolean;
export declare function isLoopTask(task: LoopScheduleTask, sessionId?: string): boolean;
export declare function loopPolicyFromConfig(timeoutMs: number, intervalMinutes: number, rounds: number, failStreak: number): LoopPolicy;
export declare function loopRrule(intervalMinutes: number, rounds: number, now: number): string;
export declare function intervalMinutesOf(rrule: string): number | undefined;
export declare function roundsOf(rrule: string): number | undefined;
export declare function defaultLoopPrompt(failStreak: number): string;
export declare function createLoopService(deps: LoopServiceDeps): LoopService;
export declare function scheduleServiceOf(ctx: {
    readonly get?: (name: string) => unknown;
}): LoopScheduleLike | undefined;
export declare function deleteSessionHeartbeats(service: LoopScheduleLike, sessionId: string, logger: WorkflowLogger, slot?: (task: LoopScheduleTask, sessionId?: string) => boolean): Promise<number>;
//# sourceMappingURL=loop.d.ts.map