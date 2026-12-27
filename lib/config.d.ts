import z from '@deepseek-ai/schemastery';
import type { WorkflowConfig, ModelRoute, ResolvedConfig, VerificationLevel } from './types.js';
export declare const HARD_LIMITS: {
    readonly historyTurns: 1000000;
    readonly historyChars: 1000000;
    readonly maxQueuedMessages: 8;
    readonly maxConcurrency: 100;
    readonly maxRetries: 3;
    readonly maxTasks: 100;
    readonly maxTotalAgents: 1000;
    readonly chainLength: 50;
    readonly routeChars: 120;
    readonly childTimeoutMs: {
        readonly min: 1000;
        readonly max: 7200000;
    };
    readonly routeInFlight: {
        readonly min: 1;
        readonly max: 64;
    };
    readonly deadRoute: {
        readonly threshold: 2;
        readonly routes: 16;
    };
    readonly maxAttemptsPerTask: 1000;
    readonly loopMaxRounds: 100;
    readonly loopFailStreak: 20;
    readonly loopIntervalMin: 10080;
    readonly iterateIntervalMin: 10080;
    readonly recordEntries: 256;
    readonly synthesisSummaryChars: 2000;
    readonly synthesisDigestChars: 6000;
};
export declare const LIMIT_CAPS: {
    readonly maxConcurrency: 100;
    readonly maxTasks: 100;
    readonly loopMaxRounds: 100;
    readonly loopFailStreak: 20;
    readonly loopIntervalMin: 10080;
    readonly iterateIntervalMin: 10080;
    readonly childTimeoutMs: 7200000;
};
export type LimitField = keyof typeof LIMIT_CAPS;
export declare const DEFAULT_TIMEOUT_MS = 0;
export declare const DEFAULT_CHILD_TIMEOUT_MS = 7200000;
export declare const FIXED_TIMEOUT_MS = 0;
export declare const MAX_TIMER_DELAY_MS = 2147483647;
export declare const FIXED_MAX_RETRIES = 1;
export declare const DEFAULT_MAX_TASKS = 10;
export declare const DEFAULT_REPLAN = true;
export declare const DEFAULT_WARN_ON_CROSS_RUN_WRITE_OVERLAP = false;
export declare const DEFAULT_SWITCH_ON_RATE_LIMIT = true;
export declare const DEFAULT_VERIFICATION_LEVEL: VerificationLevel;
export declare const FIXED_SWITCH_ON_WITHOUT_RATE_LIMIT: Array<'server-error' | 'connection' | 'timeout' | 'model-unavailable' | 'format-error' | 'agent-start-failed'>;
export declare const DEFAULT_LOOP_ENABLED = false;
export declare const DEFAULT_BLOCK_INTAKE = true;
export declare const DEFAULT_FORCE_TEAM_ROUTING = true;
export declare const DEFAULT_SCHEDULE_VERIFIED_WORK = false;
export declare const DEFAULT_LOOP_MAX_ROUNDS = 10;
export declare const DEFAULT_LOOP_FAIL_STREAK = 3;
export declare const DEFAULT_LOOP_INTERVAL_MIN = 0;
export declare const DEFAULT_ITERATE_INTERVAL_MIN = 0;
export declare const DEFAULT_ITERATE_TEMPLATE: string;
export declare const DEFAULT_MAX_CONCURRENCY = 10;
export declare const FIXED_MAX_ACTIVE_RUNS = 2;
export declare const FIXED_MAX_ACTIVE_RUNS_TOTAL = 8;
export declare const FIXED_HISTORY_TURNS = 20;
export declare const FIXED_HISTORY_CHARS = 20000;
export declare const FIXED_RECORD_LIMIT = 256;
export declare const FIXED_HUMAN_SUMMARY = true;
export declare const FIXED_SHOW_DIAGNOSTICS = false;
export declare const FIXED_ANSWER_STRATEGY: "in-turn";
export declare const FIXED_TRIAGE_CLASSIFIER: "rules";
export declare const FIXED_RECORD_RUNS = true;
export declare const FIXED_SHOW_PROGRESS = true;
export declare const FIXED_SWITCH_ON: Array<'rate-limit' | 'server-error' | 'connection' | 'timeout' | 'model-unavailable' | 'format-error' | 'agent-start-failed'>;
export declare const FIXED_UNLOAD_DRAIN_MS = 45000;
export declare const FIXED_UNLOAD_DRAIN_QUIET_MS = 1500;
export declare const FIXED_UNLOAD_DRAIN_STEP_MS = 250;
export declare const DEFAULT_MAX_ACTIVE_RUNS = 2;
export declare const DEFAULT_MAX_ACTIVE_RUNS_TOTAL = 8;
export declare const CONFIG_VERSION = 2;
export declare const CONFIG_KEYS: readonly ["toolName", "workflowDefault", "taskTitleLanguage", "roles", "guardianModel", "synthesis", "maxConcurrency", "maxTasks", "timeoutMs", "childTimeoutMs", "replan", "warnOnCrossRunWriteOverlap", "switchOnRateLimit", "verificationLevel", "loopEnabled", "loopMaxRounds", "loopFailStreak", "loopIntervalMin", "iterateIntervalMin", "iterateTemplate", "blockIntake", "forceTeamRouting", "scheduleVerifiedWork", "configVersion"];
export declare const ROLE_KEYS: readonly ["planner", "worker", "verifier", "synthesizer", "supervisor"];
export declare const ROUTE_KEYS: readonly ["provider", "model", "maxInFlight"];
export declare const REMOVED_CONFIG_KEYS: readonly ["enforceGate", "gateRequired", "gateScope", "gatePreset", "answerStrategy", "triageAsk", "triageModel", "triageClassifier", "triageFollowupAsFast", "instantReceipt", "humanSummary", "showDiagnostics", "historyTurns", "historyChars", "maxQueuedMessages", "maxRetries", "maxActiveRuns", "maxActiveRunsTotal", "subagentProvider", "switchOn", "recordRuns", "recordLimit", "showProgress", "mode", "grokDefault", "legacyGate"];
export declare function takeRemovedKeys(): string[];
export declare function removedKeyWarning(key: string): string;
export interface LimitOverrun {
    field: LimitField;
    stored: number;
    cap: number;
}
export declare function takeLimitOverruns(): LimitOverrun[];
export declare function limitOverrunWarning({ field, stored, cap }: LimitOverrun): string;
export declare const Config: z<Schemastery.ObjectS<NoInfer<{
    toolName: z<string, string, "defined">;
    workflowDefault: z<"on" | "off", "on" | "off", "volatile-defined">;
    taskTitleLanguage: z<"follow" | "input" | "zh" | "en", "follow" | "input" | "zh" | "en", "volatile-defined">;
    maxConcurrency: z<number, number, "volatile-defined">;
    maxTasks: z<number, number, "volatile-defined">;
    timeoutMs: z<number, number, "volatile-defined">;
    childTimeoutMs: z<number, number, "volatile-defined">;
    replan: z<boolean, boolean, "volatile-defined">;
    warnOnCrossRunWriteOverlap: z<boolean, boolean, "volatile-defined">;
    switchOnRateLimit: z<boolean, boolean, "volatile-defined">;
    verificationLevel: z<"evidence" | "structural", "evidence" | "structural", "volatile-defined">;
    loopEnabled: z<boolean, boolean, "volatile-defined">;
    loopMaxRounds: z<number, number, "volatile-defined">;
    loopFailStreak: z<number, number, "volatile-defined">;
    loopIntervalMin: z<number, number, "volatile-defined">;
    iterateIntervalMin: z<number, number, "volatile-defined">;
    iterateTemplate: z<string, string, "volatile-defined">;
    blockIntake: z<boolean, boolean, "defined">;
    forceTeamRouting: z<boolean, boolean, "defined">;
    scheduleVerifiedWork: z<boolean, boolean, "defined">;
    roles: z<NoInfer<Schemastery.ObjectS<NoInfer<{
        planner: z<({
            provider?: string | null;
            model?: string | null;
            maxInFlight?: number | null;
        } & import("@deepseek-ai/cosmokit").Dict)[], Schemastery.ObjectT<NoInfer<{
            provider: z<string, string, "defined">;
            model: z<string, string, "plain">;
            maxInFlight: z<number, number, "plain">;
        }>>[], "defined">;
        worker: z<({
            provider?: string | null;
            model?: string | null;
            maxInFlight?: number | null;
        } & import("@deepseek-ai/cosmokit").Dict)[], Schemastery.ObjectT<NoInfer<{
            provider: z<string, string, "defined">;
            model: z<string, string, "plain">;
            maxInFlight: z<number, number, "plain">;
        }>>[], "defined">;
        verifier: z<({
            provider?: string | null;
            model?: string | null;
            maxInFlight?: number | null;
        } & import("@deepseek-ai/cosmokit").Dict)[], Schemastery.ObjectT<NoInfer<{
            provider: z<string, string, "defined">;
            model: z<string, string, "plain">;
            maxInFlight: z<number, number, "plain">;
        }>>[], "defined">;
        synthesizer: z<({
            provider?: string | null;
            model?: string | null;
            maxInFlight?: number | null;
        } & import("@deepseek-ai/cosmokit").Dict)[], Schemastery.ObjectT<NoInfer<{
            provider: z<string, string, "defined">;
            model: z<string, string, "plain">;
            maxInFlight: z<number, number, "plain">;
        }>>[], "defined">;
        supervisor: z<({
            provider?: string | null;
            model?: string | null;
            maxInFlight?: number | null;
        } & import("@deepseek-ai/cosmokit").Dict)[], Schemastery.ObjectT<NoInfer<{
            provider: z<string, string, "defined">;
            model: z<string, string, "plain">;
            maxInFlight: z<number, number, "plain">;
        }>>[], "defined">;
    }>>>, NoInfer<Schemastery.ObjectT<NoInfer<{
        planner: z<({
            provider?: string | null;
            model?: string | null;
            maxInFlight?: number | null;
        } & import("@deepseek-ai/cosmokit").Dict)[], Schemastery.ObjectT<NoInfer<{
            provider: z<string, string, "defined">;
            model: z<string, string, "plain">;
            maxInFlight: z<number, number, "plain">;
        }>>[], "defined">;
        worker: z<({
            provider?: string | null;
            model?: string | null;
            maxInFlight?: number | null;
        } & import("@deepseek-ai/cosmokit").Dict)[], Schemastery.ObjectT<NoInfer<{
            provider: z<string, string, "defined">;
            model: z<string, string, "plain">;
            maxInFlight: z<number, number, "plain">;
        }>>[], "defined">;
        verifier: z<({
            provider?: string | null;
            model?: string | null;
            maxInFlight?: number | null;
        } & import("@deepseek-ai/cosmokit").Dict)[], Schemastery.ObjectT<NoInfer<{
            provider: z<string, string, "defined">;
            model: z<string, string, "plain">;
            maxInFlight: z<number, number, "plain">;
        }>>[], "defined">;
        synthesizer: z<({
            provider?: string | null;
            model?: string | null;
            maxInFlight?: number | null;
        } & import("@deepseek-ai/cosmokit").Dict)[], Schemastery.ObjectT<NoInfer<{
            provider: z<string, string, "defined">;
            model: z<string, string, "plain">;
            maxInFlight: z<number, number, "plain">;
        }>>[], "defined">;
        supervisor: z<({
            provider?: string | null;
            model?: string | null;
            maxInFlight?: number | null;
        } & import("@deepseek-ai/cosmokit").Dict)[], Schemastery.ObjectT<NoInfer<{
            provider: z<string, string, "defined">;
            model: z<string, string, "plain">;
            maxInFlight: z<number, number, "plain">;
        }>>[], "defined">;
    }>>>, "volatile-defined">;
    guardianModel: z<NoInfer<Schemastery.ObjectS<NoInfer<{
        provider: z<string, string, "defined">;
        model: z<string, string, "defined">;
    }>>>, NoInfer<Schemastery.ObjectT<NoInfer<{
        provider: z<string, string, "defined">;
        model: z<string, string, "defined">;
    }>>>, "volatile-defined">;
    synthesis: z<"model" | "layered", "model" | "layered", "volatile-defined">;
    configVersion: z<number, number, "defined">;
}>>, Schemastery.ObjectT<NoInfer<{
    toolName: z<string, string, "defined">;
    workflowDefault: z<"on" | "off", "on" | "off", "volatile-defined">;
    taskTitleLanguage: z<"follow" | "input" | "zh" | "en", "follow" | "input" | "zh" | "en", "volatile-defined">;
    maxConcurrency: z<number, number, "volatile-defined">;
    maxTasks: z<number, number, "volatile-defined">;
    timeoutMs: z<number, number, "volatile-defined">;
    childTimeoutMs: z<number, number, "volatile-defined">;
    replan: z<boolean, boolean, "volatile-defined">;
    warnOnCrossRunWriteOverlap: z<boolean, boolean, "volatile-defined">;
    switchOnRateLimit: z<boolean, boolean, "volatile-defined">;
    verificationLevel: z<"evidence" | "structural", "evidence" | "structural", "volatile-defined">;
    loopEnabled: z<boolean, boolean, "volatile-defined">;
    loopMaxRounds: z<number, number, "volatile-defined">;
    loopFailStreak: z<number, number, "volatile-defined">;
    loopIntervalMin: z<number, number, "volatile-defined">;
    iterateIntervalMin: z<number, number, "volatile-defined">;
    iterateTemplate: z<string, string, "volatile-defined">;
    blockIntake: z<boolean, boolean, "defined">;
    forceTeamRouting: z<boolean, boolean, "defined">;
    scheduleVerifiedWork: z<boolean, boolean, "defined">;
    roles: z<NoInfer<Schemastery.ObjectS<NoInfer<{
        planner: z<({
            provider?: string | null;
            model?: string | null;
            maxInFlight?: number | null;
        } & import("@deepseek-ai/cosmokit").Dict)[], Schemastery.ObjectT<NoInfer<{
            provider: z<string, string, "defined">;
            model: z<string, string, "plain">;
            maxInFlight: z<number, number, "plain">;
        }>>[], "defined">;
        worker: z<({
            provider?: string | null;
            model?: string | null;
            maxInFlight?: number | null;
        } & import("@deepseek-ai/cosmokit").Dict)[], Schemastery.ObjectT<NoInfer<{
            provider: z<string, string, "defined">;
            model: z<string, string, "plain">;
            maxInFlight: z<number, number, "plain">;
        }>>[], "defined">;
        verifier: z<({
            provider?: string | null;
            model?: string | null;
            maxInFlight?: number | null;
        } & import("@deepseek-ai/cosmokit").Dict)[], Schemastery.ObjectT<NoInfer<{
            provider: z<string, string, "defined">;
            model: z<string, string, "plain">;
            maxInFlight: z<number, number, "plain">;
        }>>[], "defined">;
        synthesizer: z<({
            provider?: string | null;
            model?: string | null;
            maxInFlight?: number | null;
        } & import("@deepseek-ai/cosmokit").Dict)[], Schemastery.ObjectT<NoInfer<{
            provider: z<string, string, "defined">;
            model: z<string, string, "plain">;
            maxInFlight: z<number, number, "plain">;
        }>>[], "defined">;
        supervisor: z<({
            provider?: string | null;
            model?: string | null;
            maxInFlight?: number | null;
        } & import("@deepseek-ai/cosmokit").Dict)[], Schemastery.ObjectT<NoInfer<{
            provider: z<string, string, "defined">;
            model: z<string, string, "plain">;
            maxInFlight: z<number, number, "plain">;
        }>>[], "defined">;
    }>>>, NoInfer<Schemastery.ObjectT<NoInfer<{
        planner: z<({
            provider?: string | null;
            model?: string | null;
            maxInFlight?: number | null;
        } & import("@deepseek-ai/cosmokit").Dict)[], Schemastery.ObjectT<NoInfer<{
            provider: z<string, string, "defined">;
            model: z<string, string, "plain">;
            maxInFlight: z<number, number, "plain">;
        }>>[], "defined">;
        worker: z<({
            provider?: string | null;
            model?: string | null;
            maxInFlight?: number | null;
        } & import("@deepseek-ai/cosmokit").Dict)[], Schemastery.ObjectT<NoInfer<{
            provider: z<string, string, "defined">;
            model: z<string, string, "plain">;
            maxInFlight: z<number, number, "plain">;
        }>>[], "defined">;
        verifier: z<({
            provider?: string | null;
            model?: string | null;
            maxInFlight?: number | null;
        } & import("@deepseek-ai/cosmokit").Dict)[], Schemastery.ObjectT<NoInfer<{
            provider: z<string, string, "defined">;
            model: z<string, string, "plain">;
            maxInFlight: z<number, number, "plain">;
        }>>[], "defined">;
        synthesizer: z<({
            provider?: string | null;
            model?: string | null;
            maxInFlight?: number | null;
        } & import("@deepseek-ai/cosmokit").Dict)[], Schemastery.ObjectT<NoInfer<{
            provider: z<string, string, "defined">;
            model: z<string, string, "plain">;
            maxInFlight: z<number, number, "plain">;
        }>>[], "defined">;
        supervisor: z<({
            provider?: string | null;
            model?: string | null;
            maxInFlight?: number | null;
        } & import("@deepseek-ai/cosmokit").Dict)[], Schemastery.ObjectT<NoInfer<{
            provider: z<string, string, "defined">;
            model: z<string, string, "plain">;
            maxInFlight: z<number, number, "plain">;
        }>>[], "defined">;
    }>>>, "volatile-defined">;
    guardianModel: z<NoInfer<Schemastery.ObjectS<NoInfer<{
        provider: z<string, string, "defined">;
        model: z<string, string, "defined">;
    }>>>, NoInfer<Schemastery.ObjectT<NoInfer<{
        provider: z<string, string, "defined">;
        model: z<string, string, "defined">;
    }>>>, "volatile-defined">;
    synthesis: z<"model" | "layered", "model" | "layered", "volatile-defined">;
    configVersion: z<number, number, "defined">;
}>>, "plain">;
export type RouteInput = ModelRoute | string;
export declare function assertKnownKeys(config: Record<string, unknown>): void;
export declare function repairSynthesisInconsistency(raw: WorkflowConfig): {
    repaired: WorkflowConfig;
    warnings: string[];
};
export declare function repairLimitOverruns(raw: WorkflowConfig): {
    repaired: WorkflowConfig;
    warnings: string[];
};
export declare function resolveConfig(config?: WorkflowConfig): ResolvedConfig;
export interface ConfigHolder<T> {
    get(): T;
}
export type ConfigValue<T> = T | ConfigHolder<T>;
export declare function snapshotConfig(raw: WorkflowConfig | Record<string, unknown> | undefined): WorkflowConfig;
export interface ConfigReader {
    read(): ResolvedConfig;
}
export declare function describeResolvedConfig(config: ResolvedConfig): string;
export declare function verifierSameRouteWarning(config: ResolvedConfig): string | undefined;
export declare function createConfigReader(raw: WorkflowConfig | Record<string, unknown> | undefined): ConfigReader;
//# sourceMappingURL=config.d.ts.map