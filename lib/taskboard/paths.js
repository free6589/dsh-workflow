import { homedir } from 'node:os';
import { join } from 'node:path';
import { openTaskboard } from './store.js';
import { TASKBOARD_STORE_FILE } from './types.js';
export const TASKBOARD_DIR_ENV = 'DSH_WORKFLOW_TASKBOARD_DIR';
export function taskboardDir(options = {}) {
    if (options.dir !== undefined && options.dir.trim() !== '')
        return options.dir;
    const override = process.env[TASKBOARD_DIR_ENV];
    if (override !== undefined && override.trim() !== '')
        return override;
    const home = process.env.DSH_HOME;
    const base = home !== undefined && home.trim() !== '' ? home : join(homedir(), '.dsh');
    return join(base, 'taskboards', 'dsh-workflow');
}
export function taskboardFile(options = {}) {
    return join(taskboardDir(options), TASKBOARD_STORE_FILE);
}
export function openDefaultTaskboard(options = {}) {
    return openTaskboard(taskboardDir(options), {
        lockTimeoutMs: options.lockTimeoutMs,
        lockStaleMs: options.lockStaleMs,
    });
}
//# sourceMappingURL=paths.js.map