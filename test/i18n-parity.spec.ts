import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const SOURCE = readFileSync(new URL('../src/client/index.js', import.meta.url), 'utf8')

type Dict = Record<string, string>
type Dicts = { zh: Dict, en: Dict }

const PANEL_SCOPE_KEYS = ['member.empty', 'member.open', 'phase.empty', 'phase.unassigned', 'run.empty']

function loadBundle(): { dict: Dicts, panel: Dicts } {
  let registration: { id: string, factory: (require: (id: string) => unknown) => Record<string, any> } | undefined
  const record = globalThis as unknown as { window?: { __ModuleLoader__?: { load(spec: never): void } } | undefined }
  const previous = record.window
  record.window = { __ModuleLoader__: { load: (spec) => { registration = spec } } }
  try {
    new Function(SOURCE)()
  } finally {
    record.window = previous
  }
  expect(registration?.id).toBe('dsh-workflow')
  const react = {
    createElement: () => null,
    useState: (value: unknown) => [value, () => {}],
    useEffect: () => {},
    useRef: (value: unknown) => ({ current: value }),
    useSyncExternalStore: () => undefined,
  }
  const bundle = registration!.factory(() => react) as Record<string, any>
  return {
    dict: bundle['DSH_WORKFLOW_DICT'],
    panel: bundle['DSH_WORKFLOW_PANEL'].DICT,
  }
}

function asymmetric(left: Dict, right: Dict): { leftOnly: string[], rightOnly: string[] } {
  return {
    leftOnly: Object.keys(left).filter((key) => !(key in right)).sort(),
    rightOnly: Object.keys(right).filter((key) => !(key in left)).sort(),
  }
}

