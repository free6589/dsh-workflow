import { describe, expect, it } from 'vitest'
import { deliverReport, humanConclusion, LEDGER_UNAVAILABLE, machineLedger, pairCaps, statusTail } from '../src/delivery/index.js'
import { resolveConfig, FIXED_MAX_RETRIES} from '../src/config.js'
import { TASK_LIMITS } from '../src/input.js'
import { assertWorkflowReport } from '../src/report.js'
import { maxTotalAgentsFor, routeBudgetFor } from '../src/script.js'
import { splitObjective } from '../src/shards.js'
import type { RoleName, WorkflowReport } from '../src/types.js'
import { execution, failingVerification, task, verification } from './fixtures.js'

const LIMITS = { maxConcurrency: 2, maxTasks: 4 } as const
const WIRE_RETRIES = 1 as const
const config = resolveConfig(LIMITS)
const OBJECTIVE = '查一下新加坡这周的天气并给出出行建议'

const ABORTED_REASON = 'task aborted before any attempt: [infrastructure/timeout] provider exploded'
const MID_LINE_REASON = 'verify step rejected: Plan: step 2 was skipped by the runner'

function partialReport(objective = OBJECTIVE): WorkflowReport {
  const ok = task('a', ['天气已核验'])
  const aborted = { ...task('b', ['酒店价格已核验']), title: '酒店价格' }
  const midLine = { ...task('c', ['机场巴士时刻已核验']), title: '机场巴士时刻' }
  const checked = verification(ok)
  return assertWorkflowReport({
    schemaVersion: 'dsh-workflow/v1',
    status: 'partial',
    objective,
    plan: { source: 'caller', tasks: [ok, aborted, midLine], error: '' },
    tasks: [
      {
        ...ok,
        status: 'verified',
        attempts: [{ attempt: 1, execution: execution('查到新加坡本周多雨'), verification: checked, passed: true, error: '' }],
        error: '',
      },
      {
        ...aborted,
        status: 'failed',
        attempts: [{ attempt: 1, execution: execution('', { status: 'failed' }), verification: failingVerification(aborted, '价格来源打不开'), passed: false, error: ABORTED_REASON }],
        error: ABORTED_REASON,
      },
      {
        ...midLine,
        status: 'failed',
        attempts: [{ attempt: 1, execution: execution('', { status: 'failed' }), verification: failingVerification(midLine, '时刻表抓取被跳过'), passed: false, error: MID_LINE_REASON }],
        error: MID_LINE_REASON,
      },
    ],
    confirmed: [{ taskId: 'a', criterion: '天气已核验', evidence: checked.criteria[0]!.evidence }],
    incomplete: [
      { taskId: 'b', reason: ABORTED_REASON, category: 'infrastructure' },
      { taskId: 'c', reason: MID_LINE_REASON, category: 'quality' },
    ],
    errors: [],
    uncertainties: [{ taskId: 'c', text: '机场巴士时刻未取得，行程建议可能偏差' }],
    routing: { planner: [], worker: [], verifier: [], supervisor: [], synthesizer: [] },
    routes: [],
    synthesis: { mode: 'deterministic', summary: '天气已核验；酒店价格与机场巴士时刻未取得。' },
    limits: { ...LIMITS, maxRetries: WIRE_RETRIES, maxTotalAgents: maxTotalAgentsFor(3, FIXED_MAX_RETRIES, routeBudgetFor(config))},
  }, objective, config)
}

function completedReportWithEcho(): WorkflowReport {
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
    synthesis: { mode: 'deterministic', summary: '新加坡本周多雨，出行请带伞。\nFinal answer: this line is a ledger echo and must not reach a reader' },
    limits: { ...LIMITS, maxRetries: WIRE_RETRIES, maxTotalAgents: maxTotalAgentsFor(1, FIXED_MAX_RETRIES, routeBudgetFor(config))},
  }, OBJECTIVE, config)
}

describe('B10: the human block keeps the failure reason the run recorded', () => {
  it('keeps a reason that contains an identifier token ("attempt:")', () => {
    const text = humanConclusion(partialReport(), { lang: 'zh' })
    expect(text).toContain('没做成的：')
    expect(text).toContain('酒店价格')
    expect(text).toContain(ABORTED_REASON)
    expect(text).toContain('provider exploded')
  })

  it('keeps a reason that merely quotes a ledger label mid-sentence', () => {
    const text = humanConclusion(partialReport(), { lang: 'zh' })
    expect(text).toContain('机场巴士时刻')
    expect(text).toContain(MID_LINE_REASON)
  })

  it('drops no failed task from the block', () => {
    const text = humanConclusion(partialReport(), { lang: 'zh' })
    for (const title of ['酒店价格', '机场巴士时刻']) expect(text).toContain(title)
    const lines = text.split('\n')
    const start = lines.findIndex(line => line.startsWith('没做成的')) + 1
    const failureRows: string[] = []
    for (const line of lines.slice(start)) {
      if (!line.startsWith('- ')) break
      failureRows.push(line)
    }
    expect(failureRows).toHaveLength(2)
    for (const row of failureRows) expect(row).toMatch(/：\S/)
  })

  it('keeps the same reason in the English block', () => {
    const text = humanConclusion(partialReport(), { lang: 'en' })
    expect(text).toContain('Not done:')
    expect(text).toContain(ABORTED_REASON)
    expect(text).toContain(MID_LINE_REASON)
  })

  it('separates a failure row the way the block\'s language does', () => {
    const en = humanConclusion(partialReport(), { lang: 'en' })
    expect(en).toContain(`- 酒店价格: ${ABORTED_REASON}`)
    expect(en).not.toContain('：')
    const zh = humanConclusion(partialReport(), { lang: 'zh' })
    expect(zh).toContain(`- 酒店价格：${ABORTED_REASON}`)
    expect(zh).not.toContain(`- 酒店价格: ${ABORTED_REASON}`)
  })
})

