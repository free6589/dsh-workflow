/**
 * The block supervisor: six deterministic checks, then one judge, then one row.
 *
 * Two properties are the whole point of this file, and both are asserted as facts
 * rather than described:
 *
 * 1. **A deterministic failure costs nothing.** Every one of the six checks has a case
 *    that fails on it alone, and each asserts `startCalls.length === 0` — a veto on
 *    bookkeeping must never spend a child call.
 * 2. **A veto changes nothing but the verdict file.** The block row is the same object
 *    before and after, and the verdict file grew by exactly one line.
 *
 * A third property is pinned in its own describe: **a declared path is read in the
 * directory the block was approved in**, and two spellings of one file (a symlinked
 * one included) compare equal. Those cases use no seam at all — a real `mkdtempSync`
 * root, a real directory, a real symlink and the real filesystem, because a set of
 * injected strings cannot answer a question about where a path points.
 *
 * Boundary: the ledger is real (files under `.tmp/`), the supervisor script is the real
 * generated guest script executed in a VM, and the engine is a fake that records every
 * `start` — no model is called. The artifact seam is injected everywhere except the
 * path-resolution cases, which are deliberately on the real disk.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { WorkflowStartRequest } from '@deepseek-ai/dsh-workflow'
import { BLOCK_LEDGER_VERSION, readVerdictRows } from '../src/block/index.js'
import type { BlockEntry, BlockRow, BlockTaskRow } from '../src/block/index.js'
import { resolveConfig } from '../src/config.js'
import { runBlockSupervisor } from '../src/supervisor/index.js'
import { SCOPE_CRITERION } from '../src/supervisor/checks.js'
import { SKIPPED_JUDGE_NOTE, SUPERVISOR_FAILED, evidenceHashOf } from '../src/supervisor/verdict.js'
import { runWorkflowScript } from './helpers.js'

/* ------------------------------------------------------------------ ledger -- */

let ledgerDir = ''
const previousLedgerDir = process.env['DSH_WORKFLOW_BLOCK_LEDGER_DIR']
/** Real approval roots this file made, removed in one pass at the end. */
const scratchRoots: string[] = []

beforeAll(() => {
  mkdirSync(join(process.cwd(), '.tmp'), { recursive: true })
  ledgerDir = mkdtempSync(join(process.cwd(), '.tmp', 'block-supervisor-'))
  process.env['DSH_WORKFLOW_BLOCK_LEDGER_DIR'] = ledgerDir
})

afterAll(() => {
  if (previousLedgerDir === undefined) delete process.env['DSH_WORKFLOW_BLOCK_LEDGER_DIR']
  else process.env['DSH_WORKFLOW_BLOCK_LEDGER_DIR'] = previousLedgerDir
  for (const dir of scratchRoots) {
    try { rmSync(dir, { recursive: true, force: true }) } catch { /* already gone */ }
  }
  try { rmSync(ledgerDir, { recursive: true, force: true }) } catch { /* already gone */ }
})

beforeEach(() => {
  try { rmSync(join(ledgerDir, 'verdicts.jsonl'), { force: true }) } catch { /* nothing */ }
})

/* ------------------------------------------------------------------ engine -- */

interface EngineResult { value: unknown; stopReason: string; agentsStarted: number }

class FakeRun {
  readonly id = 'run-supervisor'
  readonly meta: WorkflowStartRequest['meta']
  readonly dispose = vi.fn(async () => {})
  readonly result: Promise<EngineResult>
  private settle!: (value: EngineResult) => void
  readonly cancel = vi.fn(() => this.settle({ value: null, stopReason: 'cancelled', agentsStarted: 0 }))

  constructor(request: WorkflowStartRequest) {
    this.meta = request.meta
    this.result = new Promise(resolve => { this.settle = resolve })
  }

  complete(value: unknown): void {
    this.settle({ value, stopReason: 'completed', agentsStarted: 1 })
  }
}

/** The engine the supervisor talks to: records every start, answers from a script. */
class FakeEngine {
  readonly startCalls: WorkflowStartRequest[] = []
  /** What the judge child returns; `throwOnStart` makes the whole leg die instead. */
  answer: unknown = { criteria: [] }
  throwOnStart = false

