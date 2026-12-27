import type { BackgroundRunStatus, BackgroundRunView } from '../background.js';
import type { TaskBoardFace } from '../card-export/board.js';
import type { ReportLang } from '../report-copy.js';
export interface OverviewRun {
    runId: string;
    status: BackgroundRunStatus;
    startedAt: string;
    elapsedMs: number;
    objective: string;
    sessionId?: string;
    cancelled?: boolean;
    error?: string;
    warnings?: string[];
}
export interface OverviewCard {
    id: string;
    title: string;
    status: string;
    parentId?: string;
    archivedAt?: unknown;
    hidden?: unknown;
}
export declare const OVERVIEW_COLUMNS: readonly ["backlog", "todo", "running", "done", "failed"];
export type OverviewColumn = typeof OVERVIEW_COLUMNS[number];
export interface OverviewBoard {
    present: boolean;
    readable: boolean;
    cards: OverviewCard[];
    waiting: number;
    columns: Record<OverviewColumn, number>;
    unknownColumns: number;
    offBoard: number;
}
export interface Overview {
    runs: {
        running: OverviewRun[];
        finished: OverviewRun[];
        finishedCount: number;
        completedCount: number;
    };
    board: OverviewBoard;
}
export type BoardRead = {
    present: false;
} | {
    present: true;
    snapshot: unknown;
};
export declare function readBoard(face: TaskBoardFace | undefined): BoardRead;
export declare function gatherOverview(input: {
    runs: readonly BackgroundRunView[];
    board: BoardRead;
    includeFinished?: boolean;
}): Overview;
export declare function renderOverview(view: Overview, lang: ReportLang): string;
//# sourceMappingURL=gather.d.ts.map