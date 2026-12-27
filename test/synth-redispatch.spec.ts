import { describe, expect, it } from 'vitest'
import { WORKFLOW_SCRIPT, SUMMARY_MAX_ATTEMPTS } from '../src/script.js'
import { runWorkflowScript, type ScriptAgent, roleOf } from './helpers.js'
import { execution, task, verification } from './fixtures.js'


const OBJECTIVE = 'Ship the verified result'

function args(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    objective: OBJECTIVE,
    tasks: [task('a')],
    maxConcurrency: 2,
    maxRetries: 1,
    maxTasks: 6,
    maxTotalAgents: 40,
    roles: {},
    synthesis: 'layered',
    ...overrides,
  }
}

function planOf() {
  return [task('a')]
}

describe('gap-13: failed 汇总同腿补派 1 次', () => {
  it('synthesizer 调用失败(可重试)时同腿补派 1 次,补派成功即交卷', async () => {
    const plan = planOf()
    let synthCalls = 0
    const agent: ScriptAgent = async (_prompt, options) => {
      if (roleOf(options.label) === 'worker') return execution('did the work')
      if (roleOf(options.label) === 'verifier') return verification(plan[0]!)
      if (roleOf(options.label) === 'synthesizer') {
        synthCalls += 1
        if (synthCalls === 1) throw Object.assign(new Error('socket hang up'), { code: 'AGENT_RESULT' })
        return { summary: '任务 a 已完成，证据已核验。' }
      }
      throw new Error(`unexpected label ${options.label}`)
    }
    const run = await runWorkflowScript(
      WORKFLOW_SCRIPT,
      args({ tasks: plan, roles: { synthesizer: [{ model: 'writer' }] } }),
      agent,
    )
    const synth = run.calls.filter(call => roleOf(call.label) === 'synthesizer')
    expect(synth).toHaveLength(2)
    expect(run.report.synthesis.mode).toBe('model')
    expect(run.report.synthesis.error).toBeUndefined()
    expect(run.report.synthesis.summary ?? '').toContain('任务 a 已完成')
    expect(synthCalls).toBe(2)
  })

  it('配置类失败(budget-exhausted)标人工,不自动补派', async () => {
    const plan = planOf()
    let synthCalls = 0
    const agent: ScriptAgent = async (_prompt, options) => {
      if (roleOf(options.label) === 'worker') return execution('did the work')
      if (roleOf(options.label) === 'verifier') return verification(plan[0]!)
      if (roleOf(options.label) === 'synthesizer') {
        synthCalls += 1
        throw Object.assign(new Error('over the child cap [AGENT_CAP] too many children'), { code: 'AGENT_CAP' })
      }
      throw new Error(`unexpected label ${options.label}`)
    }
    const run = await runWorkflowScript(
      WORKFLOW_SCRIPT,
      args({ tasks: plan, roles: { synthesizer: [{ model: 'writer' }] } }),
      agent,
    )
    const synth = run.calls.filter(call => roleOf(call.label) === 'synthesizer')
    expect(synth).toHaveLength(1)
    expect(synthCalls).toBe(1)
    expect(run.report.synthesis.error ?? '').toContain('manual')
    expect(run.report.synthesis.summary ?? '').toContain('总体状态')
  })

  it('补派计数随单元:补派本身再失败即终结,不成环', async () => {
    const plan = planOf()
    let synthCalls = 0
    const agent: ScriptAgent = async (_prompt, options) => {
      if (roleOf(options.label) === 'worker') return execution('did the work')
      if (roleOf(options.label) === 'verifier') return verification(plan[0]!)
      if (roleOf(options.label) === 'synthesizer') {
        synthCalls += 1
        throw Object.assign(new Error('socket hang up'), { code: 'AGENT_RESULT' })
      }
      throw new Error(`unexpected label ${options.label}`)
    }
    const run = await runWorkflowScript(
      WORKFLOW_SCRIPT,
      args({ tasks: plan, roles: { synthesizer: [{ model: 'writer' }] } }),
      agent,
    )
    const synth = run.calls.filter(call => roleOf(call.label) === 'synthesizer')
    expect(synth).toHaveLength(2)
    expect(synthCalls).toBe(2)
    expect(SUMMARY_MAX_ATTEMPTS).toBe(3)
    expect(run.report.status).toBe('completed')
    expect(run.report.synthesis.summary ?? '').toContain('总体状态：已完成')
  })
})
