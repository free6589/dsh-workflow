
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import type { WorkflowMeta, WorkflowStartRequest } from '../src/workflow-engine.js'
import type { UserMessage } from '@deepseek-ai/dsh-llm'
import { createSystemMessage, createUserMessage } from '@deepseek-ai/dsh-llm'
import { SESSION_FORMAT_VERSION } from '@deepseek-ai/dsh-session'
import type { Session } from '@deepseek-ai/dsh-session'
import { createSession } from './session-fixture.js'
import { apply } from '../src/index.js'
import {
  previewBlocks, previewById, resetPreviews, rowHashOf, type BlockRow, type BlockStatus,
} from '../src/block/index.js'
import { BLOCK_TOOL_NAMES } from '../src/block/tools.js'
import { setMode } from '../src/mode.js'
import { closeAllSteering, openSteering, pullSteering } from '../src/steering.js'
import { delay, mountSystemPrompt, mountToolRuntime, provideTestSubagents } from './helpers.js'


let ledgerDir = ''
const previousLedgerDir = process.env['DSH_WORKFLOW_BLOCK_LEDGER_DIR']
const previousStopFile = process.env['DSH_WORKFLOW_STOP_FILE']
const tempDirs: string[] = []

function tempDir(label: string): string {
  const dir = mkdtempSync(join(process.cwd(), '.tmp', `block-tools-${label}-`))
  tempDirs.push(dir)
  return dir
}

beforeAll(() => {
  mkdirSync(join(process.cwd(), '.tmp'), { recursive: true })
  ledgerDir = mkdtempSync(join(process.cwd(), '.tmp', 'block-tools-'))
  process.env['DSH_WORKFLOW_BLOCK_LEDGER_DIR'] = ledgerDir
  process.env['DSH_WORKFLOW_STOP_FILE'] = join(ledgerDir, 'STOP-does-not-exist')
})

afterAll(() => {
  if (previousLedgerDir === undefined) delete process.env['DSH_WORKFLOW_BLOCK_LEDGER_DIR']
  else process.env['DSH_WORKFLOW_BLOCK_LEDGER_DIR'] = previousLedgerDir
  if (previousStopFile === undefined) delete process.env['DSH_WORKFLOW_STOP_FILE']
  else process.env['DSH_WORKFLOW_STOP_FILE'] = previousStopFile
  try { rmSync(ledgerDir, { recursive: true, force: true }) } catch {  }
  for (const dir of tempDirs.splice(0)) {
    try { rmSync(dir, { recursive: true, force: true }) } catch {  }
  }
})

beforeEach(() => {
  resetPreviews()
  for (const file of ['blocks.jsonl', 'verdicts.jsonl', 'heartbeats.jsonl']) {
    try { rmSync(join(ledgerDir, file), { force: true }) } catch {  }
  }
})


interface EngineResult { value: unknown; stopReason: string; agentsStarted: number }

class FakeRun {
  readonly id = 'run-block-tools'
  readonly meta: WorkflowStartRequest['meta']
  readonly dispose = vi.fn(async () => {})
  readonly result: Promise<EngineResult>
  private settle!: (value: EngineResult) => void
  readonly cancel = vi.fn(() => {
    this.settle({ value: null, stopReason: 'cancelled', agentsStarted: 0 })
  })

  constructor(request: WorkflowStartRequest) {
    this.meta = request.meta
    this.result = new Promise(resolve => { this.settle = resolve })
  }

  complete(value: unknown): void {
    this.settle({ value, stopReason: 'completed', agentsStarted: 1 })
  }
}

const SUPERVISOR_OK = {
  criteria: [
    { text: '账本里有一行', met: true, evidence: ['读完了 blocks.jsonl，有一行'] },
    { text: '结论写出来了', met: true, evidence: ['结论：接单台子可以用了'] },
  ],
}

class FakeEngine {
  readonly startCalls: (WorkflowStartRequest & { meta: WorkflowMeta })[] = []
  judgeAnswer: unknown = SUPERVISOR_OK
  autoSettle = true

  async start(request: WorkflowStartRequest): Promise<FakeRun> {
    this.startCalls.push(request as WorkflowStartRequest & { meta: WorkflowMeta })
    const run = new FakeRun(request)
    request.signal?.addEventListener('abort', () => run.cancel(), { once: true })
    if (this.autoSettle && (request.meta as WorkflowMeta).name === 'Block supervisor') {
      const scripted = await runScript(request.script, this.judgeAnswer)
      run.complete(scripted)
    }
    return run
  }
}

async function runScript(script: string, answer: unknown): Promise<unknown> {
  const { runWorkflowScript } = await import('./helpers.js')
  const result = await runWorkflowScript(script, {}, async () => answer)
  return result.report
}


const mountedContexts: Context[] = []

afterEach(async () => {
  for (const ctx of mountedContexts.splice(0)) {
    try { await ctx.fiber.dispose() } catch {  }
  }
  closeAllSteering()
})

interface Mounted { ctx: Context; engine: FakeEngine }

async function mount(): Promise<Mounted> {
  const ctx = new Context()
  await mountSystemPrompt(ctx)
  await mountToolRuntime(ctx)
  provideTestSubagents(ctx)
  const engine = new FakeEngine()
  await ctx.plugin({
    name: 'stub-workflow-engine',
    apply(inner: Context) { inner.provide('workflowEngine', engine) },
  } as never, {} as never)
  apply(ctx as never, { blockIntake: true, workflowDefault: 'off' } as never)
  mountedContexts.push(ctx)
  return { ctx, engine }
}

function headed(id: string, dir?: string): Session {
  const live = dir === undefined
    ? createSession(id)
    : createSession(id, {
        header: {
          version: SESSION_FORMAT_VERSION,
          id: id as never,
          createdAt: Date.now(),
          cwd: dir,
          isSeeded: false,
        } as never,
      })
  live.append('step/start', { turn: 1, step: 1 })
  live.append('system/message', { turn: 1, step: 1, message: createSystemMessage('test head') }, { surfaceOp: 'append' })
  live.append('step/end', { turn: 1, step: 1 })
  const optedIn = setMode(live, { v: 1, enabled: true, turn: 1, setBy: 'command:/workflow', workflowMode: 'full' })
  if (!optedIn.ok) throw new Error(`the harness session could not opt into workflow mode: ${optedIn.reason ?? 'unknown'}`)
  return live
}

function say(live: Session, text: string): void {
  const message = createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } as never }) as UserMessage
  live.append('user/message', message, { surfaceOp: 'append' })
}

