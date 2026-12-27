import{ readFileSync } from 'node:fs'
import{ describe, expect, it } from 'vitest'


const SOURCE = readFileSync(new URL('../src/client/index.js', import.meta.url), 'utf8')

type Element ={ type: unknown, props: Record<string, unknown>, children: unknown[] }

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

interface ProgressRun {
  runId: string
  name: string
  anchorSeq: number
  members: ProgressMember[]
  details: unknown[]
}

type Translator = (key: string, params?: Record<string, unknown>) => string

interface Bundle {
  DSH_WORKFLOW_DICT: Record<string, unknown>
  DSH_WORKFLOW_INTERNALS:{ translator: (locale: string) => Translator }
  DSH_WORKFLOW_PROGRESS: {
    component: (props: Record<string, unknown>) => unknown
    css: string
  }
}

type ScrollRequest ={ method: string, options: unknown }

const scrollRequests: ScrollRequest[] = []

type Cells ={ index: number, cells: unknown[], deps: Array<unknown[] | undefined>, effects: Array<() => void> }

let rendering: Cells | undefined

function loadBundle(): Bundle {
  let registration:{ id: string, factory: (require: (id: string) => unknown) => Bundle } | undefined
  const record = globalThis as unknown as{ window?:{ __ModuleLoader__?:{ load(spec: never): void } } | undefined }
  const previous = record.window
  record.window ={ __ModuleLoader__:{ load: (spec) =>{ registration = spec } } }
  try {
    new Function(SOURCE)()
  } finally {
    record.window = previous
  }
  expect(registration?.id).toBe('dsh-workflow')
  const react = {
    createElement: (type: unknown, props: Record<string, unknown> | null, ...children: unknown[]): unknown => {
      const element ={ type, props: props ?? {}, children: children.flat(Infinity) as unknown[] } as Element & {
        scrollIntoView: (options: unknown) => void
        scrollTo: (options: unknown) => void
        getBoundingClientRect: () =>{ top: number, left: number, width: number, height: number, bottom: number, right: number }
      }
      element.scrollIntoView = (options: unknown) => { scrollRequests.push({ method: 'scrollIntoView', options }) }
      element.scrollTo = (options: unknown) => { scrollRequests.push({ method: 'scrollTo', options }) }
      element.getBoundingClientRect = () => ({ top: 0, left: 0, width: 0, height: 0, bottom: 0, right: 0 })
      const ref = element.props.ref
      if (ref !== null && ref !== undefined && typeof ref === 'object') (ref as{ current: unknown }).current = element
      if (typeof type === 'function') {
        const store: Cells ={ index: 0, cells: [], deps: [], effects: [] }
        const previousCells = rendering
        rendering = store
        try {
          const tree = (type as (value: Record<string, unknown>) => unknown)(element.props)
          for (const effect of store.effects) effect()
          return tree
        } finally {
          rendering = previousCells
        }
      }
      return element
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
    useEffect: (effect: () => void, deps?: Array<unknown>) => {
      const cells = rendering
      if (cells === undefined) return
      const at = cells.index++
      const previous = cells.deps[at]
      cells.deps[at] = deps
      const changed = deps === undefined || previous === undefined ||
        deps.length !== previous.length || deps.some((value, index) => value !== previous[index])
      if (changed) cells.effects.push(effect)
    },
    useMemo: (factory: () => unknown) => factory(),
    useRef: (initial: unknown) => {
      const cells = rendering
      if (cells === undefined) return{  current: initial === undefined ? null : initial }
      const at = cells.index++
      if (at >= cells.cells.length) cells.cells[at] ={  current: initial === undefined ? null : initial }
      return cells.cells[at]
    },
    useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot(),
  }
  return registration!.factory((id) => {
    if (id === 'react') return react
    throw new Error('the bundle must not require ' + id + ' at load time')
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

function hooksOf(tree: unknown, name: string): Element[] {
  return walk(tree).filter((element) => Object.prototype.hasOwnProperty.call(element.props, name))
}

function hookOf(tree: unknown, name: string): Element {
  const found = hooksOf(tree, name)[0]
  expect(found, 'no element carries ' + name).toBeDefined()
  return found!
}

const bundle = loadBundle()
const progress = bundle.DSH_WORKFLOW_PROGRESS
const zh = bundle.DSH_WORKFLOW_INTERNALS.translator('zh')

const BASE = Date.parse('2026-11-29T08:00:00+08:00')

function member(seq: number, label: string, phase: string, outcome?: string): ProgressMember {
  return {
    seq,
    label,
    phase,
    childId: 'child-' + seq,
    order: seq - 1,
    startedAt: BASE + seq * 60_000,
    endedAt: BASE + seq * 60_000 + 20_000,
    ...outcome === undefined ? {} :{ outcome },
  }
}

function runningRun(): ProgressRun {
  return {
    runId: 'r-no-jump',
    name: '任务团队 · 两个任务',
    anchorSeq: 1,
    details: [],
    members: [
      member(1, '规划助手', '规划', 'completed'),
      member(2, '执行', '任务 1 · 建表', 'failed'),
      member(3, '执行', '任务 1 · 建表', 'completed'),
      member(4, '执行', '任务 2 · 写文档'),
    ],
  }
}

function mount(run: ProgressRun) {
  const cells: unknown[] = []
  const deps: Array<unknown[] | undefined> = []
  const snapshot ={ runs: [run], activeRun: run }
  const props = {
    t: zh,
    progressT: zh,
    useWorkflowProgress: (select: (value: unknown) => unknown) => select(snapshot),
  }
  return () => {
    const store: Cells ={ index: 0, cells, deps, effects: [] }
    const previous = rendering
    rendering = store
    let tree: unknown
    try {
      tree = progress.component(props)
    } finally {
      rendering = previous
    }
    for (const effect of store.effects) effect()
    return tree
  }
}

function clickNode(render: () => unknown, id: string): unknown {
  const page = render()
  const button = walk(page).find((element) => String(element.props['data-gw-progress-pnode-open']) === id)
  expect(button, 'the page drew no clickable node ' + id).toBeDefined()
  const onClick = button!.props.onClick
  expect(typeof onClick, 'node ' + id + ' has no click handler').toBe('function')
  ;(onClick as (event: unknown) => void)({ target: null, currentTarget: null })
  return render()
}

describe('点节点不跳顶: opening a node never scrolls the page', () => {
  it('carries no programmatic scroll in the shipped bundle at all', () => {
    expect(SOURCE).not.toContain('scrollIntoView')
    expect(SOURCE).not.toContain('scrollTop')
    expect(SOURCE).not.toContain('scrollTo(')
  })

  it('opens a task without issuing any scroll request, and draws the sheet with no inline height', () => {
    scrollRequests.length = 0
    const render = mount(runningRun())
    expect(hooksOf(render(), 'data-gw-progress-sheet')).toHaveLength(0)
    expect(scrollRequests, 'the first paint must not scroll').toHaveLength(0)

    const opened = clickNode(render, 't1')
    const sheets = hooksOf(opened, 'data-gw-progress-sheet')
    expect(sheets, 'the task calls open in the sheet under the figure').toHaveLength(1)
    expect(sheets[0]!.props.style, 'the sheet must carry no inline height').toBeUndefined()
    expect(scrollRequests, 'opening a node must not ask the browser to scroll').toHaveLength(0)
  })

  it('opens 规划 without issuing any scroll request either', () => {
    scrollRequests.length = 0
    const render = mount(runningRun())
    render()
    const opened = clickNode(render, 'plan')
    expect(hookOf(opened, 'data-gw-progress-sheet')).toBeDefined()
    expect(hooksOf(opened, 'data-gw-progress-sheet-tasks').length).toBeGreaterThan(0)
    expect(scrollRequests, 'opening the plan must not ask the browser to scroll').toHaveLength(0)
  })
})
