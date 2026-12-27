import { describe, expect, it } from 'vitest'
import { pluginRecordOf } from '@deepseek-ai/dsh-session-store'
import type { Session } from '@deepseek-ai/dsh-session'
import { createSession } from './session-fixture.js'
import { FIXED_ANSWER_STRATEGY, FIXED_MAX_RETRIES, HARD_LIMITS, removedKeyWarning, resolveConfig, takeRemovedKeys } from '../src/config.js'
import { ROUTING_RECORD, recordRouting } from '../src/records.js'
import { redactDeep } from '../src/redact.js'
import { assertWorkflowReport } from '../src/report.js'
import { buildWorkflowRequest, maxTotalAgentsFor, routeBudgetFor, WORKFLOW_SCRIPT } from '../src/script.js'
import {runWorkflowScript, type ScriptAgent, roleOf} from './helpers.js'
import { execution, task, verification } from './fixtures.js'

function args(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    objective: 'Ship the verified result',
    tasks: [task('a')],
    maxConcurrency: 2,
    maxRetries: 1,
    maxTasks: 6,
    maxTotalAgents: 40,
    childTimeoutMs: 7_200_000,
    roles: { planner: [], worker: [], verifier: [], synthesizer: [] },
    synthesis: 'deterministic',
    ...overrides,
  }
}

const roles = (worker: unknown[], verifier: unknown[] = [], planner: unknown[] = [], synthesizer: unknown[] = []) => {
  const out: Record<string, unknown[]> = {}
  if (worker.length > 0) out.worker = worker
  if (verifier.length > 0) out.verifier = verifier
  if (planner.length > 0) out.planner = planner
  if (synthesizer.length > 0) out.synthesizer = synthesizer
  return out
}

