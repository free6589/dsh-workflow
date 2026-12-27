import { describe, expect, it } from 'vitest'
import { resolveConfig } from '../src/config.js'
import { REPLAN_LIMITS } from '../src/replan.js'
import { parseMemberLabel } from '../src/naming.js'
import { assertWorkflowReport } from '../src/report.js'
import { PLANNER_LEG_CALLS, buildWorkflowRequest, maxTotalAgentsFor, routeBudgetFor } from '../src/script.js'
import { teamWorkflowEngine } from '../src/team-engine.js'
import type { NormalizedTask, WorkflowReport } from '../src/types.js'
import { createEngineHarness, type ChildAnswer, type ChildCall } from './engine-harness.js'
import { execution, planTask, verification } from './fixtures.js'
import { settledWithin, taskFromPrompt } from './helpers.js'


const OBJECTIVE = 'Ship the verified result'

const SETTLE_BUDGET_MS = 15_000

function config(overrides: Record<string, unknown> = {}): ReturnType<typeof resolveConfig> {
  return resolveConfig({ maxConcurrency: 1, maxTasks: 4, childTimeoutMs: 7_200_000, ...overrides })
}

function roleOfCall(call: { prompt: string }): string {
  const head = call.prompt.split('\n')[0]!.trim().split('·')[0]!.trim()
  return parseMemberLabel(head, 'zh')?.role ?? ''
}

interface RealRun {
  report: WorkflowReport
  children: ChildCall[]
  events: string[]
  stopReason: string
}

async function runReal(
  answer: (call: ChildCall) => ChildAnswer,
  cfg: ReturnType<typeof resolveConfig>,
  options: { tasks?: NormalizedTask[] } = {},
): Promise<RealRun> {
  const harness = createEngineHarness(async call => answer(call))
  try {
    const payload = buildWorkflowRequest(OBJECTIVE, options.tasks, cfg)
    const engine = teamWorkflowEngine(harness.ctx as never, { warn() {} })
    const run = engine.start({
      script: payload.script,
      meta: { name: '任务团队', description: 'planner rescue run' },
      args: payload.args,
      parent: { session: { header: {}, id: 'planner-rescue-parent' } } as never,
      maxTotalAgents: payload.maxTotalAgents,
    })
    const result = await settledWithin(run.result, SETTLE_BUDGET_MS, 'the planner twin run')
    await run.dispose()
    return {
      report: assertWorkflowReport(result.value, OBJECTIVE, cfg),
      children: harness.children,
      events: harness.events,
      stopReason: result.stopReason,
    }
  } finally {
    await harness.dispose()
  }
}

function plannerCalls(children: ChildCall[]): ChildCall[] {
  return children.filter(call => roleOfCall(call) === 'planner')
}

describe('planner rescue: one same-call resubmit for a form gap', () => {
  it('recovers a plan that arrived with no structured result, without the fallback', async () => {
    let planned = 0
    const run = await runReal(call => {
      const role = roleOfCall(call)
      if (role === 'planner') {
        planned += 1
        if (planned === 1) return { output: [{ type: 'text' as const, text: 'Here is the plan I would write: ...' }], stopReason: 'completed' }
        return { structured: { tasks: [planTask('a')] } }
      }
      if (role === 'worker') return { structured: execution('did the work') }
      return { structured: verification(taskFromPrompt(call.prompt)) }
    }, config())

    expect(run.stopReason).toBe('completed')
    expect(run.report.plan.source).toBe('planner')
    expect(run.report.status).toBe('completed')
    const calls = plannerCalls(run.children)
    expect(calls).toHaveLength(2)
    expect(calls[1]!.prompt.split('\n')[0]).toBe(calls[0]!.prompt.split('\n')[0])
    expect(calls[1]!.prompt).toContain('RESUBMISSION (same planning call, no retry spent)')
    expect(calls[1]!.prompt).toContain('no structured result')
    expect(run.report.routes.filter(entry => entry.role === 'planner').map(entry => entry.outcome)).toEqual(['failed', 'ok'])
    expect(run.events.some(event => event.includes('planner resubmitted a valid plan in the same call'))).toBe(true)
  })

  it('names the shape gate in the resubmit when the plan the child wrote is unusable', async () => {
    let planned = 0
    const run = await runReal(call => {
      const role = roleOfCall(call)
      if (role === 'planner') {
        planned += 1
        if (planned === 1) return { structured: { tasks: [] } }
        return { structured: { tasks: [planTask('a')] } }
      }
      if (role === 'worker') return { structured: execution('did the work') }
      return { structured: verification(taskFromPrompt(call.prompt)) }
    }, config())

    expect(run.report.plan.source).toBe('planner')
    const calls = plannerCalls(run.children)
    expect(calls).toHaveLength(2)
    expect(calls[1]!.prompt).toContain('plan must declare 1-')
    expect(run.report.routes.filter(entry => entry.role === 'planner').every(entry => entry.failureClass === undefined)).toBe(true)
  })

  it('falls back once the resubmit is spent, and spends it only once', async () => {
    const run = await runReal(call => {
      const role = roleOfCall(call)
      if (role === 'planner') return { output: [{ type: 'text' as const, text: 'no structured answer' }], stopReason: 'completed' }
      if (role === 'worker') return { structured: execution('did the work') }
      return { structured: verification(taskFromPrompt(call.prompt)) }
    }, config())

    expect(run.report.plan.source).toBe('fallback')
    expect(run.report.plan.error ?? '').toContain('planner')
    expect(plannerCalls(run.children)).toHaveLength(2)
  })
})