  async start(request: WorkflowStartRequest): Promise<FakeRun> {
    this.startCalls.push(request)
    if (this.throwOnStart) throw new Error('engine refused to start')
    const run = new FakeRun(request)
    const scripted = await runWorkflowScript(request.script, {}, async () => this.answer)
    run.complete(scripted.report)
    return run
  }
}

/** The ctx surface `teamWorkflowEngine` reads. */
function ctxWith(engine: FakeEngine): never {
  return { workflowEngine: engine } as never
}

const logger = { warn: () => {}, info: () => {} }

/* ------------------------------------------------------------------- rows -- */

const CRITERIA = ['账本里有一行', '结论写出来了'] as const

function blockOf(overrides: Partial<BlockEntry> = {}): BlockEntry {
  return {
    id: 'blk-1',
    title: '读账本',
    objective: '把账本读出来',
    deliverable: '一段结论',
    acceptance: [...CRITERIA],
    writesPaths: ['src/block'],
    dependsOn: [],
    execution: 'workflow',
    status: 'open',
    tasks: [],
    ...overrides,
  }
}

function rowOf(block: BlockEntry, siblings: BlockEntry[] = []): BlockRow {
  const at = '2026-01-01T00:00:00.000Z'
  return {
    v: BLOCK_LEDGER_VERSION,
    id: 'row-1',
    sessionId: 'sess-supervisor',
    objective: '把账本读出来',
    splitHash: 'a'.repeat(64),
    approval: { kind: 'user', quote: '确认', at },
    blocks: [block, ...siblings],
    version: 1,
    createdAt: at,
    updatedAt: at,
    rowHash: '',
  }
}

/** A split that answers both criteria inside the approved scope. */
function goodTasks(): BlockTaskRow[] {
  return [{
    id: 'blk-1-t1',
    title: '读账本',
    objective: '读 blocks.jsonl',
    acceptanceCriteria: [...CRITERIA],
    writesPaths: ['src/block/tools.ts'],
  }]
}

const GOOD_HANDOFF = [
  '做了什么：读完了 blocks.jsonl 并写了结论',
  '证据：读完了 blocks.jsonl，有一行；结论：接单台子可以用了',
  '没做：没有跑真机 soak',
  '下一步：等调度验收',
].join('\n')

/** Every path this suite declares exists, so the artifact check is a stated fact. */
const exists = (): boolean => true

/** A real approval root under `.tmp/`, deleted with the rest of the scratch. */
function scratchRoot(): string {
  const dir = mkdtempSync(join(process.cwd(), '.tmp', 'block-root-'))
  scratchRoots.push(dir)
  return dir
}

/** Run one verdict against a fresh engine. */
async function judge(options: {
  block?: Partial<BlockEntry>
  siblings?: BlockEntry[]
  /** `null` omits the split entirely, so the block's own `tasks` decide. */
  tasks?: BlockTaskRow[] | null
  handoff?: string
  engine?: FakeEngine
  override?: { who: string, why: string }
  judge?: boolean
  /** `null` means the real filesystem, for the cases about real files. */
  exists?: ((path: string) => boolean) | null
  /** The directory the block was approved in; absent keeps the process cwd. */
  root?: string
} = {}): Promise<{ outcome: Awaited<ReturnType<typeof runBlockSupervisor>>, engine: FakeEngine }> {
  const engine = options.engine ?? new FakeEngine()
  const block = blockOf(options.block)
  const seam = options.exists === null ? undefined : options.exists ?? exists
  const tasks = options.tasks === null ? undefined : options.tasks ?? goodTasks()
  const outcome = await runBlockSupervisor({
    ctx: ctxWith(engine),
    config: resolveConfig({}),
    logger,
    agent: {} as never,
    row: rowOf(block, options.siblings ?? []),
    block,
    handoff: options.handoff ?? GOOD_HANDOFF,
    ...tasks === undefined ? {} : { tasks },
    ...options.override === undefined ? {} : { override: options.override },
    ...options.judge === undefined ? {} : { judge: options.judge },
    ...seam === undefined ? {} : { exists: seam },
    ...options.root === undefined ? {} : { root: options.root },
    dir: ledgerDir,
    now: Date.parse('2026-01-02T00:00:00.000Z'),
  })
  return { outcome, engine }
}

