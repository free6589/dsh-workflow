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

interface ProgressRun {
  runId: string
  name: string
  anchorSeq: number
  members: ProgressMember[]
  details: unknown[]
  plan?: ProgressPlanTask[]
  stopReason?: string
  summaryFinalDraft?: number
  summaryRejected?: { drafts: number, stage: string, reason: string }
}

interface ProgressPlanTask { id: string, phase: string }

type Translator = (key: string, params?: Record<string, unknown>) => string

interface PanelStep { key: string, state: string }

interface PanelCheck { key: string, state: string }

interface PanelSubtask {
  taskId: string
  taskNumber?: number
  seq: number
  leg?: string
  attempt: number
}

interface PanelNode {
  id: string
  kind: string
  level: number
  label: string
  state: string
  current: boolean
  calls: ProgressMember[]
  openable: boolean
  steps?: PanelStep[]
  checks?: PanelCheck[]
  rejected?: { drafts: number, stage: string, reason: string }
  subtask?: PanelSubtask
}

interface PanelEdge { from: string, to: string, kind: string }

interface PanelGraph {
  state: string
  mermaid: string
  nodes: PanelNode[]
  edges: PanelEdge[]
  headline: { at: number, total: number, remaining: number, eta?: { ms: number, basis: number } }
  at: number
  total: number
  remaining: number
  checks: PanelCheck[]
  final?: { draft: number, seq: number }
  stuck?: { nodeId: string, at: number, kind: string, role?: string, attempt?: number, drafts?: number }
}

interface ParsedPanel {
  direction: string
  nodes: Array<{ id: string, label: string, shape: string }>
  edges: Array<{ from: string, to: string }>
}

