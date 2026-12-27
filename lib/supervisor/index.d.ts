import type { Context } from '@deepseek-ai/cordis';
import type { Agent } from '@deepseek-ai/dsh-agent';
import type { BlockEntry, BlockRow, BlockTaskRow, VerdictOutcome, VerdictReason, VerdictRow } from '../block/index.js';
import type { WorkflowLogger } from '../run.js';
import type { ResolvedConfig } from '../types.js';
export interface BlockSupervisorInput {
    ctx: Context;
    config: ResolvedConfig;
    logger: WorkflowLogger;
    agent: Agent;
    row: BlockRow;
    block: BlockEntry;
    handoff: string;
    tasks?: BlockTaskRow[];
    override?: {
        who: string;
        why: string;
    };
    judge?: boolean;
    exists?: (path: string) => boolean;
    root?: string;
    signal?: AbortSignal;
    dir?: string;
    now?: number;
}
export interface BlockSupervisorOutcome {
    outcome: VerdictOutcome;
    verdict: VerdictRow;
    evidenceUnchanged: boolean;
    judged: boolean;
    failures: VerdictReason[];
    warnings: string[];
    ledgerPath: string;
}
export declare function runBlockSupervisor(input: BlockSupervisorInput): Promise<BlockSupervisorOutcome>;
//# sourceMappingURL=index.d.ts.map