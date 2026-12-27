import { type DispatcherDecision, type DispatcherIntent, type DispatcherTask, type TaskReader } from './policy.js';
export interface DispatcherResumeResult {
    restored: boolean;
    tasks: number;
    pending: number;
    path?: string;
}
export declare class DispatcherSession implements TaskReader {
    private readonly boardDir;
    private board;
    private memDir;
    private readonly overlays;
    private active;
    private mutex;
    private serialize;
    constructor(boardDir?: string);
    get isActive(): boolean;
    get path(): string | undefined;
    get(id: string): DispatcherTask | undefined;
    has(id: string): boolean;
    list(): DispatcherTask[];
    pending(): DispatcherTask[];
    start(): void;
    stop(): Promise<void>;
    resume(): Promise<DispatcherResumeResult>;
    handle(intent: DispatcherIntent): Promise<DispatcherDecision>;
    handleRaw(raw: Record<string, unknown>): Promise<DispatcherDecision>;
    private ensureBoard;
    private applyOverlay;
    private applyEffect;
}
//# sourceMappingURL=session.d.ts.map