function ask(live: Session, callId: string, question = '这一单可以开工吗？'): void {
  live.append('tool/call', {
    turn: 1,
    step: 1,
    callId: callId as never,
    name: 'ask_user_question',
    arguments: JSON.stringify({
      questions: [{ id: 'q1', question, options: [{ label: '确认' }, { label: '再看看' }] }],
    }),
  })
}

interface CardAnswerItem { id: string, selected: string[], custom?: string }

function cardAnswerBatch(live: Session, callId: string, answers: CardAnswerItem[], question = '这一单可以开工吗？'): void {
  const message = createUserMessage({
    content: [{
      type: 'text',
      text: JSON.stringify({
        kind: 'answer_to_pending_question',
        tool: 'ask_user_question',
        callId,
        questions: [{ id: 'q1', question, options: [{ label: '确认' }, { label: '再看看' }] }],
        answers,
      }),
    }],
    source: { kind: 'user-question-reply', callId, outcome: 'answered' } as never,
  }) as UserMessage
  live.append('user/message', message, { surfaceOp: 'append' })
}

function cardAnswer(live: Session, callId: string, selected: string[], question = '这一单可以开工吗？'): void {
  cardAnswerBatch(live, callId, [{ id: 'q1', selected }], question)
}

function execOf(live: Session): unknown {
  return { agent: { session: live }, signal: new AbortController().signal }
}

async function call(
  mounted: Mounted,
  name: string,
  args: Record<string, unknown>,
  live: Session,
): Promise<Record<string, unknown>> {
  const tool = mounted.ctx.tools.get(name)
  expect(tool, `${name} must be registered when blockIntake is on`).toBeDefined()
  return await (tool as unknown as { execute(args: unknown, exec: unknown): Promise<Record<string, unknown>> })
    .execute(args, execOf(live)) as Record<string, unknown>
}

function ledgerLines(): string[] {
  try {
    return readFileSync(join(ledgerDir, 'blocks.jsonl'), 'utf8').split('\n').filter(line => line.trim() !== '')
  } catch {
    return []
  }
}

function verdictLines(): string[] {
  try {
    return readFileSync(join(ledgerDir, 'verdicts.jsonl'), 'utf8').split('\n').filter(line => line.trim() !== '')
  } catch {
    return []
  }
}

const BLOCKS = [
  {
    title: '读账本',
    objective: '把 blocks.jsonl 读出来',
    deliverable: '一段读账本的结论',
    acceptance: ['账本里有一行', '结论写出来了'],
    writesPaths: ['src/block'],
    execution: 'workflow',
  },
  {
    title: '写结论',
    objective: '把结论写进交接',
    deliverable: '四行交接',
    acceptance: ['结论写出来了'],
    execution: 'foreman',
    dependsOn: ['读账本'],
  },
] as const

async function preview(
  mounted: Mounted,
  live: Session,
  extra: Record<string, unknown> = {},
): Promise<Record<string, unknown>> {
  return await call(mounted, BLOCK_TOOL_NAMES.open, {
    mode: 'preview',
    objective: '把接单台子的账本读出来，然后写一句结论',
    blocks: BLOCKS,
    ...extra,
  }, live)
}

async function approveAfterPreview(live: Session, text = '确认'): Promise<void> {
  await delay(5)
  say(live, text)
}

async function startSplit(
  mounted: Mounted,
  live: Session,
  extra: Record<string, unknown> = {},
): Promise<Record<string, unknown>> {
  const previewed = await preview(mounted, live, extra)
  await approveAfterPreview(live)
  return await call(mounted, BLOCK_TOOL_NAMES.open, {
    mode: 'start',
    preview_id: previewed['preview_id'],
    split_hash: previewed['split_hash'],
    approval: { kind: 'user', quote: '确认' },
  }, live)
}

function ledgerRow(index: number): { id?: string, root?: string } {
  const line = ledgerLines()[index]
  if (line === undefined) throw new Error(`the ledger has no line ${index}`)
  return JSON.parse(line) as { id?: string, root?: string }
}

const NOTES_BLOCKS = [
  {
    title: '写笔记',
    objective: '把一条笔记写进 notes/a.md',
    deliverable: 'notes/a.md',
    acceptance: ['notes/a.md 写好了'],
    writesPaths: ['notes'],
  },
] as const

const NOTES_HANDOFF = [
  '做了什么：在 notes/a.md 里写下了一条笔记',
  '证据：notes/a.md 写好了，文件就在批准的目录里',
  '没做：没有写第二份，也没有改批准范围外的文件',
  '下一步：等验收',
].join('\n')