describe('per-role routing configuration', () => {
  it('accepts four independent chains and exposes them resolved', () => {
    const config = resolveConfig({
      roles: roles(
        [{ provider: 'a', model: 'big' }, { model: 'small' }],
        [{ model: 'verifier-1' }],
        [{ model: 'planner-1' }],
      ),
    })
    expect(config.roles.worker).toEqual([{ provider: 'a', model: 'big' }, { model: 'small' }])
    expect(config.roles.verifier).toEqual([{ model: 'verifier-1' }])
    expect(config.roles.planner).toEqual([{ model: 'planner-1' }])
    expect(config.roles.synthesizer).toEqual([])
    expect(config.synthesis).toBe('layered')
  })

  it('treats an empty chain as "inherit" and reports it as empty', () => {
    expect(resolveConfig({ roles: { worker: [] } }).roles.worker).toEqual([])
  })

  it('rejects a chain longer than the hard limit', () => {
    const chain = Array.from({ length: HARD_LIMITS.chainLength + 1 }, (_unused, index) => ({ model: `m${index}` }))
    expect(() => resolveConfig({ roles: { worker: chain } })).toThrow(/maximum chain length/)
  })

  it('rejects a duplicated route in one chain', () => {
    expect(() => resolveConfig({ roles: { worker: [{ model: 'same' }, { model: 'same' }] } })).toThrow(/repeats the same route/)
  })

  it('rejects an empty or oversized model id', () => {
    expect(() => resolveConfig({ roles: { worker: [{ model: '  ' }] } })).toThrow(/non-empty model id/)
    expect(() => resolveConfig({ roles: { worker: [{ model: 'x'.repeat(HARD_LIMITS.routeChars + 1) }] } })).toThrow(/longer than/)
  })

  it('keeps an extreme call backstop above the worst legal combination', () => {
    const long = Array.from({ length: 50 }, (_unused, index) => ({ model: `m${index}` }))
    expect(resolveConfig({ roles: { worker: long, verifier: long, supervisor: long } }).maxRetries).toBe(FIXED_MAX_RETRIES)
    expect(HARD_LIMITS.maxAttemptsPerTask).toBe(1000)
    const chain = [{ model: 'a' }, { model: 'b' }, { model: 'c' }]
    expect(resolveConfig({ roles: { worker: chain, verifier: chain } }).maxRetries).toBe(FIXED_MAX_RETRIES)
  })

  it('requires a synthesizer chain for model synthesis (T4: deterministic removed)', () => {
    expect(() => resolveConfig({ synthesis: 'model' })).toThrow(/requires a non-empty roles.synthesizer/)
    const config = resolveConfig({ roles: roles([], [], [], [{ model: 'writer' }]), synthesis: 'model' })
    expect(config.synthesis).toBe('model')
    expect(() => resolveConfig({ synthesis: 'deterministic' } as never)).toThrow(/synthesis must be "model" or "layered"/)
  })

  it('fixes the answer strategy at in-turn (T4: relay/append removed)', () => {
    expect(FIXED_ANSWER_STRATEGY).toBe('in-turn')
    takeRemovedKeys()
    expect(resolveConfig({ answerStrategy: 'relay' } as never)).toBeDefined()
    expect(resolveConfig({ answerStrategy: 'append' } as never)).toBeDefined()
    expect(takeRemovedKeys()).toEqual(['answerStrategy'])
    expect(removedKeyWarning('answerStrategy')).toContain('answerStrategy')
  })

  it('derives the child cap from the effective chains, not from attempts alone', () => {
    const plain = resolveConfig({})
    const routed = resolveConfig({ roles: roles([{ model: 'a' }, { model: 'b' }], [{ model: 'c' }]) })
    expect(maxTotalAgentsFor(1, 1, routeBudgetFor(plain))).toBe(3 + 2 * (2 * 1 + 3 * 1) + 2)
    expect(maxTotalAgentsFor(1, 1, routeBudgetFor(routed))).toBe(3 + 0 + 2 * (2 * 2 + 3 * 1) + 2)
  })

  it('caps the conservative estimate at the configured workflow-engine ceiling', () => {
    const chain = (role: string) => Array.from(
      { length: HARD_LIMITS.chainLength },
      (_unused, index) => ({ model: `${role}-${index}` }),
    )
    const config = resolveConfig({
      maxTasks: 17,
      roles: {
        planner: chain('planner'),
        worker: chain('worker'),
        verifier: chain('verifier'),
        supervisor: chain('supervisor'),
        synthesizer: chain('synthesizer'),
      },
      guardianModel: { model: 'guardian' },
      synthesis: 'model',
    })
    const budget = routeBudgetFor(config)
    const attemptBlock = 2 * budget.worker + 3 * (budget.verifier + budget.supervisor)
    const waitFactor = budget.guardian === true ? 1 + 2 : 1
    const theoretical = 3 * budget.planner * waitFactor
      + budget.synthesizer * waitFactor
      + config.maxTasks * (config.maxRetries + 1) * attemptBlock * waitFactor + 2
    expect(theoretical).toBeGreaterThan(HARD_LIMITS.maxTotalAgents)

    const request = buildWorkflowRequest('Ship the verified result', undefined, config)
    expect(HARD_LIMITS.maxTotalAgents).toBe(1000)
    expect(request.maxTotalAgents).toBe(HARD_LIMITS.maxTotalAgents)
    expect(request.args.maxTotalAgents).toBe(HARD_LIMITS.maxTotalAgents)

    const tighter = buildWorkflowRequest(
      'Ship the verified result', undefined, config, 'zh',
      undefined, undefined, undefined, undefined, undefined, 400,
    )
    expect(tighter.maxTotalAgents).toBe(400)
    expect(tighter.args.maxTotalAgents).toBe(400)
  })

})

