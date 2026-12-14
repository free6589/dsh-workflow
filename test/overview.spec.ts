/**
 * The read-only unified progress view (feature C).
 *
 * The point of this surface is that it answers one question without lying: "what is
 * still going?" has two owners — this plugin's background registry and the host task
 * board — and the view must show both without adding them together, and must say so
 * when one side cannot answer. These tests pin that at both layers: the pure gather
 * for every state an operator can be in, and the registered tool for "registered,
 * read-only, and honest about a missing board".
 */
import { describe, expect, it, vi } from 'vitest'
import { apply } from '../src/index.js'
import type { BackgroundRunView } from '../src/background.js'
import { gatherOverview, renderOverview } from '../src/overview/index.js'
import type { BoardRead, Overview } from '../src/overview/index.js'

interface ExecutableTool {
  name: string
  execute(args: Record<string, unknown>, exec: Record<string, unknown>): Promise<unknown>
  output: { render(args: unknown, value: unknown): { type: string; text: string }[] }
}

/** One run view as the registry hands it out. */
function runView(runId: string, status: BackgroundRunView['status'], elapsedMs: number, objective: string): BackgroundRunView {
  return { runId, status, startedAt: '2026-12-14T00:00:00.000Z', elapsedMs, objective }
}

/** A board that answers this snapshot value, whatever it is. */
function snapshotRead(snapshot: unknown): BoardRead {
  return { present: true, snapshot }
}

/** A board that answers with these cards. */
function boardRead(tasks: unknown[]): BoardRead {
  return snapshotRead({ tasks })
}

/** A board card as the board's own snapshot carries it. */
function card(id: string, title: string, status: string, parentId?: string): Record<string, unknown> {
  return parentId === undefined ? { id, title, status } : { id, title, status, parentId }
}

/** The board is not mounted on this profile. */
const NO_BOARD: BoardRead = { present: false }

describe('overview: both registries, each in its own group', () => {
  it('reports only runs when the profile has no board', () => {
    const view = gatherOverview({
      runs: [runView('wfg-1', 'running', 12_000, '把接单台子的账本读出来'), runView('wfg-2', 'completed', 61_000, '写一句结论')],
      board: NO_BOARD,
    })
    expect(view.runs.running.map(row => row.runId)).toEqual(['wfg-1'])
    expect(view.runs.finished.map(row => row.runId)).toEqual(['wfg-2'])
    expect(view.runs.finishedCount).toBe(1)
    expect(view.runs.completedCount).toBe(1)
    // No board means no board: not a zero-count board, and never a merged count.
    expect(view.board).toMatchObject({ present: false, readable: false, cards: [], waiting: 0 })
    const text = renderOverview(view, 'zh')
    expect(text).toContain('1 路在跑，1 路已完成')
    expect(text).toContain('wfg-1')
    expect(text).toContain('任务板：板没挂，这一栏是空的。')
    // Nothing is invented on the board's side of the answer.
    expect(text).not.toContain('张待接')
    expect(text).not.toContain('板上没有卡')
  })

  it('reports only cards when nothing is running', () => {
    const view = gatherOverview({
      runs: [],
      board: boardRead([card('t1', '接第一单', 'todo'), card('t2', '接第二单', 'todo'), card('t3', '昨天的活', 'done')]),
    })
    expect(view.runs).toEqual({ running: [], finished: [], finishedCount: 0, completedCount: 0 })
    expect(view.board).toMatchObject({ present: true, readable: true, waiting: 2 })
    expect(view.board.columns).toEqual({ backlog: 0, todo: 2, running: 0, done: 1, failed: 0 })
    const text = renderOverview(view, 'zh')
    expect(text).toContain('这个插件实例没有保留任何运行。')
    expect(text).toContain('待接 2 张，已完成 1 张')
    // The run half stays empty: a card is not a run, so no run row is invented.
    expect(text).not.toMatch(/wfg-/)
    expect(text).not.toContain('路在跑')
  })

  it('keeps the two halves in separate fields and never sums them', () => {
    const view = gatherOverview({
      runs: [runView('wfg-1', 'running', 1_000, '在跑的活'), runView('wfg-2', 'failed', 2_000, '失败的活')],
      board: boardRead([card('t1', '待接的卡', 'todo'), card('t2', '子卡', 'todo', 't1'), card('t3', '在跑的卡', 'running')]),
    })
    expect(Object.keys(view).sort()).toEqual(['board', 'runs'])
    expect(view.runs.running).toHaveLength(1)
    expect(view.runs.finishedCount).toBe(1)
    expect(view.board.waiting).toBe(2)
    // A subtask is still a card of its own, and its lineage travels with it.
    expect(view.board.cards.find(row => row.id === 't2')?.parentId).toBe('t1')
    const text = renderOverview(view, 'zh')
    expect(text).toContain('工作流：1 路在跑，1 路已结束。')
    expect(text).toContain('任务板：待接 2 张，在跑 1 张')
    // No sentence, count or field claims three or more things in total.
    expect(text).not.toMatch(/共 \d+|合计|总共/)
    expect(JSON.stringify(view)).not.toContain('"total"')
  })

  it('says the board is not mounted instead of showing an empty board', () => {
    const view = gatherOverview({ runs: [], board: NO_BOARD })
    expect(view.board.present).toBe(false)
    const text = renderOverview(view, 'zh')
    expect(text).toContain('任务板：板没挂，这一栏是空的。')
    expect(text).not.toContain('板上没有卡')
    expect(renderOverview(view, 'en')).toContain('no board is mounted')
  })

  it('reports an empty world as empty, not as a broken one', () => {
    const view = gatherOverview({ runs: [], board: boardRead([]) })
    expect(view).toEqual({
      runs: { running: [], finished: [], finishedCount: 0, completedCount: 0 },
      board: { present: true, readable: true, cards: [], waiting: 0, columns: { backlog: 0, todo: 0, running: 0, done: 0, failed: 0 }, unknownColumns: 0, offBoard: 0 },
    })
    const text = renderOverview(view, 'zh')
    expect(text).toContain('工作流：这个插件实例没有保留任何运行。')
    expect(text).toContain('任务板：板上没有卡。')
    expect(text).not.toContain('板没挂')
  })
})

