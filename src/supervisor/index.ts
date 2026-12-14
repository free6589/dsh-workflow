/**
 * One block's verdict: deterministic checks first, the judge second, one appended row.
 *
 * The order is the whole contract:
 *
 * 1. **Deterministic checks** (`./checks.ts`). A failure here is a veto and the model
 *    is never asked — bookkeeping is not a judgement, and a judge asked about
 *    bookkeeping answers plausibly.
 * 2. **Same evidence, same verdict.** A re-submit whose evidence hash matches the last
 *    verdict returns that verdict with `evidence-unchanged` and appends nothing. A veto
 *    is a fact about an attempt, so a second identical attempt must not manufacture a
 *    second fact.
 * 3. **One judge call**, retried once in the same attempt on a transport or format
 *    failure (D-123). Two failures are a veto whose reason is `监工调用失败` — an
 *    honest "no verdict", never a pass by default.
 * 4. **Append only.** A veto writes one verdict line and changes nothing else: the
 *    block row keeps its status, its tasks and its plan id exactly as they were.
 *
 * A close that was told not to ask the judge (`verify.blockSupervisor: false`) records the
 * third outcome, `skipped`: neither a pass nor a veto. The criteria keep `met: true` with
 * `SKIPPED_JUDGE_NOTE` as their evidence because the schema has no third per-criterion
 * state — the outcome is what says no judgement was made, and every read of that row has
 * to go through it rather than through `met`.
 *
 * `override` exists for exactly one class of veto — the scope check — because that is
 * the one a human can legitimately overrule ("yes, I approved that file too"). It is
 * recorded in the verdict row, so the record says who overruled what and why.
 */

import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { randomUUID } from 'node:crypto'
import { appendVerdictRow, verdictsFor, verdictsFile } from '../block/index.js'
import type { BlockEntry, BlockRow, BlockTaskRow, VerdictOutcome, VerdictReason, VerdictRow } from '../block/index.js'
import { runDeterministicChecks, SCOPE_CRITERION } from './checks.js'
import { SKIPPED_JUDGE_NOTE, SUPERVISOR_FAILED, callBlockSupervisor, evidenceHashOf, reasonsFromCriteria, supervisorPrompt } from './verdict.js'
import type { WorkflowLogger } from '../run.js'
import type { ResolvedConfig } from '../types.js'

/** What the caller asks the supervisor to do. */
export interface BlockSupervisorInput {
  ctx: Context
  config: ResolvedConfig
  logger: WorkflowLogger
  /** The calling agent; the judge child is attributed to it. */
  agent: Agent
  /** The approved row the block belongs to. */
  row: BlockRow
  /** The block being closed. */
  block: BlockEntry
  /** The four-line handoff. */
  handoff: string
  /** The task split reported at close (falls back to the block's own tasks). */
  tasks?: BlockTaskRow[]
  /**
   * A human's overrule of the scope check only. Anything else in `failures` still
   * vetoes, and the overrule is recorded in the verdict row.
   */
  override?: { who: string, why: string }
  /**
   * `false` skips the judge (`verify.blockSupervisor: false`). The deterministic
   * checks still run, the appended row says `outcome: 'skipped'` (with `judged: false`
   * in the answer) so no caller can read it as a model pass, and no model call is made.
   */
  judge?: boolean
  /** Filesystem seam for the artifact check (tests inject a set of paths). */
  exists?: (path: string) => boolean
  /**
   * The absolute directory the block was approved in, which the declared write paths
   * are relative to. Absent means the deterministic checks resolve against the plugin
   * process's cwd — the historical behaviour, kept for callers that have no session
   * directory to give.
   */
  root?: string
  signal?: AbortSignal
  /** Ledger directory; defaults to the environment-aware block ledger dir. */
  dir?: string
  /** Clock override, for tests. */
  now?: number
}

/** What the caller gets back. */
export interface BlockSupervisorOutcome {
  /** `skipped` means the judge was never asked: no pass and no veto was recorded. */
  outcome: VerdictOutcome
  verdict: VerdictRow
  /** True when this call returned an earlier verdict instead of writing a new one. */
  evidenceUnchanged: boolean
  /** True when the model was actually asked. */
  judged: boolean
  /** The deterministic failures that fed the veto (empty on a pass). */
  failures: VerdictReason[]
  warnings: string[]
  ledgerPath: string
}

/** The ledger options for one call. */
function ledgerOptions(dir: string | undefined): { dir?: string } {
  return dir === undefined ? {} : { dir }
}

/**
 * Judge one finished block.
 *
 * @param input - the block, its handoff, and the seams a test needs.
 * @returns the verdict that was written (or the one already on file).
 */
export async function runBlockSupervisor(input: BlockSupervisorInput): Promise<BlockSupervisorOutcome> {
  const { row, block, handoff, ctx, logger, agent } = input
  const options = ledgerOptions(input.dir)
  const at = new Date(input.now ?? Date.now()).toISOString()
  const tasks = input.tasks ?? block.tasks
  // 1. Bookkeeping first, and the model is never spent on it.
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

  // A scope-only veto is the one a human may overrule; anything else is not overridable.
  const overridden = scopeOnly && input.override !== undefined

  // 2. The same evidence never earns a second verdict line.
  //
  // "The same evidence" is what the hash covers, and the hash does not cover the machine:
  // it is the words and the plan. A block that passed on these words and then lost a
  // declared artifact would otherwise keep answering `pass` — replaying a verdict the
  // filesystem no longer supports — while check 3 fails on every other path. So the
  // earlier verdict is returned only when today's deterministic checks agree with it: a
  // stored pass is replayed while the checks pass, and a stored veto while they fail.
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
      // The deterministic warnings ride along: a downgraded evidence row stays visible
      // on a re-submit that returns the earlier verdict instead of writing a new one.
      warnings: [...checks.warnings, last.outcome === 'skipped'
        // A skipped row is not a judgement: saying "已经判过" here would be the same lie
        // in the warning that the skipped outcome exists to avoid in the row.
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

  // 3. The judge. Skipped only when the caller said so, and then the row says `skipped`:
  // neither a pass nor a veto was recorded, because neither was produced.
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
    // Two attempts, no verdict: reported as a failed judge, never as a judgement.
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
