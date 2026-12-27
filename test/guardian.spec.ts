
import { describe, expect, it, vi } from 'vitest'
import {
  GUARDIAN_LIMITS,
  createRunGuardian,
  guardianChildBudgetMs,
  guardianReportFindings,
  registeredRunGuardians,
  unloadRunGuardians,
} from '../src/guardian.js'
import { createActiveState } from '../src/run.js'
import { resolveConfig } from '../src/config.js'
import { runWorkflow, writesPathsForPhase } from '../src/run.js'
import { createSession } from './session-fixture.js'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type { WorkflowStartRequest } from '../src/workflow-engine.js'

function info(id: string) {
  return { id }
}

function start(seq: number, label = `child-${seq}`) {
  return { seq, label, childId: `child-${seq}` }
}

function end(seq: number, outcome = 'completed') {
  return { seq, outcome }
}

function manualClock(startAt = 1_000_000) {
  let now = startAt
  return {
    now: () => now,
    advance: (ms: number) => { now += ms },
  }
}

describe('guardian child budget', () => {
  it('derives one child budget from the run deadline, capped and floored', () => {
    expect(guardianChildBudgetMs(7_200_000)).toBe(GUARDIAN_LIMITS.childTimeoutCapMs)
    expect(guardianChildBudgetMs(60_000)).toBe(60_000)
    expect(guardianChildBudgetMs(0)).toBe(0)
    expect(guardianChildBudgetMs(-1)).toBe(0)
    expect(guardianChildBudgetMs(1_000)).toBe(0)
    expect(guardianChildBudgetMs(GUARDIAN_LIMITS.childTimeoutFloorMs)).toBe(GUARDIAN_LIMITS.childTimeoutFloorMs)
  })

  it('always follows the configured per-call budget, with or without a guardian route', () => {
    expect(guardianChildBudgetMs(7_200_000, 7_200_000)).toBe(7_200_000)
    expect(guardianChildBudgetMs(3_600_000, 7_200_000)).toBe(3_600_000)
  })
})

describe('resident guardian state machine', () => {
  it('starts with the run and stays parallel: a settling child never fires', () => {
    const clock = manualClock()
    const guardian = createRunGuardian({ runId: 'run-1', childBudgetMs: 10_000, now: clock.now })
    guardian.agentStart(info('run-1'), start(1, 'worker'))
    const cancel = vi.fn()
    guardian.adopt({ id: 'run-1', cancel })
    expect(guardian.stats.children).toBe(1)
    expect(guardian.stats.open).toBe(1)
    clock.advance(2_000)
    guardian.agentEnd(info('run-1'), end(1))
    clock.advance(60_000)
    const settlement = guardian.finish('completed')
    expect(settlement.findings).toEqual([])
    expect(settlement.cancelled).toBe(false)
    expect(cancel).not.toHaveBeenCalled()
  })

  it('ignores foreign runs and duplicate settlements, like the progress recorder', () => {
    const clock = manualClock()
    const guardian = createRunGuardian({ runId: 'run-1', childBudgetMs: 10_000, now: clock.now })
    const cancel = vi.fn()
    guardian.adopt({ id: 'run-1', cancel })
    guardian.agentStart(info('run-other'), start(7, 'foreign'))
    guardian.agentStart(info('run-1'), start(1, 'worker'))
    guardian.agentStart(info('run-1'), start(1, 'worker'))
    guardian.agentEnd(info('run-1'), end(1))
    guardian.agentEnd(info('run-1'), end(1))
    expect(guardian.stats.children).toBe(1)
    expect(guardian.stats.settled).toBe(1)
    clock.advance(120_000)
    const settlement = guardian.finish('completed')
    expect(settlement.findings).toEqual([])
    expect(cancel).not.toHaveBeenCalled()
  })

  it('an end before its start still settles the row once the start arrives', () => {
    const guardian = createRunGuardian({ runId: 'run-1', childBudgetMs: 10_000 })
    const cancel = vi.fn()
    guardian.adopt({ id: 'run-1', cancel })
    guardian.agentEnd(info('run-1'), end(3))
    guardian.agentStart(info('run-1'), start(3, 'late'))
    const stats = guardian.stats
    expect(stats.children).toBe(1)
    expect(stats.settled).toBe(1)
    const settlement = guardian.finish('completed')
    expect(settlement.findings).toEqual([])
    expect(cancel).not.toHaveBeenCalled()
  })
})