describe('dsh_open_block: preview writes nothing and start records the approved split', () => {
  it('previews a split without touching the ledger', async () => {
    const mounted = await mount()
    const live = headed('sess-preview')
    const previewed = await preview(mounted, live)
    expect(previewed['requires_user_approval']).toBe(true)
    expect(String(previewed['preview_id'])).toMatch(/^bp-/)
    expect(String(previewed['split_hash'])).toMatch(/^[0-9a-f]{64}$/)
    expect(String(previewed['render'])).toContain('读账本')
    expect(String(previewed['render'])).toContain('确认')
    expect(String(previewed['expires_at'])).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    expect(ledgerLines()).toHaveLength(0)
  })

  it('starts a block once the user says yes in their own words, and does not wait for work', async () => {
    const mounted = await mount()
    const live = headed('sess-start')
    const previewed = await preview(mounted, live)
    await approveAfterPreview(live)
    const started = await call(mounted, BLOCK_TOOL_NAMES.open, {
      mode: 'start',
      preview_id: previewed['preview_id'],
      split_hash: previewed['split_hash'],
      approval: { kind: 'user', quote: '确认' },
    }, live)
    expect(String(started['block_id'])).toMatch(/^[0-9a-f-]{36}$/)
    expect(started['status']).toBe('open')
    expect(started['reused']).toBe(false)
    expect(started['waited_for_run']).toBe(false)
    expect(String(started['ledger_path'])).toContain('blocks.jsonl')
    expect(String(started['dispatch_envelope'])).toContain('读账本')
    expect(ledgerLines()).toHaveLength(1)
    expect(mounted.engine.startCalls).toHaveLength(0)
  })

  it('refuses a quote the session never received', async () => {
    const mounted = await mount()
    const live = headed('sess-noquote')
    const previewed = await preview(mounted, live)
    await approveAfterPreview(live, '我想想再说')
    await expect(call(mounted, BLOCK_TOOL_NAMES.open, {
      mode: 'start',
      preview_id: previewed['preview_id'],
      split_hash: previewed['split_hash'],
      approval: { kind: 'user', quote: '确认' },
    }, live)).rejects.toMatchObject({ code: 'approval-required' })
    expect(ledgerLines()).toHaveLength(0)
  })

  it('refuses a hedge even when the words contain an approval', async () => {
    const mounted = await mount()
    const live = headed('sess-hedge')
    const previewed = await preview(mounted, live)
    await approveAfterPreview(live, '先别开工，等一下')
    await expect(call(mounted, BLOCK_TOOL_NAMES.open, {
      mode: 'start',
      preview_id: previewed['preview_id'],
      split_hash: previewed['split_hash'],
      approval: { kind: 'user', quote: '先别开工' },
    }, live)).rejects.toMatchObject({ code: 'not-approval' })
    expect(ledgerLines()).toHaveLength(0)
  })

  it('refuses a split that changed after the preview', async () => {
    const mounted = await mount()
    const live = headed('sess-changed')
    const previewed = await preview(mounted, live)
    await approveAfterPreview(live)
    await expect(call(mounted, BLOCK_TOOL_NAMES.open, {
      mode: 'start',
      preview_id: previewed['preview_id'],
      split_hash: 'f'.repeat(64),
      approval: { kind: 'user', quote: '确认' },
    }, live)).rejects.toMatchObject({ code: 'split-changed' })
  })

  it('refuses an expired preview instead of the misleading "no such preview"', async () => {
    const mounted = await mount()
    const live = headed('sess-expired')
    const stale = previewBlocks({
      sessionId: 'sess-expired',
      objective: '把接单台子的账本读出来',
      blocks: BLOCKS as never,
      now: Date.now() - 90 * 60_000,
    })
    await approveAfterPreview(live)
    await expect(call(mounted, BLOCK_TOOL_NAMES.open, {
      mode: 'start',
      preview_id: stale.previewId,
      split_hash: stale.splitHash,
      approval: { kind: 'user', quote: '确认' },
    }, live)).rejects.toMatchObject({ code: 'preview-expired' })
  })

  it('refuses a preview id it never issued', async () => {
    const mounted = await mount()
    const live = headed('sess-unknown')
    await expect(call(mounted, BLOCK_TOOL_NAMES.open, {
      mode: 'start',
      preview_id: 'bp-not-a-preview',
      split_hash: 'a'.repeat(64),
      approval: { kind: 'user', quote: '确认' },
    }, live)).rejects.toMatchObject({ code: 'not-found' })
  })

  it('is idempotent: the same split started twice is the same block', async () => {
    const mounted = await mount()
    const live = headed('sess-idempotent')
    const previewed = await preview(mounted, live)
    await approveAfterPreview(live)
    const args = {
      mode: 'start',
      preview_id: previewed['preview_id'],
      split_hash: previewed['split_hash'],
      approval: { kind: 'user', quote: '确认' },
    }
    const first = await call(mounted, BLOCK_TOOL_NAMES.open, args, live)
    const second = await call(mounted, BLOCK_TOOL_NAMES.open, args, live)
    expect(second['block_id']).toBe(first['block_id'])
    expect(second['reused']).toBe(true)
    expect(ledgerLines()).toHaveLength(1)
  })

  it('names the mode it needs instead of guessing', async () => {
    const mounted = await mount()
    const live = headed('sess-mode')
    await expect(call(mounted, BLOCK_TOOL_NAMES.open, { mode: 'open' }, live))
      .rejects.toMatchObject({ code: 'invalid' })
    await expect(call(mounted, BLOCK_TOOL_NAMES.open, { mode: 'preview', objective: '', blocks: [] }, live))
      .rejects.toMatchObject({ code: 'invalid' })
  })

  it('counts a card answer only for a question asked after the preview, and only for what the user picked', async () => {
    const mounted = await mount()
    const startArgs = (previewed: Record<string, unknown>): Record<string, unknown> => ({
      mode: 'start',
      preview_id: previewed['preview_id'],
      split_hash: previewed['split_hash'],
      approval: { kind: 'user', quote: '确认' },
    })

    const asked = headed('sess-card-asked')
    const previewed = await preview(mounted, asked)
    await delay(5)
    ask(asked, 'call-after-preview')
    cardAnswer(asked, 'call-after-preview', ['确认'])
    const started = await call(mounted, BLOCK_TOOL_NAMES.open, startArgs(previewed), asked)
    expect(String(started['block_id'])).toMatch(/^[0-9a-f-]{36}$/)
    expect(started['waited_for_run']).toBe(false)
    expect(ledgerLines()).toHaveLength(1)

    const early = headed('sess-card-early')
    ask(early, 'call-before-preview')
    await delay(5)
    const earlyPreview = await preview(mounted, early)
    await delay(5)
    cardAnswer(early, 'call-before-preview', ['确认'])
    await expect(call(mounted, BLOCK_TOOL_NAMES.open, startArgs(earlyPreview), early))
      .rejects.toMatchObject({ code: 'approval-required' })
    expect(ledgerLines()).toHaveLength(1)

    const unasked = headed('sess-card-unasked')
    const unaskedPreview = await preview(mounted, unasked)
    await delay(5)
    ask(unasked, 'call-that-was-asked')
    cardAnswer(unasked, 'call-never-asked', ['确认'])
    await expect(call(mounted, BLOCK_TOOL_NAMES.open, startArgs(unaskedPreview), unasked))
      .rejects.toMatchObject({ code: 'approval-required' })
    expect(ledgerLines()).toHaveLength(1)

    const quoted = headed('sess-card-quoted')
    const quotedPreview = await preview(mounted, quoted)
    await delay(5)
    ask(quoted, 'call-quoted', '用户说了「确认」吗？')
    cardAnswer(quoted, 'call-quoted', ['再看看'], '用户说了「确认」吗？')
    await expect(call(mounted, BLOCK_TOOL_NAMES.open, startArgs(quotedPreview), quoted))
      .rejects.toMatchObject({ code: 'approval-required' })
    expect(ledgerLines()).toHaveLength(1)
  })

  it('records a card nod as question-reply and a typed yes as user, with the user\'s own words either way', async () => {
    const mounted = await mount()
    const startArgs = (previewed: Record<string, unknown>, kind = 'user'): Record<string, unknown> => ({
      mode: 'start',
      preview_id: previewed['preview_id'],
      split_hash: previewed['split_hash'],
      approval: { kind, quote: '确认' },
    })
    const rowAt = (index: number): { approval: { kind: string, quote: string } } =>
      JSON.parse(ledgerLines()[index] ?? '{}') as { approval: { kind: string, quote: string } }

    const carded = headed('sess-kind-card')
    const cardedPreview = await preview(mounted, carded)
    await delay(5)
    ask(carded, 'call-kind-card')
    cardAnswerBatch(carded, 'call-kind-card', [{ id: 'q1', selected: ['确认'], custom: '就按这个来' }])
    const fromCard = await call(mounted, BLOCK_TOOL_NAMES.open, startArgs(cardedPreview), carded)
    expect(rowAt(0).approval).toMatchObject({ kind: 'question-reply', quote: '确认' })
    expect(rowAt(0).approval.quote).not.toContain('answer_to_pending_question')

    resetPreviews()
    const readBack = await call(mounted, BLOCK_TOOL_NAMES.status, { block_id: fromCard['block_id'] }, carded)
    expect(readBack['approval']).toMatchObject({ kind: 'question-reply', quote: '确认' })

    const typed = headed('sess-kind-typed')
    const typedPreview = await preview(mounted, typed)
    await approveAfterPreview(typed)
    await call(mounted, BLOCK_TOOL_NAMES.open, startArgs(typedPreview), typed)
    expect(rowAt(1).approval).toMatchObject({ kind: 'user', quote: '确认' })

    const typedCard = headed('sess-kind-card-custom')
    const typedCardPreview = await preview(mounted, typedCard)
    await delay(5)
    ask(typedCard, 'call-kind-card-custom')
    cardAnswerBatch(typedCard, 'call-kind-card-custom', [{ id: 'q1', selected: [], custom: '确认' }])
    await call(mounted, BLOCK_TOOL_NAMES.open, startArgs(typedCardPreview), typedCard)
    expect(rowAt(2).approval).toMatchObject({ kind: 'question-reply', quote: '确认' })

    const declared = headed('sess-kind-declared')
    const declaredPreview = await preview(mounted, declared)
    await delay(5)
    ask(declared, 'call-kind-declared')
    cardAnswer(declared, 'call-kind-declared', ['确认'])
    await call(mounted, BLOCK_TOOL_NAMES.open, startArgs(declaredPreview, 'operator'), declared)
    expect(rowAt(3).approval).toMatchObject({ kind: 'operator', quote: '确认' })
  })
})

