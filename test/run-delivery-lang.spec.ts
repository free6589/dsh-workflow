import { Context } from '@deepseek-ai/cordis'
import { createSession } from './session-fixture.js'
import { afterEach, describe, expect, it } from 'vitest'
import { resolveConfig } from '../src/config.js'
import { createActiveState, runWorkflow } from '../src/run.js'
import type { WorkflowLogger } from '../src/run.js'
import type { NormalizedTask } from '../src/types.js'
import { createEngineHarness } from './engine-harness.js'
import type { EngineHarness } from './engine-harness.js'

const harnesses: EngineHarness[] = []

afterEach(async () => {
  for (const created of harnesses.splice(0)) await created.dispose()
})

function logger(): WorkflowLogger {
  return { warn: () => {}, info: () => {} }
}

const task: NormalizedTask = {
  id: 'a',
  title: 'Task a',
  objective: 'Do a',
  expectedOutput: 'Output a',
  acceptanceCriteria: ['a works'],
  context: '',
  constraints: [],
  writesPaths: null,
}

const execution = {
  summary: 'worker done',
  status: 'completed',
  deliverables: [{ description: 'output', locator: 'file:///tmp/out' }],
  evidence: [{ claim: 'implemented', source: 'src/index.ts' }],
  testsRun: [{ command: 'npm test', status: 'passed', detail: 'ok' }],
  filesChanged: [],
  uncertainties: [],
}

function verification(met: boolean) {
  return {
    verdict: met ? 'pass' : 'fail',
    criteria: [{ criterion: 'a works', met, evidence: met ? 'checked a works' : 'a does not work' }],
    checkedEvidence: [{ kind: 'file', locator: 'file:///tmp/out', finding: 'observed output' }],
    commandsRun: [{ command: 'npm test', status: met ? 'passed' : 'failed', detail: 'ok' }],
    issues: met ? [] : ['a does not work'],
    confidence: 'high',
  }
}

function verifiedEngine(): EngineHarness {
  const engine = createEngineHarness(call => (call.prompt.includes('You are the execution agent')
    ? { structured: execution }
    : { structured: verification(true) }))
  harnesses.push(engine)
  return engine
}

async function runOn(ctx: Context) {
  return runWorkflow({
    ctx: ctx as never,
    config: resolveConfig({ maxConcurrency: 1, maxTasks: 6 } as never),
    state: createActiveState(),
    logger: logger(),
    agent: { session: createSession('sess-delivery-lang' as never) } as never,
    objective: 'delivery language wiring: the block follows the host locale',
    callerTasks: [task],
    failureMode: 'report',
  })
}

describe('runWorkflow delivery follows the host copy language (C-P2-1)', () => {
  it('composes the human block in English when the host locale is en', async () => {
    const engine = verifiedEngine()
    engine.ctx.provide('settings', {
      describe: () => [{ ns: 'locale', value: { preference: 'en' } }],
    })

    const outcome = await runOn(engine.ctx)
    expect(outcome.ok).toBe(true)
    expect(outcome.report.status).toBe('completed')
    expect(outcome.delivery?.human).toContain('Answer: ')
    expect(outcome.delivery?.human).toContain('Next: ')
    expect(outcome.delivery?.human).toContain('Achieved: ')
    expect(outcome.delivery?.human).not.toMatch(/[\u4E00-\u9FFF]/)
  })

  it('keeps the shipped Chinese block when no locale preference exists', async () => {
    const engine = verifiedEngine()

    const outcome = await runOn(engine.ctx)
    expect(outcome.ok).toBe(true)
    expect(outcome.delivery?.human).toContain('答案：')
    expect(outcome.delivery?.human).toContain('下一步：')
  })
})