function verdictLines(): string[] {
  try {
    return readFileSync(join(ledgerDir, 'verdicts.jsonl'), 'utf8').split('\n').filter(line => line.trim() !== '')
  } catch {
    return []
  }
}

/* -------------------------------------------------------------------- tests -- */

describe('the six deterministic checks veto without spending a model call', () => {
  it('1 · plan coverage: a criterion no task claims', async () => {
    const { outcome, engine } = await judge({
      tasks: [{ id: 't1', title: '读账本', objective: '读', acceptanceCriteria: [CRITERIA[0]], writesPaths: ['src/block/tools.ts'] }],
    })
    expect(outcome.outcome).toBe('veto')
    expect(outcome.verdict.route).toBe('deterministic')
    expect(outcome.failures.map(failure => failure.criterion)).toContain(CRITERIA[1])
    expect(engine.startCalls).toHaveLength(0)
    expect(verdictLines()).toHaveLength(1)
  })

  it('1b · plan coverage: a close that reports an empty task split', async () => {
    const { outcome, engine } = await judge({ tasks: [] })
    expect(outcome.outcome).toBe('veto')
    expect(outcome.failures.map(failure => failure.criterion)).toContain('任务拆法')
    expect(engine.startCalls).toHaveLength(0)
    expect(verdictLines()).toHaveLength(1)
  })

  it('1c · plan coverage: a close that omits the split while the block carries none', async () => {
    const { outcome, engine } = await judge({ tasks: null, block: { tasks: [] } })
    expect(outcome.outcome).toBe('veto')
    expect(outcome.failures.map(failure => failure.criterion)).toContain('任务拆法')
    expect(engine.startCalls).toHaveLength(0)
    expect(verdictLines()).toHaveLength(1)
  })

  it('2 · evidence is not blank: a one-character evidence line', async () => {
    const { outcome, engine } = await judge({
      handoff: ['做了什么：读完了', '证据：x', '没做：无', '下一步：等验收'].join('\n'),
    })
    expect(outcome.outcome).toBe('veto')
    expect(outcome.failures.map(failure => failure.criterion)).toContain('证据')
    expect(engine.startCalls).toHaveLength(0)
  })

  it('3 · artifacts are parseable: a declared path that does not exist', async () => {
    const { outcome, engine } = await judge({ exists: () => false })
    expect(outcome.outcome).toBe('veto')
    expect(JSON.stringify(outcome.failures)).toContain('不存在')
    expect(engine.startCalls).toHaveLength(0)
  })

  it('4 · scope is inside the approval: a write outside the approved paths', async () => {
    const { outcome, engine } = await judge({
      tasks: [{ id: 't1', title: '读账本', objective: '读', acceptanceCriteria: [...CRITERIA], writesPaths: ['docs/knowledge/STATE.md'] }],
    })
    expect(outcome.outcome).toBe('veto')
    expect(outcome.failures.map(failure => failure.criterion)).toContain(SCOPE_CRITERION)
    expect(engine.startCalls).toHaveLength(0)
  })

  it('5 · dangling dependency: a title no sibling carries', async () => {
    const { outcome, engine } = await judge({ block: { dependsOn: ['不存在的块'] } })
    expect(outcome.outcome).toBe('veto')
    expect(JSON.stringify(outcome.failures)).toContain('不存在的块')
    expect(engine.startCalls).toHaveLength(0)
  })

  it('5b · dangling dependency: a sibling that is still open', async () => {
    const sibling = blockOf({ id: 'blk-2', title: '写结论', status: 'open' })
    const { outcome, engine } = await judge({ block: { dependsOn: ['写结论'] }, siblings: [sibling] })
    expect(outcome.outcome).toBe('veto')
    expect(JSON.stringify(outcome.failures)).toContain('还没有交工')
    expect(engine.startCalls).toHaveLength(0)
  })

  it('6 · the handoff has its four lines', async () => {
    const { outcome, engine } = await judge({
      handoff: ['做了什么：读完了', '证据：读完了 blocks.jsonl，有一行', '下一步：等验收'].join('\n'),
    })
    expect(outcome.outcome).toBe('veto')
    expect(outcome.failures.map(failure => failure.criterion)).toContain('交接四行')
    expect(engine.startCalls).toHaveLength(0)
  })

  it('leaves the block row untouched and writes only the verdict line', async () => {
    const block = blockOf()
    const row = rowOf(block)
    const before = JSON.stringify(row)
    const engine = new FakeEngine()
    await runBlockSupervisor({
      ctx: ctxWith(engine), config: resolveConfig({}), logger, agent: {} as never,
      row, block, handoff: '一行\n两行\n三行', tasks: goodTasks(), exists, dir: ledgerDir,
    })
    expect(JSON.stringify(row)).toBe(before)
    expect(verdictLines()).toHaveLength(1)
  })
})