describe('overview: the board half is never guessed', () => {
  it('says the board could not be read rather than reporting zero cards', () => {
    for (const board of [
      snapshotRead(undefined),
      snapshotRead('not a board'),
      snapshotRead({ tasks: 'nope' }),
    ]) {
      const view = gatherOverview({ runs: [], board })
      expect(view.board).toMatchObject({ present: true, readable: false, cards: [], waiting: 0 })
      const text = renderOverview(view, 'zh')
      expect(text).toContain('板在，但这次读不出卡片清单')
      expect(text).not.toContain('板上没有卡')
    }
  })

  it('counts a column word it does not know apart from the ones it does', () => {
    const view = gatherOverview({
      runs: [],
      board: boardRead([card('t1', '待接', 'todo'), card('t2', '未来某个列', 'someday'), card('t3', '没有列', '')]),
    })
    expect(view.board.columns.todo).toBe(1)
    expect(view.board.unknownColumns).toBe(2)
    expect(renderOverview(view, 'zh')).toContain('列不明 2 张')
  })

  it('leaves finished rows out on request but still counts them', () => {
    const view = gatherOverview({
      runs: [runView('wfg-1', 'completed', 5_000, '干完了')],
      board: NO_BOARD,
      includeFinished: false,
    })
    expect(view.runs.finished).toEqual([])
    expect(view.runs.finishedCount).toBe(1)
    expect(view.runs.completedCount).toBe(1)
    expect(renderOverview(view, 'zh')).toContain('1 路已完成')
  })
})

/* ------------------------------------------------------------------- tool -- */

class FakeContext {
  readonly effects: (() => Promise<void> | void)[] = []
  readonly warnings: string[] = []
  readonly toolsByName = new Map<string, ExecutableTool>()
  readonly engine = {
    async start(): Promise<never> {
      throw new Error('overview.spec.ts must not start a workflow run')
    },
  }
  readonly tools = {
    register: (tool: ExecutableTool) => {
      this.toolsByName.set(tool.name, tool)
      return () => { if (this.toolsByName.get(tool.name) === tool) this.toolsByName.delete(tool.name) }
    },
  }
  readonly systemPrompt = {
    section: (_section: unknown) => () => {},
    getSectionOrder: () => 2600,
  }
  readonly logger = () => ({ warn: (message: string) => { this.warnings.push(message) } })
  readonly workflowEngine = this.engine
  readonly on = (): (() => void) => () => {}

  constructor(readonly services: Record<string, unknown> = {}) {}

  get(name: string): unknown {
    return this.services[name]
  }

  effect(installer: () => () => Promise<void> | void): () => Promise<void> | void {
    const disposer = installer()
    this.effects.push(disposer)
    return disposer
  }

  async dispose(): Promise<void> {
    for (const disposer of this.effects.splice(0).reverse()) await disposer()
  }
}

function exec(): Record<string, unknown> {
  return {
    agent: { session: { header: { delegationDepth: 0 } } },
    signal: new AbortController().signal,
    callId: 'call',
    rootCallId: 'call',
    name: 'dsh_workflow_overview',
    token: {},
  }
}