describe('generated script routing', () => {
  it('forwards each role chain entry as agent({provider, model})', async () => {
    const models: string[] = []
    const agent: ScriptAgent = async (_prompt, options) => {
      models.push(`${options.label}:${options.provider ?? '-'}/${options.model ?? '-'}`)
      if (roleOf(options.label) === 'planner') return { tasks: [task('a')] }
      if (roleOf(options.label) === 'worker') return execution()
      return verification(task('a'))
    }
    const routed = args({
      roles: roles([{ provider: 'pa', model: 'wa' }], [{ provider: 'pv', model: 'va' }], [{ provider: 'pp', model: 'pl' }]),
    })
    const run = await runWorkflowScript(WORKFLOW_SCRIPT, routed, agent)
    expect(models).toEqual(['执行:pa/wa', '检查:pv/va'])
    expect(run.report.routing).toEqual({ planner: ['pp/pl'], worker: ['pa/wa'], verifier: ['pv/va'], supervisor: [], synthesizer: [] })
    expect(run.report.routes.map(entry => [entry.role, entry.chainIndex, entry.outcome])).toEqual([
      ['worker', 0, 'ok'],
      ['verifier', 0, 'ok'],
    ])

    const plannerModels: string[] = []
    const planning: ScriptAgent = async (_prompt, options) => {
      plannerModels.push(`${options.label}:${options.provider ?? '-'}/${options.model ?? '-'}`)
      if (roleOf(options.label) === 'planner') return { tasks: [task('a')] }
      if (roleOf(options.label) === 'worker') return execution()
      return verification(task('a'))
    }
    await runWorkflowScript(WORKFLOW_SCRIPT, args({ tasks: null, roles: roles([], [], [{ provider: 'pp', model: 'pl' }]) }), planning)
    expect(plannerModels[0]).toBe('规划（第1次）:pp/pl')
  })

  it('inherits the run route when no chain is configured', async () => {
    const seen: (string | undefined)[] = []
    const agent: ScriptAgent = async (_prompt, options) => {
      seen.push(options.model)
      if (roleOf(options.label) === 'planner') return { tasks: [task('a')] }
      if (roleOf(options.label) === 'worker') return execution()
      return verification(task('a'))
    }
    const run = await runWorkflowScript(WORKFLOW_SCRIPT, args(), agent)
    expect(seen).toEqual([undefined, undefined])
    expect(run.report.routes.every(entry => entry.route === 'inherit')).toBe(true)
  })

  it('switches to the next route when a worker call fails with a rate limit', async () => {
    const calls: string[] = []
    const agent: ScriptAgent = async (_prompt, options) => {
      calls.push(options.model ?? 'inherit')
      if (roleOf(options.label) === 'planner') return { tasks: [task('a')] }
      if (roleOf(options.label) === 'worker') {
        if (options.model === 'first') throw new Error('429 Too Many Requests: slow down')
        return execution()
      }
      return verification(task('a'))
    }
    const routed = args({ roles: roles([{ model: 'first' }, { model: 'second' }]) })
    const run = await runWorkflowScript(WORKFLOW_SCRIPT, routed, agent)
    expect(calls).toEqual(['first', 'second', 'inherit'])
    expect(run.report.status).toBe('completed')
    const switchEntry = run.report.routes.find(entry => entry.outcome === 'failed')!
    expect(switchEntry).toMatchObject({ role: 'worker', chainIndex: 0, route: 'first', failureClass: 'rate-limit' })
    const attempt = run.report.tasks[0]!.attempts[0]!
    expect(attempt.route).toBe('second')
    expect(attempt.passed).toBe(true)
  })

  it('classifies the whitelisted failure kinds and falls back to unknown', async () => {
    const messages = [
      '429 Too Many Requests',
      '503 Service Unavailable',
      'read ECONNRESET',
      'request timed out after 30s',
      'unknown model "nope"',
      'child returned invalid json for the schema',
      'something entirely unexpected',
    ]
    const classes: (string | undefined)[] = []
    for (const message of messages) {
      const agent: ScriptAgent = async (_prompt, options) => {
        if (roleOf(options.label) === 'planner') return { tasks: [task('a')] }
        throw new Error(message)
      }
      const run = await runWorkflowScript(WORKFLOW_SCRIPT, args(), agent)
      classes.push(run.report.routes.find(entry => entry.role === 'worker')!.failureClass)
    }
    expect(classes).toEqual([
      'rate-limit',
      'server-error',
      'connection',
      'timeout',
      'model-unavailable',
      'format-error',
      'unknown',
    ])
  })

  it('treats a null structured result as a format error and advances the chain', async () => {
    const calls: string[] = []
    const agent: ScriptAgent = async (_prompt, options) => {
      calls.push(options.model ?? 'inherit')
      if (roleOf(options.label) === 'worker') {
        if (options.model === 'w1') return null
        return execution()
      }
      return verification(task('a'))
    }
    const run = await runWorkflowScript(WORKFLOW_SCRIPT, args({ roles: roles([{ model: 'w1' }, { model: 'w2' }]) }), agent)
    const failed = run.report.routes.find(entry => entry.outcome === 'failed')!
    expect(failed).toMatchObject({ role: 'worker', chainIndex: 0, route: 'w1', failureClass: 'format-error' })
    expect(failed.reason).toContain('no valid structured result')
    expect(run.report.status).toBe('completed')
    expect(calls).toContain('w2')
  })

  it('does not call the rest of the chain when the first route answers', async () => {
    const calls: string[] = []
    const agent: ScriptAgent = async (_prompt, options) => {
      calls.push(options.model ?? 'inherit')
      if (roleOf(options.label) === 'worker') return execution()
      return verification(task('a'))
    }
    const run = await runWorkflowScript(WORKFLOW_SCRIPT, args({ roles: roles([{ model: 'w1' }, { model: 'w2' }, { model: 'w3' }]) }), agent)
    expect(calls.filter(model => model.startsWith('w'))).toEqual(['w1'])
    expect(run.report.routes.filter(entry => entry.outcome === 'failed')).toHaveLength(0)
    expect(run.report.routes.map(entry => entry.chainIndex)).toEqual([0, 0])
  })

  it('retries the same route when the verifier rejects the work', async () => {
    const calls: string[] = []
    let verifierCalls = 0
    const agent: ScriptAgent = async (_prompt, options) => {
      calls.push(`${options.label}:${options.model ?? 'inherit'}`)
      if (roleOf(options.label) === 'planner') return { tasks: [task('a')] }
      if (roleOf(options.label) === 'worker') return execution()
      verifierCalls += 1
      if (verifierCalls === 1) {
        return {
          ...verification(task('a')),
          verdict: 'fail',
          criteria: task('a').acceptanceCriteria.map(criterion => ({ criterion, met: false, evidence: '' })),
          issues: ['output is not verified'],
        }
      }
      return verification(task('a'))
    }
    const routed = args({ roles: roles([{ model: 'w1' }, { model: 'w2' }]) })
    const run = await runWorkflowScript(WORKFLOW_SCRIPT, routed, agent)
    expect(calls.filter(call => call.startsWith('执行'))).toEqual([
      '执行:w1',
      '执行（尝试 2）:w1',
    ])
    expect(run.report.status).toBe('completed')
    expect(run.report.tasks[0]!.attempts[0]!.failure).toEqual({
      class: 'verification-failed',
      reason: expect.stringContaining('verifier verdict was fail') as unknown as string,
      category: 'quality',
    })
  })

  it('reports an exhausted chain with every route in the trail', async () => {
    const agent: ScriptAgent = async (_prompt, options) => {
      if (roleOf(options.label) === 'planner') return { tasks: [task('a')] }
      if (roleOf(options.label) === 'worker') throw new Error('400 invalid request')
      return verification(task('a'))
    }
    const routed = args({ roles: roles([{ model: 'w1' }, { model: 'w2' }]) })
    const run = await runWorkflowScript(WORKFLOW_SCRIPT, routed, agent)
    const taskReport = run.report.tasks[0]!
    expect(taskReport.status).toBe('failed')
    expect(taskReport.attempts[0]!.error).toContain('worker failed on every route')
    expect(run.report.incomplete[0]!.reason).toContain('every route')
    const workerTrail = run.report.routes.filter(entry => entry.role === 'worker')
    expect(workerTrail.map(entry => [entry.attempt, entry.route, entry.outcome])).toEqual([
      [1, 'w1', 'failed'],
      [1, 'w2', 'failed'],
      [2, 'w1', 'failed'],
      [2, 'w2', 'failed'],
    ])
    expect(run.report.status).toBe('failed')
  })

  it('redacts secrets found in a failure reason', async () => {
    const agent: ScriptAgent = async (_prompt, options) => {
      if (roleOf(options.label) === 'planner') return { tasks: [task('a')] }
      throw new Error('auth failed for api key sk-abcdef0123456789abcdef')
    }
    const run = await runWorkflowScript(WORKFLOW_SCRIPT, args(), agent)
    const text = JSON.stringify(run.report)
    expect(text).not.toContain('sk-abcdef0123456789abcdef')
    expect(run.report.routes.some(entry => (entry.reason ?? '').includes('REDACTED'))).toBe(true)
  })

  it('stops the chain on a setup fault but still produces a failure report (G-4)', async () => {
    const seen: string[] = []
    const agent: ScriptAgent = async (_prompt, options) => {
      seen.push(options.model ?? 'inherit')
      const error = Object.assign(new Error('agent cap reached'), { code: 'AGENT_CAP', fatal: true })
      throw error
    }
    const { report } = await runWorkflowScript(WORKFLOW_SCRIPT, args({ roles: roles([{ model: 'w1' }, { model: 'w2' }]) }), agent)
    expect(seen).toEqual(['w1'])
    expect(report.tasks[0]?.attempts).toHaveLength(1)
    expect(report.tasks[0]?.attempts[0]?.failure).toEqual({
      class: 'budget-exhausted',
      reason: expect.stringContaining('agent cap reached') as unknown as string,
      category: 'configuration',
    })
    expect(report.incomplete[0]?.category).toBe('configuration')
    expect(report.incomplete[0]?.reason).toContain('budget-exhausted')
  })

  it('writes no narrative when synthesis is deterministic', async () => {
    const agent: ScriptAgent = async (_prompt, options) => {
      if (roleOf(options.label) === 'planner') return { tasks: [task('a')] }
      if (roleOf(options.label) === 'worker') return execution()
      return verification(task('a'))
    }
    const run = await runWorkflowScript(WORKFLOW_SCRIPT, args(), agent)
    expect(run.report.synthesis).toEqual({ mode: 'deterministic' })
    expect(run.calls.some(call => roleOf(call.label) === 'synthesizer')).toBe(false)
  })

  it('adds one synthesizer call in model mode and keeps verified work when it fails', async () => {
    const summary = 'One task was verified with file evidence; nothing is outstanding.'
    let synthesizerCalls = 0
    const agent: ScriptAgent = async (_prompt, options) => {
      if (roleOf(options.label) === 'planner') return { tasks: [task('a')] }
      if (roleOf(options.label) === 'worker') return execution()
      if (roleOf(options.label) === 'synthesizer') {
        synthesizerCalls += 1
        return { summary }
      }
      return verification(task('a'))
    }
    const routed = args({ roles: roles([], [], [], [{ model: 'writer' }]), synthesis: 'model' })
    const run = await runWorkflowScript(WORKFLOW_SCRIPT, routed, agent)
    expect(synthesizerCalls).toBe(1)
    expect(run.report.synthesis).toEqual({ mode: 'model', summary, review: 'check=pass verify=pass drafts=1' })
    expect(run.report.status).toBe('completed')
    expect(run.report.confirmed).toHaveLength(1)

    const broken: ScriptAgent = async (_prompt, options) => {
      if (roleOf(options.label) === 'synthesizer') throw new Error('503 Service Unavailable')
      if (roleOf(options.label) === 'planner') return { tasks: [task('a')] }
      if (roleOf(options.label) === 'worker') return execution()
      return verification(task('a'))
    }
    const failedSynthesis = await runWorkflowScript(WORKFLOW_SCRIPT, routed, broken)
    expect(failedSynthesis.report.status).toBe('completed')
    expect(failedSynthesis.report.synthesis.mode).toBe('model')
    expect(failedSynthesis.report.synthesis.error).toContain('every route')
    expect(failedSynthesis.report.synthesis.summary).toBeUndefined()
  })

  it('survives report validation with a routing ledger and rejects out-of-range chain indexes', async () => {
    const agent: ScriptAgent = async (_prompt, options) => {
      if (roleOf(options.label) === 'planner') return { tasks: [task('a')] }
      if (roleOf(options.label) === 'worker') return execution()
      return verification(task('a'))
    }
    const config = resolveConfig({ maxConcurrency: 2, maxTasks: 6, roles: { worker: [{ model: 'w1' }, { model: 'w2' }] } })
    const cap = maxTotalAgentsFor(1, 1, routeBudgetFor(config))
    const run = await runWorkflowScript(WORKFLOW_SCRIPT, args({ maxTotalAgents: cap, roles: roles([{ model: 'w1' }, { model: 'w2' }]) }), agent)
    expect(run.report.limits.maxTotalAgents).toBe(cap)
    const plain = redactDeep(JSON.parse(JSON.stringify(run.report))) as unknown
    const report = assertWorkflowReport(plain, 'Ship the verified result', config)
    expect(report.routing.worker).toEqual(['w1', 'w2'])
    const tampered = JSON.parse(JSON.stringify(run.report)) as { routes: { chainIndex: number }[] }
    tampered.routes[0]!.chainIndex = 9
    expect(() => assertWorkflowReport(tampered, 'Ship the verified result', config)).toThrow(/out-of-range chainIndex/)
  })
})

