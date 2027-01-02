import type { RunOutcome } from './run.js';
import type { FinalStatus, WorkflowReport } from './types.js';
export declare const FIXED_BACKGROUND_RETENTION = 20;
export type BackgroundRunStatus = 'running' | FinalStatus;
export interface BackgroundRunView {
    runId: string;
    status: BackgroundRunStatus;
    startedAt: string;
    elapsedMs: number;
    objective: string;
    sessionId?: string;
    report?: WorkflowReport;
    error?: string;
    cancelled?: boolean;
    warnings?: string[];
}
export interface BackgroundAdmission {
    sessionId: string;
    objective: string;
    nameSlug?: string;
    writesPaths?: string[];
}
export type BackgroundSettlement = (view: BackgroundRunView, alreadyWatched: boolean) => void;
export declare class BackgroundRuns {
    private readonly records;
    private seq;
    private readonly retention;
    constructor(retention?: number);
    admit(admission: BackgroundAdmission, start: () => Promise<RunOutcome>, settle?: BackgroundSettlement): BackgroundRunView;
    private run;
    private announce;
    private prune;
    private crossRunOverlaps;
    view(runId: string): BackgroundRunView | undefined;
    list(): BackgroundRunView[];
    wait(runId: string, waitMs: number): Promise<BackgroundRunView | undefined>;
    shutdown(): void;
    get activeCount(): number;
    private viewOf;
}
export declare const CROSS_RUN_WARNING_LIMIT = 3;
export interface DeclaredWriter {
    writesPaths?: string[] | null;
}
export declare function declaredWritePaths(tasks: readonly DeclaredWriter[] | undefined): string[] | undefined;
//# sourceMappingURL=background.d.ts.map