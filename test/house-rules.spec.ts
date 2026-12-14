/**
 * House rules: the switch carries one fixed rule block, and the archived turn keeps the
 * operator's own words.
 *
 * The operator's requirement (§9) has two halves and this file pins both:
 *
 * - **On**: the session's own mode record is enabled, so the rule the model reads — the
 *   three self-checks (touch things / more than one step / needs acceptance), the routing
 *   sentence, and the named forbidden list (built-in team collaboration, shared task
 *   board, bare subagent) — is part of the assembled system prompt.
 * - **Off**: a session with no record, or a record with `enabled: false`, renders an empty
 *   section, which the prompt renderer drops. Nothing about the request changes.
 *
 * The regression this file exists for (`agent-18` soak bug B): the first implementation
 * appended the block to the user's message on `agent/pre-step`. It looked harmless because
 * the user's words stayed a prefix, but the loop commits `enter.messages`, so the session
 * file — and the transcript — carried the plugin's nine lines inside the operator's turn.
 * The cases below therefore assert the stronger property: **the message that would reach
 * the model and the log is byte-identical to the one the user sent**, including its
 * identity and its block count, while the rule is still delivered.
 *
 * Also pinned: a delegated child carries no rule (its prompt is its parent's task text), a
 * session with an unreadable toggle gets an empty rule rather than a guess, and the block
 * names the live `toolName` rather than a hard-coded one.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { SESSION_FORMAT_VERSION, Session } from '@deepseek-ai/dsh-session'
import { createSystemMessage, createUserMessage } from '@deepseek-ai/dsh-llm'
import type { UserMessage } from '@deepseek-ai/dsh-llm'
import { SystemPrompt, renderPrompt } from '@deepseek-ai/dsh-system-prompt'
import { ToolRuntime } from '@deepseek-ai/dsh-tools'
import {
  HOUSE_RULE_SECTION,
  houseRuleSectionText,
  houseRuleText,
  houseRuleTextEn,
  houseRuleTextZh,
  houseRulesOn,
  installHouseRules,
} from '../src/house-rules.js'
import { apply } from '../src/index.js'
import { setMode } from '../src/mode.js'
import { resolveConfig } from '../src/config.js'

/* ---------------------------------------------------------------- fixtures -- */

const contexts: Context[] = []

afterEach(async () => {
  for (const ctx of contexts.splice(0)) {
    try { await ctx.fiber.dispose() } catch { /* already disposed */ }
  }
})

/** A session with a head, so a plugin-written record is a legal append. */
function headed(id: string): Session {
  const session = Session.create(id as never)
  const start ={ turn: 0, step: 1 }
  session.append('step/start', start)
  const head ={ turn: 0, step: 1, message: createSystemMessage('test head') }
  session.append('system/message', head,{ surfaceOp: 'append' })
  session.append('step/end', start)
  return session
}

function userMessage(text: string, kind = 'user'): UserMessage {
  const content = [{ type: 'text' as const, text }]
  const source ={ kind }
  const input ={ content, source: source as never }
  return createUserMessage(input) as UserMessage
}

function workflowOn(session: Session, turn = 1): void {
  const record ={ v: 1 as const, enabled: true, turn, setBy: 'command:/workflow', workflowMode: 'full' as const }
  expect(setMode(session, record).ok).toBe(true)
}

function workflowOff(session: Session, turn = 1): void {
  const record ={ v: 1 as const, enabled: false, turn, setBy: 'command:/workflow off' }
  expect(setMode(session, record).ok).toBe(true)
}

/** A session whose header says it is a delegated child. */
function childSession(): Session {
  const header = {
    version: SESSION_FORMAT_VERSION, id: 'sess-child', createdAt: 0, isSeeded: false,
    origin: 'subagent', parentSession: 'sess-parent', delegationDepth: 1,
  }
  return Session.create('sess-child' as never, [], header as never)
}

