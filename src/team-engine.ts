import type { Context } from '@deepseek-ai/cordis'
import type {
  WorkflowActivation,
  WorkflowActivationSpec,
  WorkflowEngine,
  WorkflowEngineHost,
} from './workflow-engine.js'
import { createWorkflowEngine } from './workflow-engine.js'
import type { ChildOutcome, ChildOutcomeLog, ChildTerminal } from './child-outcomes.js'
import { HARD_LIMITS } from './config.js'
import { childDeathRejection, childStopPhrase, createChildOutcomeLog, emptyChildOutcomeLog, roleOfChildTitle } from './child-outcomes.js'
import { sessionPosition, sessionVerdict } from './child-evidence.js'
import {
  rememberOwnedChild,
  releasePendingEngineSpawn,
  rememberPendingEngineSpawn,
} from './records.js'

export const CHILD_LABEL_LIMIT = 48

const LABEL_ELLIPSIS = '…'

export interface ActivationSpecView {
  label: string
  prompt?: readonly { type?: string, text?: string }[]
  agentOptions?: { provider?: unknown, model?: unknown }
  parent?: unknown
  provider?: string
  delivery?: string
  signal?: AbortSignal
  childId?: string
}

function promptBlocks(spec: ActivationSpecView): readonly { type?: string, text?: string }[] | undefined {
  return Array.isArray(spec.prompt) ? spec.prompt : undefined
}

function specRouteOptions(spec: ActivationSpecView): { provider?: unknown, model?: unknown } | undefined {
  return spec.agentOptions
}

function withActivationParent<T extends ActivationSpecView>(spec: T): T {
  return spec
}

export function childLabelFromPrompt(prompt: unknown, fallback: string): string {
  if (typeof prompt !== 'string') return fallback
  const newline = prompt.indexOf('\n')
  const line = (newline === -1 ? prompt : prompt.slice(0, newline)).trim()
  if (line === '') return fallback
  const characters = Array.from(line)
  if (characters.length <= CHILD_LABEL_LIMIT) return line
  return `${characters.slice(0, CHILD_LABEL_LIMIT).join('')}${LABEL_ELLIPSIS}`
}

export function rewriteActivationLabel<T extends ActivationSpecView>(spec: T): T {
  const blocks = promptBlocks(spec)
  const first = Array.isArray(blocks)
    ? blocks.find(block => typeof block?.text === 'string')
    : undefined
  const label = childLabelFromPrompt(first?.text, spec.label)
  return label === spec.label ? spec : { ...spec, label }
}

function legacyEngine(ctx: Context): WorkflowEngine | undefined {
  try {
    const direct = (ctx as unknown as { workflowEngine?: unknown }).workflowEngine
    if (direct !== null && typeof direct === 'object'
      && typeof (direct as WorkflowEngine).start === 'function') {
      return direct as WorkflowEngine
    }
  } catch {
  }
  try {
    const holder = ctx as unknown as { get?: (name: string) => unknown }
    if (typeof holder.get === 'function') {
      const viaGet = holder.get.call(ctx, 'workflowEngine')
      if (viaGet !== null && typeof viaGet === 'object'
        && typeof (viaGet as WorkflowEngine).start === 'function') {
        return viaGet as WorkflowEngine
      }
    }
  } catch {
  }
  return undefined
}

export function workflowEngineMaxTotalAgents(ctx: Context): number {
  const injected = legacyEngine(ctx)
  if (injected === undefined) return HARD_LIMITS.maxTotalAgents
  const config = (injected as unknown as { config?: Record<string, unknown> }).config
  const configured = config === null || typeof config !== 'object' ? undefined : config['maxTotalAgents']
  return typeof configured === 'number' && Number.isSafeInteger(configured) && configured > 0
    ? configured
    : HARD_LIMITS.maxTotalAgents
}

function resolveService(ctx: Context, name: string): unknown {
  try {
    const value = (ctx as unknown as Record<string, unknown>)[name]
    if (value !== undefined) return value
  } catch {
  }
  try {
    const holder = ctx as unknown as { get?: (serviceName: string) => unknown }
    return typeof holder.get === 'function' ? holder.get.call(ctx, name) : undefined
  } catch {
    return undefined
  }
}

