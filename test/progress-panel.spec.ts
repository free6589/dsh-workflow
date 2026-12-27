import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { EXTERNAL_SEQ_BASE } from '../src/external.js'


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

interface ProgressRun {
  runId: string
  name: string
  anchorSeq: number
  members: ProgressMember[]
  details: unknown[]
  stopReason?: string
  summaryFinalDraft?: number
  summaryRejected?: { drafts: number, stage: string, reason: string }
  violations?: Array<{ childId: string, label: string, atMs?: number }>
  guardian?: {
    started: boolean
    armed: boolean
    budgetMs: number
    ended: boolean
    cancelled: boolean
    findings: Array<{ seq: number, label: string, signal: string, action: string, reason: string, atMs?: number }>
  }
}

type Translator = (key: string, params?: Record<string, unknown>) => string

interface PanelLight { key: string, state: string }

interface PanelSubtask { taskId: string, taskNumber?: number, seq: number, leg?: string, attempt: number }

interface PanelNode {
  id: string
  kind: string
  level: number
  label: string
  state: string
  current: boolean
  calls: ProgressMember[]
  openable: boolean
  steps?: PanelLight[]
  checks?: PanelLight[]
  rejected?: { drafts: number, stage: string, reason: string }
  subtask?: PanelSubtask
}

interface PanelGraph {
  state: string
  mermaid: string
  nodes: PanelNode[]
  edges: Array<{ from: string, to: string, kind: string }>
  checks: PanelLight[]
  headline: { at: number, total: number, remaining?: number, eta?: { ms: number, basis: number } }
  at: number
  total: number
  remaining: number
  final?: { draft: number, seq: number }
  stuck?: { nodeId: string, at: number, kind: string, drafts?: number }
}

interface ParsedNode { id: string, label: string, shape: string }

interface Parsed {
  direction: string
  nodes: ParsedNode[]
  edges: Array<{ from: string, to: string }>
}

interface Box { id: string, x: number, y: number, w: number, h: number, column: number }

interface Layout {
  width: number
  height: number
  nodes: Box[]
  edges: Array<{ from: string, to: string, d: string }>
}

interface Bundle {
  DSH_WORKFLOW_DICT: Record<string, Dict>
  DSH_WORKFLOW_INTERNALS: { translator: (locale: string) => Translator }
  DSH_WORKFLOW_PROGRESS: {
    component: (props: Record<string, unknown>) => unknown
    css: string
    fold: (records: ReadonlyArray<Record<string, unknown>>) => ProgressRun[]
    mount: (ctx: Record<string, unknown>, services: Record<string, unknown>, i18n: Record<string, unknown>, status: Record<string, unknown>, fail: (stage: string, error: unknown) => void) => unknown
    derivePanelGraph: (run: ProgressRun, t?: Translator) => PanelGraph
    parsePanelMermaid: (text: string) => Parsed
    layoutPanelGraph: (parsed: Parsed, sizes: Record<string, { w: number, h: number }>, availableWidth: number, floors: Map<string, number>) => Layout
  }
}

type Cells = { index: number, cells: unknown[] }

let rendering: Cells | undefined