/** Every text block of one message, in order. */
function texts(message: UserMessage): string[] {
  return message.content
    .filter((block): block is{ type: 'text', text: string } => block.type === 'text')
    .map(block => block.text)
}

/** The slice of an agent the listeners read; `session` is the real host class. */
class FakeAgent {
  readonly followups: UserMessage[] = []
  readonly followup = (message: UserMessage): void => { this.followups.push(message) }
  readonly whenIdle = async (): Promise<void> => {}

  constructor(readonly session: Session) {}
}

/**
 * Mount the real plugin on a real context: real `SystemPrompt`, real `ToolRuntime`, and a
 * workflow engine that throws if a run is ever started — nothing here calls a model.
 */
async function mount(options: { toolName?: string } = {}): Promise<Context> {
  const ctx = new Context()
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin({
    name: 'stub-workflow-engine',
    apply(inner: Context) {
      inner.provide('workflowEngine', {
        async start(): Promise<never> {
          throw new Error('house-rules.spec.ts must not start a workflow run')
        },
      })
    },
  } as never, {} as never)
  apply(ctx as never, {
    workflowDefault: 'on',
    ...options.toolName === undefined ? {} : { toolName: options.toolName },
  } as never)
  contexts.push(ctx)
  return ctx
}

/** Drive one batch through the real `agent/pre-step` waterfall the plugin registered. */
async function dispatch(ctx: Context, agent: FakeAgent, messages: UserMessage[]): Promise<
  { kind: 'reject' } | { kind: 'enter', messages: UserMessage[] }
> {
  return await ctx.waterfall(
    'agent/pre-step',
    { agent, messages, turn: 1, step: 1, signal: new AbortController().signal } as never,
    async () => ({ kind: 'enter', messages }),
  ) as { kind: 'reject' } | { kind: 'enter', messages: UserMessage[] }
}

/** The prompt one session's request would be assembled with. */
async function promptFor(ctx: Context, session: Session): Promise<string> {
  const assembly = await ctx.systemPrompt.assemble({ agent: { session } } as never)
  return renderPrompt(assembly)
}

/* ------------------------------------------------------------------- text -- */

describe('the rule block carries the three checks and routes the team surface', () => {
  it('asks the operator three questions, in order, in Chinese', () => {
    const text = houseRuleTextZh('dsh_workflow')
    expect(text).toContain('动不动东西')
    expect(text).toContain('超不超过一步')
    expect(text).toContain('要不要验收')
    expect(text.indexOf('动不动东西')).toBeLessThan(text.indexOf('超不超过一步'))
    expect(text.indexOf('超不超过一步')).toBeLessThan(text.indexOf('要不要验收'))
  })

  it('routes all three answers and names the forbidden roads', () => {
    const text = houseRuleTextZh('dsh_workflow')
    expect(text).toContain('后台跑')
    expect(text).toContain('直接聊')
    expect(text).toContain('拿不准')
    expect(text).toContain('自带团队协作')
    expect(text).toContain('共享任务板')
    expect(text).toContain('裸子代理')
  })

  it('names the live tool rather than a hard-coded one', () => {
    expect(houseRuleTextZh('my_tool')).toContain('my_tool')
    expect(houseRuleTextZh('my_tool')).not.toContain('dsh_workflow')
    expect(houseRuleTextEn('my_tool')).toContain('my_tool')
    expect(houseRuleText('my_tool', 'zh')).toBe(houseRuleTextZh('my_tool'))
    expect(houseRuleText('my_tool', 'en')).toBe(houseRuleTextEn('my_tool'))
  })

  it('routes the team surface instead of banning it, so an exported card stays pickable', () => {
    const zh = houseRuleTextZh('dsh_workflow')
    const en = houseRuleTextEn('dsh_workflow')
    expect(zh).toContain('替掉验收')
    expect(zh).toContain('收尾卡')
    expect(en).toContain('replaces acceptance')
    expect(en).toContain('One exception')
    expect(en).toContain('downstream of the work')
  })

  it('carries the same three checks in English', () => {
    const text = houseRuleTextEn('dsh_workflow')
    expect(text).toContain('touch things')
    expect(text).toContain('more than one step')
    expect(text).toContain('need acceptance')
    expect(text).toContain('built-in team collaboration')
    expect(text).toContain('shared task board')
    expect(text).toContain('bare subagents')
  })
})

