import { afterEach, describe, expect, it } from 'vitest'
import { MaterializeError, createWorkflowEngine, materializeFromRealm } from '../src/workflow-engine.js'
import { resolveConfig } from '../src/config.js'
import { assertWorkflowReport } from '../src/report.js'
import { maxTotalAgentsFor, routeBudgetFor, WORKFLOW_SCRIPT } from '../src/script.js'
import type { NormalizedTask } from '../src/types.js'
import { createEngineHarness, type EngineHarness } from './engine-harness.js'

const harnesses: EngineHarness[] = []

function harness(answer: Parameters<typeof createEngineHarness>[0]): EngineHarness {
  const created = createEngineHarness(answer)
  harnesses.push(created)
  return created
}

afterEach(async () => {
  for (const created of harnesses.splice(0)) await created.dispose()
})

const OBJECT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: { summary: { type: 'string' } },
  required: ['summary'],
}

describe('engine start contract', () => {
  it('rejects invalid meta and a run cap above the engine ceiling before starting a child', () => {
    const host = {
      async startActivation(): Promise<never> {
        throw new Error('no child should start')
      },
    }
    const engine = createWorkflowEngine(host, { maxTotalAgents: 10 })
    let metaError: unknown
    try {
      engine.start({ script: 'return 1', meta: { name: '' }, parent: {} })
    } catch (error) {
      metaError = error
    }
    expect(metaError).toMatchObject({ code: 'META_INVALID' })
    let capError: unknown
    try {
      engine.start({
        script: 'return 1',
        meta: { name: 'cap', description: 'cap above the engine ceiling' },
        parent: {},
        maxTotalAgents: 11,
      })
    } catch (error) {
      capError = error
    }
    expect(capError).toMatchObject({ code: 'INVALID_ARGUMENT' })
  })
})

