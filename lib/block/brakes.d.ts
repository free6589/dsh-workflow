import type { BlockLedgerOptions } from './index.js';
export declare const HEARTBEATS_FILE: "heartbeats.jsonl";
export declare const HEARTBEAT_OBSERVATION_LIMIT = 200;
export interface HeartbeatObservation {
    v: 1;
    kind: 'heartbeat';
    sessionId: string;
    blockIds: string[];
    at: string;
}
export declare function heartbeatsFile(options?: BlockLedgerOptions): string;
export declare function readHeartbeatObservations(options?: BlockLedgerOptions): HeartbeatObservation[];
export declare function openBlockIds(sessionId: string, options: BlockLedgerOptions): Promise<string[]>;
export interface HeartbeatBrakeInput {
    ctx: {
        on?: unknown;
    };
    logger: {
        warn(message: string): void;
    };
    enabled: boolean;
    options?: {
        dir?: string;
        now?: () => number;
        limit?: number;
    };
}
export declare function installHeartbeatBrakes(input: HeartbeatBrakeInput): () => void;
//# sourceMappingURL=brakes.d.ts.map