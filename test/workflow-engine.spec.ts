import { describe, expect, it } from 'vitest'
import {
  MaterializeError,
  WorkflowError,
  createWorkflowEngine,
  materializeFromRealm,
  validateWorkflowMeta,
} from '../src/workflow-engine.js'
import type {
  WorkflowActivation,
  WorkflowActivationResult,
  WorkflowActivationSpec,
  WorkflowEngineHost,
  WorkflowEngineOptions,
  WorkflowMeta,
  WorkflowRun,
  WorkflowStartRequest,
} from '../src/workflow-engine.js'

interface RecordedEvent {
  name: string
  args: unknown[]
}

interface HostOptions {
  answer?: (spec: WorkflowActivationSpec, index: number) => WorkflowActivationResult
  startError?: unknown
  disposeError?: unknown
  childId?: string
  onStart?: (spec: WorkflowActivationSpec, index: number) => void
}

interface FakeActivation {
  readonly spec: WorkflowActivationSpec
  readonly result: Promise<WorkflowActivationResult>
  resolve(result: WorkflowActivationResult): void
  reject(error: unknown): void
  disposed: number
}

interface FakeHost {
  host: WorkflowEngineHost
  events: RecordedEvent[]
  warnings: string[]
  specs: WorkflowActivationSpec[]
  activations: FakeActivation[]
}

function createHost(options: HostOptions = {}): FakeHost {
  const events: RecordedEvent[] = []
  const warnings: string[] = []
  const specs: WorkflowActivationSpec[] = []
  const activations: FakeActivation[] = []
  const host: WorkflowEngineHost = {
    emit(name, ...args) {
      events.push({ name, args })
    },
    logger: {
      warn(message) {
        warnings.push(message)
      },
    },
    startActivation(spec) {
      if (options.startError !== undefined) return Promise.reject(options.startError)
      const index = specs.length
      specs.push(spec)
      let resolveResult: (result: WorkflowActivationResult) => void = () => {}
      let rejectResult: (error: unknown) => void = () => {}
      const result = new Promise<WorkflowActivationResult>((resolve, reject) => {
        resolveResult = resolve
        rejectResult = reject
      })
      const activation: FakeActivation = {
        spec,
        result,
        resolve: resolveResult,
        reject: rejectResult,
        disposed: 0,
      }
      const activationValue: WorkflowActivation = {
        childId: options.childId ?? `child-${index + 1}`,
        result,
        dispose: async () => {
          activation.disposed += 1
          if (options.disposeError !== undefined) throw options.disposeError
        },
      }
      activations.push(activation)
      options.onStart?.(spec, index)
      if (options.answer !== undefined) resolveResult(options.answer(spec, index))
      return Promise.resolve(activationValue)
    },
  }
  return { host, events, warnings, specs, activations }
}

function textHost(parts: readonly string[], stopReason = 'completed'): FakeHost {
  return createHost({
    answer: () => ({
      output: parts.map(part => ({ type: 'text', text: part })),
      stopReason,
    }),
  })
}

function eventNames(fake: FakeHost): string[] {
  return fake.events.map(event => event.name)
}

function eventsNamed(fake: FakeHost, name: string): RecordedEvent[] {
  return fake.events.filter(event => event.name === name)
}

function errorCode(action: () => unknown): string | undefined {
  try {
    action()
    return undefined
  } catch (error) {
    return error instanceof WorkflowError ? error.code : `not-workflow-error:${String(error)}`
  }
}

