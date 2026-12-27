import { Context } from '@deepseek-ai/cordis'
import { createWorkflowEngine } from '../src/workflow-engine.js'
import type {
  WorkflowActivationSpec,
  WorkflowEngineHost,
  WorkflowStartRequest,
} from '../src/workflow-engine.js'

export interface ChildCall {
  provider?: string
  model?: string
  label?: string
  prompt: string
  outputSchema?: unknown
}

export interface ChildAnswer {
  output?: { type: 'text'; text: string }[]
  stopReason?: string
  structured?: unknown
  diagnostic?: string
  sessionFailure?: {
    message: string
    code?: string
    status?: number
    shape?: 'turn/end' | 'attempt-only'
  }
  reject?: Error
  gate?: Promise<unknown>
}

const OUTPUT_FORMAT_PREFIX = '\n\nOUTPUT FORMAT: reply with ONLY a single JSON object (no prose, no markdown outside the JSON) that satisfies this JSON Schema:\n'

function childSessionEvents(failure: NonNullable<ChildAnswer['sessionFailure']>): unknown[] {
  const fact = {
    message: failure.message,
    ...failure.code === undefined ? {} : { code: failure.code },
    ...failure.status === undefined ? {} : { status: failure.status },
  }
  const events: unknown[] = [
    { type: 'turn/start', seq: 0, data: { turn: 1 } },
    { type: 'step/start', seq: 1, data: { turn: 1, step: 1 } },
  ]
  if (failure.shape === 'attempt-only') {
    events.push({
      type: 'assistant/attempt',
      seq: 2,
      data: {
        turn: 1,
        step: 1,
        stream: [
          { type: 'chunk', chunk: { type: 'usage', usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 } } },
          { type: 'chunk', chunk: { type: 'finish', reason: { kind: 'error', failure: fact } } },
        ],
      },
    })
    return events
  }
  events.push(
    {
      type: 'assistant/attempt',
      seq: 2,
      data: {
        turn: 1,
        step: 1,
        stream: [{ type: 'chunk', chunk: { type: 'finish', reason: { kind: 'error', failure: fact } } }],
      },
    },
    { type: 'step/end', seq: 3, data: { turn: 1, step: 1 } },
    { type: 'turn/end', seq: 4, data: { turn: 1, reason: { kind: 'error', error: fact } } },
  )
  return events
}

function parseOutputSchema(prompt: string): { prompt: string, outputSchema?: unknown } {
  const at = prompt.lastIndexOf(OUTPUT_FORMAT_PREFIX)
  if (at === -1) return { prompt }
  try {
    const outputSchema: unknown = JSON.parse(prompt.slice(at + OUTPUT_FORMAT_PREFIX.length))
    return { prompt, outputSchema }
  } catch {
    return { prompt }
  }
}

export interface EngineHarness {
  run(script: string, options?: {
    args?: unknown
    meta?: { name: string; description: string }
    maxTotalAgents?: number
    subagentProvider?: string
  }): Promise<{ stopReason: string; value: unknown; error?: string; agentsStarted: number }>
  readonly children: ChildCall[]
  readonly events: string[]
  readonly ctx: Context
  dispose(): Promise<void>
}

