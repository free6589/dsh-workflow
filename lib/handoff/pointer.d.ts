import type { HandoffEvidencePointer } from './contract.js';
export declare const POINTER_CHARS = 400;
export type HandoffPointerKind = 'path' | 'command' | 'checkpoint';
export type HandoffPointerCode = 'EVIDENCE_EMPTY' | 'EVIDENCE_NOT_VERIFIABLE';
export type HandoffPointerJudgement = {
    verifiable: true;
    pointer: HandoffEvidencePointer;
} | {
    verifiable: false;
    code: HandoffPointerCode;
};
export declare function looksLikeFilePath(path: string): boolean;
export declare function looksLikeCommand(text: string): boolean;
export declare function looksLikeCheckpointId(text: string): boolean;
export declare function splitInlineLine(text: string): {
    base: string;
    line?: number;
};
export declare function judgeEvidenceText(text: string): HandoffPointerJudgement;
export declare function judgeEvidenceLine(line: string): HandoffPointerJudgement;
//# sourceMappingURL=pointer.d.ts.map