async function waitUntil(check: () => boolean, label: string): Promise<void> {
  const deadline = Date.now() + 2000
  while (!check()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${label}`)
    await new Promise(resolve => setTimeout(resolve, 1))
  }
}

const META: WorkflowMeta = {
  name: 'demo',
  description: 'demo workflow',
  phases: [{ title: 'Run', detail: 'run everything' }],
}

function startRun(
  fake: FakeHost,
  script: string,
  requestOverrides: Partial<WorkflowStartRequest> = {},
  engineOptions: WorkflowEngineOptions = {},
): WorkflowRun {
  const engine = createWorkflowEngine(fake.host, engineOptions)
  return engine.start({ script, meta: META, parent: { id: 'parent-session' }, ...requestOverrides })
}

const SUMMARY_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: { summary: { type: 'string' } },
  required: ['summary'],
}

describe('start request validation', () => {
  it('validates meta and normalizes an omitted phases list', () => {
    expect(validateWorkflowMeta({ name: 'n', description: 'd', phases: [{ title: 'p', detail: 'x' }] })).toEqual({
      name: 'n',
      description: 'd',
      phases: [{ title: 'p', detail: 'x' }],
    })
    expect(validateWorkflowMeta({ name: 'n', description: 'd' })).toEqual({ name: 'n', description: 'd', phases: [] })
    expect(errorCode(() => validateWorkflowMeta(null))).toBe('META_INVALID')
    expect(errorCode(() => validateWorkflowMeta({ name: '', description: 'd', phases: [] }))).toBe('META_INVALID')
    expect(errorCode(() => validateWorkflowMeta({ name: 'n', description: 'd', extra: true }))).toBe('META_INVALID')
    expect(errorCode(() => validateWorkflowMeta({ name: 'n', description: 'd', phases: [{ title: 'p', extra: true }] }))).toBe('META_INVALID')
  })

  it('rejects invalid meta, unparsable scripts, and out-of-range caps without emitting', () => {
    const fake = createHost()
    const engine = createWorkflowEngine(fake.host, { maxTotalAgents: 2 })
    expect(errorCode(() => engine.start({ script: 'return 1', meta: { name: '', description: 'd', phases: [] }, parent: null }))).toBe('META_INVALID')
    expect(errorCode(() => engine.start({ script: 'return (', meta: META, parent: null }))).toBe('SCRIPT_PARSE')
    expect(errorCode(() => engine.start({ script: 'return 1', meta: META, parent: null, maxTotalAgents: 3 }))).toBe('INVALID_ARGUMENT')
    expect(errorCode(() => engine.start({ script: 'return 1', meta: META, parent: null, maxTotalAgents: 0 }))).toBe('INVALID_ARGUMENT')
    expect(errorCode(() => engine.start({ script: 'return 1', meta: META, parent: null, maxTotalAgents: 1.5 }))).toBe('INVALID_ARGUMENT')
    expect(fake.events).toHaveLength(0)
  })
})

describe('agent() execution', () => {
  it('runs a script, concatenates text output, and emits lifecycle payloads', async () => {
    const fake = textHost(['first ', 'second'])
    const run = startRun(fake, `const value = await agent('ask\\nmore'); return { value };`)
    expect(fake.events[0]!.name).toBe('workflow/start')
    const result = await run.result
    expect(result).toEqual({ value: { value: 'first second' }, stopReason: 'completed', agentsStarted: 1 })
    expect(eventNames(fake)).toEqual(['workflow/start', 'workflow/agent-start', 'workflow/agent-end', 'workflow/end'])
    const startInfo = fake.events[0]!.args[0] as { id: string; meta: WorkflowMeta }
    expect(startInfo.id).toBe(run.id)
    expect(startInfo.meta).toEqual(META)
    expect(fake.events[1]!.args[0]).toEqual(startInfo)
    expect(fake.events[1]!.args[1]).toEqual({ seq: 1, label: 'ask', childId: 'child-1' })
    expect(fake.events[2]!.args[1]).toEqual({ seq: 1, label: 'ask', childId: 'child-1', outcome: 'completed' })
    expect(fake.events[3]!.args[1]).toEqual({ stopReason: 'completed', agentsStarted: 1 })
    expect('error' in (fake.events[3]!.args[1] as Record<string, unknown>)).toBe(false)
    expect(fake.specs).toHaveLength(1)
    const spec = fake.specs[0]!
    expect(spec.provider).toBe('spawn')
    expect(spec.label).toBe('ask')
    expect(spec.prompt).toEqual([{ type: 'text', text: 'ask\nmore' }])
    expect(spec.parent).toEqual({ id: 'parent-session' })
    expect(spec.signal).toBeInstanceOf(AbortSignal)
    expect(spec.signal.aborted).toBe(false)
    expect(spec.delivery).toBe('caller')
    expect('agentOptions' in spec).toBe(false)
    expect(fake.activations[0]!.disposed).toBe(1)
    await run.dispose()
  })

  it('passes routing options, label, phase, and schema instruction into the activation', async () => {
    const fake = createHost({
      answer: () => ({ output: [{ type: 'text', text: '{"summary":"ok"}' }], stopReason: 'completed' }),
    })
    const script = `phase('Execute'); const value = await agent('do it', { label: 'L', provider: 'p', model: 'm', schema: ${JSON.stringify(SUMMARY_SCHEMA)} }); return value;`
    const run = startRun(fake, script, { subagentProvider: 'request-prov' }, { provider: 'engine-prov' })
    const result = await run.result
    expect(result).toEqual({ value: { summary: 'ok' }, stopReason: 'completed', agentsStarted: 1 })
    const spec = fake.specs[0]!
    expect(spec.provider).toBe('request-prov')
    expect(spec.label).toBe('L')
    expect(spec.agentOptions).toEqual({ provider: 'p', model: 'm' })
    const prompt = spec.prompt[0].text
    expect(prompt.startsWith('do it\n\nOUTPUT FORMAT: reply with ONLY a single JSON object')).toBe(true)
    expect(prompt).toContain(JSON.stringify(SUMMARY_SCHEMA))
    const started = eventsNamed(fake, 'workflow/agent-start')[0]!.args[1] as Record<string, unknown>
    expect(started.phase).toBe('Execute')
    await run.dispose()
  })

  it('uses the engine provider and omits agentOptions when no routing options are given', async () => {
    const fake = textHost(['ok'])
    const run = startRun(fake, `return await agent('x', { model: 'm' })`, {}, { provider: 'engine-prov' })
    const result = await run.result
    expect(result.value).toBe('ok')
    const spec = fake.specs[0]!
    expect(spec.provider).toBe('engine-prov')
    expect(spec.agentOptions).toEqual({ model: 'm' })
    await run.dispose()
  })

  it('derives a short label from the first prompt line when none is given', async () => {
    const fake = textHost(['ok'])
    const prompt = `${'x'.repeat(60)}\nsecond line`
    const run = startRun(fake, `return await agent(${JSON.stringify(prompt)})`)
    await run.result
    expect(fake.specs[0]!.label).toBe(`${'x'.repeat(47)}…`)
    await run.dispose()
  })

  it('rejects unsupported and invalid agent options before starting a child', async () => {
    const fake = textHost(['never'])
    const script = `
      const out = {};
      try { await agent('a', { effort: 'high' }); } catch (error) { out.effort = error.code; out.fatal = error.fatal; }
      try { await agent('a', { mystery: true }); } catch (error) { out.mystery = error.code; }
      try { await agent('a', { label: 5 }); } catch (error) { out.label = error.code; }
      try { await agent(''); } catch (error) { out.prompt = error.code; }
      try { await agent('a', []); } catch (error) { out.array = error.code; }
      try { await agent('a', { schema: { type: 'object', properties: { a: { type: 'string', minLength: 3 } } } }); } catch (error) { out.schema = error.code; }
      return out;
    `
    const run = startRun(fake, script)
    const result = await run.result
    expect(result.value).toEqual({
      effort: 'UNSUPPORTED_OPTION',
      fatal: true,
      mystery: 'UNSUPPORTED_OPTION',
      label: 'INVALID_ARGUMENT',
      prompt: 'INVALID_ARGUMENT',
      array: 'INVALID_ARGUMENT',
      schema: 'UNSUPPORTED_SCHEMA',
    })
    expect(fake.specs).toHaveLength(0)
    await run.dispose()
  })

  it('reports AGENT_START when the host cannot start an activation', async () => {
    const fake = createHost({ startError: new Error('boom') })
    const script = `try { await agent('x'); return { code: 'none' }; } catch (error) { return { code: error.code, fatal: error.fatal }; }`
    const run = startRun(fake, script)
    const result = await run.result
    expect(result).toEqual({ value: { code: 'AGENT_START', fatal: true }, stopReason: 'completed', agentsStarted: 1 })
    expect(eventNames(fake)).toEqual(['workflow/start', 'workflow/end'])
    await run.dispose()
  })

  it('reports AGENT_RESULT when an activation result rejects and disposes it', async () => {
    const fake = createHost()
    const script = `try { await agent('x'); return { code: 'none' }; } catch (error) { return { code: error.code, fatal: error.fatal }; }`
    const run = startRun(fake, script)
    await waitUntil(() => fake.activations.length === 1, 'activation start')
    fake.activations[0]!.reject(new Error('bad child'))
    const result = await run.result
    expect(result).toEqual({ value: { code: 'AGENT_RESULT', fatal: true }, stopReason: 'completed', agentsStarted: 1 })
    const endMember = eventsNamed(fake, 'workflow/agent-end')[0]!.args[1] as Record<string, unknown>
    expect(endMember.outcome).toBe('failed')
    expect(fake.activations[0]!.disposed).toBe(1)
    await run.dispose()
  })

  it('returns null when an activation stops before completion', async () => {
    const fake = createHost({
      answer: () => ({ output: [{ type: 'text', text: 'ignored' }], stopReason: 'failed' }),
    })
    const run = startRun(fake, `const value = await agent('x'); return { value };`)
    const result = await run.result
    expect(result.value).toEqual({ value: null })
    const endMember = eventsNamed(fake, 'workflow/agent-end')[0]!.args[1] as Record<string, unknown>
    expect(endMember.outcome).toBe('failed')
    await run.dispose()
  })

  it('extracts and validates structured output from whole, fenced, and prose-wrapped text', async () => {
    const cases: { text: string; expected: unknown; outcome: string }[] = [
      { text: '{"summary":"whole"}', expected: { summary: 'whole' }, outcome: 'completed' },
      { text: 'Here:\n```json\n{"summary":"fenced"}\n```', expected: { summary: 'fenced' }, outcome: 'completed' },
      { text: 'prefix {"summary":"prose"} suffix', expected: { summary: 'prose' }, outcome: 'completed' },
      { text: 'no json here', expected: null, outcome: 'failed' },
      { text: '{"summary":42}', expected: null, outcome: 'failed' },
      { text: '{"summary":"ok","extra":1}', expected: null, outcome: 'failed' },
    ]
    for (const entry of cases) {
      const fake = createHost({
        answer: () => ({ output: [{ type: 'text', text: entry.text }], stopReason: 'completed' }),
      })
      const run = startRun(fake, `const value = await agent('x', { schema: ${JSON.stringify(SUMMARY_SCHEMA)} }); return { value };`)
      const result = await run.result
      expect(result.stopReason).toBe('completed')
      expect(result.value).toEqual({ value: entry.expected })
      const endMember = eventsNamed(fake, 'workflow/agent-end')[0]!.args[1] as Record<string, unknown>
      expect(endMember.outcome).toBe(entry.outcome)
      await run.dispose()
    }
  })

  it('supports oneOf in the schema subset', async () => {
    const schema = {
      type: 'object',
      additionalProperties: false,
      properties: { value: { oneOf: [{ type: 'string' }, { type: 'integer' }] } },
      required: ['value'],
    }
    const cases: { text: string; expected: unknown }[] = [
      { text: '{"value": 7}', expected: { value: 7 } },
      { text: '{"value": "s"}', expected: { value: 's' } },
      { text: '{"value": 1.5}', expected: null },
    ]
    for (const entry of cases) {
      const fake = createHost({
        answer: () => ({ output: [{ type: 'text', text: entry.text }], stopReason: 'completed' }),
      })
      const run = startRun(fake, `const value = await agent('x', { schema: ${JSON.stringify(schema)} }); return { value };`)
      const result = await run.result
      expect(result.value).toEqual({ value: entry.expected })
      await run.dispose()
    }
  })

  it('enforces the total agent cap', async () => {
    const fake = textHost(['x'])
    const script = `
      const first = await agent('one');
      let second = 'none';
      try { await agent('two'); second = 'ok'; } catch (error) { second = error.code; }
      return { first, second };
    `
    const run = startRun(fake, script, { maxTotalAgents: 1 })
    const result = await run.result
    expect(result.value).toEqual({ first: 'x', second: 'AGENT_CAP' })
    expect(result.agentsStarted).toBe(1)
    expect(fake.specs).toHaveLength(1)
    await run.dispose()
  })

  it('queues agents behind maxConcurrentAgents slots', async () => {
    const fake = createHost()
    const run = startRun(
      fake,
      `const values = await Promise.all([agent('one'), agent('two')]); return values;`,
      {},
      { maxConcurrentAgents: 1 },
    )
    await waitUntil(() => fake.activations.length === 1, 'first activation')
    expect(fake.activations).toHaveLength(1)
    fake.activations[0]!.resolve({ output: [{ type: 'text', text: 'a' }], stopReason: 'completed' })
    await waitUntil(() => fake.activations.length === 2, 'second activation')
    fake.activations[1]!.resolve({ output: [{ type: 'text', text: 'b' }], stopReason: 'completed' })
    const result = await run.result
    expect(result.value).toEqual(['a', 'b'])
    expect(fake.specs.map(spec => spec.label)).toEqual(['one', 'two'])
    const seqs = eventsNamed(fake, 'workflow/agent-start').map(event => (event.args[1] as { seq: number }).seq)
    expect(seqs).toEqual([1, 2])
    await run.dispose()
  })

  it('emits phase, log, and agent lifecycle events with info payloads', async () => {
    const fake = textHost(['ok'])
    const run = startRun(
      fake,
      `phase('Plan'); log('starting'); const value = await agent('work'); phase('Done'); return { value };`,
    )
    const result = await run.result
    expect(result.value).toEqual({ value: 'ok' })
    expect(eventNames(fake)).toEqual([
      'workflow/start',
      'workflow/phase',
      'workflow/log',
      'workflow/agent-start',
      'workflow/agent-end',
      'workflow/phase',
      'workflow/end',
    ])
    const info = { id: run.id, meta: META }
    expect(fake.events[0]!.args).toEqual([info])
    expect(fake.events[1]!.args).toEqual([info, 'Plan'])
    expect(fake.events[2]!.args).toEqual([info, 'starting'])
    expect(fake.events[3]!.args).toEqual([info, { seq: 1, label: 'work', phase: 'Plan', childId: 'child-1' }])
    expect(fake.events[4]!.args).toEqual([
      info,
      { seq: 1, label: 'work', phase: 'Plan', childId: 'child-1', outcome: 'completed' },
    ])
    expect(fake.events[5]!.args).toEqual([info, 'Done'])
    expect(fake.events[6]!.args).toEqual([info, { stopReason: 'completed', agentsStarted: 1 }])
    await run.dispose()
  })
})

describe('combinators and limits', () => {
  it('implements parallel and pipeline semantics', async () => {
    const fake = textHost(['never'])
    const script = `
      const par = await parallel([() => 1, () => { throw new Error('x'); }, async () => 3]);
      const pip = await pipeline([1, 2, 3], async (value, item, index) => ({ value, item, index }), (value) => value.item === 2 ? (() => { throw new Error('bad'); })() : value.value + 10);
      const got = await pipeline(['a'], (value, item, index) => ({ value, item, index }));
      const errors = {};
      try { await parallel('x'); } catch (error) { errors.parallelType = error.code; }
      try { await parallel([1]); } catch (error) { errors.parallelItem = error.code; }
      try { await pipeline('x', () => 1); } catch (error) { errors.pipelineType = error.code; }
      try { await pipeline([1]); } catch (error) { errors.pipelineNoStage = error.code; }
      try { await pipeline([1], 7); } catch (error) { errors.pipelineStage = error.code; }
      try { await parallel([() => agent('x', { effort: 'high' })]); } catch (error) { errors.fatal = error.code; }
      return { par, pip, got, errors };
    `
    const run = startRun(fake, script)
    const result = await run.result
    expect(result.value).toEqual({
      par: [1, null, 3],
      pip: [11, null, 13],
      got: [{ value: 'a', item: 'a', index: 0 }],
      errors: {
        parallelType: 'INVALID_ARGUMENT',
        parallelItem: 'INVALID_ARGUMENT',
        pipelineType: 'INVALID_ARGUMENT',
        pipelineNoStage: 'INVALID_ARGUMENT',
        pipelineStage: 'INVALID_ARGUMENT',
        fatal: 'UNSUPPORTED_OPTION',
      },
    })
    expect(fake.specs).toHaveLength(0)
    await run.dispose()
  })

  it('enforces item caps and argument validation on combinators and hooks', async () => {
    const fake = textHost(['never'])
    const script = `
      const out = {};
      try { await parallel([() => 1, () => 2, () => 3]); } catch (error) { out.parallel = error.code; }
      try { await pipeline([1, 2, 3], (value) => value); } catch (error) { out.pipeline = error.code; }
      try { phase(''); } catch (error) { out.phase = error.code; }
      try { log(7); } catch (error) { out.log = error.code; }
      return out;
    `
    const run = startRun(fake, script, {}, { maxItemsPerCall: 2 })
    const result = await run.result
    expect(result.value).toEqual({
      parallel: 'ITEM_CAP',
      pipeline: 'ITEM_CAP',
      phase: 'INVALID_ARGUMENT',
      log: 'INVALID_ARGUMENT',
    })
    await run.dispose()
  })
})

describe('cancellation and disposal', () => {
  it('settles cancelled results, synthesizes agent-end, and unwinds in-flight agents', async () => {
    const fake = createHost()
    const script = `
      try { await agent('hold'); } catch (error) { log('first:' + error.code); }
      try { await agent('again'); } catch (error) { log('second:' + error.code); }
      return 'after';
    `
    const run = startRun(fake, script)
    await waitUntil(
      () => fake.activations.length === 1 && eventsNamed(fake, 'workflow/agent-start').length === 1,
      'in-flight agent',
    )
    run.cancel('stop now')
    const result = await run.result
    expect(result).toEqual({
      value: null,
      stopReason: 'cancelled',
      error: 'workflow run cancelled: stop now',
      agentsStarted: 1,
    })
    expect(fake.activations[0]!.disposed).toBe(1)
    const ends = eventsNamed(fake, 'workflow/agent-end')
    expect(ends).toHaveLength(1)
    expect((ends[0]!.args[1] as Record<string, unknown>).outcome).toBe('cancelled')
    const endEvents = eventsNamed(fake, 'workflow/end')
    expect(endEvents).toHaveLength(1)
    expect(endEvents[0]!.args[1]).toEqual({
      stopReason: 'cancelled',
      error: 'workflow run cancelled: stop now',
      agentsStarted: 1,
    })
    run.cancel('second reason')
    expect(eventsNamed(fake, 'workflow/end')).toHaveLength(1)
    expect(eventsNamed(fake, 'workflow/agent-end')).toHaveLength(1)
    await waitUntil(() => {
      const logs = eventsNamed(fake, 'workflow/log').map(event => event.args[1])
      return logs.includes('first:CANCELLED') && logs.includes('second:CANCELLED')
    }, 'script unwind')
    expect(fake.activations).toHaveLength(1)
    const firstDispose = run.dispose()
    const secondDispose = run.dispose()
    expect(firstDispose).toBe(secondDispose)
    await firstDispose
    expect((await run.result).stopReason).toBe('cancelled')
  })

  it('cancels the run when the external signal aborts', async () => {
    const fake = createHost()
    const controller = new AbortController()
    const run = startRun(fake, `return await agent('hold')`, { signal: controller.signal })
    await waitUntil(() => fake.activations.length === 1, 'activation start')
    controller.abort()
    const result = await run.result
    expect(result).toEqual({
      value: null,
      stopReason: 'cancelled',
      error: 'workflow run cancelled: workflow cancelled',
      agentsStarted: 1,
    })
    expect(fake.activations[0]!.disposed).toBe(1)
    await run.dispose()
  })

  it('keeps a completed result when cancel arrives late and cleans up orphan agents', async () => {
    const fake = createHost()
    const run = startRun(fake, `agent('orphan'); await Promise.resolve(); await Promise.resolve(); return 'done';`)
    await waitUntil(() => fake.activations.length === 1, 'orphan activation')
    const result = await run.result
    expect(result).toEqual({ value: 'done', stopReason: 'completed', agentsStarted: 1 })
    run.cancel('late')
    expect((await run.result).stopReason).toBe('completed')
    expect(eventsNamed(fake, 'workflow/end')).toHaveLength(1)
    const firstDispose = run.dispose()
    const secondDispose = run.dispose()
    expect(firstDispose).toBe(secondDispose)
    await firstDispose
    expect(fake.activations[0]!.disposed).toBe(1)
    const ends = eventsNamed(fake, 'workflow/agent-end')
    expect(ends).toHaveLength(1)
    expect((ends[0]!.args[1] as Record<string, unknown>).outcome).toBe('cancelled')
  })

  it('does not emit agent-start for an activation that finishes starting after cancellation', async () => {
    let run: WorkflowRun | undefined
    const fake = createHost({
      onStart: () => {
        void Promise.resolve().then(() => {
          run?.cancel('during start')
        })
      },
    })
    run = startRun(fake, `try { await agent('x'); } catch (error) { return { code: error.code }; } return { code: 'none' };`)
    const result = await run.result
    expect(result.stopReason).toBe('cancelled')
    expect(result.error).toBe('workflow run cancelled: during start')
    await waitUntil(() => fake.activations.length === 1, 'late activation')
    await run.dispose()
    expect(fake.activations[0]!.disposed).toBe(1)
    expect(eventsNamed(fake, 'workflow/agent-start')).toHaveLength(0)
    expect(eventsNamed(fake, 'workflow/agent-end')).toHaveLength(0)
    expect(eventsNamed(fake, 'workflow/end')).toHaveLength(1)
  })

  it('warns and continues when activation dispose rejects', async () => {
    const fake = createHost({
      answer: () => ({ output: [{ type: 'text', text: 'ok' }], stopReason: 'completed' }),
      disposeError: new Error('dispose boom'),
    })
    const run = startRun(fake, `return await agent('x')`)
    const result = await run.result
    expect(result).toEqual({ value: 'ok', stopReason: 'completed', agentsStarted: 1 })
    expect(fake.warnings).toHaveLength(1)
    expect(fake.warnings[0]).toContain('dispose boom')
    await run.dispose()
  })
})

describe('result materialization', () => {
  it('turns an unserializable return value into an error result', async () => {
    const fake = textHost(['never'])
    const run = startRun(fake, `return { fn: () => 1 };`)
    const result = await run.result
    expect(result.stopReason).toBe('error')
    expect(result.value).toBeNull()
    expect(result.error).toContain('RESULT_UNSERIALIZABLE')
    expect(result.error).toContain('not plain JSON data')
    const endPayload = eventsNamed(fake, 'workflow/end')[0]!.args[1] as Record<string, unknown>
    expect(endPayload.stopReason).toBe('error')
    expect(typeof endPayload.error).toBe('string')
    await run.dispose()
  })

  it('materializes plain JSON values and maps an undefined return to null', async () => {
    const fake = textHost(['never'])
    const run = startRun(fake, `return { a: [1, 'x', true, null] };`)
    const result = await run.result
    expect(result).toEqual({ value: { a: [1, 'x', true, null] }, stopReason: 'completed', agentsStarted: 0 })
    const undefinedRun = startRun(textHost(['never']), `return undefined;`)
    expect((await undefinedRun.result).value).toBeNull()
    await run.dispose()
    await undefinedRun.dispose()
  })

  it('materializeFromRealm copies plain JSON and reports unsupported values with paths', () => {
    expect(materializeFromRealm(undefined)).toBeUndefined()
    expect(materializeFromRealm({ a: [1, 'x', true, null] })).toEqual({ a: [1, 'x', true, null] })
    expect(() => materializeFromRealm({ a: undefined }, 'workflow result')).toThrow(MaterializeError)
    expect(() => materializeFromRealm({ a: undefined }, 'workflow result')).toThrow(
      /workflow result\.a: undefined is not JSON data/,
    )
    const sparse: number[] = [1]
    sparse[3] = 4
    expect(() => materializeFromRealm(sparse, 'workflow result')).toThrow(/sparse arrays are not JSON data/)
    const circular: Record<string, unknown> = {}
    circular.self = circular
    expect(() => materializeFromRealm(circular, 'value')).toThrow(/circular references are not JSON data/)
    const getter = {}
    Object.defineProperty(getter, 'boom', {
      enumerable: true,
      get() {
        throw new Error('getter exploded')
      },
    })
    expect(() => materializeFromRealm(getter, 'value')).toThrow(/reading the value threw:.*getter exploded/)
    expect(() => materializeFromRealm(new Date(), 'value')).toThrow(/exotic prototype/)
    expect(() => materializeFromRealm({ fn: () => 1 }, 'value')).toThrow(/functions are not plain JSON data/)
  })
})