interface Bundle {
  DSH_WORKFLOW_DICT: Record<string, Dict>
  DSH_WORKFLOW_INTERNALS: { translator: (locale: string) => Translator }
  DSH_WORKFLOW_PROGRESS: {
    component: (props: Record<string, unknown>) => unknown
    css: string
    fold: (records: ReadonlyArray<Record<string, unknown>>) => ProgressRun[]
    derivePanelGraph: (run: ProgressRun, t?: Translator) => PanelGraph
    panelMermaid: (graph: PanelGraph) => string
    parsePanelMermaid: (text: string) => ParsedPanel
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
      const set = (next: unknown) => {
        cells.cells[at] = typeof next === 'function' ? (next as (value: unknown) => unknown)(cells.cells[at]) : next
      }
      return [cells.cells[at], set]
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

function attr(element: Element, name: string): string | undefined {
  const value = element.props[name]
  if (value === undefined || value === null) return undefined
  return String(value)
}

const bundle = loadBundle()
const progress = bundle.DSH_WORKFLOW_PROGRESS
const zh = bundle.DSH_WORKFLOW_INTERNALS.translator('zh')
const en = bundle.DSH_WORKFLOW_INTERNALS.translator('en')

const BASE = new Date(2026, 10, 25, 8, 2).getTime()

function member(
  seq: number,
  label: string,
  phase: string | undefined,
  outcome: string | undefined,
  order: number,
  startedAt: number = BASE + seq * 60_000,
  endedAt: number = BASE + seq * 60_000 + 20_000,
): ProgressMember {
  return {
    seq,
    label,
    ...phase === undefined ? {} : { phase },
    childId: `child-${seq}`,
    order,
    startedAt,
    ...outcome === undefined ? {} : { endedAt, outcome },
  }
}

function twoTaskRun(): ProgressRun {
  return {
    runId: 'r-panel-running',
    name: '任务团队 · 2 个任务',
    anchorSeq: 1,
    members: [
      member(1, '规划助手', '规划', 'completed', 0),
      member(2, '执行', '任务 1 · 建表', 'failed', 1),
      member(3, '执行', '任务 1 · 建表', 'completed', 2),
      member(4, '检查', '任务 1 · 建表', 'completed', 3),
      member(5, '执行', '任务 2 · 写文档', undefined, 4),
    ],
    details: [],
  }
}

function plannedRun(): ProgressRun {
  const run = twoTaskRun()
  run.plan = [
    { id: 'task-1', phase: '任务 1 · 建表' },
    { id: 'task-2', phase: '任务 2 · 写文档' },
    { id: 'task-3', phase: '任务 3 · 部署' },
  ]
  return run
}

function endedEarlyRun(): ProgressRun {
  return {
    runId: 'r-panel-ended-early',
    name: '任务团队 · 1 个任务',
    anchorSeq: 1,
    members: [member(1, '规划助手', '规划', 'completed', 0)],
    details: [],
    stopReason: 'cancelled',
  }
}

function finishedRun(): ProgressRun {
  return {
    runId: 'r-panel-done',
    name: '任务团队 · 1 个任务',
    anchorSeq: 1,
    members: [
      member(1, '规划助手', '规划', 'completed', 0),
      member(2, '执行', '任务 1 · 建表', 'completed', 1),
      member(3, '检查', '任务 1 · 建表', 'completed', 2),
      member(4, '复核', '任务 1 · 建表', 'completed', 3),
      member(5, '汇总·第1稿', '汇总', 'completed', 4),
    ],
    details: [],
    stopReason: 'completed',
    summaryFinalDraft: 1,
  }
}

function failedRun(): ProgressRun {
  return {
    runId: 'r-panel-failed',
    name: '任务团队 · 1 个任务',
    anchorSeq: 1,
    members: [
      member(1, '规划助手', '规划', 'completed', 0),
      member(2, '执行', '任务 1 · 建表', 'completed', 1),
      member(3, '检查', '任务 1 · 建表', 'failed', 2),
    ],
    details: [],
    stopReason: 'error',
  }
}

function recoveredRun(): ProgressRun {
  return {
    runId: 'r-panel-recovered',
    name: '任务团队 · 1 个任务',
    anchorSeq: 1,
    members: [
      member(1, '规划助手', '规划', 'completed', 0),
      member(2, '执行', '任务 1 · 建表', 'failed', 1),
      member(3, '执行', '任务 1 · 建表', 'completed', 2),
      member(4, '检查', '任务 1 · 建表', 'failed', 3),
      member(5, '检查', '任务 1 · 建表', 'completed', 4),
    ],
    details: [],
    stopReason: 'completed',
  }
}

function blockedRun(): ProgressRun {
  return {
    runId: 'r-panel-blocked',
    name: '任务团队 · 1 个任务',
    anchorSeq: 1,
    members: [
      member(1, '规划助手', '规划', 'completed', 0),
      member(2, '执行', '任务 1 · 建表', undefined, 1),
    ],
    details: [],
    stopReason: 'error',
  }
}

function rejectedRun(): ProgressRun {
  return {
    runId: 'r-panel-rejected',
    name: '任务团队 · 1 个任务',
    anchorSeq: 1,
    members: [
      member(1, '规划助手', '规划', 'completed', 0),
      member(2, '执行', '任务 1 · 建表', 'completed', 1),
    ],
    details: [],
    stopReason: 'error',
    summaryRejected: { drafts: 3, stage: 'check', reason: 'cites "x", which the report lacks' },
  }
}

function cancelledRun(): ProgressRun {
  return {
    runId: 'r-panel-cancelled',
    name: '任务团队 · 1 个任务',
    anchorSeq: 1,
    members: [
      member(1, '规划助手', '规划', 'completed', 0),
      member(2, '执行', '任务 1 · 建表', 'failed', 1),
    ],
    details: [],
    stopReason: 'cancelled',
  }
}

function waitingRun(): ProgressRun {
  return { runId: 'r-panel-waiting', name: '任务团队 · 0 个任务', anchorSeq: 1, members: [], details: [] }
}

function checksRun(): ProgressRun {
  return {
    runId: 'r-panel-checks',
    name: '任务团队 · 2 个任务',
    anchorSeq: 1,
    members: [
      member(1, '规划助手', '规划', 'completed', 0),
      member(2, '检查', '任务 1 · 建表', 'completed', 1),
      member(3, '复核', '任务 1 · 建表', 'completed', 2),
      member(4, '执行', '任务 1 · 真机 隔离', 'completed', 3),
      member(5, '人验', '任务 1 · 建表', 'completed', 4),
      member(6, '执行', '任务 1 · 对账', 'failed', 5),
      member(7, '执行', '任务 2 · 真机隔离', undefined, 6),
    ],
    details: [],
  }
}

function recoveredCheckRun(): ProgressRun {
  return {
    runId: 'r-panel-checks-recovered',
    name: '任务团队 · 1 个任务',
    anchorSeq: 1,
    members: [
      member(1, '规划助手', '规划', 'completed', 0),
      member(2, '执行', '任务 1 · 对账', 'failed', 1),
      member(3, '执行', '任务 1 · 对账', 'completed', 2),
    ],
    details: [],
  }
}

function latinLedgerRun(): ProgressRun {
  return {
    runId: 'r-panel-ledger-latin',
    name: '任务团队 · 1 个任务',
    anchorSeq: 1,
    members: [
      member(1, '规划助手', '规划', 'completed', 0),
      member(2, '执行', '任务 1 · reconciliation', 'completed', 1),
    ],
    details: [],
  }
}

function guardianRun(): ProgressRun {
  return {
    runId: 'r-panel-guardian',
    name: '任务团队 · 1 个任务',
    anchorSeq: 1,
    members: [
      member(1, '规划助手', '规划', 'completed', 0),
      member(2, 'Guardian 判停', 'Guardian', undefined, 1),
    ],
    details: [],
  }
}

function etaGapRun(): ProgressRun {
  const run = twoTaskRun()
  delete run.members[0]!.endedAt
  return run
}

function replannedRun(): ProgressRun {
  const run = finishedRun()
  run.members.push(member(6, '执行', '任务 3 · 部署', 'completed', 5))
  run.members.push(member(7, '检查', '任务 3 · 部署', 'completed', 6))
  return run
}

function graphOf(run: ProgressRun, t: Translator = zh): PanelGraph {
  return progress.derivePanelGraph(run, t)
}

function boxOf(graph: PanelGraph, id: string): PanelNode {
  const found = graph.nodes.find((node) => node.id === id)
  expect(found, `no box ${id}`).toBeDefined()
  return found!
}

function lightsOf(lights: Array<{ key: string, state: string }> | undefined): string[] {
  return (lights === undefined ? [] : lights).map((light) => `${light.key}:${light.state}`)
}

function reachableFrom(graph: PanelGraph, id: string): Set<string> {
  const seen = new Set<string>([id])
  let grew = true
  while (grew) {
    grew = false
    for (const edge of graph.edges) {
      if (!seen.has(edge.from) || seen.has(edge.to)) continue
      seen.add(edge.to)
      grew = true
    }
  }
  return seen
}

function renderer(props: Record<string, unknown>): () => unknown {
  const cells: unknown[] = []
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

function pageOf(run: ProgressRun | undefined, extra: Record<string, unknown> = {}): () => unknown {
  const snapshot = run === undefined ? { runs: [], activeRun: undefined } : { runs: [run], activeRun: run }
  return renderer({
    t: zh,
    progressT: zh,
    useWorkflowProgress: (select: (value: unknown) => unknown) => select(snapshot),
    ...extra,
  })
}

describe('the fork is seven levels, one box a place', () => {
  it('always draws all seven levels, in level order then recorded order', () => {
    const graph = graphOf(twoTaskRun())
    expect(graph.state).toBe('running')
    expect(graph.nodes.map((node) => node.id))
      .toEqual(['start', 'plan', 't1', 't2', 't1_s2', 't1_s3', 't1_s4', 't2_s5', 'sum', 'accept', 'end'])
    expect(graph.nodes.map((node) => node.kind))
      .toEqual(['start', 'plan', 'task', 'task', 'sub', 'sub', 'sub', 'sub', 'summarize', 'accept', 'end'])
    expect(graph.nodes.map((node) => node.level)).toEqual([0, 1, 2, 2, 3, 3, 3, 3, 4, 5, 6])
    expect(graph.nodes.map((node) => node.label))
      .toEqual(['起点', '规划', '任务 1 · 建表', '任务 2 · 写文档', '执行', '执行 · 第 2 遍', '检查', '执行', '汇总', '验收', '终点'])
    expect(graphOf(waitingRun()).nodes.map((node) => node.id)).toEqual(['start', 'plan', 'sum', 'accept', 'end'])
    expect(graphOf(waitingRun()).nodes.map((node) => node.state))
      .toEqual(['done', 'pending', 'pending', 'pending', 'pending'])
  })

  it('groups the work by the plan task its phase names, one group for the work that names none', () => {
    const graph = graphOf(twoTaskRun())
    const many = graphOf({
      runId: 'r-order',
      name: '任务团队 · 3 个任务',
      anchorSeq: 1,
      members: [
        member(1, '规划助手', '规划', 'completed', 0),
        member(2, '执行', '任务 10 · 最后', 'completed', 1),
        member(3, '执行', '任务 2 · 中间', 'completed', 2),
        member(4, '执行', undefined, 'completed', 3),
        member(5, '检查', undefined, 'completed', 4),
      ],
      details: [],
    })
    expect(many.nodes.filter((node) => node.kind === 'task').map((node) => node.id)).toEqual(['t2', 't10', 'u1'])
    expect(many.nodes.filter((node) => node.kind === 'task').map((node) => node.label))
      .toEqual(['任务 2 · 中间', '任务 10 · 最后', '执行'])
    expect(boxOf(graph, 't1').calls.map((row) => row.seq)).toEqual([2, 3, 4])
    expect(graph.nodes.filter((node) => node.kind === 'sub').map((node) => node.id))
      .toEqual(['t1_s2', 't1_s3', 't1_s4', 't2_s5'])
  })

  it('marks exactly one box as the reader’s place, and numbers the headline by its level', () => {
    const graph = graphOf(twoTaskRun())
    expect(graph.nodes.filter((node) => node.current).map((node) => node.id)).toEqual(['t2_s5'])
    expect([graph.at, graph.total, graph.remaining]).toEqual([4, 7, 3])
    expect(graph.headline.at).toBe(4)
    expect(graph.headline.total).toBe(7)
    expect(graph.headline.remaining).toBe(3)
    expect(graphOf(waitingRun()).at).toBe(1)
    expect(graphOf(failedRun()).at).toBe(3)
    expect(graphOf(rejectedRun()).at).toBe(5)
    expect(graphOf(finishedRun()).at).toBe(7)
    expect(graphOf(finishedRun()).nodes.filter((node) => node.current).map((node) => node.id)).toEqual(['end'])
  })

  it('draws the edges of the fork, and no others', () => {
    const graph = graphOf(twoTaskRun())
    expect(graph.edges.map((edge) => `${edge.from} -> ${edge.to} (${edge.kind})`)).toEqual([
      'start -> plan (chain)',
      'plan -> t1 (fork)',
      'plan -> t2 (fork)',
      't1 -> t1_s2 (branch)',
      't1_s2 -> sum (join)',
      't1 -> t1_s3 (branch)',
      't1_s3 -> sum (join)',
      't1 -> t1_s4 (branch)',
      't1_s4 -> sum (join)',
      't2 -> t2_s5 (branch)',
      't2_s5 -> sum (join)',
      'sum -> accept (chain)',
      'accept -> end (chain)',
    ])
    const ids = new Set(graph.nodes.map((node) => node.id))
    for (const edge of graph.edges) {
      expect(ids.has(edge.from), edge.from).toBe(true)
      expect(ids.has(edge.to), edge.to).toBe(true)
    }
    const bare = graphOf({
      runId: 'r-bare',
      name: '任务团队 · 1 个任务',
      anchorSeq: 1,
      members: [
        member(1, '规划助手', '规划', 'completed', 0),
        member(2, '执行', '任务 1 · 建表', undefined, 1),
      ],
      details: [],
    })
    expect(bare.nodes.find((node) => node.id === 'sum')!.calls).toEqual([])
    const waiting = graphOf(waitingRun())
    expect(waiting.nodes).toHaveLength(5)
    expect(waiting.edges.map((edge) => `${edge.from} -> ${edge.to} (${edge.kind})`)).toEqual([
      'start -> plan (chain)',
      'plan -> sum (chain)',
      'sum -> accept (chain)',
      'accept -> end (chain)',
    ])
    expect(reachableFrom(waiting, 'start').size).toBe(waiting.nodes.length)
    const trunk = graphOf({
      runId: 'r-trunk',
      name: '任务团队 · 0 个任务',
      anchorSeq: 1,
      members: [
        member(1, '规划助手', '规划', 'completed', 0),
        member(2, '汇总助手', '汇总', 'completed', 1),
      ],
      details: [],
      stopReason: 'completed',
    })
    expect(trunk.nodes.filter((node) => node.kind === 'task' || node.kind === 'sub')).toEqual([])
    expect(trunk.edges.map((edge) => `${edge.from} -> ${edge.to} (${edge.kind})`)).toEqual([
      'start -> plan (chain)',
      'plan -> sum (chain)',
      'sum -> accept (chain)',
      'accept -> end (chain)',
    ])
    expect(reachableFrom(trunk, 'start').size).toBe(trunk.nodes.length)
    expect(graph.edges.filter((edge) => edge.from === 'plan' && edge.to === 'sum')).toEqual([])
    expect(progress.panelMermaid(graph)).not.toContain('plan --> sum')
    expect(reachableFrom(graph, 'start').size).toBe(graph.nodes.length)
  })

  it('carries the shipped draft, and the all-rejected verdict on the one summary box', () => {
    expect(graphOf(finishedRun()).final).toEqual({ draft: 1, seq: 5 })
    expect(graphOf(twoTaskRun()).final).toBeUndefined()
    const rejected = boxOf(graphOf(rejectedRun()), 'sum')
    expect(rejected.rejected).toEqual({ drafts: 3, stage: 'check', reason: 'cites "x", which the report lacks' })
    expect(rejected.calls).toEqual([])
    expect(rejected.openable).toBe(true)
    expect(rejected.state).toBe('failed')
  })
})

describe('a declared plan收进任务卡', () => {
  function carried(graph: PanelGraph): number[] {
    const seqs: number[] = []
    for (const node of graph.nodes) {
      if (node.kind !== 'plan' && node.kind !== 'task' && node.kind !== 'summarize') continue
      for (const row of node.calls) seqs.push(row.seq)
    }
    return seqs.sort((left, right) => left - right)
  }

  it('draws one card per planned task, including the one no call reached, and no branch at all', () => {
    const graph = graphOf(plannedRun())
    expect(graph.nodes.map((node) => node.id))
      .toEqual(['start', 'plan', 't1', 't2', 't3', 'sum', 'accept', 'end'])
    expect(graph.nodes.filter((node) => node.kind === 'sub')).toHaveLength(0)
    expect(graph.total).toBe(7)
    expect(graph.nodes.some((node) => node.level === 3)).toBe(false)
    const pending = boxOf(graph, 't3')
    expect(pending.label).toBe('任务 3 · 部署')
    expect(pending.calls).toEqual([])
    expect(pending.state).toBe('pending')
    expect(pending.openable).toBe(false)
    expect(boxOf(graph, 't1').calls.map((row) => row.seq)).toEqual([2, 3, 4])
    expect(boxOf(graph, 't2').calls.map((row) => row.seq)).toEqual([5])
    expect(carried(graph)).toEqual([1, 2, 3, 4, 5])
  })

  it('keeps 执行/检查/复核 as the card’s own bar, and puts nothing run-level on it', () => {
    const graph = graphOf(plannedRun())
    expect(lightsOf(boxOf(graph, 't1').steps)).toEqual(['execute:done', 'check:done'])
    expect(lightsOf(boxOf(graph, 't2').steps))
      .toEqual(['execute:doing', 'check:pending', 'review:pending'])
    expect(lightsOf(boxOf(graph, 't3').steps))
      .toEqual(['execute:pending', 'check:pending', 'review:pending'])
    for (const node of graph.nodes.filter((box) => box.kind === 'task')) {
      expect(node.steps!.length).toBeGreaterThan(0)
      expect(node.steps!.length).toBeLessThanOrEqual(3)
    }
    for (const node of graph.nodes.filter((box) => box.kind !== 'task')) expect(node.steps).toBeUndefined()
    const broken = graphOf({ ...failedRun(), plan: [{ id: 'task-1', phase: '任务 1 · 建表' }] })
    expect(lightsOf(boxOf(broken, 't1').steps)).toEqual(['execute:done', 'check:failed'])
  })

  it('wires every card to the summary on one join, and draws no other wire', () => {
    const graph = graphOf(plannedRun())
    expect(graph.edges.map((edge) => `${edge.from} -> ${edge.to} (${edge.kind})`)).toEqual([
      'start -> plan (chain)',
      'plan -> t1 (fork)',
      'plan -> t2 (fork)',
      'plan -> t3 (fork)',
      't1 -> sum (join)',
      't2 -> sum (join)',
      't3 -> sum (join)',
      'sum -> accept (chain)',
      'accept -> end (chain)',
    ])
    const ids = new Set(graph.nodes.map((node) => node.id))
    for (const edge of graph.edges) {
      expect(ids.has(edge.from), edge.from).toBe(true)
      expect(ids.has(edge.to), edge.to).toBe(true)
    }
    expect(reachableFrom(graph, 'start').size).toBe(graph.nodes.length)
    expect(graph.mermaid).toContain('  t3("任务 3 · 部署")')
    expect(graph.mermaid).not.toContain('_s')
  })

  it('gives work the plan did not name a card of its own, and drops no row', () => {
    const run = plannedRun()
    run.members.push(member(6, '执行', '任务 3 · 部署', 'completed', 5))
    run.members.push(member(7, '执行', '任务 9 · 计划外', 'completed', 6))
    const graph = graphOf(run)
    expect(graph.nodes.filter((node) => node.kind === 'task').map((node) => node.id))
      .toEqual(['t1', 't2', 't3', 't9'])
    expect(carried(graph)).toEqual([1, 2, 3, 4, 5, 6, 7])
  })

  it('keeps the shape it drew before when no plan was announced', () => {
    const run = twoTaskRun()
    expect(run.plan).toBeUndefined()
    const graph = graphOf(run)
    expect(graph.nodes.map((node) => node.id))
      .toEqual(['start', 'plan', 't1', 't2', 't1_s2', 't1_s3', 't1_s4', 't2_s5', 'sum', 'accept', 'end'])
    expect(graph.nodes.filter((node) => node.kind === 'sub')).toHaveLength(4)
    expect(graphOf({ ...twoTaskRun(), plan: [] }).nodes.map((node) => node.id))
      .toEqual(graph.nodes.map((node) => node.id))
    expect(graphOf({ ...twoTaskRun(), plan: [] }).edges).toEqual(graph.edges)
  })
})

describe('every row lands in exactly one owning box', () => {
  function owned(graph: PanelGraph): number[] {
    const seqs = []
    for (const node of graph.nodes) {
      if (node.kind !== 'plan' && node.kind !== 'task' && node.kind !== 'summarize') continue
      for (const row of node.calls) seqs.push(row.seq)
    }
    return seqs.sort((left, right) => left - right)
  }

  it('keeps every declared call, once, and drops no row from the picture', () => {
    for (const run of [twoTaskRun(), finishedRun(), failedRun(), blockedRun(), rejectedRun(), checksRun()]) {
      const declared = run.members.map((row) => row.seq).sort((left, right) => left - right)
      expect(owned(graphOf(run))).toEqual(declared)
    }
  })

  it('gives each branch exactly one row, and the task it hangs under all of them', () => {
    const graph = graphOf(twoTaskRun())
    const subs = graph.nodes.filter((node) => node.kind === 'sub')
    for (const sub of subs) expect(sub.calls).toHaveLength(1)
    expect(subs.map((sub) => sub.calls[0]!.seq)).toEqual([2, 3, 4, 5])
    expect(subs.map((sub) => sub.subtask)).toEqual([
      { taskId: 't1', taskNumber: 1, seq: 2, leg: 'execute', attempt: 1 },
      { taskId: 't1', taskNumber: 1, seq: 3, leg: 'execute', attempt: 2 },
      { taskId: 't1', taskNumber: 1, seq: 4, leg: 'check', attempt: 1 },
      { taskId: 't2', taskNumber: 2, seq: 5, leg: 'execute', attempt: 1 },
    ])
    for (const sub of subs) expect(sub.openable).toBe(true)
    expect(subs.map((sub) => sub.label))
      .toEqual(['执行', '执行 · 第 2 遍', '检查', '执行'])
    expect(subs.map((sub) => sub.state)).toEqual(['failed', 'done', 'done', 'doing'])
  })

  it('keeps a row that names no leg in the box the run had already reached', () => {
    const guarded = graphOf(guardianRun())
    expect(owned(guarded)).toEqual([1])
    const middle = graphOf({
      runId: 'r-middle',
      name: '任务团队 · 1 个任务',
      anchorSeq: 1,
      members: [
        member(1, '规划助手', '规划', 'completed', 0),
        member(2, '执行', '任务 1 · 建表', 'completed', 1),
        member(3, '随手一笔', undefined, 'completed', 2),
        member(4, '检查', '任务 1 · 建表', 'completed', 3),
        member(5, '汇总助手', '汇总', 'completed', 4),
        member(6, '收尾一句', undefined, 'completed', 5),
      ],
      details: [],
      stopReason: 'completed',
    })
    expect(owned(middle)).toEqual([1, 2, 3, 4, 5, 6])
    expect(boxOf(middle, 'plan').calls.map((row) => row.seq)).toEqual([1])
    expect(boxOf(middle, 't1').calls.map((row) => row.seq)).toEqual([2, 3, 4])
    expect(boxOf(middle, 'sum').calls.map((row) => row.seq)).toEqual([5, 6])
    expect(boxOf(middle, 't1_s3').label).toBe('随手一笔')
  })
})

describe('the three-step bar of a task, and the three acceptance frames of the run', () => {
  it('folds the bar from the task’s own work legs, and prints its own name verbatim', () => {
    const graph = graphOf(twoTaskRun())
    expect(lightsOf(boxOf(graph, 't1').steps)).toEqual(['execute:done', 'check:done'])
    expect(lightsOf(boxOf(graph, 't2').steps))
      .toEqual(['execute:doing', 'check:pending', 'review:pending'])
    for (const node of graph.nodes.filter((box) => box.kind === 'task')) {
      expect(node.steps!.length).toBeLessThanOrEqual(3)
    }
    for (const node of graph.nodes.filter((box) => box.kind !== 'task')) expect(node.steps).toBeUndefined()
    expect(progress.panelMermaid(graphOf(twoTaskRun(), en))).toContain('  t1("任务 1 · 建表")')
  })

  it('reads full once the task settled: a step nobody walked is not a hole in the bar', () => {
    const graph = graphOf(twoTaskRun())
    expect(boxOf(graph, 't1').state).toBe('done')
    expect(lightsOf(boxOf(graph, 't1').steps)).toEqual(['execute:done', 'check:done'])
    expect(lightsOf(boxOf(graph, 't2').steps)).toHaveLength(3)
    const failed = graphOf(failedRun())
    expect(lightsOf(boxOf(failed, 't1').steps)).toEqual(['execute:done', 'check:failed'])
    expect(lightsOf(boxOf(graphOf(finishedRun()), 't1').steps))
      .toEqual(['execute:done', 'check:done', 'review:done'])
  })

  it('does not colour a recovered failure as a failure, in the bar or in the stuck verdict', () => {
    expect(lightsOf(boxOf(graphOf(recoveredRun()), 't1').steps))
      .toEqual(['execute:done', 'check:done'])
    expect(graphOf(recoveredRun()).stuck).toBeUndefined()
    expect(boxOf(graphOf(recoveredRun()), 't1_s2').state).toBe('failed')
    expect(boxOf(graphOf(recoveredRun()), 't1').state).toBe('done')
  })

  it('does not mark acceptance complete while any required frame is missing or failed', () => {
    const completedWithoutScreens = graphOf(finishedRun())
    expect(boxOf(completedWithoutScreens, 'accept').state).toBe('pending')

    const failedLedger = graphOf(checksRun())
    expect(boxOf(failedLedger, 'accept').state).toBe('failed')
  })

  it('lights the three frames from the rows that reported them, and from nothing else', () => {
    const graph = graphOf(checksRun())
    expect(lightsOf(graph.checks))
      .toEqual(['ledger:failed', 'isolated:doing', 'human:done'])
    expect(lightsOf(boxOf(graph, 'accept').checks)).toEqual(lightsOf(graph.checks))
    expect(lightsOf(graphOf(waitingRun()).checks))
      .toEqual(['ledger:pending', 'isolated:pending', 'human:pending'])
    expect(lightsOf(graphOf(recoveredCheckRun()).checks)[0]).toBe('ledger:done')
    expect(lightsOf(graphOf(latinLedgerRun()).checks)[0]).toBe('ledger:done')
    expect(lightsOf(graphOf(latinLedgerRun()).checks)[1]).toBe('isolated:pending')
  })
})

describe('the remaining time is measured by level, never invented', () => {
  it('says nothing when no level was measured', () => {
    expect(graphOf(waitingRun()).headline.eta).toBeUndefined()
    expect(graphOf(etaGapRun()).headline.eta).toBeUndefined()
  })

  it('averages the measured level spans and multiplies by the levels still ahead', () => {
    expect(graphOf(twoTaskRun()).headline.eta).toEqual({ ms: 60_000, basis: 1 })
    expect(graphOf(rejectedRun()).headline.eta).toBeUndefined()
  })

  it('counts the basis in levels, matching the tooltip copy', () => {
    const running = graphOf(twoTaskRun())
    expect(running.nodes.filter((node) => node.state === 'done' && node.calls.length > 0).length)
      .toBeGreaterThanOrEqual(running.headline.eta?.basis ?? 0)
    expect(running.headline.eta?.basis).toBe(1)
    expect(graphOf(rejectedRun()).headline.eta?.basis).toBeUndefined()
    expect(zh('progress.panel.etaBasis', { n: 2 })).toBe('按 2 个已完成层的实测耗时推算')
    expect(zh('progress.panel.etaBasisOne')).toBe('只按 1 个已完成层的实测耗时推算')
    expect(en('progress.panel.etaBasis', { n: 2 })).toBe('from the 2 finished levels actually measured')
    expect(en('progress.panel.etaBasisOne')).toBe('from the one finished level actually measured')
  })

  it('says nothing when there is nothing left to walk', () => {
    expect(graphOf(finishedRun()).remaining).toBe(0)
    expect(graphOf(finishedRun()).headline.eta).toBeUndefined()
  })
})

describe('the mermaid text is the structure', () => {
  it('writes `flowchart LR`, one node a line, then one edge a line, two-space indented', () => {
    expect(progress.panelMermaid(graphOf(twoTaskRun()))).toBe([
      'flowchart LR',
      '  start(["起点"])',
      '  plan(["规划"])',
      '  t1("任务 1 · 建表")',
      '  t2("任务 2 · 写文档")',
      '  t1_s2["执行"]',
      '  t1_s3["执行 · 第 2 遍"]',
      '  t1_s4["检查"]',
      '  t2_s5["执行"]',
      '  sum(["汇总"])',
      '  accept(["验收"])',
      '  finish(["终点"])',
      '  start --> plan',
      '  plan --> t1',
      '  plan --> t2',
      '  t1 --> t1_s2',
      '  t1_s2 --> sum',
      '  t1 --> t1_s3',
      '  t1_s3 --> sum',
      '  t1 --> t1_s4',
      '  t1_s4 --> sum',
      '  t2 --> t2_s5',
      '  t2_s5 --> sum',
      '  sum --> accept',
      '  accept --> finish',
    ].join('\n'))
  })

  it('writes the end box as `finish`, because `end` closes a subgraph', () => {
    const text = progress.panelMermaid(graphOf(twoTaskRun()))
    expect(text).toContain('  finish(["终点"])')
    expect(text.split('\n').filter((line) => line.trim().startsWith('end'))).toEqual([])
    expect(graphOf(twoTaskRun()).nodes.map((node) => node.id)).toContain('end')
  })

  it('round-trips through the parser to exactly the drawn boxes, wires and shapes', () => {
    const graph = graphOf(twoTaskRun())
    const parsed = progress.parsePanelMermaid(graph.mermaid)
    expect(parsed.direction).toBe('LR')
    expect(parsed.nodes.map((node) => node.id))
      .toEqual(['start', 'plan', 't1', 't2', 't1_s2', 't1_s3', 't1_s4', 't2_s5', 'sum', 'accept', 'finish'])
    expect(parsed.nodes.map((node) => node.shape)).toEqual([
      'stadium', 'stadium', 'round', 'round', 'rect', 'rect', 'rect', 'rect', 'stadium', 'stadium', 'stadium',
    ])
    expect(parsed.nodes.map((node) => node.label)).toEqual(graph.nodes.map((node) => node.label))
    expect(parsed.edges.length).toBe(graph.edges.length)
    expect(parsed.edges.map((edge) => `${edge.from}->${edge.to}`))
      .toEqual(graph.edges.map((edge) => `${edge.from}->${edge.to.replace('end', 'finish')}`))
  })

  it('keeps the lights out of the text, and one label on one line', () => {
    const text = progress.panelMermaid(graphOf(checksRun()))
    for (const word of [zh('progress.panel.rings'), zh('progress.panel.checks'), zh('progress.verify.ledger')]) {
      expect(text).not.toContain(word)
    }
    expect(text.split('\n').filter((line) => line.trim() === '')).toEqual([])
    const run = twoTaskRun()
    run.members[1]!.phase = '任务 1 · 引用 "x"\n第二行'
    const quoted = progress.panelMermaid(graphOf(run))
    expect(quoted).toContain('  t1("任务 1 · 引用 #quot;x#quot; 第二行")')
    expect(quoted.split('\n').filter((line) => line.includes('t1('))).toHaveLength(1)
  })
})

describe('a replan only adds the picture it walked', () => {
  it('gains the task, its branches and their wires, and changes nothing else', () => {
    const before = graphOf(finishedRun())
    const after = graphOf(replannedRun())
    expect(after.nodes.map((node) => node.id))
      .toEqual(['start', 'plan', 't1', 't3', 't1_s2', 't1_s3', 't1_s4', 't3_s6', 't3_s7', 'sum', 'accept', 'end'])
    const added = (id: string) => id === 't3' || id.startsWith('t3_s')
    const kept = after.nodes.filter((node) => !added(node.id))
    expect(kept).toEqual(before.nodes)
    const newEdges = after.edges.filter((edge) => added(edge.from) || added(edge.to))
    expect(newEdges.map((edge) => `${edge.from} -> ${edge.to} (${edge.kind})`)).toEqual([
      'plan -> t3 (fork)',
      't3 -> t3_s6 (branch)',
      't3_s6 -> sum (join)',
      't3 -> t3_s7 (branch)',
      't3_s7 -> sum (join)',
    ])
    expect(after.edges.filter((edge) => !newEdges.includes(edge))).toEqual(before.edges)
    const lines = (graph: PanelGraph) => new Set(graph.mermaid.split('\n'))
    expect([...lines(after)].filter((line) => !lines(before).has(line)).sort()).toEqual([
      '  plan --> t3',
      '  t3 --> t3_s6',
      '  t3 --> t3_s7',
      '  t3("任务 3 · 部署")',
      '  t3_s6 --> sum',
      '  t3_s7 --> sum',
      '  t3_s6["执行"]',
      '  t3_s7["检查"]',
    ].sort())
    expect([after.state, after.at, after.remaining]).toEqual([before.state, before.at, before.remaining])
  })
})

describe('where the run is stuck, if it is', () => {
  it('names the card holding the failure that is still current, and never calls a cancelled run stuck', () => {
    expect(graphOf(failedRun()).stuck)
      .toEqual({ nodeId: 't1', at: 3, kind: 'failed', role: '检查', attempt: 1 })
    expect(graphOf(blockedRun()).stuck).toEqual({ nodeId: 't1', at: 4, kind: 'blocked' })
    expect(graphOf(rejectedRun()).stuck).toEqual({ nodeId: 'sum', at: 5, kind: 'rejected', drafts: 3 })
    expect(graphOf(cancelledRun()).stuck).toBeUndefined()
    expect(graphOf(recoveredRun()).stuck).toBeUndefined()
    expect(graphOf(twoTaskRun()).stuck).toBeUndefined()
  })
})

describe('the dock keeps one button', () => {
  it('offers the start button, and no acceptance click on a finished run', () => {
    const fill = () => true
    const waiting = pageOf(waitingRun(), { fillDraft: fill })()
    expect(attr(hookOf(waiting, 'data-gw-progress-dock'), 'data-state')).toBe('start')
    expect(textOf(hookOf(waiting, 'data-gw-progress-dock-fill'))).toBe(zh('progress.dock.start'))
    const done = pageOf(finishedRun(), { fillDraft: fill })()
    expect(hooksOf(done, 'data-gw-progress-dock-fill')).toHaveLength(0)
    expect(texts(done)).not.toContain('收下这版')
    expect(Object.keys(bundle.DSH_WORKFLOW_DICT.zh ?? {})).not.toContain('progress.dock.accept')
    expect(hooksOf(pageOf(twoTaskRun(), { fillDraft: fill })(), 'data-gw-progress-dock-fill')).toHaveLength(0)
    expect(hooksOf(pageOf(waitingRun())(), 'data-gw-progress-dock-fill')).toHaveLength(0)
  })
})

describe('a run that stopped promises no time left', () => {
  it('never showed one for an ended run in the first place', () => {
    const ended = graphOf(endedEarlyRun())
    expect(ended.remaining).toBe(0)
    expect(ended.headline.eta).toBeUndefined()
  })

  it('drops the estimate for a held run, so the line cannot contradict the sentence', () => {
    const held = graphOf(rejectedRun())
    expect(held.stuck).toBeDefined()
    expect(held.headline.eta).toBeUndefined()
  })
})
