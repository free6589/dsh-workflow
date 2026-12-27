import type { ProgressImageRef, ProgressPlanAnnounceTask } from './records.js';
export declare const PROGRESS_EVENT_TYPES: readonly ["plugin:dsh-workflow/progress/run-start", "plugin:dsh-workflow/progress/agent-start", "plugin:dsh-workflow/progress/agent-end", "plugin:dsh-workflow/progress/summary-final", "plugin:dsh-workflow/progress/summary-rejected", "plugin:dsh-workflow/progress/plan-announce", "plugin:dsh-workflow/progress/guardian-start", "plugin:dsh-workflow/progress/guardian-finding", "plugin:dsh-workflow/progress/guardian-end", "plugin:dsh-workflow/progress/agent-image", "plugin:dsh-workflow/progress/agent-title", "plugin:dsh-workflow/progress/violation", "plugin:dsh-workflow/progress/run-end"];
export declare const PROGRESS_DETAIL_EVENT_TYPE = "tool-workflow/stage-detail";
export declare const PROGRESS_SUMMARY_FINAL_EVENT_TYPE = "plugin:dsh-workflow/progress/summary-final";
export declare const PROGRESS_SUMMARY_REJECTED_EVENT_TYPE = "plugin:dsh-workflow/progress/summary-rejected";
export declare const PROGRESS_VIEW_TARGET = "dsh-workflow-progress";
export declare const PROGRESS_NODE_KIND = "dsh-workflow-progress-run";
export type ProgressState = 'pending' | 'doing' | 'done' | 'blocked' | 'cancelled' | 'failed';
export type DetailSource = 'stage-detail' | 'coordination' | 'not-reported';
export declare const DETAIL_FIELDS: readonly ["workCommit", "changes", "testsRun", "results", "localRuntimeVerified", "blockers", "nextAction"];
export type DetailFieldKey = (typeof DETAIL_FIELDS)[number];
export interface ProgressEventRecord {
    readonly type: string;
    readonly seq?: number;
    readonly time?: number;
    readonly data: Readonly<Record<string, unknown>>;
}
export interface ProgressMemberFact {
    seq: number;
    label: string;
    phase?: string;
    childId: string;
    title?: string;
    order: number;
    startedAt?: number;
    endedAt?: number;
    outcome?: string;
    images?: ProgressImageRef[];
}
export declare function readProgressImages(value: unknown): ProgressImageRef[];
export interface ProgressGuardianFindingFact {
    seq: number;
    label: string;
    signal: 'timeout' | 'heartbeat-loss';
    action: 'cancel-run' | 'rescue' | 'observe';
    reason: string;
    atMs?: number;
}
export interface ProgressGuardianFacts {
    started: boolean;
    armed: boolean;
    budgetMs: number;
    ended: boolean;
    cancelled: boolean;
    findings: ProgressGuardianFindingFact[];
}
export interface ProgressViolationFact {
    childId: string;
    label: string;
    atMs?: number;
}
export interface ProgressRunFacts {
    runId: string;
    name: string;
    anchorSeq: number;
    startedAt?: number;
    endedAt?: number;
    stopReason?: string;
    members: ProgressMemberFact[];
    plan?: ProgressPlanAnnounceTask[];
    guardian?: ProgressGuardianFacts;
    violations?: ProgressViolationFact[];
    details: ProgressStageDetailFact[];
    summaryFinalDraft?: number;
    summaryRejected?: {
        drafts: number;
        stage: 'check' | 'verify';
        reason: string;
    };
}
export interface ProgressStageDefinition {
    key: string;
    tokens: readonly string[];
    edge: boolean;
}
export declare const PROGRESS_STAGES: readonly ProgressStageDefinition[];
export interface ProgressChainStageDefinition {
    key: 'execute' | 'check' | 'review';
    tokens: readonly string[];
}
export declare const PROGRESS_CHAIN: readonly ProgressChainStageDefinition[];
export interface ProgressChainSlot {
    key: ProgressChainStageDefinition['key'];
    members: ProgressMemberFact[];
    state: ProgressState;
    reached: boolean;
}
export interface ProgressStageDetailFact {
    phase?: string;
    fields: Partial<Record<DetailFieldKey, string>>;
    coordinationText?: string;
}
export interface ProgressNodeModel {
    key: string;
    kind: 'edge' | 'stage' | 'extra';
    label: string;
    state: ProgressState;
    members: ProgressMemberFact[];
    evidence: ProgressMemberFact[];
    phases: string[];
    derived: boolean;
    reason?: 'runEndedUnsettled' | 'outcomeUnsettled';
    stageDetail?: ProgressStageDetailFact;
    taskNumber?: number;
    guardian?: true;
    chain?: ProgressChainSlot[];
}
export interface ProgressPercent {
    settled: number;
    declared: number;
    value?: number;
}
export interface ProgressTrackModel {
    runId: string;
    name: string;
    ended: boolean;
    stopReason?: string;
    nodes: ProgressNodeModel[];
    percent?: ProgressPercent;
    stageDetail?: ProgressStageDetailFact;
}
export interface DeriveOptions {
    labelFor?: (stageKey: string) => string;
}
export interface DetailField {
    key: DetailFieldKey;
    value?: string;
    source: DetailSource;
}
export interface DetailReport {
    fields: DetailField[];
    coordinationRaw?: string;
}
export interface CoordinationBlock {
    fields: Partial<Record<DetailFieldKey, string>>;
    raw: string;
}
export interface DetailSources {
    readonly stageDetail?: Readonly<Record<string, unknown>>;
    readonly coordinationText?: string;
}
export declare function foldProgressRuns(records: readonly ProgressEventRecord[]): ProgressRunFacts[];
export declare function selectActiveRun(runs: readonly ProgressRunFacts[]): ProgressRunFacts | undefined;
export declare function recoveredFailureSeqs(members: readonly ProgressMemberFact[]): Set<number>;
export declare function currentFailureCount(members: readonly ProgressMemberFact[]): number;
export declare function nodeState(members: readonly ProgressMemberFact[], ended: boolean, cancelled?: boolean): ProgressState;
export declare function percentOf(members: readonly ProgressMemberFact[]): ProgressPercent | undefined;
export declare function stageForPhase(phase: string): ProgressStageDefinition | undefined;
export declare function chainOf(members: readonly ProgressMemberFact[], ended: boolean): ProgressChainSlot[];
export declare function taskNumberIn(phase: string | undefined): number | undefined;
export declare function isGuardianCard(text: string | undefined): boolean;
export interface ProgressTaskCardDraft {
    phase: string;
    members: ProgressMemberFact[];
}
export declare function orderTaskCards<T extends ProgressTaskCardDraft>(cards: readonly T[]): T[];
export declare function deriveTrack(run: ProgressRunFacts, options?: DeriveOptions): ProgressTrackModel;
export type ProgressStoryState = 'waiting' | 'running' | 'done' | 'failed' | 'cancelled';
export type ProgressFlowKind = 'start' | 'plan' | 'execute' | 'check' | 'review' | 'summarize' | 'end';
export interface ProgressFlowRejected {
    drafts: number;
    stage: 'check' | 'verify';
    reason: string;
}
export interface ProgressFlowSubNode {
    key: string;
    taskNumber: number;
    title: string;
    state: ProgressState;
    members: ProgressMemberFact[];
}
export interface ProgressFlowNode {
    key: string;
    kind: ProgressFlowKind;
    ordinal: number;
    state: ProgressState;
    members: ProgressMemberFact[];
    subs?: ProgressFlowSubNode[];
    rejected?: ProgressFlowRejected;
}
export interface ProgressFlow {
    state: ProgressStoryState;
    nodes: ProgressFlowNode[];
    at: number;
    total: number;
    remaining: number;
    final?: {
        draft: number;
        seq: number;
    };
}
export declare function rowState(member: ProgressMemberFact): ProgressState;
export declare function storyRoleOf(member: ProgressMemberFact): string;
export declare function deriveProgressFlow(run: ProgressRunFacts): ProgressFlow;
export declare function parseCoordinationBlock(text: string | undefined): CoordinationBlock | undefined;
export declare function detailFor(sources?: DetailSources): DetailReport;
export declare function detailSourcesOf(track: ProgressTrackModel, node: ProgressNodeModel, injected?: DetailSources): DetailSources;
export declare function formatDuration(ms: number | undefined): string | undefined;
//# sourceMappingURL=progress-tab.d.ts.map