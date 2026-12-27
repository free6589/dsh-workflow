export type DispatcherLifecycle = 'pending' | 'running' | 'completed' | 'blocked';
export type DispatcherOp = 'create' | 'update-pending' | 'reassign' | 'mark-blocked';
export interface DispatcherTask {
    id: string;
    title: string;
    status: DispatcherLifecycle;
    owner?: string;
    creator?: string;
    objective?: string;
    blockedReason?: string;
    queueSeq?: number;
    verdict?: 'pass' | 'fail';
}
export type DispatcherTaskPatch = {
    [K in keyof DispatcherTask]?: DispatcherTask[K] | undefined;
};
export interface TaskReader {
    get(id: string): DispatcherTask | undefined;
    has(id: string): boolean;
}
export type DispatcherIntent = {
    op: 'create';
    id: string;
    title: string;
    objective?: string;
    owner?: string;
    creator?: string;
} | {
    op: 'update-pending';
    id: string;
    title?: string;
    objective?: string;
} | {
    op: 'reassign';
    id: string;
    owner: string;
    reason?: string;
} | {
    op: 'mark-blocked';
    id: string;
    reason: string;
};
export type DispatcherEffect = {
    kind: 'insert';
    task: DispatcherTask;
} | {
    kind: 'patch';
    id: string;
    patch: DispatcherTaskPatch;
};
export type DispatcherRefusalCode = 'forbidden:completed-immutable' | 'forbidden:running-immutable' | 'forbidden:verdict-immutable' | 'invalid:unknown-op' | 'invalid:task-missing' | 'invalid:duplicate-id' | 'invalid:not-pending' | 'invalid:already-blocked' | 'invalid:bad-intent' | 'invalid:bad-address' | 'invalid:session-inactive';
export type DispatcherDecision = {
    ok: true;
    op: DispatcherOp;
    id: string;
    effect: DispatcherEffect;
} | {
    ok: false;
    op: string;
    id?: string;
    code: DispatcherRefusalCode;
    message: string;
};
export declare const DISPATCHER_OPS: readonly DispatcherOp[];
export declare function isAddressPath(value: string): boolean;
export declare function isFullSubagentPath(value: string): boolean;
export declare function resultRecipient(task: DispatcherTask): string | undefined;
export declare function decideIntent(read: TaskReader, intent: DispatcherIntent): DispatcherDecision;
export declare function decideRawIntent(read: TaskReader, raw: Record<string, unknown>): DispatcherDecision;
//# sourceMappingURL=policy.d.ts.map