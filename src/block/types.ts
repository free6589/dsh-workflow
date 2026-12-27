
export const BLOCK_LEDGER_VERSION = 1

export const BLOCK_INTAKE_LIMITS = {
  blocksPerPreview: 3,
  previewTtlMs: 600_000,
  previewsTotal: 256,
  previewsPerSession: 20,
  versionsPerBlock: 20,
  titleChars: 120,
  objectiveChars: 2_000,
  deliverableChars: 2_000,
  criteriaPerBlock: 8,
  criterionChars: 300,
  writesPathsPerBlock: 16,
  pathChars: 300,
  quoteChars: 2_000,
  ownerChars: 80,
} as const

export type ApprovalKind = 'preview' | 'user' | 'question-reply' | 'request' | 'operator' | 'policy'

export interface BlockApproval {
  kind: ApprovalKind
  quote: string
  at: string
  sourceMessageId?: string
}

export type BlockStatus = 'open' | 'accepted'

export type BlockExecution = 'foreman' | 'workflow'

export interface BlockTaskRow {
  id: string
  title: string
  objective: string
  acceptanceCriteria: string[]
  writesPaths: string[]
}

export interface BlockEntry {
  id: string
  title: string
  objective: string
  deliverable: string
  acceptance: string[]
  writesPaths: string[]
  dependsOn: string[]
  execution: BlockExecution
  owner?: string
  status: BlockStatus
  planId?: string
  tasks: BlockTaskRow[]
  runId?: string
  checkpoint?: string
}

export interface BlockRow {
  v: 1
  id: string
  sessionId: string
  objective: string
  splitHash: string
  root?: string
  approval: BlockApproval
  blocks: BlockEntry[]
  verify?: { blockSupervisor?: boolean }
  version: number
  createdAt: string
  updatedAt: string
  rowHash: string
}

export interface BlockPreview {
  previewId: string
  splitHash: string
  render: string
  warnings: string[]
  requiresUserApproval: true
  expiresAt: string
}

export interface BlockStartResult {
  blockId: string
  status: BlockStatus
  ledgerPath: string
  dispatchEnvelope: string
  reused: boolean
}

export type BlockIntakeErrorCode =
  | 'approval-required'
  | 'not-found'
  | 'not-approval'
  | 'split-changed'
  | 'preview-expired'
  | 'version-limit'
  | 'invalid'

export class BlockIntakeError extends Error {
  readonly code: BlockIntakeErrorCode

  constructor(code: BlockIntakeErrorCode, message: string) {
    super(message)
    this.name = 'BlockIntakeError'
    this.code = code
  }
}

export type VerdictOutcome = 'pass' | 'veto' | 'skipped'

export interface VerdictCriterion {
  text: string
  met: boolean
  evidence: string[]
}

export interface VerdictReason {
  criterion: string
  evidence: string
  why: string
}

export interface VerdictRow {
  v: 1
  verdictId: string
  blockId: string
  attempt: number
  kind: 'supervisor'
  route: string
  outcome: VerdictOutcome
  criteria: VerdictCriterion[]
  reasons: VerdictReason[]
  evidenceHash: string
  at: string
  by: 'plugin:block-supervisor'
  override?: { who: string; why: string }
}
