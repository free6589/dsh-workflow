import type { NamingLanguage } from '../naming.js';
import type { FailureClass, ModelRoute, NormalizedTask, ResolvedConfig, RoleName, SynthesisPolicy, VerificationLevel } from '../types.js';
export declare function guestMain(): string;
export declare function assembleWorkflowScript(): string;
export interface WorkflowRequestPayload {
    script: string;
    meta: {
        name: string;
        description: string;
        phases: {
            title: string;
            detail: string;
        }[];
    };
    args: {
        objective: string;
        tasks: NormalizedTask[] | null;
        maxConcurrency: number;
        maxRetries: number;
        maxTasks: number;
        verificationLevel: VerificationLevel;
        maxTotalAgents: number;
        poolCapacity?: number;
        childTimeoutMs: number;
        timeoutMs: number;
        roles: Record<RoleName, ModelRoute[]>;
        guardianModel?: ModelRoute;
        synthesis: SynthesisPolicy;
        switchOn: FailureClass[];
        naming: {
            language: NamingLanguage;
            taskTitleLanguage: NamingLanguage;
        };
        carryover?: string;
        inheritance?: string;
        busyRoutes?: string[];
        humanSummary?: boolean;
        showDiagnostics?: boolean;
    };
    maxTotalAgents: number;
}
export interface RouteBudget {
    planner: number;
    worker: number;
    verifier: number;
    supervisor: number;
    synthesizer: number;
    guardian?: boolean;
}
export declare function routeBudgetFor(config: ResolvedConfig): RouteBudget;
export declare function maxTotalAgentsFor(tasks: number, retries: number, budget?: RouteBudget, replans?: number, engineMaxTotalAgents?: number): number;
export declare function buildWorkflowRequest(objective: string, tasks: NormalizedTask[] | undefined, config: ResolvedConfig, namingLanguage?: NamingLanguage, carryover?: string, busyRoutes?: string[], inheritance?: string, replanToken?: string, captainBrief?: string, engineMaxTotalAgents?: number, poolCapacity?: number): WorkflowRequestPayload;
//# sourceMappingURL=main.d.ts.map