describe('dsh_accept_block: a claim keeps the block open and names its plan', () => {
  it('returns the plan id, the split, the scope and the progress', async () => {
    const mounted = await mount()
    const live = headed('sess-accept')
    const previewed = await preview(mounted, live)
    await approveAfterPreview(live)
    const started = await call(mounted, BLOCK_TOOL_NAMES.open, {
      mode: 'start',
      preview_id: previewed['preview_id'],
      split_hash: previewed['split_hash'],
      approval: { kind: 'user', quote: '确认' },
    }, live)
    const claimed = await call(mounted, BLOCK_TOOL_NAMES.accept, { block_id: started['block_id'] }, live)
    expect(String(claimed['plan_id'])).toMatch(/^plan-/)
    expect(claimed['status']).toBe('open')
    expect(claimed['writes_paths']).toEqual(['src/block'])
    expect(claimed['progress']).toEqual({ total: 2, open: 2, accepted: 0, legacy: 0 })
    expect(ledgerLines()).toHaveLength(2)
  })

  it('refuses a block the ledger does not have', async () => {
    const mounted = await mount()
    await expect(call(mounted, BLOCK_TOOL_NAMES.accept, { block_id: 'nope' }, headed('sess-accept-missing')))
      .rejects.toMatchObject({ code: 'not-found' })
    await expect(call(mounted, BLOCK_TOOL_NAMES.accept, {}, headed('sess-accept-empty')))
      .rejects.toMatchObject({ code: 'INVALID_ARGS' })
  })
})