const REDESIGN_COPY: ReadonlyArray<readonly [key: string, zh: string, en: string]> = [
  ['progress.chip.waiting', '等你点头', 'Waiting for you'],
  ['progress.chip.running', '进行中', 'Running'],
  ['progress.chip.done', '已完成', 'Done'],
  ['progress.chip.failed', '未通过', 'Not passed'],
  ['progress.chip.cancelled', '已取消', 'Cancelled'],
  ['progress.flow.start', '起点', 'Start'],
  ['progress.flow.plan', '规划', 'Plan'],
  ['progress.flow.execute', '执行', 'Execute'],
  ['progress.flow.check', '检查', 'Check'],
  ['progress.flow.review', '复核', 'Review'],
  ['progress.flow.summarize', '汇总', 'Summarize'],
  ['progress.flow.end', '终点', 'End'],
  ['progress.flow.draft', '第 {n} 稿', 'Draft {n}'],
  ['progress.flow.attempt', '第 {n} 遍', 'Attempt {n}'],
  ['progress.flow.accept', '验收', 'Accept'],
  ['progress.step.execute', '执行', 'Execute'],
  ['progress.step.check', '检查', 'Check'],
  ['progress.step.review', '复核', 'Review'],
  ['progress.verify.isolated', '真机验', 'Real-machine check'],
  ['progress.verify.human', '用户视角验', 'User-perspective check'],
  ['progress.verify.ledger', '账面验', 'Ledger check'],
  ['progress.panel.rings', '这张卡走过的步子', 'Steps this task walked'],
  ['progress.panel.checks', '三验', 'Three checks'],
  ['progress.panel.step', '第 {at} 步，共 {total} 步（{total} 层流程）', 'Step {at} of {total} ({total} levels)'],
  ['progress.panel.tasks', '图上 {count} 个任务', '{count} tasks in the figure'],
  ['progress.panel.eta', '还剩约 {time}', 'about {time} left'],
  ['progress.panel.etaBasis', '按 {n} 个已完成层的实测耗时推算', 'from the {n} finished levels actually measured'],
  ['progress.panel.etaBasisOne', '只按 1 个已完成层的实测耗时推算', 'from the one finished level actually measured'],
  ['progress.panel.tasksOne', '图上 1 个任务', 'one task in the figure'],
  ['progress.panel.stuck.failed', '卡在 {at}：{role} 第 {n} 遍没过', 'Stuck at {at}: attempt {n} of {role} did not pass'],
  ['progress.panel.stuck.blocked', '卡在 {at}：这一步没有回报', 'Stuck at {at}: this step never reported back'],
  ['progress.panel.stuck.rejected', '卡在 {at}：{n} 稿全被退回', 'Stuck at {at}: every draft was rejected ({n})'],
  ['progress.panel.durationSec', '{s} 秒', '{s}s'],
  ['progress.panel.durationMin', '{m} 分 {s} 秒', '{m}m {s}s'],
  ['progress.panel.durationHour', '{h} 小时 {m} 分', '{h}h {m}m'],
  ['progress.panel.trace', '看线', 'Trace its wires'],
  ['progress.panel.graph', '{run} 的任务图', 'Task graph of {run}'],
  ['progress.panel.list', '{node} 的调用', 'Calls of {node}'],
  ['progress.panel.legend.traced', '亮线：点中那一步自己的连线', "Lit wire: the traced step's own connections"],
  ['progress.panel.legend.untraced', '暗线：其余连线', 'Dimmed wire: every other connection'],
  ['progress.panel.legend.rings', '任务卡上的横格：它真走过的步子（执行、检查、复核），走完一步绿一格', 'Bars on a task card: the steps it walked (execute, check, review) — green once finished'],
  ['progress.panel.legend.checks', '三点：三验，账面验·真机验·用户视角验', 'Three dots: ledger / real-machine / user-perspective checks'],
  ['progress.panel.legend.pending', '暗色是没报到，不是没过', 'Dim means nothing was reported, never that it failed'],
  ['progress.panel.legend.help', '说明', 'Legend'],
  ['progress.panel.calls', '调用', 'Calls'],
  ['progress.panel.collapse', '收起', 'Hide'],
  ['progress.panel.images', '效果图', 'Result images'],
  ['progress.panel.image', '效果图', 'Result image'],
  ['progress.panel.imageFailed', '这张图没能加载', 'This image could not be loaded'],
  ['progress.plan.waiting', '等着', 'Waiting'],
  ['progress.plan.running', '在做', 'Doing'],
  ['progress.plan.done', '过了', 'Passed'],
  ['progress.plan.failed', '没过', 'Not passed'],
  ['progress.plan.cancelled', '没做', 'Cancelled'],
  ['progress.task.detail', '详情', 'Detail'],
  ['progress.log.done', '做完', 'Did it'],
  ['progress.log.passed', '过了', 'Passed'],
  ['progress.log.reviewed', '通过', 'Approved'],
  ['progress.log.running', '正在看', 'Checking'],
  ['progress.log.failed', '没过', 'Not passed'],
  ['progress.log.shipped', '交卷', 'Shipped'],
  ['progress.log.cancelled', '取消', 'Cancelled'],
  ['progress.final.mark', '（定稿）', '(final)'],
  ['progress.final.rejected', '第 {n} 稿全被退回', 'Every draft was rejected: {n}'],
  ['progress.final.rejectedStage', '卡在{stage}', 'Held at {stage}'],
  ['progress.final.rejectedReason', '最后不过：{reason}', 'Last failure: {reason}'],
  ['progress.dock.start', '开工', 'Start'],
  ['progress.dock.fill', '确认', 'yes'],
  ['progress.dock.filled', '已填进输入框，按发送', 'Filled the box; press send'],
]