describe('declared paths are read in the directory the block was approved in', () => {
  /** A split whose one task writes exactly these paths. */
  function writing(writesPaths: string[]): BlockTaskRow[] {
    return [{ id: 't1', title: '写笔记', objective: '写一段笔记', acceptanceCriteria: [...CRITERIA], writesPaths }]
  }

  it('joins a relative declared path onto the root instead of the process cwd', async () => {
    const root = scratchRoot()
    mkdirSync(join(root, 'notes'), { recursive: true })
    writeFileSync(join(root, 'notes', 'a.md'), '# notes\n')

    const { outcome } = await judge({
      root,
      exists: null,
      judge: false,
      block: { writesPaths: ['notes'] },
      tasks: writing(['notes/a.md:1']),
    })
    expect(outcome.failures).toEqual([])
    expect(outcome.outcome).toBe('skipped')

    // The same root, a file it does not hold: the check still answers, so the skip above
    // is a real answer about the root and not a check that stopped looking.
    const absent = await judge({
      root,
      exists: null,
      judge: false,
      block: { writesPaths: ['notes'] },
      tasks: writing(['notes/b.md']),
    })
    expect(absent.outcome.outcome).toBe('veto')
    expect(absent.outcome.failures.map(failure => failure.criterion)).toContain('notes/b.md')
    expect(JSON.stringify(absent.outcome.failures)).toContain('路径不存在')
  })

  it('treats a symlinked spelling of the approved directory as inside it', async () => {
    const root = scratchRoot()
    mkdirSync(join(root, 'real'), { recursive: true })
    writeFileSync(join(root, 'real', 'a.md'), '# a\n')
    symlinkSync(join(root, 'real'), join(root, 'link'), 'dir')

    const { outcome } = await judge({
      root,
      exists: null,
      judge: false,
      block: { writesPaths: ['real'] },
      tasks: writing(['link/a.md']),
    })
    expect(outcome.failures.map(failure => failure.criterion)).not.toContain(SCOPE_CRITERION)
    expect(outcome.outcome).toBe('skipped')
  })

  it('keeps the scope failure when the two spellings name directories that really differ', async () => {
    const root = scratchRoot()
    mkdirSync(join(root, 'real'), { recursive: true })
    mkdirSync(join(root, 'other'), { recursive: true })
    writeFileSync(join(root, 'real', 'a.md'), '# a\n')
    symlinkSync(join(root, 'real'), join(root, 'link'), 'dir')

    const { outcome } = await judge({
      root,
      exists: null,
      judge: false,
      block: { writesPaths: ['other'] },
      tasks: writing(['link/a.md']),
    })
    expect(outcome.outcome).toBe('veto')
    const scope = outcome.failures.find(failure => failure.criterion === SCOPE_CRITERION)
    expect(scope?.evidence, "the verdict quotes the caller's spelling, never a canonical path").toBe('link/a.md')
  })

  it('names the approval directory and both sides in absolute form in a scope veto', async () => {
    const root = scratchRoot()
    mkdirSync(join(root, 'approved'), { recursive: true })
    mkdirSync(join(root, 'elsewhere'), { recursive: true })
    writeFileSync(join(root, 'elsewhere', 'a.md'), '# a\n')

    const { outcome } = await judge({
      root,
      exists: null,
      block: { writesPaths: ['approved'] },
      tasks: writing(['elsewhere/a.md']),
    })
    expect(outcome.outcome).toBe('veto')
    const scope = outcome.failures.find(failure => failure.criterion === SCOPE_CRITERION)!
    expect(scope.evidence, 'the quote stays the caller\'s own spelling').toBe('elsewhere/a.md')
    // "Not in scope" on its own cannot be checked by whoever reads it: the reason has to
    // say which directory the check stood in, and spell both sides absolutely.
    expect(scope.why).toContain(realpathSync.native(root))
    expect(scope.why).toContain(realpathSync.native(join(root, 'elsewhere', 'a.md')))
    expect(scope.why).toContain(realpathSync.native(join(root, 'approved')))
  })

  it('says the check had no approval directory when a scope veto is written without one', async () => {
    const { outcome } = await judge({
      exists,
      block: { writesPaths: ['other'] },
      tasks: writing(['src/block/tools.ts']),
    })
    expect(outcome.outcome).toBe('veto')
    const scope = outcome.failures.find(failure => failure.criterion === SCOPE_CRITERION)!
    // Not a guessed directory: the reason states what the check actually used.
    expect(scope.why).toContain('没有批准目录')
    expect(scope.why).toContain(realpathSync.native(process.cwd()))
  })

  it('hands a relative path to an injected seam unchanged when there is no root', async () => {
    const seen: string[] = []
    const { outcome } = await judge({
      judge: false,
      exists: (path: string) => {
        seen.push(path)
        return true
      },
    })
    expect(outcome.outcome).toBe('skipped')
    expect(seen, 'no root, no rewriting: the seam sees the string the caller wrote').toEqual(['src/block/tools.ts'])
  })
})