describe('dsh_close_block: bookkeeping first, the judge second', () => {
  it('vetoes a three-line handoff without spending a model call', async () => {
    const mounted = await mount()
    const live = headed('sess-close-veto')
    const previewed = await preview(mounted, live)
    await approveAfterPreview(live)
    const started = await call(mounted, BLOCK_TOOL_NAMES.open, {
      mode: 'start',
      preview_id: previewed['preview_id'],
      split_hash: previewed['split_hash'],
      approval: { kind: 'user', quote: '确认' },
    }, live)
    const closed = await call(mounted, BLOCK_TOOL_NAMES.close, {
      block_id: started['block_id'],
      handoff: '做了什么：读完了\n证据：blocks.jsonl 有一行\n没做：无',
      tasks: [{ title: '读账本', acceptanceCriteria: ['账本里有一行', '结论写出来了'] }],
    }, live)
    expect(closed['outcome']).toBe('veto')
    expect(closed['block_status']).toBe('open')
    expect(JSON.stringify(closed['reasons'])).toContain('交接四行')
    expect(mounted.engine.startCalls, 'a deterministic veto must not ask the model').toHaveLength(0)
    expect(verdictLines()).toHaveLength(1)
  })

  it('passes a complete handoff through the judge and accepts the block', async () => {
    const mounted = await mount()
    const live = headed('sess-close-pass')
    const previewed = await preview(mounted, live)
    await approveAfterPreview(live)
    const started = await call(mounted, BLOCK_TOOL_NAMES.open, {
      mode: 'start',
      preview_id: previewed['preview_id'],
      split_hash: previewed['split_hash'],
      approval: { kind: 'user', quote: '确认' },
    }, live)
    const closed = await call(mounted, BLOCK_TOOL_NAMES.close, {
      block_id: started['block_id'],
      handoff: [
        '做了什么：读完了 blocks.jsonl 并写了结论',
        '证据：读完了 blocks.jsonl，有一行；结论：接单台子可以用了',
        '没做：没有跑真机 soak',
        '下一步：等调度验收',
      ].join('\n'),
      tasks: [{
        title: '读账本',
        acceptanceCriteria: ['账本里有一行', '结论写出来了'],
        writesPaths: ['src/block/tools.ts'],
      }],
    }, live)
    expect(closed['outcome']).toBe('pass')
    expect(closed['block_status']).toBe('accepted')
    expect(mounted.engine.startCalls).toHaveLength(1)
    expect(mounted.engine.startCalls[0]!.meta.name).toBe('Block supervisor')
    expect(mounted.engine.startCalls[0]!.maxTotalAgents).toBe(1)
    expect(verdictLines()).toHaveLength(1)
    expect(ledgerLines().length).toBeGreaterThanOrEqual(2)
    const status = await call(mounted, BLOCK_TOOL_NAMES.status, { block_id: started['block_id'], block: '读账本' }, live)
    expect(status['status']).toBe('accepted')
    expect((status['verdicts'] as unknown[]).length).toBe(1)
    const sibling = await call(mounted, BLOCK_TOOL_NAMES.status, { block_id: started['block_id'] }, live)
    expect(sibling['title']).toBe('写结论')
    expect(sibling['status']).toBe('open')
    expect(sibling['progress']).toEqual({ total: 2, open: 1, accepted: 1, legacy: 0 })
  })

  it('一条带 status: "vetoed" 的手写行仍能读回，并计在 legacy 桶里', async () => {
    const mounted = await mount()
    const live = headed('sess-legacy-vetoed')
    const started = await startSplit(mounted, live)

    const [line] = ledgerLines()
    const row = JSON.parse(line ?? '{}') as BlockRow
    const blocks = row.blocks.map(block => ({ ...block, status: 'vetoed' as unknown as BlockStatus }))
    const legacy: BlockRow = { ...row, blocks, rowHash: '' }
    legacy.rowHash = rowHashOf(legacy)
    writeFileSync(join(ledgerDir, 'blocks.jsonl'), `${JSON.stringify(legacy)}\n`, 'utf8')

    const read = await call(mounted, BLOCK_TOOL_NAMES.status, { block_id: started['block_id'] }, live)
    expect(read['status']).toBe('vetoed')
    expect(read['progress']).toEqual({ total: 2, open: 0, accepted: 0, legacy: 2 })
  })

  it('returns the same verdict for the same evidence instead of a second line', async () => {
    const mounted = await mount()
    const live = headed('sess-close-again')
    const previewed = await preview(mounted, live)
    await approveAfterPreview(live)
    const started = await call(mounted, BLOCK_TOOL_NAMES.open, {
      mode: 'start',
      preview_id: previewed['preview_id'],
      split_hash: previewed['split_hash'],
      approval: { kind: 'user', quote: '确认' },
    }, live)
    const args = {
      block_id: started['block_id'],
      block: '读账本',
      handoff: [
        '做了什么：读完了 blocks.jsonl 并写了结论',
        '证据：读完了 blocks.jsonl，有一行；结论：接单台子可以用了',
        '没做：没有跑真机 soak',
        '下一步：等调度验收',
      ].join('\n'),
      tasks: [{ title: '读账本', acceptanceCriteria: ['账本里有一行', '结论写出来了'], writesPaths: ['src/block/tools.ts'] }],
    }
    const first = await call(mounted, BLOCK_TOOL_NAMES.close, args, live)
    const second = await call(mounted, BLOCK_TOOL_NAMES.close, args, live)
    expect(second['outcome']).toBe(first['outcome'])
    expect(second['evidence_unchanged']).toBe(true)
    expect(verdictLines()).toHaveLength(1)
    expect(mounted.engine.startCalls).toHaveLength(1)
  })

  it('records a skipped close as a third outcome, not as a pass', async () => {
    const mounted = await mount()
    const live = headed('sess-close-skip')
    const previewed = await preview(mounted, live)
    await approveAfterPreview(live)
    const started = await call(mounted, BLOCK_TOOL_NAMES.open, {
      mode: 'start',
      preview_id: previewed['preview_id'],
      split_hash: previewed['split_hash'],
      approval: { kind: 'user', quote: '确认' },
    }, live)
    const closed = await call(mounted, BLOCK_TOOL_NAMES.close, {
      block_id: started['block_id'],
      handoff: [
        '做了什么：读完了 blocks.jsonl 并写了结论',
        '证据：读完了 blocks.jsonl，有一行；结论：接单台子可以用了',
        '没做：没有跑真机 soak',
        '下一步：等调度验收',
      ].join('\n'),
      tasks: [{ title: '读账本', acceptanceCriteria: ['账本里有一行', '结论写出来了'], writesPaths: ['src/block/tools.ts'] }],
      verify: { blockSupervisor: false },
    }, live)
    expect(closed['outcome']).toBe('skipped')
    expect(closed['judged']).toBe(false)
    expect(closed['block_status'], 'the order-time switch still settles the block').toBe('accepted')
    expect(String(closed['not_judged'])).toContain('未过监工')
    expect(mounted.engine.startCalls).toHaveLength(0)
    const criteria = closed['criteria'] as { met: boolean, evidence: string[] }[]
    expect(criteria.map(criterion => criterion.met)).toEqual([true, true])
    expect(criteria.flatMap(criterion => criterion.evidence).every(text => text.includes('未过监工'))).toBe(true)
    const status = await call(mounted, BLOCK_TOOL_NAMES.status, { block_id: started['block_id'], block: '读账本' }, live)
    expect(status['status']).toBe('accepted')
    const verdicts = status['verdicts'] as { outcome: string, judged: boolean, criteria: { met: boolean, evidence: string[] }[] }[]
    expect(verdicts).toHaveLength(1)
    expect(verdicts[0]!.outcome).toBe('skipped')
    expect(verdicts[0]!.judged).toBe(false)
    expect(verdicts[0]!.criteria.map(criterion => criterion.met)).toEqual([true, true])
    expect(status['skips']).toBe(1)
    expect(status['vetoes']).toBe(0)
  })

  it('keeps the judge off when the block was ordered that way, with no verify on close', async () => {
    const mounted = await mount()
    const live = headed('sess-close-row-off')
    const previewed = await preview(mounted, live, { verify: { blockSupervisor: false } })
    await approveAfterPreview(live)
    const started = await call(mounted, BLOCK_TOOL_NAMES.open, {
      mode: 'start',
      preview_id: previewed['preview_id'],
      split_hash: previewed['split_hash'],
      approval: { kind: 'user', quote: '确认' },
    }, live)
    expect(ledgerLines()[0]).toContain('"blockSupervisor":false')
    const closed = await call(mounted, BLOCK_TOOL_NAMES.close, {
      block_id: started['block_id'],
      block: '读账本',
      handoff: [
        '做了什么：读完了 blocks.jsonl 并写了结论',
        '证据：读完了 blocks.jsonl，有一行；结论：接单台子可以用了',
        '没做：没有跑真机 soak',
        '下一步：等调度验收',
      ].join('\n'),
      tasks: [{ title: '读账本', acceptanceCriteria: ['账本里有一行', '结论写出来了'], writesPaths: ['src/block/tools.ts'] }],
    }, live)
    expect(closed['outcome']).toBe('skipped')
    expect(closed['judged']).toBe(false)
    expect(String(closed['not_judged'])).toContain('未过监工')
    expect(mounted.engine.startCalls.map(call => call.meta.name)).not.toContain('Block supervisor')
    expect(mounted.engine.startCalls).toHaveLength(0)
  })

  it('judges by default when the row carries no switch at all', async () => {
    const mounted = await mount()
    const live = headed('sess-close-row-default')
    const previewed = await preview(mounted, live)
    await approveAfterPreview(live)
    const started = await call(mounted, BLOCK_TOOL_NAMES.open, {
      mode: 'start',
      preview_id: previewed['preview_id'],
      split_hash: previewed['split_hash'],
      approval: { kind: 'user', quote: '确认' },
    }, live)
    expect(ledgerLines()[0]).not.toContain('"blockSupervisor"')
    const closed = await call(mounted, BLOCK_TOOL_NAMES.close, {
      block_id: started['block_id'],
      block: '读账本',
      handoff: [
        '做了什么：读完了 blocks.jsonl 并写了结论',
        '证据：读完了 blocks.jsonl，有一行；结论：接单台子可以用了',
        '没做：没有跑真机 soak',
        '下一步：等调度验收',
      ].join('\n'),
      tasks: [{ title: '读账本', acceptanceCriteria: ['账本里有一行', '结论写出来了'], writesPaths: ['src/block/tools.ts'] }],
    }, live)
    expect(closed['outcome']).toBe('pass')
    expect(closed['judged']).toBe(true)
    expect(closed['not_judged']).toBeUndefined()
    expect(mounted.engine.startCalls).toHaveLength(1)
    expect(mounted.engine.startCalls[0]!.meta.name).toBe('Block supervisor')
  })

  it('refuses a close with no task split at all, before any check or model call', async () => {
    const mounted = await mount()
    const live = headed('sess-close-notasks')
    const started = await startSplit(mounted, live)
    await expect(call(mounted, BLOCK_TOOL_NAMES.close, {
      block_id: started['block_id'],
      handoff: [
        '做了什么：读完了 blocks.jsonl 并写了结论',
        '证据：读完了 blocks.jsonl，有一行；结论：接单台子可以用了',
        '没做：没有跑真机 soak',
        '下一步：等调度验收',
      ].join('\n'),
    }, live)).rejects.toMatchObject({ code: 'invalid', message: expect.stringContaining('任务拆法') })
    expect(verdictLines(), 'a refusal is not a verdict').toHaveLength(0)
    expect(mounted.engine.startCalls, 'and it is not a model call either').toHaveLength(0)
  })

  it('keeps a second close working off the split the accepted row already carries', async () => {
    const mounted = await mount()
    const live = headed('sess-close-recorded')
    const started = await startSplit(mounted, live)
    const handoff = [
      '做了什么：读完了 blocks.jsonl 并写了结论',
      '证据：读完了 blocks.jsonl，有一行；结论：接单台子可以用了',
      '没做：没有跑真机 soak',
      '下一步：等调度验收',
    ].join('\n')
    const first = await call(mounted, BLOCK_TOOL_NAMES.close, {
      block_id: started['block_id'],
      block: '读账本',
      handoff,
      tasks: [{ title: '读账本', acceptanceCriteria: ['账本里有一行', '结论写出来了'], writesPaths: ['src/block/tools.ts'] }],
    }, live)
    expect(first['outcome']).toBe('pass')
    const second = await call(mounted, BLOCK_TOOL_NAMES.close, {
      block_id: started['block_id'],
      block: '读账本',
      handoff,
    }, live)
    expect(second['outcome']).toBe(first['outcome'])
    expect(second['evidence_unchanged']).toBe(true)
    expect(verdictLines(), 'the same evidence never earns a second verdict').toHaveLength(1)
  })
})

