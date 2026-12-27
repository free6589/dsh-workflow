import type { Session } from '@deepseek-ai/dsh-session';
import type { BlockLedgerOptions } from './block/index.js';
import type { LoopBrakeCode, LoopBrakeInput, LoopBrakePort } from './loop-brakes.js';
import type { ResolvedConfig } from './types.js';
export declare const HEARTBEATS_LISTEN_FILE: "heartbeats-listen.jsonl";
export declare const HEARTBEAT_LISTEN_LIMIT = 200;
export type HeartbeatListenOutcome = 'observed' | 'continued' | 'stopped';
export interface HeartbeatListenObservation {
    v: 1;
    kind: 'heartbeat-listen';
    sessionId: string;
    outcome: HeartbeatListenOutcome;
    code?: string;
    at: string;
}
export declare function heartbeatsListenFile(options?: BlockLedgerOptions): string;
export declare function readHeartbeatListenObservations(options?: BlockLedgerOptions): HeartbeatListenObservation[];
export interface HeartbeatPayload {
    agent?: {
        session?: Session;
    } | undefined;
    messages?: unknown[] | undefined;
}
export declare function isHeartbeatMessage(message: HeartbeatMessageLike | null | undefined): boolean;
interface HeartbeatMessageLike {
    content?: unknown;
    source?: unknown;
}
export type HeartbeatReview = {
    kind: 'pass';
    reason: 'subagent' | 'loop-continuation';
} | {
    kind: 'stop';
    agentId: string;
    code: LoopBrakeCode;
    detail: string;
};
export interface HeartbeatReviewInput {
    loop?: LoopBrakePort | undefined;
    payload: HeartbeatPayload;
    config: () => LoopBrakeInput['config'];
}
export declare function reviewHeartbeat(input: HeartbeatReviewInput): HeartbeatReview;
export interface HeartbeatListenInput {
    ctx: {
        on?: unknown;
    };
    logger: {
        warn(message: string): void;
    };
    enabled: boolean;
    loop?: LoopBrakePort | undefined;
    config: ResolvedConfig;
    readConfig?: (() => ResolvedConfig) | undefined;
    options?: {
        dir?: string;
        now?: () => number;
        limit?: number;
    };
}
export declare function installHeartbeatListen(input: HeartbeatListenInput): () => void;
export {};
//# sourceMappingURL=heartbeat-listen.d.ts.map