import type { Session } from '@deepseek-ai/dsh-session';
import type { UserMessage } from '@deepseek-ai/dsh-llm';
import type { ResolvedConfig } from './types.js';
export declare const FORCE_TEAM_KEYWORDS_ZH: readonly ["开团", "组队", "分工"];
export declare const FORCE_TEAM_KEYWORDS_EN: readonly ["delegate", "form a team", "split the work"];
export type ForceTeamLang = 'zh' | 'en';
export declare const TEAM_INSTRUCTION_ZH: string;
export declare const TEAM_INSTRUCTION_EN: string;
export declare function teamInstruction(lang: ForceTeamLang): string;
export declare function languageOf(text: string): ForceTeamLang;
export declare function asksForTeam(text: string): boolean;
export declare function messageText(message: UserMessage): string;
export declare function withTeamInstruction(message: UserMessage, lang: ForceTeamLang): UserMessage;
export declare function workflowModeOn(session: Session | undefined, deploymentDefault: boolean): boolean;
export declare function isDelegatedSession(session: Session | undefined): boolean;
export interface ForceTeamPayload {
    agent?: {
        session?: Session;
    } | undefined;
    messages?: UserMessage[] | undefined;
}
export interface ForceTeamInput {
    ctx: {
        on?: unknown;
    };
    logger: {
        warn(message: string): void;
    };
    enabled: boolean;
    config: ResolvedConfig;
    readConfig?: (() => ResolvedConfig) | undefined;
}
export declare function installForceTeam(input: ForceTeamInput): () => void;
//# sourceMappingURL=force-team.d.ts.map