describe('the approval directory: preview, then the row, then the close', () => {
  it('records the session directory on the preview, and keeps it out of the split hash', async () => {
    const mounted = await mount()
    const dir = tempDir('root-preview')
    const previewed = await preview(mounted, headed('sess-root-preview', dir))
    expect(previewById(String(previewed['preview_id']))?.root).toBe(realpathSync.native(dir))
    expect(ledgerLines(), 'a preview still writes nothing').toHaveLength(0)

    const other = tempDir('root-preview-other')
    const elsewhere = await preview(mounted, headed('sess-root-preview-other', other))
    expect(elsewhere['split_hash']).toBe(previewed['split_hash'])
    expect(previewById(String(elsewhere['preview_id']))?.root).toBe(realpathSync.native(other))

    const relativeRoot = previewBlocks({
      sessionId: 'sess-root-relative',
      objective: '把接单台子的账本读出来，然后写一句结论',
      blocks: BLOCKS as never,
      root: 'relative/dir',
    })
    expect(previewById(relativeRoot.previewId)?.root).toBeUndefined()
  })

  it('writes that directory onto the row, and omits the key when the session had none', async () => {
    const mounted = await mount()
    const dir = tempDir('root-start')
    const started = await startSplit(mounted, headed('sess-root-start', dir))
    expect(ledgerRow(0).id).toBe(started['block_id'])
    expect(ledgerRow(0).root).toBe(realpathSync.native(dir))

    const bare = await startSplit(mounted, headed('sess-root-start-bare'))
    expect(bare['reused']).toBe(false)
    expect(ledgerLines()).toHaveLength(2)
    expect(ledgerLines()[1]).not.toContain('"root"')
  })

  it('closes against the directory the block was approved in, not the closing session\'s', async () => {
    const mounted = await mount()
    mounted.engine.judgeAnswer = {
      criteria: [{ text: 'notes/a.md 写好了', met: true, evidence: ['notes/a.md 就在批准的目录里'] }],
    }
    const dirA = tempDir('root-close-a')
    const dirB = tempDir('root-close-b')
    mkdirSync(join(dirA, 'notes'), { recursive: true })
    writeFileSync(join(dirA, 'notes', 'a.md'), '# 笔记\n')
    expect(existsSync(join(dirB, 'notes', 'a.md')), 'the closing session must not have the artifact').toBe(false)

    const started = await startSplit(mounted, headed('sess-root-close-a', dirA), {
      objective: '写一条笔记',
      blocks: NOTES_BLOCKS,
    })
    expect(ledgerRow(0).root).toBe(realpathSync.native(dirA))

    const closed = await call(mounted, BLOCK_TOOL_NAMES.close, {
      block_id: started['block_id'],
      handoff: NOTES_HANDOFF,
      tasks: [{ title: '写笔记', acceptanceCriteria: ['notes/a.md 写好了'], writesPaths: ['notes/a.md'] }],
    }, headed('sess-root-close-b', dirB))
    expect(closed['outcome']).toBe('pass')
    expect(closed['block_status']).toBe('accepted')
    expect(mounted.engine.startCalls.map(call => call.meta.name)).toEqual(['Block supervisor'])
    expect(verdictLines()).toHaveLength(1)
  })

  it('requires a fresh typed user message before accepting a scope override', async () => {
    const mounted = await mount()
    const dir = tempDir('scope-override-auth')
    mkdirSync(join(dir, 'approved'), { recursive: true })
    mkdirSync(join(dir, 'outside'), { recursive: true })
    writeFileSync(join(dir, 'outside', 'a.md'), '# outside scope\n')
    const live = headed('sess-scope-override-auth', dir)
    const quote = '我明确批准本次超出原批准范围的写入，原因是：紧急修复需要修改该文件。'
    const previewed = await preview(mounted, live, {
      blocks: [{
        title: '写笔记',
        objective: '把笔记写进批准目录',
        deliverable: '一条笔记',
        acceptance: ['账本里有一行', '结论写出来了'],
        writesPaths: ['approved'],
        execution: 'workflow',
      }],
    })
    await delay(5)
    say(live, quote)
    await approveAfterPreview(live)
    const started = await call(mounted, BLOCK_TOOL_NAMES.open, {
      mode: 'start',
      preview_id: previewed['preview_id'],
      split_hash: previewed['split_hash'],
      approval: { kind: 'user', quote: '确认' },
    }, live)

    const tasks = [{
      title: '写笔记',
      acceptanceCriteria: ['账本里有一行', '结论写出来了'],
      writesPaths: ['outside/a.md'],
    }]
    const handoff = [
      '做了什么：检查了账本并写好结论',
      '证据：账本里有一行，结论也写出来了',
      '没做：没有做其他目录的清理',
      '下一步：等待复核',
    ].join('\n')
    const override = { who: 'user', why: '紧急修复需要修改该文件。', quote }

    await expect(call(mounted, BLOCK_TOOL_NAMES.close, {
      block_id: started['block_id'], handoff, tasks, override,
    }, live)).rejects.toMatchObject({ code: 'scope-override-required' })
    expect(verdictLines()).toHaveLength(0)
    expect(mounted.engine.startCalls).toHaveLength(0)

    const first = await call(mounted, BLOCK_TOOL_NAMES.close, {
      block_id: started['block_id'], handoff, tasks,
    }, live)
    expect(first['outcome']).toBe('veto')
    expect(first['block_status']).toBe('open')
    expect(verdictLines()).toHaveLength(1)

    await delay(5)
    say(live, `我不批准：${quote}`)
    await expect(call(mounted, BLOCK_TOOL_NAMES.close, {
      block_id: started['block_id'], handoff, tasks, override,
    }, live)).rejects.toMatchObject({ code: 'scope-override-required' })
    expect(verdictLines()).toHaveLength(1)

    await delay(5)
    say(live, '我明确批准本次超出原批准范围的写入')
    const phraseOnlyOverride = { who: 'user', why: '范围写入', quote: '我明确批准本次超出原批准范围的写入' }
    await expect(call(mounted, BLOCK_TOOL_NAMES.close, {
      block_id: started['block_id'], handoff, tasks, override: phraseOnlyOverride,
    }, live)).rejects.toMatchObject({ code: 'scope-override-required' })
    expect(verdictLines()).toHaveLength(1)

    await delay(5)
    say(live, quote)
    const second = await call(mounted, BLOCK_TOOL_NAMES.close, {
      block_id: started['block_id'], handoff, tasks, override,
    }, live)

    expect(second['outcome']).toBe('pass')
    expect(second['block_status']).toBe('accepted')
    expect(verdictLines()).toHaveLength(2)
    const verdictRows = verdictLines().map(line => JSON.parse(line) as { outcome: string; override?: { who: string; why: string } })
    expect(verdictRows[0]?.outcome).toBe('veto')
    expect(verdictRows[1]).toMatchObject({ outcome: 'pass', override: { who: 'user', why: '紧急修复需要修改该文件。' } })
    expect(mounted.engine.startCalls.map(call => call.meta.name)).toEqual(['Block supervisor'])
  })

  it('writes a scope veto that names the approval directory and both sides absolutely', async () => {
    const mounted = await mount()
    const dir = tempDir('root-scope-veto')
    mkdirSync(join(dir, 'notes'), { recursive: true })
    mkdirSync(join(dir, 'elsewhere'), { recursive: true })
    writeFileSync(join(dir, 'elsewhere', 'a.md'), '# 别处\n')

    const started = await startSplit(mounted, headed('sess-root-scope-veto', dir), {
      objective: '写一条笔记',
      blocks: NOTES_BLOCKS,
    })
    const closed = await call(mounted, BLOCK_TOOL_NAMES.close, {
      block_id: started['block_id'],
      handoff: NOTES_HANDOFF,
      tasks: [{ title: '写笔记', acceptanceCriteria: ['notes/a.md 写好了'], writesPaths: ['elsewhere/a.md'] }],
    }, headed('sess-root-scope-veto-close', tempDir('root-scope-veto-close')))

    expect(closed['outcome']).toBe('veto')
    expect(closed['block_status']).toBe('open')
    expect(mounted.engine.startCalls, 'a scope veto is deterministic').toHaveLength(0)
    const reasons = closed['reasons'] as { criterion: string, evidence: string, why: string }[]
    const scope = reasons.find(reason => reason.criterion === '范围 ⊆ 批准')!
    expect(scope.evidence, 'the quote stays the caller\'s own spelling').toBe('elsewhere/a.md')
    expect(scope.why).toContain(realpathSync.native(dir))
    expect(scope.why).toContain(realpathSync.native(join(dir, 'elsewhere', 'a.md')))
    expect(scope.why).toContain(realpathSync.native(join(dir, 'notes')))
  })

  it('does not fall back to the process cwd when the artifact only exists there', async () => {
    const mounted = await mount()
    const dir = tempDir('root-cwd-row')
    const underCwd = join(process.cwd(), '.tmp', `block-tools-cwd-${process.pid}-${tempDirs.length}`)
    tempDirs.push(underCwd)
    mkdirSync(join(underCwd, 'notes'), { recursive: true })
    writeFileSync(join(underCwd, 'notes', 'a.md'), '# 笔记\n')
    const declared = join(relative(process.cwd(), underCwd), 'notes', 'a.md')

    const started = await startSplit(mounted, headed('sess-root-cwd-row', dir), {
      objective: '写一条笔记',
      blocks: [{
        title: '写笔记',
        objective: '把一条笔记写进 notes/a.md',
        deliverable: 'notes/a.md',
        acceptance: ['那条笔记写好了'],
        writesPaths: [relative(process.cwd(), underCwd)],
      }],
    })
    const closed = await call(mounted, BLOCK_TOOL_NAMES.close, {
      block_id: started['block_id'],
      handoff: NOTES_HANDOFF,
      tasks: [{ title: '写笔记', acceptanceCriteria: ['那条笔记写好了'], writesPaths: [declared] }],
    }, headed('sess-root-cwd-close', tempDir('root-cwd-close')))

    expect(closed['outcome']).toBe('veto')
    expect(JSON.stringify(closed['reasons'])).toContain('不存在')
    expect(mounted.engine.startCalls, 'a missing artifact is a deterministic veto').toHaveLength(0)
    expect(verdictLines()).toHaveLength(1)
  })
})