export function subagentPoolCapacity(ctx: Context, agent: unknown): number | undefined {
  try {
    const runtime = resolveService(ctx, 'subagents')
    if (runtime === null || typeof runtime !== 'object') return undefined
    const capacityOf = (runtime as { capacityOf?: unknown }).capacityOf
    if (typeof capacityOf === 'function') {
      try {
        const observed = (capacityOf as (caller: unknown) => unknown).call(runtime, agent) as
          | { limit?: unknown }
          | undefined
        const limit = observed === undefined ? undefined : observed.limit
        if (typeof limit === 'number' && Number.isSafeInteger(limit) && limit > 0) return limit
      } catch {
      }
    }
    const configured = (runtime as { maxActiveSubagents?: unknown }).maxActiveSubagents
    return typeof configured === 'number' && Number.isSafeInteger(configured) && configured > 0
      ? configured
      : undefined
  } catch {
    return undefined
  }
}

interface ActivationReceipt {
  childId?: unknown
  result?: unknown
}

function specParentId(spec: ActivationSpecView): string | undefined {
  try {
    const parent = (spec as unknown as Record<string, unknown>)['parent']
    if (parent === null || typeof parent !== 'object') return undefined
    const direct = (parent as Record<string, unknown>)['id']
    if (typeof direct === 'string' && direct.trim() !== '') return direct
    const session = (parent as Record<string, unknown>)['session']
    const nested = session === null || typeof session !== 'object'
      ? undefined
      : (session as Record<string, unknown>)['id']
    return typeof nested === 'string' && nested.trim() !== '' ? nested : undefined
  } catch {
    return undefined
  }
}

function claimActivationChild(receipt: unknown): void {
  try {
    const childId = field(receipt, 'childId')
    if (childId !== undefined) rememberOwnedChild(childId)
  } catch {
  }
}

function field(value: unknown, key: string): string | undefined {
  try {
    if (value === null || typeof value !== 'object') return undefined
    const read = (value as Record<string, unknown>)[key]
    return typeof read === 'string' ? read : undefined
  } catch {
    return undefined
  }
}

function requestedRoute(spec: ActivationSpecView): string {
  const agentOptions = specRouteOptions(spec)
  const provider = typeof agentOptions?.provider === 'string' ? agentOptions.provider : undefined
  const model = typeof agentOptions?.model === 'string' ? agentOptions.model : undefined
  if (provider !== undefined && model !== undefined) return `${provider}/${model}`
  return model ?? 'inherit'
}

export function activationFacts(spec: ActivationSpecView): { title: string, route: string } {
  return { title: promptTitle(spec), route: requestedRoute(spec) }
}

function promptTitle(spec: ActivationSpecView): string {
  const blocks = promptBlocks(spec)
  const first = Array.isArray(blocks) ? blocks.find(block => typeof block?.text === 'string') : undefined
  const text = typeof first?.text === 'string' ? first.text : ''
  const cut = text.indexOf('\n')
  return (cut === -1 ? text : text.slice(0, cut)).trim()
}

function terminalFacts(settled: unknown, session: unknown, position: number | undefined): ChildTerminal {
  const stopReason = field(settled, 'stopReason') ?? 'completed'
  const engineDiagnostic = field(settled, 'diagnostic')
  const verdict = stopReason === 'completed' ? undefined : sessionVerdict(session, position)
  const detail = engineDiagnostic ?? verdict?.failure?.message
  return {
    stopReason,
    ...detail === undefined ? {} : { diagnostic: detail },
    ...verdict?.failure?.code === undefined ? {} : { code: verdict.failure.code },
  }
}

function observeActivation(
  outcomes: ChildOutcomeLog,
  spec: ActivationSpecView,
  receipt: unknown,
  lookupSession: SessionLookup,
): void {
  try {
    const activation = (receipt === null || typeof receipt !== 'object' ? undefined : receipt) as ActivationReceipt | undefined
    const result = activation?.result
    if (result === null || typeof result !== 'object' || typeof (result as PromiseLike<unknown>).then !== 'function') return
    const childId = field(activation, 'childId')
    const { title, route } = activationFacts(spec)
    const identity = roleOfChildTitle(title)
    const label = typeof spec.label === 'string' ? spec.label : undefined
    const session = childId === undefined ? undefined : lookupSession(childId)
    const position = sessionPosition(session)
    const base = {
      ...childId === undefined ? {} : { childId },
      ...label === undefined ? {} : { label },
      ...identity === undefined ? {} : { role: identity.role, attempt: identity.attempt },
      route,
    }
    const record = (outcome: ChildTerminal): void => {
      try {
        outcomes.add({ ...base, ...outcome })
      } catch {
      }
    }
    void (result as Promise<unknown>).then(
      settled => { record(terminalFacts(settled, session, position)) },
      (error: unknown) => {
        record({ stopReason: 'rejected', diagnostic: error instanceof Error ? error.message : String(error) })
      },
    )
  } catch {
  }
}

