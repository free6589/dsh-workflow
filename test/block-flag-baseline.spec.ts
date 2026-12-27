
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import type { UserMessage } from '@deepseek-ai/dsh-llm'
import { createSystemMessage, createUserMessage } from '@deepseek-ai/dsh-llm'
import type { Session } from '@deepseek-ai/dsh-session'
import { createSession } from './session-fixture.js'
import { apply } from '../src/index.js'
import { mountSystemPrompt, mountToolRuntime, provideTestSubagents } from './helpers.js'
import { TASK_LIMITS } from '../src/input.js'
import { LOOP_PROMPT_PREFIX } from '../src/loop.js'
import { setMode } from '../src/mode.js'

const OBJECTIVE = '把接单台子的账本读出来，然后写一句结论'


const noRunEngine = {
  async start(): Promise<never> {
    throw new Error('block-flag-baseline.spec.ts must not start a workflow run')
  },
}


class FakeAgent {
  readonly followups: UserMessage[] = []
  readonly followup = (message: UserMessage): void => { this.followups.push(message) }
  readonly whenIdle = async (): Promise<void> => {}

  constructor(readonly session: Session) {}
}


const mountedContexts: Context[] = []

const previousStopFile = process.env['DSH_WORKFLOW_STOP_FILE']
process.env['DSH_WORKFLOW_STOP_FILE'] = join(process.cwd(), '.tmp', 'block-flag-baseline', 'STOP-does-not-exist')

const previousLedgerDir = process.env['DSH_WORKFLOW_BLOCK_LEDGER_DIR']
mkdirSync(join(process.cwd(), '.tmp'), { recursive: true })
const ledger = mkdtempSync(join(process.cwd(), '.tmp', 'block-flag-baseline-ledger-'))
process.env['DSH_WORKFLOW_BLOCK_LEDGER_DIR'] = ledger

afterAll(async () => {
  for (const ctx of mountedContexts.splice(0)) {
    try { await ctx.fiber.dispose() } catch {  }
  }
  if (previousStopFile === undefined) delete process.env['DSH_WORKFLOW_STOP_FILE']
  else process.env['DSH_WORKFLOW_STOP_FILE'] = previousStopFile
  if (previousLedgerDir === undefined) delete process.env['DSH_WORKFLOW_BLOCK_LEDGER_DIR']
  else process.env['DSH_WORKFLOW_BLOCK_LEDGER_DIR'] = previousLedgerDir
  try { rmSync(ledger, { recursive: true, force: true }) } catch {  }
})

interface Mounted { ctx: Context }

