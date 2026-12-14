import { Session } from '@deepseek-ai/dsh-session'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { UserMessage } from '@deepseek-ai/dsh-llm'
import { describe, expect, it } from 'vitest'
import {
  installScheduleVerified,
  isScheduleDelivery,
  scheduleVerifiedInstruction,
  withScheduleVerifiedInstruction,
} from '../src/schedule-verified.js'
import { DEFAULT_SCHEDULE_VERIFIED_WORK, resolveConfig } from '../src/config.js'

/**
 * Scheduler-triggered verified work: one instruction on a delivery, and nothing else.
 *
 * What is pinned here, and why each pin exists:
 *
 * - **A scheduled turn is told to produce a verified report.** The instruction has to
 *   name the workflow tool, ask for one acceptance check per outcome, and say that a pass
 *   without evidence is not a pass. This is the whole feature: without those three the
 *   block is decoration, and a delivery keeps running as an unverified chat turn.
 * - **Only a delivery is touched.** The batch's other messages come back as the very
 *   same objects, and a batch with no delivery comes back as the very same decision.
 *   `agent/pre-step` is a shared waterfall: rewriting a message this listener was not
 *   asked about would change a user's own turn.
 * - **Identity survives the append.** The delivery keeps its id, its source and its
 *   original text as a byte-identical prefix, so the row the Host commits is the row it
 *   delivered plus one block.
 * - **Off is inert, and the default is off.** With the switch off no listener is
 *   registered at all, and with the live read off nothing is appended — the second form
 *   matters because a flip can happen while the plugin is loaded.
 * - **No Schedule service means no delivery.** A profile that composes no Schedule cannot
 *   receive one, so a message claiming to be one is forged and is left alone; the
 *   ordinary path is untouched either way.
 * - **A child's delivery is not the parent's work**, and a downstream `reject` is handed
 *   back exactly as it arrived.
 */

/* ---------------------------------------------------------------- fixtures -- */

/** The model-facing tool name a default configuration resolves to. */
const TOOL = resolveConfig({} as never).toolName

/** A session with a head, so a plugin-written `user/message` is a legal append. */
function headed(id: string): Session {
  const session = Session.create(id as never)
  session.append('step/start', { turn: 0, step: 1 })
  session.append('step/end', { turn: 0, step: 1 })
  return session
}

/** One message of a claimed batch, with an explicit source kind. */
function sourced(text: string, kind: string): UserMessage {
  return createUserMessage({ content: [{ type: 'text', text }], source: { kind } as never }) as UserMessage
}

interface Payload {
  agent: { session: Session }
  messages: UserMessage[]
  turn: number
  step: number
}

type Decision =
  | { kind: 'reject' }
  | { kind: 'enter', messages: UserMessage[] }

interface Harness {
  dispatch: (payload: Partial<Payload>, next?: () => Promise<Decision>) => Promise<Decision>
  warnings: () => string[]
  handlers: () => number
}

interface InstallOptions {
  /** The load-time switch; `false` means "register nothing". */
  enabled?: boolean
  /** The live configuration value, which can differ from the load-time one. */
  live?: boolean
  /** The Schedule probe; omitted means the probe is not asked at all. */
  scheduleAvailable?: (() => boolean) | undefined
}

/** Install the real listener over a capture-only context. */
function harness(options: InstallOptions = {}): Harness {
  const handlers: Array<(payload: Payload, next: () => Promise<Decision>) => Promise<Decision>> = []
  const warnings: string[] = []
  const config = resolveConfig({ scheduleVerifiedWork: options.live ?? true } as never)
  installScheduleVerified({
    ctx: { on: (event: string, handler: unknown) => {
      expect(event).toBe('agent/pre-step')
      handlers.push(handler as never)
      return () => {}
    } },
    logger: { warn: (text: string) => { warnings.push(text) } },
    enabled: options.enabled ?? true,
    config,
    readConfig: () => resolveConfig({ scheduleVerifiedWork: options.live ?? true } as never),
    ...options.scheduleAvailable === undefined ? {} : { scheduleAvailable: options.scheduleAvailable },
  })
  return {
    dispatch: async (payload, next) => {
      expect(handlers).toHaveLength(1)
      const full = {
        agent: { session: headed('sess-schedule-verified') },
        messages: [],
        turn: 1,
        step: 1,
        ...payload,
      } as Payload
      const base = next ?? (async () => ({ kind: 'enter', messages: full.messages }) as Decision)
      return await handlers[0]!(full, base)
    },
    warnings: () => warnings,
    handlers: () => handlers.length,
  }
}

