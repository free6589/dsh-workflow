
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { randomUUID } from 'node:crypto'
import { appendVerdictRow, verdictsFor, verdictsFile } from '../block/index.js'
import type { BlockEntry, BlockRow, BlockTaskRow, VerdictOutcome, VerdictReason, VerdictRow } from '../block/index.js'
import { runDeterministicChecks, SCOPE_CRITERION } from './checks.js'
import { SKIPPED_JUDGE_NOTE, SUPERVISOR_FAILED, callBlockSupervisor, evidenceHashOf, reasonsFromCriteria, supervisorPrompt } from './verdict.js'
import type { WorkflowLogger } from '../run.js'
import type { ResolvedConfig } from '../types.js'

export interface BlockSupervisorInput {
  ctx: Context
  config: ResolvedConfig
  logger: WorkflowLogger
  agent: Agent
  row: BlockRow
  block: BlockEntry
  handoff: string
  tasks?: BlockTaskRow[]
  override?: { who: string, why: string }
  judge?: boolean
  exists?: (path: string) => boolean
  root?: string
  signal?: AbortSignal
  dir?: string
  now?: number
}

export interface BlockSupervisorOutcome {
  outcome: VerdictOutcome
  verdict: VerdictRow
  evidenceUnchanged: boolean
  judged: boolean
  failures: VerdictReason[]
  warnings: string[]
  ledgerPath: string
}

function ledgerOptions(dir: string | undefined): { dir?: string } {
  return dir === undefined ? {} : { dir }
}

export async function runBlockSupervisor(input: BlockSupervisorInput): Promise<BlockSupervisorOutcome> {
  const { row, block, handoff, ctx, logger, agent } = input
  const options = ledgerOptions(input.dir)
  const at = new Date(input.now ?? Date.now()).toISOString()
  const tasks = input.tasks ?? block.tasks
  const checks = runDeterministicChecks({
    row,
    block,
    handoff,
    tasks,
    ...input.exists === undefined ? {} : { exists: input.exists },
    ...input.root === undefined ? {} : { root: input.root },
  })
  const scopeOnly = checks.failures.length > 0 && checks.failures.every(failure => failure.criterion === SCOPE_CRITERION)
  const evidenceHash = evidenceHashOf({
    blockId: row.id,
    acceptance: block.acceptance,
    tasks,
    handoff,
    ...scopeOnly && input.override !== undefined ? { override: input.override } : {},
  })

  const overridden = scopeOnly && input.override !== undefined

  const existing = await verdictsFor(row.id, options)
  const last = existing[existing.length - 1]
  const checksFailNow = checks.failures.length > 0 && !overridden
  const verdictAgrees = checksFailNow === (last?.outcome === 'veto')
  if (last !== undefined && last.evidenceHash === evidenceHash && verdictAgrees) {
    return {
      outcome: last.outcome,
      verdict: last,
      evidenceUnchanged: true,
      judged: false,
      failures: last.outcome === 'veto' ? last.reasons : [],
      warnings: [...checks.warnings, last.outcome === 'skipped'
        ? '同一份证据已经按「跳过监工」记过一次，没有写第二条判决'
        : '同一份证据已经判过，没有写第二条判决'],
      ledgerPath: verdictsFile(options),
    }
  }

  const attempt = existing.length + 1
  const write = async (rowToWrite: VerdictRow): Promise<BlockSupervisorOutcome> => {
    const written = await appendVerdictRow(rowToWrite, options)
    return {
      outcome: written.outcome,
      verdict: written,
      evidenceUnchanged: false,
      judged: rowToWrite.route !== 'deterministic',
      failures: written.outcome === 'veto' ? written.reasons : [],
      warnings: checks.warnings,
      ledgerPath: verdictsFile(options),
    }
  }

  const base = {
    v: 1 as const,
    verdictId: randomUUID(),
    blockId: row.id,
    attempt,
    kind: 'supervisor' as const,
    at,
    by: 'plugin:block-supervisor' as const,
    evidenceHash,
  }

  if (!checks.ok && !overridden) {
    return await write({
      ...base,
      route: 'deterministic',
      outcome: 'veto',
      criteria: block.acceptance.map(text => ({ text, met: false, evidence: [] })),
      reasons: checks.failures,
    })
  }

  const override = overridden ? { override: { who: input.override!.who, why: input.override!.why } } : {}

  if (input.judge === false) {
    return await write({
      ...base,
      route: 'deterministic',
      outcome: 'skipped',
      criteria: block.acceptance.map(text => ({ text, met: true, evidence: [SKIPPED_JUDGE_NOTE] })),
      reasons: [],
      ...override,
    })
  }

  const prompt = supervisorPrompt(block, tasks, handoff)
  const answer = await callBlockSupervisor({
    ctx,
    logger,
    agent,
    prompt,
    routes: input.config.roles.supervisor,
    criteria: block.acceptance,
    ...input.signal === undefined ? {} : { signal: input.signal },
  })

  if (!answer.ok) {
    return await write({
      ...base,
      route: answer.route,
      outcome: 'veto',
      criteria: block.acceptance.map(text => ({ text, met: false, evidence: [] })),
      reasons: [{
        criterion: '监工',
        evidence: answer.reason.slice(0, 300),
        why: `${SUPERVISOR_FAILED}：两次尝试都没有拿到可解析的逐条判断，这次不算通过`,
      }],
      ...override,
    })
  }

  const reasons = reasonsFromCriteria(answer.criteria)
  return await write({
    ...base,
    route: answer.route,
    outcome: reasons.length === 0 ? 'pass' : 'veto',
    criteria: answer.criteria,
    reasons,
    ...override,
  })
}
