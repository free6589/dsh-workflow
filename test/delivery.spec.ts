/**
 * 交付层契约 / the delivery contract, pinned offline.
 *
 * What a delivered message promises, and what it must never carry:
 *
 * 1. The human block is what was done, what came of it, what is next — in both
 *    languages, in short sentences, with no path, no shell command, no digest and
 *    no internal identifier.
 * 2. The machine ledger is not part of that block: `showDiagnostics` is the only
 *    way a reader sees it, and the view says whether it travelled.
 * 3. A failed run never borrows the success wording.
 *
 * Boundaries (read before trusting a green run): every case here is a pure
 * function of a report value — `assertWorkflowReport` and `deliverReport` both run
 * for real, but no DSH context, engine or model is mounted.
 */
import { describe, expect, it } from 'vitest'
import { resolveConfig, FIXED_MAX_RETRIES} from '../src/config.js'
import { deliverReport, humanConclusion, machineLedger } from '../src/delivery/index.js'
import { assertWorkflowReport, failureReport, renderReport } from '../src/report.js'
import { maxTotalAgentsFor, routeBudgetFor } from '../src/script.js'
import type { WorkflowReport } from '../src/types.js'
import { execution, failingVerification, task, verification } from './fixtures.js'

const LIMITS = { maxConcurrency: 2, maxTasks: 4 } as const
/** Wire-format retry count: the report still carries maxRetries, always 1 (T4). */
const WIRE_RETRIES = 1 as const
const config = resolveConfig(LIMITS)
const OBJECTIVE = '查一下新加坡这周的天气并给出出行建议'

/** Labels only the machine ledger produces. */
const LEDGER_LABELS = [
  'DSH Workflow:',
  'Objective:',
  'Confirmed evidence:',
  'Final answer:',
  'Model routes:',
  'Deadline:',
  'Child budget:',
  'Errors:',
] as const

/* ----------------------------------------------------------------- fixtures -- */

/** A legal COMPLETED report: one verified task, its evidence confirmed. */
function completedReport(): WorkflowReport {
  const planTask = task('a', ['天气已核验'])
  const checked = verification(planTask)
  return assertWorkflowReport({
    schemaVersion: 'dsh-workflow/v1',
    status: 'completed',
    objective: OBJECTIVE,
    plan: { source: 'caller', tasks: [planTask], error: '' },
    tasks: [{
      ...planTask,
      status: 'verified',
      attempts: [{ attempt: 1, execution: execution('查到新加坡本周多雨'), verification: checked, passed: true, error: '' }],
      error: '',
    }],
    confirmed: [{ taskId: 'a', criterion: '天气已核验', evidence: checked.criteria[0]!.evidence }],
    incomplete: [],
    errors: [],
    uncertainties: [],
    synthesis: { mode: 'deterministic', summary: '新加坡本周多雨，出行请带伞。' },
    limits: { ...LIMITS, maxRetries: WIRE_RETRIES, maxTotalAgents: maxTotalAgentsFor(1, FIXED_MAX_RETRIES, routeBudgetFor(config))},
  }, OBJECTIVE, config)
}

/** A legal PARTIAL report: one verified task, one failed task. */
function partialReport(): WorkflowReport {
  const ok = task('a', ['天气已核验'])
  const bad = task('b', ['酒店价格已核验'])
  const checked = verification(ok)
  return assertWorkflowReport({
    schemaVersion: 'dsh-workflow/v1',
    status: 'partial',
    objective: OBJECTIVE,
    plan: { source: 'caller', tasks: [ok, bad], error: '' },
    tasks: [
      {
        ...ok,
        status: 'verified',
        attempts: [{ attempt: 1, execution: execution('查到新加坡本周多雨'), verification: checked, passed: true, error: '' }],
        error: '',
      },
      {
        ...bad,
        status: 'failed',
        attempts: [{
          attempt: 1,
          execution: execution('尝试查询酒店价格'),
          verification: failingVerification(bad, '价格来源打不开'),
          passed: false,
          error: '价格来源打不开',
        }],
        error: '价格来源打不开',
      },
    ],
    confirmed: [{ taskId: 'a', criterion: '天气已核验', evidence: checked.criteria[0]!.evidence }],
    incomplete: [{ taskId: 'b', reason: '价格来源打不开', category: 'infrastructure' }],
    errors: [{ phase: 'Verify', message: '价格来源打不开', category: 'infrastructure' }],
    uncertainties: [{ taskId: 'b', text: '酒店价格未取得，预算建议可能偏差' }],
    synthesis: { mode: 'deterministic', summary: '天气已核验；酒店价格未取得。' },
    limits: { ...LIMITS, maxRetries: WIRE_RETRIES, maxTotalAgents: maxTotalAgentsFor(2, FIXED_MAX_RETRIES, routeBudgetFor(config))},
  }, OBJECTIVE, config)
}

