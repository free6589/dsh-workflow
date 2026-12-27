
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import type { UserMessage } from '@deepseek-ai/dsh-llm'
import { createSystemMessage, createUserMessage } from '@deepseek-ai/dsh-llm'
import type { Session } from '@deepseek-ai/dsh-session'
import { createSession } from './session-fixture.js'
import { apply } from '../src/index.js'
import { mountSystemPrompt, mountToolRuntime, provideTestSubagents } from './helpers.js'
import { BLOCK_LEDGER_VERSION, appendBlockRow } from '../src/block/index.js'
import { HEARTBEATS_FILE, readHeartbeatObservations } from '../src/block/brakes.js'
import { CONFIG_KEYS } from '../src/config.js'
import { HEARTBEATS_LISTEN_FILE, readHeartbeatListenObservations } from '../src/heartbeat-listen.js'
import { TASK_LIMITS } from '../src/input.js'
import { LOOP_PROMPT_PREFIX } from '../src/loop.js'
import { setMode } from '../src/mode.js'

const BLOCK_TOOL_NAMES = [
  'dsh_open_block',
  'dsh_accept_block',
  'dsh_close_block',
  'dsh_block_status',
  'dsh_steer',
  'dsh_stop',
] as const

const ALWAYS_TOOLS = ['dsh_workflow', 'workflow_replan_intents'] as const

const OBJECTIVE = '把接单台子的账本读出来，然后写一句结论'


class FakeAgent {
  readonly followups: UserMessage[] = []
  readonly followup = (message: UserMessage): void => { this.followups.push(message) }
  readonly whenIdle = async (): Promise<void> => {}

  constructor(readonly session: Session) {}
}


const mountedContexts: Context[] = []

const noRunEngine = {
  async start(): Promise<never> {
    throw new Error('block-flag.spec.ts must not start a workflow run')
  },
}

const previousStopFile = process.env['DSH_WORKFLOW_STOP_FILE']
process.env['DSH_WORKFLOW_STOP_FILE'] = `${process.cwd()}/.tmp/block-flag/STOP-does-not-exist`

const previousLedgerDir = process.env['DSH_WORKFLOW_BLOCK_LEDGER_DIR']
mkdirSync(join(process.cwd(), '.tmp'), { recursive: true })
const ledger = mkdtempSync(join(process.cwd(), '.tmp', 'block-flag-heartbeat-'))
process.env['DSH_WORKFLOW_BLOCK_LEDGER_DIR'] = ledger

afterEach(async () => {
  for (const ctx of mountedContexts.splice(0)) {
    try { await ctx.fiber.dispose() } catch {  }
  }
})

afterAll(() => {
  if (previousStopFile === undefined) delete process.env['DSH_WORKFLOW_STOP_FILE']
  else process.env['DSH_WORKFLOW_STOP_FILE'] = previousStopFile
  if (previousLedgerDir === undefined) delete process.env['DSH_WORKFLOW_BLOCK_LEDGER_DIR']
  else process.env['DSH_WORKFLOW_BLOCK_LEDGER_DIR'] = previousLedgerDir
  try { rmSync(ledger, { recursive: true, force: true }) } catch {  }
})

interface Mounted { ctx: Context }

async function mount(
  flag: 'absent' | 'false' | 'true',
  overrides: Record<string, unknown> = {},
): Promise<Mounted> {
  const ctx = new Context()
  await mountSystemPrompt(ctx)
  await mountToolRuntime(ctx)
  provideTestSubagents(ctx)
  await ctx.plugin({
    name: 'stub-workflow-engine',
    apply(inner: Context) { inner.provide('workflowEngine', noRunEngine) },
  } as never, {} as never)
  apply(ctx as never, {
    workflowDefault: 'on',
    ...flag === 'absent' ? {} : { blockIntake: flag === 'true' },
    ...overrides,
  })
  mountedContexts.push(ctx)
  return { ctx }
}

function headed(id: string): Session {
  const live = createSession(id as never)
  live.append('step/start', { turn: 1, step: 1 })
  live.append('system/message', { turn: 1, step: 1, message: createSystemMessage('test head') }, { surfaceOp: 'append' })
  live.append('step/end', { turn: 1, step: 1 })
  return live
}

function userMessage(text: string): UserMessage {
  return createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } as never }) as UserMessage
}

function scheduleMessage(text: string): UserMessage {
  return createUserMessage({
    content: [{ type: 'text', text }],
    source: { kind: 'schedule' } as never,
  }) as UserMessage
}

function systemMessage(text: string): UserMessage {
  return createUserMessage({
    content: [{ type: 'text', text }],
    source: { kind: 'plugin' } as never,
  }) as UserMessage
}

interface Decision { kind: string; messages?: UserMessage[]; reason?: string }

async function dispatch(
  mounted: Mounted,
  agent: FakeAgent,
  messages: UserMessage[],
  turn = 1,
): Promise<Decision> {
  return await mounted.ctx.waterfall(
    'agent/pre-step',
    { agent, messages, turn, step: 1, signal: new AbortController().signal } as never,
    async () => ({ kind: 'enter', messages }),
  ) as Decision
}

