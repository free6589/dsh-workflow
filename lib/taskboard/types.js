export const TASKBOARD_SCHEMA = 'dsh-workflow.taskboard/v1';
export const TASKBOARD_STORE_FILE = 'store.jsonl';
export const TASKBOARD_LOCK = {
    defaultTimeoutMs: 5_000,
    defaultStaleMs: 5_000,
    retryMs: 4,
    releaseAttempts: 2,
};
export const TASKBOARD_LOCK_FILE = '.store.jsonl.lock';
export const TASKBOARD_LIMITS = {
    maxBytes: 1_048_576,
    maxTasks: 1_024,
    idChars: 200,
    titleChars: 600,
    ownerChars: 200,
    blockedByItems: 64,
    detailChars: 2_000,
};
export function assertTaskRecord(value) {
    if (typeof value !== 'object' || value === null)
        throw new Error('task row is not an object');
    const row = value;
    if (typeof row['id'] !== 'string' || row['id'] === '')
        throw new Error('task row has no id');
    if (typeof row['title'] !== 'string' || row['title'] === '')
        throw new Error('task row has no title');
    if (!isStatus(row['status']))
        throw new Error(`task row has an unknown status: ${String(row['status'])}`);
    if (row['owner'] !== null && typeof row['owner'] !== 'string') {
        throw new Error('task row owner is neither string nor null');
    }
    if (!Array.isArray(row['blocked_by']) ||
        !row['blocked_by'].every((entry) => typeof entry === 'string')) {
        throw new Error('task row blocked_by is not a string array');
    }
    if (typeof row['version'] !== 'number' || !Number.isInteger(row['version']) || row['version'] < 1) {
        throw new Error('task row version is not a positive integer');
    }
    if (typeof row['createdAt'] !== 'string' || typeof row['updatedAt'] !== 'string') {
        throw new Error('task row timestamps are not strings');
    }
    if (row['detail'] !== null && typeof row['detail'] !== 'string') {
        throw new Error('task row detail is neither string nor null');
    }
    if (row['seq'] !== undefined) {
        if (typeof row['seq'] !== 'number' || !Number.isInteger(row['seq']) || row['seq'] < 1) {
            throw new Error('task row seq is not a positive integer');
        }
    }
    return {
        id: row['id'],
        title: row['title'],
        status: row['status'],
        owner: row['owner'],
        blocked_by: [...row['blocked_by']],
        version: row['version'],
        ...(row['seq'] === undefined ? {} : { seq: row['seq'] }),
        createdAt: row['createdAt'],
        updatedAt: row['updatedAt'],
        detail: row['detail'],
    };
}
function isStatus(value) {
    return (value === 'pending' ||
        value === 'in_progress' ||
        value === 'completed' ||
        value === 'failed' ||
        value === 'blocked');
}
//# sourceMappingURL=types.js.map