describe('dsh_block_status: reads the block back', () => {
  it('lists this session\'s blocks and reads one in full', async () => {
    const mounted = await mount()
    const live = headed('sess-status')
    const previewed = await preview(mounted, live)
    await approveAfterPreview(live)
    const started = await call(mounted, BLOCK_TOOL_NAMES.open, {
      mode: 'start',
      preview_id: previewed['preview_id'],
      split_hash: previewed['split_hash'],
      approval: { kind: 'user', quote: '确认' },
    }, live)
    const list = await call(mounted, BLOCK_TOOL_NAMES.status, {}, live)
    const listed = list['blocks'] as { block_id: string, block: string }[]
    expect(listed.map(entry => entry.block_id)).toEqual([started['block_id'], started['block_id']])
    expect(listed.map(entry => entry.block)).toEqual(['blk-1', 'blk-2'])
    const one = await call(mounted, BLOCK_TOOL_NAMES.status, { block_id: started['block_id'], block: 'blk-1' }, live)
    expect(one['title']).toBe('读账本')
    expect(one['status']).toBe('open')
    expect(one['approval']).toMatchObject({ kind: 'user', quote: '确认' })
    expect(one['vetoes']).toBe(0)
    expect(one['report']).toMatchObject({ run_id: null, checkpoint: null })
    const other = await call(mounted, BLOCK_TOOL_NAMES.status, {}, headed('sess-status-other'))
    expect(other['blocks']).toEqual([])
  })
})

