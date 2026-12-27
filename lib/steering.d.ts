export declare const STEERING_TOOL_NAME = "workflow_replan_intents";
export declare const STEERING_LIMITS: {
    readonly maxQueued: 8;
    readonly intentChars: 2000;
};
export interface SteeringIntent {
    id: string;
    text: string;
    atMs: number;
}
export interface SteeringPull {
    intents: SteeringIntent[];
    dropped: number;
}
export declare class SteeringQueue {
    readonly token: string;
    private readonly pending;
    private droppedCount;
    private sequence;
    constructor(token: string);
    get size(): number;
    get dropped(): number;
    push(text: string, nowMs?: number): boolean;
    take(): SteeringPull;
}
export declare function mintSteeringToken(): string;
export declare function openSteering(sessionId: string, token?: string): {
    token: string;
    queue: SteeringQueue;
};
export declare function closeSteering(token: string): void;
export declare function closeAllSteering(): void;
export declare function steeringForSession(sessionId: string): SteeringQueue | undefined;
export declare function pullSteering(token: unknown): SteeringPull;
//# sourceMappingURL=steering.d.ts.map