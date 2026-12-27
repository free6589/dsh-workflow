import { DISPATCHER_OPS, decideIntent, decideRawIntent, isAddressPath, isFullSubagentPath, resultRecipient, type DispatcherDecision, type DispatcherIntent, type DispatcherLifecycle, type DispatcherOp, type DispatcherRefusalCode, type DispatcherTask, type DispatcherTaskPatch, type TaskReader } from './policy.js';
import { DispatcherSession, type DispatcherResumeResult } from './session.js';
import { boardReader } from './board-reader.js';
export type { DispatcherDecision, DispatcherIntent, DispatcherLifecycle, DispatcherOp, DispatcherRefusalCode, DispatcherResumeResult, DispatcherTask, DispatcherTaskPatch, TaskReader, };
export { DISPATCHER_OPS, decideIntent, decideRawIntent, DispatcherSession, boardReader, isAddressPath, isFullSubagentPath, resultRecipient, };
export declare function createDispatcherSession(boardDir?: string): DispatcherSession;
export declare function handleDispatcherIntent(session: DispatcherSession, intent: DispatcherIntent): Promise<DispatcherDecision>;
export declare function handleDispatcherRawIntent(session: DispatcherSession, raw: Record<string, unknown>): Promise<DispatcherDecision>;
export declare function stopDispatcherSession(session: DispatcherSession): Promise<void>;
export declare function resumeDispatcherBoard(session: DispatcherSession): Promise<DispatcherResumeResult>;
//# sourceMappingURL=dispatcher.d.ts.map