function raw(decision: Decision): string {
  return JSON.stringify(decision)
}

function listenerCount(ctx: Context): number {
  const events = (ctx as unknown as { events: { _hooks: Record<string, unknown[]> } }).events
  return (events._hooks['agent/pre-step'] ?? []).length
}


interface Case {
  name: string
  overrides?: Record<string, unknown>
  messages: () => UserMessage[]
  run: (mounted: Mounted, messages: UserMessage[]) => Promise<Decision>
}

const CASES: Case[] = [
  {
    name: 'an ordinary user message with workflow mode off is still an ordinary turn',
    overrides: { workflowDefault: 'off' },
    messages: () => [userMessage(OBJECTIVE)],
    run: async (mounted, messages) => await dispatch(mounted, new FakeAgent(headed('sess-flag-user')), messages),
  },
  {
    name: 'a session whose /workflow toggle is off keeps its pass-through turn',
    messages: () => [userMessage(OBJECTIVE)],
    run: async (mounted, messages) => {
      const session = headed('sess-flag-toggle')
      expect(setMode(session, { v: 1, enabled: false, turn: 1, setBy: 'command:/workflow' }).ok).toBe(true)
      return await dispatch(mounted, new FakeAgent(session), messages)
    },
  },
  {
    name: 'a delegated child session is still an ordinary turn',
    messages: () => [userMessage(OBJECTIVE)],
    run: async (mounted, messages) => {
      const session = headed('sess-flag-subagent')
      Object.assign(session, { header: { origin: 'subagent', delegationDepth: 1 } })
      return await dispatch(mounted, new FakeAgent(session), messages)
    },
  },
  {
    name: 'a Host heartbeat stays a continuation, not a request',
    messages: () => [scheduleMessage(`${LOOP_PROMPT_PREFIX} round 2 of 10`)],
    run: async (mounted, messages) => await dispatch(mounted, new FakeAgent(headed('sess-flag-heartbeat')), messages),
  },
  {
    name: 'an over-long prompt is handed on unchanged, not refused',
    messages: () => [userMessage('长'.repeat(TASK_LIMITS.objectiveChars + 1))],
    run: async (mounted, messages) => await dispatch(mounted, new FakeAgent(headed('sess-flag-long')), messages),
  },
  {
    name: 'an empty batch is a tool continuation, not a request',
    messages: () => [],
    run: async (mounted, messages) => await dispatch(mounted, new FakeAgent(headed('sess-flag-empty')), messages),
  },
  {
    name: 'a plugin-source message is never read as a user request',
    messages: () => [systemMessage('runtime context')],
    run: async (mounted, messages) => await dispatch(mounted, new FakeAgent(headed('sess-flag-context')), messages),
  },
]


describe('a load that omits blockIntake is the same load as blockIntake: true', () => {
  it('registers the same tools', async () => {
    const absent = await mount('absent')
    const explicit = await mount('true')
    for (const name of [...ALWAYS_TOOLS, ...BLOCK_TOOL_NAMES]) {
      expect(
        explicit.ctx.tools.get(name) === undefined,
        `${name}: the two loads must agree on whether it exists`,
      ).toBe(absent.ctx.tools.get(name) === undefined)
    }
    for (const name of [...ALWAYS_TOOLS, ...BLOCK_TOOL_NAMES]) {
      expect(absent.ctx.tools.get(name), `${name} must be registered by default`).toBeDefined()
    }
  })

  it('installs the same listeners', async () => {
    const absent = await mount('absent')
    const explicit = await mount('true')
    expect(listenerCount(absent.ctx)).toBe(3)
    expect(listenerCount(explicit.ctx), 'the key must not change the chain').toBe(listenerCount(absent.ctx))
  })

  it('decides every payload the same way', async () => {
    for (const testCase of CASES) {
      const messages = testCase.messages()
      const before = await mount('absent', testCase.overrides)
      const after = await mount('true', testCase.overrides)
      const baseline = await testCase.run(before, messages)
      const flagged = await testCase.run(after, messages)
      expect(raw(flagged), `${testCase.name}: the decision changed`).toBe(raw(baseline))
    }
  })
})

describe('blockIntake: false removes the intake and nothing else', () => {
  it('registers none of the block tools and keeps the tools that were always there', async () => {
    const mounted = await mount('false')
    for (const name of BLOCK_TOOL_NAMES) {
      expect(mounted.ctx.tools.get(name), `${name} must not exist when the flag is off`).toBeUndefined()
    }
    for (const name of ALWAYS_TOOLS) {
      expect(mounted.ctx.tools.get(name), `${name} is not part of the intake`).toBeDefined()
    }
  })

  it('installs no intake observer but keeps the narrow heartbeat listener', async () => {
    try { rmSync(join(ledger, HEARTBEATS_LISTEN_FILE), { force: true }) } catch {  }
    const off = await mount('false')
    expect(listenerCount(off.ctx), 'off must not add a listener to the chain').toBe(2)
    expect(listenerCount(off.ctx)).toBe(listenerCount((await mount('absent')).ctx) - 1)

    const sessionId = 'sess-brake-off'
    await dispatch(off, new FakeAgent(headed(sessionId)), [scheduleMessage(`${LOOP_PROMPT_PREFIX} round 3`)])
    const recorded = readHeartbeatListenObservations({ dir: ledger })
    expect(recorded, 'the narrow listener writes its own line either way').toHaveLength(1)
    expect(recorded[0]).toMatchObject({ sessionId, outcome: 'continued' })
  })

  it('accepts the switch as a real boolean and refuses anything else', async () => {
    expect(CONFIG_KEYS).toContain('blockIntake')
    expect(() => apply(new Context() as never, { blockIntake: 'yes' } as never))
      .toThrow(/blockIntake must be true or false, got "yes"/)
  })
})

