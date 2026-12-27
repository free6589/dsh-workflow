import { afterEach, describe, expect, it } from 'vitest'
import { DispatcherSession } from '../src/dispatcher/dispatcher.js'

let sessions: DispatcherSession[] = []

afterEach(async () => {
  for (const session of sessions.splice(0)) await session.stop()
})

function freshSession(): DispatcherSession {
  const session = new DispatcherSession()
  session.start()
  sessions.push(session)
  return session
}

describe('DispatcherSession intent serialization (W-P2-3)', () => {
  it('answers two concurrent same-id creates with exactly one success and one duplicate-id refusal', async () => {
    const session = freshSession()
    const [first, second] = await Promise.all([
      session.handle({ op: 'create', id: 't1', title: 'First writer', owner: 'lead/agent-a' }),
      session.handle({ op: 'create', id: 't1', title: 'Second writer', owner: 'lead/agent-b' }),
    ])

    const wins = [first, second].filter(decision => decision.ok)
    const losses = [first, second].filter(decision => !decision.ok)
    expect(wins.length).toBe(1)
    expect(losses.length).toBe(1)
    expect(losses[0]?.code).toBe('invalid:duplicate-id')
    const rows = session.list()
    expect(rows.length).toBe(1)
    expect(rows[0]?.owner).toBe(first.ok ? 'lead/agent-a' : 'lead/agent-b')
  })

  it('lets a concurrently dependent intent see the create it depends on', async () => {
    const session = freshSession()
    const [created, reassigned] = await Promise.all([
      session.handle({ op: 'create', id: 't2', title: 'Depends on me' }),
      session.handle({ op: 'reassign', id: 't2', owner: 'lead/agent-a' }),
    ])

    expect(created.ok).toBe(true)
    expect(reassigned.ok).toBe(true)
    expect(session.get('t2')).toMatchObject({ id: 't2', owner: 'lead/agent-a' })
  })
})
