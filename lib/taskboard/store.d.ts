import { type CloseOptions, type CreateTaskInput, type TaskboardOptions, type TaskRecord } from './types.js';
export type { CloseOptions, CreateTaskInput, TaskRecord, TaskStatus, TaskboardOptions } from './types.js';
export { TASKBOARD_LIMITS, TASKBOARD_LOCK, TASKBOARD_LOCK_FILE, TASKBOARD_SCHEMA, TASKBOARD_STORE_FILE } from './types.js';
export { assertTaskRecord } from './types.js';
export type TaskboardErrorCode = 'duplicate-id' | 'not-found' | 'version-conflict' | 'invalid-transition' | 'immutable' | 'dependency-blocked' | 'dependency-cycle' | 'invalid-input' | 'too-large' | 'io' | 'integrity';
export declare class TaskboardError extends Error {
    readonly code: TaskboardErrorCode;
    readonly expectedVersion?: number | undefined;
    readonly actualVersion?: number | undefined;
    readonly unmet?: readonly string[] | undefined;
    readonly cycle?: readonly string[] | undefined;
    constructor(code: TaskboardErrorCode, message: string, extra?: {
        expectedVersion?: number | undefined;
        actualVersion?: number | undefined;
        unmet?: readonly string[] | undefined;
        cycle?: readonly string[] | undefined;
    });
}
export interface TaskSnapshot {
    task: TaskRecord;
}
export declare class TaskBoard {
    private readonly dir;
    private readonly file;
    private readonly lockFile;
    private readonly lockTimeoutMs;
    private readonly lockStaleMs;
    private readonly tasks;
    private constructor();
    static open(dir: string, options?: TaskboardOptions): Promise<TaskBoard>;
    get directory(): string;
    get size(): number;
    reload(): Promise<void>;
    get(id: string): TaskRecord;
    has(id: string): boolean;
    list(): TaskRecord[];
    arrival(): TaskRecord[];
    create(input: CreateTaskInput): Promise<TaskRecord>;
    claim(id: string, owner: string, expectedVersion?: number): Promise<TaskRecord>;
    complete(id: string, expectedVersion?: number): Promise<TaskRecord>;
    fail(id: string, options?: CloseOptions): Promise<TaskRecord>;
    blockTask(id: string, options?: CloseOptions): Promise<TaskRecord>;
    requeue(id: string, expectedVersion?: number): Promise<TaskRecord>;
    assign(id: string, owner: string, expectedVersion?: number): Promise<TaskRecord>;
    setDependencies(id: string, blockedBy: readonly string[], expectedVersion?: number): Promise<TaskRecord>;
    private requireAcyclic;
    private requireDependencies;
    private mutate;
    private withLock;
    private takeLock;
    private releaseLock;
    private clearAbandonedLock;
    private reapLock;
    private snapshotLock;
    private load;
    private stampLegacyArrival;
    private nextSeq;
    private persist;
}
export declare function openTaskboard(dir: string, options?: TaskboardOptions): Promise<TaskBoard>;
//# sourceMappingURL=store.d.ts.map