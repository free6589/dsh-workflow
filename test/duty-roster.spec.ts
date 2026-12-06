import{  readFileSync } from 'node:fs'
import{  describe, expect, it } from 'vitest'
import{  EXTERNAL_RUN_PREFIX } from '../src/external.js'

/**
 * 值班表 — a conversation that never ran the workflow draws the roster, not the skeleton.
 *
 * The operator's report (2026-11-29, session 22444718-88a9-4e92-8136-814f2f449d9c): a
 * session with no workflow run at all drew 起点/规划/汇总/验收/终点, a step sentence
 * ("第 5 步，共 7 步"), the three acceptance frames and a 未通过 verdict — every one of them
 * invented. The only real thing in that session was a foreign child (the `subagent` tool),
 * which `src/external.ts` had translated into a standalone `external:` run.
 *
 * Two sides are pinned here, both against fixtures:
 *
 * 1. **No plugin run** (`bg-only-38-external-only-events.json`, shaped exactly like the rows
 *    `src/external.ts` writes): the page is a duty roster — one row per foreign child, the
 *    three states 在干/干完/没过, and a row opens onto its pictures and its child session.
 *    No skeleton hook, no step sentence, no acceptance frame, no verdict.
 * 2. **A plugin run** (`panel-fixes-37-real-events.json`, a real recorded stream that also
 *    carries four foreign rows): the seven cards, the step sentence and the three frames are
 *    unchanged — the roster may not take over a run the workflow really walked.
 */

const SOURCE = readFileSync(new URL('../src/client/index.js', import.meta.url), 'utf8')

type Element ={  type: unknown, props: Record<string, unknown>, children: unknown[] }

interface ProgressMember {
  seq: number
  label: string
  phase?: string
  title?: string
  childId: string
  order: number
  startedAt?: number
  endedAt?: number
  outcome?: string
  images?: Array<Record<string, unknown>>
}

interface ProgressRun {
  runId: string
  name: string
  anchorSeq: number
  members: ProgressMember[]
  details: unknown[]
  stopReason?: string
  plan?: unknown
}

interface PanelNode {
  id: string
  kind: string
  state: string
  current: boolean
}

interface PanelGraph {
  nodes: PanelNode[]
  checks: Array<{ key: string, state: string }>
}

type Translator = (key: string, params?: Record<string, unknown>) => string

interface Bundle {
  DSH_WORKFLOW_DICT: Record<string, unknown>
  DSH_WORKFLOW_INTERNALS:{  translator: (locale: string) => Translator }
  DSH_WORKFLOW_PROGRESS: {
    component: (props: Record<string, unknown>) => unknown
    css: string
    fold: (records: ReadonlyArray<Record<string, unknown>>) => ProgressRun[]
    selectActiveRun: (runs: ProgressRun[]) => ProgressRun | undefined
    derivePanelGraph: (run: ProgressRun, t?: Translator) => PanelGraph
  }
}

type Cells ={  index: number, cells: unknown[] }

let rendering: Cells | undefined

/** Load the bundle the way the host does: a stub loader and a stub React with real state. */
function loadBundle(): Bundle {
  let registration:{  id: string, factory: (require: (id: string) => unknown) => Bundle } | undefined
  const record = globalThis as unknown as{  window?:{  __ModuleLoader__?:{  load(spec: never): void } } | undefined }
  const previous = record.window
  record.window ={  __ModuleLoader__:{  load: (spec) =>{  registration = spec } } }
  try {
    new Function(SOURCE)()
  } finally {
    record.window = previous
  }
  expect(registration?.id).toBe('dsh-workflow')
  const react = {
    createElement: (type: unknown, props: Record<string, unknown> | null, ...children: unknown[]): unknown => {
      const element: Element ={  type, props: props ?? {}, children: children.flat(Infinity) as unknown[] }
      return typeof type === 'function' ? (type as (value: Record<string, unknown>) => unknown)(element.props) : element
    },
    useState: (initial: unknown) => {
      const cells = rendering
      const value = typeof initial === 'function' ? (initial as () => unknown)() : initial
      if (cells === undefined) return [value, () => {}]
      const at = cells.index++
      if (at >= cells.cells.length) cells.cells[at] = value
      return [cells.cells[at], (next: unknown) => {
        cells.cells[at] = typeof next === 'function' ? (next as (value: unknown) => unknown)(cells.cells[at]) : next
      }]
    },
    useEffect: () => {},
    useMemo: (factory: () => unknown) => factory(),
    useRef: (initial: unknown) => ({ current: initial === undefined ? null : initial }),
    useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot(),
  }
  return registration!.factory((id) => {
    if (id === 'react') return react
    throw new Error('the bundle must not require ' + id + ' at load time')
  })
}