describe('stuck-child handling', () => {
  it('discovers a hung child and records a non-destructive rescue/observation finding', () => {
    const clock = manualClock()
    const warnings: string[] = []
    const recorded: Array<{ seq: number, action: string }> = []
    const rescued: Array<{ childId: string, guidance: string }> = []
    const guardian = createRunGuardian({
      runId: 'run-1',
      childBudgetMs: 10_000,
      now: clock.now,
      schedule: () => ({}) as unknown,
      cancelSchedule: () => {},
      logger: { warn: (message: string) => { warnings.push(message) } },
      rescue: (childId, guidance) => { rescued.push({ childId, guidance }) },
      onFinding: finding => { recorded.push(finding) },
    })
    const cancel = vi.fn()
    guardian.adopt({ id: 'run-1', cancel })
    guardian.agentStart(info('run-1'), start(1, 'stuck worker'))
    clock.advance(9_999)
    expect(guardian.check().length).toBe(0)
    clock.advance(1)
    const findings = guardian.check()
    expect(findings.length).toBe(1)
    expect(findings[0]?.seq).toBe(1)
    expect(findings[0]?.label).toBe('stuck worker')
    expect(findings[0]?.action).toBe('rescue')
    expect(recorded).toHaveLength(1)
    expect(rescued).toHaveLength(1)
    expect(rescued[0]?.childId).toBe('child-1')
    expect(rescued[0]?.guidance).toContain('Do not terminate the workflow')
    expect(recorded[0]).toMatchObject({
      seq: 1,
      label: 'stuck worker',
      signal: 'heartbeat-loss',
      action: 'rescue',
      reason: expect.stringContaining('within 10000 ms'),
      atMs: expect.any(Number),
    })
    expect(findings[0]?.reason).toContain('within 10000 ms')
    expect(cancel).not.toHaveBeenCalled()
    clock.advance(120_000)
    expect(guardian.check().length).toBe(1)
    expect(cancel).not.toHaveBeenCalled()
    const settlement = guardian.finish('cancelled')
    expect(settlement.cancelled).toBe(false)
    expect(warnings).toEqual([])
  })

  it('a heartbeat-loss names the run-wide silence, a lone stall names timeout', () => {
    const clock = manualClock()
    const guardian = createRunGuardian({
      runId: 'run-1',
      childBudgetMs: 10_000,
      now: clock.now,
      schedule: () => ({}) as unknown,
      cancelSchedule: () => {},
    })
    const cancel = vi.fn()
    guardian.adopt({ id: 'run-1', cancel })
    guardian.agentStart(info('run-1'), start(1, 'first'))
    clock.advance(5_000)
    guardian.agentStart(info('run-1'), start(2, 'second'))
    clock.advance(9_000)
    const findings = guardian.check()
    expect(findings.length).toBe(1)
    expect(findings[0]?.seq).toBe(1)
    expect(findings[0]?.signal).toBe('timeout')
    expect(cancel).not.toHaveBeenCalled()
    clock.advance(2_000)
    const later = guardian.check()
    expect(later.length).toBe(2)
    expect(later[1]?.seq).toBe(2)
    expect(later[1]?.signal).toBe('heartbeat-loss')
    expect(cancel).not.toHaveBeenCalled()
    guardian.finish('cancelled')
  })

  it('an unlimited run deadline disarms the guardian instead of second-guessing it', () => {
    const clock = manualClock()
    const guardian = createRunGuardian({ runId: 'run-1', childBudgetMs: guardianChildBudgetMs(0), now: clock.now })
    expect(guardian.stats.armed).toBe(false)
    const cancel = vi.fn()
    guardian.adopt({ id: 'run-1', cancel })
    guardian.agentStart(info('run-1'), start(1, 'worker'))
    clock.advance(3_600_000)
    expect(guardian.check()).toEqual([])
    expect(cancel).not.toHaveBeenCalled()
    guardian.finish('completed')
  })

  it('never invokes the run cancel handle when a child stalls', () => {
    const clock = manualClock()
    const warnings: string[] = []
    const guardian = createRunGuardian({
      runId: 'run-1',
      childBudgetMs: 5_000,
      now: clock.now,
      schedule: () => ({}) as unknown,
      cancelSchedule: () => {},
      logger: { warn: (message: string) => { warnings.push(message) } },
    })
    guardian.adopt({
      id: 'run-1',
      cancel: () => { throw new Error('engine gone') },
    })
    guardian.agentStart(info('run-1'), start(1, 'worker'))
    clock.advance(6_000)
    const findings = guardian.check()
    expect(findings.length).toBe(1)
    expect(warnings).toEqual([])
    guardian.finish('cancelled')
  })
})

