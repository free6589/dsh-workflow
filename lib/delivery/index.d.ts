import type { FinalStatus, WorkflowReport } from '../types.js';
import type { GuardConclusion } from '../report.js';
export type DeliveryLang = 'zh' | 'en';
export type DiagnosticsSwitch = boolean | {
    get: () => unknown;
};
export interface DeliveryOptions {
    diagnostics?: DiagnosticsSwitch;
    lang?: DeliveryLang;
    bilingual?: boolean;
    guard?: GuardConclusion;
    inFlight?: number;
}
export interface DeliveryView {
    diagnostics: boolean;
    human: string;
    ledger?: string;
    text: string;
}
export declare const DEFAULT_DIAGNOSTICS = false;
export declare function diagnosticsEnabled(value?: DiagnosticsSwitch): boolean;
export declare function statusTail(report: WorkflowReport, verified: number, total: number, lang: DeliveryLang): string;
export declare function dedupeBilingual(text: string, lang: DeliveryLang): string;
export declare function answerLead(report: WorkflowReport, lang: DeliveryLang): string;
export declare function pairCaps(firstLen: number, secondLen: number, budget: number): [number, number];
export declare function humanConclusion(report: WorkflowReport, opts?: {
    lang?: DeliveryLang;
    bilingual?: boolean;
    guard?: GuardConclusion;
    inFlight?: number;
}): string;
export declare function machineLedger(report: WorkflowReport, opts?: {
    guard?: GuardConclusion;
    inFlight?: number;
}): string;
export declare const LEDGER_UNAVAILABLE = "Model routes: unavailable (routing not renderable; see the canonical structured result)";
export declare function deliverReport(report: WorkflowReport, opts?: DeliveryOptions): DeliveryView;
export declare function deliveryHeadline(status: FinalStatus): string;
//# sourceMappingURL=index.d.ts.map