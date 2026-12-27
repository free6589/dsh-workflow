import type { Context } from '@deepseek-ai/cordis';
import type { WorkflowEngine } from './workflow-engine.js';
import type { ChildOutcomeLog } from './child-outcomes.js';
export declare const CHILD_LABEL_LIMIT = 48;
export interface ActivationSpecView {
    label: string;
    prompt?: readonly {
        type?: string;
        text?: string;
    }[];
    agentOptions?: {
        provider?: unknown;
        model?: unknown;
    };
    parent?: unknown;
    provider?: string;
    delivery?: string;
    signal?: AbortSignal;
    childId?: string;
}
export declare function childLabelFromPrompt(prompt: unknown, fallback: string): string;
export declare function rewriteActivationLabel<T extends ActivationSpecView>(spec: T): T;
export declare function workflowEngineMaxTotalAgents(ctx: Context): number;
export declare function subagentPoolCapacity(ctx: Context, agent: unknown): number | undefined;
export declare function activationFacts(spec: ActivationSpecView): {
    title: string;
    route: string;
};
export declare function teamWorkflowEngine(ctx: Context, log?: TeamEngineLog): WorkflowEngine;
export interface TeamEngineLog {
    warn(message: string): unknown;
}
export declare function childOutcomeLog(ctx: Context): ChildOutcomeLog;
export declare function childOutcomeCause(log: ChildOutcomeLog, childId: string | undefined): string | undefined;
//# sourceMappingURL=team-engine.d.ts.map