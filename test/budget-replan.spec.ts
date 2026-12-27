import { describe, expect, it } from 'vitest'
import { resolveConfig } from '../src/config.js'
import { assertWorkflowReport } from '../src/report.js'
import { REPLAN_LIMITS } from '../src/replan.js'
import { buildWorkflowRequest, maxTotalAgentsFor, routeBudgetFor, WORKFLOW_SCRIPT } from '../src/script.js'
import { execution, verification } from './fixtures.js'
import { attemptOf, roleOf, runWorkflowScript, taskFromPrompt, type ScriptAgent } from './helpers.js'
import type { NormalizedTask } from '../src/types.js'


const OBJECTIVE = 'Grow the plan at the wave boundary'

function callerTask(id: string, extra: Record<string, unknown> = {}): NormalizedTask {
  return {
    id,
    title: `Task ${id}`,
    objective: `Do ${id}`,
    expectedOutput: `Output ${id}`,
    acceptanceCriteria: [`${id} works`],
    context: '',
    constraints: [],
    writesPaths: [],
    dependsOn: [],
    ...extra,
  }
}

function config(overrides: Record<string, unknown> = {}) {
  return resolveConfig({ maxConcurrency: 4, maxTasks: 8, ...overrides })
}

describe('request builder: the replan headroom is budgeted from the task ceiling', () => {
  it('sizes the cap from maxTasks when the channel is open, not from the opening plan', () => {
    const cfg = config({ replan: true })
    const budget = routeBudgetFor(cfg)
    const request = buildWorkflowRequest(OBJECTIVE, [callerTask('a')], cfg, 'zh', undefined, undefined, undefined, 'tok-budget')
    expect((request.args as { replan?: { enabled: boolean, token: string, tool: string } }).replan)
      .toEqual({ enabled: true, token: 'tok-budget', tool: expect.any(String) })
    expect(request.maxTotalAgents).toBe(maxTotalAgentsFor(8, cfg.maxRetries, budget, REPLAN_LIMITS.maxBoundaries))
    expect(request.maxTotalAgents).toBeGreaterThan(maxTotalAgentsFor(1, cfg.maxRetries, budget, REPLAN_LIMITS.maxBoundaries))
    for (const adds of [3, 6, 9]) {
      const grown = Math.min(1 + adds, 8)
      expect(maxTotalAgentsFor(grown, cfg.maxRetries, budget, REPLAN_LIMITS.maxBoundaries))
        .toBeLessThanOrEqual(request.maxTotalAgents)
    }
    expect(request.args.maxTotalAgents).toBe(request.maxTotalAgents)
  })

  it('keeps the cap byte-identical for a run without a replan channel', () => {
    const cfg = config({ replan: true })
    const budget = routeBudgetFor(cfg)
    const request = buildWorkflowRequest(OBJECTIVE, [callerTask('a')], cfg)
    expect('replan' in request.args).toBe(false)
    expect(request.maxTotalAgents).toBe(maxTotalAgentsFor(1, cfg.maxRetries, budget))
    expect(request.args.maxTotalAgents).toBe(request.maxTotalAgents)
  })

  it('does not shrink a plan that already fills the ceiling', () => {
    const cfg = config({ replan: true })
    const budget = routeBudgetFor(cfg)
    const full = Array.from({ length: 8 }, (_, index) => callerTask(`t${index}`))
    const request = buildWorkflowRequest(OBJECTIVE, full, cfg, 'zh', undefined, undefined, undefined, 'tok-budget')
    expect(request.maxTotalAgents).toBe(maxTotalAgentsFor(8, cfg.maxRetries, budget, REPLAN_LIMITS.maxBoundaries))
  })
})

describe('script: a boundary merge whose adds are accepted runs inside the budget', () => {
  const burnConfig = config({ replan: true })

  function chainedCallerPlan(): NormalizedTask[] {
    return [callerTask('a'), callerTask('b', { dependsOn: ['a'] })]
  }

  function boundaryAnswers(): unknown[] {
    const adds = Array.from({ length: 6 }, (_, index) => ({
      action: 'add',
      task: callerTask(`d${index + 1}`),
    }))
    return [
      { action: 'apply', reason: 'the demand needs six more tasks', edits: adds },
      { action: 'none', reason: 'nothing queued' },
    ]
  }

  function cappedAgent(cap: number, answers: unknown[]): ScriptAgent {
    let calls = 0
    return async (prompt, options) => {
      calls += 1
      if (calls > cap) {
        throw Object.assign(new Error('agent cap reached'), { code: 'AGENT_CAP', fatal: true })
      }
      const role = roleOf(options.label)
      if (role === 'planner') {
        if (prompt.includes('REPLAN:')) return answers.shift() ?? { action: 'none', reason: 'nothing queued' }
        return null
      }
      const task = taskFromPrompt(prompt)
      if (role === 'worker') {
        const attempt = attemptOf(options.label)
        if (attempt === 1) throw new Error('503 Service Unavailable')
        if (prompt.includes('resubmission')) return execution(`did ${task.id}`)
        return {}
      }
      return verification(task)
    }
  }

  it('runs every added task without budget-exhausted and validates the report', async () => {
    const request = buildWorkflowRequest(OBJECTIVE, chainedCallerPlan(), burnConfig, 'zh', undefined, undefined, undefined, 'tok-budget')
    const run = await runWorkflowScript(WORKFLOW_SCRIPT, request.args, cappedAgent(request.maxTotalAgents, boundaryAnswers()))
    expect(run.report.plan.version).toBe(2)
    expect(run.report.plan.replans?.map(row => row.decision)).toEqual(['applied', 'none'])
    expect(run.report.plan.replans?.[0]?.addedTaskIds).toEqual(['d1', 'd2', 'd3', 'd4', 'd5', 'd6'])
    expect(run.report.plan.waves).toEqual([['a'], ['b'], ['d1', 'd2', 'd3', 'd4', 'd5', 'd6']])
    expect(run.report.tasks.map(row => row.status)).toEqual(Array.from({ length: 8 }, () => 'verified'))
    expect(JSON.stringify(run.report)).not.toContain('budget-exhausted')
    expect(run.report.status).toBe('completed')
    expect(run.calls).toHaveLength(34)
    expect(() => assertWorkflowReport(run.report, OBJECTIVE, burnConfig)).not.toThrow()
  })
})