describe('B10: the guard is anchored, not removed', () => {
  it('still drops a line that is a ledger label', () => {
    const text = humanConclusion(completedReportWithEcho(), { lang: 'zh' })
    expect(text).toContain('新加坡本周多雨，出行请带伞。')
    expect(text).not.toContain('Final answer:')
    expect(text).not.toContain('ledger echo')
  })

  it('still keeps the answer when the echo is the only line', () => {
    const report = completedReportWithEcho()
    const echoed = { ...report, synthesis: { ...report.synthesis, summary: 'Final answer: nothing to show' } }
    const text = humanConclusion(echoed, { lang: 'zh' })
    expect(text).toContain('下一步：')
    expect(text).toContain('以上是结论；明细已记入台账。')
    expect(text).not.toContain('Final answer:')
  })

  it('still keeps every ledger label out of the human block, and in the ledger', () => {
    const report = partialReport()
    const human = humanConclusion(report, { lang: 'zh' })
    const labels = ['DSH Workflow:', 'Objective:', 'Plan:', 'Failures:', 'Plan failure:', 'Confirmed evidence:', 'Incomplete:', 'Final answer:', 'Model routes:', 'Deadline:', 'Child budget:', 'Route switches:', 'Route overflows', 'Errors:', 'Uncertainties:', 'Synthesis:']
    for (const line of human.split('\n')) {
      for (const label of labels) expect(line.startsWith(label), `${label} | ${line}`).toBe(false)
    }
    expect(human).not.toContain('skipped busy')
    expect(human).not.toContain('cross-run hint')
    const ledger = machineLedger(report)
    expect(ledger).toContain('Incomplete:')
    expect(ledger).toContain(ABORTED_REASON)
    expect(ledger).toContain(MID_LINE_REASON)
  })

  it('drops a line that carries an identifier key, and keeps a reason that mentions one', () => {
    const report = partialReport()
    const taintedText = humanConclusion({
      ...report,
      uncertainties: [{ taskId: 'c', text: 'childId 3 failed to start' }],
    }, { lang: 'zh' })
    expect(taintedText).not.toContain('childId')
    const reasonWithId = humanConclusion({
      ...report,
      incomplete: report.incomplete.map((item, index) => index === 0
        ? { ...item, reason: 'childId 3 failed to start' }
        : item),
    }, { lang: 'zh' })
    expect(reasonWithId).toContain('childId 3 failed to start')
    expect(reasonWithId).toContain('酒店价格')
  })
})

describe('B10: the delivery view is unchanged around the human block', () => {
  it('hides the ledger by default and shows it on request', () => {
    const report = partialReport()
    const off = deliverReport(report, { lang: 'zh' })
    expect(off.diagnostics).toBe(false)
    expect(off.ledger).toBeUndefined()
    expect(off.text).toBe(off.human)
    expect(off.text).not.toContain('DSH Workflow:')

    const on = deliverReport(report, { lang: 'zh', diagnostics: true })
    expect(on.diagnostics).toBe(true)
    expect(on.ledger).toContain('DSH Workflow: PARTIAL')
    expect(on.text).toBe(`${on.human}\n\n---\n\n${on.ledger}`)
    expect(on.human).toContain(ABORTED_REASON)
    expect(on.ledger).toContain(ABORTED_REASON)
  })

  it('never dresses a partial run as a completed one', () => {
    const text = humanConclusion(partialReport(), { lang: 'zh' })
    expect(text).toContain('项没做成')
    expect(text).toContain('以上是结论')
    expect(text).not.toContain('以上是结论；明细已记入台账。')
  })
})

