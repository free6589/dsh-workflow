import type { Session } from '@deepseek-ai/dsh-session';
export declare const QUESTION_REPLY_SOURCE_KIND = "user-question-reply";
type Source = {
    kind?: unknown;
} | undefined;
export declare function isUserAuthoredSource(source: Source): boolean;
export declare function isQuestionReplySource(source: Source): boolean;
export declare function startsTurn(source: Source): boolean;
export declare const BLOCK_ADMISSION_ENFORCED = true;
export declare function canAcceptBlock(session: Session | undefined): boolean;
export declare function canAcceptBlockWhenEnforced(session: Session | undefined): boolean;
export {};
//# sourceMappingURL=user-source.d.ts.map