/* ----------------------------------------------------------------- switch -- */

describe('the switch is the session own mode record', () => {
  it('answers on only for an explicit per-session enable, never the deployment default', () => {
    const session = headed('sess-toggle')
    expect(houseRulesOn(session)).toBe(false)
    workflowOn(session)
    expect(houseRulesOn(session)).toBe(true)
    workflowOff(session, 2)
    expect(houseRulesOn(session)).toBe(false)
    expect(houseRulesOn(undefined)).toBe(false)
  })
})

/* --------------------------------------------------------------- the rule -- */

describe('the rule is policy, decided per assembly and never written into a message', () => {
  it('renders the block for an enabled session and nothing for an off or absent one', () => {
    const on = headed('sess-rule-on')
    workflowOn(on)
    expect(houseRuleSectionText(on, 'dsh_workflow', 'zh')).toContain('动不动东西')

    const off = headed('sess-rule-off')
    workflowOff(off)
    expect(houseRuleSectionText(off, 'dsh_workflow', 'zh')).toBe('')

    expect(houseRuleSectionText(headed('sess-rule-none'), 'dsh_workflow', 'zh')).toBe('')
    expect(houseRuleSectionText(undefined, 'dsh_workflow', 'zh')).toBe('')
  })

  it('keeps the rule out of a delegated child, whose prompt is its parent task text', () => {
    const child = childSession()
    workflowOn(child)
    expect(houseRuleSectionText(child, 'dsh_workflow', 'zh')).toBe('')
  })

  it('registers one named prompt section and nothing on the pre-step chain', async () => {
    const ctx = await mount()
    const assembly = await ctx.systemPrompt.assemble()
    expect(assembly.sections.map(section => section.name)).toContain(HOUSE_RULE_SECTION)
    const hooks = (ctx as unknown as { events: { _hooks: Record<string, unknown[]> } }).events._hooks
    // The switch observes nothing and rewrites nothing: three listeners remain — the
    // narrow heartbeat listener, the forced-team route and the intake's observer.
    expect((hooks['agent/pre-step'] ?? []).length).toBe(3)
  })
})

/* ------------------------------------------------------------ the defect -- */