describe('the 2400-char clamp keeps the verdict line', () => {
  const longReason = 'The supplier API returned malformed data and the price verification cannot proceed until the supplier fixes the endpoint, and if the supplier does not fix it promptly we must find an alternative data source so the task keeps moving instead of stalling halfway through'
  const longUnc = 'The airport bus timetable could not be retrieved and departure times need confirmation from the station before accurate advice can be given, and taxis or ride-hailing are fallback options so the trip is not delayed by the missing timetable data'
  const WIDE_LIMITS = { maxConcurrency: 2, maxTasks: 6 } as const
  const wideConfig = resolveConfig(WIDE_LIMITS)
  function overBudgetReport(): WorkflowReport {
    const mk = (id: string, title: string) => ({ ...task(id, [title + ' checked']), title })
    const ok = mk('a', 'Weather')
    const checked = verification(ok)
    const failed = ['b', 'c', 'd', 'e', 'f'].map((id) => {
      const t = mk(id, 'Hotel price check result confirmation')
      return { t, reason: longReason }
    })
    const objective = 'Check the weather'
    return assertWorkflowReport({
      schemaVersion: 'dsh-workflow/v1', status: 'partial', objective,
      plan: { source: 'caller', tasks: [ok, ...failed.map(f => f.t)], error: '' },
      tasks: [
        { ...ok, status: 'verified', attempts: [{ attempt: 1, status: 'verified', execution: execution('ok'), verification: checked, passed: true, error: '' }], error: '' },
        ...failed.map(f => ({ ...f.t, status: 'failed' as const, attempts: [{ attempt: 1, status: 'failed' as const, execution: execution('', { status: 'failed' }), verification: failingVerification(f.t, 'x'), passed: false, error: f.reason }], error: f.reason })),
      ],
      confirmed: [{ taskId: 'a', criterion: 'Weather checked', evidence: checked.criteria[0]!.evidence }],
      incomplete: failed.map(f => ({ taskId: f.t.id, reason: f.reason, category: 'quality' as const })),
      errors: [],
      uncertainties: Array.from({ length: 10 }, () => ({ taskId: 'a', text: longUnc })),
      routing: { planner: [], worker: [], verifier: [], supervisor: [], synthesizer: [] },
      routes: [],
      synthesis: { mode: 'deterministic', summary: 'Done.' },
      limits: { ...WIDE_LIMITS, maxRetries: FIXED_MAX_RETRIES, maxTotalAgents: maxTotalAgentsFor(6, FIXED_MAX_RETRIES, routeBudgetFor(wideConfig)) },
    }, objective, wideConfig)
  }

  it('keeps the head and the verdict when the block is over budget', () => {
    const text = humanConclusion(overBudgetReport(), { lang: 'en' })
    expect(text.length).toBeLessThanOrEqual(2400)
    expect(text).toContain('Answer:')
    expect(text).toContain('That is the conclusion')
    expect(text).toContain('of 6 usable')
  })

  it('still fits a short block unchanged', () => {
    const text = humanConclusion(partialReport(), { lang: 'en' })
    expect(text).toContain('Not done:')
    expect(text).toContain('That is the conclusion')
  })
})

describe('the bilingual clamp keeps both verdicts', () => {
  it('keeps the second language head and verdict, not just the first', () => {
    const text = humanConclusion((() => {
      const mk = (id: string, title: string) => ({ ...task(id, [title + ' checked']), title })
      const ok = mk('a', 'Weather')
      const checked = verification(ok)
      const longReason = 'The supplier API returned malformed data and the price verification cannot proceed until the supplier fixes the endpoint, and if the supplier does not fix it promptly we must find an alternative data source so the task keeps moving instead of stalling halfway through'
      const failed = ['b', 'c', 'd', 'e', 'f'].map((id) => {
        const t = mk(id, 'Hotel price check result confirmation')
        return { t, reason: longReason }
      })
      const objective = 'Check the weather'
      const wideConfig = resolveConfig({ maxConcurrency: 2, maxTasks: 6 })
      return assertWorkflowReport({
        schemaVersion: 'dsh-workflow/v1', status: 'partial', objective,
        plan: { source: 'caller', tasks: [ok, ...failed.map(f => f.t)], error: '' },
        tasks: [
          { ...ok, status: 'verified', attempts: [{ attempt: 1, status: 'verified', execution: execution('ok'), verification: checked, passed: true, error: '' }], error: '' },
          ...failed.map(f => ({ ...f.t, status: 'failed' as const, attempts: [{ attempt: 1, status: 'failed' as const, execution: execution('', { status: 'failed' }), verification: failingVerification(f.t, 'x'), passed: false, error: f.reason }], error: f.reason })),
        ],
        confirmed: [{ taskId: 'a', criterion: 'Weather checked', evidence: checked.criteria[0]!.evidence }],
        incomplete: failed.map(f => ({ taskId: f.t.id, reason: f.reason, category: 'quality' as const })),
        errors: [],
        uncertainties: Array.from({ length: 10 }, () => ({ taskId: 'a', text: 'The airport bus timetable could not be retrieved and departure times need confirmation from the station before accurate advice can be given.' })),
        routing: { planner: [], worker: [], verifier: [], supervisor: [], synthesizer: [] },
        routes: [],
        synthesis: { mode: 'deterministic', summary: 'Done.' },
        limits: { maxConcurrency: 2, maxTasks: 6, maxRetries: FIXED_MAX_RETRIES, maxTotalAgents: maxTotalAgentsFor(6, FIXED_MAX_RETRIES, routeBudgetFor(wideConfig)) },
      }, objective, wideConfig)
    })(), { bilingual: true })
    expect(text).toContain('That is the conclusion')
    expect(text).toContain('以上是结论')
  })
})