describe('the judge decides only after the bookkeeping is clean', () => {
  it('passes when every criterion is met and the checks are clean', async () => {
    const engine = new FakeEngine()
    engine.answer = {
      criteria: [
        { text: CRITERIA[0], met: true, evidence: ['读完了 blocks.jsonl，有一行'] },
        { text: CRITERIA[1], met: true, evidence: ['结论：接单台子可以用了'] },
      ],
    }
    const { outcome } = await judge({ engine })
    expect(outcome.outcome).toBe('pass')
    expect(outcome.judged).toBe(true)
    expect(outcome.verdict.route).toBe('inherit')
    expect(engine.startCalls).toHaveLength(1)
    expect(engine.startCalls[0]!.meta.name).toBe('Block supervisor')
    expect(engine.startCalls[0]!.maxTotalAgents).toBe(1)
    expect(outcome.verdict.criteria.every(criterion => criterion.met)).toBe(true)
  })

  it('vetoes with a named reason when one criterion is not met', async () => {
    const engine = new FakeEngine()
    engine.answer = {
      criteria: [
        { text: CRITERIA[0], met: true, evidence: ['读完了 blocks.jsonl，有一行'] },
        { text: CRITERIA[1], met: false, evidence: [] },
      ],
    }
    const { outcome } = await judge({ engine })
    expect(outcome.outcome).toBe('veto')
    expect(outcome.verdict.route).toBe('inherit')
    expect(outcome.failures).toHaveLength(1)
    expect(outcome.failures[0]!.criterion).toBe(CRITERIA[1])
    expect(outcome.failures[0]!.why).toContain('监工')
    expect(verdictLines()).toHaveLength(1)
  })

  it('re-fires once when the leg dies in transport, then reports a failed judge', async () => {
    const engine = new FakeEngine()
    engine.throwOnStart = true
    const { outcome } = await judge({ engine })
    expect(engine.startCalls, 'the judge leg is fired twice in one attempt').toHaveLength(2)
    expect(outcome.outcome).toBe('veto')
    expect(JSON.stringify(outcome.failures)).toContain(SUPERVISOR_FAILED)
  })

  it('re-fires once when the answer cannot be parsed, then reports a failed judge', async () => {
    const engine = new FakeEngine()
    engine.answer = 'not json at all'
    const { outcome } = await judge({ engine })
    expect(engine.startCalls).toHaveLength(2)
    expect(outcome.outcome).toBe('veto')
    expect(JSON.stringify(outcome.failures)).toContain(SUPERVISOR_FAILED)
  })

  it('refuses an answer that silently drops a criterion instead of reading it as a no', async () => {
    const engine = new FakeEngine()
    engine.answer = { criteria: [{ text: CRITERIA[0], met: true, evidence: ['有'] }] }
    const { outcome } = await judge({ engine })
    expect(outcome.outcome).toBe('veto')
    expect(JSON.stringify(outcome.failures)).toContain(SUPERVISOR_FAILED)
  })
})

