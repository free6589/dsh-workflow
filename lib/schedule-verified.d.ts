import type { Session } from '@deepseek-ai/dsh-session';
import type { UserMessage } from '@deepseek-ai/dsh-llm';
import type { ForceTeamLang } from './force-team.js';
import type { ResolvedConfig } from './types.js';
export interface ScheduleVerifiedPayload {
    agent?: {
        session?: Session;
    } | undefined;
    messages?: UserMessage[] | undefined;
}
interface MessageLike {
    content?: unknown;
    source?: unknown;
}
export declare function scheduleVerifiedInstruction(lang: ForceTeamLang, toolName: string): string;
export declare function isScheduleDelivery(message: MessageLike | null | undefined): boolean;
export declare function withScheduleVerifiedInstruction(message: UserMessage, lang: ForceTeamLang, toolName: string): UserMessage;
export interface ScheduleVerifiedInput {
    ctx: {
        on?: unknown;
    };
    logger: {
        warn(message: string): void;
    };
    enabled: boolean;
    config: ResolvedConfig;
    readConfig?: (() => ResolvedConfig) | undefined;
    scheduleAvailable?: (() => boolean) | undefined;
}
export declare function installScheduleVerified(input: ScheduleVerifiedInput): () => void;
export {};
//# sourceMappingURL=schedule-verified.d.ts.map