/** Every text block of one message, in order. */
function texts(message: UserMessage): string[] {
  return message.content
    .filter((block): block is { type: 'text', text: string } => block.type === 'text')
    .map(block => block.text)
}

/* ------------------------------------------------------------- instruction -- */

describe('the instruction states the verified path, in the delivery language', () => {
  it('names the workflow tool and the evidence rule in both languages', () => {
    const en = scheduleVerifiedInstruction('en', TOOL)
    expect(en).toContain(TOOL)
    expect(en).toContain('acceptance')
    expect(en).toContain('evidence')
    expect(en.toLowerCase()).toContain('not a pass')
    expect(en).toContain('report')

    const zh = scheduleVerifiedInstruction('zh', TOOL)
    expect(zh).toContain(TOOL)
    expect(zh).toContain('验收')
    expect(zh).toContain('证据')
    expect(zh).toContain('不算通过')
    expect(zh).toContain('报告')
  })

  it('is a command, not a suggestion', () => {
    // The case this exists for is the model that already decided to answer on its own, so
    // the block states a constraint on the shape of the turn.
    expect(scheduleVerifiedInstruction('zh', TOOL)).not.toContain('请你')
    expect(scheduleVerifiedInstruction('en', TOOL).toLowerCase()).not.toContain('could you')
  })
})

/* ---------------------------------------------------------------- delivery -- */

describe('only a scheduler delivery is read as one', () => {
  it('reads the Host source kind', () => {
    expect(isScheduleDelivery(sourced('continue', 'schedule'))).toBe(true)
    expect(isScheduleDelivery(sourced('hello', 'user'))).toBe(false)
    expect(isScheduleDelivery(sourced('answer', 'user-question-reply'))).toBe(false)
    expect(isScheduleDelivery(null)).toBe(false)
    expect(isScheduleDelivery(undefined)).toBe(false)
    expect(isScheduleDelivery({} as never)).toBe(false)
  })
})

/* --------------------------------------------------------------- injection -- */

describe('a scheduled turn is told to produce a verified report', () => {
  it('appends exactly one block to the delivery and none to the rest of the batch', async () => {
    const delivery = sourced('[SCHEDULE REMINDER] check the five things', 'schedule')
    const typed = sourced('跟这件事无关的一句', 'user')
    const { dispatch } = harness()
    const decision = await dispatch({ messages: [delivery, typed] })
    expect(decision.kind).toBe('enter')
    if (decision.kind !== 'enter') return
    // The user's own message is handed back as the same object.
    expect(decision.messages[1]).toBe(typed)
    expect(texts(decision.messages[0]!)).toHaveLength(2)
    expect(texts(decision.messages[0]!)[1]).toBe(scheduleVerifiedInstruction('en', TOOL))
  })

  it('keeps the delivery byte-identical up to the trailing block', async () => {
    const original = '[SCHEDULE REMINDER] check the five things and tell me what broke'
    const delivery = sourced(original, 'schedule')
    const { dispatch } = harness()
    const decision = await dispatch({ messages: [delivery] })
    if (decision.kind !== 'enter') throw new Error('expected an enter')
    const rewritten = decision.messages[0]!
    expect(rewritten.id).toBe(delivery.id)
    expect(rewritten.role).toBe(delivery.role)
    expect((rewritten as { source?: unknown }).source).toBe((delivery as { source?: unknown }).source)
    expect(texts(rewritten)[0]).toBe(original)
    expect(texts(rewritten).join('\n\n').startsWith(original), 'the delivered text is still a verbatim prefix').toBe(true)
  })

  it('follows the language of the delivery', async () => {
    const { dispatch } = harness()
    const zh = await dispatch({ messages: [sourced('把今天要查的五件事过一遍', 'schedule')] })
    const en = await dispatch({ messages: [sourced('check the five things', 'schedule')] })
    if (zh.kind !== 'enter' || en.kind !== 'enter') throw new Error('expected an enter')
    expect(texts(zh.messages[0]!)[1]).toContain('验收')
    expect(texts(en.messages[0]!)[1]).toContain('acceptance')
  })

  it('instructs every delivery in a batch and leaves a delivery-free batch identical', async () => {
    const first = sourced('first thing', 'schedule')
    const second = sourced('second thing', 'schedule')
    const { dispatch } = harness()
    const both = await dispatch({ messages: [first, second] })
    if (both.kind !== 'enter') throw new Error('expected an enter')
    expect(texts(both.messages[0]!)).toHaveLength(2)
    expect(texts(both.messages[1]!)).toHaveLength(2)

    const plain = await dispatch({ messages: [sourced('just a typed turn', 'user')] })
    expect(plain.kind).toBe('enter')
    if (plain.kind !== 'enter') return
    expect(texts(plain.messages[0]!)).toHaveLength(1)
  })
})