/**
 * A legal COMPLETED report whose evidence is written the way a verifier really
 * writes it: a shell command, a digest and an absolute path. This is the exact
 * shape the reported defect showed in a chat answer, so the human block has to
 * survive it without carrying any of it.
 */
function taintedReport(): WorkflowReport {
  const planTask = { ...task('t1', ['文件大小已核对']), title: '核对文件大小' }
  const criterion = '文件大小已核对'
  const evidence = 'sha256 9f2c1b7a2c in /home/fish/projects_mine/pkg/src/report.ts (stat -c %s 报告)'
  const checked = verification(planTask, {
    criteria: [{ criterion, met: true, evidence }],
    checkedEvidence: [{ kind: 'file', locator: '/home/fish/projects_mine/pkg/src/report.ts', finding: '9f2c1b7a2c' }],
  })
  return assertWorkflowReport({
    schemaVersion: 'dsh-workflow/v1',
    status: 'completed',
    objective: OBJECTIVE,
    plan: { source: 'caller', tasks: [planTask], error: '' },
    tasks: [{
      ...planTask,
      status: 'verified',
      attempts: [{ attempt: 1, execution: execution('核对完成'), verification: checked, passed: true, error: '' }],
      error: '',
    }],
    confirmed: [{ taskId: 't1', criterion, evidence }],
    incomplete: [],
    errors: [],
    uncertainties: [],
    synthesis: { mode: 'deterministic', summary: '文件大小已核对。' },
    limits: { ...LIMITS, maxRetries: WIRE_RETRIES, maxTotalAgents: maxTotalAgentsFor(1, FIXED_MAX_RETRIES, routeBudgetFor(config))},
  }, OBJECTIVE, config)
}

/* -------------------------------------------------------------------- tests -- */

describe('人话块：只有人能用的内容', () => {
  it('names what was done, what came of it and what is next, in both languages', () => {
    const human = deliverReport(completedReport(), { bilingual: true }).human
    // Answer-first: the run's own conclusion opens, the count lives in the tail.
    expect(human).toContain('答案：')
    expect(human).toContain('Answer:')
    expect(human).toContain('下一步')
    expect(human).toContain('Next:')
    expect(human).toContain('以上是结论；明细已记入台账。')
    // The run's own conclusion is carried, not a template only.
    expect(human).toContain('新加坡本周多雨，出行请带伞。')
  })

  it('drops the shell command, the digest and the absolute path a report quoted', () => {
    const human = deliverReport(taintedReport()).human
    for (const token of ['stat -c', 'sha256', '9f2c1b7a2c', '/home/fish', 'report.ts']) {
      expect(human, `the human block must not carry ${token}`).not.toContain(token)
    }
    // ...while the thing the reader cares about is still there.
    expect(human).toContain('文件大小已核对')
  })

  it('strips a line-head CJK bare file name the run did not produce', () => {
    // 行首 CJK 裸名：`报告.ts` 处在行首时 `\b` 不存在（CJK 不是 `\w`，
    // `\W\W` 之间没有词边界），旧正则剥不掉，人话块会把文件名递给读者。
    // 非交付物才剥：交付物走 keep 名单原样保留，这里断言的就是非交付物路径。
    const led = assertWorkflowReport({
      ...completedReport(),
      synthesis: { mode: 'deterministic', summary: '报告.ts 已核对，可以直接用。' },
    }, OBJECTIVE, config)
    const visible = deliverReport(led).text
    expect(visible, 'the human block must not carry 报告.ts').not.toContain('报告.ts')
    expect(visible).toContain('已核对')
  })

  it('never words a failure as success', () => {
    const human = deliverReport(failureReport(OBJECTIVE, config, 'Plan', 'planner unavailable'), { bilingual: true }).human
    expect(human).toContain('这次没做成')
    expect(human).toContain('This run did not finish')
    expect(human).toContain('答案：')
    expect(human).not.toContain('以上是结论；明细已记入台账。')
    // The measured cause still reaches the reader.
    expect(human).toContain('planner unavailable')
  })

  it('leads with the language that was asked for, and mirrors the other one', () => {
    const zh = humanConclusion(completedReport(), { lang: 'zh', bilingual: true })
    expect(zh.indexOf('答案：')).toBeLessThan(zh.indexOf('Answer:'))
    const en = humanConclusion(completedReport(), { lang: 'en', bilingual: true })
    expect(en.indexOf('Answer:')).toBeLessThan(en.indexOf('答案：'))
  })
})