/** Every element of a stub tree, depth first. */
function walk(node: unknown, out: Element[] = []): Element[] {
  if (node === null || node === undefined || typeof node !== 'object') return out
  if (Array.isArray(node)) {
    for (const child of node) walk(child, out)
    return out
  }
  const element = node as Element
  if ('type' in element && 'props' in element) {
    out.push(element)
    walk(element.children, out)
  }
  return out
}

/** Every string of a stub tree, in document order. */
function texts(node: unknown, out: string[] = []): string[] {
  if (typeof node === 'string') {
    out.push(node)
    return out
  }
  if (node === null || node === undefined || typeof node !== 'object') return out
  if (Array.isArray(node)) {
    for (const child of node) texts(child, out)
    return out
  }
  const element = node as Element
  if ('children' in element) texts(element.children, out)
  return out
}

/** The readable text of one element, joined for a single comparison. */
function textOf(node: unknown): string {
  return texts(node).join(' ').trim()
}

/** Every element carrying one data hook, in document order. */
function hooksOf(tree: unknown, name: string): Element[] {
  return walk(tree).filter((element) => Object.prototype.hasOwnProperty.call(element.props, name))
}

/** The first element carrying one data hook, or a failure that names the hook. */
function hookOf(tree: unknown, name: string): Element {
  const found = hooksOf(tree, name)[0]
  expect(found, 'no element carries ' + name).toBeDefined()
  return found!
}

/** One attribute as the DOM would spell it. */
function attr(element: Element, name: string): string | undefined {
  const value = element.props[name]
  if (value === undefined || value === null) return undefined
  return String(value)
}

const bundle = loadBundle()
const progress = bundle.DSH_WORKFLOW_PROGRESS
const zh = bundle.DSH_WORKFLOW_INTERNALS.translator('zh')

/** The page's own copy, without the scoped stylesheet. */
function pageTexts(page: unknown): string[] {
  return texts(page).filter((text) => text !== progress.css)
}

/** Fold one fixture file into the runs the tab receives. */
function runsOf(file: string): ProgressRun[] {
  const fixture = JSON.parse(readFileSync(new URL('./fixtures/' + file, import.meta.url), 'utf8')) as {
    events: Array<Record<string, unknown>>
  }
  return progress.fold(fixture.events)
}

/** Render one page against a fixed snapshot. */
function pageOf(runs: ProgressRun[], active: ProgressRun | undefined, extra: Record<string, unknown> = {}): unknown {
  const snapshot ={  runs, activeRun: active }
  return progress.component({
    t: zh,
    progressT: zh,
    useWorkflowProgress: (select: (value: unknown) => unknown) => select(snapshot),
    ...extra,
  })
}

/** Render one page with real hook cells, so a click is a real second render. */
function mountOf(runs: ProgressRun[], active: ProgressRun | undefined, extra: Record<string, unknown> ={ }) {
  const cells: unknown[] = []
  const snapshot ={  runs, activeRun: active }
  const props = {
    t: zh,
    progressT: zh,
    useWorkflowProgress: (select: (value: unknown) => unknown) => select(snapshot),
    ...extra,
  }
  return () => {
    const before = rendering
    const local: Cells ={  index: 0, cells }
    rendering = local
    try {
      return progress.component(props)
    } finally {
      rendering = before
    }
  }
}

/** The clock the roster prints for one recorded moment. */
function clockOf(ms: number): string {
  const date = new Date(ms)
  return date.getHours() + ':' + String(date.getMinutes()).padStart(2, '0')
}

