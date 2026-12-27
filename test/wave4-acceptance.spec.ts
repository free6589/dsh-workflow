import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { describe, expect, it } from 'vitest'
import { inheritanceForSession } from '../src/carryover.js'
import { DEFAULT_MAX_CONCURRENCY, FIXED_MAX_RETRIES, HARD_LIMITS, removedKeyWarning, resolveConfig, takeRemovedKeys } from '../src/config.js'
import { renderReport } from '../src/report.js'
import { buildWorkflowRequest, WORKFLOW_SCRIPT } from '../src/script.js'
import { execution, failingVerification, verification } from './fixtures.js'
import { roleOf, runWorkflowScript, taskFromPrompt, type ScriptAgent } from './helpers.js'


const OBJECTIVE = 'Ship the two-wave plan'

function config(overrides: Record<string, unknown> = {}) {
  return resolveConfig({ maxConcurrency: 4, maxTasks: 6, ...overrides })
}

function planTask(id: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    title: `Task ${id}`,
    objective: `Do ${id}`,
    expectedOutput: `Output ${id}`,
    acceptanceCriteria: [`${id} works`],
    context: '',
    constraints: [],
    ...extra,
  }
}

function sessionWith(reports: readonly string[]) {
  return {
    id: 'sess-wave4',
    deriveMessages: () => reports.map(text => createUserMessage({
      content: [{ type: 'text', text }],
      source: { kind: 'dsh-workflow' } as never,
    })),
  }
}

function scripted(planned: unknown, failIds: readonly string[] = []): ScriptAgent {
  return async (prompt, options) => {
    const role = roleOf(options.label)
    if (role === 'planner') return planned
    const taskValue = taskFromPrompt(prompt)
    if (role === 'worker') return execution(`did ${taskValue.id}`)
    return failIds.includes(taskValue.id)
      ? failingVerification(taskValue as never, `${taskValue.id} did not pass`)
      : verification(taskValue as never)
  }
}

function workedIds(calls: readonly { prompt: string, label: string }[]): string[] {
  return calls.filter(call => roleOf(call.label) === 'worker').map(call => taskFromPrompt(call.prompt).id)
}

