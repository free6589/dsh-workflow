import type { Context } from '@deepseek-ai/cordis';
import type { Session } from '@deepseek-ai/dsh-session';
import type { ModeRecord } from './mode.js';
export interface WorkflowCommandAgent {
    session?: Session | undefined;
    turn?: number | undefined;
}
export interface WorkflowCommandInvocation {
    agent: WorkflowCommandAgent;
    rawInput: string;
}
export interface WorkflowCommandResult {
    kind: 'success' | 'error';
    text: string;
}
export interface WorkflowCommandDefinition {
    name: string;
    description: string;
    input: {
        hint: string;
    };
    handler: (invocation: WorkflowCommandInvocation) => WorkflowCommandResult | Promise<WorkflowCommandResult>;
}
export interface CommandLogger {
    warn?(message: string): void;
}
export declare function toggleApplied(wrote: boolean, current: ModeRecord | undefined, enable: boolean): boolean;
export declare const WORKFLOW_USAGE_TEXT = "Usage: /workflow [on|off|status]. This text was not sent as a prompt, so nothing ran.";
export interface RunStatusFacts {
    runId?: string;
    name?: string;
    stopReason?: string;
    inFlight: {
        seq: number;
        label: string;
        phase?: string;
        childId?: string;
    }[];
    guard?: {
        findings: number;
        cancelled: boolean;
    };
}
export declare function readRunStatusFacts(session: Session | undefined): RunStatusFacts;
export declare function displayCheckpointPath(path: string): string;
export declare function workflowStatusText(session: Session | undefined, checkpointDirOverride?: string, deploymentDefault?: () => string, heartbeats?: string[]): string;
export interface WorkflowCommandOptions {
    heartbeats?: (session: Session | undefined) => Promise<string[]>;
    deploymentDefault?: () => string;
}
export declare function workflowCommand(logger?: CommandLogger, options?: WorkflowCommandOptions): WorkflowCommandDefinition;
export declare function registerWorkflowCommand(ctx: Context, logger?: CommandLogger, options?: WorkflowCommandOptions): void;
//# sourceMappingURL=command.d.ts.map