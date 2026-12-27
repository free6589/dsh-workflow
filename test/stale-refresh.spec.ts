import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  currentFailureCount,
  deriveTrack,
  foldProgressRuns,
  nodeState,
  recoveredFailureSeqs,
} from '../src/progress-tab.js'
import type { ProgressMemberFact } from '../src/progress-tab.js'


const FIXTURE = JSON.parse(
  readFileSync(new URL('./fixtures/bg-only-38-stale-refresh-events.json', import.meta.url), 'utf8'),
) as { description: string, events: FixtureEvent[] }

interface FixtureEvent {
  readonly type: string
  readonly seq: number
  readonly time: number
  readonly data: Readonly<Record<string, unknown>>
  readonly ignorable: true
}

const EVENTS: FixtureEvent[] = FIXTURE.events

const RUN = '49a2a6a9-9efb-4b46-adb2-31428a3a67a9'
const SEQ = {
  task2Failed: 5422,
  rerunStart: 5424,
  rerunDone: 5439,
  attempt2Failed: 5449,
  attempt2Restart: 5451,
  attempt2FailedAgain: 5452,
  runEnd: 5459,
} as const

const TASK_2_PHASE = '任务 2 · 实现小方块徽标'

function prefix(seq: number): FixtureEvent[] {
  const at = EVENTS.findIndex((event) => event.seq === seq)
  expect(at, `fixture has no record at seq ${seq}`).toBeGreaterThan(-1)
  return EVENTS.slice(0, at + 1)
}

function foldedAt(seq: number) {
  const [run] = foldProgressRuns(prefix(seq))
  expect(run?.runId).toBe(RUN)
  const members = run!.members.filter((member) => member.phase === TASK_2_PHASE)
  return { run: run!, members }
}

function cardAt(seq: number) {
  const { run, members } = foldedAt(seq)
  const track = deriveTrack(run, { labelFor: (key: string) => key })
  const card = track.nodes.find((node) => node.key === `phase:${TASK_2_PHASE}`)
  expect(card, `no track card for ${TASK_2_PHASE}`).toBeDefined()
  return { card: card!, members }
}

describe('progress tab: a re-run turns the card blue the moment it starts (§11)', () => {
  it('real fixture: the failure reads failed until the re-drive starts, then doing while it runs', () => {
    const failed = cardAt(SEQ.task2Failed)
    expect(failed.card.state).toBe('failed')
    expect(recoveredFailureSeqs(failed.members)).toEqual(new Set())
    expect(currentFailureCount(failed.members)).toBe(1)

    const rerunning = cardAt(SEQ.rerunStart)
    expect(rerunning.card.state).toBe('doing')
    expect(recoveredFailureSeqs(rerunning.members)).toEqual(new Set([2]))
    expect(currentFailureCount(rerunning.members)).toBe(0)
  })

  it('real fixture: completion, a bounded retry, and a second re-drive each recolour in turn', () => {
    const done = cardAt(SEQ.rerunDone)
    expect(done.card.state).toBe('done')
    expect(recoveredFailureSeqs(done.members)).toEqual(new Set([2]))

    const failedAgain = cardAt(SEQ.attempt2Failed)
    expect(failedAgain.card.state).toBe('failed')
    expect(recoveredFailureSeqs(failedAgain.members)).toEqual(new Set([2]))
    expect(currentFailureCount(failedAgain.members)).toBe(1)

    const rerunning2 = cardAt(SEQ.attempt2Restart)
    expect(rerunning2.card.state).toBe('doing')
    expect(recoveredFailureSeqs(rerunning2.members)).toEqual(new Set([2, 11]))
    expect(currentFailureCount(rerunning2.members)).toBe(0)

    const broken = cardAt(SEQ.attempt2FailedAgain)
    expect(broken.card.state).toBe('failed')
    expect(recoveredFailureSeqs(broken.members)).toEqual(new Set([2]))
    expect(currentFailureCount(broken.members)).toBe(2)
  })

  it('real fixture: the whole stream still folds to the recorded end state', () => {
    const { run, members } = foldedAt(SEQ.runEnd)
    expect(run.stopReason).toBe('error')
    expect(run.members.map((member) => member.seq)).toEqual([3, 2, 1, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13])
    expect(run.summaryFinalDraft).toBe(1)
    expect(members.filter((member) => member.outcome === 'failed').map((member) => member.seq)).toEqual([2, 11, 12])
    expect(nodeState(members, true)).toBe('failed')
  })

  it('a failure in another unit never recovers, and an ended run over an in-flight retry reads blocked', () => {
    const other = [
      { seq: 1, order: 0, label: '执行', childId: 'c1', phase: '任务 1 · 甲', outcome: 'failed' },
      { seq: 2, order: 1, label: '执行', childId: 'c2', phase: '任务 2 · 乙', outcome: 'completed' },
    ] as ProgressMemberFact[]
    expect(recoveredFailureSeqs(other)).toEqual(new Set())
    expect(nodeState(other, false)).toBe('failed')

    const ended = [
      { seq: 1, order: 0, label: '执行', childId: 'c1', phase: '任务 2 · 甲', outcome: 'failed' },
      { seq: 2, order: 1, label: '执行', childId: 'c2', phase: '任务 2 · 甲' },
    ] as ProgressMemberFact[]
    expect(recoveredFailureSeqs(ended)).toEqual(new Set([1]))
    expect(nodeState(ended, true)).toBe('blocked')
  })
})

