import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'


const SOURCE = readFileSync(new URL('../src/client/index.js', import.meta.url), 'utf8')

type Dict = Record<string, string>

type Element = { type: unknown, props: Record<string, unknown>, children: unknown[] }

interface ProgressMember {
  seq: number
  label: string
  phase?: string
  childId: string
  order: number
  startedAt?: number
  endedAt?: number
  outcome?: string
}

interface ProgressGuardianFinding {
  seq: number
  label: string
  signal: 'timeout' | 'heartbeat-loss'
  action: 'rescue' | 'observe' | 'cancel-run'
  reason: string
  atMs?: number
}

interface ProgressRun {
  runId: string
  name: string
  anchorSeq: number
  members: ProgressMember[]
  stopReason?: string
  guardian?: {
    started: boolean
    armed: boolean
    budgetMs: number
    ended: boolean
    cancelled: boolean
    findings: ProgressGuardianFinding[]
  }
}

type Translator = (key: string, params?: Record<string, unknown>) => string

interface Bundle {
  DSH_WORKFLOW_DICT: Record<string, Dict>
  DSH_WORKFLOW_PANEL: { DICT: Record<string, Dict> }
  DSH_WORKFLOW_PROGRESS: { component: (props: Record<string, unknown>) => unknown }
  DSH_WORKFLOW_INTERNALS: { translator: (locale: string) => Translator }
}

let rendering: { index: number, cells: unknown[] } | undefined

function loadBundle(stateful = false): Bundle {
  let registration: { id: string, factory: (require: (id: string) => unknown) => Bundle } | undefined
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
    createElement: (type: unknown, props: Record<string, unknown> | null, ...children: unknown[]): unknown => {
      const element: Element = { type, props: props ?? {}, children: children.flat(Infinity) as unknown[] }
      return typeof type === 'function' ? (type as (value: Record<string, unknown>) => unknown)(element.props) : element
    },
    useState: (initial: unknown) => {
      const value = typeof initial === 'function' ? (initial as () => unknown)() : initial
      if (!stateful || rendering === undefined) return [value, () => {}]
      const cells = rendering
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
    throw new Error(`the bundle must not require ${id} at load time`)
  })
}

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

function visible(node: unknown, out: string[] = []): string[] {
  if (typeof node === 'string') {
    if (node.trim() !== '') out.push(node)
    return out
  }
  if (node === null || node === undefined || typeof node !== 'object') return out
  if (Array.isArray(node)) {
    for (const child of node) visible(child, out)
    return out
  }
  const element = node as Element
  if ('children' in element) visible(element.children, out)
  return out
}

const SPOKEN = ['title', 'aria-label', 'aria-description', 'alt', 'placeholder'] as const

function spoken(node: unknown, out: string[] = []): string[] {
  for (const element of walk(node)) {
    for (const attribute of SPOKEN) {
      const value = element.props[attribute]
      if (typeof value === 'string' && value.trim() !== '') out.push(value)
    }
  }
  return out
}

