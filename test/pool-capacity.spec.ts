import { describe, expect, it } from 'vitest'
import { resolveConfig } from '../src/config.js'
import { WORKFLOW_SCRIPT, buildWorkflowRequest } from '../src/script.js'
import { execution, task, verification } from './fixtures.js'
import { delay, roleOf, runWorkflowScript, taskFromPrompt, type ScriptAgent } from './helpers.js'

function args(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    objective: 'Ship the verified result',
    tasks: [task('a')],
    maxConcurrency: 1,
    maxRetries: 0,
    maxTasks: 4,
    maxTotalAgents: 40,
    roles: { planner: [], worker: [], verifier: [], synthesizer: [] },
    synthesis: 'deterministic',
    ...overrides,
  }
}

/** Count worker calls only: verifiers run at their own pace and are not the pool. */
const peakWorkers = () => {
  const state = { inFlight: 0, peak: 0 }
  const agent: ScriptAgent = async (prompt, options) => {
    if (roleOf(options.label) === 'verifier') return verification(taskFromPrompt(prompt))
    state.inFlight += 1
    state.peak = Math.max(state.peak, state.inFlight)
    await delay(10)
    state.inFlight -= 1
    return execution('done')
  }
  return { state, agent }
}

const many = (count: number) => Array.from({ length: count }, (_, index) => task(String.fromCharCode(97 + index)))

describe('the shared subagent pool ceiling', () => {
  it('leaves an unconfigured run exactly as it was: configured width, no pool keys', async () => {
    const { state, agent } = peakWorkers()
    const run = await runWorkflowScript(
      WORKFLOW_SCRIPT,
      args({ maxConcurrency: 3, maxTasks: 3, tasks: many(3) }),
      agent,
    )
    expect(run.report.status).toBe('completed')
    expect(state.peak).toBe(3)
    // A host that publishes no ceiling must not even see a new key in the payload,
    // so the request stays byte-identical to the one this plugin always sent.
    expect('poolCapacity' in run.report.limits).toBe(false)
    expect('effectiveConcurrency' in run.report.limits).toBe(false)
  })

  it('writes the ceiling into the request only when the host published one', () => {
    const config = resolveConfig({ maxConcurrency: 3 })
    expect('poolCapacity' in buildWorkflowRequest('ship it', undefined, config).args).toBe(false)
    expect(buildWorkflowRequest('ship it', undefined, config, 'zh', undefined, undefined, undefined, undefined, undefined, undefined, 8).args.poolCapacity).toBe(8)
  })

  it('clamps the wave pool to a ceiling that is narrower, and says so in the report', async () => {
    const { state, agent } = peakWorkers()
    const run = await runWorkflowScript(
      WORKFLOW_SCRIPT,
      args({ maxConcurrency: 6, maxTasks: 6, tasks: many(6), poolCapacity: 2 }),
      agent,
    )
    expect(run.report.status).toBe('completed')
    expect(state.peak).toBe(2)
    expect(run.report.limits).toMatchObject({ maxConcurrency: 6, poolCapacity: 2, effectiveConcurrency: 2 })
  })

  it('keeps the configured width when the pool is wider than it, and names the ceiling', async () => {
    const { state, agent } = peakWorkers()
    const run = await runWorkflowScript(
      WORKFLOW_SCRIPT,
      args({ maxConcurrency: 3, maxTasks: 3, tasks: many(3), poolCapacity: 80 }),
      agent,
    )
    expect(state.peak).toBe(3)
    expect(run.report.limits).toMatchObject({ maxConcurrency: 3, poolCapacity: 80, effectiveConcurrency: 3 })
  })
})