describe('Wave 4: a resumed round keeps the verified wave and re-plans only what is open', () => {
  it('retains wave 1, redrives the failed wave 2 and adds the new intent', async () => {
    const planned = { waves: [[planTask('a')], [planTask('b', { dependsOn: ['a'] })]] }
    const first = await runWorkflowScript(WORKFLOW_SCRIPT, buildWorkflowRequest(OBJECTIVE, undefined, config()).args, scripted(planned, ['b']))
    expect(first.report.status).toBe('partial')
    expect(first.report.plan.waves).toHaveLength(2)
    expect(first.report.tasks.map(task => [task.id, task.status])).toEqual([
      ['a', 'verified'],
      ['b', 'failed'],
    ])

    const inheritance = inheritanceForSession(sessionWith([renderReport(first.report)]) as never)
    expect(inheritance).toContain('retain (generation 1): a')
    expect(inheritance).toContain('redrive (generation 2): b')

    const resumedPlan = { waves: [[planTask('b')], [planTask('c', { dependsOn: ['b'] })]] }
    const request = buildWorkflowRequest(
      'Ship the two-wave plan and add a codegen step',
      undefined,
      config(),
      undefined,
      undefined,
      undefined,
      inheritance,
    )
    const second = await runWorkflowScript(WORKFLOW_SCRIPT, request.args, scripted(resumedPlan))

    const plannerPrompt = second.calls.find(call => roleOf(call.label) === 'planner')!.prompt
    expect(plannerPrompt).toContain('INHERITED WORK')
    expect(plannerPrompt).toContain('retain (generation 1): a')
    expect(workedIds(second.calls)).toEqual(['b', 'c'])
    expect(second.report.tasks.map(task => task.id)).toEqual(['b', 'c'])
    expect(second.report.status).toBe('completed')
    expect(second.report.plan.waves).toHaveLength(2)
  })

  it('brings a blocked downstream task back as redrive, never as retain', async () => {
    const planned = { waves: [[planTask('a')], [planTask('b', { dependsOn: ['a'] })], [planTask('c', { dependsOn: ['b'] })]] }
    const first = await runWorkflowScript(WORKFLOW_SCRIPT, buildWorkflowRequest(OBJECTIVE, undefined, config()).args, scripted(planned, ['b']))
    expect(first.report.tasks.map(task => [task.id, task.status])).toEqual([
      ['a', 'verified'],
      ['b', 'failed'],
      ['c', 'blocked'],
    ])
    expect(first.report.status).toBe('partial')

    const inheritance = inheritanceForSession(sessionWith([renderReport(first.report)]) as never)
    expect(inheritance).toContain('retain (generation 1): a')
    expect(inheritance).toContain('redrive (generation 2): b')
    expect(inheritance).toContain('redrive (generation 2): c')
    expect(inheritance).toMatch(/redrive \(generation 2\): c — blocked in an earlier round/)
  })

  it('reads the retained conclusions as detail lines the new plan can build on', async () => {
    const planned = { waves: [[planTask('a')], [planTask('b', { dependsOn: ['a'] })]] }
    const first = await runWorkflowScript(WORKFLOW_SCRIPT, buildWorkflowRequest(OBJECTIVE, undefined, config()).args, scripted(planned, ['b']))
    const inheritance = inheritanceForSession(sessionWith([renderReport(first.report)]) as never)
    expect(inheritance).toContain('detail a:')
  })

  it('records the known merge boundary: a dependency on a retained id is not resolvable yet', async () => {
    const planned = { waves: [[planTask('a')], [planTask('b', { dependsOn: ['a'] })]] }
    const first = await runWorkflowScript(WORKFLOW_SCRIPT, buildWorkflowRequest(OBJECTIVE, undefined, config()).args, scripted(planned, ['b']))
    const inheritance = inheritanceForSession(sessionWith([renderReport(first.report)]) as never)

    const request = buildWorkflowRequest('Continue b', undefined, config(), undefined, undefined, undefined, inheritance)
    const second = await runWorkflowScript(
      WORKFLOW_SCRIPT,
      request.args,
      scripted({ waves: [[planTask('d', { dependsOn: ['a'] })]] }),
    )
    expect(second.report.plan.source).toBe('fallback')
    expect(second.report.plan.error).toContain('depends on unknown task a')
  })
})

describe('A6: the documented concurrency and retry envelope has not been widened', () => {
  it('keeps default 10 / hard 100 concurrency and default 1 / hard 3 retries', () => {
    expect(DEFAULT_MAX_CONCURRENCY).toBe(10)
    expect(FIXED_MAX_RETRIES).toBe(1)
    expect(HARD_LIMITS.maxConcurrency).toBe(100)
    expect(HARD_LIMITS.maxRetries).toBe(3)
    const resolved = resolveConfig({})
    expect(resolved.maxConcurrency).toBe(10)
    expect(resolved.maxRetries).toBe(1)
  })

  it('refuses a stored concurrency above the ceiling instead of accepting it', () => {
    expect(() => resolveConfig({ maxConcurrency: HARD_LIMITS.maxConcurrency + 1 })).toThrow(/between 1 and 100/)
  })

  it('ignores a caller-supplied retry count instead of widening it (D-155)', () => {
    takeRemovedKeys()
    expect(resolveConfig({ maxRetries: 5 } as never).maxRetries).toBe(FIXED_MAX_RETRIES)
    expect(takeRemovedKeys()).toEqual(['maxRetries'])
    expect(removedKeyWarning('maxRetries')).toContain('maxRetries')
  })

  it('clamps an over-limit script payload to 100 / 3 rather than trusting it', async () => {
    const request = buildWorkflowRequest('One small job', undefined, config())
    const run = await runWorkflowScript(
      WORKFLOW_SCRIPT,
      { ...request.args, maxConcurrency: 500, maxRetries: 9 },
      scripted({ tasks: [planTask('a')] }),
    )
    expect(run.report.limits.maxConcurrency).toBe(100)
    expect(run.report.limits.maxRetries).toBe(3)
  })
})