describe('rescue: queue guidance without interrupting active work', () => {
  it('a rescue log line queues guidance without interrupting the child', () => {
    const clock = manualClock()
    const rescued: Array<{ childId: string, guidance: string }> = []
    const guardian = createRunGuardian({
      runId: 'run-1',
      childBudgetMs: 10_000,
      now: clock.now,
      schedule: () => ({}) as unknown,
      cancelSchedule: () => {},
      rescue: (childId: string, guidance: string) => { rescued.push({ childId, guidance }) },
    })
    const cancel = vi.fn()
    guardian.adopt({ id: 'run-1', cancel })
    guardian.agentStart(info('run-1'), start(3, 'lost worker'))
    clock.advance(11_000)
    guardian.noteRescue(info('run-1'), 'guardian rescue seq=3 label=lost worker guidance=stop waiting, continue with what you have')
    expect(rescued).toEqual([{ childId: 'child-3', guidance: 'stop waiting, continue with what you have' }])
    expect(cancel).not.toHaveBeenCalled()
    const findings = guardian.check()
    const rescue = findings.find(finding => finding?.action === 'rescue')
    expect(rescue?.seq).toBe(3)
    expect(rescue?.reason).toContain('stop waiting')
    guardian.finish('completed')
  })

  it('a rescue for an unknown or settled child is a contained no-op', () => {
    const clock = manualClock()
    const rescued: string[] = []
    const warnings: string[] = []
    const guardian = createRunGuardian({
      runId: 'run-1',
      childBudgetMs: 10_000,
      now: clock.now,
      schedule: () => ({}) as unknown,
      cancelSchedule: () => {},
      logger: { warn: (message: string) => { warnings.push(message) } },
      rescue: (childId: string) => { rescued.push(childId) },
    })
    const cancel = vi.fn()
    guardian.adopt({ id: 'run-1', cancel })
    guardian.agentStart(info('run-1'), start(1, 'worker'))
    guardian.noteRescue(info('run-1'), 'guardian rescue seq=9 label=ghost guidance=go on')
    guardian.agentEnd(info('run-1'), end(1))
    guardian.noteRescue(info('run-1'), 'guardian rescue seq=1 label=done guidance=go on')
    guardian.noteRescue(info('run-1'), 'not a rescue line')
    expect(rescued).toEqual([])
    expect(warnings).toEqual([])
    expect(cancel).not.toHaveBeenCalled()
    guardian.finish('completed')
  })

  it('a throwing rescue executor is contained as a warning', () => {
    const clock = manualClock()
    const warnings: string[] = []
    const guardian = createRunGuardian({
      runId: 'run-1',
      childBudgetMs: 10_000,
      now: clock.now,
      schedule: () => ({}) as unknown,
      cancelSchedule: () => {},
      logger: { warn: (message: string) => { warnings.push(message) } },
      rescue: () => { throw new Error('seam down') },
    })
    const cancel = vi.fn()
    guardian.adopt({ id: 'run-1', cancel })
    guardian.agentStart(info('run-1'), start(2, 'worker'))
    guardian.noteRescue(info('run-1'), 'guardian rescue seq=2 label=worker guidance=keep going')
    expect(cancel).not.toHaveBeenCalled()
    expect(warnings.some(message => message.includes('rescue failed'))).toBe(true)
    guardian.finish('completed')
  })
})

describe('session heartbeat: a child with a fresh turn is alive', () => {
  it('a fresh child-session turn keeps its child alive past budget', () => {
    const clock = manualClock()
    const guardian = createRunGuardian({
      runId: 'run-1',
      childBudgetMs: 10_000,
      now: clock.now,
      schedule: () => ({}) as unknown,
      cancelSchedule: () => {},
      sessionHeartbeat: () => ({ atMs: clock.now() - 1_500 }),
    })
    const cancel = vi.fn()
    guardian.adopt({ id: 'run-1', cancel })
    guardian.agentStart(info('run-1'), start(1, 'talking worker'))
    clock.advance(11_000)
    expect(guardian.check()).toEqual([])
    expect(cancel).not.toHaveBeenCalled()
    guardian.finish('completed')
  })

  it('a stale child-session turn degrades to the old behaviour (fires)', () => {
    const clock = manualClock()
    const guardian = createRunGuardian({
      runId: 'run-1',
      childBudgetMs: 10_000,
      now: clock.now,
      schedule: () => ({}) as unknown,
      cancelSchedule: () => {},
      sessionHeartbeat: () => ({ atMs: clock.now() - 30_000 }),
    })
    const cancel = vi.fn()
    guardian.adopt({ id: 'run-1', cancel })
    guardian.agentStart(info('run-1'), start(1, 'silent worker'))
    clock.advance(11_000)
    expect(guardian.check().length).toBe(1)
    expect(cancel).not.toHaveBeenCalled()
    guardian.finish('cancelled')
  })

  it('an unreadable session degrades to the old behaviour (fires)', () => {
    const clock = manualClock()
    let calls = 0
    const guardian = createRunGuardian({
      runId: 'run-1',
      childBudgetMs: 10_000,
      now: clock.now,
      schedule: () => ({}) as unknown,
      cancelSchedule: () => {},
      sessionHeartbeat: () => { calls += 1; return undefined },
    })
    const cancel = vi.fn()
    guardian.adopt({ id: 'run-1', cancel })
    guardian.agentStart(info('run-1'), start(1, 'gone worker'))
    clock.advance(11_000)
    expect(guardian.check().length).toBe(1)
    expect(calls).toBeGreaterThan(0)
    expect(cancel).not.toHaveBeenCalled()
    guardian.finish('cancelled')
  })
})

