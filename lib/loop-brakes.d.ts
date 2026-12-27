import type { Session } from '@deepseek-ai/dsh-session';
import type { LoopPolicy, LoopScheduleLike } from './loop.js';
import type { WorkflowLogger } from './run.js';
import type { ResolvedConfig } from './types.js';
export declare const LOOP_STOP_MARKER: string;
export declare const LOOP_STOP_ENV = "DSH_WORKFLOW_STOP_FILE";
export declare const MAX_LOOP_ROUNDS_PER_DAY = 24;
export declare const LOOP_TOKEN_ALLOWANCE_PER_ROUND = 200000;
export declare const MAX_LOOP_TOKENS = 2000000;
export type LoopBrakeCode = 'loop/stop-file' | 'loop/disposed' | 'loop/fail-streak' | 'loop/daily-cap' | 'loop/token-cap' | 'loop/time-cap';
export interface LoopBrakeFacts {
    readonly stopFile: boolean;
    readonly stopFileAt?: string;
    readonly disposed: boolean;
    readonly consecutiveFailures: number;
    readonly failStreak: number;
    readonly roundsToday: number;
    readonly dailyCap: number;
    readonly tokensSpent: number;
    readonly tokenCap: number;
    readonly elapsedMs: number;
    readonly timeCapMs: number;
}
export type LoopBrakeVerdict = {
    readonly kind: 'continue';
} | {
    readonly kind: 'stop';
    readonly code: LoopBrakeCode;
    readonly detail: string;
};
export declare function evaluateLoopBrakes(facts: LoopBrakeFacts): LoopBrakeVerdict;
export declare function dailyRoundCap(intervalMinutes: number): number;
export declare function loopTimeCapMs(rounds: number, intervalMinutes: number): number;
export declare function loopStopFile(root?: string, env?: NodeJS.ProcessEnv): string;
export declare function loopStopFiles(sessionCwd?: string, root?: string, env?: NodeJS.ProcessEnv): string[];
export declare const LOOP_ROUND_RECORD = "plugin:dsh-workflow/loop-round";
declare module '@deepseek-ai/dsh-session/types' {
    interface PluginRecordMap {
        'plugin:dsh-workflow/loop-round': LoopRoundRecord;
    }
}
export interface LoopRoundRecord {
    readonly v: 1;
    readonly sessionId: string;
    readonly round: number;
    readonly day: string;
    readonly at: number;
    readonly tokens: number;
    readonly assistantCount: number;
    readonly failureStreak: number;
}
export interface LoopBrakeInput {
    readonly sessionId: string;
    readonly session: Session | undefined;
    readonly config: Pick<ResolvedConfig, 'timeoutMs' | 'loopIntervalMin' | 'loopMaxRounds' | 'loopFailStreak'>;
    readonly now?: number;
}
export interface LoopBrakePort {
    review(input: LoopBrakeInput): LoopBrakeVerdict;
    admit(input: LoopBrakeInput): void;
    stop(input: {
        readonly sessionId: string;
        readonly code: LoopBrakeCode;
        readonly detail: string;
    }): Promise<void>;
}
export interface LoopBrakesOptions {
    readonly schedule?: () => LoopScheduleLike | undefined;
    readonly logger: WorkflowLogger;
    readonly disposed?: () => boolean;
    readonly stopFile?: () => string;
    readonly root?: string;
    readonly env?: NodeJS.ProcessEnv;
    readonly now?: () => number;
}
export declare function readLoopRounds(session: Session | undefined): LoopRoundRecord[];
export declare function appendLoopRound(session: Session | undefined, record: LoopRoundRecord, logger: WorkflowLogger): void;
export declare function loopBrakeFacts(input: LoopBrakeInput & {
    readonly policy: LoopPolicy;
}, observed: {
    readonly stopFile: boolean;
    readonly stopFileAt?: string;
    readonly disposed: boolean;
    readonly now: number;
}): LoopBrakeFacts;
export declare function createLoopBrakes(options: LoopBrakesOptions): LoopBrakePort;
//# sourceMappingURL=loop-brakes.d.ts.map