import type { Session } from '@deepseek-ai/dsh-session';
import type { ResolvedConfig } from './types.js';
import type { NamingLanguage } from './naming.js';
export type HouseRuleLang = NamingLanguage;
export declare const HOUSE_RULE_SECTION = "dsh-workflow:house-rules";
export declare function houseRuleTextZh(toolName: string): string;
export declare function houseRuleTextEn(toolName: string): string;
export declare function houseRuleText(toolName: string, lang: HouseRuleLang): string;
export declare function houseRulesOn(session: Session | undefined): boolean;
export declare function houseRuleSectionText(session: Session | undefined, toolName: string, lang: HouseRuleLang): string;
export interface HouseRuleInput {
    ctx: {
        systemPrompt?: unknown;
        get?: unknown;
    };
    logger: {
        warn(message: string): void;
    };
    config: ResolvedConfig;
    readConfig?: (() => ResolvedConfig) | undefined;
}
export declare function installHouseRules(input: HouseRuleInput): () => void;
//# sourceMappingURL=house-rules.d.ts.map