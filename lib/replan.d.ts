import type { NormalizedTask, TaskStatus } from './types.js';
export declare const REPLAN_LIMITS: {
    readonly maxEdits: 16;
    readonly maxDecisions: 12;
    readonly decisionChars: 240;
    readonly maxIntents: 8;
    readonly intentChars: 2000;
    readonly maxBoundaries: 4;
};
export interface ReplanEdit {
    action: 'add' | 'update' | 'remove';
    id?: string;
    task?: Partial<NormalizedTask> & {
        id?: string;
    };
}
export interface ReplanRequest {
    version: number;
    edits: ReplanEdit[];
    order?: string[][];
    reason?: string;
    intentIds?: string[];
}
export interface ReplanState {
    version: number;
    settled: Record<string, TaskStatus>;
    inFlight?: string[];
    waves: NormalizedTask[][];
    wavesUsed?: number;
    maxTasks: number;
    waveLimit: number;
}
export interface ReplanDecision {
    version: number;
    wave: number;
    decision: 'applied' | 'rejected' | 'none';
    reason: string;
    addedTaskIds: string[];
    updatedTaskIds: string[];
    removedTaskIds: string[];
    reordered: boolean;
}
export type ReplanOutcome = {
    ok: true;
    version: number;
    waves: NormalizedTask[][];
    addedTaskIds: string[];
    updatedTaskIds: string[];
    removedTaskIds: string[];
    reordered: boolean;
    decisions: string[];
} | {
    ok: false;
    version: number;
    reason: string;
};
type MergeFn = (state: ReplanState, request: ReplanRequest) => ReplanOutcome;
export declare function replanMergeSource(): string;
export declare const mergeReplan: MergeFn;
export {};
//# sourceMappingURL=replan.d.ts.map