describe('planner rescue: one route re-fire for a transport death', () => {
  it('re-fires on a route this call has not paid when the planner hangs', async () => {
    const late = new Promise<void>(resolve => { setTimeout(resolve, 2500) })
    const run = await runReal(call => {
      const role = roleOfCall(call)
      if (role === 'planner') {
        if (call.model === 'p1') return { gate: late }
        return { structured: { tasks: [planTask('a')] } }
      }
      if (role === 'worker') return { structured: execution('did the work') }
      return { structured: verification(taskFromPrompt(call.prompt)) }
    }, config({ childTimeoutMs: 1000, roles: { planner: [{ model: 'p1' }, { model: 'p2' }] } }))

    expect(run.report.plan.source).toBe('planner')
    expect(plannerCalls(run.children).map(call => call.model)).toEqual(['p1', 'p2'])
    expect(run.events.some(event => event.includes('re-firing the plan on a route this call has not paid'))).toBe(true)
    expect(plannerCalls(run.children)[1]!.prompt).not.toContain('RESUBMISSION')
  })

  it('does not re-wait a hung route when the chain has nothing else to try', async () => {
    const late = new Promise<void>(resolve => { setTimeout(resolve, 2500) })
    const run = await runReal(call => {
      const role = roleOfCall(call)
      if (role === 'planner') return { gate: late }
      if (role === 'worker') return { structured: execution('did the work') }
      return { structured: verification(taskFromPrompt(call.prompt)) }
    }, config({ childTimeoutMs: 1000 }))

    expect(run.report.plan.source).toBe('fallback')
    expect(run.report.plan.failure?.class).toBe('timeout')
    expect(plannerCalls(run.children)).toHaveLength(1)
  })

  it('re-asks a route that refused, because a refusal costs one call and is often transient', async () => {
    const run = await runReal(call => {
      const role = roleOfCall(call)
      if (role === 'planner') {
        return { sessionFailure: { message: '503 Service Unavailable' }, stopReason: 'error' }
      }
      if (role === 'worker') return { structured: execution('did the work') }
      return { structured: verification(taskFromPrompt(call.prompt)) }
    }, config())

    expect(run.report.plan.source).toBe('fallback')
    expect(plannerCalls(run.children)).toHaveLength(2)
    expect(run.report.plan.failure?.class).toBe('server-error')
    expect(run.events.some(event => event.includes('re-firing the plan once on the same route'))).toBe(true)
  })

  it('keeps a 429 on its route when the switch says so, and does not re-fire it', async () => {
    const run = await runReal(call => {
      const role = roleOfCall(call)
      if (role === 'planner') return { sessionFailure: { message: '429 Too Many Requests', status: 429 }, stopReason: 'error' }
      if (role === 'worker') return { structured: execution('did the work') }
      return { structured: verification(taskFromPrompt(call.prompt)) }
    }, config({ switchOnRateLimit: false }))

    expect(plannerCalls(run.children)).toHaveLength(1)
    expect(run.report.plan.source).toBe('fallback')
  })
})

