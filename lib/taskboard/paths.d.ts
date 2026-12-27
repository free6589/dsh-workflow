import { type TaskBoard } from './store.js';
import { type TaskboardOptions } from './types.js';
export declare const TASKBOARD_DIR_ENV: "DSH_WORKFLOW_TASKBOARD_DIR";
export interface TaskboardDirectoryOptions {
    dir?: string | undefined;
}
export declare function taskboardDir(options?: TaskboardDirectoryOptions): string;
export declare function taskboardFile(options?: TaskboardDirectoryOptions): string;
export declare function openDefaultTaskboard(options?: TaskboardDirectoryOptions & TaskboardOptions): Promise<TaskBoard>;
//# sourceMappingURL=paths.d.ts.map