const EXTERNAL_FIXTURE = 'bg-only-38-external-only-events.json'
const PLUGIN_FIXTURE = 'panel-fixes-37-real-events.json'

describe('the bridge owns the run id the roster reads', () => {
  it('pins the prefix to the module constant that writes it', () => {
    expect(EXTERNAL_RUN_PREFIX).toBe('external:')
    const runs = runsOf(EXTERNAL_FIXTURE)
    expect(runs.map((run) => run.runId.startsWith(EXTERNAL_RUN_PREFIX))).toEqual([true, true, true])
  })

  it('draws the roster for an external run and the figure for an engine run', () => {
    const member: ProgressMember = {
      seq: 1_000_000,
      label: '外部子代理',
      phase: '外部子代理',
      childId: 'child-a',
      order: 0,
      startedAt: 1,
      outcome: 'completed',
    }
    const external: ProgressRun = {
      runId: EXTERNAL_RUN_PREFIX + 'child-a',
      name: '外部子代理',
      anchorSeq: 1,
      members: [member],
      details: [],
      stopReason: 'completed',
    }
    expect(hooksOf(pageOf([external], external), 'data-gw-progress-roster')).toHaveLength(1)
    expect(hooksOf(pageOf([external], external), 'data-gw-progress-pnode')).toHaveLength(0)

    const engine: ProgressRun ={  ...external, runId: 'r-1' }
    expect(hooksOf(pageOf([engine], engine), 'data-gw-progress-roster')).toHaveLength(0)
    expect(hooksOf(pageOf([engine], engine), 'data-gw-progress-pnode').length).toBeGreaterThan(0)
  })
})

describe('没跑插件的会话：只画值班表（真实形状 fixture）', () => {
  const runs = runsOf(EXTERNAL_FIXTURE)
  const active = progress.selectActiveRun(runs)

  it('folds three standalone runs, one foreign child each', () => {
    expect(runs.map((run) => run.runId)).toEqual([
      'external:af937915-253b-43d0-b135-38f9bafaab51',
      'external:5088f5dd-117c-4fa3-a921-8c7130f5b8bc',
      'external:96661020-37f3-4abf-a49a-848c10693f09',
    ])
    expect(runs.map((run) => run.members.map((row) => [row.label, row.outcome]))).toEqual([
      [['外部子代理', 'completed']],
      [['外部子代理', 'failed']],
      [['外部子代理', undefined]],
    ])
    expect(active?.runId).toBe('external:96661020-37f3-4abf-a49a-848c10693f09')
  })

  it('draws one row per foreign child, in the three states only', () => {
    const page = pageOf(runs, active)
    const rows = hooksOf(page, 'data-gw-progress-duty-row')
    expect(rows.map((row) => [
      attr(row, 'data-state'),
      textOf(hookOf(row, 'data-gw-progress-duty-state')),
    ])).toEqual([
      ['done', '干完'],
      ['failed', '没过'],
      ['doing', '在干'],
    ])
    // The row itself says its state and nothing else — no verdict, no step number.
    expect(rows).toHaveLength(3)
    expect(hookOf(page, 'data-gw-progress-roster-title').children.join('')).toBe('值班表')
  })

  it('prints exactly the roster, word for word', () => {
    const page = pageOf(runs, active)
    const times = runs.map((run) => clockOf(run.members[0]!.startedAt!))
    expect(pageTexts(page)).toEqual([
      '值班表',
      '未命名任务', '外部子代理', times[0], '干完',
      '未命名任务', '外部子代理', times[1], '没过',
      '未命名任务', '外部子代理', times[2], '在干',
    ])
  })


  it('shows a real task title first and keeps the external-child type secondary', () => {
    const titledRuns = runs.map((run, index) => index === 1
      ? { ...run, members: run.members.map((member) => ({ ...member, title: '修复登录接口' })) }
      : run)
    const page = pageOf(titledRuns, progress.selectActiveRun(titledRuns))
    const titles = hooksOf(page, 'data-gw-progress-duty-title')
    const kinds = hooksOf(page, 'data-gw-progress-duty-kind')
    expect(titles.map(textOf)).toContain('修复登录接口')
    expect(kinds.map(textOf)).toEqual(['外部子代理', '外部子代理', '外部子代理'])
    expect(hooksOf(page, 'data-gw-progress-pnode')).toHaveLength(0)
  })

  it('draws no workflow skeleton: no card, no step sentence, no frames, no verdict', () => {
    const page = pageOf(runs, active)
    for (const hook of [
      'data-gw-progress-pnode',
      'data-gw-progress-graph',
      'data-gw-progress-figure',
      'data-gw-progress-line',
      'data-gw-progress-count',
      'data-gw-progress-accept-grid',
      'data-gw-progress-stuck',
      'data-gw-progress-chip',
      'data-gw-progress-dock',
      'data-gw-progress-bar',
    ]) {
      expect(hooksOf(page, hook), hook).toHaveLength(0)
    }
    const words = pageTexts(page).join(' ')
    for (const invented of ['起点', '规划', '汇总', '验收', '终点', '第 1 步', '第 2 步', '图上', '未通过', '卡在']) {
      expect(words.includes(invented), invented).toBe(false)
    }
  })

  it('opens a row onto its pictures and its own session', () => {
    const opened: string[] = []
    const view = mountOf(runs, active, {
      imageUrl: (image:{  attachmentId: string }) => 'blob:' + image.attachmentId,
      canOpen: () => true,
      openChild: (childId: string) =>{  opened.push(childId) },
    })
    const first = hookOf(view(), 'data-gw-progress-duty-open')
    expect(attr(first, 'aria-expanded')).toBe('false')
    ;(first.props['onClick'] as () => void)()
    const page = view()
    expect(hooksOf(page, 'data-gw-progress-duty-detail')).toHaveLength(1)
    const image = hookOf(page, 'data-gw-progress-image')
    expect(attr(image, 'data-state')).toBe('ready')
    const pill = hookOf(page, 'data-gw-progress-open')
    expect(attr(pill, 'data-gw-progress-open')).toBe('af937915-253b-43d0-b135-38f9bafaab51')
    ;(pill.props['onClick'] as () => void)()
    expect(opened).toEqual(['af937915-253b-43d0-b135-38f9bafaab51'])
  })
})