describe('liveness signals: a child that shows life must not fire', () => {
  it('a run-level phase/log event refreshes run liveness, downgrading heartbeat-loss', () => {
    const clock = manualClock()
    const guardian = createRunGuardian({
      runId: 'run-1',
      childBudgetMs: 10_000,
      now: clock.now,
      schedule: () => ({}) as unknown,
      cancelSchedule: () => {},
    })
    const cancel = vi.fn()
    guardian.adopt({ id: 'run-1', cancel })
    guardian.agentStart(info('run-1'), start(1, 'slow worker'))
    guardian.agentStart(info('run-1'), start(2, 'other worker'))
    clock.advance(11_000)
    guardian.runHeartbeat(info('run-1'), clock.now() - 1_000)
    const findings = guardian.check()
    expect(findings.length).toBe(2)
    expect(findings.every(finding => finding?.signal === 'timeout')).toBe(true)
    expect(cancel).not.toHaveBeenCalled()
    guardian.finish('cancelled')
  })

  it('a declared write path with a fresh mtime keeps its child alive past budget', () => {
    const clock = manualClock()
    const guardian = createRunGuardian({
      runId: 'run-1',
      childBudgetMs: 10_000,
      now: clock.now,
      schedule: () => ({}) as unknown,
      cancelSchedule: () => {},
      fileHeartbeat: () => ({ path: 'docs/evidence.md', atMs: clock.now() - 1_500 }),
    })
    const cancel = vi.fn()
    guardian.adopt({ id: 'run-1', cancel })
    guardian.agentStart(info('run-1'), { ...start(1, 'writing worker'), writesPaths: ['docs/evidence.md'] })
    clock.advance(11_000)
    expect(guardian.check()).toEqual([])
    expect(cancel).not.toHaveBeenCalled()
    guardian.finish('completed')
  })

  it('one sweep reads each heartbeat once and judges independent of insertion order', () => {
    const runCase = (order: Array<1 | 2>) => {
      const clock = manualClock()
      let fileCalls = 0
      let sessionCalls = 0
      const guardian = createRunGuardian({
        runId: 'run-1',
        childBudgetMs: 10_000,
        now: clock.now,
        schedule: () => ({}) as unknown,
        cancelSchedule: () => {},
        fileHeartbeat: (paths: readonly string[]) => {
          fileCalls += 1
          return { path: paths[0] ?? 'stale.md', atMs: clock.now() - 60_000 }
        },
        sessionHeartbeat: (childId: string) => {
          sessionCalls += 1
          if (childId === 'child-2') return { atMs: clock.now() - 1_000 }
          return undefined
        },
      })
      const cancel = vi.fn()
      guardian.adopt({ id: 'run-1', cancel })
      for (const seq of order) {
        guardian.agentStart(
          info('run-1'),
          seq === 2
            ? { ...start(2, 'fresh worker'), writesPaths: ['fresh-stale.md'] }
            : { ...start(1, 'quiet worker'), writesPaths: ['stale.md'] },
        )
      }
      fileCalls = 0
      sessionCalls = 0
      clock.advance(11_000)
      const findings = guardian.check()
      expect(cancel).not.toHaveBeenCalled()
      guardian.finish('cancelled')
      return { signals: findings.map((finding) => `${finding.seq}:${finding.signal}`), fileCalls, sessionCalls }
    }
    const forward = runCase([1, 2])
    const reversed = runCase([2, 1])
    expect(forward.fileCalls).toBe(2)
    expect(reversed.fileCalls).toBe(2)
    expect(forward.sessionCalls).toBe(2)
    expect(reversed.sessionCalls).toBe(2)
    expect(reversed.signals).toEqual(forward.signals)
    expect(forward.signals).toEqual(['1:timeout'])
  })

  it('an unreadable file heartbeat degrades to the old behaviour (fires)', () => {
    const clock = manualClock()
    let calls = 0
    const guardian = createRunGuardian({
      runId: 'run-1',
      childBudgetMs: 10_000,
      now: clock.now,
      schedule: () => ({}) as unknown,
      cancelSchedule: () => {},
      fileHeartbeat: () => { calls += 1; throw new Error('EPERM') },
    })
    const cancel = vi.fn()
    guardian.adopt({ id: 'run-1', cancel })
    guardian.agentStart(info('run-1'), { ...start(1, 'worker'), writesPaths: ['x.md'] })
    clock.advance(11_000)
    expect(guardian.check().length).toBe(1)
    expect(calls).toBeGreaterThan(0)
    expect(cancel).not.toHaveBeenCalled()
    guardian.finish('cancelled')
  })

  it('rebuilds declared paths from the phase header when the event carries none', () => {
    const clock = manualClock()
    const guardian = createRunGuardian({
      runId: 'run-1',
      childBudgetMs: 10_000,
      now: clock.now,
      schedule: () => ({}) as unknown,
      cancelSchedule: () => {},
      writesPathsForPhase: (phase: string) => phase.includes('任务 2') ? ['docs/evidence.md'] : [],
      fileHeartbeat: () => ({ path: 'docs/evidence.md', atMs: clock.now() - 1_500 }),
    })
    const cancel = vi.fn()
    guardian.adopt({ id: 'run-1', cancel })
    guardian.agentStart(info('run-1'), { seq: 2, label: '执行', phase: '任务 2 · 进度任务带', childId: 'child-2' })
    clock.advance(11_000)
    expect(guardian.check()).toEqual([])
    expect(cancel).not.toHaveBeenCalled()
    guardian.finish('completed')
  })

  it('a phase the plan does not know keeps the old budget-only rule', () => {
    const clock = manualClock()
    let lookups = 0
    const guardian = createRunGuardian({
      runId: 'run-1',
      childBudgetMs: 10_000,
      now: clock.now,
      schedule: () => ({}) as unknown,
      cancelSchedule: () => {},
      writesPathsForPhase: () => { lookups += 1; return [] },
      fileHeartbeat: () => ({ path: 'x.md', atMs: clock.now() - 1_000 }),
    })
    const cancel = vi.fn()
    guardian.adopt({ id: 'run-1', cancel })
    guardian.agentStart(info('run-1'), { seq: 3, label: '执行', phase: '任务 9 · 不存在的任务', childId: 'child-3' })
    clock.advance(11_000)
    expect(lookups).toBeGreaterThan(0)
    expect(guardian.check().length).toBe(1)
    expect(cancel).not.toHaveBeenCalled()
    guardian.finish('cancelled')
  })
})