const SOURCE = readFileSync(new URL('../src/client/index.js', import.meta.url), 'utf8')

interface Bundle {
  DSH_WORKFLOW_PROGRESS: {
    fold: (records: ReadonlyArray<FixtureEvent>) => Array<Record<string, unknown>>
    derivePanelGraph: (run: Record<string, unknown>, t?: unknown) => { nodes: Array<{ id: string, kind: string, label: string, state: string }> }
    eventDefinition: {
      kind: string
      match: (event: { type: string, data?: unknown }) => { id: string, role: 'start' | 'update' } | null
      start: (context: unknown, match: Match) => Record<string, unknown>
      update: (context: { state: Record<string, unknown> }, match: Match) => Record<string, unknown>
      buildViewNode: (context: Record<string, unknown>) => { key: string, kind: string, id: string, data: Record<string, unknown> } | null
    }
    viewDefinition: { create: () => Builder }
    Builder: new () => Builder
  }
}

interface Match {
  event: { type: string, data: unknown, time: number, seq: number }
}

interface Builder {
  replace(input: { nodes: Array<Record<string, unknown>> }): unknown
  apply(input: { upserts: Array<Record<string, unknown>> }): unknown
}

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
    createElement: (type: unknown, props: Record<string, unknown> | null, ...children: unknown[]) => ({ type, props: props ?? {}, children }),
    useState: (initial: unknown) => [typeof initial === 'function' ? initial() : initial, () => {}],
    useEffect: () => {},
    useMemo: (factory: () => unknown) => factory(),
    useRef: (initial: unknown) => ({ current: initial }),
    useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot(),
  }
  return registration!.factory((id) => {
    if (id === 'react') return react
    throw new Error('unexpected require ' + id)
  })
}

const progress = loadBundle().DSH_WORKFLOW_PROGRESS

function project(node: Record<string, unknown> | undefined): string {
  if (node === undefined) return 'undefined'
  return JSON.stringify({
    runId: node['runId'],
    name: node['name'],
    anchorSeq: node['anchorSeq'],
    members: node['members'],
    guardian: node['guardian'],
    violations: node['violations'],
    startedAt: node['startedAt'],
    endedAt: node['endedAt'],
    stopReason: node['stopReason'],
    summaryFinalDraft: node['summaryFinalDraft'],
    summaryRejected: node['summaryRejected'],
  })
}

function replayProjection(records: FixtureEvent[]): string {
  const [run] = progress.fold(records)
  if (run === undefined) return 'undefined'
  return project(run as Record<string, unknown>)
}

function liveReplay(records: FixtureEvent[]): Array<unknown> {
  const definition = progress.eventDefinition
  const builder = new progress.Builder()
  let snapshot = builder.replace({ nodes: [] })
  const published: Array<unknown> = [snapshot]
  let state: Record<string, unknown> | undefined
  let start: Match | undefined
  for (const event of records) {
    const result = definition.match(event)
    expect(result, `definition must match ${event.type} at ${event.seq}`).not.toBeNull()
    expect(result!.id).toBe(RUN)
    const key = `${definition.kind}:${RUN}`
    const match: Match = { event: { type: event.type, data: event.data, time: event.time, seq: event.seq } }
    if (result!.role === 'start') {
      start = match
      state = definition.start(undefined, match)
    } else {
      expect(state, `update before start at ${event.seq}`).toBeDefined()
      state = definition.update({ state: state! }, match)
    }
    const node = definition.buildViewNode({ key, kind: definition.kind, id: RUN, state, start })
    expect(node).not.toBeNull()
    expect(node!.key).toBe(key)
    const next = builder.apply({ upserts: [node!] })
    published.push(next === snapshot ? undefined : next)
    snapshot = next
  }
  return published
}

