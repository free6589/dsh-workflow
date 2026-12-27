import * as vm from 'node:vm'
import { describe, expect, it } from 'vitest'
import { resolveConfig } from '../src/config.js'
import { GUARDIAN_LIMITS, guardianChildBudgetMs } from '../src/guardian.js'
import { assertWorkflowReport } from '../src/report.js'
import { buildWorkflowRequest, WORKFLOW_SCRIPT } from '../src/script.js'
import {
  CHILD_TIMEOUT_MAX_MS,
  COMMAND_TIMEOUT_SECONDS,
  DEFAULT_CHILD_TIMEOUT_MS,
  GUARDIAN_ADJUDICATION_MS,
  GUARDIAN_MAX_WAITS,
  GUARDIAN_WAIT_MS,
  childTimeoutReason,
  guardianDecision,
  guardianWaitMs,
  budgetLabel,
  parseGuardianVerdict,
  resolveChildTimeoutMs,
  timeoutTierAt,
} from '../src/timeout.js'
import { execution, task, verification } from './fixtures.js'
import { roleOf, runWorkflowScript, settledWithin, taskFromPrompt, type ScriptAgent } from './helpers.js'

function hungChild(): Promise<never> {
  return new Promise<never>((_, reject) => {
    const timer = setTimeout(() => reject(new Error('hung-child backstop: the test ended without settling me')), 30_000)
    if (typeof timer === 'object' && timer !== null && typeof (timer as { unref?: unknown }).unref === 'function') {
      (timer as unknown as { unref(): void }).unref()
    }
  })
}


const OBJECTIVE = 'Ship the cooperative timeout'

function config() {
  return resolveConfig({ maxConcurrency: 2, maxTasks: 4 })
}

function oneSecondBudget(): { args: Record<string, unknown>, config: ReturnType<typeof config> } {
  const resolved = resolveConfig({ maxConcurrency: 2, maxTasks: 4, childTimeoutMs: 1_000 })
  const request = buildWorkflowRequest(OBJECTIVE, [task('a')], resolved)
  return { args: request.args, config: resolved }
}

function args(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const request = buildWorkflowRequest(OBJECTIVE, [task('a')], config())
  return { ...request.args, ...overrides }
}

function argsFor(timeoutMs: number, overrides: Record<string, unknown> = {}): { args: Record<string, unknown>, config: ReturnType<typeof config> } {
  const resolved = resolveConfig({ maxConcurrency: 2, maxTasks: 4, timeoutMs })
  const request = buildWorkflowRequest(OBJECTIVE, [task('a')], resolved)
  return { args: { ...request.args, ...overrides }, config: resolved }
}

