export declare const BLOCK_LEDGER_VERSION = 1;
export declare const BLOCK_INTAKE_LIMITS: {
    readonly blocksPerPreview: 3;
    readonly previewTtlMs: 600000;
    readonly previewsTotal: 256;
    readonly previewsPerSession: 20;
    readonly versionsPerBlock: 20;
    readonly titleChars: 120;
    readonly objectiveChars: 2000;
    readonly deliverableChars: 2000;
    readonly criteriaPerBlock: 8;
    readonly criterionChars: 300;
    readonly writesPathsPerBlock: 16;
    readonly pathChars: 300;
    readonly quoteChars: 2000;
    readonly ownerChars: 80;
};
export type ApprovalKind = 'preview' | 'user' | 'question-reply' | 'request' | 'operator' | 'policy';
export interface BlockApproval {
    kind: ApprovalKind;
    quote: string;
    at: string;
    sourceMessageId?: string;
}
export type BlockStatus = 'open' | 'accepted';
export type BlockExecution = 'foreman' | 'workflow';
export interface BlockTaskRow {
    id: string;
    title: string;
    objective: string;
    acceptanceCriteria: string[];
    writesPaths: string[];
}
export interface BlockEntry {
    id: string;
    title: string;
    objective: string;
    deliverable: string;
    acceptance: string[];
    writesPaths: string[];
    dependsOn: string[];
    execution: BlockExecution;
    owner?: string;
    status: BlockStatus;
    planId?: string;
    tasks: BlockTaskRow[];
    runId?: string;
    checkpoint?: string;
}
export interface BlockRow {
    v: 1;
    id: string;
    sessionId: string;
    objective: string;
    splitHash: string;
    root?: string;
    approval: BlockApproval;
    blocks: BlockEntry[];
    verify?: {
        blockSupervisor?: boolean;
    };
    version: number;
    createdAt: string;
    updatedAt: string;
    rowHash: string;
}
export interface BlockPreview {
    previewId: string;
    splitHash: string;
    render: string;
    warnings: string[];
    requiresUserApproval: true;
    expiresAt: string;
}
export interface BlockStartResult {
    blockId: string;
    status: BlockStatus;
    ledgerPath: string;
    dispatchEnvelope: string;
    reused: boolean;
}
export type BlockIntakeErrorCode = 'approval-required' | 'not-found' | 'not-approval' | 'split-changed' | 'preview-expired' | 'version-limit' | 'invalid';
export declare class BlockIntakeError extends Error {
    readonly code: BlockIntakeErrorCode;
    constructor(code: BlockIntakeErrorCode, message: string);
}
export type VerdictOutcome = 'pass' | 'veto' | 'skipped';
export interface VerdictCriterion {
    text: string;
    met: boolean;
    evidence: string[];
}
export interface VerdictReason {
    criterion: string;
    evidence: string;
    why: string;
}
export interface VerdictRow {
    v: 1;
    verdictId: string;
    blockId: string;
    attempt: number;
    kind: 'supervisor';
    route: string;
    outcome: VerdictOutcome;
    criteria: VerdictCriterion[];
    reasons: VerdictReason[];
    evidenceHash: string;
    at: string;
    by: 'plugin:block-supervisor';
    override?: {
        who: string;
        why: string;
    };
}
//# sourceMappingURL=types.d.ts.map