describe('progress tab: the live subscription path repaints without a reload (§11)', () => {
  it('real fixture: every event matches, and the incremental fold equals the full replay after each one', () => {
    const published = liveReplay(EVENTS)
    for (let index = 0; index < EVENTS.length; index++) {
      const at = published[index + 1]
      expect(at, `event ${EVENTS[index]!.seq} (${EVENTS[index]!.type}) republished nothing`).toBeDefined()
      const builder = at as { runs: Array<Record<string, unknown>> }
      const active = selectActiveRunFrom(builder.runs)
      expect(project(active as Record<string, unknown>)).toBe(replayProjection(prefix(EVENTS[index]!.seq)))
    }
  })

  it('real fixture: 开工/完成/没过/重跑 each repaint the card through the live path', () => {
    const definition = progress.eventDefinition
    const builder = new progress.Builder()
    let snapshot: unknown = builder.replace({ nodes: [] })
    let state: Record<string, unknown> | undefined
    let start: Match | undefined
    const readCard = (): string => {
      const runs = (snapshot as { runs: Array<Record<string, unknown>> }).runs
      const active = selectActiveRunFrom(runs)
      const graph = progress.derivePanelGraph(active!, (key: string) => key)
      const card = graph.nodes.find((node) => node.label === TASK_2_PHASE)
      expect(card, 'no panel card for 任务 2').toBeDefined()
      return card!.state
    }
    const marks = new Set<number>([SEQ.task2Failed, SEQ.rerunStart, SEQ.rerunDone, SEQ.attempt2Failed, SEQ.attempt2Restart])
    const expected: Record<number, string> = {
      [SEQ.task2Failed]: 'failed',
      [SEQ.rerunStart]: 'doing',
      [SEQ.rerunDone]: 'done',
      [SEQ.attempt2Failed]: 'failed',
      [SEQ.attempt2Restart]: 'doing',
    }
    for (const event of EVENTS) {
      const result = definition.match(event)
      const match: Match = { event: { type: event.type, data: event.data, time: event.time, seq: event.seq } }
      if (result!.role === 'start') {
        start = match
        state = definition.start(undefined, match)
      } else {
        state = definition.update({ state: state! }, match)
      }
      const node = definition.buildViewNode({ key: `${definition.kind}:${RUN}`, kind: definition.kind, id: RUN, state, start })
      const next = builder.apply({ upserts: [node!] })
      snapshot = next
      if (marks.has(event.seq)) expect(readCard(), `card at ${event.seq}`).toBe(expected[event.seq]!)
    }
  })

  it('a replayed settlement republishes nothing: the cached subscription stays identity-stable', () => {
    const definition = progress.eventDefinition
    const builder = new progress.Builder()
    let snapshot: unknown = builder.replace({ nodes: [] })
    let state: Record<string, unknown> | undefined
    let start: Match | undefined
    for (const event of prefix(SEQ.task2Failed)) {
      const match: Match = { event: { type: event.type, data: event.data, time: event.time, seq: event.seq } }
      if (definition.match(event)!.role === 'start') {
        start = match
        state = definition.start(undefined, match)
      } else {
        state = definition.update({ state: state! }, match)
      }
      const node = definition.buildViewNode({ key: `${definition.kind}:${RUN}`, kind: definition.kind, id: RUN, state, start })
      snapshot = builder.apply({ upserts: [node!] })
    }
    expect(state).toBeDefined()
    const again = EVENTS.find((event) => event.seq === SEQ.task2Failed)!
    const node = definition.buildViewNode({
      key: `${definition.kind}:${RUN}`, kind: definition.kind, id: RUN,
      state: definition.update({ state: state! }, { event: { type: again.type, data: again.data, time: again.time, seq: again.seq } }),
      start,
    })
    const next = builder.apply({ upserts: [node!] })
    expect(next).toBe(snapshot)
  })
})

function selectActiveRunFrom(runs: Array<Record<string, unknown>>): Record<string, unknown> | undefined {
  let best: Record<string, unknown> | undefined
  for (const run of runs) {
    if (best === undefined) { best = run; continue }
    if ((run['anchorSeq'] as number) > (best['anchorSeq'] as number)) { best = run; continue }
    if ((run['anchorSeq'] as number) === (best['anchorSeq'] as number) && best['stopReason'] !== undefined && run['stopReason'] === undefined) best = run
  }
  return best
}