const EDGE_LIMITS = { maxConcurrency: 2, maxTasks: 6 } as const
const edgeConfig = resolveConfig(EDGE_LIMITS)
const ZH_TAIL = '以上是结论（6 项里 1 项可用，5 项没做成）；明细已记入台账。'
const EN_TAIL = 'That is the conclusion (1 of 6 usable, 5 not done); details are in the ledger.'
const SENTINEL = 'ENDZ'
const STRUCTURAL = /^(?:Answer:|Next: |Achieved: |Deliverable: |Not done:|Worth knowing:|- \d+ more did not finish|答案：|下一步：|做成了：|交付物：|没做成的：|需要你知道的：|- 另有 )/

function fillTo(prefix: string, n: number, mark = ''): string {
  const body = Math.max(0, n - mark.length)
  let out = prefix
  while (out.length < body) out += ' note'
  return `${out.slice(0, body)}${mark}`
}

function edgeReport(opts: { knob?: number, mark?: string, emoji?: boolean } = {}): WorkflowReport {
  const { knob = 240, mark = '', emoji = false } = opts
  const mk = (id: string, title: string) => ({ ...task(id, [title + ' checked']), title })
  const ok = mk('a', 'Weather')
  const checked = verification(ok)
  const fixedReason = fillTo('The supplier endpoint returned malformed rows', 240, mark)
  const rows = ['b', 'c', 'd', 'e'].map((id) => {
    const t = mk(id, 'Hotel price check result')
    return { t, reason: fixedReason }
  })
  const knobTask = mk('f', 'Hotel price check result')
  rows.push({ t: knobTask, reason: fillTo('The supplier endpoint returned malformed rows', knob, mark) })
  const caveat = (index: number): string => (emoji && index === 0)
    ? '😀'.repeat(200)
    : fillTo('The airport bus timetable could not be retrieved', 240, mark)
  const objective = 'Check the weather'
  return assertWorkflowReport({
    schemaVersion: 'dsh-workflow/v1', status: 'partial', objective,
    plan: { source: 'caller', tasks: [ok, ...rows.map(row => row.t)], error: '' },
    tasks: [
      { ...ok, status: 'verified', attempts: [{ attempt: 1, status: 'verified', execution: execution('ok'), verification: checked, passed: true, error: '' }], error: '' },
      ...rows.map(row => ({ ...row.t, status: 'failed' as const, attempts: [{ attempt: 1, status: 'failed' as const, execution: execution('', { status: 'failed' }), verification: failingVerification(row.t, 'x'), passed: false, error: row.reason }], error: row.reason })),
    ],
    confirmed: [{ taskId: 'a', criterion: 'Weather checked', evidence: checked.criteria[0]!.evidence }],
    incomplete: rows.map(row => ({ taskId: row.t.id, reason: row.reason, category: 'quality' as const })),
    errors: [],
    uncertainties: [0, 1, 2, 3].map(index => ({ taskId: 'a', text: caveat(index) })),
    routing: { planner: [], worker: [], verifier: [], supervisor: [], synthesizer: [] },
    routes: [],
    synthesis: { mode: 'deterministic', summary: 'Done.' },
    limits: { ...EDGE_LIMITS, maxRetries: FIXED_MAX_RETRIES, maxTotalAgents: maxTotalAgentsFor(6, FIXED_MAX_RETRIES, routeBudgetFor(edgeConfig)) },
  }, objective, edgeConfig)
}

function loneSurrogates(text: string): string[] {
  const found: string[] = []
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index)
    if (code >= 0xD800 && code <= 0xDBFF) {
      const next = text.charCodeAt(index + 1)
      if (next >= 0xDC00 && next <= 0xDFFF) index += 1
      else found.push(`high surrogate at ${index}`)
    } else if (code >= 0xDC00 && code <= 0xDFFF) {
      found.push(`low surrogate at ${index}`)
    }
  }
  return found
}

describe('round 39: the bilingual cap keeps both heads and both verdicts', () => {
  const KNOBS = Array.from({ length: 121 }, (_, index) => 160 + index)

  it('keeps the second language verdict whole when the first block is at the cap', () => {
    for (const knob of KNOBS) {
      const text = humanConclusion(edgeReport({ knob }), { lang: 'en', bilingual: true })
      expect(text.length).toBeLessThanOrEqual(4800)
      expect(text).toContain('Answer:')
      expect(text).toContain(EN_TAIL)
      expect(text).toContain(ZH_TAIL)
      expect(loneSurrogates(text)).toEqual([])
    }
  })

  it('keeps both verdicts when the first language is Chinese', () => {
    for (const knob of KNOBS) {
      const text = humanConclusion(edgeReport({ knob }), { lang: 'zh', bilingual: true })
      expect(text.length).toBeLessThanOrEqual(4800)
      expect(text).toContain('答案：')
      expect(text).toContain(ZH_TAIL)
      expect(text).toContain(EN_TAIL)
      expect(loneSurrogates(text)).toEqual([])
    }
  })

  it('charges neither language more than the single-pass cap', () => {
    for (const knob of KNOBS) {
      const text = humanConclusion(edgeReport({ knob }), { lang: 'en', bilingual: true })
      const [first, second] = text.split('\n\n')
      expect(first!.length).toBeLessThanOrEqual(2400)
      expect(second!.length).toBeLessThanOrEqual(2400)
      expect(second).toBeDefined()
    }
  })
})