describe('planner rescue: one same-route repeat when the key is refused', () => {
  it('re-asks the route that refused, and keeps the plan it gets back', async () => {
    let planned = 0
    const run = await runReal(call => {
      const role = roleOfCall(call)
      if (role === 'planner') {
        planned += 1
        if (planned === 1) {
          return {
            sessionFailure: { message: '401: {"message":"virtual key is required."}', code: 'AUTH', status: 401 },
            stopReason: 'error',
          }
        }
        return { structured: { tasks: [planTask('a')] } }
      }
      if (role === 'worker') return { structured: execution('did the work') }
      return { structured: verification(taskFromPrompt(call.prompt)) }
    }, config({ roles: { planner: [{ model: 'p1' }] } }))

    expect(run.stopReason).toBe('completed')
    expect(run.report.plan.source).toBe('planner')
    expect(run.report.status).toBe('completed')
    const calls = plannerCalls(run.children)
    expect(calls.map(call => call.model)).toEqual(['p1', 'p1'])
    expect(calls[1]!.prompt).not.toContain('RESUBMISSION')
    expect(run.events.some(event => event.includes('re-firing the plan once on the same route'))).toBe(true)
    expect(run.events.some(event => event.includes('planner recovered on the same route in the same call'))).toBe(true)
    expect(run.report.deadRoutes).toBeUndefined()
  })

  it('spends the repeat once, on the route that refused last, and still never kills it', async () => {
    const run = await runReal(call => {
      const role = roleOfCall(call)
      if (role === 'planner') {
        return { sessionFailure: { message: '403 Forbidden', code: 'AUTH', status: 403 }, stopReason: 'error' }
      }
      if (role === 'worker') return { structured: execution('did the work') }
      return { structured: verification(taskFromPrompt(call.prompt)) }
    }, config({ roles: { planner: [{ model: 'p1' }, { model: 'p2' }] } }))

    expect(run.report.plan.source).toBe('fallback')
    expect(run.report.plan.failure?.class).toBe('model-unavailable')
    expect(plannerCalls(run.children).map(call => call.model)).toEqual(['p1', 'p2', 'p2'])
    expect(run.report.deadRoutes).toBeUndefined()
    expect(run.report.routes.filter(entry => entry.failureClass === 'model-unavailable')).toHaveLength(3)
  })
})

describe('planner rescue: the child cap pays for the rescue', () => {
  it('counts three planning walks, because the rescue calls are real children', () => {
    const budget = routeBudgetFor(resolveConfig({ roles: { planner: [{ model: 'p1' }, { model: 'p2' }] } }))
    const tasks = 3
    const retries = 1
    expect(PLANNER_LEG_CALLS).toBe(3)
    const block = 2 * budget.worker + 3 * (budget.verifier + budget.supervisor)
    expect(maxTotalAgentsFor(tasks, retries, budget))
      .toBe(PLANNER_LEG_CALLS * budget.planner + tasks * (retries + 1) * block + 2)
  })

  it('pays two boundary calls for every replan, because a boundary can ask twice', () => {
    const budget = routeBudgetFor(resolveConfig({ roles: { planner: [{ model: 'p1' }] } }))
    const replans = REPLAN_LIMITS.maxBoundaries
    const without = maxTotalAgentsFor(2, 0, budget)
    const withReplans = maxTotalAgentsFor(2, 0, budget, replans)
    expect(withReplans - without).toBe(replans * 2 * budget.planner)
  })

  it('keeps a recovered leg inside the walks the cap pays for', async () => {
    const hang = new Promise<never>(() => {})
    const cfg = config({ childTimeoutMs: 1000, roles: { planner: [{ model: 'p1' }, { model: 'p2' }] } })
    const run = await runReal(call => {
      const role = roleOfCall(call)
      if (role === 'planner') {
        if (call.model === 'p1') return { gate: hang }
        return { structured: { tasks: [planTask('a')] } }
      }
      if (role === 'worker') return { structured: execution('did the work') }
      return { structured: verification(taskFromPrompt(call.prompt)) }
    }, cfg)

    expect(run.report.plan.source).toBe('planner')
    expect(run.report.plan.failure).toBeUndefined()
    expect(run.report.status).toBe('completed')
    expect(plannerCalls(run.children).length).toBeLessThanOrEqual(PLANNER_LEG_CALLS * routeBudgetFor(cfg).planner)
  })
})