describe('机器台账：默认折叠，opt-in 才出现', () => {
  it('is absent from the delivery until the switch is on', () => {
    const off = deliverReport(completedReport())
    expect(off.diagnostics).toBe(false)
    expect(off.ledger).toBeUndefined()
    expect(off.text).toBe(off.human)
    for (const label of LEDGER_LABELS) expect(off.text).not.toContain(label)

    const on = deliverReport(completedReport(), { diagnostics: true })
    expect(on.diagnostics).toBe(true)
    expect(on.ledger).toBeDefined()
    expect(on.text).toContain('Confirmed evidence:')
    expect(on.text).toContain('DSH Workflow: COMPLETED')
  })

  it('reads a live settings holder, and degrades to hidden when it throws', () => {
    expect(deliverReport(completedReport(), { diagnostics: { get: () => true } }).diagnostics).toBe(true)
    const broken = deliverReport(completedReport(), { diagnostics: { get: () => { throw new Error('no settings') } } })
    expect(broken.diagnostics).toBe(false)
    expect(broken.ledger).toBeUndefined()
  })

  it('names the supervisor chain in the ledger, in report order (R8-ledger)', () => {
    // Same omission class round 19 closed at load time: four roles rendered,
    // the fifth silently dropped. A supervised run must read as supervised.
    const planTask = task('a', ['天气已核验'])
    const checked = verification(planTask)
    const supervised = assertWorkflowReport({
      schemaVersion: 'dsh-workflow/v1',
      status: 'completed',
      objective: OBJECTIVE,
      plan: { source: 'caller', tasks: [planTask], error: '' },
      tasks: [{
        ...planTask,
        status: 'verified',
        attempts: [{ attempt: 1, execution: execution('查到新加坡本周多雨'), verification: checked, passed: true, error: '' }],
        error: '',
      }],
      confirmed: [{ taskId: 'a', criterion: '天气已核验', evidence: checked.criteria[0]!.evidence }],
      incomplete: [],
      errors: [],
      uncertainties: [],
      routing: { planner: [], worker: [], verifier: [], supervisor: ['p1/m-sv'], synthesizer: [] },
      routes: [],
      synthesis: { mode: 'deterministic', summary: '新加坡本周多雨，出行请带伞。' },
      limits: { ...LIMITS, maxRetries: WIRE_RETRIES, maxTotalAgents: maxTotalAgentsFor(1, FIXED_MAX_RETRIES, routeBudgetFor(config)) },
    }, OBJECTIVE, config)
    const ledger = deliverReport(supervised, { diagnostics: true }).ledger ?? ''
    expect(ledger).toContain('Model routes: planner=inherit; worker=inherit; verifier=inherit; supervisor=p1/m-sv; synthesizer=inherit')
    // One report, one dialect: the ledger's route line is the canonical
    // renderer's route line, so the two role lists cannot drift apart again.
    const routeLine = (text: string): string | undefined =>
      text.split('\n').find(line => line.startsWith('Model routes:'))
    expect(routeLine(ledger)).toBe(routeLine(renderReport(supervised, { showDiagnostics: true })))
  })

  it('counts only unrecovered failures, exactly like the canonical report (round 26)', () => {
    // A COMPLETED run whose single failed attempt was replaced by the retry used
    // to read `Failures: 1 infrastructure` in both renderers — a failure line on a
    // run where every task verified. One report, one dialect: the fix has to hold
    // in both, and a run that really did fall short must still say so.
    const planTask = task('a', ['天气已核验'])
    const checked = verification(planTask)
    const recovered = assertWorkflowReport({
      schemaVersion: 'dsh-workflow/v1',
      status: 'completed',
      objective: OBJECTIVE,
      plan: { source: 'caller', tasks: [planTask], error: '' },
      tasks: [{
        ...planTask,
        status: 'verified',
        attempts: [
          {
            attempt: 1,
            execution: null,
            verification: null,
            passed: false,
            error: '503 Service Unavailable',
            failure: { class: 'server-error', reason: '503 Service Unavailable', category: 'infrastructure' },
          },
          { attempt: 2, execution: execution('查到新加坡本周多雨'), verification: checked, passed: true, error: '' },
        ],
        error: '',
      }],
      confirmed: [{ taskId: 'a', criterion: '天气已核验', evidence: checked.criteria[0]!.evidence }],
      incomplete: [],
      errors: [],
      uncertainties: [],
      synthesis: { mode: 'deterministic', summary: '新加坡本周多雨，出行请带伞。' },
      limits: { ...LIMITS, maxRetries: WIRE_RETRIES, maxTotalAgents: maxTotalAgentsFor(1, FIXED_MAX_RETRIES, routeBudgetFor(config)) },
    }, OBJECTIVE, config)
    expect(machineLedger(recovered)).not.toContain('Failures:')
    expect(renderReport(recovered)).not.toContain('Failures:')
    expect(renderReport(recovered)).toContain('- a: verified (2 attempts)')
    // Control: the PARTIAL report keeps its line in both renderers.
    expect(machineLedger(partialReport())).toContain('Failures: 1 infrastructure')
    expect(renderReport(partialReport())).toContain('Failures: 1 infrastructure')
  })
})