const FAMILY: ReadonlyArray<{ form: string, pattern: RegExp }> = [
  {
    form: 'an earlier change makes later content change',
    pattern: /(?:结果|进度|计划|前面|上面)[^。；\n]{0,16}(?:一变|变了|改动|变化)[^。；\n]{0,20}(?:后面|之后|随后|跟着|随之)[^。；\n]{0,20}(?:变|改|动)/,
  },
  {
    form: 'what follows may move with it',
    pattern: /(?:后面|之后|随后|后续)[^。；\n]{0,12}(?:跟着|随之|可能)(?:会)?(?:变|改|动|更新)/,
  },
  {
    form: 'a hedged future change',
    pattern: /(?:可能|或许|也许|或将)[^。；\n]{0,8}(?:调整|变化|改动|更新|变动)/,
  },
  {
    form: 'a shortened form',
    pattern: /(?:以后|将来|后续|之后)(?:还)?或有(?:变化|调整|改动)/,
  },
  {
    form: 'a softened disclaimer standing in for it',
    pattern: /(?:以最新|以最终|以最后一版)[^。；\n]{0,6}为准|仅供参考|可能随(?:进度|计划)更新/,
  },
  {
    form: 'an update announcement',
    pattern: /已更新|更新完成|旧\s*(?:→|->|至)\s*新/,
  },
  {
    form: 'the English equivalents',
    pattern: /(?:may|might|could|will)\s+(?:still\s+)?(?:change|vary|adjust|update|differ)|subject to change|for reference only|final results? (?:may|might) differ/,
  },
  {
    form: 'a count glossed as a verdict',
    pattern: /(?:不是|并不代表|不等于|不代表)[^。；\n]{0,10}(?:任务通过|通过率|通过数)|not a task verdict|isn['’]?t a task verdict/iu,
  },
  {
    form: 'a gap narrated as missing evidence',
    pattern: /事件中没有报告|not reported in the events/iu,
  },
  {
    form: 'a derived state explained instead of shown',
    pattern: /状态是推导出来的|推导出来的，不是事件里写的|按阻塞显示|the state is derived|shown as blocked/iu,
  },
  {
    form: 'the retired count line',
    pattern: /还剩\s*\d+\s*步|\d+\s*步\s*(?:未走|没走|待走)|steps? (?:are )?left|remaining steps/iu,
  },
  {
    form: 'a placeholder standing in for a value',
    pattern: /待补充|待填|待定|未知数据|加载中|正在加载|undefined|N\/A|\bTBD\b|\bTODO\b|\bXX+\b|\.\.\.$/u,
  },
]

function forms(text: string): string[] {
  return FAMILY.filter((entry) => entry.pattern.test(text)).map((entry) => entry.form)
}

function words(node: unknown): string[] {
  return visible(node).filter((text) => /[\p{Script=Han}]|[A-Za-z]{2}/u.test(text))
}

function addedText(next: readonly string[], previous: readonly string[]): string[] {
  const rest = [...previous]
  return next.filter((text) => {
    const at = rest.indexOf(text)
    if (at === -1) return true
    rest.splice(at, 1)
    return false
  })
}

function member(seq: number, phase: string, outcome: string, label = '执行'): ProgressMember {
  return { seq, label, phase, childId: `c${seq}`, order: seq - 1, startedAt: 1_000 * seq, endedAt: 1_000 * seq + 500, outcome }
}

function runOf(members: ProgressMember[], stopReason?: string, guardian?: ProgressRun['guardian']): ProgressRun {
  return {
    runId: 'r-hint',
    name: '任务团队',
    anchorSeq: 1,
    members,
    ...stopReason === undefined ? {} : { stopReason },
    ...guardian === undefined ? {} : { guardian },
  }
}

describe('progress page: the change explanation stays deleted', () => {
  const bundle = loadBundle()
  const stateful = loadBundle(true)
  const t = bundle.DSH_WORKFLOW_INTERNALS.translator('zh')

  function page(run: ProgressRun | undefined): unknown {
    const snapshot = run === undefined ? { runs: [], activeRun: undefined } : { runs: [run], activeRun: run }
    return bundle.DSH_WORKFLOW_PROGRESS.component({
      t,
      progressT: t,
      useWorkflowProgress: (select: (value: unknown) => unknown) => select(snapshot),
    })
  }

  function clickablePage(run: ProgressRun): () => unknown {
    const cells: unknown[] = []
    const props = {
      t,
      progressT: t,
      useWorkflowProgress: (select: (value: unknown) => unknown) => select({ runs: [run], activeRun: run }),
    }
    return () => {
      const before = rendering
      const local = { index: 0, cells }
      rendering = local
      try {
        return stateful.DSH_WORKFLOW_PROGRESS.component(props)
      } finally {
        rendering = before
      }
    }
  }

  function openedPage(run: ProgressRun): unknown {
    const render = clickablePage(run)
    let page = render()
    for (;;) {
      const closed = walk(page).filter((element) =>
        element.type === 'button'
        && element.props['data-gw-progress-pnode-open'] !== undefined
        && element.props['aria-expanded'] !== true)
      if (closed.length === 0) break
      ;(closed[0]!.props['onClick'] as () => void)()
      page = render()
    }
    return page
  }

  function guardedRun(): ProgressRun {
    return runOf([
      member(1, '规划', 'completed', '规划助手'),
      member(2, '任务 1 · 搭建', 'completed'),
      member(3, '任务 1 · 搭建', 'completed', '检查'),
    ], 'completed', {
      started: true,
      armed: true,
      budgetMs: 240_000,
      ended: true,
      cancelled: false,
      findings: [{ seq: 2, label: '执行 · 任务 1 · 搭建', signal: 'timeout', action: 'rescue', reason: '子任务心跳停了', atMs: 60_000 }],
    })
  }

  it('can catch the copy it bans, and lets the panel’s own sentence through', () => {
    expect(forms('还剩 1 步 / 共 2 步')).toContain('the retired count line')
    expect(forms('2 steps left / 6 total')).toContain('the retired count line')
    expect(forms('3 步未走')).toContain('the retired count line')
    expect(forms('待补充')).toContain('a placeholder standing in for a value')
    expect(forms('加载中…')).toContain('a placeholder standing in for a value')
    expect(forms('第 3 步，共 4 步')).toEqual([])
    expect(forms('第 3 步，共 4 步 · 还剩约 20 秒')).toEqual([])
    expect(forms('暂无处置记录')).toEqual([])
  })

  it('ships no copy in either language that promises a later repaint', () => {
    const tables: Array<{ table: string, dict: Dict }> = [
      { table: 'DSH_WORKFLOW_DICT.zh', dict: bundle.DSH_WORKFLOW_DICT['zh']! },
      { table: 'DSH_WORKFLOW_DICT.en', dict: bundle.DSH_WORKFLOW_DICT['en']! },
      { table: 'DSH_WORKFLOW_PANEL.DICT.zh', dict: bundle.DSH_WORKFLOW_PANEL.DICT['zh']! },
      { table: 'DSH_WORKFLOW_PANEL.DICT.en', dict: bundle.DSH_WORKFLOW_PANEL.DICT['en']! },
    ]
    const offenders: string[] = []
    for (const { table, dict } of tables) {
      for (const [key, value] of Object.entries(dict)) {
        const matched = forms(value)
        if (matched.length > 0) offenders.push(`${table} ${key}: ${matched.join(', ')} → ${value}`)
      }
    }
    expect(offenders).toEqual([])
  })

  it('leaves nothing on the page, in a tooltip, or in a reader label', () => {
    const trees = [
      page(runOf([member(1, '任务 1 · 搭建', 'completed'), member(2, '任务 2 · 收尾', 'completed')], 'completed')),
      page(runOf([member(1, '任务 1 · 搭建', 'completed'), member(2, '任务 2 · 收尾', '')])),
      page(runOf([member(1, '任务 1 · 搭建', 'failed'), member(2, '任务 2 · 收尾', 'completed', '检查')])),
      openedPage(guardedRun()),
    ]
    for (const tree of trees) {
      const families = [...visible(tree), ...spoken(tree)].map((text) => ({ text, matched: forms(text) }))
        .filter((entry) => entry.matched.length > 0)
      expect(families).toEqual([])
    }
  })

  it('adds no copy when the plan changes: the figure redraws, the words stay', () => {
    const before = page(runOf([member(1, '任务 1 · 搭建', 'completed', '规划助手'), member(2, '任务 2 · 收尾', 'completed', '规划助手')], 'completed'))
    const after = page(runOf([member(1, '任务 1 · 收尾', 'completed', '规划助手'), member(2, '任务 2 · 搭建', 'completed', '规划助手')], 'completed'))
    expect(visible(after)).toEqual(visible(before))
    const openedBefore = openedPage(runOf([member(1, '任务 1 · 搭建', 'completed', '规划助手'), member(2, '任务 2 · 收尾', 'completed', '规划助手')], 'completed'))
    const openedAfter = openedPage(runOf([member(1, '任务 1 · 收尾', 'completed', '规划助手'), member(2, '任务 2 · 搭建', 'completed', '规划助手')], 'completed'))
    expect(addedText(visible(openedAfter), visible(openedBefore)).sort())
      .toEqual(['任务 1 · 收尾', '任务 2 · 搭建'].sort())
    expect([...visible(openedAfter), ...spoken(openedAfter)].filter((text) => forms(text).length > 0)).toEqual([])
  })

  it('deletes it instead of hiding it: no drawn string sits behind a hidden rule', () => {
    const tree = openedPage(guardedRun())
    const hidden = walk(tree).filter((element) => {
      const style = element.props['style'] as Record<string, unknown> | undefined
      if (style === undefined || style === null) return false
      const veiled = style['display'] === 'none' || style['visibility'] === 'hidden' || style['opacity'] === 0 || style['opacity'] === '0'
      return veiled && words(element).length > 0
    })
    expect(hidden).toEqual([])
    const muzzled = walk(tree)
      .filter((element) => element.props['aria-hidden'] === 'true' && words(element).length > 0)
    expect(muzzled).toEqual([])
  })

  it('keeps the empty page and a not-yet-reached node free of it', () => {
    const trees = [
      page(undefined),
      page(runOf([{ seq: 1, label: '执行', phase: '任务 1 · 搭建', childId: 'c1', order: 0 }])),
      page(runOf([])),
    ]
    for (const tree of trees) {
      expect([...visible(tree), ...spoken(tree)].filter((text) => forms(text).length > 0)).toEqual([])
    }
  })

  it('reserves no key for it: change-note copy has no home in the table', () => {
    const reserved = Object.keys(bundle.DSH_WORKFLOW_DICT['zh']!)
      .filter((key) => key.startsWith('progress.'))
      .filter((key) => /(?:change|update|replan|drift)/i.test(key))
    expect(reserved).toEqual([])
    const blank = Object.entries(bundle.DSH_WORKFLOW_DICT['zh']!)
      .filter(([key]) => key.startsWith('progress.'))
      .filter(([, value]) => value.trim() === '')
      .map(([key]) => key)
    expect(blank).toEqual([])
  })

  it('keeps the row control’s one word free of every form', () => {
    for (const locale of ['zh', 'en']) {
      const dict = bundle.DSH_WORKFLOW_DICT[locale]!
      const value = dict['progress.task.detail']
      expect(value, `${locale} progress.task.detail is missing`).toBeTypeOf('string')
      expect(value!.trim(), `${locale} progress.task.detail is blank`).not.toBe('')
      expect(forms(value!), `${locale} progress.task.detail → ${value}`).toEqual([])
    }
    const offenders: string[] = []
    for (const locale of ['zh', 'en']) {
      for (const [key, value] of Object.entries(bundle.DSH_WORKFLOW_DICT[locale]!)) {
        if (!key.startsWith('progress.')) continue
        const matched = forms(value)
        if (matched.length > 0) offenders.push(`${locale} ${key}: ${matched.join(', ')} → ${value}`)
      }
    }
    expect(offenders).toEqual([])
  })
})