describe('agent() structured output contract', () => {
  it('returns the parsed JSON object to the script when a schema is passed', async () => {
    const engine = harness(call => ({
      structured: call.outputSchema === undefined ? undefined : { summary: 'structured answer' },
    }))
    const result = await engine.run(
      `const value = await agent('do the work', { schema: ${JSON.stringify(OBJECT_SCHEMA)}, label: 'worker' });
       return { value: value };`,
    )
    expect(result.stopReason).toBe('completed')
    expect(result.value).toEqual({ value: { summary: 'structured answer' } })
    expect(engine.children).toHaveLength(1)
    expect(engine.children[0]!.outputSchema).toEqual(OBJECT_SCHEMA)
    expect(engine.children[0]!.prompt).toContain('OUTPUT FORMAT')
    expect(engine.children[0]!.prompt).toContain(JSON.stringify(OBJECT_SCHEMA))
    expect(result.agentsStarted).toBe(1)
  })

  it('extracts a JSON object from prose and code fences in the final text', async () => {
    const engine = harness(() => ({
      output: [{ type: 'text', text: 'Here you go:\n```json\n{"summary":"fenced"}\n```\nThanks.' }],
    }))
    const result = await engine.run(
      `const value = await agent('do the work', { schema: ${JSON.stringify(OBJECT_SCHEMA)} });
       return { value: value };`,
    )
    expect(result.stopReason).toBe('completed')
    expect(result.value).toEqual({ value: { summary: 'fenced' } })
  })

  it('resolves null when the child returns no parseable JSON', async () => {
    const engine = harness(() => ({ output: [{ type: 'text', text: 'prose only' }] }))
    const result = await engine.run(
      `const value = await agent('do the work', { schema: ${JSON.stringify(OBJECT_SCHEMA)} });
       return { isNull: value === null, value: value };`,
    )
    expect(result.stopReason).toBe('completed')
    expect(result.value).toEqual({ isNull: true, value: null })
  })

  it('resolves null when the JSON does not satisfy the schema', async () => {
    const engine = harness(() => ({
      output: [{ type: 'text', text: JSON.stringify({ summary: 42, extra: true }) }],
    }))
    const result = await engine.run(
      `const value = await agent('do the work', { schema: ${JSON.stringify(OBJECT_SCHEMA)} });
       return { isNull: value === null, value: value };`,
    )
    expect(result.stopReason).toBe('completed')
    expect(result.value).toEqual({ isNull: true, value: null })
  })

  it('resolves null when the child did not complete', async () => {
    const engine = harness(() => ({
      structured: { summary: 'structured answer' },
      stopReason: 'error',
    }))
    const result = await engine.run(
      `const value = await agent('do the work', { schema: ${JSON.stringify(OBJECT_SCHEMA)} });
       return { isNull: value === null, value: value };`,
    )
    expect(result.stopReason).toBe('completed')
    expect(result.value).toEqual({ isNull: true, value: null })
  })

  it('returns concatenated text when no schema is passed', async () => {
    const engine = harness(() => ({
      output: [{ type: 'text', text: 'part one ' }, { type: 'text', text: 'part two' }],
    }))
    const result = await engine.run(`return { value: await agent('say something') };`)
    expect(result.stopReason).toBe('completed')
    expect(result.value).toEqual({ value: 'part one part two' })
    expect(engine.children[0]!.outputSchema).toBeUndefined()
    expect(engine.children[0]!.prompt).toBe('say something')
  })

  it('plumbs label, phase, provider and model into the child activation', async () => {
    const engine = harness(() => ({ structured: { summary: 'ok' } }))
    await engine.run(
      `phase('Execute');
       await agent('work', { schema: ${JSON.stringify(OBJECT_SCHEMA)}, label: 'labelled', provider: 'other', model: 'model-x' });
       return { done: true };`,
      { subagentProvider: 'contract-fake' },
    )
    expect(engine.children[0]!.provider).toBe('other')
    expect(engine.children[0]!.model).toBe('model-x')
    expect(engine.events).toContain('workflow/phase:Execute')
    expect(engine.events.some(event => event.startsWith('workflow/agent-start'))).toBe(true)
    expect(engine.events.some(event => event.startsWith('workflow/agent-end'))).toBe(true)
    expect(engine.events.some(event => event.startsWith('workflow/start'))).toBe(true)
    expect(engine.events.some(event => event.startsWith('workflow/end'))).toBe(true)
  })

  it('exposes the start request args as the script global and narrates log()', async () => {
    const engine = harness(() => ({ output: [{ type: 'text', text: 'x' }] }))
    const result = await engine.run(
      `log('objective is ' + args.objective);
       return { objective: args.objective, count: args.count };`,
      { args: { objective: 'from args', count: 3 } },
    )
    expect(result.value).toEqual({ objective: 'from args', count: 3 })
    expect(engine.events).toContain('workflow/log:objective is from args')
  })
})

describe('result materialization contract', () => {
  it('rejects a nested undefined value and names its path', () => {
    expect(() => materializeFromRealm({ a: undefined }, 'workflow result'))
      .toThrow(MaterializeError)
    expect(() => materializeFromRealm({ a: undefined }, 'workflow result'))
      .toThrow(/workflow result\.a: undefined is not JSON data/)
  })

  it('rejects sparse arrays', () => {
    const sparse: number[] = [1]
    sparse[3] = 4
    expect(() => materializeFromRealm(sparse, 'workflow result'))
      .toThrow(/sparse arrays are not JSON data/)
  })

  it('rejects non-finite numbers', () => {
    expect(() => materializeFromRealm({ n: Number.POSITIVE_INFINITY }, 'workflow result'))
      .toThrow(/non-finite numbers are not JSON data/)
    expect(() => materializeFromRealm({ n: Number.NaN }, 'workflow result'))
      .toThrow(/non-finite numbers are not JSON data/)
  })

  it('rejects circular references and exotic prototypes', () => {
    const circular: Record<string, unknown> = {}
    circular['self'] = circular
    expect(() => materializeFromRealm(circular, 'workflow result'))
      .toThrow(/circular references are not JSON data/)
    expect(() => materializeFromRealm(new Map(), 'workflow result'))
      .toThrow(/only plain objects and arrays are JSON data/)
  })

  it('does NOT reject negative zero — a report validator cannot rely on it', () => {
    const materialized = materializeFromRealm({ n: -0 }, 'workflow result') as { n: number }
    expect(Object.is(materialized.n, -0)).toBe(true)
    expect(JSON.stringify(materialized)).toBe('{"n":0}')
  })

  it('turns an unserializable return value into an engine error, not a partial report', async () => {
    const engine = harness(() => ({ output: [{ type: 'text', text: 'x' }] }))
    const result = await engine.run(`return { value: undefined };`)
    expect(result.stopReason).toBe('error')
    expect(result.value).toBeNull()
    expect(result.error).toContain('not plain JSON data')
  })
})

