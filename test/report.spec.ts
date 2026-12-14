import { describe, expect, it } from 'vitest'
import { FIXED_TIMEOUT_MS, resolveConfig } from '../src/config.js'
import { machineLedger } from '../src/delivery/index.js'
import { assertWorkflowReport, failureReport, renderReport, shippedSummaryDraft } from '../src/report.js'
import { maxTotalAgentsFor, routeBudgetFor } from '../src/script.js'

const config = resolveConfig({ maxConcurrency: 2, maxTasks: 6 })
const OBJECTIVE = 'Ship the verified result'

interface ReportTask {
  id: string
  criteria: string[]
  status?: 'verified' | 'failed'
  passed?: boolean
  evidence?: string
  /** Task objective; defaults to `Do <id>`. A fallback plan carries the request objective. */
  objective?: string
  verification?: Record<string, unknown> | null
  execution?: Record<string, unknown> | null
}

function executionResult(): Record<string, unknown> {
  return {
    summary: 'done',
    status: 'completed',
    deliverables: [{ description: 'file', locator: 'file:///tmp/out' }],
    evidence: [{ claim: 'implemented', source: 'src/index.ts' }],
    testsRun: [{ command: 'npm test', status: 'passed', detail: 'ok' }],
    filesChanged: ['src/index.ts'],
    uncertainties: [],
  }
}

function verificationResult(criteria: string[], overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    verdict: 'pass',
    criteria: criteria.map(criterion => ({ criterion, met: true, evidence: `verified ${criterion}` })),
    checkedEvidence: [{ kind: 'file', locator: 'file:///tmp/out', finding: 'observed' }],
    commandsRun: [{ command: 'npm test', status: 'passed', detail: 'ok' }],
    issues: [],
    confidence: 'high',
    ...overrides,
  }
}

function taskReport(spec: ReportTask): Record<string, unknown> {
  const passed = spec.passed ?? spec.status !== 'failed'
  return {
    id: spec.id,
    title: `Task ${spec.id}`,
    objective: spec.objective ?? `Do ${spec.id}`,
    expectedOutput: `Output ${spec.id}`,
    acceptanceCriteria: spec.criteria,
    context: '',
    constraints: [],
    status: spec.status ?? 'verified',
    attempts: [{
      attempt: 1,
      execution: spec.execution === undefined ? executionResult() : spec.execution,
      verification: spec.verification === undefined ? verificationResult(spec.criteria) : spec.verification,
      passed,
      error: passed ? '' : 'verification failed',
    }],
    error: passed ? '' : 'verification failed',
  }
}

function planTask(task: Record<string, unknown>): Record<string, unknown> {
  return {
    id: task.id,
    title: task.title,
    objective: task.objective,
    expectedOutput: task.expectedOutput,
    acceptanceCriteria: task.acceptanceCriteria,
    context: task.context,
    constraints: task.constraints,
  }
}

interface ReportSpec {
  tasks?: ReportTask[]
  status?: string
  planSource?: string
  planError?: string
  confirmed?: unknown[]
  incomplete?: unknown[]
  errors?: unknown[]
  maxTotalAgents?: number
  objective?: string
  /** t47: which chains the script reported it was given. */
  routing?: Record<string, string[]>
  /** t47: the deadline the run says it ran under (omitted = legacy result). */
  timeoutMs?: number
  /** t47: the child-call trail, so a switch can be rendered from a fixture. */
  routes?: unknown[]
}

function report(spec: ReportSpec = {}): Record<string, unknown> {
  const tasks = (spec.tasks ?? [{ id: 'a', criteria: ['a works'] }]).map(taskReport)
  const confirmed = spec.confirmed ?? tasks
    .filter(task => task.status === 'verified')
    .flatMap(task => (task.acceptanceCriteria as string[]).map(criterion => ({
      taskId: task.id,
      criterion,
      evidence: `verified ${criterion}`,
    })))
  const incomplete = spec.incomplete ?? tasks
    .filter(task => task.status === 'failed')
    .map(task => ({ taskId: task.id, reason: 'verification failed' }))
  return {
    schemaVersion: 'dsh-workflow/v1',
    status: spec.status ?? 'completed',
    objective: spec.objective ?? OBJECTIVE,
    plan: {
      source: spec.planSource ?? 'caller',
      tasks: tasks.map(planTask),
      error: spec.planError ?? '',
    },
    tasks,
    confirmed,
    incomplete,
    errors: spec.errors ?? [],
    uncertainties: [],
    ...spec.routing === undefined ? {} : { routing: spec.routing },
    ...spec.routes === undefined ? {} : { routes: spec.routes },
    limits: {
      maxConcurrency: 2,
      maxRetries: 1,
      maxTasks: 6,
      maxTotalAgents: spec.maxTotalAgents ?? maxTotalAgentsFor(tasks.length, 1),
      ...spec.timeoutMs === undefined ? {} : { timeoutMs: spec.timeoutMs },
    },
  }
}

