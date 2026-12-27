import { DISPATCHER_OPS, decideIntent, decideRawIntent, isAddressPath, isFullSubagentPath, resultRecipient, } from './policy.js';
import { DispatcherSession } from './session.js';
import { boardReader } from './board-reader.js';
export { DISPATCHER_OPS, decideIntent, decideRawIntent, DispatcherSession, boardReader, isAddressPath, isFullSubagentPath, resultRecipient, };
export function createDispatcherSession(boardDir) {
    const session = new DispatcherSession(boardDir);
    session.start();
    return session;
}
export function handleDispatcherIntent(session, intent) {
    return session.handle(intent);
}
export function handleDispatcherRawIntent(session, raw) {
    return session.handleRaw(raw);
}
export function stopDispatcherSession(session) {
    return session.stop();
}
export function resumeDispatcherBoard(session) {
    return session.resume();
}
//# sourceMappingURL=dispatcher.js.map