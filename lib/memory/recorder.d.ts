import type { Context } from '@deepseek-ai/cordis';
import type { WorkflowAgentEndInfo, WorkflowAgentInfo, WorkflowAgentOutcome } from '../workflow-engine.js';
import type { WorkflowReport } from '../types.js';
export interface ArchiveLogger {
    warn(message: string): void;
}
export interface ArchiveMemberStart {
    seq: number;
    label: string;
    phase?: string;
    childId?: string;
}
export interface ArchiveMemberEnd {
    seq: number;
    outcome: WorkflowAgentOutcome;
}
export interface RoundArchiveInput {
    runId: string;
    runName?: string;
    sessionId?: string;
    objective: string;
    status?: string;
    cause?: string;
    summary: string;
    evidence?: string[];
    turn?: number;
}
export interface MemoryArchiver {
    adopt(runId: string, runName?: string): void;
    agentStart(runId: string, member: ArchiveMemberStart): void;
    agentEnd(runId: string, member: ArchiveMemberEnd): void;
    round(input: RoundArchiveInput): boolean;
    dispose(): void;
}
export interface ArchiveRecorderOptions {
    ctx?: Context;
    sessionId?: string;
    dir?: string;
    logger: ArchiveLogger;
    now?: () => number;
    childCause?: (childId: string) => string | undefined;
}
export declare function childResultText(ctx: Context | undefined, childId: string | undefined): string | undefined;
export interface ChildFinding {
    text?: string;
    submitted?: string;
    evidence: string[];
}
export declare function childFinding(ctx: Context | undefined, childId: string | undefined, captured?: unknown): ChildFinding;
export declare function createMemoryArchiver(options: ArchiveRecorderOptions): MemoryArchiver;
export declare function memberFromStart(info: WorkflowAgentInfo): ArchiveMemberStart;
export declare function memberFromEnd(info: WorkflowAgentEndInfo): ArchiveMemberEnd;
export declare function roundArchiveSummary(report: WorkflowReport | undefined, cause: string | undefined): string;
export declare function roundArchiveEvidence(report: WorkflowReport | undefined): string[];
//# sourceMappingURL=recorder.d.ts.map