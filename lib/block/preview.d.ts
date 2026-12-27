import { type BlockLedgerOptions } from './paths.js';
import { type ApprovalKind, type BlockExecution, type BlockPreview, type BlockStartResult } from './types.js';
export interface BlockEntryInput {
    title: string;
    objective: string;
    deliverable: string;
    acceptance: string[];
    writesPaths?: string[];
    dependsOn?: string[];
    execution?: BlockExecution;
    owner?: string;
}
export interface PreviewInput {
    sessionId: string;
    objective: string;
    blocks: BlockEntryInput[];
    constraints?: string[];
    nonGoals?: string[];
    verify?: {
        blockSupervisor?: boolean;
    };
    root?: string;
    now?: number;
}
export interface StartInput {
    sessionId: string;
    previewId: string;
    splitHash: string;
    approval: {
        kind: ApprovalKind;
        quote: string;
        sourceMessageId?: string;
    };
    messagesAfterPreview: string[];
    approved: boolean;
    now?: number;
}
export interface NormalizedBlock {
    title: string;
    objective: string;
    deliverable: string;
    acceptance: string[];
    writesPaths: string[];
    dependsOn: string[];
    execution: BlockExecution;
    owner?: string;
}
export interface BlockSplit {
    objective: string;
    blocks: NormalizedBlock[];
    constraints: string[];
    nonGoals: string[];
}
export interface StoredPreview {
    previewId: string;
    sessionId: string;
    splitHash: string;
    render: string;
    warnings: string[];
    expiresAt: string;
    expiresAtMs: number;
    createdAtMs: number;
    split: BlockSplit;
    verify?: {
        blockSupervisor?: boolean;
    };
    root?: string;
}
export declare function carriesQuote(message: string, quote: string): boolean;
export declare function canonicalDirectory(value: unknown): string | undefined;
export declare function normalizeSplit(input: PreviewInput): BlockSplit;
export declare function splitHashOf(split: BlockSplit): string;
export declare function previewBlocks(input: PreviewInput, options?: BlockLedgerOptions): BlockPreview;
export declare function previewById(previewId: string): StoredPreview | undefined;
export declare function resetPreviews(): void;
export declare function startBlock(input: StartInput, options?: BlockLedgerOptions): Promise<BlockStartResult>;
//# sourceMappingURL=preview.d.ts.map