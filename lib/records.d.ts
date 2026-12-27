import type { Session } from '@deepseek-ai/dsh-session';
import type { WorkflowAgentOutcome, WorkflowStopReason } from './workflow-engine.js';
import type { UserMessage } from '@deepseek-ai/dsh-llm';
import type { BackgroundRunStatus, BackgroundRunView } from './background.js';
import type { WorkflowLogger } from './run.js';
import type { FinalStatus, RouteTrailEntry, RoleName, SynthesisMode } from './types.js';
export declare const TERMINAL_RECORD = "plugin:dsh-workflow/terminal";
export interface TerminalRecord {
    v: 1;
    text: string;
}
export declare const ROUTING_RECORD = "plugin:dsh-workflow/routing";
export interface RoutingRecord {
    v: 1;
    objective: string;
    routing: Record<RoleName, string[]>;
    synthesis: SynthesisMode;
    switches: {
        role: RoleName;
        chainIndex: number;
        route: string;
        attempt: number;
        outcome: 'ok' | 'failed';
        failureClass?: string;
        reason?: string;
        skippedBusy?: string[];
        queuedMs?: number;
    }[];
}
export declare const DISPOSE_RECORD = "plugin:dsh-workflow/dispose";
export interface DisposeRunInfo {
    runId: string;
    sessionId?: string;
    startedAtMs: number;
    elapsedMs: number;
}
export interface DisposeRecord {
    v: 1;
    at: string;
    uptimeMs: number;
    trigger: DisposeTrigger;
    callSite: string[];
    activeRuns: number;
    pending: number;
    runs: DisposeRunInfo[];
    notices: number;
    signals: string[];
    drain?: DisposeDrain;
}
export interface DisposeDrain {
    waitedMs: number;
    openAtStart: number;
    openAtEnd: number;
    runsSettled: number;
    deadlineHit: boolean;
}
export type DisposeTrigger = 'management' | 'shutdown' | 'test' | 'unknown';
export declare function classifyDisposeTrigger(stack: string, signals?: readonly string[]): DisposeTrigger;
export declare function installShutdownProbe(state: {
    signals?: string[];
}): () => void;
export declare function callSiteFrames(stack: string | undefined, limit?: number): string[];
declare module '@deepseek-ai/dsh-session/types' {
    interface PluginRecordMap {
        'plugin:dsh-workflow/routing': RoutingRecord;
        'plugin:dsh-workflow/dispose': DisposeRecord;
        'plugin:dsh-workflow/terminal': TerminalRecord;
        'plugin:dsh-workflow/run-settled': SettledRecord;
    }
}
export declare function recordRouting(session: Session | undefined, entry: {
    objective: string;
    routing: Record<RoleName, string[]>;
    synthesis: SynthesisMode;
    routes: readonly RouteTrailEntry[];
}, logger?: WorkflowLogger, limit?: number): void;
export declare const PROGRESS_RUN_START = "plugin:dsh-workflow/progress/run-start";
export declare const PROGRESS_AGENT_START = "plugin:dsh-workflow/progress/agent-start";
export declare const PROGRESS_AGENT_END = "plugin:dsh-workflow/progress/agent-end";
export declare const PROGRESS_RUN_END = "plugin:dsh-workflow/progress/run-end";
export declare const PROGRESS_PLAN_ANNOUNCE = "plugin:dsh-workflow/progress/plan-announce";
export declare const PLAN_ANNOUNCE_TASKS_LIMIT = 100;
export declare const PLAN_ANNOUNCE_PHASE_CHARS = 200;
export declare const PLAN_ANNOUNCE_MARKER = "__plan_announce__";
export declare const PROGRESS_SUMMARY_FINAL = "plugin:dsh-workflow/progress/summary-final";
export declare const PROGRESS_SUMMARY_REJECTED = "plugin:dsh-workflow/progress/summary-rejected";
export declare const PROGRESS_GUARDIAN_START = "plugin:dsh-workflow/progress/guardian-start";
export declare const PROGRESS_GUARDIAN_FINDING = "plugin:dsh-workflow/progress/guardian-finding";
export declare const PROGRESS_GUARDIAN_END = "plugin:dsh-workflow/progress/guardian-end";
export declare const PROGRESS_VIOLATION = "plugin:dsh-workflow/progress/violation";
export interface ProgressGuardianStart {
    runId: string;
    armed: boolean;
    budgetMs: number;
}
export interface ProgressGuardianFinding {
    runId: string;
    seq: number;
    label: string;
    signal: 'timeout' | 'heartbeat-loss';
    action: 'rescue' | 'cancel-run' | 'observe';
    reason: string;
    atMs?: number;
}
export interface ProgressGuardianEnd {
    runId: string;
    cancelled: boolean;
    findingCount: number;
}
export interface ProgressViolation {
    runId: string;
    childId: string;
    label: string;
}
export declare const PROGRESS_AGENT_IMAGE = "plugin:dsh-workflow/progress/agent-image";
export declare const PROGRESS_AGENT_TITLE = "plugin:dsh-workflow/progress/agent-title";
export declare const PROGRESS_TASK_TITLE_CHARS = 96;
export interface ProgressAgentTitle {
    runId: string;
    seq: number;
    title: string;
}
export interface ProgressImageRef {
    attachmentId: string;
    mediaType: string;
    bytes: number;
    width: number;
    height: number;
    name?: string;
}
export interface ProgressAgentImage {
    runId: string;
    seq: number;
    images: ProgressImageRef[];
}
export declare const PROGRESS_IMAGE_LIMIT = 6;
export declare const PROGRESS_IMAGE_MEDIA_TYPES: readonly string[];
export interface ProgressPlanAnnounceTask {
    id: string;
    phase: string;
}
export interface ProgressPlanAnnounce {
    runId: string;
    tasks: ProgressPlanAnnounceTask[];
}
export declare function boundPlanAnnounceTasks(tasks: readonly ProgressPlanAnnounceTask[]): ProgressPlanAnnounceTask[];
declare module '@deepseek-ai/dsh-session/types' {
    interface PluginRecordMap {
        'plugin:dsh-workflow/progress/run-start': ProgressRunStart;
        'plugin:dsh-workflow/progress/agent-start': ProgressAgentStart;
        'plugin:dsh-workflow/progress/agent-end': ProgressAgentEnd;
        'plugin:dsh-workflow/progress/run-end': ProgressRunEnd;
        'plugin:dsh-workflow/progress/summary-final': ProgressSummaryFinal;
        'plugin:dsh-workflow/progress/summary-rejected': ProgressSummaryRejected;
        'plugin:dsh-workflow/progress/guardian-start': ProgressGuardianStart;
        'plugin:dsh-workflow/progress/guardian-finding': ProgressGuardianFinding;
        'plugin:dsh-workflow/progress/guardian-end': ProgressGuardianEnd;
        'plugin:dsh-workflow/progress/plan-announce': ProgressPlanAnnounce;
        'plugin:dsh-workflow/progress/agent-image': ProgressAgentImage;
        'plugin:dsh-workflow/progress/agent-title': ProgressAgentTitle;
        'plugin:dsh-workflow/progress/violation': ProgressViolation;
    }
}
export declare function normalizeProgressRecord(type: string): string;
export interface ProgressRunStart {
    runId: string;
    name: string;
}
export interface ProgressAgentStart {
    runId: string;
    seq: number;
    label: string;
    phase?: string;
    childId: string;
}
export interface ProgressAgentEnd {
    runId: string;
    seq: number;
    outcome: WorkflowAgentOutcome;
}
export interface ProgressRunEnd {
    runId: string;
    stopReason: WorkflowStopReason;
}
export interface ProgressSummaryFinal {
    runId: string;
    draft: number;
}
export interface ProgressSummaryRejected {
    runId: string;
    drafts: number;
    stage: 'check' | 'verify';
    reason: string;
}
export declare const PROGRESS_SUMMARY_REJECTED_REASON_CHARS = 300;
export declare function progressStopReason(engineStop: WorkflowStopReason, reportStatus: FinalStatus | undefined): WorkflowStopReason;
export interface ProgressMember {
    seq: number;
    label: string;
    phase?: string;
    childId: string;
}
export interface ProgressMemberEnd {
    seq: number;
    outcome: WorkflowAgentOutcome;
}
export interface WorkflowProgressRecorder {
    runStart(run: {
        readonly id: string;
        readonly meta: {
            readonly name: string;
        };
    }): void;
    planAnnounce(runId: string, tasks: readonly ProgressPlanAnnounceTask[]): void;
    agentStart(runId: string, member: ProgressMember): void;
    agentEnd(runId: string, member: ProgressMemberEnd): void;
    runEnd(runId: string, stopReason: WorkflowStopReason): void;
    summaryFinal(runId: string, draft: number): void;
    summaryRejected(runId: string, rejected: {
        drafts: number;
        stage: 'check' | 'verify';
        reason: string;
    }): void;
    dispose(): void;
}
export declare function rememberOwnedChild(childId: string): void;
export declare function isOwnedChild(childId: string): boolean;
export declare function onPendingEngineSpawnReleased(listener: (parentId: string) => void): () => void;
export declare function rememberPendingEngineSpawn(parentId: string): void;
export declare function releasePendingEngineSpawn(parentId: string): void;
export declare function hasPendingEngineSpawn(parentId: string): boolean;
export declare function createWorkflowProgressRecorder(session: Session | undefined, logger: WorkflowLogger): WorkflowProgressRecorder;
export declare function recordDispose(session: Session | undefined, record: DisposeRecord, logger: WorkflowLogger): boolean;
export interface OpenStep {
    turn: number;
    step: number;
}
export declare function openStepOf(session: Session): OpenStep | undefined;
export interface PluginRowSource {
    provider: string;
    model: string;
}
export declare function appendAssistantInStep(session: Session | undefined, text: string, source: PluginRowSource, logger: WorkflowLogger, label: string): boolean;
export declare function recordTerminal(session: Session | undefined, text: string, logger: WorkflowLogger): boolean;
export declare function appendUnloadNotice(session: Session | undefined, text: string, logger: WorkflowLogger): boolean;
export declare const SETTLED_RECORD = "plugin:dsh-workflow/run-settled";
export type SettledNotice = 'wake' | 'step' | 'none';
export interface SettledRecord {
    v: 1;
    runId: string;
    sessionId?: string;
    status: Exclude<BackgroundRunStatus, 'running'>;
    startedAt: string;
    elapsedMs: number;
    objective: string;
    report: boolean;
    tasks?: {
        total: number;
        verified: number;
    };
    error?: string;
    cancelled?: boolean;
    notice: SettledNotice;
}
export declare const SETTLED_NOTICE_OBJECTIVE_CHARS = 120;
export interface SettledNoticeAgent {
    readonly status?: string;
    followup?(message: UserMessage): void;
    inject?(message: UserMessage): void;
}
export interface SettledAnnouncement {
    session: Session | undefined;
    agent: SettledNoticeAgent | undefined;
    view: BackgroundRunView;
    elapsed: string;
    statusToolName: string;
    alreadyWatched: boolean;
    logger: WorkflowLogger;
}
export declare function settledNoticeText(view: BackgroundRunView, elapsed: string, statusToolName: string): string;
export declare function settledRecordOf(view: BackgroundRunView, notice: SettledNotice): SettledRecord | undefined;
export declare function announceSettledRun(input: SettledAnnouncement): SettledNotice;
//# sourceMappingURL=records.d.ts.map