export function createEngineHarness(answer: (call: ChildCall) => ChildAnswer | Promise<ChildAnswer>): EngineHarness {
  const children: ChildCall[] = []
  const events: string[] = []
  const sessions = new Map<string, { seq: number, snapshotEvents: (from?: number) => unknown[], ownEvents: () => unknown[] }>()

  const provider = {
    name: 'contract-fake',
    capabilities: { agentOptions: true, agentPreset: false, outputSchema: true, depthLimit: true },
    inheritsParentContext: false,
  }

  const subagents = {
    getProvider(name: string) {
      return name === provider.name ? provider : undefined
    },
    capacityOf() {
      return { running: 0, limit: 8 }
    },
    maxActiveSubagents: 8,
    async startActivation(spec: WorkflowActivationSpec) {
      const parsed = parseOutputSchema(spec.prompt.map(block => block.text).join(''))
      const call: ChildCall = {
        prompt: parsed.prompt,
        label: spec.label,
        ...parsed.outputSchema === undefined ? {} : { outputSchema: parsed.outputSchema },
        ...spec.agentOptions?.provider === undefined ? {} : { provider: spec.agentOptions.provider },
        ...spec.agentOptions?.model === undefined ? {} : { model: spec.agentOptions.model },
      }
      children.push(call)
      const childId = `child-${children.length}`
      const settled = await answer(call)
      if (settled.sessionFailure !== undefined) {
        const recorded = childSessionEvents(settled.sessionFailure)
        sessions.set(childId, {
          seq: recorded.length,
          snapshotEvents: (from = 0) => recorded.slice(Math.max(0, from)),
          ownEvents: () => recorded,
        })
      }
      const output = settled.structured !== undefined
        ? [{ type: 'text' as const, text: JSON.stringify(settled.structured) }]
        : settled.output ?? [{ type: 'text' as const, text: '' }]
      const payload = {
        output,
        stopReason: settled.stopReason ?? 'completed',
        ...settled.diagnostic === undefined ? {} : { diagnostic: settled.diagnostic },
      }
      const result = settled.reject !== undefined
        ? Promise.reject(settled.reject)
        : settled.gate === undefined
          ? Promise.resolve(payload)
          : settled.gate.then(() => payload)
      result.catch(() => {})
      return { childId, result, async dispose() {} }
    },
  }

  const ctx = new Context()
  ctx.provide('subagents', subagents)
  ctx.provide('sessions', { get: (id: string) => sessions.get(id) })
  ctx.provide('logger', () => ({ warn() {}, info() {}, error() {}, debug() {} }))

  for (const name of [
    'workflow/start',
    'workflow/phase',
    'workflow/log',
    'workflow/agent-start',
    'workflow/agent-end',
    'workflow/end',
  ]) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- cordis event payloads are structural
    ;(ctx as unknown as { on(event: string, listener: (...args: any[]) => void): void })
      .on(name, (...args: unknown[]) => {
        const detail = args[1]
        events.push(`${name}:${typeof detail === 'string' ? detail : 'event'}`)
      })
  }

  const host: WorkflowEngineHost = {
    startActivation: spec => subagents.startActivation(spec),
    emit(eventName, ...args) {
      const emitter = ctx as unknown as { emit?: (name: string, ...emitArgs: unknown[]) => unknown }
      if (typeof emitter.emit === 'function') {
        emitter.emit.call(ctx, eventName, ...args)
        return
      }
      const detail = args[1]
      events.push(`${eventName}:${typeof detail === 'string' ? detail : 'event'}`)
    },
    logger: { warn() {} },
  }

  const engine = createWorkflowEngine(host, {
    provider: provider.name,
    maxConcurrentAgents: 0,
    maxTotalAgents: 1000,
    maxItemsPerCall: 4096,
    syncTimeoutMs: 5000,
  })

  const parent = { session: { header: {}, id: 'contract-parent' } }

  return {
    children,
    events,
    ctx,
    async run(script, options = {}) {
      const request: WorkflowStartRequest = {
        script,
        meta: options.meta ?? { name: 'contract', description: 'contract harness run' },
        ...options.args === undefined ? {} : { args: options.args as Record<string, unknown> },
        parent: parent as never,
        ...options.maxTotalAgents === undefined ? {} : { maxTotalAgents: options.maxTotalAgents },
        ...options.subagentProvider === undefined ? {} : { subagentProvider: options.subagentProvider },
      }
      const run = engine.start(request)
      const result = await run.result
      await run.dispose()
      return result
    },
    async dispose() {
      await ctx.fiber.dispose()
    },
  }
}
