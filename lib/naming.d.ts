import type { RoleName } from './types.js';
export type NamingLanguage = 'zh' | 'en';
export type TaskTitleLanguageMode = 'follow' | 'input' | 'zh' | 'en';
export declare function setSyncedWebUiLanguage(value: unknown): NamingLanguage;
export declare function getSyncedWebUiLanguage(): NamingLanguage | undefined;
export declare function detectTaskTitleLanguage(value: unknown): NamingLanguage;
export declare function resolveTaskTitleLanguage(mode: TaskTitleLanguageMode, objective: unknown, webUiLanguage?: NamingLanguage | undefined): NamingLanguage;
export type CallState = 'running' | 'ended' | 'failed' | 'cancelled' | 'interrupted';
export type RunState = 'running' | 'completed' | 'failed' | 'cancelled' | 'interrupted';
export declare const NAMING_LANGUAGES: readonly NamingLanguage[];
export declare const TASK_TITLE_DISPLAY_LIMIT = 24;
export declare const TITLE_ELLIPSIS = "\u2026";
interface NamingCopy {
    readonly workflow: string;
    readonly roles: Record<RoleName, string>;
    readonly taskGroup: string;
    readonly attempt: string;
    readonly plannerCall: string;
    readonly synthesisDraft: string;
    readonly phases: Record<'plan' | 'execute' | 'verify' | 'synthesize' | 'answer', string>;
    readonly tasks: string;
    readonly callSubjects: Record<RoleName, string>;
    readonly callStates: Record<CallState, string>;
    readonly taskVerdicts: Record<'verified' | 'failed', string>;
    readonly runStates: Record<RunState, string>;
    readonly unphased: string;
}
export declare const NAMING_COPY: Record<NamingLanguage, NamingCopy>;
export declare function resolveNamingLanguage(value: unknown): NamingLanguage;
export declare function namingLanguageFromSettings(descriptors: readonly {
    ns?: unknown;
    value?: unknown;
}[] | undefined): NamingLanguage;
export declare function truncateTaskTitle(title: unknown, limit?: number): string;
export declare function taskGroupTitle(index: number, title: unknown, language?: NamingLanguage): string;
export declare function displayTitle(title: unknown): string;
export declare function runSlugFromText(value: unknown): string;
export declare function memberLabel(role: RoleName, attempt?: number, language?: NamingLanguage): string;
export declare const SYNTHESIS_FINAL_MARK: Record<NamingLanguage, string>;
export declare function plannerCallLabel(call: number, language?: NamingLanguage): string;
export declare function synthesisDraftLabel(draft: number, language?: NamingLanguage, final?: boolean): string;
export declare function parseMemberLabel(label: unknown, language?: NamingLanguage): {
    role: RoleName;
    attempt: number;
} | undefined;
export declare function workflowDisplayName(language?: NamingLanguage): string;
export declare function runTitle(language: NamingLanguage, taskCount: number | undefined): string;
export declare function phaseLabel(kind: 'plan' | 'execute' | 'verify' | 'synthesize' | 'answer', language?: NamingLanguage): string;
export declare function callStateText(role: RoleName, state: CallState, language?: NamingLanguage): string;
export declare function taskVerdictText(status: 'verified' | 'failed', language?: NamingLanguage): string;
export declare function runStateText(state: RunState, language?: NamingLanguage): string;
export declare function unphasedLabel(language?: NamingLanguage): string;
export declare function externalSubagentLabel(language?: NamingLanguage): string;
export declare function namingSource(): string;
export {};
//# sourceMappingURL=naming.d.ts.map