describe('dsh_steer and dsh_stop: only a workflow block has a channel', () => {
  it('refuses a dispatcher block and names the way to reach it', async () => {
    const mounted = await mount()
    const live = headed('sess-steer')
    const previewed = await preview(mounted, live)
    await approveAfterPreview(live)
    const started = await call(mounted, BLOCK_TOOL_NAMES.open, {
      mode: 'start',
      preview_id: previewed['preview_id'],
      split_hash: previewed['split_hash'],
      approval: { kind: 'user', quote: '确认' },
    }, live)
    const foreman = previewBlocks({
      sessionId: 'sess-steer',
      objective: '把结论写出来',
      blocks: [{ title: '写结论', objective: '写', deliverable: '一段结论', acceptance: ['写出来了'], execution: 'foreman' }],
    })
    await approveAfterPreview(live)
    const foremanBlock = await call(mounted, BLOCK_TOOL_NAMES.open, {
      mode: 'start',
      preview_id: foreman.previewId,
      split_hash: foreman.splitHash,
      approval: { kind: 'user', quote: '确认' },
    }, live)
    await expect(call(mounted, BLOCK_TOOL_NAMES.steer, { block_id: foremanBlock['block_id'], text: '换个方向' }, live))
      .rejects.toMatchObject({ code: 'invalid', message: expect.stringContaining('send_message') })
    await expect(call(mounted, BLOCK_TOOL_NAMES.stop, { block_id: foremanBlock['block_id'] }, live))
      .rejects.toMatchObject({ code: 'invalid', message: expect.stringContaining('send_message') })
    expect(started['block_id']).not.toBe(foremanBlock['block_id'])
  })

  it('queues a demand for a workflow block that is really running', async () => {
    const mounted = await mount()
    const live = headed('sess-steer-workflow')
    const previewed = await preview(mounted, live)
    await approveAfterPreview(live)
    const started = await call(mounted, BLOCK_TOOL_NAMES.open, {
      mode: 'start',
      preview_id: previewed['preview_id'],
      split_hash: previewed['split_hash'],
      approval: { kind: 'user', quote: '确认' },
    }, live)
    await expect(call(mounted, BLOCK_TOOL_NAMES.steer, { block_id: started['block_id'], text: '顺便查一下' }, live))
      .rejects.toMatchObject({ code: 'invalid' })
    const { token } = openSteering('sess-steer-workflow')
    const queued = await call(mounted, BLOCK_TOOL_NAMES.steer, { block_id: started['block_id'], text: '顺便查一下' }, live)
    expect(queued['queued']).toBe(true)
    expect(pullSteering(token).intents.map(intent => intent.text)).toEqual(['顺便查一下'])
  })

  it('stops a workflow block only when its run is still live', async () => {
    const mounted = await mount()
    const live = headed('sess-stop')
    const previewed = await preview(mounted, live)
    await approveAfterPreview(live)
    const started = await call(mounted, BLOCK_TOOL_NAMES.open, {
      mode: 'start',
      preview_id: previewed['preview_id'],
      split_hash: previewed['split_hash'],
      approval: { kind: 'user', quote: '确认' },
    }, live)
    const stopped = await call(mounted, BLOCK_TOOL_NAMES.stop, { block_id: started['block_id'] }, live)
    expect(stopped['stopped']).toBe(false)
    expect(String(stopped['reason'])).toContain('run_id')
  })
})

describe('admission: a session that never turned workflow mode on cannot use the intake', () => {
  function headedWithoutMode(id: string): Session {
    const live = createSession(id as never)
    live.append('step/start', { turn: 1, step: 1 })
    live.append('system/message', { turn: 1, step: 1, message: createSystemMessage('test head') }, { surfaceOp: 'append' })
    live.append('step/end', { turn: 1, step: 1 })
    return live
  }

  it('refuses with mode-off before it reads the ledger, and the same call passes once the session opts in', async () => {
    const mounted = await mount()
    const stranger = headedWithoutMode('sess-no-mode')
    await expect(call(mounted, BLOCK_TOOL_NAMES.open, {
      mode: 'preview',
      objective: '把接单台子的账本读出来',
      blocks: BLOCKS,
    }, stranger)).rejects.toMatchObject({ code: 'mode-off', message: expect.stringContaining('mode-off') })
    await expect(call(mounted, BLOCK_TOOL_NAMES.status, {}, stranger))
      .rejects.toMatchObject({ code: 'mode-off' })
    expect(ledgerLines()).toHaveLength(0)

    const optedIn = headed('sess-mode-on')
    const previewed = await preview(mounted, optedIn)
    expect(String(previewed['preview_id'])).toMatch(/^bp-/)
    expect(ledgerLines(), 'a preview still writes nothing').toHaveLength(0)
  })
})