const REDESIGN_DELETED: readonly string[] = [
  'progress.ring.plan',
  'progress.ring.accept',
  'progress.ring.summarize',
  'progress.now.label',
  'progress.now.planning',
  'progress.now.done',
  'progress.now.suffix',
  'progress.now.allPassed',
  'progress.now.step',
  'progress.steps.aria',
  'progress.flag.retrying',
  'progress.flag.failed',
  'progress.rest',
  'progress.plan.title',
  'progress.log.title',
  'progress.log.more',
  'progress.log.less',
  'progress.final.title',
  'progress.final.missing',
  'progress.dock.hintStart',
  'progress.dock.hintAccept',
  'progress.dock.quiet',
  'progress.title',
  'progress.aria',
  'progress.percent',
  'progress.percentHint',
  'progress.unsettled',
  'progress.stage.start',
  'progress.stage.plan',
  'progress.stage.execute',
  'progress.stage.verify',
  'progress.stage.synthesize',
  'progress.stage.end',
  'progress.extraHint',
  'progress.state.pending',
  'progress.state.doing',
  'progress.state.done',
  'progress.state.blocked',
  'progress.state.cancelled',
  'progress.state.failed',
  'progress.derived.runEndedUnsettled',
  'progress.derived.outcomeUnsettled',
  'progress.notReported',
  'progress.empty.body',
  'progress.settle.aria',
  'progress.settle.ok',
  'progress.settle.bad',
  'progress.settle.retried',
  'progress.settle.warn',
  'progress.settle.open',
  'progress.settle.unsettled',
  'progress.tasks.aria',
  'progress.branch.settledOf',
  'progress.branch.running',
  'progress.branch.failedCount',
  'progress.branch.evidenceRows',
  'progress.evidenceHint',
  'progress.chain.pendingHint',
  'progress.source.stageDetail',
  'progress.source.coordination',
  'progress.source.notReported',
  'progress.field.workCommit',
  'progress.field.changes',
  'progress.field.testsRun',
  'progress.field.results',
  'progress.field.localRuntimeVerified',
  'progress.field.blockers',
  'progress.field.nextAction',
  'progress.flow.left',
  'progress.flow.aria',
  'progress.dock.accept',
  'progress.flow.visit',
  'progress.verify.machine',
  'progress.verify.model',
  'progress.panel.steps',
  'progress.panel.legend.steps',
]

const REDESIGN_DELETED_PREFIXES = [
  'progress.stage.',
  'progress.state.',
  'progress.settle.',
  'progress.source.',
  'progress.field.',
  'progress.branch.',
  'progress.derived.',
]

const REDESIGN_KEPT: readonly string[] = [
  'progress.empty.title',
  'progress.member.open',
  'progress.chain.execute',
  'progress.chain.check',
  'progress.chain.review',
  'progress.unphased',
  'progress.guardian.title',
  'progress.guardian.active',
  'progress.guardian.budget',
]

const bundle = loadBundle()