describe('fatal error propagation contract (current behaviour)', () => {
  it('aborts the whole run and drops earlier work when the agent cap trips', async () => {
    const engine = harness(() => ({ structured: { summary: 'ok' } }))
    const result = await engine.run(
      `const first = await agent('first', { schema: ${JSON.stringify(OBJECT_SCHEMA)} });
       let fatal = false;
       try {
         await agent('second', { schema: ${JSON.stringify(OBJECT_SCHEMA)} });
       } catch (error) {
         fatal = Boolean(error && error.fatal === true);
         if (fatal) throw error;
       }
       return { first: first, fatal: fatal };`,
      { maxTotalAgents: 1 },
    )
    expect(result.stopReason).toBe('error')
    expect(result.value).toBeNull()
    expect(result.error).toContain('total agent cap')
    expect(result.agentsStarted).toBe(1)
    expect(engine.children).toHaveLength(1)
  })

  it('rejects an unsupported agent() option as a fatal run error', async () => {
    const engine = harness(() => ({ output: [{ type: 'text', text: 'x' }] }))
    const result = await engine.run(`return { value: await agent('work', { effort: 'high' }) };`)
    expect(result.stopReason).toBe('error')
    expect(result.value).toBeNull()
    expect(result.error).toContain('effort')
  })

  it('rejects a schema outside the enforced JSON Schema subset', async () => {
    const engine = harness(() => ({ structured: { summary: 'ok' } }))
    const result = await engine.run(
      `return { value: await agent('work', { schema: { type: 'object', properties: { a: { type: 'string', minLength: 3 } } } }) };`,
    )
    expect(result.stopReason).toBe('error')
    expect(result.error).toContain('schema is outside the supported subset')
  })

  it('hands the script the fatal error code for AGENT_CAP, UNSUPPORTED_OPTION and UNSUPPORTED_SCHEMA', async () => {
    const engine = harness(() => ({
      structured: { summary: 'ok' },
      output: [{ type: 'text', text: 'ok' }],
    }))
    const capped = await engine.run(
      `await agent('first', { schema: ${JSON.stringify(OBJECT_SCHEMA)} });
       try {
         await agent('second', { schema: ${JSON.stringify(OBJECT_SCHEMA)} });
         return { code: 'none', fatal: false };
       } catch (error) {
         return { code: error.code, fatal: error.fatal };
       }`,
      { maxTotalAgents: 1 },
    )
    expect(capped.stopReason).toBe('completed')
    expect(capped.value).toEqual({ code: 'AGENT_CAP', fatal: true })
    const option = await engine.run(
      `try {
         await agent('work', { effort: 'high' });
         return { code: 'none', fatal: false };
       } catch (error) {
         return { code: error.code, fatal: error.fatal };
       }`,
    )
    expect(option.value).toEqual({ code: 'UNSUPPORTED_OPTION', fatal: true })
    const schema = await engine.run(
      `try {
         await agent('work', { schema: { type: 'object', properties: { a: { type: 'string', minLength: 3 } } } });
         return { code: 'none', fatal: false };
       } catch (error) {
         return { code: error.code, fatal: error.fatal };
       }`,
    )
    expect(schema.value).toEqual({ code: 'UNSUPPORTED_SCHEMA', fatal: true })
  })
})

