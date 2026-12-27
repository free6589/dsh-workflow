import type { ContextFormed } from '@deepseek-ai/dsh-llm';
import type { WorkflowAgentEndInfo, WorkflowAgentInfo, WorkflowMeta, WorkflowStopReason } from './workflow-engine.js';
export interface WorkflowInfo {
    readonly id: string;
    readonly meta: WorkflowMeta;
}
export interface WorkflowResultInfo {
    readonly stopReason: WorkflowStopReason;
    readonly error?: string;
    readonly agentsStarted: number;
}
declare module '@deepseek-ai/cordis' {
    interface Events {
        'workflow/start'(info: WorkflowInfo): void;
        'workflow/phase'(info: WorkflowInfo, title: string): void;
        'workflow/log'(info: WorkflowInfo, message: string): void;
        'workflow/agent-start'(info: WorkflowInfo, agent: WorkflowAgentInfo): void;
        'workflow/agent-end'(info: WorkflowInfo, agent: WorkflowAgentEndInfo): void;
        'workflow/end'(info: WorkflowInfo, result: WorkflowResultInfo): void;
    }
}
declare module '@deepseek-ai/dsh-llm/types' {
    interface MessageSourceMap {
        'dsh-workflow': {
            kind: 'dsh-workflow';
        } & ContextFormed;
    }
}
import type { ReplanDecision } from './replan.js';
export type FinalStatus = 'completed' | 'partial' | 'failed';
export type TaskStatus = 'verified' | 'failed' | 'blocked';
export interface TaskInput {
    id?: string;
    title: string;
    objective: string;
    expectedOutput: string;
    acceptanceCriteria: string[];
    context?: string;
    constraints?: string[];
    writesPaths?: string[];
    dependsOn?: string[];
}
export interface NormalizedTask {
    id: string;
    title: string;
    objective: string;
    expectedOutput: string;
    acceptanceCriteria: string[];
    context: string;
    constraints: string[];
    writesPaths: string[] | null;
    dependsOn?: string[];
    wave?: number;
    originGoalId?: string;
}
export type TriageMode = 'full' | 'triage';
export type TriageClassifier = 'rules' | 'hybrid';
export type AnswerStrategy = 'relay' | 'append' | 'in-turn';
export type GateScope = 'process' | 'preset';
export type RoleName = 'planner' | 'worker' | 'verifier' | 'synthesizer' | 'supervisor';
export interface ModelRoute {
    provider?: string;
    model: string;
    maxInFlight?: number;
}
export type RoleRouting = Partial<Record<RoleName, ModelRoute[]>>;
export type SynthesisPolicy = 'deterministic' | 'model' | 'layered';
export type SynthesisMode = 'deterministic' | 'model';
export type VerificationLevel = 'evidence' | 'structural';
export interface WorkflowConfig {
    toolName?: string;
    workflowDefault?: 'on' | 'off';
    taskTitleLanguage?: 'follow' | 'input' | 'zh' | 'en';
    roles?: RoleRouting;
    guardianModel?: ModelRoute;
    synthesis?: SynthesisPolicy;
    configVersion?: number;
    maxConcurrency?: number;
    maxTasks?: number;
    timeoutMs?: number;
    childTimeoutMs?: number;
    replan?: boolean;
    warnOnCrossRunWriteOverlap?: boolean;
    switchOnRateLimit?: boolean;
    verificationLevel?: VerificationLevel;
    loopEnabled?: boolean;
    loopMaxRounds?: number;
    loopFailStreak?: number;
    loopIntervalMin?: number;
    iterateIntervalMin?: number;
    iterateTemplate?: string;
    blockIntake?: boolean;
    forceTeamRouting?: boolean;
    scheduleVerifiedWork?: boolean;
}
export interface ResolvedConfig {
    toolName: string;
    workflowDefault: 'on' | 'off';
    taskTitleLanguage?: 'follow' | 'input' | 'zh' | 'en';
    roles: Record<RoleName, ModelRoute[]>;
    guardianModel?: ModelRoute;
    synthesis: SynthesisPolicy;
    synthesisRepaired?: boolean;
    maxConcurrency: number;
    maxRetries: number;
    maxTasks: number;
    timeoutMs: number;
    childTimeoutMs: number;
    replan: boolean;
    warnOnCrossRunWriteOverlap: boolean;
    switchOnRateLimit: boolean;
    verificationLevel: VerificationLevel;
    loopEnabled: boolean;
    loopMaxRounds: number;
    loopFailStreak: number;
    loopIntervalMin: number;
    iterateIntervalMin: number;
    iterateTemplate: string;
    blockIntake: boolean;
    forceTeamRouting: boolean;
    scheduleVerifiedWork: boolean;
    configVersion: number;
}
export interface ConfirmedEvidence {
    taskId: string;
    criterion: string;
    evidence: string;
}
export interface IncompleteItem {
    taskId: string;
    reason: string;
    category?: FailureCategory;
}
export interface ReportError {
    phase: string;
    message: string;
    category?: FailureCategory;
}
export interface UncertaintyItem {
    taskId: string;
    text: string;
}
export interface ExecutionResult {
    summary: string;
    status: 'completed' | 'partial' | 'failed';
    deliverables: {
        description: string;
        locator: string;
    }[];
    evidence: {
        claim: string;
        source: string;
    }[];
    testsRun: {
        command: string;
        status: 'passed' | 'failed' | 'not_run';
        detail: string;
    }[];
    filesChanged: string[];
    uncertainties: string[];
}
export interface CriterionVerification {
    criterion: string;
    met: boolean;
    evidence: string;
}
export interface VerificationResult {
    verdict: 'pass' | 'fail';
    criteria: CriterionVerification[];
    checkedEvidence: {
        kind: string;
        locator: string;
        finding: string;
    }[];
    commandsRun: {
        command: string;
        status: 'passed' | 'failed' | 'not_run';
        detail: string;
    }[];
    issues: string[];
    confidence: 'high' | 'medium' | 'low';
}
export type FailureClass = 'rate-limit' | 'server-error' | 'connection' | 'timeout' | 'model-unavailable' | 'format-error' | 'task-failed' | 'verification-failed' | 'agent-start-failed' | 'budget-exhausted' | 'cancelled' | 'unknown';
export type FailureCategory = 'infrastructure' | 'quality' | 'configuration' | 'cancelled' | 'unknown';
export interface AttemptFailure {
    class: FailureClass;
    reason: string;
    category?: FailureCategory;
}
export interface RouteTrailEntry {
    role: RoleName;
    chainIndex: number;
    route: string;
    attempt: number;
    taskId?: string;
    outcome: 'ok' | 'failed';
    failureClass?: FailureClass;
    reason?: string;
    skippedBusy?: string[];
    queuedMs?: number;
}
export interface DeadRouteEntry {
    route: string;
    class: FailureClass;
    streak: number;
}
export interface AttemptReport {
    attempt: number;
    execution: ExecutionResult | null;
    verification: VerificationResult | null;
    passed: boolean;
    route?: string;
    resubmitted?: boolean;
    judgeRetried?: boolean;
    failure?: AttemptFailure;
    error?: string;
}
export interface TaskReport {
    id: string;
    title: string;
    objective: string;
    expectedOutput: string;
    acceptanceCriteria: string[];
    context: string;
    constraints: string[];
    writesPaths: string[] | null;
    originGoalId?: string;
    status: TaskStatus;
    attempts: AttemptReport[];
    error?: string;
}
export interface PlanReport {
    source: 'caller' | 'planner' | 'fallback' | 'unavailable';
    tasks: NormalizedTask[];
    waves?: string[][];
    version?: number;
    replans?: ReplanDecision[];
    error?: string;
    failure?: AttemptFailure | null;
}
export interface GuardianReportFinding {
    seq: number;
    label: string;
    signal: 'timeout' | 'heartbeat-loss';
    action: 'observe' | 'rescue';
    reason: string;
    atMs: number;
}
export interface WorkflowReport {
    schemaVersion: 'dsh-workflow/v1';
    status: FinalStatus;
    objective: string;
    plan: PlanReport;
    tasks: TaskReport[];
    confirmed: ConfirmedEvidence[];
    incomplete: IncompleteItem[];
    errors: ReportError[];
    uncertainties: UncertaintyItem[];
    routes: RouteTrailEntry[];
    deadRoutes?: DeadRouteEntry[];
    routing: Record<RoleName, string[]>;
    synthesis: {
        mode: SynthesisMode;
        error?: string;
        summary?: string;
        review?: string;
    };
    limits: {
        maxConcurrency: number;
        maxRetries: number;
        maxTasks: number;
        maxTotalAgents: number;
        timeoutMs?: number;
        childTimeoutMs?: number;
        poolCapacity?: number;
        effectiveConcurrency?: number;
    };
    stop?: {
        cause: StopCause;
    };
    guard?: {
        findings: number;
        terminated: number;
    };
    guardian?: {
        findings: GuardianReportFinding[];
    };
}
export type StopCause = 'unloaded' | 'caller' | 'deadline' | 'engine';
//# sourceMappingURL=types.d.ts.map