describe('round 39: the pair budget is split, never cut blind', () => {
  const BUDGET = 4800 - 2

  it('gives both blocks room when each one sits on the single-pass cap', () => {
    const [first, second] = pairCaps(2400, 2400, BUDGET)
    expect(first).toBe(2399)
    expect(second).toBe(2399)
    expect(first + second).toBeLessThanOrEqual(BUDGET)
  })

  it('closes the 4801 window the blind pair cut fell through', () => {
    expect(2400 + 2399 + 2).toBe(4801)
    const [first, second] = pairCaps(2400, 2399, BUDGET)
    expect(first + second + 2).toBeLessThanOrEqual(4800)
    expect(second).toBe(2399)
    expect(first).toBe(2399)
  })

  it('never shortens a pair that already fits', () => {
    for (const [firstLen, secondLen] of [[300, 500], [1200, 3598], [1, 1]] as const) {
      expect(pairCaps(firstLen, secondLen, BUDGET)).toEqual([firstLen, secondLen])
    }
  })

  it('hands the unused half to the block that needs it', () => {
    expect(pairCaps(2400, 100, BUDGET)).toEqual([2400, 100])
  })

  it('never returns a negative cap, whatever the budget', () => {
    for (const budget of [0, 1, 3, 10, -5]) {
      const [first, second] = pairCaps(2400, 2400, budget)
      expect(first).toBeGreaterThanOrEqual(0)
      expect(second).toBeGreaterThanOrEqual(0)
      expect(first + second).toBeLessThanOrEqual(Math.max(0, budget))
    }
  })
})

describe('round 39: an over-cap block cuts the middle, not a verdict and not a word', () => {
  it('keeps the head and the whole verdict and cuts only at a line boundary', () => {
    const text = humanConclusion(edgeReport({ knob: 240, mark: SENTINEL }), { lang: 'en' })
    expect(text.length).toBeLessThanOrEqual(2400)
    expect(text.startsWith('Answer:')).toBe(true)
    expect(text.endsWith(EN_TAIL)).toBe(true)
    expect(loneSurrogates(text)).toEqual([])
    const fragments = text.split('\n')
      .filter(line => line !== '' && line !== '…' && line !== EN_TAIL)
      .filter(line => !STRUCTURAL.test(line))
      .filter(line => !line.endsWith(SENTINEL))
    expect(fragments).toEqual([])
  })

  it('marks the cut so a reader knows the middle is missing', () => {
    const text = humanConclusion(edgeReport({ knob: 240 }), { lang: 'en' })
    expect(text.split('\n')).toContain('…')
  })

  it('keeps the same guarantee in the Chinese block', () => {
    const text = humanConclusion(edgeReport({ knob: 240, mark: SENTINEL }), { lang: 'zh' })
    expect(text.length).toBeLessThanOrEqual(2400)
    expect(text.startsWith('答案：')).toBe(true)
    expect(text.endsWith(ZH_TAIL)).toBe(true)
    const fragments = text.split('\n')
      .filter(line => line !== '' && line !== '…' && line !== ZH_TAIL)
      .filter(line => !STRUCTURAL.test(line))
      .filter(line => !line.endsWith(SENTINEL))
    expect(fragments).toEqual([])
  })
})

describe('round 39: a clamp never splits an astral character', () => {
  it('leaves no lone surrogate when a caveat is longer than one clamped line', () => {
    const text = humanConclusion(edgeReport({ knob: 200, emoji: true }), { lang: 'en' })
    expect(loneSurrogates(text)).toEqual([])
    expect(text).toContain('Answer:')
    expect(text.endsWith(EN_TAIL)).toBe(true)
  })

  it('leaves no lone surrogate in either language of a bilingual pair', () => {
    const text = humanConclusion(edgeReport({ knob: 240, emoji: true }), { lang: 'zh', bilingual: true })
    expect(loneSurrogates(text)).toEqual([])
    expect(text).toContain(ZH_TAIL)
    expect(text).toContain(EN_TAIL)
  })
})