describe('generated workflow script on the real engine', () => {
  function taskFromPrompt(prompt: string): NormalizedTask {
    const match = /TASK:\n(\{[\s\S]*?\})\n\n/.exec(prompt)
    if (match === null) throw new Error(`prompt has no task JSON: ${prompt.slice(0, 120)}`)
    return JSON.parse(match[1]!) as NormalizedTask
  }

  const executionResult = (summary: string) => ({
    summary,
    status: 'completed',
    deliverables: [{ description: 'output', locator: 'file:///tmp/out' }],
    evidence: [{ claim: 'implemented', source: 'src/index.ts' }],
    testsRun: [{ command: 'npm test', status: 'passed', detail: 'ok' }],
    filesChanged: [],
    uncertainties: [],
  })

  const verificationResult = (task: NormalizedTask, met = true) => ({
    verdict: met ? 'pass' : 'fail',
    criteria: task.acceptanceCriteria.map(criterion => ({
      criterion,
      met,
      evidence: met ? `checked ${criterion}` : '',
    })),
    checkedEvidence: [{ kind: 'file', locator: 'file:///tmp/out', finding: 'observed output' }],
    commandsRun: [{ command: 'npm test', status: 'passed', detail: 'ok' }],
    issues: met ? [] : ['criterion not met'],
    confidence: 'high',
  })

  function taskCap(): number {
    return maxTotalAgentsFor(1, 1, routeBudgetFor(resolveConfig({ maxConcurrency: 2, maxTasks: 6 })))
  }

  function runArgs(tasks: NormalizedTask[], overrides: Record<string, unknown> = {}) {
    return {
      objective: 'Ship the verified result',
      tasks,
      maxConcurrency: 2,
      maxRetries: 1,
      maxTasks: 6,
      childTimeoutMs: 7_200_000,
      ...overrides,
    }
  }

  const callerTask: NormalizedTask = {
    id: 'a',
    title: 'Task a',
    objective: 'Do a',
    expectedOutput: 'Output a',
    acceptanceCriteria: ['a works'],
    context: '',
    constraints: [],
    writesPaths: null,
  }

  it('plans, executes, verifies and reports through the real engine', async () => {
    const engine = harness(call => {
      if (call.prompt.includes('You are the execution agent')) {
        return { structured: executionResult('worker done') }
      }
      return { structured: verificationResult(taskFromPrompt(call.prompt)) }
    })
    const args = { ...runArgs([callerTask]), maxTotalAgents: taskCap() }
    const result = await engine.run(WORKFLOW_SCRIPT, { args })
    expect(result.stopReason).toBe('completed')
    const validated = assertWorkflowReport(result.value, 'Ship the verified result', resolveConfig({ maxConcurrency: 2, maxTasks: 6 }))
    expect(validated.status).toBe('completed')
    expect(validated.tasks[0]!.status).toBe('verified')
    expect(validated.confirmed).toEqual([{ taskId: 'a', criterion: 'a works', evidence: 'checked a works' }])
    expect(engine.children).toHaveLength(2)
  })

  it('retries once on a failing verification and reports partial on the real engine', async () => {
    const engine = harness(call => {
      if (call.prompt.includes('You are the execution agent')) {
        return { structured: executionResult('worker done') }
      }
      return { structured: verificationResult(taskFromPrompt(call.prompt), false) }
    })
    const args = { ...runArgs([callerTask]), maxTotalAgents: taskCap() }
    const result = await engine.run(WORKFLOW_SCRIPT, { args })
    expect(result.stopReason).toBe('completed')
    const validated = assertWorkflowReport(result.value, 'Ship the verified result', resolveConfig({ maxConcurrency: 2, maxTasks: 6 }))
    expect(validated.status).toBe('failed')
    expect(validated.tasks[0]!.attempts).toHaveLength(2)
    expect(validated.incomplete).toEqual([{
      taskId: 'a',
      reason: expect.stringContaining('verifier verdict was fail'),
      category: 'quality',
    }])
    expect(engine.children).toHaveLength(4)
  })
})