/* ------------------------------------------------------------------ inert -- */

describe('off is inert and the ordinary path is untouched', () => {
  it('registers no listener when the load-time switch is off', () => {
    const { handlers } = harness({ enabled: false })
    expect(handlers()).toBe(0)
  })

  it('appends nothing when the live configuration reads off', async () => {
    const delivery = sourced('check the five things', 'schedule')
    const { dispatch } = harness({ live: false })
    const decision = await dispatch({ messages: [delivery] })
    if (decision.kind !== 'enter') throw new Error('expected an enter')
    expect(decision.messages[0]).toBe(delivery)
    expect(texts(decision.messages[0]!)).toHaveLength(1)
  })

  it('is off by default', () => {
    expect(DEFAULT_SCHEDULE_VERIFIED_WORK).toBe(false)
    expect(resolveConfig({} as never).scheduleVerifiedWork).toBe(false)
    expect(resolveConfig({ scheduleVerifiedWork: true } as never).scheduleVerifiedWork).toBe(true)
    expect(() => resolveConfig({ scheduleVerifiedWork: 'onn' } as never)).toThrow(/scheduleVerifiedWork must be true or false/)
  })

  it('leaves the batch alone on a Host that composes no Schedule', async () => {
    const delivery = sourced('check the five things', 'schedule')
    const { dispatch, warnings } = harness({ scheduleAvailable: () => false })
    const decision = await dispatch({ messages: [delivery] })
    if (decision.kind !== 'enter') throw new Error('expected an enter')
    expect(decision.messages[0]).toBe(delivery)
    expect(warnings()).toEqual([])
  })

  it('appends nothing, and warns, when the probe cannot answer', async () => {
    const delivery = sourced('check the five things', 'schedule')
    const { dispatch, warnings } = harness({ scheduleAvailable: () => { throw new Error('service lookup failed') } })
    const decision = await dispatch({ messages: [delivery] })
    if (decision.kind !== 'enter') throw new Error('expected an enter')
    expect(decision.messages[0]).toBe(delivery)
    expect(warnings().join('\n')).toContain('could not tell whether this Host composes Schedule')
  })
})

/* -------------------------------------------------------------- boundaries -- */

describe('the boundaries a shared waterfall has to keep', () => {
  it('does not instruct a delivery inside a delegated child', async () => {
    const session = headed('sess-schedule-verified')
    Object.assign(session, { header: { origin: 'subagent', delegationDepth: 1 } })
    const delivery = sourced('check the five things', 'schedule')
    const { dispatch } = harness()
    const decision = await dispatch({ agent: { session }, messages: [delivery] })
    if (decision.kind !== 'enter') throw new Error('expected an enter')
    expect(decision.messages[0]).toBe(delivery)
  })

  it('hands a downstream reject back as the same object', async () => {
    const rejection = { kind: 'reject' as const }
    const { dispatch } = harness()
    const decision = await dispatch({ messages: [sourced('check', 'schedule')] }, async () => rejection)
    expect(decision).toBe(rejection)
  })
})

/* --------------------------------------------------------------- appendix -- */

describe('the append helper is the only writer', () => {
  it('adds the block and changes nothing else', () => {
    const delivery = sourced('do the scheduled thing', 'schedule')
    const rewritten = withScheduleVerifiedInstruction(delivery, 'en', TOOL)
    expect(rewritten.id).toBe(delivery.id)
    expect(rewritten.content).toHaveLength(delivery.content.length + 1)
    expect(rewritten.content.slice(0, delivery.content.length)).toEqual(delivery.content)
  })
})
