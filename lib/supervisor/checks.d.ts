import type { BlockEntry, BlockRow, BlockTaskRow, VerdictReason } from '../block/index.js';
export declare const SCOPE_CRITERION = "\u8303\u56F4 \u2286 \u6279\u51C6";
export declare const HANDOFF_LINES: readonly ["做了什么", "证据", "没做", "下一步"];
export interface BlockCheckInput {
    row: BlockRow;
    block: BlockEntry;
    handoff: string;
    tasks?: BlockTaskRow[];
    exists?: (path: string) => boolean;
    root?: string;
}
export interface BlockCheckResult {
    ok: boolean;
    failures: VerdictReason[];
    warnings: string[];
}
export declare function splitPointer(declared: string): {
    base: string;
    pointer: string;
};
export declare function runDeterministicChecks(input: BlockCheckInput): BlockCheckResult;
//# sourceMappingURL=checks.d.ts.map