describe('the same evidence never earns a second verdict line', () => {
  it('returns the earlier verdict and appends nothing', async () => {
    const engine = new FakeEngine()
    engine.answer = {
      criteria: [
        { text: CRITERIA[0], met: true, evidence: ['读完了 blocks.jsonl，有一行'] },
        { text: CRITERIA[1], met: true, evidence: ['结论：接单台子可以用了'] },
      ],
    }
    const first = await judge({ engine })
    const second = await judge({ engine })
    expect(first.outcome.evidenceUnchanged).toBe(false)
    expect(second.outcome.evidenceUnchanged).toBe(true)
    expect(second.outcome.verdict.verdictId).toBe(first.outcome.verdict.verdictId)
    expect(verdictLines()).toHaveLength(1)
    expect(engine.startCalls, 'a re-submit with the same evidence asks nothing').toHaveLength(1)
  })

  it('treats a changed handoff as a new attempt', async () => {
    const engine = new FakeEngine()
    engine.answer = {
      criteria: [
        { text: CRITERIA[0], met: true, evidence: ['读完了 blocks.jsonl，有一行'] },
        { text: CRITERIA[1], met: true, evidence: ['结论：接单台子可以用了'] },
      ],
    }
    await judge({ engine })
    const second = await judge({ engine, handoff: GOOD_HANDOFF.replace('下一步：等调度验收', '下一步：补真机 soak') })
    expect(second.outcome.evidenceUnchanged).toBe(false)
    expect(second.outcome.verdict.attempt).toBe(2)
    expect(verdictLines()).toHaveLength(2)
  })

  it('hashes the block, the criteria, the split, the handoff and a scope override', () => {
    const base = { blockId: 'row-1', acceptance: [...CRITERIA], tasks: goodTasks(), handoff: GOOD_HANDOFF }
    expect(evidenceHashOf(base)).toBe(evidenceHashOf({ ...base }))
    expect(evidenceHashOf(base)).not.toBe(evidenceHashOf({ ...base, handoff: `${GOOD_HANDOFF}\n多一行` }))
    expect(evidenceHashOf(base)).not.toBe(evidenceHashOf({
      ...base,
      override: { who: 'user', why: '紧急修复需要修改该文件。' },
    }))
  })
})

describe('a human may overrule the scope veto, and only that one', () => {
  it('passes a scope-only veto when the overrule is recorded', async () => {
    const engine = new FakeEngine()
    engine.answer = {
      criteria: [
        { text: CRITERIA[0], met: true, evidence: ['读完了 blocks.jsonl，有一行'] },
        { text: CRITERIA[1], met: true, evidence: ['结论：接单台子可以用了'] },
      ],
    }
    const { outcome } = await judge({
      engine,
      tasks: [{ id: 't1', title: '读账本', objective: '读', acceptanceCriteria: [...CRITERIA], writesPaths: ['docs/knowledge/STATE.md'] }],
      override: { who: 'operator', why: '这份记录本来就要更新' },
    })
    expect(outcome.outcome).toBe('pass')
    expect(outcome.verdict.override).toEqual({ who: 'operator', why: '这份记录本来就要更新' })
  })

  it('cannot overrule a check that is not about scope', async () => {
    const { outcome } = await judge({ handoff: '一行\n两行', override: { who: 'operator', why: '就这一次' } })
    expect(outcome.outcome).toBe('veto')
    expect(outcome.verdict.override).toBeUndefined()
  })
})