describe('round 39: under-cap delivery is byte for byte what it was', () => {
  it('is exactly the two single-language blocks and one blank line', () => {
    for (const report of [partialReport(), edgeReport({ knob: 60 })]) {
      const zh = humanConclusion(report, { lang: 'zh' })
      const en = humanConclusion(report, { lang: 'en' })
      expect(zh.length).toBeLessThan(2400)
      expect(en.length).toBeLessThan(2400)
      expect(humanConclusion(report, { lang: 'zh', bilingual: true })).toBe(`${zh}\n\n${en}`)
      expect(humanConclusion(report, { lang: 'en', bilingual: true })).toBe(`${en}\n\n${zh}`)
    }
  })

  it('adds no cut marker to a block that fits', () => {
    const text = humanConclusion(edgeReport({ knob: 60 }), { lang: 'zh' })
    expect(text).not.toContain('…')
    expect(text.endsWith(ZH_TAIL)).toBe(true)
  })
})



const NOT_A_ROUTE: { label: string, value: unknown, got: string }[] = [
  { label: 'a number', value: 7, got: 'number' },
  { label: 'NaN', value: Number.NaN, got: 'number' },
  { label: 'a boolean', value: true, got: 'boolean' },
  { label: 'a bigint', value: 10n, got: 'bigint' },
  { label: 'an object', value: { provider: 'a', model: 'm1' }, got: 'object' },
  { label: 'an array', value: ['a/m1'], got: 'array' },
  { label: 'a null', value: null, got: 'null' },
  { label: 'an undefined', value: undefined, got: 'undefined' },
  { label: 'a symbol', value: Symbol('m1'), got: 'symbol' },
]

function withChain(role: RoleName, chain: unknown): WorkflowReport {
  const base = partialReport()
  return { ...base, routing: { ...base.routing, [role]: chain } } as unknown as WorkflowReport
}

function thrownBy(fn: () => unknown): unknown {
  try {
    fn()
  } catch (error) {
    return error
  }
  return undefined
}

describe('round 39: a chain value that is not a route label is refused by path', () => {
  it('names the role, the position and the shape for a non-string route', () => {
    for (const { label, value, got } of NOT_A_ROUTE) {
      const where = `roles.worker[1] as ${label}`
      const error = thrownBy(() => machineLedger(withChain('worker', ['a/m1', value])))
      expect(error, where).toBeInstanceOf(Error)
      expect((error as Error).message, where)
        .toBe(`delivery: roles.worker[1] must be a "provider/model" string, got ${got}`)
    }
  })

  it('checks every role, not only worker', () => {
    for (const role of ['planner', 'worker', 'verifier', 'supervisor', 'synthesizer'] as const) {
      expect(() => machineLedger(withChain(role, ['a/m1', 7])), role)
        .toThrow(`delivery: roles.${role}[1] must be a "provider/model" string, got number`)
    }
  })

  it('points at the entry that is wrong, not the first one', () => {
    expect(() => machineLedger(withChain('worker', ['a/m1', 'b/m2', 'c/m3', 4])))
      .toThrow(/^delivery: roles\.worker\[3\] must be a "provider\/model" string, got number$/)
  })

  it('refuses a chain that is not an array, naming the role', () => {
    expect(() => machineLedger(withChain('worker', 'a/m1')))
      .toThrow(`delivery: roles.worker must be an array of "provider/model" strings, got string`)
    expect(() => machineLedger(withChain('verifier', { 0: 'a/m1' })))
      .toThrow(`delivery: roles.verifier must be an array of "provider/model" strings, got object`)
  })

  it('refuses a routing map that is not a record', () => {
    const base = partialReport()
    for (const [value, got] of [[undefined, 'undefined'], [null, 'null'], ['worker:a/m1', 'string']] as const) {
      const report = { ...base, routing: value } as unknown as WorkflowReport
      expect(() => machineLedger(report)).toThrow(`delivery: roles must be a record of per-role chains, got ${got}`)
    }
  })

  it('never coerces a bad route into a readable one', () => {
    const error = thrownBy(() => machineLedger(withChain('worker', ['a/m1', 7])))
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).not.toMatch(/worker=a\/m1/)
  })

  it('still prints a well-formed chain, and "inherit" for an empty one', () => {
    expect(machineLedger(withChain('worker', ['a/m1', 'b/m2']))).toContain('worker=a/m1 → b/m2')
    expect(machineLedger(withChain('worker', []))).toContain('worker=inherit')
  })

  it('keeps the human block readable when a chain is malformed', () => {
    const text = humanConclusion(withChain('worker', ['a/m1', 7]), { lang: 'en' })
    expect(text.startsWith('Answer:')).toBe(true)
    expect(text).toContain('That is the conclusion (1 of 3 usable, 2 not done)')
  })

  it('marks the ledger unavailable instead of dropping it when diagnostics are on', () => {
    const view = deliverReport(withChain('worker', ['a/m1', 7]), { diagnostics: true, lang: 'en' })
    expect(view.ledger).toBe(LEDGER_UNAVAILABLE)
    expect(view.human.startsWith('Answer:')).toBe(true)
    expect(view.text).toContain('unavailable')
    expect(view.text).toContain(view.human)
  })

  it('round 46: a dirty chain still delivers the answer with an explicit ledger marker, never a silent drop', () => {
    const dirty = withChain('worker', ['a/m1', 7])
    expect(() => machineLedger(dirty)).toThrow('roles.worker[1]')
    const view = deliverReport(dirty, { diagnostics: true, lang: 'en' })
    expect(view.ledger).toBe(LEDGER_UNAVAILABLE)
    expect(view.human.startsWith('Answer:')).toBe(true)
    expect(view.text).toContain(view.human)
    expect(view.text).toContain('unavailable')
  })
})