describe('timeout tiers', () => {
  it('names the cheapest tier that has been exceeded', () => {
    const budget = { commandMs: 120_000, taskMs: 600_000, runMs: 3_600_000 }
    expect(timeoutTierAt(0, budget)).toBeUndefined()
    expect(timeoutTierAt(119_999, budget)).toBeUndefined()
    expect(timeoutTierAt(120_000, budget)).toBe('command')
    expect(timeoutTierAt(599_999, budget)).toBe('command')
    expect(timeoutTierAt(600_000, budget)).toBe('task')
    expect(timeoutTierAt(3_600_000, budget)).toBe('task')
    expect(timeoutTierAt(30_000, { commandMs: 120_000, taskMs: 600_000, runMs: 10_000 })).toBe('run')
  })

  it('ignores a value that is not a positive finite number', () => {
    const budget = { commandMs: 120_000, taskMs: 600_000 }
    expect(timeoutTierAt(Number.NaN, budget)).toBeUndefined()
    expect(timeoutTierAt(-1, budget)).toBeUndefined()
  })

  it('clamps a caller value into the range the script enforces', () => {
    expect(resolveChildTimeoutMs(undefined)).toBe(DEFAULT_CHILD_TIMEOUT_MS)
    expect(resolveChildTimeoutMs('')).toBe(DEFAULT_CHILD_TIMEOUT_MS)
    expect(resolveChildTimeoutMs(0)).toBe(DEFAULT_CHILD_TIMEOUT_MS)
    expect(resolveChildTimeoutMs(-5)).toBe(DEFAULT_CHILD_TIMEOUT_MS)
    expect(resolveChildTimeoutMs(1)).toBe(1_000)
    expect(resolveChildTimeoutMs('120000')).toBe(120_000)
    expect(resolveChildTimeoutMs(CHILD_TIMEOUT_MAX_MS * 4)).toBe(CHILD_TIMEOUT_MAX_MS)
  })

  it('says which call overran and what to do next', () => {
    const reason = childTimeoutReason('worker', DEFAULT_CHILD_TIMEOUT_MS)
    expect(reason).toContain('worker')
    expect(reason).toContain('120-minute')
    expect(reason).toContain('retry')
  })

  it('names a short budget in seconds instead of rounding it up to a minute', () => {
    expect(budgetLabel(30_000)).toBe('30-second')
    expect(budgetLabel(1_000)).toBe('1-second')
    expect(budgetLabel(60_000)).toBe('1-minute')
    expect(budgetLabel(7_200_000)).toBe('120-minute')
    expect(childTimeoutReason('worker', 30_000)).toContain('30-second child budget')
  })

  it('reads a verdict that arrived as JSON text, as text words, or not at all', () => {
    expect(parseGuardianVerdict('{"verdict":"wait","reason":"building"}')).toBe('wait')
    expect(parseGuardianVerdict('{"verdict":"rescue"}')).toBe('rescue')
    expect(parseGuardianVerdict('wait (still building)')).toBe('wait')
    expect(parseGuardianVerdict('wait, no need to kill it')).toBe('wait')
    expect(parseGuardianVerdict('{"verdict":"extend"}')).toBeUndefined()
    expect(parseGuardianVerdict('{"reason":"building"}')).toBeUndefined()
  })

  it('keeps the command tier at two minutes', () => {
    expect(COMMAND_TIMEOUT_SECONDS).toBe(120)
  })

  it('keeps the 120-minute base budget when no adjudicator is configured', () => {
    expect(GUARDIAN_LIMITS.childTimeoutCapMs).toBe(DEFAULT_CHILD_TIMEOUT_MS)
    expect(guardianChildBudgetMs(7_200_000)).toBe(DEFAULT_CHILD_TIMEOUT_MS)
    expect(guardianChildBudgetMs(30_000)).toBe(30_000)
    expect(guardianChildBudgetMs(0)).toBe(0)
  })

  it('covers the script wait window when a guardian route is configured', () => {
    const adjudicationWindow = GUARDIAN_MAX_WAITS * GUARDIAN_ADJUDICATION_MS
    const waitExtension = GUARDIAN_MAX_WAITS * GUARDIAN_WAIT_MS
    const scriptWindow = DEFAULT_CHILD_TIMEOUT_MS + waitExtension + adjudicationWindow
    const hostGrace = GUARDIAN_LIMITS.checkIntervalMs
    expect(adjudicationWindow).toBe(120_000)
    expect(scriptWindow).toBe(7_920_000)
    expect(guardianChildBudgetMs(30_000_000, DEFAULT_CHILD_TIMEOUT_MS)).toBe(scriptWindow + hostGrace)
    expect(guardianChildBudgetMs(30_000_000, undefined)).toBe(DEFAULT_CHILD_TIMEOUT_MS)
    expect(guardianChildBudgetMs(30_000_000)).toBe(DEFAULT_CHILD_TIMEOUT_MS)
    expect(guardianChildBudgetMs(30_000, DEFAULT_CHILD_TIMEOUT_MS)).toBe(30_000)
    expect(guardianChildBudgetMs(1_000_000, DEFAULT_CHILD_TIMEOUT_MS)).toBe(1_000_000)
    expect(guardianChildBudgetMs(0, DEFAULT_CHILD_TIMEOUT_MS)).toBe(0)
  })
})

