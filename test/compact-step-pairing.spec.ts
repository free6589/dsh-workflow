import { describe, expect, it } from 'vitest'
import type { Session } from '@deepseek-ai/dsh-session'
import { createSession } from './session-fixture.js'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { createAssistantMessage, createUserMessage } from '@deepseek-ai/dsh-llm'
import { TokenMeter } from '@deepseek-ai/dsh-token-meter'
import { appendAssistantInStep, appendUnloadNotice } from '../src/records.js'


function atPreStep(id: string): Session {
  const session = createSession(id as SessionId)
  session.append('turn/start', { turn: 1 })
  session.append('user/message', createUserMessage({
    content: [{ type: 'text', text: 'run the workflow' }],
    source: { kind: 'user' },
  }), { surfaceOp: 'append' })
  return session
}

function meter(): TokenMeter {
  const instance = Object.create(TokenMeter.prototype) as unknown as {
    states: WeakMap<object, unknown>
    ctx: unknown
    measure: TokenMeter['measure']
  }
  instance.states = new WeakMap()
  instance.ctx = { get: () => undefined }
  return instance as unknown as TokenMeter
}

const silent = { warn: () => {}, info: () => {} }


describe('a plugin row outside an open step breaks the token meter', () => {
  it('replays an unpaired assistant row as a hard error — the `/compact` failure', () => {
    const session = atPreStep('sess-orphan-control')
    session.append('assistant/message', {
      turn: 1,
      step: 0,
      message: createAssistantMessage({
        content: [{ type: 'text', text: '档位：团队档' }],
        source: { provider: 'dsh-workflow', model: 'workflow-receipt' },
      }),
      stream: [],
    }, { surfaceOp: 'append' })

    expect(() => meter().measure(session)).toThrow(/assistant\/message at seq 2 has no matching step\/start event/)
    expect(() => meter().measure(session)).toThrow(/assistant\/message at seq 2/)
  })
})


describe('the plugin never writes an assistant row without an open step', () => {
  it('refuses the instant receipt at pre-step, so the session still measures', () => {
    const session = atPreStep('sess-receipt-pre-step')

    expect(appendAssistantInStep(session, '档位：团队档', { provider: 'dsh-workflow', model: 'workflow-receipt' }, silent, 'instant receipt')).toBe(false)

    expect(session.ownEvents().filter(event => event.type === 'assistant/message')).toEqual([])
    const measurement = meter().measure(session)
    expect(measurement.totalTokens).toBeGreaterThan(0)
  })

  it('writes the receipt at the open step’s own pair, and still measures', () => {
    const session = atPreStep('sess-receipt-in-step')
    session.append('step/start', { turn: 1, step: 0 })

    expect(appendAssistantInStep(session, '档位：团队档', { provider: 'dsh-workflow', model: 'workflow-receipt' }, silent, 'instant receipt')).toBe(true)

    const rows = session.ownEvents().filter(event => event.type === 'assistant/message')
    expect(rows).toHaveLength(1)
    expect(rows[0]!.data).toMatchObject({ turn: 1, step: 0 })
    expect(() => meter().measure(session)).not.toThrow()
  })

  it('keeps the unload notice as a record when the disposal has no step to attach to', async () => {
    const session = atPreStep('sess-notice-pre-step')

    expect(appendUnloadNotice(session, '[dsh-workflow] the run was cut by an unload', silent)).toBe(true)

    expect(session.ownEvents().filter(event => event.type === 'assistant/message')).toEqual([])
    expect(() => meter().measure(session)).not.toThrow()
    const { TERMINAL_RECORD } = await import('../src/records.js')
    const kept = session.ownEvents()
      .map(event => (String((event as { type?: unknown }).type) === TERMINAL_RECORD
        ? (event as { data?: { text?: string } }).data
        : undefined))
      .filter(record => record !== undefined)
    expect(kept.map(record => record.text)).toEqual(['[dsh-workflow] the run was cut by an unload'])
  })
})


describe('repair of an already-orphaned assistant row', () => {
  it('a terminal record carrying the same words passes the meter the orphan broke', async () => {
    const { recordTerminal, TERMINAL_RECORD } = await import('../src/records.js')
    const orphanText = '[dsh-workflow] the run was cut by an unload'

    const broken = atPreStep('sess-repair-orphan')
    broken.append('assistant/message', {
      turn: 1,
      step: 0,
      message: createAssistantMessage({
        content: [{ type: 'text', text: orphanText }],
        source: { provider: 'dsh-workflow', model: 'workflow-notice' },
      }),
      stream: [],
    }, { surfaceOp: 'append' })
    expect(() => meter().measure(broken)).toThrow(/has no matching step\/start event/)

    const repaired = atPreStep('sess-repair-terminal')
    expect(recordTerminal(repaired, orphanText, silent)).toBe(true)
    expect(repaired.ownEvents().filter(event => event.type === 'assistant/message')).toEqual([])
    expect(() => meter().measure(repaired)).not.toThrow()
    const kept = repaired.ownEvents()
      .map(event => (String((event as { type?: unknown }).type) === TERMINAL_RECORD
        ? (event as { data?: { text?: string } }).data
        : undefined))
      .filter(record => record !== undefined)
    expect(kept.map(record => record.text)).toEqual([orphanText])
  })
})

describe('openStepOf reads the same boundary the meter enforces', () => {
  const boundary = async (): Promise<typeof import('../src/records.js')> => import('../src/records.js')

  it('closes on step/end and on turn/end', async () => {
    const { openStepOf } = await boundary()
    const session = atPreStep('sess-open-step-boundary')
    session.append('step/start', { turn: 1, step: 0 })
    expect(openStepOf(session)).toEqual({ turn: 1, step: 0 })

    session.append('step/end', { turn: 1, step: 0 })
    expect(openStepOf(session)).toBeUndefined()

    session.append('step/start', { turn: 1, step: 1 })
    expect(openStepOf(session)).toEqual({ turn: 1, step: 1 })

    session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
    expect(openStepOf(session)).toBeUndefined()
  })

  it('reports no open step for a session that cannot list its events', async () => {
    const { openStepOf } = await boundary()
    expect(openStepOf({} as Session)).toBeUndefined()
  })
})
