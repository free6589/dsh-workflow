import { appendPluginRecord, pluginRecordOf } from '@deepseek-ai/dsh-session-store';
export const MODE_RECORD = 'plugin:dsh-workflow/mode';
export function isModeRecord(value) {
    if (typeof value !== 'object' || value === null)
        return false;
    const record = value;
    return record.v === 1
        && typeof record.enabled === 'boolean'
        && typeof record.turn === 'number'
        && Number.isFinite(record.turn)
        && typeof record.setBy === 'string'
        && (record.workflowMode === undefined || record.workflowMode === 'full' || record.workflowMode === 'triage');
}
export function readModeRecord(session) {
    if (session === undefined || typeof session.ownEvents !== 'function')
        return undefined;
    let current;
    for (const event of session.ownEvents()) {
        const record = pluginRecordOf(event);
        if (record === undefined || record.type !== MODE_RECORD)
            continue;
        const data = record.data;
        if (isModeRecord(data))
            current = data;
    }
    return current;
}
function sameModeRecord(left, right) {
    return left.v === right.v
        && left.enabled === right.enabled
        && left.turn === right.turn
        && left.setBy === right.setBy
        && (left.workflowMode ?? undefined) === (right.workflowMode ?? undefined);
}
export function setMode(session, record, logger) {
    if (session === undefined || typeof session.append !== 'function') {
        return { ok: false, reason: 'the session cannot persist plugin records' };
    }
    try {
        appendPluginRecord(session, MODE_RECORD, record);
    }
    catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        logger?.warn?.(`mode record not persisted (${record.setBy}): ${detail}`);
        return { ok: false, reason: detail };
    }
    const current = readModeRecord(session);
    const detail = current === undefined
        ? 'the record was not readable back'
        : sameModeRecord(current, record) ? undefined : 'the session still reads a different record';
    if (detail !== undefined) {
        logger?.warn?.(`mode record not persisted (${record.setBy}): ${detail}`);
        return { ok: false, reason: detail };
    }
    return { ok: true };
}
//# sourceMappingURL=mode.js.map