describe('Q8 guardian adjudication: the pure wait/kill rules', () => {
  it('parses a verdict from every shape the child may answer in', () => {
    expect(parseGuardianVerdict({ verdict: 'wait' })).toBe('wait')
    expect(parseGuardianVerdict({ verdict: 'kill', reason: 'wedged' })).toBe('kill')
    expect(parseGuardianVerdict({ verdict: 'rescue', reason: 'lost', guidance: 'go on' })).toBe('rescue')
    expect(parseGuardianVerdict({ reply: 'WAIT' })).toBe('wait')
    expect(parseGuardianVerdict({ reply: 'RESCUE' })).toBe('rescue')
    expect(parseGuardianVerdict('kill')).toBe('kill')
    expect(parseGuardianVerdict('rescue')).toBe('rescue')
    expect(parseGuardianVerdict({ verdict: 'extend' })).toBeUndefined()
    expect(parseGuardianVerdict({})).toBeUndefined()
    expect(parseGuardianVerdict(null)).toBeUndefined()
    expect(parseGuardianVerdict('maybe')).toBeUndefined()
  })

  it('grants the wait slice under rule B: never past the run deadline', () => {
    expect(GUARDIAN_WAIT_MS).toBe(300_000)
    expect(guardianWaitMs(600_000)).toBe(300_000)
    expect(guardianWaitMs(120_000)).toBe(120_000)
    expect(guardianWaitMs(0)).toBe(0)
    expect(guardianWaitMs(-5)).toBe(0)
    expect(guardianWaitMs(Number.NaN)).toBe(0)
    expect(guardianWaitMs(Number.POSITIVE_INFINITY)).toBe(GUARDIAN_WAIT_MS)
  })

  it('decides wait or kill from the verdict, the wait count and the deadline', () => {
    expect(GUARDIAN_MAX_WAITS).toBe(2)
    expect(guardianDecision('wait', 0, 600_000)).toBe('wait')
    expect(guardianDecision('wait', 1, 300_000)).toBe('wait')
    expect(guardianDecision('wait', 2, 600_000)).toBe('kill')
    expect(guardianDecision('wait', 0, 0)).toBe('kill')
    expect(guardianDecision('kill', 0, 600_000)).toBe('kill')
    expect(guardianDecision(undefined, 0, 600_000)).toBe('kill')
    expect(guardianDecision('rescue', 0, 600_000)).toBe('wait')
    expect(guardianDecision('rescue', 1, 300_000)).toBe('wait')
    expect(guardianDecision('rescue', 2, 600_000)).toBe('kill')
    expect(guardianDecision('rescue', 0, 0)).toBe('kill')
  })

  it('parses the same verdicts in the generated script as in the host copy', () => {
    const body = /function parseGuardianVerdict\(value\) \{[\s\S]*?\n\}/u.exec(WORKFLOW_SCRIPT)
    expect(body).not.toBeNull()
    const scripted = new Function(`${body![0]}\nreturn parseGuardianVerdict`)() as (value: unknown) => string | null
    const cases: unknown[] = [
      { verdict: 'wait' }, { verdict: 'kill', reason: 'wedged' }, { verdict: 'rescue' },
      { reply: 'WAIT' }, 'kill', '{"verdict":"wait"}', '{"verdict":"rescue"}',
      'wait (still building)', 'wait, no need to kill it', '{"verdict":"extend"}', 'maybe', null, 42,
    ]
    for (const value of cases) {
      expect(scripted(value), JSON.stringify(value)).toBe(parseGuardianVerdict(value) ?? null)
    }
  })

  it('mirrors the wait rules in the generated script', () => {
    expect(WORKFLOW_SCRIPT).toContain('function guardianWaitMs(verdict, waits, remainingMs)')
    expect(WORKFLOW_SCRIPT).toContain('function parseGuardianVerdict(value)')
    expect(WORKFLOW_SCRIPT).toContain('function adjudicateStall(guard, waits, remainingMs, done)')
    expect(GUARDIAN_ADJUDICATION_MS).toBe(60_000)
  })
})

describe('the timer the engine realm really has', () => {
  it('races on Atomics.waitAsync where no setTimeout exists', async () => {
    const bare = vm.createContext({})
    expect(vm.runInContext('typeof setTimeout', bare)).toBe('undefined')
    expect(vm.runInContext('typeof setInterval', bare)).toBe('undefined')
    expect(vm.runInContext('typeof Atomics.waitAsync', bare)).toBe('function')
    expect(vm.runInContext('typeof SharedArrayBuffer', bare)).toBe('function')
    const outcome = await settledWithin(
      vm.runInContext(`(async () => {
      const cell = new Int32Array(new SharedArrayBuffer(4))
      const ticket = Atomics.waitAsync(cell, 0, 0, 20)
      return ticket.async ? await ticket.value : ticket.value
    })()`, bare),
      15_000,
      'the bare-realm Atomics wait',
    ) as string
    expect(outcome).toBe('timed-out')
  })
})

