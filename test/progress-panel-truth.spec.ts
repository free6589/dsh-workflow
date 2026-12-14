import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * Three ways the fork panel's picture described a run that had stopped, or a run too fast to
 * estimate. The bundle is loaded the way the host loads it (a stub `__ModuleLoader__` and a
 * stub React), so these read the same code the page runs.
 */
const SOURCE = readFileSync(new URL('../src/client/index.js', import.meta.url), 'utf8')

function load() {
  let registration: { id: string, factory: (r: (id: string) => unknown) => any } | undefined
  const record = globalThis as any
  const previous = record.window
  record.window = { __ModuleLoader__: { load: (spec: any) => { registration = spec } } }
  try { new Function(SOURCE)() } finally { record.window = previous }
  const react = {
    createElement: (type: any, props: any, ...children: any[]) => (typeof type === 'function' ? type(props ?? {}) : { type, props: props ?? {}, children }),
    useState: (initial: any) => [typeof initial === 'function' ? initial() : initial, () => {}],
    useEffect: () => {}, useMemo: (f: () => unknown) => f(), useRef: (v: any) => ({ current: v ?? null }),
    useCallback: (f: unknown) => f, Fragment: 'fragment',
  }
  return registration!.factory((id: string) => (id.includes('react') ? react : {}))
}

describe('the fork panel tells the truth about a run that is over', () => {
  const bundle = load()
  const progress = bundle.DSH_WORKFLOW_PROGRESS
  const en = bundle.DSH_WORKFLOW_INTERNALS.translator('en')
  const person = (seq: number, label: string) => ({ seq, label, childId: 'c' + seq, startedAt: 1000 * seq, order: seq })
  const done = (m: Record<string, unknown>, outcome: string) => ({ ...m, outcome, endedAt: Number(m['startedAt']) + 500 })
  const base = { runId: 'r', name: 'run', anchorSeq: 1, members: [] as Array<Record<string, unknown>>, details: [] }

  it('prints no estimate rather than "about 0s left"', () => {
    // The rounding step below a minute is 5s, so a level that took half a second lands on
    // 0 and the page promised "about 0s" above work that was still running.
    const graph = progress.derivePanelGraph({
      ...base,
      members: [done(person(1, '计划'), 'completed'), person(2, '执行·任务 1')],
    }, en)
    expect(graph.state).toBe('running')
    expect(graph.headline.eta).toBeUndefined()
  })

  it('marks an unfinished call of an ended run as blocked, never as still working', () => {
    const graph = progress.derivePanelGraph({
      ...base,
      members: [done(person(1, '计划'), 'completed'), person(2, '执行·任务 1')],
      stopReason: 'cancelled',
    }, en)
    const sub = graph.nodes.find((node: any) => node.kind === 'sub')
    expect(sub.state).toBe('blocked')
    expect(graph.nodes.some((node: any) => node.state === 'doing')).toBe(false)
  })

  it('calls a cancelled run\'s unfinished cards cancelled, not blocked', () => {
    const graph = progress.derivePanelGraph({
      ...base,
      members: [done(person(1, '计划'), 'completed'), person(2, '执行·任务 1')],
      stopReason: 'cancelled',
    }, en)
    expect(graph.state).toBe('cancelled')
    const card = graph.nodes.find((node: any) => node.kind === 'task')
    expect(card.state).toBe('cancelled')
  })
})