describe('round 39: the bilingual pair never crosses 4800 characters', () => {
  const KNOBS = Array.from({ length: 201 }, (_, index) => 100 + index)

  it('stays inside the cap for every knob, in both language orders', () => {
    for (const knob of KNOBS) {
      for (const lang of ['zh', 'en'] as const) {
        const text = humanConclusion(edgeReport({ knob }), { lang, bilingual: true })
        expect(text.length, `knob=${knob} lang=${lang}`).toBeLessThanOrEqual(4800)
      }
    }
  })

  it('does not pass the cap by throwing away text it had room for', () => {
    for (const knob of [200, 240, 280]) {
      const text = humanConclusion(edgeReport({ knob }), { lang: 'en', bilingual: true })
      const [first, second] = text.split('\n\n')
      expect(first!.length, `knob=${knob} first`).toBeGreaterThan(2000)
      expect(second!.length, `knob=${knob} second`).toBeGreaterThan(2000)
      expect(text.length, `knob=${knob} total`).toBeGreaterThan(4400)
      expect(text).toContain(EN_TAIL)
      expect(text).toContain(ZH_TAIL)
    }
  })
})


function oneFailedReport(reason: string): WorkflowReport {
  const ok = task('a', ['Weather checked'])
  const bad = { ...task('b', ['Hotel price checked']), title: 'Hotel price check' }
  const checked = verification(ok)
  const limits = { maxConcurrency: 2, maxTasks: 2 } as const
  const oneConfig = resolveConfig(limits)
  return assertWorkflowReport({
    schemaVersion: 'dsh-workflow/v1',
    status: 'partial',
    objective: 'Check the weather',
    plan: { source: 'caller', tasks: [ok, bad], error: '' },
    tasks: [
      {
        ...ok,
        status: 'verified',
        attempts: [{ attempt: 1, status: 'verified', execution: execution('ok'), verification: checked, passed: true, error: '' }],
        error: '',
      },
      {
        ...bad,
        status: 'failed',
        attempts: [{
          attempt: 1,
          status: 'failed',
          execution: execution('', { status: 'failed' }),
          verification: failingVerification(bad, 'x'),
          passed: false,
          error: reason,
        }],
        error: reason,
      },
    ],
    confirmed: [{ taskId: 'a', criterion: 'Weather checked', evidence: checked.criteria[0]!.evidence }],
    incomplete: [{ taskId: 'b', reason, category: 'quality' as const }],
    errors: [],
    uncertainties: [],
    routing: { planner: [], worker: [], verifier: [], supervisor: [], synthesizer: [] },
    routes: [],
    synthesis: { mode: 'deterministic', summary: 'Done.' },
    limits: { ...limits, maxRetries: FIXED_MAX_RETRIES, maxTotalAgents: maxTotalAgentsFor(2, FIXED_MAX_RETRIES, routeBudgetFor(oneConfig)) },
  }, 'Check the weather', oneConfig)
}

function failedReasonLine(text: string): string {
  return text.split('\n').find(line => line.startsWith('- Hotel price check')) ?? ''
}

describe('Q11: a truncated reason stops where a sentence stops, never inside a word', () => {

  it('cuts an over-long English reason at the end of a whole sentence', () => {
    const sentence = 'The supplier endpoint returned malformed rows for the price check. '
    const reason = sentence.repeat(6)
    expect(reason.length).toBeGreaterThan(240)
    const line = failedReasonLine(humanConclusion(oneFailedReport(reason), { lang: 'en' }))
    expect(line).not.toBe('')
    expect(line.endsWith('…')).toBe(true)
    expect(line).toMatch(/\.…$/)
  })

  it('falls back to a word boundary when the reason has no sentence end at all', () => {
    const words = ['alpha', 'bravo', 'charlie', 'delta', 'uniform']
    const reason = Array.from({ length: 60 }, (_, index) => words[index % words.length]).join(' ')
    expect(reason.length).toBeGreaterThan(240)
    const line = failedReasonLine(humanConclusion(oneFailedReport(reason), { lang: 'en' }))
    expect(line.endsWith('…')).toBe(true)
    expect(line).toMatch(/(?:^|\s)(?:alpha|bravo|charlie|delta|uniform)…$/)
  })

  it('cuts a Chinese reason at a full stop too', () => {
    const reason = '供应链接口返回的数据格式有问题，价格无法核验。'.repeat(12)
    expect(reason.length).toBeGreaterThan(240)
    const line = failedReasonLine(humanConclusion(oneFailedReport(reason), { lang: 'zh' }))
    expect(line).not.toBe('')
    expect(line).toMatch(/。…$/)
  })

  it('leaves a reason that already fits byte for byte alone', () => {
    const reason = 'The supplier endpoint returned malformed rows.'
    const line = failedReasonLine(humanConclusion(oneFailedReport(reason), { lang: 'en' }))
    expect(line).toBe('- Hotel price check: The supplier endpoint returned malformed rows.')
    expect(line).not.toContain('…')
  })
})


