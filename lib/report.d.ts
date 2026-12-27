import type { FailureCategory, StopCause, WorkflowReport } from './types.js';
import type { ResolvedConfig } from './types.js';
import type { HandoffContract } from './handoff/contract.js';
import type { ReportLang } from './report-copy.js';
export declare function assertWorkflowReport(value: unknown, objective: string, config: ResolvedConfig): WorkflowReport;
export declare function failureReport(objective: string, config: ResolvedConfig, phase: string, message: string, category?: FailureCategory): WorkflowReport;
export declare function failureSummary(report: WorkflowReport): {
    category: FailureCategory;
    count: number;
}[];
export interface StopTally {
    done: number;
    left: number;
    total: number;
}
export declare function stopTally(report: WorkflowReport): StopTally;
export declare function stopNarration(report: WorkflowReport, lang: 'zh' | 'en', inFlight?: number): string | undefined;
export interface GuardConclusion {
    findings: number;
    terminated: number;
    by: StopCause | 'none';
}
export declare function guardOf(report: WorkflowReport): GuardConclusion | undefined;
export declare function guardLine(guard: GuardConclusion, lang: 'zh' | 'en'): string;
export interface RenderReportOptions {
    lang?: ReportLang;
    showDiagnostics?: boolean;
    handoff?: HandoffContract;
    handoffEn?: HandoffContract;
    guard?: GuardConclusion;
    inFlight?: number;
    auditTrail?: boolean;
}
export declare function shippedSummaryDraft(review: unknown): number | undefined;
export type SummaryGateOutcome = {
    kind: 'shipped';
    draft: number;
} | {
    kind: 'rejected';
    drafts: number;
    stage: 'check' | 'verify';
    reason: string;
};
export declare function summaryGateOutcome(review: unknown): SummaryGateOutcome | undefined;
export declare function renderReport(report: WorkflowReport, opts?: RenderReportOptions): string;
//# sourceMappingURL=report.d.ts.map