describe('the switch does not decide a user message', () => {
  it('hands the same batch back unchanged in all three shapes', async () => {
    const messages = [userMessage(OBJECTIVE)]
    for (const flag of ['absent', 'true', 'false'] as const) {
      const mounted = await mount(flag)
      const decision = await dispatch(mounted, new FakeAgent(headed(`sess-shape-${flag}`)), messages)
      expect(decision.kind, `${flag}: a user turn is entered`).toBe('enter')
      expect(decision.messages, `${flag}: the batch must be the one the loop claimed`).toBe(messages)
    }
  })
})


describe('the heartbeat observer records a beat and changes no decision', () => {
  beforeEach(() => {
    for (const file of [HEARTBEATS_FILE, HEARTBEATS_LISTEN_FILE, 'blocks.jsonl', 'verdicts.jsonl']) {
      try { rmSync(join(ledger, file), { force: true }) } catch {  }
    }
  })

  async function openBlockFor(sessionId: string): Promise<string> {
    const at = new Date().toISOString()
    const written = await appendBlockRow({
      v: BLOCK_LEDGER_VERSION,
      id: `row-${sessionId}`,
      sessionId,
      objective: '读账本',
      splitHash: 'b'.repeat(64),
      approval: { kind: 'user', quote: '确认', at },
      blocks: [{
        id: 'blk-1',
        title: '读账本',
        objective: '读',
        deliverable: '一段结论',
        acceptance: ['读完了'],
        writesPaths: [],
        dependsOn: [],
        execution: 'workflow',
        status: 'open',
        tasks: [],
      }],
      version: 1,
      createdAt: at,
      updatedAt: at,
      rowHash: '',
    }, { dir: ledger })
    return written.id
  }

  it('adds no observation when the flag is off', async () => {
    const mounted = await mount('false')
    const sessionId = 'sess-brake-off-file'
    await openBlockFor(sessionId)
    const before = readFileSync(join(ledger, 'blocks.jsonl'), 'utf8')
    const decision = await dispatch(mounted, new FakeAgent(headed(sessionId)), [scheduleMessage(`${LOOP_PROMPT_PREFIX} round 3`)])
    expect(decision.kind).toBe('enter')
    expect(existsSync(join(ledger, HEARTBEATS_FILE)), 'off must not create the observation file').toBe(false)
    expect(readFileSync(join(ledger, 'blocks.jsonl'), 'utf8')).toBe(before)
    expect(existsSync(join(ledger, 'verdicts.jsonl'))).toBe(false)
  })

  it('adds exactly one listener and one observation when the flag is on, with identical bytes', async () => {
    const sessionId = 'sess-brake-on'
    await openBlockFor(sessionId)
    const messages = [scheduleMessage(`${LOOP_PROMPT_PREFIX} round 3`)]

    const off = await mount('false')
    const offDecision = await dispatch(off, new FakeAgent(headed(sessionId)), messages)
    const on = await mount('true')
    expect(listenerCount(on.ctx), 'on adds one listener, never replaces one').toBe(3)
    const onDecision = await dispatch(on, new FakeAgent(headed(sessionId)), messages)

    expect(raw(onDecision)).toBe(raw(offDecision))
    const observations = readHeartbeatObservations({ dir: ledger })
    expect(observations).toHaveLength(1)
    expect(observations[0]!.sessionId).toBe(sessionId)
    expect(observations[0]!.blockIds).toEqual([`row-${sessionId}`])
    expect(observations[0]!.kind).toBe('heartbeat')
    expect(existsSync(join(ledger, 'verdicts.jsonl'))).toBe(false)
  })

  it('writes nothing for a beat in a session that owes no work', async () => {
    const on = await mount('true')
    await dispatch(on, new FakeAgent(headed('sess-brake-nothing')), [scheduleMessage(`${LOOP_PROMPT_PREFIX} round 3`)])
    expect(readHeartbeatObservations({ dir: ledger })).toHaveLength(0)
  })

  it('writes nothing for a user message', async () => {
    const sessionId = 'sess-brake-user'
    await openBlockFor(sessionId)
    const on = await mount('true')
    await dispatch(on, new FakeAgent(headed(sessionId)), [userMessage(OBJECTIVE)])
    expect(readHeartbeatObservations({ dir: ledger })).toHaveLength(0)
  })
})