function loadBundle(): Bundle {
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

function textOf(node: unknown): string {
  return texts(node).join(' ').trim()
}

function hooksOf(tree: unknown, name: string): Element[] {
  return walk(tree).filter((element) => Object.prototype.hasOwnProperty.call(element.props, name))
}

function hookOf(tree: unknown, name: string): Element {
  const found = hooksOf(tree, name)[0]
  expect(found, `no element carries ${name}`).toBeDefined()
  return found!
}

function classesOf(element: Element): string[] {
  const value = element.props['className']
  return typeof value === 'string' ? value.split(/\s+/).filter((token) => token !== '') : []
}

function attr(element: Element, name: string): string | undefined {
  const value = element.props[name]
  if (value === undefined || value === null) return undefined
  return String(value)
}

function carriesHook(text: string, hook: string): boolean {
  return new RegExp(`${hook}(?![A-Za-z0-9_-])`).test(text)
}

function ruleWith(selector: string): string | undefined {
  return bundle.DSH_WORKFLOW_PROGRESS.css.split('\n').find((line) => {
    if (line.trim().startsWith('@')) return false
    const at = line.indexOf('{')
    if (at === -1) return false
    return line.slice(0, at).split(',').map((part) => part.trim()).includes(selector)
  })
}

function mediaBlock(query: string): string {
  const css = bundle.DSH_WORKFLOW_PROGRESS.css
  const at = css.indexOf(`@media (${query})`)
  return at === -1 ? '' : css.slice(at)
}

function styledClasses(): string[] {
  const tokens = new Set<string>()
  for (const line of bundle.DSH_WORKFLOW_PROGRESS.css.split('\n')) {
    if (!line.includes('{') || line.trim().startsWith('@')) continue
    const selector = line.slice(0, line.indexOf('{'))
    for (const match of selector.matchAll(/\.([A-Za-z0-9_-]+)/g)) tokens.add(match[1]!)
  }
  return [...tokens]
}

const bundle = loadBundle()
const progress = bundle.DSH_WORKFLOW_PROGRESS
const zh = bundle.DSH_WORKFLOW_INTERNALS.translator('zh')
const en = bundle.DSH_WORKFLOW_INTERNALS.translator('en')

const START_WIDTH = 720

const BASE = new Date(2026, 10, 25, 8, 2).getTime()

function member(seq: number, label: string, phase: string, outcome?: string, order = seq - 1): ProgressMember {
  return {
    seq,
    label,
    phase,
    childId: `child-${seq}`,
    order,
    startedAt: BASE + seq * 60_000,
    endedAt: BASE + seq * 60_000 + 20_000,
    ...outcome === undefined ? {} : { outcome },
  }
}

function runOf(name: string, members: ProgressMember[], extra: Record<string, unknown> = {}): ProgressRun {
  return { runId: `r-${name}`, name: `任务团队 · ${name}`, anchorSeq: 1, members, details: [], ...extra }
}

function waitingRun(): ProgressRun {
  return runOf('等你点头', [])
}

function runningRun(): ProgressRun {
  return runOf('两个任务', [
    member(1, '规划助手', '规划', 'completed'),
    member(2, '执行', '任务 1 · 建表', 'failed'),
    member(3, '执行', '任务 1 · 建表', 'completed'),
    member(4, '执行', '任务 2 · 写文档'),
  ])
}

function doneRun(): ProgressRun {
  return runOf('一个任务', [
    member(1, '规划助手', '规划', 'completed'),
    member(2, '执行', '任务 1 · 建表', 'completed'),
    member(3, '检查', '任务 1 · 建表', 'completed'),
    member(4, '汇总·第1稿', '汇总', 'completed'),
  ], { stopReason: 'completed', summaryFinalDraft: 1 })
}

function gatedRun(): ProgressRun {
  return runOf('真机没过', [
    member(1, '规划助手', '规划', 'completed'),
    member(2, '执行', '任务 1 · 建表', 'completed'),
    member(3, '检查', '任务 1 · 建表', 'completed'),
    member(4, '真机 soak', '真机 soak', 'failed'),
    member(5, '汇总·第1稿', '汇总', 'completed'),
  ], { stopReason: 'completed', summaryFinalDraft: 1 })
}

function failedRun(): ProgressRun {
  return runOf('没过', [
    member(1, '规划助手', '规划', 'completed'),
    member(2, '执行', '任务 1 · 建表', 'failed'),
    member(3, '执行（尝试 2）', '任务 1 · 建表', 'failed'),
  ], { stopReason: 'error' })
}

const REJECTED_REASON = 'the answer omits incomplete task b'

function rejectedRun(): ProgressRun {
  return runOf('全被退回', [
    member(1, '规划助手', '规划', 'completed'),
    member(2, '执行', '任务 1 · 建表', 'completed'),
    member(3, '检查', '任务 1 · 建表', 'completed'),
  ], { stopReason: 'completed', summaryRejected: { drafts: 2, stage: 'verify', reason: REJECTED_REASON } })
}

function cancelledRun(): ProgressRun {
  return runOf('取消', [
    member(1, '规划助手', '规划', 'completed'),
    member(2, '执行', '任务 1 · 建表', 'failed'),
  ], { stopReason: 'cancelled' })
}

function looseRun(): ProgressRun {
  return runOf('没有任务号', [
    member(1, '规划助手', '规划', 'completed'),
    member(2, '执行', '执行', 'completed'),
    member(3, '执行', '执行'),
  ])
}

const GUARDIAN = {
  started: true,
  armed: true,
  budgetMs: 300_000,
  ended: false,
  cancelled: false,
  findings: [{ seq: 3, label: '执行 3', signal: 'timeout', action: 'rescue', reason: 'the child went quiet', atMs: 2_000 }],
}

function guardedRun(): ProgressRun {
  return { ...runningRun(), guardian: GUARDIAN }
}

function clockOf(seq: number): string {
  const date = new Date(BASE + seq * 60_000)
  return `${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`
}

function pageOf(run: ProgressRun | undefined, extra: Record<string, unknown> = {}): unknown {
  const snapshot = run === undefined ? { runs: [], activeRun: undefined } : { runs: [run], activeRun: run }
  return progress.component({
    t: zh,
    progressT: zh,
    useWorkflowProgress: (select: (value: unknown) => unknown) => select(snapshot),
    ...extra,
  })
}

function mount(run: ProgressRun, extra: Record<string, unknown> = {}) {
  const cells: unknown[] = []
  const snapshot = { runs: [run], activeRun: run }
  const props = {
    t: zh,
    progressT: zh,
    useWorkflowProgress: (select: (value: unknown) => unknown) => select(snapshot),
    ...extra,
  }
  return () => {
    const before = rendering
    const local: Cells = { index: 0, cells }
    rendering = local
    try {
      return progress.component(props)
    } finally {
      rendering = before
    }
  }
}

function pageTexts(page: unknown): string[] {
  return texts(page).filter((text) => text !== progress.css)
}

function nodesOf(page: unknown): Element[] {
  return hooksOf(page, 'data-gw-progress-pnode')
}

function nodeIdsOf(page: unknown): string[] {
  return nodesOf(page).map((node) => attr(node, 'data-gw-progress-pnode')!)
}

function bodyOf(page: unknown, id: string): Element {
  const node = nodesOf(page).find((element) => attr(element, 'data-gw-progress-pnode') === id)
  expect(node, `the page drew no node ${id}`).toBeDefined()
  const body = walk(node!).find((element) => classesOf(element).includes('gw-progress-pnode-body'))
  expect(body, `node ${id} has no body`).toBeDefined()
  return body!
}

function clickNode(view: () => unknown, id: string): unknown {
  const body = bodyOf(view(), id)
  expect(body.type, `node ${id} is not a control`).toBe('button')
  ;(body.props['onClick'] as () => void)()
  return view()
}

function modelIdOf(id: string): string {
  return id === 'finish' ? 'end' : id
}

function floorsOf(graph: PanelGraph): Map<string, number> {
  const floors = new Map<string, number>()
  for (const node of graph.nodes) {
    if ((node.steps?.length ?? 0) > 0 || (node.checks?.length ?? 0) > 0) {
      floors.set(node.id, 56)
      continue
    }
    const shipped = graph.final === undefined ? undefined : graph.final.draft
    if (node.kind === 'summarize' && Number.isFinite(shipped) && shipped! > 0) floors.set(node.id, 48)
  }
  return floors
}

function layoutFor(run: ProgressRun, width = START_WIDTH): { graph: PanelGraph, parsed: Parsed, layout: Layout } {
  const graph = progress.derivePanelGraph(run, zh)
  const parsed = progress.parsePanelMermaid(graph.mermaid)
  return { graph, parsed, layout: progress.layoutPanelGraph(parsed, {}, width, floorsOf(graph)) }
}

type Segment = [[number, number], [number, number]]

function segmentsOf(d: string): Segment[] {
  const runs: Segment[] = []
  let pen: Segment[0] | undefined
  for (const token of d.match(/[MLQ][^MLQ]*/g) ?? []) {
    const parts = token.trim().split(/[\s,]+/)
    const numbers = parts.slice(1).map(Number)
    const target: Segment[0] = [numbers[numbers.length - 2]!, numbers[numbers.length - 1]!]
    if (parts[0] === 'L' && pen !== undefined) runs.push([pen, target])
    pen = target
  }
  return runs
}

function endsOf(d: string): [Segment[0], Segment[0]] {
  const numbers = (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number)
  const last = numbers.length - 2
  return [[numbers[0]!, numbers[1]!], [numbers[last]!, numbers[last + 1]!]]
}

function columnSpans(layout: Layout): Array<{ left: number, right: number }> {
  const spans = new Map<number, { left: number, right: number }>()
  for (const box of layout.nodes) {
    const span = spans.get(box.column) ?? { left: Infinity, right: -Infinity }
    span.left = Math.min(span.left, box.x)
    span.right = Math.max(span.right, box.x + box.w)
    spans.set(box.column, span)
  }
  return [...spans.keys()].sort((left, right) => left - right).map((at) => spans.get(at)!)
}

function columnGaps(layout: Layout): Array<{ left: number, right: number }> {
  const spans = columnSpans(layout)
  const gaps = []
  for (let index = 0; index + 1 < spans.length; index += 1) {
    gaps.push({ left: spans[index]!.right, right: spans[index + 1]!.left })
  }
  return gaps
}

describe('the page, top to bottom', () => {
  it('draws the header, the figure, the stuck line, the Guardian and the dock, in that order', () => {
    const page = pageOf(guardedRun())
    const order = walk(page)
    const at = (hook: string) => order.indexOf(hookOf(page, hook))
    expect(at('data-gw-progress-bar')).toBeGreaterThanOrEqual(0)
    expect(at('data-gw-progress-figure')).toBeGreaterThan(at('data-gw-progress-bar'))
    expect(at('data-gw-progress-graph')).toBeGreaterThan(at('data-gw-progress-figure'))
    expect(at('data-gw-progress-wires')).toBeGreaterThan(at('data-gw-progress-graph'))
    expect(at('data-gw-progress-pnodes')).toBeGreaterThan(at('data-gw-progress-wires'))
    expect(at('data-gw-progress-guardian')).toBeGreaterThan(at('data-gw-progress-bar'))
    expect(at('data-gw-progress-figure')).toBeGreaterThan(at('data-gw-progress-guardian'))
    expect(at('data-gw-progress-dock')).toBeGreaterThan(at('data-gw-progress-guardian'))
    expect(walk(hookOf(page, 'data-gw-progress-figure')).some((element) => element === hookOf(page, 'data-gw-progress-graph'))).toBe(true)
    expect(hooksOf(hookOf(page, 'data-gw-progress-graph'), 'data-gw-progress-guardian')).toHaveLength(0)
    expect(hooksOf(pageOf(runningRun()), 'data-gw-progress-guardian')).toHaveLength(0)
  })

  it('says the level the run is on and the measured remainder, and nothing else', () => {
    const running = hookOf(pageOf(runningRun()), 'data-gw-progress-line')
    expect(running.type).toBe('p')
    expect(classesOf(running)).toEqual(['gw-progress-line'])
    expect(textOf(running).startsWith(zh('progress.panel.step', { at: 4, total: 7 }))).toBe(true)
    expect(textOf(running)).toContain(zh('progress.panel.eta', { time: '' }).replace('', ''))
    expect(attr(running, 'title')).toBe(zh('progress.panel.etaBasisOne'))
    const waiting = hookOf(pageOf(waitingRun()), 'data-gw-progress-line')
    expect(textOf(waiting)).toBe(zh('progress.panel.step', { at: 1, total: 7 }))
    expect(attr(waiting, 'title')).toBeUndefined()
    const done = hookOf(pageOf(doneRun()), 'data-gw-progress-line')
    expect(textOf(done)).toBe(zh('progress.panel.step', { at: 7, total: 7 }))
    expect(attr(done, 'title')).toBeUndefined()
    expect(attr(hookOf(pageOf(runningRun()), 'data-gw-progress-chip'), 'data-state')).toBe('running')
    expect(textOf(hookOf(pageOf(doneRun()), 'data-gw-progress-chip'))).toBe('已完成')
    expect(textOf(hookOf(pageOf(waitingRun()), 'data-gw-progress-chip'))).toBe('等你点头')
    expect(textOf(hookOf(pageOf(failedRun()), 'data-gw-progress-chip'))).toBe('未通过')
    expect(textOf(hookOf(pageOf(cancelledRun()), 'data-gw-progress-chip'))).toBe('已取消')
  })

  it('carries no count line, no matrix, no lane and none of the retired drawings', () => {
    const retired = [
      'data-gw-progress-flow',
      'data-gw-progress-nodes',
      'data-gw-progress-node',
      'data-gw-progress-node-word',
      'data-gw-progress-node-ord',
      'data-gw-progress-node-toggle',
      'data-gw-progress-sub-toggle',
      'data-gw-progress-sub-calls',
      'data-gw-progress-sub',
      'data-gw-progress-subs',
      'data-gw-progress-col',
      'data-gw-progress-cols',
      'data-gw-progress-left',
      'data-gw-progress-branch-side',
      'data-gw-progress-attempt',
    ]
    const retiredClasses = [
      'gw-progress-flow',
      'gw-progress-nodes',
      'gw-progress-node',
      'gw-progress-node-word',
      'gw-progress-node-dot',
      'gw-progress-node-toggle',
      'gw-progress-cols',
      'gw-progress-col',
      'gw-progress-subs',
      'gw-progress-sub',
      'gw-progress-sub-calls',
      'gw-progress-sub-toggle',
      'gw-progress-left',
      'gw-progress-pnode-attempt',
      'gw-progress-pnode-retry',
      'gw-progress-pnode-dots',
    ]
    for (const run of [waitingRun(), runningRun(), doneRun(), failedRun(), rejectedRun()]) {
      const page = pageOf(run)
      for (const name of retired) {
        expect(hooksOf(page, name), name).toHaveLength(0)
        expect(carriesHook(SOURCE, name), `${name} is still shipped`).toBe(false)
      }
      for (const element of walk(page)) {
        for (const token of classesOf(element)) {
          expect(retiredClasses.includes(token), token).toBe(false)
          expect(token.includes('gw-progress-task'), token).toBe(false)
        }
      }
    }
    expect(carriesHook('{"data-gw-progress-left": 1}', 'data-gw-progress-left')).toBe(true)
    expect(carriesHook(SOURCE, 'data-gw-progress-node-calls')).toBe(true)
    expect(carriesHook('{"data-gw-progress-node-calls": 1}', 'data-gw-progress-node')).toBe(false)
  })

  it('keeps the stylesheet scoped, token-coloured and free of the retired page', () => {
    const css = progress.css
    for (const rule of css.split('\n').filter((line) => line.includes('{') && !line.trim().startsWith('@'))) {
      expect(rule.trim().startsWith('.gw-progress'), rule).toBe(true)
    }
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(css).not.toMatch(/\brgba?\(/)
    expect(css).not.toMatch(/\bhsla?\(/)
    expect(css).not.toContain('--dsw-alias-state-error-primary')
    expect(css).not.toContain('scroll-snap')
    expect(css).toContain('var(--dsw-font-family-sans')
    const colours = css.match(/(?:^|[^-\w])(?:color|background|border-color|fill|stroke|outline)\s*:\s*[^;]+/g) ?? []
    expect(colours.length).toBeGreaterThan(10)
    for (const declaration of colours) {
      expect(declaration, declaration).toMatch(/var\(--dsw-alias-|transparent|currentColor|none|inherit/)
    }
    const styled = styledClasses()
    for (const name of [
      'gw-progress-figure',
      'gw-progress-line',
      'gw-progress-graph',
      'gw-progress-wires',
      'gw-progress-pnodes',
      'gw-progress-pnode',
      'gw-progress-pnode-body',
      'gw-progress-pnode-main',
      'gw-progress-pnode-dot',
      'gw-progress-pnode-word',
      'gw-progress-pnode-badge',
      'gw-progress-pnode-steps',
      'gw-progress-block',
      'gw-progress-pnode-lights',
      'gw-progress-check',
      'gw-progress-node-calls',
      'gw-progress-node-rejected',
      'gw-progress-stuck',
      'gw-progress-dock-fill',
    ]) expect(styled, name).toContain(name)
    for (const name of ['gw-progress-flow', 'gw-progress-cols', 'gw-progress-col', 'gw-progress-subs', 'gw-progress-left', 'gw-progress-node', 'gw-progress-node-toggle', 'gw-progress-pnode-attempt', 'gw-progress-pnode-retry']) {
      expect(styled, name).not.toContain(name)
    }
  })

  it('uses a restrained elevated visual hierarchy for the progress page', () => {
    const css = progress.css
    expect(css).toContain('border-radius: 16px')
    expect(css).toContain('box-shadow: 0 8px 24px')
    expect(css).toContain('padding: 16px 18px 14px')
    expect(css).toContain('padding: 14px 10px')
    expect(css).toContain('background: var(--dsw-alias-bg-elevated')
    expect(css).toContain('transition: border-color 160ms ease')
    expect(css).toContain('prefers-reduced-motion: reduce')
    expect(css).toContain('@media (max-width: 720px)')
    expect(css).toContain('@media (max-width: 480px)')
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(css).not.toMatch(/\brgba?\(/)
  })

  it('gives every state exactly one colour token, and never a red one', () => {
    const states: Array<[string, string]> = [
      ['done', '--dsw-alias-state-success-primary'],
      ['doing', '--dsw-alias-state-business-primary'],
      ['pending', '--dsw-alias-state-idle-primary'],
      ['failed', '--dsw-alias-state-warn-primary'],
      ['blocked', '--dsw-alias-state-warn-primary'],
      ['cancelled', '--dsw-alias-state-warn-primary'],
    ]
    for (const [state, token] of states) {
      const dot = ruleWith(`.gw-progress-pnode[data-state="${state}"] .gw-progress-pnode-dot`)
      expect(dot, `no dot rule for ${state}`).toBeDefined()
      expect(dot).toContain(token)
    }
    expect(ruleWith('.gw-progress-block[data-state="done"]')).toContain('--dsw-alias-state-success-primary')
    expect(ruleWith('.gw-progress-block[data-state="doing"]')).toContain('--dsw-alias-state-business-primary')
    expect(ruleWith('.gw-progress-block[data-state="doing"]')).toContain('animation')
    expect(ruleWith('.gw-progress-block[data-state="pending"]')).toContain('transparent')
    expect(ruleWith('.gw-progress-block[data-state="failed"]')).toContain('--dsw-alias-state-warn-primary')
    expect(ruleWith('.gw-progress-check[data-state="done"]')).toContain('--dsw-alias-state-success-primary')
    expect(ruleWith('.gw-progress-check[data-state="pending"]')).toContain('transparent')
    expect(ruleWith('.gw-progress-pnode[data-state="pending"] .gw-progress-pnode-body')).toContain('border-style: dashed')
    expect(ruleWith('.gw-progress-pnode[data-current="true"] .gw-progress-pnode-body')).toContain('box-shadow')
    expect(mediaBlock('prefers-reduced-motion: reduce')).toContain('animation: none')
  })

  it('wraps a word and drops to 34px rows under 720, and scrolls only the figure', () => {
    const narrow = mediaBlock('max-width: 720px')
    expect(narrow, 'the 720px breakpoint is gone').not.toBe('')
    const word = narrow.split('\n').find((line) => line.trim().startsWith('.gw-progress-pnode-word {'))
    expect(word, 'a phone must not cut a word').toBeDefined()
    expect(word).toContain('white-space: normal')
    expect(word).toContain('overflow-wrap: anywhere')
    const rows = narrow.split('\n').find((line) => line.trim().startsWith('.gw-progress-pnode[data-kind] .gw-progress-pnode-body {'))
    expect(rows, 'a phone must keep its rows 34px').toBeDefined()
    expect(rows).toContain('min-height: 34px')
    expect(ruleWith('.gw-progress-figure')).toContain('overflow-x: auto')
    expect(ruleWith('.gw-progress-sheet')).toContain('overflow-y: auto')
    const sideways = progress.css.split('\n').filter((line) => line.includes('overflow-x'))
    expect(sideways).toHaveLength(1)
    const small = mediaBlock('max-width: 480px')
    expect(small, 'the 480px breakpoint is gone').not.toBe('')
    expect(small).toMatch(/\.gw-progress-dock \{[^}]*flex-direction: column/)
    expect(small).toMatch(/\.gw-progress-node-calls \.gw-progress-log-time \{[^}]*display: none/)
    expect(small).not.toMatch(/\.gw-progress-pnodes \{/)
    expect(ruleWith('.gw-progress-sheet')).toContain('overflow-y: auto')
  })
})

describe('the figure is drawn from the mermaid text it carries', () => {
  it('renders the text it carries, and the text parses back to the same figure', () => {
    const page = pageOf(runningRun())
    const graph = hookOf(page, 'data-gw-progress-graph')
    expect(graph.type).toBe('div')
    const source = attr(graph, 'data-gw-progress-source')!
    expect(source.split('\n')[0]).toBe('flowchart LR')
    const parsed = progress.parsePanelMermaid(source)
    expect(parsed.direction).toBe('LR')
    expect(parsed.nodes).toHaveLength(nodesOf(page).length)
    expect(parsed.nodes).toHaveLength(10)
    expect(hooksOf(page, 'data-gw-progress-edge')).toHaveLength(parsed.edges.length)
    expect(hooksOf(page, 'data-gw-progress-edge')).toHaveLength(11)
    expect(nodeIdsOf(page)).toEqual(['start', 'plan', 't1', 't2', 't1_s2', 't1_s3', 't2_s4', 'sum', 'accept', 'end'])
    expect(parsed.nodes.map((node) => node.id)).toEqual(['start', 'plan', 't1', 't2', 't1_s2', 't1_s3', 't2_s4', 'sum', 'accept', 'finish'])
    expect(parsed.nodes.map((node) => node.shape)).toEqual(['stadium', 'stadium', 'round', 'round', 'rect', 'rect', 'rect', 'stadium', 'stadium', 'stadium'])
  })

  it('draws one column per level, left to right, with every card of a column on one edge', () => {
    const { graph, layout } = layoutFor(runningRun())
    expect(new Set(layout.nodes.map((box) => box.column)).size).toBe(7)
    for (const node of graph.nodes) {
      const box = layout.nodes.find((entry) => modelIdOf(entry.id) === node.id)!
      expect(box.column, node.id).toBe(node.level)
    }
    const spans = columnSpans(layout)
    for (const span of spans) expect(span.right).toBeGreaterThan(span.left)
    for (const box of layout.nodes) {
      const span = spans[box.column]!
      expect(box.x).toBe(span.left)
      expect(box.x + box.w).toBe(span.right)
    }
    const gaps = columnGaps(layout)
    for (const gap of gaps) expect(gap.right - gap.left).toBe(48)
    for (const column of new Set(layout.nodes.map((box) => box.column))) {
      const stack = layout.nodes.filter((box) => box.column === column).sort((left, right) => left.y - right.y)
      for (let index = 1; index < stack.length; index += 1) {
        expect(stack[index]!.y - (stack[index - 1]!.y + stack[index - 1]!.h)).toBe(14)
      }
    }
    const middles = new Set(spans.map((span) => {
      const stack = layout.nodes.filter((box) => box.x >= span.left && box.x + box.w <= span.right)
      const top = Math.min(...stack.map((box) => box.y))
      const bottom = Math.max(...stack.map((box) => box.y + box.h))
      return (top + bottom) / 2
    }))
    expect(middles.size).toBe(1)
  })

  it('writes the id, the kind, the drawn column, the state and the reader’s place on every card', () => {
    const page = pageOf(runningRun())
    const cards = nodesOf(page)
    expect(cards.map((node) => [
      attr(node, 'data-gw-progress-pnode'),
      attr(node, 'data-kind'),
      attr(node, 'data-level'),
      attr(node, 'data-state'),
      attr(node, 'data-current'),
    ])).toEqual([
      ['start', 'start', '0', 'done', 'false'],
      ['plan', 'plan', '1', 'done', 'false'],
      ['t1', 'task', '2', 'done', 'false'],
      ['t2', 'task', '2', 'doing', 'false'],
      ['t1_s2', 'sub', '3', 'failed', 'false'],
      ['t1_s3', 'sub', '3', 'done', 'false'],
      ['t2_s4', 'sub', '3', 'doing', 'true'],
      ['sum', 'summarize', '4', 'pending', 'false'],
      ['accept', 'accept', '5', 'pending', 'false'],
      ['end', 'end', '6', 'pending', 'false'],
    ])
    expect(cards.filter((node) => attr(node, 'data-current') === 'true')).toHaveLength(1)
    expect(hooksOf(page, 'data-gw-progress-pnode-word').map(textOf)).toEqual([
      '起点', '规划', '任务 1 · 建表', '任务 2 · 写文档', '执行', '执行 · 第 2 遍', '执行', '汇总', '验收', '终点',
    ])
    expect(cards.map((node) => attr(node, 'aria-label'))).toEqual([
      '起点 过了',
      '规划 过了',
      '任务 1 · 建表 过了',
      '任务 2 · 写文档 在做',
      '执行 没过',
      '执行 · 第 2 遍 过了',
      '执行 在做',
      '汇总 等着',
      '验收 等着',
      '终点 等着',
    ])
    for (const text of pageTexts(page)) expect(text).not.toContain(zh('progress.plan.done'))
    for (const node of cards) {
      expect(Object.keys(node.props['style'] as Record<string, string>).sort()).toEqual(['left', 'top', 'width'])
    }
    expect(cards.filter((node) => attr(node, 'data-kind') === 'sub').map((node) => [attr(node, 'data-gw-progress-pnode'), attr(node, 'data-subtask'), attr(node, 'data-task')]))
      .toEqual([['t1_s2', '2', '1'], ['t1_s3', '3', '1'], ['t2_s4', '4', '2']])
  })

  it('carries the task’s own three-step bar, and 验收’s three frames, and nowhere else', () => {
    const page = pageOf(runningRun())
    const blocks = hooksOf(page, 'data-gw-progress-block')
    const checks = hooksOf(page, 'data-gw-progress-check')
    const tasks = nodesOf(page).filter((node) => attr(node, 'data-kind') === 'task')
    expect(tasks.map((task) => hooksOf(task, 'data-gw-progress-block').length)).toEqual([1, 3])
    expect(blocks).toHaveLength(4)
    expect(checks).toHaveLength(3)
    expect(hooksOf(nodesOf(page).find((node) => attr(node, 'data-kind') === 'accept')!, 'data-gw-progress-check')).toHaveLength(3)
    for (const node of nodesOf(page).filter((entry) => ['start', 'plan', 'sub', 'summarize', 'end'].includes(attr(entry, 'data-kind')!))) {
      expect(hooksOf(node, 'data-gw-progress-block'), attr(node, 'data-gw-progress-pnode')).toHaveLength(0)
      expect(hooksOf(node, 'data-gw-progress-check'), attr(node, 'data-gw-progress-pnode')).toHaveLength(0)
    }
    expect(blocks.map((block) => [attr(block, 'data-gw-progress-block'), attr(block, 'data-state'), attr(block, 'title')])).toEqual([
      ['execute', 'done', zh('progress.step.execute')],
      ['execute', 'doing', zh('progress.step.execute')],
      ['check', 'pending', zh('progress.step.check')],
      ['review', 'pending', zh('progress.step.review')],
    ])
    expect(checks.map((check) => [attr(check, 'data-gw-progress-check'), attr(check, 'data-gw-progress-accept-grid'), attr(check, 'title')])).toEqual([
      ['ledger', 'ledger', zh('progress.verify.ledger')],
      ['isolated', 'isolated', zh('progress.verify.isolated')],
      ['human', 'human', zh('progress.verify.human')],
    ])
    const done = pageOf(doneRun())
    const doneBlocks = hooksOf(done, 'data-gw-progress-block')
    expect(doneBlocks.length).toBeGreaterThan(0)
    for (const block of doneBlocks) expect(attr(block, 'data-state')).toBe('done')
    for (const row of hooksOf(page, 'data-gw-progress-pnode-steps')) expect(attr(row, 'aria-hidden')).toBe('true')
    for (const row of hooksOf(page, 'data-gw-progress-pnode-lights')) expect(attr(row, 'aria-hidden')).toBe('true')
    expect(hooksOf(page, 'data-gw-progress-pnode-steps').map((row) => attr(row, 'title')))
      .toEqual([zh('progress.panel.rings'), zh('progress.panel.rings')])
    expect(hooksOf(page, 'data-gw-progress-pnode-lights').map((row) => attr(row, 'title')))
      .toEqual([zh('progress.panel.checks')])
    const waiting = pageOf(waitingRun())
    expect(hooksOf(waiting, 'data-gw-progress-block')).toHaveLength(0)
    expect(hooksOf(waiting, 'data-gw-progress-check')).toHaveLength(3)
    for (const check of hooksOf(waiting, 'data-gw-progress-check')) expect(attr(check, 'data-state')).toBe('pending')
  })

  it('does not show acceptance done when required frames were never run', () => {
    const page = pageOf(doneRun())
    const accept = nodesOf(page).find((node) => attr(node, 'data-kind') === 'accept')!
    expect(attr(accept, 'data-state')).toBe('pending')
    expect(hooksOf(accept, 'data-gw-progress-check').map((frame) => [attr(frame, 'data-gw-progress-accept-grid'), attr(frame, 'data-state')]))
      .toEqual([['ledger', 'done'], ['isolated', 'pending'], ['human', 'pending']])
  })

  it('holds acceptance black when the real-machine frame fails, even on a completed run', () => {
    const gated = pageOf(gatedRun())
    const accept = nodesOf(gated).find((node) => attr(node, 'data-kind') === 'accept')!
    expect(attr(accept, 'data-state')).toBe('failed')
    expect(hooksOf(accept, 'data-gw-progress-check').map((frame) => [attr(frame, 'data-gw-progress-accept-grid'), attr(frame, 'data-state')]))
      .toEqual([['ledger', 'done'], ['isolated', 'failed'], ['human', 'pending']])
    const end = nodesOf(gated).find((node) => attr(node, 'data-kind') === 'end')!
    expect(attr(end, 'data-state')).toBe('done')
  })

  it('keeps a capsule’s word whole: the badge takes a row of its own, never the word’s line', () => {
    const done = pageOf(doneRun())
    const summary = nodesOf(done).find((node) => attr(node, 'data-gw-progress-pnode') === 'sum')!
    const rowOf = (card: Element) => walk(card).find((element) => classesOf(element).includes('gw-progress-pnode-main'))
    const detailOf = (card: Element) => walk(card).find((element) => classesOf(element).includes('gw-progress-pnode-detail'))
    expect(textOf(rowOf(summary))).toBe('汇总')
    expect(hooksOf(rowOf(summary), 'data-gw-progress-pnode-badge')).toHaveLength(0)
    expect(textOf(detailOf(summary))).toBe('第 1 稿')
    expect(hooksOf(detailOf(summary), 'data-gw-progress-pnode-badge')).toHaveLength(1)

    const capsules = ['start', 'plan', 'summarize', 'accept', 'end']
    for (const read of [waitingRun(), runningRun(), doneRun(), failedRun(), rejectedRun(), cancelledRun()]) {
      for (const card of nodesOf(pageOf(read)).filter((node) => capsules.includes(attr(node, 'data-kind')!))) {
        const row = rowOf(card)!
        const id = attr(card, 'data-gw-progress-pnode')
        expect(row.children.filter((child) => child !== null && child !== undefined), id).toHaveLength(2)
        expect(hooksOf(row, 'data-gw-progress-pnode-badge'), id).toHaveLength(0)
        expect(hooksOf(card, 'data-gw-progress-pnode-word')).toHaveLength(1)
      }
    }
    expect(hooksOf(done, 'data-gw-progress-pnode-word').map(textOf)).toContain('汇总')
    for (const word of hooksOf(done, 'data-gw-progress-pnode-word')) {
      expect(attr(word, 'title')).toBe(textOf(word))
    }
    const { layout } = layoutFor(doneRun())
    const box = layout.nodes.find((entry) => modelIdOf(entry.id) === 'sum')!
    expect(box.w).toBe(88)
    expect(box.h).toBe(48)
    expect(ruleWith('.gw-progress-pnode-detail')).toContain('justify-content: center')
    expect(ruleWith('.gw-progress-pnode-body')).toContain('flex-direction: column')
  })

  it('prints the shipped draft on 汇总, and no other badge anywhere', () => {
    const done = pageOf(doneRun())
    expect(hooksOf(done, 'data-gw-progress-pnode-badge').map(textOf)).toEqual(['第 1 稿'])
    const summary = nodesOf(done).find((node) => attr(node, 'data-gw-progress-pnode') === 'sum')!
    expect(textOf(hooksOf(summary, 'data-gw-progress-pnode-badge')[0]!)).toBe('第 1 稿')
    const detail = walk(summary).find((element) => classesOf(element).includes('gw-progress-pnode-detail'))!
    expect(textOf(detail)).toBe('第 1 稿')
    expect(attr(summary, 'aria-label')).toBe(`汇总 第 1 稿 ${zh('progress.plan.done')}`)
    expect(hooksOf(pageOf(runningRun()), 'data-gw-progress-pnode-badge')).toHaveLength(0)
  })

  it('draws the card’s own bar from its own rows, and puts no run-level light on it', () => {
    const graph = progress.derivePanelGraph(runningRun(), zh)
    const cards = graph.nodes.filter((node) => node.steps !== undefined)
    expect(cards.map((node) => node.id)).toEqual(['t1', 't2'])
    expect(cards[0]!.steps!.map((step) => [step.key, step.state])).toEqual([
      ['execute', 'done'],
    ])
    expect(cards[1]!.steps!.map((step) => [step.key, step.state])).toEqual([
      ['execute', 'doing'], ['check', 'pending'], ['review', 'pending'],
    ])
    const accept = graph.nodes.find((node) => node.kind === 'accept')!
    expect(accept.checks).toBe(graph.checks)
    expect(graph.checks.map((check) => check.key)).toEqual(['ledger', 'isolated', 'human'])
    const checked = progress.derivePanelGraph(doneRun(), zh)
    expect(checked.checks.map((check) => [check.key, check.state])).toEqual([
      ['ledger', 'done'], ['isolated', 'pending'], ['human', 'pending'],
    ])
  })
})

describe('the geometry: the fork stays horizontal and no wire crosses a card', () => {
  it('places every card inside the figure, and the figure as wide as the flow needs', () => {
    for (const run of [waitingRun(), runningRun(), doneRun(), failedRun(), looseRun()]) {
      const { layout } = layoutFor(run)
      for (const box of layout.nodes) {
        expect(box.x, box.id).toBeGreaterThanOrEqual(0)
        expect(box.x + box.w, box.id).toBeLessThanOrEqual(layout.width)
        expect(box.y, box.id).toBeGreaterThanOrEqual(0)
        expect(box.y + box.h, box.id).toBeLessThanOrEqual(layout.height)
      }
      for (const box of layout.nodes) {
        const kind = layout.nodes.find((entry) => entry.id === box.id)!
        expect(kind.w).toBeGreaterThan(0)
      }
    }
    const page = pageOf(runningRun())
    const { layout } = layoutFor(runningRun())
    const graph = hookOf(page, 'data-gw-progress-graph')
    expect((graph.props['style'] as Record<string, string>)['width']).toBe(`${layout.width}px`)
    expect((graph.props['style'] as Record<string, string>)['height']).toBe(`${layout.height}px`)
    for (const box of layout.nodes) {
      const node = nodesOf(page).find((entry) => attr(entry, 'data-gw-progress-pnode') === modelIdOf(box.id))!
      expect(node.props['style']).toEqual({ left: `${box.x}px`, top: `${box.y}px`, width: `${box.w}px` })
    }
    expect(hooksOf(page, 'data-gw-progress-edge').map((edge) => [attr(edge, 'data-from'), attr(edge, 'data-to'), attr(edge, 'd')]))
      .toEqual(layout.edges.map((edge) => [modelIdOf(edge.from), modelIdOf(edge.to), edge.d]))
  })

  it('turns every wire in a column gap, never beside a card', () => {
    for (const run of [runningRun(), doneRun(), failedRun(), rejectedRun(), looseRun(), waitingRun()]) {
      const { layout } = layoutFor(run)
      const gaps = columnGaps(layout)
      for (const edge of layout.edges) {
        for (const [[x1, y1], [x2, y2]] of segmentsOf(edge.d)) {
          if (Math.abs(x1 - x2) < 0.01) {
            const inside = gaps.some((gap) => x1 > gap.left && x1 < gap.right)
            expect(inside, `${edge.from}->${edge.to} turns at x=${x1}, which is beside a card`).toBe(true)
            continue
          }
          expect(Math.abs(y1 - y2), `${edge.from}->${edge.to}`).toBeLessThan(0.01)
        }
      }
    }
  })

  it('never draws a wire through a card', () => {
    for (const run of [runningRun(), doneRun(), failedRun(), rejectedRun(), looseRun(), waitingRun()]) {
      const { layout } = layoutFor(run)
      for (const edge of layout.edges) {
        for (const [[x1, y1], [x2, y2]] of segmentsOf(edge.d)) {
          const lo = Math.min(x1, x2)
          const hi = Math.max(x1, x2)
          const top = Math.min(y1, y2)
          const bottom = Math.max(y1, y2)
          for (const box of layout.nodes) {
            const overlapX = Math.min(hi, box.x + box.w) - Math.max(lo, box.x)
            const overlapY = Math.min(bottom, box.y + box.h) - Math.max(top, box.y)
            const enters = overlapX > 0.6 && overlapY > 0.6
            expect(enters, `${edge.from}->${edge.to} runs through ${box.id}`).toBe(false)
          }
        }
      }
    }
  })

  it('reaches every card from the right edge of one and the left edge of the next', () => {
    const { layout } = layoutFor(runningRun())
    for (const edge of layout.edges) {
      const from = layout.nodes.find((box) => box.id === edge.from)!
      const to = layout.nodes.find((box) => box.id === edge.to)!
      const [start, end] = endsOf(edge.d)
      expect(start[0], `${edge.from}->${edge.to} leaves the right edge`).toBe(from.x + from.w)
      expect(start[1], `${edge.from}->${edge.to} leaves the middle`).toBe(from.y + from.h / 2)
      expect(end[0], `${edge.from}->${edge.to} lands on the left edge`).toBe(to.x)
      expect(end[1], `${edge.from}->${edge.to} lands on the middle`).toBe(to.y + to.h / 2)
    }
  })

  it('settles after one measured pass, so the figure never redraws itself', () => {
    const first = layoutFor(runningRun())
    const measured: Record<string, { w: number, h: number }> = {}
    for (const box of first.layout.nodes) measured[box.id] = { w: box.w, h: box.h }
    const second = progress.layoutPanelGraph(first.parsed, measured, START_WIDTH, floorsOf(first.graph))
    expect(second.nodes).toEqual(first.layout.nodes)
    expect(second.edges.map((edge) => edge.d)).toEqual(first.layout.edges.map((edge) => edge.d))
    const again: Record<string, { w: number, h: number }> = {}
    for (const box of second.nodes) again[box.id] = { w: box.w, h: box.h }
    expect(progress.layoutPanelGraph(first.parsed, again, START_WIDTH, floorsOf(first.graph))).toEqual(second)
    const tiny: Record<string, { w: number, h: number }> = {}
    for (const box of first.layout.nodes) tiny[box.id] = { w: 40, h: 10 }
    const clamped = progress.layoutPanelGraph(first.parsed, tiny, START_WIDTH, floorsOf(first.graph))
    for (const box of clamped.nodes) {
      const kind = first.graph.nodes.find((node) => node.id === modelIdOf(box.id))!.kind
      const least = kind === 'task' ? 160 : kind === 'sub' ? 110 : 88
      expect(box.w, `${box.id} measured 40`).toBeGreaterThanOrEqual(least)
      expect(box.h, `${box.id} measured 10`).toBeGreaterThanOrEqual(30)
    }
  })

  it('stays horizontal on a phone, and only the figure scrolls', () => {
    const narrow = layoutFor(runningRun(), 390)
    expect(new Set(narrow.layout.nodes.map((box) => box.column)).size).toBe(7)
    expect(narrow.layout.width).toBeGreaterThan(390)
    for (const box of narrow.layout.nodes) {
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.w).toBeLessThanOrEqual(narrow.layout.width)
    }
    expect(layoutFor(runningRun(), 1600).layout.width).toBe(1600)
  })
})

describe('a click opens the calls a card made', () => {
  it('opens one card into its own calls, and closes it again', () => {
    const view = mount(looseRun())
    const closed = view()
    expect(hooksOf(closed, 'data-gw-progress-node-calls')).toHaveLength(0)
    expect(hooksOf(closed, 'data-gw-progress-log-row')).toHaveLength(0)

    const body = bodyOf(closed, 'plan')
    expect(body.type).toBe('button')
    expect(attr(body, 'type')).toBe('button')
    expect(attr(body, 'aria-expanded')).toBe('false')
    expect(attr(body, 'aria-controls')).toBe('gw-progress-calls-plan')
    expect(hooksOf(body, 'data-gw-progress-pnode-open')).toHaveLength(1)

    const opened = clickNode(view, 'plan')
    const list = hookOf(opened, 'data-gw-progress-node-calls')
    expect(list.type).toBe('ol')
    expect(classesOf(list)).toEqual(['gw-progress-node-calls'])
    expect(attr(list, 'data-gw-progress-node-calls')).toBe('plan')
    expect(attr(list, 'id')).toBe('gw-progress-calls-plan')
    expect(attr(bodyOf(opened, 'plan'), 'aria-expanded')).toBe('true')
    const rows = hooksOf(list, 'data-gw-progress-log-row')
    expect(rows.map((row) => attr(row, 'data-gw-progress-log-row'))).toEqual(['1'])
    expect(rows.map(textOf)).toEqual([`${clockOf(1)} 规划助手 规划 做完`])
    const closedAgain = clickNode(view, 'plan')
    expect(hooksOf(closedAgain, 'data-gw-progress-node-calls')).toHaveLength(0)
    expect(attr(bodyOf(closedAgain, 'plan'), 'aria-expanded')).toBe('false')
  })

  it('raises nothing: the sheet draws every opened list in flow, so no sibling can cover one', () => {
    const view = mount(runningRun())
    const opened = clickNode(view, 't1')
    expect(hooksOf(opened, 'data-gw-progress-pnode').filter((node) => attr(node, 'data-open') === 'true')).toHaveLength(0)
    expect(hooksOf(opened, 'data-gw-progress-figure').filter((node) => attr(node, 'data-open') === 'true')).toHaveLength(0)
    expect(attr(bodyOf(opened, 't1'), 'aria-expanded')).toBe('true')
    expect(progress.css).not.toContain('.gw-progress-node-calls { position: absolute')
    expect(progress.css).not.toContain('.gw-progress-pnode[data-open="true"] { z-index: 4')
    expect(ruleWith('.gw-progress-sheet')).toContain('overflow-y: auto')
    expect(ruleWith('.gw-progress-figure')).toContain('overflow-x: auto')
  })

  it('paints the opened list on a surface the theme really defines, never a dead token', () => {
    const rule = ruleWith('.gw-progress-sheet') ?? ''
    const background = /background:\s*([^;]+);/.exec(rule)?.[1] ?? ''
    expect(background, 'the sheet must name a surface token').toContain('--dsw-alias-bg-elevated')
    expect(background).toContain('--dsw-alias-bg-l1')
    expect(progress.css).not.toContain('.gw-progress-node-calls { position: absolute')
  })

  it('opens a card’s calls card-wide, with the title on a line of its own', () => {
    const opened = clickNode(mount(runningRun()), 't1')
    const list = hookOf(opened, 'data-gw-progress-node-calls')
    const card = nodesOf(opened).find((node) => attr(node, 'data-gw-progress-pnode') === 't1')!
    expect(attr(list, 'id')).toBe('gw-progress-calls-t1')

    const listRule = ruleWith('.gw-progress-sheet .gw-progress-node-calls')
    expect(listRule).toContain('position: static')
    expect(ruleWith('.gw-progress-pnode')).toContain('position: absolute')
    expect(ruleWith('.gw-progress-pnode-body')).toContain('width: 100%')
    const rowRule = ruleWith('.gw-progress-node-calls .gw-progress-log-row')
    expect(rowRule).toContain('display: flex')
    expect(rowRule).toContain('flex-wrap: wrap')
    expect(ruleWith('.gw-progress-node-calls .gw-progress-log-line')).toContain('display: contents')
    const nameRule = ruleWith('.gw-progress-node-calls .gw-progress-log-name')
    expect(nameRule).toContain('flex: 1 1 100%')
    expect(nameRule).toContain('order: 1')
    for (const cell of ['.gw-progress-log-time', '.gw-progress-log-word', '.gw-progress-log-role', '.gw-progress-call-chain']) {
      const rule = ruleWith(`.gw-progress-node-calls ${cell}`)
      expect(rule, cell).toContain('flex: none')
      expect(rule, cell).toContain('white-space: nowrap')
    }
    expect(ruleWith('.gw-progress-log-row')).toContain('grid-template-columns: 46px minmax(0, 1fr) auto')

    const { layout } = layoutFor(runningRun())
    const box = layout.nodes.find((entry) => modelIdOf(entry.id) === 't1')!
    expect(box.w).toBeGreaterThanOrEqual(160)
    const rows = hooksOf(list, 'data-gw-progress-log-row')
    expect(rows.map((row) => attr(row, 'data-gw-progress-log-row'))).toEqual(['2', '3'])
    expect(rows.map((row) => [
      textOf(hookOf(row, 'data-gw-progress-log-time')),
      textOf(hookOf(row, 'data-gw-progress-log-line')),
      textOf(hookOf(row, 'data-gw-progress-log-word')),
    ])).toEqual([
      [clockOf(2), '执行 任务 1 · 建表', '没过'],
      [clockOf(3), '执行 任务 1 · 建表', '做完'],
    ])
    expect(attr(card, 'data-kind')).toBe('task')
  })

  it('opens a branch into the one call it stands for', () => {
    const view = mount(runningRun())
    const page = clickNode(view, 't1_s2')
    hookOf(page, 'data-gw-progress-sheet')
    const rows = hooksOf(page, 'data-gw-progress-node-calls')
    expect(rows).toHaveLength(1)
    expect(attr(rows[0]!, 'data-gw-progress-node-calls')).toBe('t1_s2')
    expect(hooksOf(rows[0]!, 'data-gw-progress-log-row').map((row) => attr(row, 'data-gw-progress-log-row'))).toEqual(['2'])
    expect(hooksOf(rows[0]!, 'data-gw-progress-log-row').map(textOf)).toEqual([`${clockOf(2)} 执行 任务 1 · 建表 没过`])
    const taskLists = hooksOf(clickNode(view, 't1'), 'data-gw-progress-node-calls')
    expect(taskLists.map((entry) => attr(entry, 'data-gw-progress-node-calls')).sort()).toEqual(['t1', 't1_s2'])
    expect(hooksOf(taskLists.find((entry) => attr(entry, 'data-gw-progress-node-calls') === 't1')!, 'data-gw-progress-log-row')
      .map((row) => attr(row, 'data-gw-progress-log-row'))).toEqual(['2', '3'])
  })

  it('keeps a card with nothing to open a mark, with no button and no tab stop', () => {
    const page = pageOf(runningRun())
    for (const id of ['start', 'sum', 'accept', 'end']) {
      expect(bodyOf(page, id).type, id).toBe('div')
      expect(hooksOf(bodyOf(page, id), 'data-gw-progress-pnode-open'), id).toHaveLength(0)
    }
    const start = nodesOf(page).find((node) => attr(node, 'data-gw-progress-pnode') === 'start')!
    expect(start.props['onClick']).toBeTypeOf('function')
    const plan = nodesOf(page).find((node) => attr(node, 'data-gw-progress-pnode') === 'plan')!
    expect(plan.props['onClick']).toBeUndefined()
    expect(bodyOf(page, 'plan').props['onClick']).toBeTypeOf('function')
    for (const element of walk(page)) {
      if (element.type === 'button') continue
      if (element.props['data-gw-progress-figure'] === true) {
        expect(element.props['tabIndex']).toBe(0)
        continue
      }
      expect(element.props['tabIndex'], 'an inert mark must not be tabbable').toBeUndefined()
    }
  })

  it('opens the all-rejected verdict inside the summary card that never declared a call', () => {
    const run = rejectedRun()
    const graph = progress.derivePanelGraph(run, zh)
    const summary = graph.nodes.find((node) => node.kind === 'summarize')!
    expect(summary.calls).toEqual([])
    expect(summary.rejected).toBeDefined()
    expect(summary.openable).toBe(true)

    const view = mount(run)
    const closed = view()
    expect(hooksOf(closed, 'data-gw-progress-node-rejected')).toHaveLength(0)
    const opened = clickNode(view, 'sum')
    const list = hookOf(opened, 'data-gw-progress-node-calls')
    expect(attr(list, 'data-gw-progress-node-calls')).toBe('sum')
    expect(hooksOf(list, 'data-gw-progress-log-row')).toHaveLength(0)
    expect(hooksOf(list, 'data-gw-progress-node-rejected').map((row) => attr(row, 'data-gw-progress-node-rejected')))
      .toEqual(['drafts', 'stage', 'reason'])
    expect(hooksOf(list, 'data-gw-progress-node-rejected').map(textOf))
      .toEqual(['第 2 稿全被退回', '卡在复核', `最后不过：${REJECTED_REASON}`])
  })

  it('marks the row the gate shipped, and only that row', () => {
    const view = mount(doneRun())
    const opened = clickNode(view, 'sum')
    const rows = hooksOf(opened, 'data-gw-progress-log-row')
    expect(rows.map((row) => attr(row, 'data-gw-progress-log-row'))).toEqual(['4'])
    expect(rows.map(textOf)).toEqual([`${clockOf(4)} 汇总·第1稿 汇总 交卷`])
    const planLists = hooksOf(clickNode(view, 'plan'), 'data-gw-progress-node-calls')
    const planList = planLists.find((entry) => attr(entry, 'data-gw-progress-node-calls') === 'plan')!
    expect(hooksOf(planList, 'data-gw-progress-log-row').map(textOf)).toEqual([`${clockOf(1)} 规划助手 规划 做完`])
  })

  it('opens a card into the sheet under the figure, with no room kept inside the figure', () => {
    const view = mount(runningRun())
    const opened = clickNode(view, 'plan')
    expect(hooksOf(opened, 'data-gw-progress-sheet')).toHaveLength(1)
    expect(progress.css).not.toContain('padding-bottom: 250px')
    expect(clickNode(view, 'plan')).toBeDefined()
    expect(hooksOf(view(), 'data-gw-progress-sheet')).toHaveLength(0)
  })
})

describe('a click traces the wires that touch the card', () => {
  function edgesOf(page: unknown): Array<[string, string | undefined]> {
    return hooksOf(page, 'data-gw-progress-edge')
      .map((edge) => [`${attr(edge, 'data-from')}->${attr(edge, 'data-to')}`, attr(edge, 'data-trace')] as [string, string | undefined])
  }

  function cardsTrace(page: unknown): Array<[string, string | undefined]> {
    return nodesOf(page).map((node) => [attr(node, 'data-gw-progress-pnode')!, attr(node, 'data-trace')] as [string, string | undefined])
  }

  const WIRES = ['start->plan', 'plan->t1', 'plan->t2', 't1->t1_s2', 't1_s2->sum', 't1->t1_s3', 't1_s3->sum', 't2->t2_s4', 't2_s4->sum', 'sum->accept', 'accept->end']

  it('lights the wires that touch the card, dims the rest, and marks the card and its neighbours', () => {
    const view = mount(runningRun())
    expect(edgesOf(view()).map(([, trace]) => trace)).toEqual(WIRES.map(() => undefined))

    const page = clickNode(view, 't1')
    expect(edgesOf(page)).toEqual(WIRES.map((wire) => [wire, wire === 'plan->t1' || wire === 't1->t1_s2' || wire === 't1->t1_s3' ? 'active' : 'dim']))
    expect(cardsTrace(page)).toEqual([
      ['start', undefined],
      ['plan', 'active'],
      ['t1', 'active'],
      ['t2', undefined],
      ['t1_s2', 'active'],
      ['t1_s3', 'active'],
      ['t2_s4', undefined],
      ['sum', undefined],
      ['accept', undefined],
      ['end', undefined],
    ])
  })

  it('turns the trace over on a second click of the same card, and hands the reading on', () => {
    const view = mount(runningRun())
    clickNode(view, 't1')
    expect(edgesOf(view()).filter(([, trace]) => trace === 'active')).toHaveLength(3)
    const cleared = clickNode(view, 't1')
    expect(edgesOf(cleared).map(([, trace]) => trace)).toEqual(WIRES.map(() => undefined))
    expect(cardsTrace(cleared).map(([, trace]) => trace)).toEqual(cardsTrace(cleared).map(() => undefined))
    clickNode(view, 't1')
    const moved = clickNode(view, 't2')
    expect(edgesOf(moved).filter(([, trace]) => trace === 'active')).toEqual([['plan->t2', 'active'], ['t2->t2_s4', 'active']].map((entry) => entry))
    expect(edgesOf(moved).find(([wire]) => wire === 'plan->t1')![1]).toBe('dim')
  })

  it('clears on a click on the empty figure, and not on one that bubbled up from a card', () => {
    const view = mount(runningRun())
    clickNode(view, 'plan')
    const page = view()
    const graph = hookOf(page, 'data-gw-progress-graph')
    const onClick = graph.props['onClick'] as (event?: unknown) => void
    expect(onClick, 'the figure is the page’s never-mind target').toBeTypeOf('function')

    onClick({ target: { id: 'a card' }, currentTarget: graph })
    expect(edgesOf(view()).filter(([, trace]) => trace === 'active')).toHaveLength(3)
    onClick({ target: graph, currentTarget: graph })
    expect(edgesOf(view()).map(([, trace]) => trace)).toEqual(WIRES.map(() => undefined))
    expect(hooksOf(view(), 'data-gw-progress-node-calls')).toHaveLength(1)
  })

  it('puts the trace’s one word on a card that has a wire, and nowhere else', () => {
    const page = pageOf(runningRun())
    expect(zh('progress.panel.trace')).toBe('看线')
    expect(attr(bodyOf(page, 'plan'), 'title')).toBe('看线')
    expect(attr(bodyOf(page, 't1'), 'title')).toBe('看线')
    expect(attr(bodyOf(page, 'start'), 'title')).toBeUndefined()
    expect(attr(bodyOf(page, 'end'), 'title')).toBeUndefined()
    for (const node of nodesOf(page)) expect(attr(node, 'aria-label')).not.toContain('看线')
    for (const text of pageTexts(page)) expect(text).not.toContain('看线')
    expect(en('progress.panel.trace')).toBe('Trace its wires')
  })
})

function ruleBrokenRun(): ProgressRun {
  return{ ...runningRun(), violations: [{ childId: 'child-outside', label: '外部子代理', atMs: 3_000 }] }
}

describe('the house-rule notice: one line, and only when a foreign child bypassed the rule', () => {
  it('says the rule was on and names how many children went around it', () => {
    expect(hooksOf(pageOf(runningRun()), 'data-gw-progress-house-rule')).toHaveLength(0)
    expect(hooksOf(pageOf(doneRun()), 'data-gw-progress-house-rule')).toHaveLength(0)

    const one = pageOf(ruleBrokenRun())
    const notice = hookOf(one, 'data-gw-progress-house-rule')
    expect(textOf(notice)).toBe('家规开着：1 个子代理绕开工作流干了活')
    expect(attr(notice, 'title')).toBe('外部子代理')
    expect(attr(notice, 'role')).toBe('status')

    const two = pageOf({
      ...runningRun(),
      violations: [
       { childId: 'a', label: '外部子代理' },
       { childId: 'b', label: '外部子代理' },
      ],
    })
    expect(textOf(hookOf(two, 'data-gw-progress-house-rule'))).toBe('家规开着：2 个子代理绕开工作流干了活')

    const order = walk(one)
    expect(order.indexOf(notice)).toBeGreaterThan(order.indexOf(hookOf(one, 'data-gw-progress-bar')))
    expect(order.indexOf(notice)).toBeLessThan(order.indexOf(hookOf(one, 'data-gw-progress-graph')))
  })
})

describe('the stuck line: one sentence, and only while something is stuck', () => {
  it('names the step the run is held at, in the shape of what went wrong', () => {
    expect(hooksOf(pageOf(runningRun()), 'data-gw-progress-stuck')).toHaveLength(0)
    expect(hooksOf(pageOf(doneRun()), 'data-gw-progress-stuck')).toHaveLength(0)
    expect(hooksOf(pageOf(cancelledRun()), 'data-gw-progress-stuck')).toHaveLength(0)
    expect(textOf(hookOf(pageOf(failedRun()), 'data-gw-progress-stuck'))).toBe('卡在 3：执行 第 1 遍没过')
    expect(textOf(hookOf(pageOf(rejectedRun()), 'data-gw-progress-stuck'))).toBe('卡在 5：2 稿全被退回')
    const blocked = runOf('没有回报', [
      member(1, '规划助手', '规划', 'completed'),
      member(2, '执行', '任务 1 · 建表'),
    ], { stopReason: 'error' })
    expect(textOf(hookOf(pageOf(blocked), 'data-gw-progress-stuck'))).toBe('卡在 4：这一步没有回报')
    const page = pageOf({ ...failedRun(), guardian: GUARDIAN })
    const order = walk(page)
    expect(order.indexOf(hookOf(page, 'data-gw-progress-stuck'))).toBeGreaterThan(order.indexOf(hookOf(page, 'data-gw-progress-graph')))
    expect(order.indexOf(hookOf(page, 'data-gw-progress-stuck'))).toBeGreaterThan(order.indexOf(hookOf(page, 'data-gw-progress-guardian')))
  })
})

describe('the dock: one button for a run nobody started, and nothing for a finished one', () => {
  const SCOPE_CTX = { scope: 'session-scope' }

  function recorder() {
    const calls: string[] = []
    return {
      calls,
      services: {
        uiConversation: {
          events: { register: () => () => {} },
          views: { register: () => () => {} },
          binding: () => ({ target: () => ({ getSnapshot: () => ({ runs: [], activeRun: undefined }), subscribe: () => () => {} }) }),
        },
        sessions: {
          binding: (sessionId: string) => ({ sessionId, ctx: SCOPE_CTX }),
          subagentAddress: (childId: string) => (childId === 'child-2' ? { parentSessionId: 'session-1', mode: 'continuable' } : undefined),
        },
        conversation: {
          input: {
            for: (actx: unknown) => {
              calls.push(`for:${actx === SCOPE_CTX ? 'scope-ctx' : 'other-ctx'}`)
              return { setDraft: (text: string) => { calls.push(`setDraft:${text}`) } }
            },
          },
          send: () => { calls.push('send'); return Promise.resolve() },
          cancel: () => { calls.push('cancel'); return Promise.resolve() },
        },
      },
    }
  }

  function injectedProps(services: Record<string, unknown>): Record<string, unknown> {
    const registered: Array<Record<string, unknown>> = []
    const ctx = {
      slots: {
        inject: (_name: string, fn: () => unknown) => fn(),
        register: (definition: Record<string, unknown>) => {
          registered.push(definition)
          return () => {}
        },
      },
    }
    progress.mount(ctx, services, { locale: undefined, t: zh }, { set: () => {} }, () => undefined)
    const view = registered.find((definition) => definition['name'] === 'conversation.view')
    expect(view, 'the tab must register a conversation view').toBeDefined()
    return (view!['inject'] as (sessionId: string) => Record<string, unknown>)('session-1')
  }

  function pageWith(extra: Record<string, unknown>, run: ProgressRun): () => unknown {
    const cells: unknown[] = []
    const props = {
      t: zh,
      progressT: zh,
      useWorkflowProgress: (select: (value: unknown) => unknown) => select({ runs: [run], activeRun: run }),
      ...extra,
    }
    return () => {
      const before = rendering
      const local: Cells = { index: 0, cells }
      rendering = local
      try {
        return progress.component(props)
      } finally {
        rendering = before
      }
    }
  }

  it('offers the button a waiting run asks for, and none once the run has started or ended', () => {
    expect(textOf(hookOf(pageOf(waitingRun(), { fillDraft: () => true }), 'data-gw-progress-dock-fill'))).toBe('开工')
    expect(hooksOf(pageOf(doneRun(), { fillDraft: () => true }), 'data-gw-progress-dock-fill')).toHaveLength(0)
    expect(SOURCE).not.toContain('progress.dock.accept')
    expect(pageTexts(pageOf(doneRun(), { fillDraft: () => true }))).not.toContain('收下这版')
    expect(hooksOf(pageOf(failedRun(), { fillDraft: () => true }), 'data-gw-progress-dock-fill')).toHaveLength(0)
    expect(hooksOf(pageOf(cancelledRun(), { fillDraft: () => true }), 'data-gw-progress-dock-fill')).toHaveLength(0)
    expect(hooksOf(pageOf(runningRun(), { fillDraft: () => true }), 'data-gw-progress-dock-fill')).toHaveLength(0)
    expect(hooksOf(pageOf(waitingRun()), 'data-gw-progress-dock-fill')).toHaveLength(0)
    expect(texts(hookOf(pageOf(runningRun()), 'data-gw-progress-dock'))).toEqual([])
  })

  it('fills the box on a click, and reaches no other verb on any click on the page', () => {
    const record = recorder()
    const view = pageWith(injectedProps(record.services), runningRun())
    let page = view()
    for (;;) {
      const body = walk(page).find((element) => element.type === 'button' && element.props['data-gw-progress-pnode-open'] !== undefined && element.props['aria-expanded'] !== true)
      if (body === undefined) break
      ;(body.props['onClick'] as () => void)()
      page = view()
    }
    const graph = hookOf(page, 'data-gw-progress-graph')
    ;(graph.props['onClick'] as (event?: unknown) => void)({ target: graph, currentTarget: graph })
    page = view()
    expect(hooksOf(page, 'data-gw-progress-node-calls').length).toBeGreaterThan(0)
    expect(record.calls).toEqual([])

    const dockView = pageWith(injectedProps(record.services), waitingRun())
    const button = hookOf(dockView(), 'data-gw-progress-dock-fill')
    ;(button.props['onClick'] as () => void)()
    expect(record.calls).toEqual(['for:scope-ctx', `setDraft:${zh('progress.dock.fill')}`])
    expect(record.calls.filter((call) => call === 'send')).toHaveLength(0)
    const filled = hookOf(dockView(), 'data-gw-progress-filled')
    expect(textOf(filled)).toBe('已填进输入框，按发送')
    expect(attr(filled, 'role')).toBe('status')
    expect(attr(filled, 'aria-live')).toBe('polite')
  })
})

describe('the page stays honest', () => {
  it('prints no percentage, no pass rate, and no estimate beyond the one it measured', () => {
    const copies = [
      pageOf(waitingRun()),
      pageOf(runningRun()),
      pageOf(doneRun()),
      pageOf(failedRun()),
      pageOf(rejectedRun()),
      pageOf(cancelledRun()),
      pageOf(guardedRun()),
    ].map((page) => pageTexts(page).join('\n'))
    for (const copy of copies) {
      expect(copy).not.toContain('%')
      expect(copy).not.toMatch(/通过率|预计|大约|pass rate/iu)
    }
    expect(pageTexts(pageOf(runningRun())).join('\n')).toMatch(/还剩约/)
  })

  it('adds no sentence explaining the page, in the tree or in a spoken attribute', () => {
    const page = pageOf(guardedRun())
    const spoken = walk(page).flatMap((element) => ['title', 'aria-label']
      .map((name) => element.props[name])
      .filter((value): value is string => typeof value === 'string' && value.trim() !== ''))
    for (const text of spoken) {
      expect(text.length, text).toBeLessThan(60)
      expect(text).not.toMatch(/[。；！？]/u)
    }
  })

  it('renders the empty page when the session has no run, and no figure at all', () => {
    const page = pageOf(undefined)
    expect(hooksOf(page, 'data-progress-empty')).toHaveLength(1)
    expect(pageTexts(page)).toEqual([bundle.DSH_WORKFLOW_DICT['zh']!['progress.empty.title']!])
    expect(hooksOf(page, 'data-gw-progress-figure')).toHaveLength(0)
    expect(hooksOf(page, 'data-gw-progress-graph')).toHaveLength(0)
    expect(hooksOf(page, 'data-gw-progress-dock')).toHaveLength(0)
    expect(hooksOf(page, 'data-gw-progress-chip')).toHaveLength(0)
    expect(hooksOf(page, 'data-gw-progress-css')).toHaveLength(1)
  })
})


type MediaFace = { media: string, matches: boolean, addEventListener: () => void, removeEventListener: () => void }

function withNarrow<T>(matches: boolean, render: () => T, queries: string[] = []): T {
  const record = globalThis as unknown as { matchMedia?: (query: string) => MediaFace }
  const previous = record.matchMedia
  record.matchMedia = (query: string): MediaFace => {
    queries.push(query)
    return { media: query, matches, addEventListener: () => undefined, removeEventListener: () => undefined }
  }
  try {
    return render()
  } finally {
    if (previous === undefined) delete record.matchMedia
    else record.matchMedia = previous
  }
}

function onPhone<T>(render: () => T): T {
  return withNarrow(true, render)
}

function callsOf(page: unknown): Element {
  return hookOf(page, 'data-gw-progress-node-calls')
}

function litNodes(page: unknown): Element[] {
  return nodesOf(page).filter((node) => attr(node, 'data-trace') === 'active')
}

describe('a narrow screen draws the opened calls under the figure', () => {
  it('moves the list out of the card on a phone and on a desktop, into one sheet', () => {
    const wide = withNarrow(false, () => clickNode(mount(runningRun()), 't1'))
    expect(hooksOf(wide, 'data-gw-progress-sheet')).toHaveLength(1)
    const wideNode = nodesOf(wide).find((node) => attr(node, 'data-gw-progress-pnode') === 't1')!
    expect(hooksOf(wideNode, 'data-gw-progress-node-calls')).toHaveLength(0)
    const wideRows = hooksOf(hookOf(wide, 'data-gw-progress-node-calls'), 'data-gw-progress-log-row').map(textOf)

    const phone = onPhone(() => clickNode(mount(runningRun()), 't1'))
    const sheet = hookOf(phone, 'data-gw-progress-sheet')
    expect(classesOf(sheet)).toEqual(['gw-progress-sheet'])
    const list = callsOf(phone)
    expect(hooksOf(hookOf(phone, 'data-gw-progress-graph'), 'data-gw-progress-sheet')).toHaveLength(0)
    for (const node of nodesOf(phone)) expect(hooksOf(node, 'data-gw-progress-node-calls')).toHaveLength(0)
    expect(hooksOf(sheet, 'data-gw-progress-node-calls')).toEqual([list])
    expect(attr(list, 'id')).toBe('gw-progress-calls-t1')
    expect(attr(list, 'data-gw-progress-node-calls')).toBe('t1')
    expect(hooksOf(list, 'data-gw-progress-log-row').map(textOf)).toEqual(wideRows)
    expect(wideRows).toHaveLength(2)
    const body = bodyOf(phone, 't1')
    expect(body.type).toBe('button')
    expect(attr(body, 'aria-expanded')).toBe('true')
    expect(attr(body, 'aria-controls')).toBe(attr(list, 'id'))
  })

  it('stands the sheet after the figure and before the dock, so it cannot be in the way', () => {
    const page = onPhone(() => clickNode(mount(runningRun()), 'plan'))
    const order = walk(page)
    const at = (element: Element) => order.indexOf(element)
    expect(hooksOf(hookOf(page, 'data-gw-progress-graph'), 'data-gw-progress-sheet')).toHaveLength(0)
    expect(hooksOf(hookOf(page, 'data-gw-progress-sheet'), 'data-gw-progress-pnode')).toHaveLength(0)
    expect(at(hookOf(page, 'data-gw-progress-sheet'))).toBeGreaterThan(at(hookOf(page, 'data-gw-progress-graph')))
    expect(at(hookOf(page, 'data-gw-progress-dock'))).toBeGreaterThan(at(hookOf(page, 'data-gw-progress-sheet')))
    expect(ruleWith('.gw-progress-sheet .gw-progress-node-calls')).toContain('position: static')
  })

  it('reads no media query in JS: the sheet is the one box at every width', () => {
    const queries: string[] = []
    withNarrow(true, () => pageOf(runningRun()), queries)
    withNarrow(false, () => pageOf(runningRun()), queries)
    expect(queries).toEqual([])
    const narrow = ruleWith('.gw-progress-sheet')!
    expect(narrow).toContain('max-height: min(72vh, 560px)')
    expect(narrow).toContain('overflow-y: auto')
    expect(ruleWith('.gw-progress-sheet')).not.toContain('overflow-x')
  })

  it('caps the sheet and gives it the page’s one scroll, so a phone never scrolls sideways', () => {
    const sheet = ruleWith('.gw-progress-sheet')!
    expect(sheet).toContain('max-height')
    expect(sheet).toContain('overflow-y: auto')
    expect(sheet).toContain('min-width: 0')
    const list = ruleWith('.gw-progress-sheet .gw-progress-node-calls')!
    expect(list).toContain('position: static')
    expect(list).toContain('max-height: none')
    expect(list).toContain('overflow-y: visible')
    expect(ruleWith('.gw-progress-sheet-node')).toContain('overflow-wrap: anywhere')
    const small = mediaBlock('max-width: 480px')
    expect(small).toMatch(/\.gw-progress-sheet \.gw-progress-log-row \{[^}]*grid-template-columns: 40px minmax\(0, 1fr\) auto auto/)
    expect(small).toMatch(/\.gw-progress-sheet \.gw-progress-log-time \{[^}]*display: inline/)
    const styled = styledClasses()
    for (const name of [
      'gw-progress-sheet',
      'gw-progress-sheet-head',
      'gw-progress-sheet-title',
      'gw-progress-sheet-hide',
      'gw-progress-sheet-group',
      'gw-progress-sheet-node',
      'gw-progress-sheet-tasks',
      'gw-progress-sheet-task',
      'gw-progress-sheet-task-word',
      'gw-progress-sheet-task-state',
    ]) expect(styled, name).toContain(name)
  })

  it('keeps the node’s one click: open, close, and open again — and the sheet follows it', () => {
    const view = mount(looseRun())
    const closed = onPhone(() => view())
    expect(hooksOf(closed, 'data-gw-progress-sheet')).toHaveLength(0)
    expect(attr(bodyOf(closed, 'u1_s2'), 'aria-expanded')).toBe('false')

    const opened = onPhone(() => clickNode(view, 'u1_s2'))
    expect(hooksOf(opened, 'data-gw-progress-sheet')).toHaveLength(1)
    expect(attr(bodyOf(opened, 'u1_s2'), 'aria-expanded')).toBe('true')
    expect(litNodes(opened)).toHaveLength(3)

    const closedAgain = onPhone(() => clickNode(view, 'u1_s2'))
    expect(hooksOf(closedAgain, 'data-gw-progress-sheet')).toHaveLength(0)
    expect(attr(bodyOf(closedAgain, 'u1_s2'), 'aria-expanded')).toBe('false')
    expect(litNodes(closedAgain)).toHaveLength(0)

    const third = onPhone(() => clickNode(view, 'u1_s2'))
    expect(hooksOf(third, 'data-gw-progress-sheet')).toHaveLength(1)
    expect(litNodes(third)).toHaveLength(3)
  })

  it('puts the sheet away from the sheet’s own control, on the same channel', () => {
    const view = mount(looseRun())
    const opened = onPhone(() => clickNode(view, 'u1_s2'))
    expect(litNodes(opened)).toHaveLength(3)
    const hide = hookOf(opened, 'data-gw-progress-sheet-hide')
    expect(hide.type).toBe('button')
    expect(attr(hide, 'type')).toBe('button')
    expect(textOf(hide)).toBe(zh('progress.panel.collapse'))
    expect(textOf(hookOf(opened, 'data-gw-progress-sheet'))).toContain(zh('progress.panel.calls'))
    ;(hide.props['onClick'] as () => void)()
    const closed = onPhone(() => view())
    expect(hooksOf(closed, 'data-gw-progress-sheet')).toHaveLength(0)
    expect(hooksOf(closed, 'data-gw-progress-node-calls')).toHaveLength(0)
    expect(litNodes(closed)).toHaveLength(0)
    expect(attr(bodyOf(closed, 'u1_s2'), 'aria-expanded')).toBe('false')
  })

  it('carries the verdict lines too, and asks nothing of a node with nothing to show', () => {
    const view = mount(rejectedRun())
    const opened = onPhone(() => clickNode(view, 'sum'))
    const list = callsOf(opened)
    expect(hooksOf(hookOf(opened, 'data-gw-progress-sheet'), 'data-gw-progress-node-calls')).toEqual([list])
    expect(attr(list, 'data-gw-progress-node-calls')).toBe('sum')
    expect(hooksOf(list, 'data-gw-progress-log-row')).toHaveLength(0)
    expect(hooksOf(list, 'data-gw-progress-node-rejected').map((row) => attr(row, 'data-gw-progress-node-rejected')))
      .toEqual(['drafts', 'stage', 'reason'])
    expect(hooksOf(list, 'data-gw-progress-node-rejected').map(textOf))
      .toEqual(['第 2 稿全被退回', '卡在复核', `最后不过：${REJECTED_REASON}`])

    const ends = mount(runningRun())
    const tapped = onPhone(() => {
      const page = ends()
      const start = nodesOf(page).find((node) => attr(node, 'data-gw-progress-pnode') === 'start')!
      ;(start.props['onClick'] as () => void)()
      return ends()
    })
    expect(hooksOf(tapped, 'data-gw-progress-sheet')).toHaveLength(0)
  })

  it('draws the calls bar in the page flow at its own height, with no measured height and no placeholder room', () => {
    expect(ruleWith('.gw-progress-sheet-room')).toBeUndefined()
    const roomOf = (page: unknown) => walk(page).filter((element) => classesOf(element).includes('gw-progress-sheet-room'))
    expect(roomOf(onPhone(() => pageOf(runningRun())))).toHaveLength(0)
    expect(roomOf(onPhone(() => clickNode(mount(runningRun()), 'plan')))).toHaveLength(0)
    expect(roomOf(withNarrow(false, () => clickNode(mount(runningRun()), 'plan')))).toHaveLength(0)
    for (const page of [onPhone(() => clickNode(mount(runningRun()), 'plan')), withNarrow(false, () => clickNode(mount(runningRun()), 'plan'))]) {
      const sheet = hookOf(page, 'data-gw-progress-sheet')
      expect(sheet.props.style, 'the sheet must not carry an inline height').toBeUndefined()
    }
    expect(ruleWith('.gw-progress-sheet')).toContain('max-height: min(72vh, 560px)')
    expect(ruleWith('.gw-progress-sheet')).toContain('overflow-y: auto')
  })

  it('opens the plan into a list of every task card, each with its own bar', () => {
    const opened = onPhone(() => clickNode(mount(runningRun()), 'plan'))
    const list = hooksOf(opened, 'data-gw-progress-sheet-tasks')
    expect(list).toHaveLength(1)
    expect(hooksOf(list[0]!, 'data-gw-progress-sheet-task').map((row) => attr(row, 'data-gw-progress-sheet-task'))).toEqual(['t1', 't2'])
    expect(hooksOf(list[0]!, 'data-gw-progress-sheet-task').map((row) => textOf(row)))
      .toEqual([`任务 1 · 建表 ${zh('progress.plan.done')}`, `任务 2 · 写文档 ${zh('progress.plan.running')}`])
    expect(hooksOf(list[0]!, 'data-gw-progress-block').length).toBe(4)
    const task = onPhone(() => clickNode(mount(runningRun()), 't1'))
    expect(hooksOf(task, 'data-gw-progress-sheet-tasks')).toHaveLength(0)
    expect(hooksOf(task, 'data-gw-progress-block').length).toBeGreaterThan(0)
    expect(hooksOf(task, 'data-gw-progress-node-calls').length).toBe(1)
  })

  it('words the sheet in both languages, and reads it at both widths', () => {
    expect(zh('progress.panel.calls')).toBe('调用')
    expect(en('progress.panel.calls')).toBe('Calls')
    expect(zh('progress.panel.collapse')).toBe('收起')
    expect(en('progress.panel.collapse')).toBe('Hide')
    expect(pageTexts(pageOf(runningRun(), { fillDraft: () => true }))).not.toContain(zh('progress.panel.calls'))
    const phone = onPhone(() => clickNode(mount(runningRun()), 'plan'))
    const copy = pageTexts(phone)
    expect(copy).toContain(zh('progress.panel.calls'))
    expect(copy).toContain(zh('progress.panel.collapse'))
  })
})

describe('the page manual: one question mark, five standing words, in both languages', () => {
  it('says what a lit wire means', () => {
    expect(zh('progress.panel.legend.traced')).toBe('亮线：点中那一步自己的连线')
    expect(en('progress.panel.legend.traced')).toBe("Lit wire: the traced step's own connections")
  })

  it('says what a dimmed wire means', () => {
    expect(zh('progress.panel.legend.untraced')).toBe('暗线：其余连线')
    expect(en('progress.panel.legend.untraced')).toBe('Dimmed wire: every other connection')
  })

  it('says the bars are the steps a task actually walked', () => {
    expect(zh('progress.panel.legend.rings')).toBe('任务卡上的横格：它真走过的步子（执行、检查、复核），走完一步绿一格')
    expect(en('progress.panel.legend.rings')).toBe('Bars on a task card: the steps it walked (execute, check, review) — green once finished')
  })

  it('says the three dots are the three acceptance frames', () => {
    expect(zh('progress.panel.legend.checks')).toBe('三点：三验，账面验·真机验·用户视角验')
    expect(en('progress.panel.legend.checks')).toBe('Three dots: ledger / real-machine / user-perspective checks')
  })

  it('says a dimmed dot means nothing was reported, never that it failed', () => {
    expect(zh('progress.panel.legend.pending')).toBe('暗色是没报到，不是没过')
    expect(en('progress.panel.legend.pending')).toBe('Dim means nothing was reported, never that it failed')
  })

  it('gives the dimmed legend dot a fallback, so a dead idle token still draws a ring', () => {
    const rule = ruleWith('.gw-progress-legend-dot[data-state="pending"]') ?? ''
    expect(rule).toContain('--dsw-alias-state-idle-primary')
    expect(rule).toContain('--dsw-alias-label-primary')
    expect(rule).toContain('Canvas')
  })

  it('folds the manual behind a question mark, closed by default', () => {
    const opened = clickNode(mount(runningRun()), 't1')
    const box = hookOf(opened, 'data-gw-progress-legend-box')
    expect(box.type).toBe('details')
    expect(box.props['open']).toBeUndefined()
    const help = hookOf(box, 'data-gw-progress-legend-help')
    expect(help.type).toBe('summary')
    expect(textOf(help)).toBe('?')
    expect(attr(help, 'aria-label')).toBe(zh('progress.panel.legend.help'))
    expect(hooksOf(box, 'data-gw-progress-legend')).toHaveLength(1)
    expect(walk(box).filter((element) => classesOf(element).includes('gw-progress-legend-item'))).toHaveLength(5)
  })

  it('prints the manual once a node is opened, and only then', () => {
    const closed = pageOf(runningRun())
    expect(hooksOf(closed, 'data-gw-progress-legend')).toHaveLength(0)
    for (const text of pageTexts(closed)) {
      expect(text).not.toContain('点中那一步自己的连线')
      expect(text).not.toContain('其余连线')
    }
    const opened = clickNode(mount(runningRun()), 't1')
    const legend = hookOf(opened, 'data-gw-progress-legend')
    const copy = textOf(legend)
    expect(copy).toContain('亮线：点中那一步自己的连线')
    expect(copy).toContain('暗线：其余连线')
    expect(copy).toContain('任务卡上的横格：它真走过的步子（执行、检查、复核），走完一步绿一格')
    expect(copy).toContain('三点：三验，账面验·真机验·用户视角验')
    expect(copy).toContain('暗色是没报到，不是没过')
  })
})

describe('汇总不提前亮：真实事件样本（会话 ffba6eca）', () => {
  const FIXTURE = JSON.parse(readFileSync(new URL('./fixtures/panel-fixes-37-real-events.json', import.meta.url), 'utf8')) as {
    events: Array<Record<string, unknown>>
  }
  const namesLeg = (label: string): boolean => /执行|检查|复核|规划|汇总|execute|check|review|plan|summarize/iu.test(label)

  function sampleRun(): ProgressRun {
    const [run] = progress.fold(FIXTURE.events)
    expect(run, 'the fixture must fold into one run').toBeDefined()
    return run!
  }

  it('folds the sample with no summary row and no end', () => {
    const run = sampleRun()
    expect(run.members).toHaveLength(8)
    expect(run.summaryFinalDraft).toBeUndefined()
    expect(run.summaryRejected).toBeUndefined()
    expect(run.stopReason).toBeUndefined()
    expect(run.members.filter((row) => !namesLeg(row.label))).toHaveLength(4)
    expect(run.members.filter((row) => namesLeg(row.label))).toHaveLength(4)
  })

  it('leaves 汇总 / 验收 / 终点 unlit while task 2 is still running', () => {
    const graph = progress.derivePanelGraph(sampleRun(), zh)
    const byId = (id: string): PanelNode => {
      const found = graph.nodes.find((node) => node.id === id)
      expect(found).toBeDefined()
      return found!
    }
    expect(byId('sum').state).toBe('pending')
    expect(byId('sum').current).toBe(false)
    expect(byId('accept').state).toBe('pending')
    expect(byId('end').state).toBe('pending')
    expect(byId('sum').calls).toEqual([])
    expect(byId('sum').openable).toBe(false)
    expect(byId('t2').current).toBe(true)
    expect(graph.at).toBe(3)
    expect(graph.stuck).toBeUndefined()
    expect(byId('t1').state).toBe('done')
  })

  it('renders that reading: 汇总 dark, 任务 2 the only current card', () => {
    const page = pageOf(sampleRun())
    const cards = nodesOf(page)
    expect(cards.map((node) => [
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
    expect(cards.filter((node) => attr(node, 'data-current') === 'true')).toHaveLength(1)
    expect(hooksOf(page, 'data-gw-progress-stuck')).toHaveLength(0)
  })

  it('keeps a foreign call from lighting the box it lands in, wherever it lands', () => {
    const run = runOf('外来行', [
      member(1, '执行', '任务 1 · 建表', undefined, 0),
      member(1_000_000, '外部子代理', '外部子代理', 'failed', 1),
    ])
    const graph = progress.derivePanelGraph(run, zh)
    const sum = graph.nodes.find((node) => node.id === 'sum')!
    expect(sum.calls.map((row) => row.label)).toEqual(['外部子代理'])
    expect(sum.state).toBe('pending')
    expect(sum.current).toBe(false)
    expect(graph.stuck).toBeUndefined()
    expect(graph.nodes.filter((node) => node.current).map((node) => node.id)).toEqual(['t1_s1'])
  })

  it('marks a foreign row by `EXTERNAL_SEQ_BASE`, the boundary the bridge allocates from', () => {
    const boxState = (seq: number): string => {
      const run = runOf('外来行边界', [
        member(1, '执行', '任务 1 · 建表', 'completed', 0),
        member(seq, '顺手一行', '顺手一行', 'failed', 1),
      ])
      return progress.derivePanelGraph(run, zh).nodes.find((node) => node.id === 'sum')!.state
    }
    expect(boxState(EXTERNAL_SEQ_BASE)).toBe('pending')
    expect(boxState(EXTERNAL_SEQ_BASE - 1)).toBe('failed')
  })

  it('does not let an open foreign call take the reader’s place from the running task', () => {
    const run = runOf('外来行开着', [
      member(1, '执行', '任务 1 · 建表', undefined, 0),
      member(1_000_000, '外部子代理', '外部子代理', undefined, 1),
    ])
    const graph = progress.derivePanelGraph(run, zh)
    expect(graph.nodes.filter((node) => node.current).map((node) => node.id)).toEqual(['t1_s1'])
    expect(graph.nodes.find((node) => node.id === 'sum')!.state).toBe('pending')
  })
})
