import { readModeRecord } from './mode.js';
export const QUESTION_REPLY_SOURCE_KIND = 'user-question-reply';
export function isUserAuthoredSource(source) {
    return source?.kind === 'user' || source?.kind === QUESTION_REPLY_SOURCE_KIND;
}
export function isQuestionReplySource(source) {
    return source?.kind === QUESTION_REPLY_SOURCE_KIND;
}
export function startsTurn(source) {
    return source?.kind === 'user';
}
export const BLOCK_ADMISSION_ENFORCED = true;
export function canAcceptBlock(session) {
    if (!BLOCK_ADMISSION_ENFORCED)
        return true;
    return canAcceptBlockWhenEnforced(session);
}
export function canAcceptBlockWhenEnforced(session) {
    const record = readModeRecord(session);
    if (record === undefined || record.enabled !== true)
        return false;
    const mode = record.workflowMode;
    return mode !== 'off';
}
//# sourceMappingURL=user-source.js.map