describe('round 64: the tail of a fully-verified fallback partial names the degraded plan', () => {
  function fallbackAllVerified(): WorkflowReport {
    const fbLimits = { maxConcurrency: 2, maxTasks: 6 } as const
    const fbConfig = resolveConfig(fbLimits)
    const fbObjective = 'x'.repeat(8_001)
    const segments = splitObjective(fbObjective, TASK_LIMITS.taskTextChars)
    if (segments.length !== 3) throw new Error(`round-64 fixture needs 3 segments, got ${segments.length}`)
    const ids = ['a', 'b', 'c']
    const planTasks = segments.map((segment, index) => ({
      ...task(ids[index]!, [`seg ${index + 1} checked`]),
      title: `Seg ${index + 1}`,
      objective: segment,
    }))
    const checked = planTasks.map(planTask => verification(planTask))
    return assertWorkflowReport({
      schemaVersion: 'dsh-workflow/v1', status: 'partial', objective: fbObjective,
      plan: { source: 'fallback', tasks: planTasks, error: 'planner failed: unavailable' },
      tasks: planTasks.map((planTask, index) => ({
        ...planTask,
        status: 'verified' as const,
        attempts: [{ attempt: 1, execution: execution('segment done'), verification: checked[index]!, passed: true, error: '' }],
        error: '',
      })),
      confirmed: planTasks.map((planTask, index) => ({
        taskId: planTask.id,
        criterion: `seg ${index + 1} checked`,
        evidence: checked[index]!.criteria[0]!.evidence,
      })),
      incomplete: [],
      errors: [{ phase: 'Plan', message: 'planner failed: unavailable' }],
      uncertainties: [],
      limits: { ...fbLimits, maxRetries: FIXED_MAX_RETRIES, maxTotalAgents: maxTotalAgentsFor(3, FIXED_MAX_RETRIES, routeBudgetFor(fbConfig)) },
    }, fbObjective, fbConfig)
  }

  function twoOfThree(): WorkflowReport {
    const ok1 = task('a', ['Weather checked'])
    const ok2 = { ...task('c', ['Bus checked']), title: 'Bus' }
    const bad = { ...task('b', ['Hotel checked']), title: 'Hotel' }
    const checked1 = verification(ok1)
    const checked2 = verification(ok2)
    const reason = 'price source unreachable'
    return assertWorkflowReport({
      schemaVersion: 'dsh-workflow/v1', status: 'partial', objective: OBJECTIVE,
      plan: { source: 'caller', tasks: [ok1, bad, ok2], error: '' },
      tasks: [
        { ...ok1, status: 'verified', attempts: [{ attempt: 1, execution: execution('ok'), verification: checked1, passed: true, error: '' }], error: '' },
        { ...bad, status: 'failed', attempts: [{ attempt: 1, execution: execution('', { status: 'failed' }), verification: failingVerification(bad, reason), passed: false, error: reason }], error: reason },
        { ...ok2, status: 'verified', attempts: [{ attempt: 1, execution: execution('ok'), verification: checked2, passed: true, error: '' }], error: '' },
      ],
      confirmed: [
        { taskId: 'a', criterion: 'Weather checked', evidence: checked1.criteria[0]!.evidence },
        { taskId: 'c', criterion: 'Bus checked', evidence: checked2.criteria[0]!.evidence },
      ],
      incomplete: [{ taskId: 'b', reason, category: 'infrastructure' as const }],
      errors: [],
      uncertainties: [],
      limits: { ...LIMITS, maxRetries: WIRE_RETRIES, maxTotalAgents: maxTotalAgentsFor(3, FIXED_MAX_RETRIES, routeBudgetFor(config)) },
    }, OBJECTIVE, config)
  }

  it('names the degraded plan at 3/3 and keeps the old count sentence at 2/3', () => {
    const full = fallbackAllVerified()
    const verifiedCount = full.tasks.filter(entry => entry.status === 'verified').length
    expect(verifiedCount).toBe(3)
    const zh = statusTail(full, verifiedCount, full.tasks.length, 'zh')
    const en = statusTail(full, verifiedCount, full.tasks.length, 'en')
    expect(zh).toContain('降级')
    expect(zh).toContain('3 项全可用')
    expect(zh).not.toContain('0 项没做成')
    expect(en).toContain('degraded')
    expect(en).toContain('all 3 usable')
    expect(en).not.toContain('0 not done')

    const part = twoOfThree()
    expect(statusTail(part, 2, 3, 'zh')).toBe('以上是结论（3 项里 2 项可用，1 项没做成）；明细已记入台账。')
    expect(statusTail(part, 2, 3, 'en')).toBe('That is the conclusion (2 of 3 usable, 1 not done); details are in the ledger.')
  })
})