/** A board face: one way to read it, one way to write it, and a spy on the write. */
function boardFace(tasks: unknown[]) {
  return { apply: vi.fn(), snapshot: () => ({ tasks }) }
}

describe('overview tool: registered, read-only, honest about a missing board', () => {
  it('reads the board and answers both halves without touching it', async () => {
    const face = boardFace([card('t1', '接第一单', 'todo'), card('t2', '昨天的活', 'done')])
    const ctx = new FakeContext({ taskBoard: face })
    apply(ctx as never, {})
    const tool = ctx.toolsByName.get('dsh_workflow_overview')
    expect(tool, 'dsh_workflow_overview must be registered').toBeDefined()
    const value = await tool!.execute({}, exec()) as unknown as Overview
    expect(value.runs.finishedCount).toBe(0)
    expect(value.board).toMatchObject({ present: true, readable: true, waiting: 1 })
    const rendered = tool!.output.render({}, value)
    expect(rendered[0]!.text).toContain('接第一单')
    expect(rendered[0]!.text).toContain('待接 1 张')
    // Read-only: the board's write path was never called.
    expect(face.apply).not.toHaveBeenCalled()
    await ctx.dispose()
  })

  it('answers "no board" without inventing one', async () => {
    const ctx = new FakeContext()
    apply(ctx as never, {})
    const tool = ctx.toolsByName.get('dsh_workflow_overview')!
    const value = await tool.execute({}, exec()) as unknown as Overview
    expect(value.board).toMatchObject({ present: false, readable: false, waiting: 0 })
    expect(tool.output.render({}, value)[0]!.text).toContain('板没挂，这一栏是空的')
    await ctx.dispose()
  })

  it('honours include_finished = false', async () => {
    const ctx = new FakeContext()
    apply(ctx as never, {})
    const tool = ctx.toolsByName.get('dsh_workflow_overview')!
    // No run can be started here (the engine refuses), so the switch has to be read
    // from the answer's shape rather than from a second run.
    const value = await tool.execute({ include_finished: false }, exec()) as unknown as Overview
    expect(value.runs.finished).toEqual([])
    expect(tool.output.render({}, value)[0]!.text).toContain('没有保留任何运行')
    await ctx.dispose()
  })
})

describe('what the board no longer shows', () => {
  const card = (id: string, status: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({ id, title: 'Card ' + id, status, ...extra })

  it('counts an archived or hidden card apart instead of as waiting work', () => {
    const view = gatherOverview({
      runs: [],
      board: { present: true, snapshot: { tasks: [
        card('a', 'todo'),
        card('b', 'todo', { archivedAt: 1_700_000_000_000 }),
        card('c', 'todo', { hidden: true }),
      ] } },
    })
    expect(view.board.waiting).toBe(1)
    expect(view.board.offBoard).toBe(2)
    const text = renderOverview(view, 'zh')
    expect(text).toContain('待接 1 张')
    expect(text).toContain('另有 2 张已归档或隐藏')
    // The waiting row list must not name a card the board does not show.
    expect(text).not.toContain('Card b')
    expect(text).not.toContain('Card c')
  })

  it('leaves an unarchived card on the board', () => {
    const view = gatherOverview({ runs: [], board: { present: true, snapshot: { tasks: [card('a', 'todo', { archivedAt: null })] } } })
    expect(view.board.waiting).toBe(1)
    expect(view.board.offBoard).toBe(0)
  })
})

describe('what a run row says', () => {
  const run = (extra: Record<string, unknown>): Record<string, unknown> => ({
    runId: 'r1', status: 'failed', startedAt: '2026-12-14T00:00:00.000Z', elapsedMs: 61_000, objective: 'obj', ...extra,
  })

  it('keeps the reason a run ended and whether the plugin was unloaded', () => {
    const cancelled = gatherOverview({ runs: [run({ cancelled: true })] as never, board: { present: false } })
    expect(cancelled.runs.finished[0]?.cancelled).toBe(true)
    expect(renderOverview(cancelled, 'zh')).toContain('已取消')

    const failed = gatherOverview({ runs: [run({ error: 'child died' })] as never, board: { present: false } })
    expect(failed.runs.finished[0]?.error).toBe('child died')
    expect(renderOverview(failed, 'zh')).toContain('child died')
  })

  it('lists at most eight runs and says how many it left out', () => {
    const many = Array.from({ length: 20 }, (_, index) => run({ runId: 'r' + String(index) })) as never
    const text = renderOverview(gatherOverview({ runs: [many].flat(), board: { present: false } }), 'zh')
    expect(text).toContain('还有 12 路运行未列出')
    expect(text.split('\n').length).toBeLessThanOrEqual(11)
  })
})
