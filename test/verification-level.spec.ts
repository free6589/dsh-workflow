import { describe, expect, it } from 'vitest'
import { resolveConfig } from '../src/config.js'
import { buildWorkflowRequest, WORKFLOW_SCRIPT } from '../src/script.js'
import { execution, task, verification } from './fixtures.js'
import { runWorkflowScript, roleOf, type ScriptAgent } from './helpers.js'

/**
 * P1-7: the verification level is declarable, and declaring one cannot switch
 * verification off.
 *
 * The gate used to be one rule for every criterion (``criterion has no evidence``
 * fails the task), which held a typo fix to the same standard as a data migration.
 * The two tiers keep that rule as the default and add one alternative, so these
 * cases pin three things: an unconfigured run behaves exactly as before, the
 * ``structural`` tier accepts a command the verifier actually ran in place of a
 * narrative it could not write, and a worker's own success report never counts as
 * evidence at either tier.
 */
describe('P1-7: the verification level is declared, not inferred', () => {
  it('keeps the evidence rule when the run declares nothing', async () => {
    const config = resolveConfig({ maxConcurrency: 1, maxTasks: 4 })
    expect(config.verificationLevel).toBe('evidence')
    const plan = [task('a')]
    // The verifier ran a command that passed, but wrote no narrative for the
    // criterion. At the default tier that is still a failed task, byte for byte as
    // before the tier existed.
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
    // The record names the tier and the command, so a reader can tell this criterion
    // was accepted on a command rather than on prose the verifier wrote.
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
        // Two criteria, one passing command: the second criterion has nothing left
        // to back it, and one `npm test` must not stand in for unrelated criteria.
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
        // The worker says it ran the suite and it passed. That claim is the executor's
        // own word, so it is never a source of structural evidence.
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
