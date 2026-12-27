export type TaskStatus = 'pending' | 'in_progress' | 'completed' | 'failed' | 'blocked';
export declare const TASKBOARD_SCHEMA: "dsh-workflow.taskboard/v1";
export declare const TASKBOARD_STORE_FILE: "store.jsonl";
export declare const TASKBOARD_LOCK: {
    readonly defaultTimeoutMs: 5000;
    readonly defaultStaleMs: 5000;
    readonly retryMs: 4;
    readonly releaseAttempts: 2;
};
export declare const TASKBOARD_LOCK_FILE: ".store.jsonl.lock";
export interface TaskboardOptions {
    lockTimeoutMs?: number | undefined;
    lockStaleMs?: number | undefined;
}
export declare const TASKBOARD_LIMITS: {
    readonly maxBytes: 1048576;
    readonly maxTasks: 1024;
    readonly idChars: 200;
    readonly titleChars: 600;
    readonly ownerChars: 200;
    readonly blockedByItems: 64;
    readonly detailChars: 2000;
};
export interface TaskRecord {
    id: string;
    title: string;
    status: TaskStatus;
    owner: string | null;
    blocked_by: string[];
    version: number;
    seq?: number | undefined;
    createdAt: string;
    updatedAt: string;
    detail: string | null;
}
export interface CreateTaskInput {
    id: string;
    title: string;
    blocked_by?: readonly string[] | undefined;
}
export interface CasOptions {
    expectedVersion?: number | undefined;
}
export interface CloseOptions extends CasOptions {
    detail?: string | undefined;
}
export declare function assertTaskRecord(value: unknown): TaskRecord;
//# sourceMappingURL=types.d.ts.map