describe('writesPathsForPhase: phase header back to caller plan', () => {
  const plan = (paths: string[] | null) => [{
    id: 't1',
    title: 'alpha',
    objective: 'o',
    expectedOutput: 'e',
    acceptanceCriteria: ['a'],
    context: '',
    constraints: [],
    writesPaths: paths,
  }, {
    id: 't2',
    title: 'beta',
    objective: 'o',
    expectedOutput: 'e',
    acceptanceCriteria: ['a'],
    context: '',
    constraints: [],
    writesPaths: ['docs/b.md'],
  }]

  it('maps 任务 n and Task n to the nth plan task', () => {
    expect(writesPathsForPhase(plan(['docs/a.md']), '任务 1 · alpha')).toEqual(['docs/a.md'])
    expect(writesPathsForPhase(plan(['docs/a.md']), 'Task 1 · alpha')).toEqual(['docs/a.md'])
    expect(writesPathsForPhase(plan(['docs/a.md']), '任务 2 · beta')).toEqual(['docs/b.md'])
  })

  it('yields nothing for unknown phases and planner-built plans', () => {
    expect(writesPathsForPhase(plan(['docs/a.md']), '任务 9 · 不存在的任务')).toEqual([])
    expect(writesPathsForPhase(plan(['docs/a.md']), '汇总')).toEqual([])
    expect(writesPathsForPhase(plan(null), '任务 1 · alpha')).toEqual([])
    expect(writesPathsForPhase(null, '任务 1 · alpha')).toEqual([])
  })
})