async function mount(overrides: Record<string, unknown> = {}): Promise<Mounted> {
  const ctx = new Context()
  await mountSystemPrompt(ctx)
  await mountToolRuntime(ctx)
  provideTestSubagents(ctx)
  await ctx.plugin({
    name: 'stub-workflow-engine',
    apply(inner: Context) { inner.provide('workflowEngine', noRunEngine) },
  } as never, {} as never)
  apply(ctx as never, { ...overrides })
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

function stable(decision: Decision): string {
  return JSON.stringify(decision, (key, value) => key === 'id' ? '<id>' : value)
}

function diverge(baseline: string, flagged: string): string {
  const limit = Math.min(baseline.length, flagged.length)
  let at = 0
  while (at < limit && baseline[at] === flagged[at]) at += 1
  const from = Math.max(0, at - 40)
  const window = (text: string): string => text.slice(from, at + 60)
  return [
    `first difference at character ${at}`,
    `  baseline (${baseline.length} chars): …${window(baseline)}…`,
    `  flagged  (${flagged.length} chars): …${window(flagged)}…`,
  ].join('\n')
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
    name: 'a repeat dispatch of the same batch keeps the batch it was given',
    messages: () => [userMessage(OBJECTIVE)],
    run: async (mounted, messages) => {
      const agent = new FakeAgent(headed('sess-flag-repeat'))
      const first = await dispatch(mounted, agent, messages)
      expect(first.kind).toBe('enter')
      return await dispatch(mounted, agent, messages, 2)
    },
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


interface BaselineCase {
  name: string
  mints: boolean
  bytes: string
}

interface BaselineFixture {
  format: number
  baseline: string
  normalisation: string
  cases: BaselineCase[]
}

const FIXTURE = JSON.parse(
  readFileSync(new URL('./fixtures/block-flag-baseline.json', import.meta.url), 'utf8'),
) as BaselineFixture

const CASES_BY_NAME = new Map(CASES.map(testCase => [testCase.name, testCase]))

function idCount(bytes: string): number {
  return bytes.split('"<id>"').length - 1
}

function messagesOf(bytes: string): { content?: { text?: string }[], source?: { kind?: string } }[] {
  return (JSON.parse(bytes) as { messages?: { content?: { text?: string }[], source?: { kind?: string } }[] }).messages ?? []
}


describe('the default load answers exactly as the artifact says', () => {
  let shared: Mounted
  let userOff: Mounted

  beforeAll(async () => {
    shared = await mount()
    userOff = await mount({ workflowDefault: 'off' })
  })

  it('pins the eight payloads in the same order as the artifact', () => {
    expect(FIXTURE.cases.map(entry => entry.name)).toEqual(CASES.map(testCase => testCase.name))
  })

  for (const [index, expected] of FIXTURE.cases.entries()) {
    it(`case ${index + 1} · ${expected.name}`, async () => {
      const testCase = CASES_BY_NAME.get(expected.name)
      if (testCase === undefined) throw new Error(`no payload in this file for "${expected.name}"`)
      const target = testCase.overrides?.['workflowDefault'] === 'off' ? userOff : shared
      const flagged = stable(await testCase.run(target, testCase.messages()))
      expect(flagged, `${expected.name}: the decision is not the baseline's\n${diverge(expected.bytes, flagged)}`)
        .toBe(expected.bytes)
    })
  }
})

describe('the artifact is a real pin, not a string that matches itself', () => {
  it('carries eight pass-through decisions and no machine-specific bytes', () => {
    expect(FIXTURE.format).toBe(2)
    expect(FIXTURE.baseline).toMatch(/^m3\.3: the default load after the front desk was deleted/)
    expect(FIXTURE.normalisation).toBe('JSON.stringify with every "id" key replaced by "<id>"')
    expect(FIXTURE.cases).toHaveLength(8)
    for (const entry of FIXTURE.cases) {
      expect(entry.bytes.length, `${entry.name}: a decision must not be empty`).toBeGreaterThan(0)
      expect(entry.bytes, `${entry.name}: every decision names its kind`).toContain('"kind"')
      expect(entry.bytes, `${entry.name}: no random id may reach the artifact`)
        .not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}/)
      expect(entry.bytes, `${entry.name}: no absolute path`).not.toMatch(/\/(?:home|tmp|Users)\//)
      expect(entry.bytes, `${entry.name}: no ISO timestamp`).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:/)
    }
    for (const entry of FIXTURE.cases) {
      expect(entry.bytes, `${entry.name}: nothing may refuse a message`).toContain('"kind":"enter"')
      expect(entry.mints, `${entry.name}: the plugin appends no message`).toBe(false)
    }
    for (const entry of FIXTURE.cases) {
      if (entry.bytes.includes('"messages":[]')) expect(idCount(entry.bytes), `${entry.name}: no message`).toBe(0)
      else expect(idCount(entry.bytes), `${entry.name}: collapsed id count`).toBe(1)
    }
    expect(FIXTURE.cases[6]!.bytes).toBe('{"kind":"enter","messages":[]}')
  })

  it('carries the over-long prompt alone, with no notice appended to it', () => {
    const overLong = FIXTURE.cases[5]!
    const messages = messagesOf(overLong.bytes)
    expect(messages, 'the refused prompt used to carry a second message').toHaveLength(1)
    expect(messages[0]!.source?.kind).toBe('user')
    expect(messages[0]!.content?.[0]?.text).toHaveLength(TASK_LIMITS.objectiveChars + 1)
    expect(overLong.bytes, 'no notice may be appended any more').not.toContain('dsh-workflow')
  })

  it('stops matching when one character of the payload changes', async () => {
    const expected = FIXTURE.cases[0]!
    const testCase = CASES_BY_NAME.get(expected.name)!
    const clean = await mount({ workflowDefault: 'off' })
    const same = stable(await testCase.run(clean, [userMessage(OBJECTIVE)]))
    expect(same).toBe(expected.bytes)

    const altered = await mount({ workflowDefault: 'off' })
    const changed = stable(await testCase.run(altered, [userMessage(`${OBJECTIVE}。`)]))
    expect(changed, 'a one-character payload change must break the comparison').not.toBe(expected.bytes)
  })

  it('stops matching when the message source changes from user to plugin', async () => {
    const expected = FIXTURE.cases[0]!
    const testCase = CASES_BY_NAME.get(expected.name)!
    const fromPlugin = await mount({ workflowDefault: 'off' })
    const changed = stable(await testCase.run(fromPlugin, [systemMessage(OBJECTIVE)]))
    expect(changed, 'a plugin-source message must not answer as a user message').not.toBe(expected.bytes)
  })

  it('answers the same bytes when the intake is switched on explicitly', async () => {
    const withIntake = await mount({ blockIntake: true })
    for (const [index, expected] of FIXTURE.cases.entries()) {
      const testCase = CASES_BY_NAME.get(expected.name)!
      const target = testCase.overrides?.['workflowDefault'] === 'off'
        ? await mount({ blockIntake: true, workflowDefault: 'off' })
        : withIntake
      const flagged = stable(await testCase.run(target, testCase.messages()))
      expect(flagged, `case ${index + 1}: the intake must not intercept a message\n${diverge(expected.bytes, flagged)}`)
        .toBe(expected.bytes)
    }
  })
})