describe('skipping the judge is a third outcome, never a pass', () => {
  it('writes skipped, spends no model call, and keeps the criteria honest', async () => {
    const { outcome, engine } = await judge({ judge: false })
    expect(outcome.outcome).toBe('skipped')
    expect(outcome.judged).toBe(false)
    expect(outcome.verdict.route).toBe('deterministic')
    expect(outcome.verdict.reasons).toEqual([])
    expect(engine.startCalls).toHaveLength(0)
    // A criterion has only met true/false, so a skipped row keeps `met: true` with the
    // skip note as its evidence. That pair is the absence of a judgement, not a pass —
    // the outcome is what says so.
    expect(outcome.verdict.criteria.map(criterion => criterion.met)).toEqual([true, true])
    expect(outcome.verdict.criteria.flatMap(criterion => criterion.evidence)).toEqual([SKIPPED_JUDGE_NOTE, SKIPPED_JUDGE_NOTE])
    expect(SKIPPED_JUDGE_NOTE).toContain('未过监工')

    // And the ledger reads back exactly what was written: no pass is manufactured on the
    // way out, and no row rewrites the criteria into something they are not.
    const rows = await readVerdictRows({ dir: ledgerDir })
    expect(rows).toHaveLength(1)
    expect(rows[0]!.outcome).toBe('skipped')
    expect(rows[0]!.criteria.map(criterion => criterion.met)).toEqual([true, true])
    expect(rows[0]!.criteria.flatMap(criterion => criterion.evidence)).toEqual([SKIPPED_JUDGE_NOTE, SKIPPED_JUDGE_NOTE])
  })

  it('returns the skipped row to a later judge-on close of the same evidence, and says why', async () => {
    const first = await judge({ judge: false })
    expect(first.outcome.outcome).toBe('skipped')
    const engine = new FakeEngine()
    const second = await judge({ engine })
    expect(second.outcome.outcome, 'the same evidence never earns a second verdict line').toBe('skipped')
    expect(second.outcome.evidenceUnchanged).toBe(true)
    expect(second.outcome.judged).toBe(false)
    // The warning must not claim this evidence was judged: it was skipped.
    expect(second.outcome.warnings.join(' ')).toContain('跳过监工')
    expect(second.outcome.warnings.join(' ')).not.toContain('已经判过')
    expect(engine.startCalls, 'an existing verdict is not re-judged').toHaveLength(0)
    expect(verdictLines()).toHaveLength(1)
  })
})

describe('the ledger stays append-only', () => {
  it('reads back exactly the rows it wrote', async () => {
    const engine = new FakeEngine()
    engine.answer = {
      criteria: [
        { text: CRITERIA[0], met: true, evidence: ['读完了 blocks.jsonl，有一行'] },
        { text: CRITERIA[1], met: false, evidence: [] },
      ],
    }
    await judge({ engine })
    const rows = await readVerdictRows({ dir: ledgerDir })
    expect(rows).toHaveLength(1)
    expect(rows[0]!.outcome).toBe('veto')
    expect(rows[0]!.by).toBe('plugin:block-supervisor')
    expect(rows.skipped).toHaveLength(0)
  })
})

describe('a replayed verdict has to still be true', () => {
  // Inside the approved scope (src/block) and closed without the judge, so the row that
  // gets replayed is a `skipped` one and the artifact check is the only thing that moves.
  const writes = (): BlockTaskRow[] => [{
    id: 't1', title: '写笔记', objective: '写一段笔记', acceptanceCriteria: [...CRITERIA], writesPaths: ['src/block/notes.md'],
  }]

  it('stops replaying a stored verdict once a declared artifact is gone', async () => {
    let present = true
    const exists = (path: string): boolean => path.endsWith('notes.md') ? present : true
    const first = await judge({ tasks: writes(), exists, judge: false })
    expect(first.outcome.outcome).toBe('skipped')

    present = false
    const second = await judge({ tasks: writes(), exists, judge: false })
    expect(second.outcome.evidenceUnchanged).toBe(false)
    expect(second.outcome.outcome).toBe('veto')
    expect(second.outcome.failures.map(failure => failure.criterion)).toContain('src/block/notes.md')
  })

  it('still replays that verdict while the artifact is there', async () => {
    const exists = (): boolean => true
    await judge({ tasks: writes(), exists, judge: false })
    const again = await judge({ tasks: writes(), exists, judge: false })
    expect(again.outcome.evidenceUnchanged).toBe(true)
    expect(again.outcome.outcome).toBe('skipped')
  })
})