describe('guardian unload cleanup', () => {
  it('runWorkflow wires a resident guardian next to progress and archiver', async () => {
    const listeners = new Map<string, ((...args: unknown[]) => void)[]>()
    const on = (name: string, fn: (...args: unknown[]) => void): (() => void) => {
      const rows = listeners.get(name) ?? []
      rows.push(fn)
      listeners.set(name, rows)
      return () => {
        listeners.set(name, (listeners.get(name) ?? []).filter(entry => entry !== fn))
      }
    }
    const emit = (name: string, ...args: unknown[]): void => {
      for (const fn of listeners.get(name) ?? []) fn(...args)
    }
    let startListenerPeak = 0
    let endListenerPeak = 0
    const cancels: string[] = []
    const engine = {
      async start(request: WorkflowStartRequest): Promise<{ id: string, meta: WorkflowStartRequest['meta'], result: Promise<{ value: unknown, stopReason: string, agentsStarted: number }>, cancel: (reason?: string) => void, dispose: () => Promise<void> }> {
        let resolve!: (value: { value: unknown, stopReason: string, agentsStarted: number }) => void
        const result = new Promise<{ value: unknown, stopReason: string, agentsStarted: number }>(accept => { resolve = accept })
        queueMicrotask(() => {
          startListenerPeak = (listeners.get('workflow/agent-start') ?? []).length
          endListenerPeak = (listeners.get('workflow/agent-end') ?? []).length
          emit('workflow/agent-start', { id: 'run-parallel-1' }, { seq: 1, label: 'quick worker', childId: 'child-1' })
          emit('workflow/agent-end', { id: 'run-parallel-1' }, { seq: 1, outcome: 'completed' })
          resolve({ value: null, stopReason: 'completed', agentsStarted: 1 })
        })
        return {
          id: 'run-parallel-1',
          meta: request.meta,
          result,
          cancel: (reason?: string) => { cancels.push(reason ?? '') },
          dispose: async () => {},
        }
      },
    }
    const ctx = { workflowEngine: engine, logger: () => ({ warn: () => {} }), on } as never
    const state = createActiveState()
    const agent = { session: createSession('sess-guardian-parallel' as SessionId) } as never
    const pending = runWorkflow({
      ctx,
      config: resolveConfig({ timeoutMs: 6_000 }),
      state,
      logger: { warn: () => {} },
      agent,
      objective: 'parallel supervision exists',
      failureMode: 'report',
    })
    const outcome = await pending
    expect(startListenerPeak).toBeGreaterThanOrEqual(3)
    expect(endListenerPeak).toBeGreaterThanOrEqual(3)
    expect(outcome.report).toBeDefined()
    expect(cancels).toEqual([])
    expect(registeredRunGuardians(state)).toBe(0)
    expect(listeners.get('workflow/agent-start') ?? []).toEqual([])
    expect(listeners.get('workflow/agent-end') ?? []).toEqual([])
  })

  it('the run subscribes phase/log heartbeats alongside the guardian pair', async () => {
    const listeners = new Map<string, ((...args: unknown[]) => void)[]>()
    const on = (name: string, fn: (...args: unknown[]) => void): (() => void) => {
      const rows = listeners.get(name) ?? []
      rows.push(fn)
      listeners.set(name, rows)
      return () => {
        listeners.set(name, (listeners.get(name) ?? []).filter(entry => entry !== fn))
      }
    }
    let peaks: Record<string, number> = {}
    const engine = {
      async start(request: WorkflowStartRequest): Promise<{ id: string, meta: WorkflowStartRequest['meta'], result: Promise<{ value: unknown, stopReason: string, agentsStarted: number }>, cancel: (reason?: string) => void, dispose: () => Promise<void> }> {
        return {
          id: 'run-heartbeat-1',
          meta: request.meta,
          result: Promise.resolve({ value: null, stopReason: 'completed', agentsStarted: 0 }),
          cancel: () => {},
          dispose: async () => {},
        }
      },
    }
    const ctx = { workflowEngine: engine, logger: () => ({ warn: () => {} }), on } as never
    const state = createActiveState()
    const agent = { session: createSession('sess-guardian-heartbeat' as SessionId) } as never
    const pending = runWorkflow({
      ctx,
      config: resolveConfig({ timeoutMs: 6_000 }),
      state,
      logger: { warn: () => {} },
      agent,
      objective: 'heartbeat wiring exists',
      failureMode: 'report',
      resumeLister: 'skip',
      callerTasks: [{
        id: 't1',
        title: 'writes a file',
        objective: 'write x',
        expectedOutput: 'x',
        acceptanceCriteria: ['x exists'],
        context: '',
        constraints: [],
        writesPaths: ['docs/x.md'],
      }],
    })
    peaks = {
      start: (listeners.get('workflow/agent-start') ?? []).length,
      end: (listeners.get('workflow/agent-end') ?? []).length,
      phase: (listeners.get('workflow/phase') ?? []).length,
      log: (listeners.get('workflow/log') ?? []).length,
    }
    await pending
    expect(peaks.start).toBeGreaterThanOrEqual(3)
    expect(peaks.end).toBeGreaterThanOrEqual(3)
    expect(peaks.phase).toBeGreaterThanOrEqual(1)
    expect(peaks.log).toBeGreaterThanOrEqual(1)
  })

  it('a rescue log line queues guidance without interrupting the child', async () => {
    const listeners = new Map<string, ((...args: unknown[]) => void)[]>()
    const on = (name: string, fn: (...args: unknown[]) => void): (() => void) => {
      const rows = listeners.get(name) ?? []
      rows.push(fn)
      listeners.set(name, rows)
      return () => {
        listeners.set(name, (listeners.get(name) ?? []).filter(entry => entry !== fn))
      }
    }
    const emit = (name: string, ...args: unknown[]): void => {
      for (const fn of listeners.get(name) ?? []) fn(...args)
    }
    const interrupted: Array<{ target: string, authority: unknown }> = []
    const messaged: Array<{ target: string, text: string }> = []
    const subagents = {
      interrupt: (targetSessionId: string, authority: unknown) => {
        interrupted.push({ target: targetSessionId, authority })
      },
      sendMessage: async (_sender: unknown, targetId: string, content: Array<{ content?: Array<{ text?: string }> }>) => {
        const text = content.map(block => (block.content ?? []).map(part => part.text ?? '').join('')).join('')
        messaged.push({ target: targetId, text })
        return 'inbox-1'
      },
    }
    const engine = {
      async start(request: WorkflowStartRequest): Promise<{ id: string, meta: WorkflowStartRequest['meta'], result: Promise<{ value: unknown, stopReason: string, agentsStarted: number }>, cancel: (reason?: string) => void, dispose: () => Promise<void> }> {
        let resolve!: (value: { value: unknown, stopReason: string, agentsStarted: number }) => void
        const result = new Promise<{ value: unknown, stopReason: string, agentsStarted: number }>(accept => { resolve = accept })
        queueMicrotask(() => {
          emit('workflow/agent-start', { id: 'run-rescue-1' }, { seq: 1, label: 'lost worker', childId: 'child-9' })
          emit('workflow/log', { id: 'run-rescue-1' }, 'guardian rescue seq=1 label=lost worker guidance=stop waiting, continue with what you have')
          emit('workflow/agent-end', { id: 'run-rescue-1' }, { seq: 1, outcome: 'completed' })
          resolve({ value: null, stopReason: 'completed', agentsStarted: 1 })
        })
        return {
          id: 'run-rescue-1',
          meta: request.meta,
          result,
          cancel: () => {},
          dispose: async () => {},
        }
      },
    }
    const ctx = { workflowEngine: engine, logger: () => ({ warn: () => {} }), on, subagents } as never
    const state = createActiveState()
    const agent = { session: createSession('sess-guardian-rescue' as SessionId) } as never
    const noticed: string[] = []
    await runWorkflow({
      ctx,
      config: resolveConfig({ timeoutMs: 6_000 }),
      state,
      logger: { warn: (message: string) => { noticed.push(message) } },
      agent,
      objective: 'rescue wiring exists',
      failureMode: 'report',
    })
    expect(noticed.filter(message => message.includes('rescue'))).toEqual([])
    expect(interrupted).toEqual([])
    expect(messaged.length).toBe(1)
    expect(messaged[0]?.target).toBe('child-9')
    expect(messaged[0]?.text).toContain('stop waiting, continue with what you have')
  })

  it('dispose clears the timer and leaves no residue behind', () => {
    let cleared = 0
    const guardian = createRunGuardian({
      runId: 'run-1',
      childBudgetMs: 10_000,
      schedule: () => ({ unref() {} }) as unknown,
      cancelSchedule: () => { cleared += 1 },
    })
    guardian.adopt({ id: 'run-1', cancel: () => {} })
    expect(guardian.stats.timerArmed).toBe(true)
    guardian.agentStart(info('run-1'), start(1, 'worker'))
    guardian.dispose()
    const stats = guardian.stats
    expect(stats.disposed).toBe(true)
    expect(stats.timerArmed).toBe(false)
    expect(cleared).toBe(1)
    guardian.agentStart(info('run-1'), start(2, 'late'))
    expect(guardian.stats.children).toBe(1)
  })

  it('unloadRunGuardians disposes every live guardian of one instance', () => {
    const state = {}
    const first = createRunGuardian({ runId: 'run-1', childBudgetMs: 10_000, state })
    const second = createRunGuardian({ runId: 'run-2', childBudgetMs: 10_000, state })
    expect(registeredRunGuardians(state)).toBe(0)
    const other = createRunGuardian({ runId: 'run-9', childBudgetMs: 10_000 })
    expect(registeredRunGuardians({})).toBe(0)
    void other
    first.adopt({ id: 'run-1', cancel: () => {} })
    second.adopt({ id: 'run-2', cancel: () => {} })
    expect(registeredRunGuardians(state)).toBe(2)
    expect(unloadRunGuardians(state)).toBe(2)
    expect(registeredRunGuardians(state)).toBe(0)
    expect(first.stats.disposed).toBe(true)
    expect(second.stats.disposed).toBe(true)
    expect(unloadRunGuardians(state)).toBe(0)
  })

  it('finish releases the registry entry so a settled run holds no guardian', () => {
    const state = {}
    const guardian = createRunGuardian({ runId: 'run-1', childBudgetMs: 10_000, state })
    guardian.adopt({ id: 'run-1', cancel: () => {} })
    expect(registeredRunGuardians(state)).toBe(1)
    guardian.finish('completed')
    expect(registeredRunGuardians(state)).toBe(0)
  })
})