describe('the generated script enforces the child budget', () => {
  it('carries the race, the default bound and the two-minute command rule', () => {
    expect(WORKFLOW_SCRIPT).toContain('function raceChildCall(promise, guard)')
    expect(WORKFLOW_SCRIPT).toContain("const hasHostTimer = typeof setTimeout === 'function'")
    expect(WORKFLOW_SCRIPT).toContain('Atomics.waitAsync(sleepCell, 0, 0, delay)')
    expect(WORKFLOW_SCRIPT).toContain('const canRaceCalls = hasHostTimer || sleepCell !== null;')
    expect(WORKFLOW_SCRIPT).toContain('})(args ? args.childTimeoutMs : undefined);')
    expect(WORKFLOW_SCRIPT).toContain("return 7200000;")
    expect(WORKFLOW_SCRIPT).toContain('Math.min(7200000, Math.max(1000, Math.floor(parsed)));')
    expect(WORKFLOW_SCRIPT).toContain('CHILD_TIMEOUT:')
    expect(WORKFLOW_SCRIPT.match(/timeout 120/g)?.length ?? 0).toBeGreaterThanOrEqual(4)
  })

  it('mirrors the guardian adjudication constants from src/timeout.ts', () => {
    expect(WORKFLOW_SCRIPT).toContain('const GUARDIAN_WAIT_MS = 300000;')
    expect(WORKFLOW_SCRIPT).toContain('const GUARDIAN_MAX_WAITS = 2;')
    expect(WORKFLOW_SCRIPT).toContain('const GUARDIAN_ADJUDICATION_MS = 60000;')
    expect(WORKFLOW_SCRIPT).toContain('const runStartedAtMs = nowMs();')
    expect(WORKFLOW_SCRIPT).toContain('runStartedAtMs + runDeadlineMs')
    expect(WORKFLOW_SCRIPT).toContain('task-declared write paths')
    expect(WORKFLOW_SCRIPT).toContain('rescue')
    expect(WORKFLOW_SCRIPT).toContain('guardian rescue seq=')
  })

  it('settles a hung call as a timeout and retries the task instead of failing the run', async () => {
    let workerCalls = 0
    const agent: ScriptAgent = async (prompt, options) => {
      const role = roleOf(options.label)
      const taskValue = taskFromPrompt(prompt)
      if (role === 'worker') {
        workerCalls += 1
        if (workerCalls === 1) {
          return await hungChild()
        }
        return execution(`did ${taskValue.id}`)
      }
      return verification(taskValue as never)
    }
    const { args: runArgs, config: runConfig } = oneSecondBudget()
    const run = await runWorkflowScript(
      WORKFLOW_SCRIPT,
      { ...runArgs },
      agent,
      { setTimeout, clearTimeout },
    )
    expect(workerCalls).toBe(2)
    const first = run.report.tasks[0]?.attempts[0]
    expect(first?.failure?.class).toBe('timeout')
    expect(first?.failure?.reason).toContain('child budget')
    expect(run.report.status).toBe('completed')
    expect(() => assertWorkflowReport(run.report, OBJECTIVE, runConfig)).not.toThrow()
  }, 20_000)

  it('extends a stalled call once the guardian says wait, and the child still wins', async () => {
    let guardianCalls = 0
    let workerCalls = 0
    const agent: ScriptAgent = async (prompt, options) => {
      if (options.label === 'guardian adjudication') {
        guardianCalls += 1
        return { verdict: 'wait', reason: 'large edit still plausible' }
      }
      const taskValue = taskFromPrompt(prompt)
      if (roleOf(options.label) === 'worker') {
        workerCalls += 1
        if (workerCalls === 1) {
          await new Promise(resolve => setTimeout(resolve, 2_500))
          return execution('did a late')
        }
        return execution(`did ${taskValue.id}`)
      }
      return verification(taskValue as never)
    }
    const deadline = 30_000
    const { args: _runArgs, config: _runConfig } = argsFor(deadline, { guardianModel: { model: 'guardian-x' } })
    const budgeted = resolveConfig({ maxConcurrency: 2, maxTasks: 4, timeoutMs: deadline, childTimeoutMs: 1_000, roles: { worker: [{ model: 'guardian-x' }] } } as never)
    const budgetedRequest = buildWorkflowRequest(OBJECTIVE, [task('a')], budgeted)
    const budgetedArgs = { ...budgetedRequest.args, guardianModel: { model: 'guardian-x' } }
    const run = await runWorkflowScript(WORKFLOW_SCRIPT, budgetedArgs, agent)
    expect(guardianCalls).toBe(1)
    expect(run.report.status).toBe('completed')
    expect(run.report.tasks[0]?.attempts).toHaveLength(1)
    expect(() => assertWorkflowReport(run.report, OBJECTIVE, budgeted)).not.toThrow()
  }, 20_000)

  it('kills the stalled call when the guardian says kill, and the task still retries', async () => {
    let guardianCalls = 0
    let workerCalls = 0
    const agent: ScriptAgent = async (prompt, options) => {
      if (options.label === 'guardian adjudication') {
        guardianCalls += 1
        return { verdict: 'kill', reason: 'no reason to expect progress' }
      }
      const taskValue = taskFromPrompt(prompt)
      if (roleOf(options.label) === 'worker') {
        workerCalls += 1
        if (workerCalls === 1) return await hungChild()
        return execution(`did ${taskValue.id}`)
      }
      return verification(taskValue as never)
    }
    const deadline = 30_000
    const budgeted = resolveConfig({ maxConcurrency: 2, maxTasks: 4, timeoutMs: deadline, childTimeoutMs: 1_000, roles: { worker: [{ model: 'guardian-x' }] } } as never)
    const budgetedRequest = buildWorkflowRequest(OBJECTIVE, [task('a')], budgeted)
    const budgetedArgs = { ...budgetedRequest.args, guardianModel: { model: 'guardian-x' } }
    const run = await runWorkflowScript(WORKFLOW_SCRIPT, budgetedArgs, agent)
    expect(guardianCalls).toBe(1)
    expect(workerCalls).toBe(2)
    expect(run.report.status).toBe('completed')
    expect(run.report.tasks[0]?.attempts[0]?.failure?.class).toBe('timeout')
    expect(() => assertWorkflowReport(run.report, OBJECTIVE, budgeted)).not.toThrow()
  }, 20_000)

  it('stops granting waits at the run deadline without asking the guardian again (rule B)', async () => {    let guardianCalls = 0
    let workerCalls = 0
    const agent: ScriptAgent = async (prompt, options) => {
      if (options.label === 'guardian adjudication') {
        guardianCalls += 1
        return { verdict: 'wait' }
      }
      const taskValue = taskFromPrompt(prompt)
      if (roleOf(options.label) === 'worker') {
        workerCalls += 1
        if (workerCalls === 1) return await hungChild()
        return execution(`did ${taskValue.id}`)
      }
      return verification(taskValue as never)
    }
    const deadline = 3_000
    const budgeted = resolveConfig({ maxConcurrency: 2, maxTasks: 4, timeoutMs: deadline, childTimeoutMs: 1_000, roles: { worker: [{ model: 'guardian-x' }] } } as never)
    const budgetedRequest = buildWorkflowRequest(OBJECTIVE, [task('a')], budgeted)
    const budgetedArgs = { ...budgetedRequest.args, guardianModel: { model: 'guardian-x' } }
    const run = await runWorkflowScript(WORKFLOW_SCRIPT, budgetedArgs, agent, { setTimeout, clearTimeout })
    expect(guardianCalls).toBe(1)
    expect(workerCalls).toBe(2)
    expect(run.report.status).toBe('completed')
    expect(() => assertWorkflowReport(run.report, OBJECTIVE, budgeted)).not.toThrow()
  }, 20_000)

  it('broadcasts a rescue line when the guardian says rescue, and grants the slice', async () => {
    let guardianCalls = 0
    let workerCalls = 0
    const agent: ScriptAgent = async (prompt, options) => {
      if (options.label === 'guardian adjudication') {
        guardianCalls += 1
        return { verdict: 'rescue', reason: 'waiting on input', guidance: 'stop waiting, continue with what you have' }
      }
      const taskValue = taskFromPrompt(prompt)
      if (roleOf(options.label) === 'worker') {
        workerCalls += 1
        if (workerCalls === 1) {
          await new Promise(resolve => setTimeout(resolve, 2_500))
          return execution('did a late')
        }
        return execution(`did ${taskValue.id}`)
      }
      return verification(taskValue as never)
    }
    const deadline = 30_000
    const budgeted = resolveConfig({ maxConcurrency: 2, maxTasks: 4, timeoutMs: deadline, childTimeoutMs: 1_000, roles: { worker: [{ model: 'guardian-x' }] } } as never)
    const budgetedRequest = buildWorkflowRequest(OBJECTIVE, [task('a')], budgeted)
    const budgetedArgs = { ...budgetedRequest.args, guardianModel: { model: 'guardian-x' } }
    const run = await runWorkflowScript(WORKFLOW_SCRIPT, budgetedArgs, agent)
    expect(guardianCalls).toBe(1)
    const rescueLine = run.events.find(event => event.startsWith('log:guardian rescue'))
    expect(rescueLine).toContain('guidance=stop waiting, continue with what you have')
    expect(run.report.status).toBe('completed')
    expect(run.report.tasks[0]?.attempts).toHaveLength(1)
    expect(() => assertWorkflowReport(run.report, OBJECTIVE, budgeted)).not.toThrow()
  }, 20_000)

  it('fails a stalled call straight to retry when no guardian is configured', async () => {
    let workerCalls = 0
    const agent: ScriptAgent = async (prompt, options) => {
      const taskValue = taskFromPrompt(prompt)
      if (roleOf(options.label) === 'worker') {
        workerCalls += 1
        if (workerCalls === 1) return await hungChild()
        return execution(`did ${taskValue.id}`)
      }
      return verification(taskValue as never)
    }
    const { args: runArgs, config: runConfig } = oneSecondBudget()
    const run = await runWorkflowScript(
      WORKFLOW_SCRIPT,
      { ...runArgs },
      agent,
    )
    expect(workerCalls).toBe(2)
    expect(run.report.tasks[0]?.attempts[0]?.failure?.class).toBe('timeout')
    expect(run.report.tasks[0]?.attempts[0]?.failure?.reason).toContain('child budget')
    expect(run.report.status).toBe('completed')
    expect(() => assertWorkflowReport(run.report, OBJECTIVE, runConfig)).not.toThrow()
  }, 20_000)

  it('leaves a responsive call alone in the realm with no host timer', async () => {
    const run = await runWorkflowScript(WORKFLOW_SCRIPT, args(), async (prompt, options) => {
      const role = roleOf(options.label)
      const taskValue = taskFromPrompt(prompt)
      return role === 'worker' ? execution('done') : verification(taskValue as never)
    })
    expect(run.report.status).toBe('completed')
    expect(run.report.tasks[0]?.attempts[0]?.failure).toBeUndefined()
  })

  it('settles a hung call within budget in a realm with no timer at all', async () => {
    expect(WORKFLOW_SCRIPT).toContain('const hasHostTimer = ')
    expect(WORKFLOW_SCRIPT).toContain("if (typeof Atomics.waitAsync !== 'function') return null;")
    const noTimerScript = WORKFLOW_SCRIPT
      .replace('const hasHostTimer = ', 'const hasHostTimer = false && ')
      .replace(
        "if (typeof Atomics.waitAsync !== 'function') return null;",
        'return null;',
      )
    expect(noTimerScript).toContain('const canRaceCalls = hasHostTimer || sleepCell !== null;')
    let workerCalls = 0
    const agent: ScriptAgent = async (prompt, options) => {
      const taskValue = taskFromPrompt(prompt)
      if (roleOf(options.label) === 'worker') {
        workerCalls += 1
        if (workerCalls === 1) return await hungChild()
        return execution(`did ${taskValue.id}`)
      }
      return verification(taskValue as never)
    }
    const { args: runArgs, config: runConfig } = oneSecondBudget()
    const startedAt = Date.now()
    const run = await settledWithin(
      runWorkflowScript(noTimerScript, { ...runArgs }, agent),
      15_000,
      'the no-timer fallback run',
    )
    const elapsed = Date.now() - startedAt
    expect(workerCalls).toBe(2)
    expect(run.report.tasks[0]?.attempts[0]?.failure?.class).toBe('timeout')
    expect(run.report.tasks[0]?.attempts[0]?.failure?.reason).toContain('child budget')
    expect(run.report.status).toBe('completed')
    expect(elapsed).toBeLessThan(15_000)
    expect(() => assertWorkflowReport(run.report, OBJECTIVE, runConfig)).not.toThrow()
  }, 20_000)
})