describe('client i18n: both locales carry every key the UI asks for', () => {
  it('reports a key that only one locale has, so the parity check can fail at all', () => {
    const broken = asymmetric({ 'a.one': '1', 'a.two': '2' }, { 'a.one': '1' })
    expect(broken.leftOnly).toEqual(['a.two'])
    expect(broken.rightOnly).toEqual([])
    expect(asymmetric({}, {})).toEqual({ leftOnly: [], rightOnly: [] })
    expect(asymmetric(bundle.dict.zh, bundle.dict.en)).toEqual({ leftOnly: [], rightOnly: [] })
  })

  it('keeps the plugin dictionary symmetric and non-trivial', () => {
    expect(Object.keys(bundle.dict.zh).length).toBeGreaterThan(100)
    expect(asymmetric(bundle.dict.zh, bundle.dict.en)).toEqual({ leftOnly: [], rightOnly: [] })
    const empty = Object.entries(bundle.dict).flatMap(([locale, table]) =>
      Object.entries(table as Dict).filter(([, value]) => String(value).trim() === '').map(([key]) => `${locale}:${key}`))
    expect(empty).toEqual([])
  })

  it('keeps the panel dictionary symmetric, and is exactly what the panel-scope keys land in', () => {
    expect(asymmetric(bundle.panel.zh, bundle.panel.en)).toEqual({ leftOnly: [], rightOnly: [] })
    for (const key of PANEL_SCOPE_KEYS) {
      expect(bundle.panel.zh[key], key).toBeTypeOf('string')
      expect(bundle.panel.en[key], key).toBeTypeOf('string')
      expect(key in bundle.dict.zh, key).toBe(false)
    }
  })

  it('resolves every literal `t(\'…\')` key in the bundle source', () => {
    const literals = new Set<string>()
    for (const match of SOURCE.matchAll(/\b(?:t|progressT)\(\s*'([A-Za-z0-9_.-]+)'/g)) {
      if (match[1] !== undefined) literals.add(match[1])
    }
    expect(literals.size).toBeGreaterThan(50)
    const unresolved = [...literals].filter((key) =>
      !(key in bundle.dict.zh) && !(key in bundle.dict.en) && !(key in bundle.panel.zh) && !(key in bundle.panel.en))
    expect(unresolved).toEqual([])
    const panelOnly = [...literals]
      .filter((key) => !(key in bundle.dict.zh) && (key in bundle.panel.zh))
      .sort()
    expect(panelOnly).toEqual([...PANEL_SCOPE_KEYS, 'statusCount.completed'].sort())
  })

  it('resolves the keys built by concatenation and the tables that hold them', () => {
    const unitsStart = SOURCE.indexOf('const NUMBER_UNITS = {')
    expect(unitsStart, 'the unit table must still be readable').toBeGreaterThan(-1)
    const unitsBlock = SOURCE.slice(unitsStart, SOURCE.indexOf('}', unitsStart))
    const unitKeys = [...unitsBlock.matchAll(/'([A-Za-z0-9_.]+)'/g)].map((match) => match[1]!)
    expect(unitKeys.length, 'every number row carries a unit key').toBeGreaterThanOrEqual(6)
    for (const key of unitKeys) expect(key.startsWith('unit.'), key).toBe(true)

    expect(SOURCE).toContain('`${key}.detail`')
    const statusKeys = ['status.on', 'status.on.detail', 'status.off', 'status.off.detail']

    for (const key of [...unitKeys, ...statusKeys]) {
      expect(key in bundle.dict.zh, `zh ${key}`).toBe(true)
      expect(key in bundle.dict.en, `en ${key}`).toBe(true)
    }

    const fieldKeys = [...SOURCE.matchAll(/'field\.([A-Za-z0-9]+)'\s*:/g)].map((match) => match[1]!)
    expect(fieldKeys.length).toBeGreaterThan(4)
    for (const key of new Set(fieldKeys)) {
      expect(`field.${key}` in bundle.dict.zh, key).toBe(true)
      expect(`field.${key}` in bundle.dict.en, key).toBe(true)
    }
  })

  it('resolves every dynamic expansion the bundle can produce, in the table that consumes it', () => {
    const roles = ['planner', 'worker', 'verifier', 'supervisor', 'synthesizer']
    const pluginKeys = roles.map((role) => `role.${role}`)
    expect(pluginKeys.length).toBeGreaterThan(4)
    const missing = pluginKeys.filter((key) => !(key in bundle.dict.zh) || !(key in bundle.dict.en))
    expect(missing).toEqual([])

    const panelKeys = ['running', 'completed', 'failed', 'cancelled', 'interrupted', 'unknown']
      .flatMap((status) => [`status.${status}`, `statusCount.${status}`])
    expect(panelKeys.filter((key) => !(key in bundle.panel.zh) || !(key in bundle.panel.en))).toEqual([])
  })

  it('carries every redesign key, word for word, in both languages', () => {
    expect(REDESIGN_COPY.length).toBeGreaterThanOrEqual(30)
    for (const [key, zh, en] of REDESIGN_COPY) {
      expect(bundle.dict.zh[key], `zh ${key}`).toBe(zh)
      expect(bundle.dict.en[key], `en ${key}`).toBe(en)
    }
  })

  it('deletes the whole removed family from both tables, and keeps the survivors', () => {
    for (const key of REDESIGN_DELETED) {
      expect(key in bundle.dict.zh, `zh ${key}`).toBe(false)
      expect(key in bundle.dict.en, `en ${key}`).toBe(false)
    }
    for (const prefix of REDESIGN_DELETED_PREFIXES) {
      expect(Object.keys(bundle.dict.zh).filter((key) => key.startsWith(prefix)), prefix).toEqual([])
      expect(Object.keys(bundle.dict.en).filter((key) => key.startsWith(prefix)), prefix).toEqual([])
    }
    for (const key of REDESIGN_KEPT) {
      expect(key in bundle.dict.zh, `zh ${key}`).toBe(true)
      expect(key in bundle.dict.en, `en ${key}`).toBe(true)
    }
  })
})