describe('guardian findings reach the report (item 12)', () => {
  it('projects exactly the six recorded fields, bounded like the journal', () => {
    const clock = manualClock()
    const guardian = createRunGuardian({
      runId: 'run-1',
      childBudgetMs: 10_000,
      now: clock.now,
      schedule: () => ({}) as unknown,
      cancelSchedule: () => {},
    })
    guardian.adopt({ id: 'run-1', cancel: () => {} })
    guardian.agentStart(info('run-1'), start(1, 'worker'))
    clock.advance(11_000)
    const findings = guardian.check()
    expect(findings).toHaveLength(1)
    const projected = guardianReportFindings(findings)
    expect(projected).toEqual([{
      seq: 1,
      label: 'worker',
      signal: 'heartbeat-loss',
      action: 'observe',
      reason: findings[0]!.reason,
      atMs: findings[0]!.atMs,
    }])
    expect(Object.keys(projected[0]!).sort()).toEqual(['action', 'atMs', 'label', 'reason', 'seq', 'signal'])
    const journal = Array.from({ length: GUARDIAN_LIMITS.maxFindings + 5 }, (_, index) => ({ ...findings[0]!, seq: index }))
    expect(guardianReportFindings(journal)).toHaveLength(GUARDIAN_LIMITS.maxFindings)
    guardian.finish('completed')
  })

  it('a rescued run carries the finding on its report, never in its errors', async () => {
    const listeners = new Map<string, ((...args: unknown[]) => void)[]>()
    const on = (name: string, fn: (...args: unknown[]) => void): (() => void) => {
      const rows = listeners.get(name) ?? []
      rows.push(fn)
      listeners.set(name, rows)
      return () => {
        listeners.set(name, (listeners.get(name) ?? []).filter(entry => entry !== fn))
      }
    }
    const emit = (name: string, ...args: unknown[]): void => {
      for (const fn of listeners.get(name) ?? []) fn(...args)
    }
    const subagents = {
      interrupt: () => {},
      sendMessage: async () => 'inbox-1',
    }
    const engine = {
      async start(request: WorkflowStartRequest): Promise<{ id: string, meta: WorkflowStartRequest['meta'], result: Promise<{ value: unknown, stopReason: string, agentsStarted: number }>, cancel: (reason?: string) => void, dispose: () => Promise<void> }> {
        let resolve!: (value: { value: unknown, stopReason: string, agentsStarted: number }) => void
        const result = new Promise<{ value: unknown, stopReason: string, agentsStarted: number }>(accept => { resolve = accept })
        queueMicrotask(() => {
          emit('workflow/agent-start', { id: 'run-report-1' }, { seq: 1, label: 'lost worker', childId: 'child-9' })
          emit('workflow/log', { id: 'run-report-1' }, 'guardian rescue seq=1 label=lost worker guidance=continue with what you have')
          emit('workflow/agent-end', { id: 'run-report-1' }, { seq: 1, outcome: 'completed' })
          resolve({ value: null, stopReason: 'completed', agentsStarted: 1 })
        })
        return {
          id: 'run-report-1',
          meta: request.meta,
          result,
          cancel: () => {},
          dispose: async () => {},
        }
      },
    }
    const ctx = { workflowEngine: engine, logger: () => ({ warn: () => {} }), on, subagents } as never
    const state = createActiveState()
    const agent = { session: createSession('sess-guardian-report' as SessionId) } as never
    const outcome = await runWorkflow({
      ctx,
      config: resolveConfig({ timeoutMs: 6_000 }),
      state,
      logger: { warn: () => {} },
      agent,
      objective: 'the guardian finding reaches the report',
      failureMode: 'report',
    })
    const report = outcome.report
    expect(report.guard?.findings).toBe(1)
    expect(report.guard?.terminated).toBe(0)
    expect(report.guardian?.findings).toHaveLength(1)
    const finding = report.guardian!.findings[0]!
    expect(finding.seq).toBe(1)
    expect(finding.label).toBe('lost worker')
    expect(finding.signal).toBe('timeout')
    expect(finding.action).toBe('rescue')
    expect(finding.reason).toContain('rescued child')
    expect(finding.atMs).toBeGreaterThan(0)
    expect(report.guard!.findings).toBe(report.guardian!.findings.length)
    expect(report.errors.every(entry => !entry.message.toLowerCase().includes('guardian'))).toBe(true)
    expect(report.incomplete.every(entry => !entry.reason.toLowerCase().includes('guardian'))).toBe(true)
  })
})
