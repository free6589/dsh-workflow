import type { Context } from '@deepseek-ai/cordis';
import type { Agent } from '@deepseek-ai/dsh-agent';
import type { BlockEntry, BlockTaskRow, VerdictCriterion, VerdictReason } from '../block/index.js';
import type { ModelRoute } from '../types.js';
export type RouteChoice = {
    provider?: string;
    model?: string;
};
import type { WorkflowLogger } from '../run.js';
export declare const SUPERVISOR_RUN_NAME = "Block supervisor";
export declare const SUPERVISOR_LABEL = "block-supervisor";
export declare const SUPERVISOR_FAILED = "\u76D1\u5DE5\u8C03\u7528\u5931\u8D25";
export declare const SKIPPED_JUDGE_NOTE = "\u672A\u8FC7\u76D1\u5DE5\uFF1A\u6309\u8C03\u7528\u65B9\u8981\u6C42\u8DF3\u8FC7\uFF08verify.blockSupervisor=false\uFF09\uFF0C\u8FD9\u4E00\u6761\u6CA1\u6709\u5224\u8FC7";
export declare function supervisorScript(prompt: string, route: RouteChoice): string;
export declare function supervisorPrompt(block: BlockEntry, tasks: readonly BlockTaskRow[], handoff: string): string;
export type SupervisorAnswer = {
    ok: true;
    criteria: VerdictCriterion[];
    route: string;
    retried: boolean;
} | {
    ok: false;
    reason: string;
    route: string;
    retried: boolean;
};
export declare function parseSupervisorAnswer(answer: unknown, expected: readonly string[]): {
    ok: true;
    criteria: VerdictCriterion[];
} | {
    ok: false;
    reason: string;
};
export interface SupervisorCallInput {
    ctx: Context;
    logger: WorkflowLogger;
    agent: Agent;
    prompt: string;
    routes: readonly ModelRoute[];
    criteria: readonly string[];
    signal?: AbortSignal;
}
export declare function callBlockSupervisor(input: SupervisorCallInput): Promise<SupervisorAnswer>;
export declare function evidenceHashOf(input: {
    blockId: string;
    acceptance: readonly string[];
    tasks: readonly BlockTaskRow[];
    handoff: string;
    override?: {
        who: string;
        why: string;
    };
}): string;
export declare function reasonsFromCriteria(criteria: readonly VerdictCriterion[]): VerdictReason[];
//# sourceMappingURL=verdict.d.ts.map