export declare const STEERING_INBOX_EVENT: "agent/inbox/inserted";
export declare const STEERING_INBOX_SEEN = 64;
export interface SteeringInboxInput {
    ctx: unknown;
    logger: {
        warn(message: string): void;
        info?(message: string): void;
    };
    now?: () => number;
}
export declare function installSteeringInbox(input: SteeringInboxInput): () => void;
//# sourceMappingURL=steering-inbox.d.ts.map