describe('workflow report semantic contract', () => {
  it('accepts the canonical report', () => {
    expect(assertWorkflowReport(report(), OBJECTIVE, config).status).toBe('completed')
  })

  it('carries the summary gate’s verdict into the report (Sec.3-3)', () => {
    // "汇总环节也要「检查 + 复核」": both gates already ran; the report now states
    // that they did, so a checked summary is distinguishable from a single-shot one.
    const withReview = { ...report(), synthesis: { mode: 'model', summary: 'ship it', review: 'check=pass verify=pass drafts=1' } }
    const accepted = assertWorkflowReport(withReview, OBJECTIVE, config)
    expect(accepted.synthesis.review).toBe('check=pass verify=pass drafts=1')
    // The machine string is untouched; the ledger adds which draft shipped, on the
    // same line, so a reader learns it without a second heading.
    expect(renderReport(accepted)).toContain('Summary review: check=pass verify=pass drafts=1 · final: draft 1')
    // Only a passing verdict names a shipped draft: the host uses this to mark the
    // panel row, so a rejected draft must read as "no final draft".
    expect(shippedSummaryDraft('check=pass verify=pass drafts=2')).toBe(2)
    expect(shippedSummaryDraft('check=fail verify=pass drafts=3')).toBeUndefined()
    expect(shippedSummaryDraft('check=pass verify=fail drafts=3')).toBeUndefined()
    expect(shippedSummaryDraft('drafts=3')).toBeUndefined()
    expect(shippedSummaryDraft(undefined)).toBeUndefined()
    // A rejected draft keeps its reason and its stage verdict in one line, and the ledger
    // adds the same reading the host takes off it: which stage stopped the run and why.
    const rejected = { ...report({ status: 'completed' }), synthesis: { mode: 'model', summary: 'ship it', review: 'check=fail verify=pass drafts=3 reason=cites "x", which the report lacks' } }
    expect(renderReport(assertWorkflowReport(rejected, OBJECTIVE, config)))
      .toContain('Summary review: check=fail verify=pass drafts=3 reason=cites "x", which the report lacks · rejected: draft 3 (check: cites "x", which the report lacks)')
    expect(renderReport(assertWorkflowReport(rejected, OBJECTIVE, config))).not.toContain('final: draft')
    // The verify stage reads the same way, and a marker without a reason states no
    // outcome at all — so the ledger line stays exactly what it was.
    const verifyRejected = { ...report(), synthesis: { mode: 'model', summary: 'ship it', review: 'check=pass verify=fail drafts=2 reason=the answer omits incomplete task b' } }
    expect(renderReport(assertWorkflowReport(verifyRejected, OBJECTIVE, config)))
      .toContain('· rejected: draft 2 (verify: the answer omits incomplete task b)')
    const bare = { ...report(), synthesis: { mode: 'model', summary: 'ship it', review: 'check=fail verify=pass drafts=3' } }
    expect(renderReport(assertWorkflowReport(bare, OBJECTIVE, config)))
      .toContain('Summary review: check=fail verify=pass drafts=3')
    expect(renderReport(assertWorkflowReport(bare, OBJECTIVE, config))).not.toContain('rejected:')
    // A reason longer than the rendered review's own bound still reaches the suffix: the
    // suffix reads the parsed reason, not the cut string.
    const longReason = 'cites ' + 'something '.repeat(60) + 'tail-marker'
    const bounded = { ...report(), synthesis: { mode: 'model', summary: 'ship it', review: `check=fail verify=pass drafts=2 reason=${longReason}` } }
    const boundedLine = renderReport(assertWorkflowReport(bounded, OBJECTIVE, config))
      .split('\n').find(line => line.startsWith('Summary review:')) ?? ''
    expect(boundedLine).toContain('· rejected: draft 2 (check: cites')
    // The review string itself is not length-capped by the schema: a longer marker is a
    // longer marker, not an invalid report.
    expect(assertWorkflowReport(bounded, OBJECTIVE, config).synthesis.review).toContain('tail-marker')
    // A non-string is refused, like every other report field.
    expect(() => assertWorkflowReport(
      { ...report(), synthesis: { mode: 'model', review: 7 } } as never, OBJECTIVE, config,
    )).toThrow(/synthesis.review/)
  })

  it('rejects a verified task with no acceptance criteria', () => {
    expect(() => assertWorkflowReport(report({ tasks: [{ id: 'a', criteria: [] }] }), OBJECTIVE, config))
      .toThrow(/has no acceptance criteria/)
  })

  it('rejects an attempt payload outside the closed execution union', () => {
    const bad = report()
    ;(bad.tasks as Record<string, unknown>[])[0]!.attempts = [{
      attempt: 1,
      execution: { ...executionResult(), status: 'done' },
      verification: verificationResult(['a works']),
      passed: true,
      error: '',
    }]
    expect(() => assertWorkflowReport(bad, OBJECTIVE, config))
      .toThrow(/attempts\[0\]\.execution\.status must be one of completed\/partial\/failed/)
  })

  it('rejects a verification verdict outside the closed union', () => {
    const bad = report()
    ;(bad.tasks as Record<string, unknown>[])[0]!.attempts = [{
      attempt: 1,
      execution: executionResult(),
      verification: verificationResult(['a works'], { verdict: 'maybe' }),
      passed: true,
      error: '',
    }]
    expect(() => assertWorkflowReport(bad, OBJECTIVE, config))
      .toThrow(/attempts\[0\]\.verification\.verdict must be one of pass\/fail/)
  })

  it('rejects unknown confidence and command statuses', () => {
    const badConfidence = report()
    ;(badConfidence.tasks as Record<string, unknown>[])[0]!.attempts = [{
      attempt: 1,
      execution: executionResult(),
      verification: verificationResult(['a works'], { confidence: 'certain' }),
      passed: true,
      error: '',
    }]
    expect(() => assertWorkflowReport(badConfidence, OBJECTIVE, config)).toThrow(/confidence must be one of high\/medium\/low/)

    const badCommand = report()
    ;(badCommand.tasks as Record<string, unknown>[])[0]!.attempts = [{
      attempt: 1,
      execution: { ...executionResult(), testsRun: [{ command: 'npm test', status: 'skipped', detail: '' }] },
      verification: verificationResult(['a works']),
      passed: true,
      error: '',
    }]
    expect(() => assertWorkflowReport(badCommand, OBJECTIVE, config))
      .toThrow(/testsRun\[0\]\.status must be one of passed\/failed\/not_run/)
  })

  it('accepts the script normalization fallbacks for every closed union', () => {
    // `partial`, `not_run` and `low` are legal normalization *values*, not a legal
    // pass: an executor that reports partial can only produce a failed task.
    const value = report({ status: 'failed', tasks: [{ id: 'a', criteria: ['a works'], status: 'failed' }] })
    ;(value.tasks as Record<string, unknown>[])[0]!.attempts = [{
      attempt: 1,
      execution: {
        ...executionResult(),
        status: 'partial',
        testsRun: [{ command: 'npm test', status: 'not_run', detail: '' }],
      },
      verification: verificationResult(['a works'], {
        confidence: 'low',
        commandsRun: [{ command: 'npm test', status: 'not_run', detail: '' }],
      }),
      passed: false,
      error: 'executor reported partial',
    }]
    expect(assertWorkflowReport(value, OBJECTIVE, config).status).toBe('failed')
  })

  it('rejects a passed attempt whose executor reported partial', () => {
    const value = report()
    ;(value.tasks as Record<string, unknown>[])[0]!.attempts = [{
      attempt: 1,
      execution: { ...executionResult(), status: 'partial' },
      verification: verificationResult(['a works']),
      passed: true,
      error: '',
    }]
    expect(() => assertWorkflowReport(value, OBJECTIVE, config))
      .toThrow(/passed attempt whose executor reported partial/)
  })

  it('rejects a passed attempt whose verifier verdict is fail', () => {
    const value = report()
    ;(value.tasks as Record<string, unknown>[])[0]!.attempts = [{
      attempt: 1,
      execution: executionResult(),
      verification: verificationResult(['a works'], { verdict: 'fail' }),
      passed: true,
      error: '',
    }]
    expect(() => assertWorkflowReport(value, OBJECTIVE, config))
      .toThrow(/passed attempt whose verifier verdict is fail/)
  })

  it('rejects a passed attempt with no checked evidence', () => {
    const value = report()
    ;(value.tasks as Record<string, unknown>[])[0]!.attempts = [{
      attempt: 1,
      execution: executionResult(),
      verification: verificationResult(['a works'], { checkedEvidence: [] }),
      passed: true,
      error: '',
    }]
    expect(() => assertWorkflowReport(value, OBJECTIVE, config))
      .toThrow(/passed attempt whose verifier returned no checked evidence/)
  })

  it('rejects a verified change task whose execution left no artifact at all', () => {
    const value = report({ tasks: [{ id: 'a', criteria: ['the file exists'] }] })
    for (const task of [value.tasks, (value.plan as { tasks: Record<string, unknown>[] }).tasks]) {
      ;(task as Record<string, unknown>[])[0]!.expectedOutput = 'Write the file'
    }
    ;(value.tasks as Record<string, unknown>[])[0]!.attempts = [{
      attempt: 1,
      execution: {
        summary: 'done',
        status: 'completed',
        deliverables: [],
        evidence: [],
        testsRun: [],
        filesChanged: [],
        uncertainties: [],
      },
      verification: verificationResult(['the file exists']),
      passed: true,
      error: '',
    }]
    expect(() => assertWorkflowReport(value, OBJECTIVE, config))
      .toThrow(/verified without any execution artifact/)
  })

  it('accepts a summary-only answer task when the verifier checked it', () => {
    const value = report({ tasks: [{ id: 'a', criteria: ['the answer is correct'] }] })
    ;(value.tasks as Record<string, unknown>[])[0]!.attempts = [{
      attempt: 1,
      execution: {
        summary: 'The answer is 42',
        status: 'completed',
        deliverables: [],
        evidence: [],
        testsRun: [],
        filesChanged: [],
        uncertainties: [],
      },
      verification: verificationResult(['the answer is correct']),
      passed: true,
      error: '',
    }]
    ;(value as Record<string, unknown>).objective = 'What is the answer to life?'
    expect(assertWorkflowReport(value, 'What is the answer to life?', config).status).toBe('completed')
  })

  it('rejects a change task whose only "artifact" is a not_run command', () => {
    const value = report({ tasks: [{ id: 'a', criteria: ['the file exists'] }] })
    for (const task of [value.tasks, (value.plan as { tasks: Record<string, unknown>[] }).tasks]) {
      ;(task as Record<string, unknown>[])[0]!.expectedOutput = 'Write the file'
    }
    ;(value.tasks as Record<string, unknown>[])[0]!.attempts = [{
      attempt: 1,
      execution: {
        summary: 'done',
        status: 'completed',
        deliverables: [],
        evidence: [],
        testsRun: [{ command: 'echo ok', status: 'not_run', detail: '' }],
        filesChanged: [],
        uncertainties: [],
      },
      verification: verificationResult(['the file exists']),
      passed: true,
      error: '',
    }]
    expect(() => assertWorkflowReport(value, OBJECTIVE, config))
      .toThrow(/verified without any execution artifact/)
  })

  it('rejects passed attempts whose checked evidence entries are all empty', () => {
    const value = report()
    ;(value.tasks as Record<string, unknown>[])[0]!.attempts = [{
      attempt: 1,
      execution: executionResult(),
      verification: verificationResult(['a works'], {
        checkedEvidence: [{ kind: '', locator: '', finding: '' }],
      }),
      passed: true,
      error: '',
    }]
    expect(() => assertWorkflowReport(value, OBJECTIVE, config))
      .toThrow(/checked evidence entries must have non-empty kind, locator and finding/)
  })

  it('accepts a summary-only answer for a Chinese factual question', () => {
    const value = report({ tasks: [{ id: 'a', criteria: ['the answer is correct'] }] })
    for (const task of [value.tasks, (value.plan as { tasks: Record<string, unknown>[] }).tasks]) {
      ;(task as Record<string, unknown>[])[0]!.expectedOutput = '回答 42'
    }
    ;(value.tasks as Record<string, unknown>[])[0]!.attempts = [{
      attempt: 1,
      execution: {
        summary: '42',
        status: 'completed',
        deliverables: [],
        evidence: [],
        testsRun: [],
        filesChanged: [],
        uncertainties: [],
      },
      verification: verificationResult(['the answer is correct']),
      passed: true,
      error: '',
    }]
    ;(value as Record<string, unknown>).objective = '42 是多少'
    expect(assertWorkflowReport(value, '42 是多少', config).status).toBe('completed')
  })

  it('rejects a summary-only answer when the root objective asks for a change', () => {
    // A-01 target drift: the planner softens "write the file / run the tests"
    // into "explain the attempt". The task text has no change keyword and no
    // writesPaths, but the original objective still forbids the summary-only
    // exemption.
    const value = report({ tasks: [{ id: 'a', criteria: ['the attempt is explained'] }] })
    for (const task of [value.tasks, (value.plan as { tasks: Record<string, unknown>[] }).tasks]) {
      ;(task as Record<string, unknown>[])[0]!.expectedOutput = 'Explain the attempt'
    }
    ;(value.tasks as Record<string, unknown>[])[0]!.attempts = [{
      attempt: 1,
      execution: {
        summary: 'The write was blocked by the environment',
        status: 'completed',
        deliverables: [],
        evidence: [],
        testsRun: [],
        filesChanged: [],
        uncertainties: [],
      },
      verification: verificationResult(['the attempt is explained']),
      passed: true,
      error: '',
    }]
    ;(value as Record<string, unknown>).objective = 'Write the file /tmp/out.txt and run the tests'
    expect(() => assertWorkflowReport(value, 'Write the file /tmp/out.txt and run the tests', config))
      .toThrow(/verified without any execution artifact/)
  })

  it('rejects summary-only when the Chinese root objective asks for a change', () => {
    const value = report({ tasks: [{ id: 'a', criteria: ['说明这次尝试'] }] })
    for (const task of [value.tasks, (value.plan as { tasks: Record<string, unknown>[] }).tasks]) {
      ;(task as Record<string, unknown>[])[0]!.expectedOutput = '解释这次尝试'
    }
    ;(value.tasks as Record<string, unknown>[])[0]!.attempts = [{
      attempt: 1,
      execution: {
        summary: '写入被环境阻止',
        status: 'completed',
        deliverables: [],
        evidence: [],
        testsRun: [],
        filesChanged: [],
        uncertainties: [],
      },
      verification: verificationResult(['说明这次尝试']),
      passed: true,
      error: '',
    }]
    ;(value as Record<string, unknown>).objective = '写文件 /tmp/out.txt 并运行测试'
    expect(() => assertWorkflowReport(value, '写文件 /tmp/out.txt 并运行测试', config))
      .toThrow(/verified without any execution artifact/)
  })

  it('does not grant the answer-only exemption to an ambiguous objective', () => {
    const value = report({ tasks: [{ id: 'a', criteria: ['a works'] }] })
    ;(value.tasks as Record<string, unknown>[])[0]!.attempts = [{
      attempt: 1,
      execution: {
        summary: 'done',
        status: 'completed',
        deliverables: [],
        evidence: [],
        testsRun: [],
        filesChanged: [],
        uncertainties: [],
      },
      verification: verificationResult(['a works']),
      passed: true,
      error: '',
    }]
    expect(() => assertWorkflowReport(value, 'Ship the verified result', config))
      .toThrow(/verified without any execution artifact/)
  })

  it('rejects a passed attempt whose checked evidence is missing kind', () => {
    const value = report()
    ;(value.tasks as Record<string, unknown>[])[0]!.attempts = [{
      attempt: 1,
      execution: executionResult(),
      verification: verificationResult(['a works'], {
        checkedEvidence: [{ kind: ' ', locator: 'file:///tmp/report', finding: 'observed' }],
      }),
      passed: true,
      error: '',
    }]
    expect(() => assertWorkflowReport(value, OBJECTIVE, config))
      .toThrow(/must have non-empty kind, locator and finding/)
  })

  it('rejects a passed attempt whose checked evidence is missing locator', () => {
    const value = report()
    ;(value.tasks as Record<string, unknown>[])[0]!.attempts = [{
      attempt: 1,
      execution: executionResult(),
      verification: verificationResult(['a works'], {
        checkedEvidence: [{ kind: 'file', locator: '', finding: 'observed' }],
      }),
      passed: true,
      error: '',
    }]
    expect(() => assertWorkflowReport(value, OBJECTIVE, config))
      .toThrow(/must have non-empty kind, locator and finding/)
  })

  it('rejects a passed attempt whose checked evidence is missing finding', () => {
    const value = report()
    ;(value.tasks as Record<string, unknown>[])[0]!.attempts = [{
      attempt: 1,
      execution: executionResult(),
      verification: verificationResult(['a works'], {
        checkedEvidence: [{ kind: 'file', locator: 'file:///tmp/report', finding: '' }],
      }),
      passed: true,
      error: '',
    }]
    expect(() => assertWorkflowReport(value, OBJECTIVE, config))
      .toThrow(/must have non-empty kind, locator and finding/)
  })

  it('rejects completed when a task result is failed', () => {
    const value = report({ status: 'completed', tasks: [{ id: 'a', criteria: ['a works'], status: 'failed' }] })
    expect(() => assertWorkflowReport(value, OBJECTIVE, config))
      .toThrow(/completed requires every task to be verified/)
  })

  it('rejects confirmed evidence no verifier produced', () => {
    const fabricated = report({
      confirmed: [{ taskId: 'a', criterion: 'a works', evidence: 'TRUST_ME_NOTHING_WAS_CHECKED' }],
    })
    expect(() => assertWorkflowReport(fabricated, OBJECTIVE, config))
      .toThrow(/is not supported by that task's last attempt verification/)
  })

  it('rejects confirmed evidence whose criterion was never marked met', () => {
    const unmet = report()
    ;(unmet.tasks as Record<string, unknown>[])[0]!.attempts = [{
      attempt: 1,
      execution: executionResult(),
      verification: verificationResult(['a works'], {
        criteria: [{ criterion: 'a works', met: false, evidence: 'verified a works' }],
      }),
      passed: true,
      error: '',
    }]
    expect(() => assertWorkflowReport(unmet, OBJECTIVE, config))
      .toThrow(/passed attempt whose criterion "a works" is not met exactly once with evidence/)
  })

  it('rejects confirmed evidence for an unknown task', () => {
    const orphan = report({
      status: 'partial',
      tasks: [{ id: 'a', criteria: ['a works'] }, { id: 'b', criteria: ['b works'], status: 'failed' }],
      confirmed: [
        { taskId: 'a', criterion: 'a works', evidence: 'verified a works' },
        { taskId: 'ghost', criterion: 'a works', evidence: 'verified a works' },
      ],
    })
    expect(() => assertWorkflowReport(orphan, OBJECTIVE, config)).toThrow(/references unknown task ghost/)
  })

  it('rejects confirmed evidence attached to a failed task in a partial report', () => {
    const value = report({
      status: 'partial',
      tasks: [
        { id: 'a', criteria: ['a works'] },
        { id: 'b', criteria: ['b works'], status: 'failed' },
      ],
      confirmed: [
        { taskId: 'a', criterion: 'a works', evidence: 'verified a works' },
        // The failed task's last verifier payload still says this criterion was met.
        // That must not promote its evidence into the confirmed ledger.
        { taskId: 'b', criterion: 'b works', evidence: 'verified b works' },
      ],
    })
    expect(() => assertWorkflowReport(value, OBJECTIVE, config))
      .toThrow(/confirmed evidence references failed task b/)
  })

  it('matches confirmed evidence against a formatting-different verifier criterion', () => {
    // The verifier may copy a criterion with different spacing/case/punctuation;
    // the report keeps the task's own text, so the cross-check must normalize.
    const value = report()
    ;(value.tasks as Record<string, unknown>[])[0]!.attempts = [{
      attempt: 1,
      execution: executionResult(),
      verification: verificationResult(['  A Works.  '], {
        criteria: [{ criterion: '  A Works.  ', met: true, evidence: 'verified a works' }],
      }),
      passed: true,
      error: '',
    }]
    expect(assertWorkflowReport(value, OBJECTIVE, config).confirmed).toEqual([
      { taskId: 'a', criterion: 'a works', evidence: 'verified a works' },
    ])
  })

  it('rejects more tasks than maxTasks', () => {
    const tasks = Array.from({ length: 7 }, (_, index) => ({ id: `t${index}`, criteria: [`t${index} works`] }))
    expect(() => assertWorkflowReport(report({ tasks }), OBJECTIVE, config)).toThrow(/has 7 tasks but maxTasks is 6/)
  })

  it('rejects duplicate task ids', () => {
    const duplicated = report()
    const tasks = duplicated.tasks as Record<string, unknown>[]
    const planTasks = (duplicated.plan as { tasks: Record<string, unknown>[] }).tasks
    tasks.push({ ...tasks[0]! })
    planTasks.push({ ...planTasks[0]! })
    ;(duplicated.confirmed as unknown[]).splice(1, 1)
    ;(duplicated.limits as { maxTotalAgents: number }).maxTotalAgents = maxTotalAgentsFor(2, 1)
    expect(() => assertWorkflowReport(duplicated, OBJECTIVE, config)).toThrow(/duplicate task id "a"/)
  })

  it('rejects limits.maxTotalAgents outside the request builder window', () => {
    expect(() => assertWorkflowReport(report({ maxTotalAgents: 0 }), OBJECTIVE, config))
      .toThrow(/outside the allowed range/)
    expect(() => assertWorkflowReport(report({ maxTotalAgents: 99 }), OBJECTIVE, config))
      .toThrow(/outside the allowed range/)
    const atMinimum = report({ maxTotalAgents: maxTotalAgentsFor(1, 1, routeBudgetFor(config)) })
    const atMaximum = report({ maxTotalAgents: maxTotalAgentsFor(6, 1, routeBudgetFor(config)) })
    expect(assertWorkflowReport(atMinimum, OBJECTIVE, config).limits.maxTotalAgents).toBe(maxTotalAgentsFor(1, 1, routeBudgetFor(config)))
    expect(assertWorkflowReport(atMaximum, OBJECTIVE, config).limits.maxTotalAgents).toBe(maxTotalAgentsFor(6, 1, routeBudgetFor(config)))
  })

  it('rejects a partial report that does not account for its failed task', () => {
    const missing = report({
      status: 'partial',
      tasks: [{ id: 'a', criteria: ['a works'] }, { id: 'b', criteria: ['b works'], status: 'failed' }],
      incomplete: [],
    })
    expect(() => assertWorkflowReport(missing, OBJECTIVE, config))
      .toThrow(/task b failed but is not reported exactly once in incomplete/)
  })

  it('rejects a partial report whose failure reason is blank', () => {
    const blank = report({
      status: 'partial',
      tasks: [{ id: 'a', criteria: ['a works'] }, { id: 'b', criteria: ['b works'], status: 'failed' }],
      incomplete: [{ taskId: 'b', reason: '   ' }],
    })
    expect(() => assertWorkflowReport(blank, OBJECTIVE, config))
      .toThrow(/not reported exactly once in incomplete with a non-empty reason/)
  })

  it('rejects a partial report that lists the same failed task twice', () => {
    const twice = report({
      status: 'partial',
      tasks: [{ id: 'a', criteria: ['a works'] }, { id: 'b', criteria: ['b works'], status: 'failed' }],
      incomplete: [{ taskId: 'b', reason: 'first' }, { taskId: 'b', reason: 'second' }],
    })
    expect(() => assertWorkflowReport(twice, OBJECTIVE, config))
      .toThrow(/not reported exactly once in incomplete/)
  })

  it('still accepts a verified fallback plan as partial with no failed task', () => {
    // A degraded fallback plan whose single task verified is a legitimate
    // partial: its provenance is plan.error, not an incomplete entry.
    // A fallback plan is the request objective split up, so its one task carries
    // the whole objective here.
    const fallback = report({
      status: 'partial',
      planSource: 'fallback',
      planError: 'planner failed: unavailable',
      tasks: [{ id: 'a', criteria: ['a works'], objective: OBJECTIVE }],
      incomplete: [],
      errors: [{ phase: 'Plan', message: 'planner failed: unavailable' }],
    })
    const validated = assertWorkflowReport(fallback, OBJECTIVE, config)
    expect(validated.status).toBe('partial')
    expect(validated.incomplete).toEqual([])
  })

  it('rejects a fallback plan whose tasks do not carry the request objective', () => {
    // A fallback plan is not free-form: it is the objective, segmented. A report
    // that calls itself a fallback while carrying unrelated task text is invalid.
    const fallback = report({
      status: 'partial',
      planSource: 'fallback',
      planError: 'planner failed: unavailable',
      incomplete: [],
      errors: [{ phase: 'Plan', message: 'planner failed: unavailable' }],
    })
    expect(() => assertWorkflowReport(fallback, OBJECTIVE, config))
      .toThrow(/is not segment 1 of the request objective/)
  })
})

/* ------------------------------------------------------------------ t47 -- */
/**
 * The t46 acceptance round left two report observations unfixed: `Model routes:`
 * appeared only for some runs (so "no chain configured" and "the line is missing"
 * looked identical), and the deadline the run actually ran under never left the
 * process (`timeoutMs` was not in the report at all). Both are contract now.
 */
describe('t47: the report states its routes and its deadline', () => {
  // B plan: these ledger lines are opt-in (`showDiagnostics`), so every assertion
  // about them asks for the ledger explicitly; the default view is pinned below.
  const diag = { showDiagnostics: true }

  it('keeps the ledger out of the default view (B plan)', () => {
    const text = renderReport(assertWorkflowReport(report({ timeoutMs: FIXED_TIMEOUT_MS }), OBJECTIVE, config))
    expect(text).not.toContain('Model routes:')
    expect(text).not.toContain('Deadline:')
    // The reader-facing parts stay: they are the report, not the ledger.
    expect(text).toContain('DSH Workflow:')
    expect(text).toContain('Objective:')
  })

  it('prints Model routes with "inherit" when no chain was configured', () => {
    const text = renderReport(assertWorkflowReport(report(), OBJECTIVE, config), diag)
    expect(text).toContain('Model routes: planner=inherit; worker=inherit; verifier=inherit; supervisor=inherit; synthesizer=inherit')
  })

  it('prints the configured chains, in chain order, when they exist', () => {
    const text = renderReport(assertWorkflowReport(report({
      routing: {
        planner: ['bifrost-completions/wb/cn:no-such-model-probe', 'bifrost-completions/wb/cn:deepseek-v4.1-flash'],
        worker: ['bifrost-completions/wb/cn:deepseek-v4.1-flash'],
        verifier: [],
        supervisor: ['bifrost-completions/wb/cn:deepseek-v4.1-flash'],
        synthesizer: [],
      },
    }), OBJECTIVE, config), diag)
    expect(text).toContain('planner=bifrost-completions/wb/cn:no-such-model-probe → bifrost-completions/wb/cn:deepseek-v4.1-flash')
    expect(text).toContain('worker=bifrost-completions/wb/cn:deepseek-v4.1-flash')
    expect(text).toContain('supervisor=bifrost-completions/wb/cn:deepseek-v4.1-flash')
    expect(text).toContain('verifier=inherit')
  })

  it('carries the deadline the run actually ran under', () => {
    // Default 0 = unlimited: no deadline row is carried. An explicit deadline
    // still round-trips below (see timeout-config coverage).
    const accepted = assertWorkflowReport(report({ timeoutMs: FIXED_TIMEOUT_MS }), OBJECTIVE, config)
    expect(accepted.limits.timeoutMs).toBeUndefined()
    expect(renderReport(accepted, diag)).not.toContain('Deadline:')
  })

  it('carries an explicit deadline when the caller sets one', () => {
    const explicit = 3_600_000
    const explicitConfig = resolveConfig({ maxConcurrency: 2, maxTasks: 6, timeoutMs: explicit })
    const accepted = assertWorkflowReport(report({ timeoutMs: explicit }), OBJECTIVE, explicitConfig)
    expect(accepted.limits.timeoutMs).toBe(explicit)
    expect(renderReport(accepted, diag)).toContain(`Deadline: ${explicit} ms per run`)
  })

  it('rejects a result that ran under a different deadline than the plugin enforces', () => {
    expect(() => assertWorkflowReport(report({ timeoutMs: FIXED_TIMEOUT_MS + 1_000 }), OBJECTIVE, config))
      .toThrow(/deadline/)
  })

  it('names the configured chains in a failure report too, instead of all-empty', () => {
    const configured = resolveConfig({ roles: { worker: [{ provider: 'bifrost-completions', model: 'wb/cn:deepseek-v4.1-flash' }] } })
    const text = renderReport(failureReport(OBJECTIVE, configured, 'Timeout', 'the deadline fired'), diag)
    // A timeout report is still a report about this configuration: printing the
    // all-empty default made "no chain" and "chain unknown here" look the same (t46).
    expect(text).toContain('worker=bifrost-completions/wb/cn:deepseek-v4.1-flash')
    expect(text).toContain('planner=inherit')
    // Default 0 = unlimited carries no deadline row; an explicit deadline still renders.
    expect(text).not.toContain('Deadline:')
  })

  it('accepts a legacy result that does not mention a deadline', () => {
    const accepted = assertWorkflowReport(report(), OBJECTIVE, config)
    expect(accepted.limits.timeoutMs).toBeUndefined()
    expect(renderReport(accepted)).not.toContain('Deadline:')
  })
})

describe('t47: a route switch is visible in the report', () => {
  // B plan: switch/overflow lines belong to the opt-in ledger, so ask for it.
  const diag = { showDiagnostics: true }
  // t46 wrote a deliberately broken first worker route and saw no `Route switches:`
  // line. The reason is not the renderer: a model the provider does not enumerate
  // is rejected at load (`validateRoutes`), so that configuration never ran. The
  // line itself had no test until now, which is why nobody could tell.
  it('renders the failed attempt that caused the switch', () => {
    // The trail is checked against the configured chain, so the fixture needs a
    // two-route worker chain — which is also what makes the switch reachable.
    const twoRoutes = resolveConfig({
      maxConcurrency: 2,
      maxTasks: 6,
      roles: {
        worker: [
          { provider: 'bifrost-completions', model: 'wb/cn:deepseek-v4.1-flash' },
          { provider: 'bifrost-completions', model: 'wb/cn:deepseek-v4-pro' },
        ],
      },
    })
    const text = renderReport(assertWorkflowReport(report({
      maxTotalAgents: maxTotalAgentsFor(1, 1, routeBudgetFor(twoRoutes)),
      routing: {
        planner: [],
        worker: ['bifrost-completions/wb/cn:deepseek-v4.1-flash', 'bifrost-completions/wb/cn:deepseek-v4-pro'],
        verifier: [],
        synthesizer: [],
      },
      routes: [{
        role: 'worker',
        chainIndex: 0,
        route: 'bifrost-completions/wb/cn:deepseek-v4.1-flash',
        attempt: 1,
        outcome: 'failed',
        failureClass: 'rate-limit',
        reason: '429 Too Many Requests',
      }, {
        role: 'worker',
        chainIndex: 1,
        route: 'bifrost-completions/wb/cn:deepseek-v4-pro',
        attempt: 1,
        outcome: 'ok',
      }],
    }), OBJECTIVE, twoRoutes), diag)
    expect(text).toContain('Route switches:')
    expect(text).toContain('- worker attempt 1 via bifrost-completions/wb/cn:deepseek-v4.1-flash: rate-limit — 429 Too Many Requests')
  })

  it('says nothing about switches when every call succeeded', () => {
    const text = renderReport(assertWorkflowReport(report({
      routes: [{
        role: 'worker',
        chainIndex: 0,
        route: 'bifrost-completions/wb/cn:deepseek-v4.1-flash',
        attempt: 1,
        outcome: 'ok',
      }],
    }), OBJECTIVE, config), diag)
    expect(text).not.toContain('Route switches:')
  })

  it('marks truncated confirmed/incomplete rows in both dialects instead of dropping them silently (round 44)', () => {
    // 13 confirmed + 13 incomplete rows: both renderers show the first 12 and
    // one `+1 more` marker line, and the 13th detail row stays hidden in both.
    const spec = report({
      tasks: [
        { id: 'ok', criteria: ['ok works'] },
        { id: 'bad', criteria: ['bad works'], status: 'failed' },
      ],
      status: 'partial',
    })
    const accepted = assertWorkflowReport(spec, OBJECTIVE, config)
    const confirmed = Array.from({ length: 13 }, (_, index) => ({
      taskId: 'ok',
      criterion: `criterion ${index}`,
      evidence: 'verified ok works',
    }))
    const incomplete = Array.from({ length: 13 }, (_, index) => ({
      taskId: 'bad',
      reason: `reason ${index}`,
    }))
    const long = { ...accepted, confirmed, incomplete }
    for (const text of [renderReport(long), machineLedger(long)]) {
      expect(text).toContain('criterion 11')
      expect(text).toContain('reason 11')
      expect(text).toContain('- … +1 more (see the canonical structured result)')
      expect(text).not.toContain('criterion 12')
      expect(text).not.toContain('reason 12')
    }
  })
})

describe('a failed row states a reason, or says it has none', () => {
  const failedTask = (error: unknown) => ({
    id: 'b', title: 'Task b', objective: 'Do b', expectedOutput: 'Output b',
    acceptanceCriteria: ['b works'], context: '', constraints: [],
    status: 'failed',
    attempts: [{
      attempt: 1,
      execution: executionResult(),
      verification: verificationResult(['b works'], {
        verdict: 'fail',
        criteria: [{ criterion: 'b works', met: false, evidence: 'nothing produced' }],
        checkedEvidence: [],
      }),
      passed: false,
      error,
    }],
    error,
  })

  function partialWith(error: unknown, incompleteReason: string) {
    const candidate = report({ status: 'partial', tasks: [{ id: 'a', criteria: ['a works'] }, { id: 'b', criteria: ['b works'], status: 'failed' }] })
    const tasks = candidate.tasks as Record<string, unknown>[]
    tasks[1] = { ...failedTask(error), status: 'failed' }
    candidate.incomplete = [{ taskId: 'b', reason: incompleteReason }]
    return assertWorkflowReport(candidate, OBJECTIVE, config)
  }

  it('never quotes the plan expectation as the failure', () => {
    // `expectedOutput` is what the task was supposed to produce. Printing it under
    // `incomplete:` described a failure by quoting the thing it failed to do. The validator
    // refuses an empty incomplete reason, so the reachable shape is "no row error, a ledger
    // reason" — and the row must carry that reason, not the expectation.
    const text = renderReport(partialWith('', 'verification failed'), { lang: 'en' })
    expect(text).not.toContain('incomplete: Output b')
    expect(text).toContain('  incomplete: verification failed')
  })

  it('says it has no reason rather than borrowing one, when nothing recorded any', () => {
    // Not reachable through the validator (a failed task needs a non-empty incomplete
    // reason), but `renderReport` is callable on a hand-built report and must not print a
    // plan claim in that case either.
    const candidate = partialWith('', 'verification failed')
    const text = renderReport({ ...candidate, incomplete: [] }, { lang: 'en' })
    expect(text).toContain('  incomplete: (no failure reason recorded)')
    expect(text).not.toContain('incomplete: Output b')
  })

  it('shows the ledger reason when the row itself carries none', () => {
    // One question, one answer: the row must not say "nothing recorded" while the
    // Incomplete list below states the reason.
    const text = renderReport(partialWith('', 'the verifier found no evidence'), { lang: 'en' })
    expect(text).toContain('  incomplete: the verifier found no evidence')
    expect(text).not.toContain('no failure reason recorded')
  })

  it('prefers the row’s own error when it has one', () => {
    const text = renderReport(partialWith('the worker timed out', 'verification failed'), { lang: 'en' })
    expect(text).toContain('  incomplete: the worker timed out')
  })
})

describe('the last lines of a report state only what is there', () => {
  it('says a blank summary is blank instead of heading an empty line', () => {
    const candidate = report()
    candidate.synthesis = { mode: 'model', summary: '   ' }
    const text = renderReport(assertWorkflowReport(candidate, OBJECTIVE, config), { lang: 'en' })
    expect(text).toContain('Final answer:\n(the synthesizer returned no text)')
  })

  it('quotes a real agent ceiling in a failure report', () => {
    // The audit trail said `maxTotalAgents=0`: a ceiling nobody set, on a run that never
    // planned. It comes from the same rule every other report uses now.
    const failed = failureReport(OBJECTIVE, config, 'planning', 'no usable plan')
    expect(failed.limits.maxTotalAgents).toBe(maxTotalAgentsFor(0, config.maxRetries))
    expect(failed.limits.maxTotalAgents).toBeGreaterThan(0)
    const text = renderReport(failed, { lang: 'en' })
    expect(text).not.toContain('Wave reason')
  })
})

describe('a count of one reads as one in the report too', () => {
  it('writes "1 task", not "1 task(s)", on the plan line', () => {
    // The first line of every report carried the hedge: "Plan: caller; 1 task(s)".
    const text = renderReport(assertWorkflowReport(report(), OBJECTIVE, config), { lang: 'en' })
    expect(text).toContain('1 task; 1 verified')
    expect(text).not.toContain('task(s)')
  })

  it('writes "1 finding" in the guard settlement', () => {
    const settled = renderReport(assertWorkflowReport(report(), OBJECTIVE, config), {
      lang: 'en',
      guard: { findings: 1, terminated: 0, by: 'caller' },
    })
    expect(settled).toContain('1 finding')
    expect(settled).not.toContain('finding(s)')
  })
})

describe('the guard line counts in words, not in a hedge', () => {
  it('says "1 finding", not "1 finding(s)"', () => {
    const one = renderReport(assertWorkflowReport(report(), OBJECTIVE, config), {
      lang: 'en',
      guard: { findings: 1, terminated: 0, by: 'caller' },
    })
    expect(one).toContain('Guard: 1 finding, no subagent was terminated')
    const two = renderReport(assertWorkflowReport(report(), OBJECTIVE, config), {
      lang: 'en',
      guard: { findings: 2, terminated: 2, by: 'deadline' },
    })
    expect(two).toContain('Guard: 2 findings, 2 subagents terminated')
    for (const text of [one, two]) expect(text).not.toMatch(/finding\(s\)|subagent\(s\)/)
  })
})
