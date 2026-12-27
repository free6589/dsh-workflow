export declare const BLOCK_LEDGER_DIR_ENV: "DSH_WORKFLOW_BLOCK_LEDGER_DIR";
export declare const BLOCKS_FILE: "blocks.jsonl";
export declare const VERDICTS_FILE: "verdicts.jsonl";
export interface BlockLedgerOptions {
    dir?: string | undefined;
}
export declare function blockLedgerDir(options?: BlockLedgerOptions): string;
export declare function blocksFile(options?: BlockLedgerOptions): string;
export declare function verdictsFile(options?: BlockLedgerOptions): string;
//# sourceMappingURL=paths.d.ts.map