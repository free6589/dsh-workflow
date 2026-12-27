import { describe, expect, it } from 'vitest'
import { resolveConfig } from '../src/config.js'
import { buildWorkflowRequest, WORKFLOW_SCRIPT } from '../src/script.js'
import { execution, task, verification } from './fixtures.js'
import { runWorkflowScript, roleOf, type ScriptAgent } from './helpers.js'

describe('P1-7: the verification level is declared, not inferred', () => {
  it('keeps the evidence rule when the run declares nothing', async () => {
    const config = resolveConfig({ maxConcurrency: 1, maxTasks: 4 })
    expect(config.verificationLevel).toBe('evidence')
    const plan = [task('a')]
    const agent: ScriptAgent = async (_prompt, options) => {
      if (roleOf(options.label) === 'worker') return execution('did it')
      if (roleOf(options.label) === 'verifier') {
        return verification(plan[0]!, {
          criteria: [{ criterion: 'a works', met: true, evidence: '' }],
          commandsRun: [{ command: 'node --test a.test.js', status: 'passed', detail: '1 passing' }],
        })
      }
      throw new Error(`unexpected label ${options.label}`)
    }
    const { args } = buildWorkflowRequest('Ship the verified result', plan, config)
    const out = await runWorkflowScript(WORKFLOW_SCRIPT, { ...args }, agent)
    expect(out.report.status).toBe('failed')
    expect(JSON.stringify(out.report.incomplete)).toContain('criterion has no evidence')
  })

  it('accepts one passing command as a criterion evidence under the structural tier', async () => {
    const config = resolveConfig({ maxConcurrency: 1, maxTasks: 4, verificationLevel: 'structural' })
    const plan = [task('a')]
    const agent: ScriptAgent = async (_prompt, options) => {
      if (roleOf(options.label) === 'worker') return execution('did it')
      if (roleOf(options.label) === 'verifier') {
        return verification(plan[0]!, {
          criteria: [{ criterion: 'a works', met: true, evidence: '' }],
          commandsRun: [{ command: 'node --test a.test.js', status: 'passed', detail: '1 passing' }],
        })
      }
      throw new Error(`unexpected label ${options.label}`)
    }
    const { args } = buildWorkflowRequest('Ship the verified result', plan, config)
    expect(args.verificationLevel).toBe('structural')
    const out = await runWorkflowScript(WORKFLOW_SCRIPT, { ...args }, agent)
    expect(out.report.status).toBe('completed')
    expect(out.report.incomplete).toHaveLength(0)
    const confirmed = out.report.confirmed as { taskId: string, criterion: string, evidence: string }[]
    expect(confirmed).toHaveLength(1)
    expect(confirmed[0]!.criterion).toBe('a works')
    expect(confirmed[0]!.evidence.startsWith('[structural] node --test a.test.js')).toBe(true)
    const notes = (out.report.uncertainties as { taskId: string, text: string }[])
      .filter(item => item.text.startsWith('structural tier:'))
    expect(notes).toHaveLength(1)
    expect(notes[0]!.taskId).toBe('a')
    expect(notes[0]!.text).toContain('1 criterion')
  })

  it('backs one criterion per passing command, never two', async () => {
    const config = resolveConfig({ maxConcurrency: 1, maxTasks: 4, verificationLevel: 'structural' })
    const plan = [task('a', ['first holds', 'second holds'])]
    const agent: ScriptAgent = async (_prompt, options) => {
      if (roleOf(options.label) === 'worker') return execution('did it')
      if (roleOf(options.label) === 'verifier') {
        return verification(plan[0]!, {
          criteria: [
            { criterion: 'first holds', met: true, evidence: '' },
            { criterion: 'second holds', met: true, evidence: '' },
          ],
          commandsRun: [{ command: 'node --test a.test.js', status: 'passed', detail: '1 passing' }],
        })
      }
      throw new Error(`unexpected label ${options.label}`)
    }
    const { args } = buildWorkflowRequest('Ship the verified result', plan, config)
    const out = await runWorkflowScript(WORKFLOW_SCRIPT, { ...args }, agent)
    expect(out.report.status).toBe('failed')
    expect(JSON.stringify(out.report.incomplete)).toContain('no unused passing command backs it')
  })

  it("still refuses the worker's own success report", async () => {
    const config = resolveConfig({ maxConcurrency: 1, maxTasks: 4, verificationLevel: 'structural' })
    const plan = [task('a')]
    const agent: ScriptAgent = async (_prompt, options) => {
      if (roleOf(options.label) === 'worker') {
        return execution('did it', { testsRun: [{ command: 'npm test', status: 'passed', detail: 'exit 0' }] })
      }
      if (roleOf(options.label) === 'verifier') {
        return verification(plan[0]!, {
          criteria: [{ criterion: 'a works', met: true, evidence: '' }],
          commandsRun: [],
        })
      }
      throw new Error(`unexpected label ${options.label}`)
    }
    const { args } = buildWorkflowRequest('Ship the verified result', plan, config)
    const out = await runWorkflowScript(WORKFLOW_SCRIPT, { ...args }, agent)
    expect(out.report.status).toBe('failed')
    expect(out.report.confirmed).toHaveLength(0)
    expect(JSON.stringify(out.report.incomplete)).toContain('no unused passing command backs it')
  })

  it('refuses an unknown tier instead of silently keeping the default', () => {
    expect(() => resolveConfig({ verificationLevel: 'none' } as never)).toThrow(/verificationLevel/)
  })
})
