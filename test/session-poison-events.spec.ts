import { describe, expect, it } from 'vitest'
import { createSession } from './session-fixture.js'
import type { Session as SessionType } from '@deepseek-ai/dsh-session'
import {
  PROGRESS_AGENT_END,
  PROGRESS_AGENT_IMAGE,
  PROGRESS_AGENT_TITLE,
  PROGRESS_AGENT_START,
  PROGRESS_GUARDIAN_END,
  PROGRESS_GUARDIAN_FINDING,
  PROGRESS_GUARDIAN_START,
  PROGRESS_PLAN_ANNOUNCE,
  PROGRESS_RUN_END,
  PROGRESS_RUN_START,
  PROGRESS_SUMMARY_FINAL,
  PROGRESS_SUMMARY_REJECTED,
  PROGRESS_VIOLATION,
  createWorkflowProgressRecorder,
} from '../src/records.js'
import { PROGRESS_EVENT_TYPES } from '../src/progress-tab.js'

const NINE = [
  PROGRESS_RUN_START,
  PROGRESS_AGENT_START,
  PROGRESS_AGENT_END,
  PROGRESS_SUMMARY_FINAL,
  PROGRESS_SUMMARY_REJECTED,
  PROGRESS_PLAN_ANNOUNCE,
  PROGRESS_GUARDIAN_START,
  PROGRESS_GUARDIAN_FINDING,
  PROGRESS_GUARDIAN_END,
  PROGRESS_AGENT_IMAGE,
  PROGRESS_AGENT_TITLE,
  PROGRESS_VIOLATION,
  PROGRESS_RUN_END,
] as const

const RETIRED = [
  'tool-workflow/run-start',
  'tool-workflow/agent-start',
  'tool-workflow/agent-end',
  'tool-workflow/summary-final',
  'tool-workflow/summary-rejected',
  'tool-workflow/guardian-start',
  'tool-workflow/guardian-finding',
  'tool-workflow/guardian-end',
  'tool-workflow/run-end',
] as const

function envelopeOf(session: SessionType): { type: string, ignorable?: unknown }[] {
  return session.ownEvents() as unknown as { type: string, ignorable?: unknown }[]
}

function recordFullRun(session: SessionType): string[] {
  const warnings: string[] = []
  const recorder = createWorkflowProgressRecorder(session, {
    warn: (message: string) => { warnings.push(message) },
  })
  recorder.runStart({ id: 'r-poison', meta: { name: '毒性守卫' } })
  recorder.agentStart('r-poison', { seq: 1, label: '执行', phase: '任务 1 · 修', childId: 'c1' })
  recorder.agentEnd('r-poison', { seq: 1, outcome: 'completed' })
  recorder.summaryFinal('r-poison', 1)
  recorder.summaryRejected('r-poison', { drafts: 2, stage: 'check', reason: 'x' })
  recorder.runEnd('r-poison', 'completed')
  return warnings
}

describe('session-poison-events: progress writes never poison the log', () => {
  it('all thirteen routed progress record names live under the plugin record namespace', () => {
    for (const type of NINE) {
      expect(type.startsWith('plugin:dsh-workflow/progress/')).toBe(true)
    }
    expect([...PROGRESS_EVENT_TYPES]).toEqual([...NINE])
  })

  it('everything the recorder writes is ignorable (the poison property)', () => {
    const session = createSession('sess-poison-guard' as never)
    const warnings = recordFullRun(session)
    expect(warnings).toEqual([])
    const events = envelopeOf(session)
    expect(events).toHaveLength(6)
    for (const event of events) {
      expect(event.ignorable).toBe(true)
    }
  })

  it('the recorder never writes the retired tool-workflow lifecycle names', () => {
    const session = createSession('sess-poison-guard-names' as never)
    recordFullRun(session)
    const types = envelopeOf(session).map(event => event.type)
    expect(types).toHaveLength(6)
    for (const type of types) {
      expect((RETIRED as readonly string[]).includes(type)).toBe(false)
    }
    for (const type of types) {
      expect((NINE as readonly string[]).includes(type)).toBe(true)
    }
  })
})
