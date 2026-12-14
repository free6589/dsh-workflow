/**
 * Handoff contract barrel: the fixed four-line handoff the next agent reads.
 */
export { HANDOFF_ERRORS, HANDOFF_LIMITS, HandoffContractError, assertHandoffContract, handoffUnverifiedPointers, isHandoffContract, } from './contract.js';
export type { HandoffContract, HandoffErrorText, HandoffEvidenceKind, HandoffEvidencePointer, HandoffUnverifiedPointer, } from './contract.js';
export { POINTER_CHARS, judgeEvidenceLine, judgeEvidenceText } from './pointer.js';
export type { HandoffPointerCode, HandoffPointerJudgement, HandoffPointerKind } from './pointer.js';
export { HANDOFF_HEADINGS, UNVERIFIED_EVIDENCE_MARKER, renderHandoff, renderHandoffSection, } from './render.js';
export type { HandoffLang } from './render.js';
//# sourceMappingURL=index.d.ts.map