describe('route ledger record', () => {
  const routes = [
    { role: 'worker' as const, chainIndex: 0, route: 'p/first', attempt: 1, outcome: 'failed' as const, failureClass: 'rate-limit' as const, reason: 'key sk-abcdef0123456789abcdef was rejected' },
    { role: 'worker' as const, chainIndex: 1, route: 'p/second', attempt: 1, outcome: 'ok' as const },
  ]

  function readLedger(session: Session): { switches: { route: string; reason?: string }[] } | undefined {
    return session.ownEvents()
      .map(event => pluginRecordOf(event))
      .filter(record => record !== undefined && record.type === ROUTING_RECORD)
      .map(record => record!.data as { switches: { route: string; reason?: string }[] })
      .at(-1)
  }

  it('writes one redacted ledger record per run', () => {
    const session = createSession('sess-ledger' as never)
    recordRouting(session, { objective: 'ship it', routing: { planner: [], worker: ['p/first', 'p/second'], verifier: [], supervisor: [], synthesizer: [] }, synthesis: 'deterministic', routes })
    const ledger = readLedger(session)
    expect(ledger?.switches.map(switchEntry => switchEntry.route)).toEqual(['p/first', 'p/second'])
    expect(ledger?.switches[0]?.reason).not.toContain('sk-abcdef0123456789abcdef')
  })

  it('writes nothing when no route switched or failed', () => {
    const session = createSession('sess-quiet' as never)
    recordRouting(session, {
      objective: 'ship it',
      routing: { planner: [], worker: ['p/first'], verifier: [], supervisor: [], synthesizer: [] },
      synthesis: 'deterministic',
      routes: [{ role: 'worker', chainIndex: 0, route: 'p/first', attempt: 1, outcome: 'ok' }],
    })
    expect(readLedger(session)).toBeUndefined()
  })

  it('never throws when the session is missing or refuses the record', () => {
    expect(() => recordRouting(undefined, { objective: 'x', routing: { planner: [], worker: [], verifier: [], supervisor: [], synthesizer: [] }, synthesis: 'deterministic', routes })).not.toThrow()
    const broken = { id: 'broken', append: () => { throw new Error('read-only') } } as unknown as Session
    expect(() => recordRouting(broken, { objective: 'x', routing: { planner: [], worker: [], verifier: [], supervisor: [], synthesizer: [] }, synthesis: 'deterministic', routes })).not.toThrow()
  })
})