function refusedReceipt<T>(receipt: T, lookupSession: SessionLookup): T {
  try {
    const activation = (receipt === null || typeof receipt !== 'object' ? undefined : receipt) as ActivationReceipt | undefined
    const result = activation?.result
    if (result === null || typeof result !== 'object' || typeof (result as PromiseLike<unknown>).then !== 'function') return receipt
    const childId = field(activation, 'childId')
    const session = childId === undefined ? undefined : lookupSession(childId)
    const position = sessionPosition(session)
    const guarded = Promise.resolve(result as PromiseLike<unknown>).then(settled => {
      const rejection = childDeathRejection(terminalFacts(settled, session, position))
      if (rejection !== undefined) throw new Error(rejection)
      return settled
    })
    guarded.catch(() => {})
    return new Proxy(activation as object, {
      get(target, property, receiver) {
        if (property === 'result') return guarded
        return Reflect.get(target, property, receiver)
      },
    }) as T
  } catch {
    return receipt
  }
}

type SessionLookup = (childId: string) => unknown

function sessionLookupFor(resolve: (name: string) => unknown): SessionLookup {
  return (childId: string) => {
    try {
      const store = resolve('sessions') as { get?: (id: string) => unknown } | undefined
      if (store === undefined || store === null || typeof store.get !== 'function') return undefined
      return store.get(childId) ?? undefined
    } catch {
      return undefined
    }
  }
}

interface ActivationStarter {
  startActivation?(spec: ActivationSpecView): Promise<WorkflowActivation>
}

const engines = new WeakMap<object, WorkflowEngine>()

export function teamWorkflowEngine(ctx: Context, log?: TeamEngineLog): WorkflowEngine {
  const legacy = legacyEngine(ctx)
  if (legacy !== undefined) return legacy
  const key = ctx as object
  const cached = engines.get(key)
  if (cached !== undefined) return cached
  const outcomes = childOutcomeLog(ctx)
  const resolve = (name: string): unknown => resolveService(ctx, name)
  const lookupSession = sessionLookupFor(resolve)
  const host: WorkflowEngineHost = {
    startActivation: async (spec: WorkflowActivationSpec): Promise<WorkflowActivation> => {
      const subagents = resolveService(ctx, 'subagents') as ActivationStarter | null | undefined
      if (subagents === null || subagents === undefined || typeof subagents.startActivation !== 'function') {
        throw new Error('subagents service is unavailable')
      }
      const activated = rewriteActivationLabel(withActivationParent(spec))
      const parentId = specParentId(activated)
      if (parentId !== undefined) rememberPendingEngineSpawn(parentId)
      try {
        const receipt = await subagents.startActivation(activated)
        claimActivationChild(receipt)
        observeActivation(outcomes, spec, receipt, lookupSession)
        return refusedReceipt(receipt, lookupSession)
      } finally {
        if (parentId !== undefined) releasePendingEngineSpawn(parentId)
      }
    },
    emit: (eventName: string, ...args: unknown[]) => {
      try {
        const emitter = ctx as unknown as { emit?: (name: string, ...emitArgs: unknown[]) => unknown }
        if (typeof emitter.emit === 'function') emitter.emit.call(ctx, eventName, ...args)
      } catch (error) {
        log?.warn?.(`team engine: a workflow event listener failed for ${eventName}: ${error instanceof Error ? error.message : String(error)}`)
      }
    },
    ...log === undefined ? {} : { logger: log },
  }
  const engine = createWorkflowEngine(host, {
    maxTotalAgents: HARD_LIMITS.maxTotalAgents,
    maxItemsPerCall: 4096,
    syncTimeoutMs: 5000,
  })
  engines.set(key, engine)
  return engine
}

export interface TeamEngineLog {
  warn(message: string): unknown
}

const outcomeLogs = new WeakMap<object, ChildOutcomeLog>()

export function childOutcomeLog(ctx: Context): ChildOutcomeLog {
  const key = ctx as object
  if (key === null || typeof key !== 'object') return emptyChildOutcomeLog()
  const cached = outcomeLogs.get(key)
  if (cached !== undefined) return cached
  const created = createChildOutcomeLog()
  outcomeLogs.set(key, created)
  return created
}

export function childOutcomeCause(log: ChildOutcomeLog, childId: string | undefined): string | undefined {
  if (childId === undefined) return undefined
  const outcome: ChildOutcome | undefined = log.of(childId)
  return outcome === undefined ? undefined : childStopPhrase(outcome)
}