describe('机器台账：每一行说清一件已经发生的事', () => {
  /** The ledger's route line, which every run carries whatever its outcome. */
  function routeLine(text: string): string | undefined {
    return text.split('\n').find(line => line.startsWith('Model routes:'))
  }

  it('names a configured supervisor chain, in the documented execution order', () => {
    // The fifth role was reachable from config and rendered by `src/report.ts`, but
    // the ledger listed only four: a configured supervisor chain existed and the
    // durable copy said nothing about it.
    const supervisorConfig = resolveConfig({
      ...LIMITS,
      roles: { supervisor: [{ provider: 'bifrost-completions', model: 'wb/cn:deepseek-v4.1-pro' }] },
    })
    const report = failureReport(OBJECTIVE, supervisorConfig, 'Verify', 'supervisor chain unreachable')
    const ledger = machineLedger(report)
    const line = routeLine(ledger)
    expect(line, 'the ledger states the routes for every run').toBeDefined()
    expect(line).toContain('supervisor=bifrost-completions/wb/cn:deepseek-v4.1-pro')
    // Execution order: planner → worker → verifier → supervisor → synthesizer.
    expect(line!.indexOf('supervisor=')).toBeLessThan(line!.indexOf('synthesizer='))
    // One report, one dialect: the canonical renderer prints the same route line.
    expect(line).toBe(routeLine(renderReport(report, { showDiagnostics: true })))
  })

  it('labels the synthesis mode once, under a label the failure note does not own', () => {
    const base = completedReport()
    const degraded = { ...base, synthesis: { mode: 'deterministic' as const, error: 'model polish timed out' } }
    const ledger = machineLedger(degraded)
    const lines = ledger.split('\n')
    // Two lines under one label meant two different facts; the mode now says whose
    // fact it is, so a reader (or a parser) never has to guess.
    expect(ledger).not.toContain('Synthesis: deterministic')
    expect(lines.filter(line => line.startsWith('Synthesis mode:'))).toEqual(['Synthesis mode: deterministic'])
    expect(lines.filter(line => line.startsWith('Synthesis:'))).toHaveLength(1)
    // The note itself still carries the measured cause.
    expect(ledger).toContain('Synthesis: model narrative unavailable (model polish timed out)')

    // A run whose narrative was fine still states the mode, once.
    expect(machineLedger(base).split('\n').filter(line => line.startsWith('Synthesis')))
      .toEqual(['Synthesis mode: deterministic'])
  })

  it('prints the blocked task reason line, exactly like the canonical report (round 43)', () => {
    // Round 43: `renderReport` printed the blocked row's `incomplete` reason but
    // the machine ledger dropped it — the durable copy lost "did not run" and
    // the upstream cause. One report, one dialect: the ledger prints the same
    // line for a blocked task as for a failed one, with no invented category
    // (a blocked task is "did not run", never a classified failure).
    const ok = task('a', ['天气已核验'])
    const blockedTask = task('b', ['代码已生成'])
    const blockedReason = 'blocked: upstream task a did not verify, so this task did not run (no attempt taken, no retry spent)'
    const report = assertWorkflowReport({
      schemaVersion: 'dsh-workflow/v1',
      status: 'failed',
      objective: OBJECTIVE,
      plan: { source: 'caller', tasks: [ok, blockedTask], error: '' },
      tasks: [
        {
          ...ok,
          status: 'failed',
          attempts: [{
            attempt: 1,
            execution: execution('尝试查询天气'),
            verification: failingVerification(ok, '天气来源打不开'),
            passed: false,
            error: '天气来源打不开',
          }],
          error: '天气来源打不开',
        },
        {
          ...blockedTask,
          status: 'blocked',
          attempts: [{ attempt: 1, execution: null, verification: null, passed: false, error: blockedReason }],
          error: blockedReason,
        },
      ],
      confirmed: [],
      incomplete: [
        { taskId: 'a', reason: '天气来源打不开', category: 'infrastructure' },
        { taskId: 'b', reason: blockedReason },
      ],
      errors: [
        { phase: 'Verify', message: '天气来源打不开', category: 'infrastructure' },
        { phase: 'Blocked', message: `b: ${blockedReason}` },
      ],
      uncertainties: [{ taskId: 'b', text: '代码未生成，下游建议可能偏差' }],
      synthesis: { mode: 'deterministic', summary: '天气未取得；代码未生成。' },
      limits: { ...LIMITS, maxRetries: WIRE_RETRIES, maxTotalAgents: maxTotalAgentsFor(2, FIXED_MAX_RETRIES, routeBudgetFor(config)) },
    }, OBJECTIVE, config)
    const ledger = machineLedger(report)
    // The blocked row keeps its reason line, with no invented category.
    expect(ledger).toContain('- b: blocked (1 attempt)')
    expect(ledger).toContain(`  incomplete: ${blockedReason}`)
    // And it stays one dialect: the canonical renderer prints the same row.
    expect(renderReport(report).split('\n')).toContain(`  incomplete: ${blockedReason}`)
  })

  it('clips an overlong ledger at a line boundary with the shared truncation marker (round 45)', () => {
    // The ledger tail used to be a bare UTF-16 slice capped at exactly 8,000
    // characters with a bare … marker the canonical renderer never uses: the
    // cut could land mid-line, and nothing marked the text as shortened the
    // way `renderReport` marks its own overlong output. One dialect: over
    // budget, the ledger ends at a whole line with the marker `renderReport`
    // uses (`[output truncated; …]`). The emoji pair below pins the second
    // half of the fix: the surviving head still passes through `cutCodeUnits`,
    // so a cut that would strand half an astral character never leaves a lone
    // surrogate (rendered as �) behind.
    const MARKER = '[output truncated; see the canonical structured result for full details]'
    const mk = (tasks: WorkflowReport['tasks']): WorkflowReport => {
      // Alias, do not rename: the three keys must leave `rest`, and renaming a
      // binding would put the key back into it.
      const planTasks = tasks.map(({ status: _status, attempts: _attempts, error: _error, ...rest }) => rest)
      return assertWorkflowReport({
        schemaVersion: 'dsh-workflow/v1',
        status: 'partial',
        objective: OBJECTIVE,
        plan: { source: 'caller', tasks: planTasks, error: '' },
        tasks,
        confirmed: [{ taskId: 'a', criterion: '天气已核验', evidence: 'verified 天气已核验 in file:///tmp/report' }],
        incomplete: [
          { taskId: 'b', reason: `Rb-${'x'.repeat(490)}`, category: 'infrastructure' },
          { taskId: 'c', reason: `Rc-${'y'.repeat(490)}`, category: 'infrastructure' },
          { taskId: 'd', reason: `Rd-${'z'.repeat(490)}`, category: 'infrastructure' },
        ],
        errors: Array.from({ length: 12 }, (_, index) => ({
          phase: 'Verify',
          // An emoji pair straddling the old cut: the last error row is half
          // emoji, so any bare slice at the budget lands inside one of them.
          message: `err${index}-${index === 11 ? '😀'.repeat(145) : 'E'.repeat(290)}`,
          category: 'infrastructure' as const,
        })),
        uncertainties: Array.from({ length: 12 }, (_, index) => ({
          taskId: 'a',
          text: `note${index}-${'q'.repeat(390)}`,
        })),
        routes: Array.from({ length: 200 }, (_, index) => ({
          role: (['planner', 'worker', 'verifier', 'supervisor', 'synthesizer'] as const)[index % 5],
          chainIndex: 0,
          route: `p${index}/${'r'.repeat(40)}`,
          attempt: 1,
          outcome: 'failed' as const,
          failureClass: 'timeout' as const,
          reason: `blow ${index} ${'R'.repeat(150)}`,
        })),
        synthesis: { mode: 'deterministic', summary: 'S'.repeat(1999) },
        limits: { ...LIMITS, maxRetries: WIRE_RETRIES, maxTotalAgents: maxTotalAgentsFor(4, FIXED_MAX_RETRIES, routeBudgetFor(config)) },
      }, OBJECTIVE, config)
    }
    const verifiedTask = (() => {
      const planTask = task('a', ['天气已核验'])
      const checked = verification(planTask)
      return {
        ...planTask,
        status: 'verified' as const,
        attempts: [{ attempt: 1, execution: execution('查到新加坡本周多雨'), verification: checked, passed: true, error: '' }],
        error: '',
      }
    })()
    const failedTask = (id: 'b' | 'c' | 'd') => {
      const planTask = task(id, ['酒店价格已核验'])
      return {
        ...planTask,
        status: 'failed' as const,
        attempts: [{ attempt: 1, execution: execution('尝试查询酒店价格'), verification: failingVerification(planTask, '价格来源打不开'), passed: false, error: `R${id}-${'x'.repeat(490)}` }],
        error: `R${id}-${'x'.repeat(490)}`,
      }
    }
    const ledger = machineLedger(mk([verifiedTask, failedTask('b'), failedTask('c'), failedTask('d')]))
    expect(ledger).not.toContain('�')
    expect(ledger.endsWith(MARKER)).toBe(true)
    expect(ledger.length).toBeLessThanOrEqual(8_000 + MARKER.length + 1)
  })

  it('keeps the stop sentence and the guard line when the body overflows the cap (D-126)', () => {
    // The clamp cut from the end, so an overlong ledger lost exactly the two closing
    // lines — who stopped the run and what the watchdog saw — which is the tail a
    // reader opens the ledger for. The trailer is reserved before the body is cut.
    const MARKER = '[output truncated; see the canonical structured result for full details]'
    const ok = task('a', ['天气已核验'])
    const checked = verification(ok)
    const verifiedTask = {
      ...ok,
      status: 'verified' as const,
      attempts: [{ attempt: 1, execution: execution('查到新加坡本周多雨'), verification: checked, passed: true, error: '' }],
      error: '',
    }
    const failedRows = (['b', 'c', 'd'] as const).map((id) => {
      const planned = task(id, ['酒店价格已核验'])
      const reason = `R${id}-${'x'.repeat(490)}`
      return {
        ...planned,
        status: 'failed' as const,
        attempts: [{
          attempt: 1,
          execution: execution('尝试查询酒店价格', { status: 'failed' }),
          verification: failingVerification(planned, '价格来源打不开'),
          passed: false,
          error: reason,
        }],
        error: reason,
      }
    })
    const report = assertWorkflowReport({
      schemaVersion: 'dsh-workflow/v1',
      status: 'partial',
      objective: OBJECTIVE,
      plan: { source: 'caller', tasks: [verifiedTask, ...failedRows].map(({ status: _status, attempts: _attempts, error: _error, ...planTask }) => planTask), error: '' },
      tasks: [verifiedTask, ...failedRows],
      confirmed: [{ taskId: 'a', criterion: '天气已核验', evidence: checked.criteria[0]!.evidence }],
      incomplete: failedRows.map(row => ({ taskId: row.id, reason: row.error, category: 'infrastructure' as const })),
      uncertainties: [],
      errors: Array.from({ length: 12 }, (_, index) => ({
        phase: 'Verify',
        message: `err${index}-${'E'.repeat(495)}`,
        category: 'infrastructure' as const,
      })),
      stop: { cause: 'deadline' },
      guard: { findings: 2, terminated: 0 },
      synthesis: { mode: 'deterministic', summary: 'S'.repeat(1_999) },
      limits: { ...LIMITS, maxRetries: WIRE_RETRIES, maxTotalAgents: maxTotalAgentsFor(4, FIXED_MAX_RETRIES, routeBudgetFor(config)) },
    }, OBJECTIVE, config)
    const ledger = machineLedger(report)
    // The body is clipped; the closing lines still arrive, after the marker.
    expect(ledger).toContain(MARKER)
    expect(ledger.indexOf(MARKER)).toBeLessThan(ledger.indexOf('Stop: '))
    expect(ledger).toContain('Stop: This run was stopped automatically when its time limit ran out')
    expect(ledger.endsWith('Guard: 2 findings, no subagent was terminated; cancelled by the deadline.')).toBe(true)
    expect(ledger.length).toBeLessThanOrEqual(8_000)
  })
})