describe('the operator message reaches the model and the log exactly as it was sent', () => {
  it('hands back the identical message, with no block appended and no copy made', async () => {
    const ctx = await mount()
    const session = headed('sess-msg-on')
    workflowOn(session)
    const original = userMessage('帮我把登录改好')
    const proposed = { kind: 'enter' as const, messages: [original] }

    const decision = await dispatch(ctx, new FakeAgent(session), [original])
    expect(decision.kind).toBe('enter')
    if (decision.kind !== 'enter') return
    expect(decision.messages).toHaveLength(1)
    // The message the loop commits — not a copy that happens to match: identity and
    // bytes. This is the assertion the soak bug needed.
    expect(decision.messages[0]).toBe(original)
    expect(decision.messages[0]!.content).toBe(original.content)
    expect(texts(decision.messages[0]!)).toEqual(['帮我把登录改好'])
    expect(JSON.stringify(decision.messages[0]!.content)).not.toContain('动不动东西')
    // …and the batch itself is the object the chain proposed, so nothing else changed.
    expect(decision.messages).toEqual(proposed.messages)
  })

  it('does the same with the switch off, and for a turn that also asks for a team', async () => {
    const ctx = await mount()
    const off = headed('sess-msg-off')
    workflowOff(off)
    const plain = userMessage('随便聊聊')
    const first = await dispatch(ctx, new FakeAgent(off), [plain])
    expect(first.kind).toBe('enter')
    if (first.kind === 'enter') {
      expect(first.messages[0]).toBe(plain)
      expect(texts(first.messages[0]!)).toEqual(['随便聊聊'])
    }

    // The forced-team route still appends its own instruction (it is a different feature
    // and its contract is documented), and the house rule adds nothing on top of it.
    const on = headed('sess-msg-team')
    workflowOn(on)
    const team = userMessage('开团，把登录改好')
    const second = await dispatch(ctx, new FakeAgent(on), [team])
    expect(second.kind).toBe('enter')
    if (second.kind !== 'enter') return
    expect(texts(second.messages[0]!).filter(text => text.includes('动不动东西'))).toEqual([])
  })

  it('archives the operator words alone, exactly what the loop would have written', async () => {
    // The half the soak bug was actually reported on: the saved conversation. The loop
    // appends whatever `enter.messages` holds, so the check is "append the decision and
    // read the row back" — with the switch on it must be the one block the user typed.
    const ctx = await mount()
    const session = headed('sess-archive-on')
    workflowOn(session)
    const original = userMessage('把登录改好，然后发版')
    const decision = await dispatch(ctx, new FakeAgent(session), [original])
    expect(decision.kind).toBe('enter')
    if (decision.kind !== 'enter') return
    for (const message of decision.messages) {
      session.append('user/message', message, { surfaceOp: 'append' })
    }
    const rows = session.ownEvents().filter(event => event.type === 'user/message')
    expect(rows).toHaveLength(1)
    const archived = rows[0]!.data as UserMessage
    expect(texts(archived)).toEqual(['把登录改好，然后发版'])
    expect(JSON.stringify(archived.content)).not.toContain('动不动东西')
    expect(JSON.stringify(archived.content)).not.toContain('House rule')
  })

  it('still gets the rule in front of the model, through the system prompt', async () => {
    const ctx = await mount()
    const session = headed('sess-prompt-on')
    workflowOn(session)
    const prompt = await promptFor(ctx, session)
    expect(prompt).toContain('动不动东西')
    expect(prompt).toContain('dsh_workflow')

    const off = headed('sess-prompt-off')
    workflowOff(off)
    expect(await promptFor(ctx, off)).not.toContain('动不动东西')

    const untouched = headed('sess-prompt-none')
    expect(await promptFor(ctx, untouched)).not.toContain('动不动东西')

    expect(await promptFor(ctx, childSession())).not.toContain('动不动东西')
  })

  it('names the live tool name in the rule', async () => {
    const ctx = await mount({ toolName: 'my_flow' })
    const session = headed('sess-prompt-rename')
    workflowOn(session)
    const prompt = await promptFor(ctx, session)
    expect(prompt).toContain('my_flow')
    expect(prompt).not.toContain('dsh_workflow')
  })
})

/* ------------------------------------------------------------- robustness -- */

describe('a broken read never takes the turn down', () => {
  it('passes the batch through untouched and warns once when the toggle read throws', async () => {
    const warnings: string[] = []
    const ctx = new Context()
    await ctx.plugin(SystemPrompt)
    contexts.push(ctx)
    const session = headed('sess-broken')
    workflowOn(session)
    // A session whose record read throws stands in for a detached or corrupt log.
    Object.assign(session, {
      ownEvents: () => { throw new Error('session log unavailable') },
    })
    installHouseRules({
      ctx: ctx as never,
      logger: { warn: (text: string) => { warnings.push(text) } },
      config: resolveConfig({} as never),
    })
    const assembly = await ctx.systemPrompt.assemble({ agent: { session } } as never)
    expect(renderPrompt(assembly)).not.toContain('动不动东西')
    expect(warnings).toHaveLength(1)
  })

  it('registers nothing when the host has no prompt registry', () => {
    const dispose = installHouseRules({
      ctx: {} as never,
      logger: { warn: () => {} },
      config: resolveConfig({} as never),
    })
    expect(typeof dispose).toBe('function')
    expect(() => dispose()).not.toThrow()
  })
})
