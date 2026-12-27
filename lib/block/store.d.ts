import { type BlockLedgerOptions } from './paths.js';
import { type BlockRow, type VerdictRow } from './types.js';
export type BlockStoreOptions = BlockLedgerOptions;
export interface SkippedLedgerLine {
    line: number;
    reason: string;
    text: string;
}
export type BlockRowsRead = BlockRow[] & {
    skipped: SkippedLedgerLine[];
};
export type VerdictRowsRead = VerdictRow[] & {
    skipped: SkippedLedgerLine[];
};
export declare function canonicalJson(value: unknown): string;
export declare function sha256Hex(text: string): string;
export declare function rowHashOf(row: BlockRow): string;
export declare function appendBlockRow(row: BlockRow, options?: BlockStoreOptions): Promise<BlockRow>;
export declare function appendBlockRowIfSplitMissing(row: BlockRow, options?: BlockStoreOptions): Promise<{
    row: BlockRow;
    reused: boolean;
}>;
export declare function readBlockRows(options?: BlockStoreOptions): Promise<BlockRowsRead>;
export declare function findBlockBySplit(sessionId: string, splitHash: string, options?: BlockStoreOptions): Promise<BlockRow | undefined>;
export declare function getBlockRow(blockId: string, options?: BlockStoreOptions): Promise<BlockRow | undefined>;
export declare function appendVerdictRow(row: VerdictRow, options?: BlockStoreOptions): Promise<VerdictRow>;
export declare function readVerdictRows(options?: BlockStoreOptions): Promise<VerdictRowsRead>;
export declare function verdictsFor(blockId: string, options?: BlockStoreOptions): Promise<VerdictRow[]>;
//# sourceMappingURL=store.d.ts.map