describe('可见块：机器词一律不进', () => {
  it('keeps the incident machine tokens out of the visible block (Q11)', () => {
    // The reported message: a reason quoting `RESUME code=none …` plus a
    // `src/script.ts:12` reference. Those are ledger words, and the visible block
    // is human text — anything left here is printed to the reader as is.
    const reason = 'the RSI heartbeat stopped early: RESUME code=none next_round=42 见 src/script.ts:12'
    const ok = task('a', ['天气已核验'])
    const bad = { ...task('b', ['酒店价格已核验']), title: '酒店价格' }
    const checked = verification(ok)
    const report = assertWorkflowReport({
      schemaVersion: 'dsh-workflow/v1',
      status: 'partial',
      objective: OBJECTIVE,
      plan: { source: 'caller', tasks: [ok, bad], error: '' },
      tasks: [
        {
          ...ok,
          status: 'verified',
          attempts: [{ attempt: 1, execution: execution('查到新加坡本周多雨'), verification: checked, passed: true, error: '' }],
          error: '',
        },
        {
          ...bad,
          status: 'failed',
          attempts: [{
            attempt: 1,
            execution: execution('尝试查询酒店价格'),
            verification: failingVerification(bad, '价格来源打不开'),
            passed: false,
            error: reason,
          }],
          error: reason,
        },
      ],
      confirmed: [{ taskId: 'a', criterion: '天气已核验', evidence: checked.criteria[0]!.evidence }],
      incomplete: [{ taskId: 'b', reason, category: 'infrastructure' as const }],
      errors: [],
      uncertainties: [{ taskId: 'b', text: reason }],
      synthesis: { mode: 'deterministic', summary: '天气已核验；酒店价格未取得。' },
      limits: { ...LIMITS, maxRetries: WIRE_RETRIES, maxTotalAgents: maxTotalAgentsFor(2, FIXED_MAX_RETRIES, routeBudgetFor(config)) },
    }, OBJECTIVE, config)
    const visible = deliverReport(report).text
    // The reason itself survives — it is the run's own explanation (B10)...
    expect(visible).toContain('the RSI heartbeat stopped early')
    // ...but the machine assignments and the source reference do not.
    expect(visible).not.toContain('code=')
    expect(visible).not.toContain('next_round=')
    expect(visible).not.toContain('src/script.ts')
  })

  it('delivers a PARTIAL run as the human block alone', () => {
    const text = deliverReport(partialReport()).text
    for (const label of LEDGER_LABELS) expect(text).not.toContain(label)
    expect(text).toContain('答案：')
    expect(text).toContain('项没做成')
  })
})