describe('插件跑过的会话：完整流程一字不变（真实样本 fixture）', () => {
  const runs = runsOf(PLUGIN_FIXTURE)
  const active = progress.selectActiveRun(runs)

  it('still folds the recorded run with its four foreign rows', () => {
    expect(runs).toHaveLength(1)
    expect(runs[0]!.runId).toBe('82d5806a-7820-45c7-8242-83acef691440')
    expect(runs[0]!.members).toHaveLength(8)
    expect(hooksOf(pageOf(runs, active), 'data-gw-progress-roster')).toHaveLength(0)
  })

  it('draws the seven cards, the step sentence and the three frames', () => {
    const page = pageOf(runs, active)
    expect(hooksOf(page, 'data-gw-progress-pnode').map((node) => [
      attr(node, 'data-gw-progress-pnode'),
      attr(node, 'data-kind'),
      attr(node, 'data-state'),
      attr(node, 'data-current'),
    ])).toEqual([
      ['start', 'start', 'done', 'false'],
      ['plan', 'plan', 'done', 'false'],
      ['t1', 'task', 'done', 'false'],
      ['t2', 'task', 'doing', 'true'],
      ['sum', 'summarize', 'pending', 'false'],
      ['accept', 'accept', 'pending', 'false'],
      ['end', 'end', 'pending', 'false'],
    ])
    expect(textOf(hookOf(page, 'data-gw-progress-line'))).toBe('第 3 步，共 7 步（7 层流程） · 还剩约 1 分 30 秒')
    expect(textOf(hookOf(page, 'data-gw-progress-count'))).toBe('图上 2 个任务')
    expect(hooksOf(page, 'data-gw-progress-accept-grid').map((check) => [
      attr(check, 'data-gw-progress-accept-grid'),
      attr(check, 'data-state'),
    ])).toEqual([
      ['ledger', 'done'],
      ['isolated', 'pending'],
      ['human', 'pending'],
    ])
  })
})
