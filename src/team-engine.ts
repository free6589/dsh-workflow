/**
 * The plugin's team workflow engine: the runtime's own published PTC engine,
 * executed over a context view whose `subagents.startActivation` gives every
 * child a descriptive durable display label.
 *
 * Why this seam exists (fix_child_names): the workflow guest computes the
 * script's label (`opts.label ?? defaultLabel(prompt)`) but forwards only
 * prompt/schema/provider/model across the worker boundary, and the PTC host
 * hardcodes `` label: `${meta.name} child ${callId}` `` when it calls
 * `subagents.startActivation` (dsh-workflow-ptc host `startChild`). That spec
 * label is what `startLocal` snapshots into the child's durable
 * `subagent/descriptor` event, and the Web GUI's team panel renders it as the
 * child's primary name (`dsh-client-ui-subagent` shows `entry.label ?? entry.id`).
 * The one channel the plugin controls at that boundary is the child prompt,
 * whose first line every prompt builder in this plugin makes the child's
 * display title; the view derives the label from it with the guest's own
 * `defaultLabel` rule (first line, 48 code points).
 *
 * Boundary: DSH core is untouched. The engine class is not re-implemented —
 * the twin is built from the constructor of the very engine instance the
 * runtime injected, so it follows the host's engine implementation. The
 * context view only decorates `subagents` (and neutralizes the `Service`
 * base's registration, so the runtime's own `workflowEngine` service stays
 * untouched everywhere); every other property is the real runtime service.
 * When the injected engine is not the published PTC engine (unit-test fakes,
 * foreign implementations), the injected engine is returned unchanged.
 */
import type { Context } from '@deepseek-ai/cordis'
import type { Config } from '@deepseek-ai/dsh-workflow-ptc'
import type { WorkflowEngine } from '@deepseek-ai/dsh-workflow'
import type { ChildOutcome, ChildOutcomeLog, ChildTerminal } from './child-outcomes.js'
import { HARD_LIMITS } from './config.js'
import { childDeathRejection, childStopPhrase, createChildOutcomeLog, emptyChildOutcomeLog, roleOfChildTitle } from './child-outcomes.js'
import { sessionPosition, sessionVerdict } from './child-evidence.js'
import {
  rememberOwnedChild,
  releasePendingEngineSpawn,
  rememberPendingEngineSpawn,
} from './records.js'

/** Code points a derived child label may occupy — the guest's own defaultLabel rule. */
export const CHILD_LABEL_LIMIT = 48

const LABEL_ELLIPSIS = '…'

/**
 * The activation-spec slice the rewrite reads and rewrites (structural, untrusted
 * shape).
 *
 * Two shapes reach this seam and both are real. The published engine builds the
 * spec flat — `{ label, prompt, agentOptions, parent, cwd, … }` — and that is what
 * every production child sends. The engine contract harness builds the same two
 * fields one level down under `request`, which is also the shape an older
 * host-side mirror used. Reading only `request.prompt` and `request.agentOptions`
 * therefore produced an empty title and an `inherit` route on every real run: the
 * label stayed the engine's own, the role was never parsed, and the null-collapse
 * repair had no group to match. Both reads are kept, flat first.
 */
export interface ActivationSpecView {
  label: string
  /** Flat shape (what the published engine sends). */
  prompt?: readonly { type?: string, text?: string }[]
  /** Flat shape, same provenance as {@link prompt}. */
  agentOptions?: { provider?: unknown, model?: unknown }
  /** The parent the child attaches to, flat shape (an Agent, or a session holder). */
  parent?: unknown
  /** Nested shape (engine contract harness, older host mirror). */
  request?: {
    prompt?: readonly { type?: string, text?: string }[]
    agentOptions?: { provider?: unknown, model?: unknown }
    /** The parent, nested shape — what the installed engine's `startChild` sends. */
    parent?: unknown
  }
}

/** The prompt blocks of an activation, whichever of the two shapes it arrived in. */
function promptBlocks(spec: ActivationSpecView): readonly { type?: string, text?: string }[] | undefined {
  if (Array.isArray(spec.prompt)) return spec.prompt
  const nested = spec.request?.prompt
  return Array.isArray(nested) ? nested : undefined
}

/** The route options of an activation, whichever shape it arrived in. */
function specRouteOptions(spec: ActivationSpecView): { provider?: unknown, model?: unknown } | undefined {
  return spec.agentOptions ?? spec.request?.agentOptions
}

/**
 * The spec the underlying `startActivation` receives: the engine's own, with
 * the parent exposed at the flat level when only the nested shape carried it.
 *
 * A copy, never a mutation of the engine's spec. The flat field is how every
 * downstream reader of the spec — the session store that attributes the child,
 * a wrapper installed over the raw seam — sees the parent without re-deriving
 * the shape; when the flat field is already there (or there is no parent at
 * all) the spec is returned unchanged, so the rewrite stays byte-neutral on
 * the shapes that need no repair.
 * @param spec - the activation spec as the engine built it.
 * @returns The spec carrying the parent at the flat level.
 */
function withActivationParent<T extends ActivationSpecView>(spec: T): T {
  if (spec.parent !== undefined && spec.parent !== null && typeof spec.parent === 'object') return spec
  const nested = spec.request?.parent
  if (nested === undefined || nested === null || typeof nested !== 'object') return spec
  return { ...spec, parent: nested }
}

/**
 * Derive a child display label from its prompt: the first line, trimmed, capped
 * at {@link CHILD_LABEL_LIMIT} code points (a surrogate pair is never split).
 * @param prompt - the child prompt text, or anything.
 * @param fallback - the label to keep when no usable first line exists.
 * @returns the display label.
 */
export function childLabelFromPrompt(prompt: unknown, fallback: string): string {
  if (typeof prompt !== 'string') return fallback
  const newline = prompt.indexOf('\n')
  const line = (newline === -1 ? prompt : prompt.slice(0, newline)).trim()
  if (line === '') return fallback
  const characters = Array.from(line)
  if (characters.length <= CHILD_LABEL_LIMIT) return line
  return `${characters.slice(0, CHILD_LABEL_LIMIT).join('')}${LABEL_ELLIPSIS}`
}

/**
 * Rewrite one activation spec's label from its prompt's first line, returning
 * the spec untouched when the first line yields nothing (or the same label).
 * @param spec - the activation spec as the engine built it.
 * @returns the spec carrying the descriptive label.
 */
export function rewriteActivationLabel<T extends ActivationSpecView>(spec: T): T {
  const blocks = promptBlocks(spec)
  const first = Array.isArray(blocks)
    ? blocks.find(block => typeof block?.text === 'string')
    : undefined
  const label = childLabelFromPrompt(first?.text, spec.label)
  return label === spec.label ? spec : { ...spec, label }
}

/** Backstop limits for the twin engine — the published PTC engine's own defaults. */
const TWIN_ENGINE_DEFAULTS: Config = {
  provider: 'spawn',
  maxConcurrentAgents: 0,
  maxTotalAgents: HARD_LIMITS.maxTotalAgents,
  maxItemsPerCall: 4096,
  syncTimeoutMs: 5000,
}

/**
 * Adopt only the runtime engine's own config keys the twin understands
 * (shape-checked per key), so an operator's tuning of the runtime engine's
 * backstops carries over instead of silently reverting to defaults.
 */
function mirroredConfig(injected: object): Config {
  const source = (injected as { config?: Record<string, unknown> }).config
  if (typeof source !== 'object' || source === null) return TWIN_ENGINE_DEFAULTS
  const config: Record<string, unknown> = { ...TWIN_ENGINE_DEFAULTS }
  for (const key of Object.keys(TWIN_ENGINE_DEFAULTS) as (keyof Config)[]) {
    const value = source[key]
    if (typeof value === typeof (TWIN_ENGINE_DEFAULTS[key] as number | string)) config[key] = value
  }
  return config as Config
}

/**
 * Read the total-child ceiling from the same engine configuration used by the
 * PTC twin. The workflow request must never ask for more than this value.
 */
export function workflowEngineMaxTotalAgents(ctx: Context): number {
  const injected = (ctx as { workflowEngine?: unknown }).workflowEngine
  if (injected === null || typeof injected !== 'object') return HARD_LIMITS.maxTotalAgents
  const configured = mirroredConfig(injected).maxTotalAgents
  return typeof configured === 'number' && Number.isSafeInteger(configured) && configured > 0
    ? configured
    : HARD_LIMITS.maxTotalAgents
}

/**
 * Read the shared subagent pool's ceiling for this run's tree, when the host
 * publishes one.
 *
 * `maxConcurrency` is the plugin's own wave limit; every child it starts is
 * additionally counted against the host's subagent pool, which meters live
 * children per subagent tree (`SubagentRuntime.capacityOf` in
 * `@deepseek-ai/dsh-subagent`). That pool REFUSES a start past its limit
 * (`ACTIVATION_LIMIT_REACHED`) instead of queueing it, so a fan-out wider than
 * the pool becomes failed `agent()` calls, not merely slow ones. Reading the
 * ceiling here is what lets the request carry it to the script, which then
 * clamps its own effective width to it.
 *
 * The read is defensive because it crosses a bundle boundary: the plugin's own
 * context cannot see the engine bundle's services (isolate scoping), so the
 * runtime is reached through the injected engine's context, exactly like the
 * twin engine's service holder. Anything unavailable, refused, or shaped
 * unexpectedly reads as "no ceiling published" — undefined, never a guess.
 *
 * @param ctx - the plugin context carrying the injected workflow engine.
 * @param agent - the live parent agent whose subagent tree owns the pool.
 * @returns the pool ceiling, or undefined when the host publishes none.
 */
export function subagentPoolCapacity(ctx: Context, agent: unknown): number | undefined {
  const injected = (ctx as { workflowEngine?: unknown }).workflowEngine
  if (injected === null || typeof injected !== 'object') return undefined
  const engineCtx = (injected as { ctx?: unknown }).ctx as
    | (Record<string, unknown> & { get?: (name: string) => unknown })
    | undefined
  if (engineCtx === undefined || typeof engineCtx !== 'object') return undefined
  let runtime: unknown
  try {
    runtime = engineCtx.subagents
  } catch {
    // Property access is isolate-guarded on cordis contexts; ctx.get below is not.
    runtime = undefined
  }
  if ((runtime === undefined || runtime === null) && typeof engineCtx.get === 'function') {
    runtime = engineCtx.get('subagents')
  }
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
      // A host with no live manager for this tree refuses the observation; the
      // configured getter below is still worth reading, so this is not fatal.
    }
  }
  const configured = (runtime as { maxActiveSubagents?: unknown }).maxActiveSubagents
  return typeof configured === 'number' && Number.isSafeInteger(configured) && configured > 0
    ? configured
    : undefined
}

type StartActivation = (spec: ActivationSpecView) => Promise<unknown>

/** The activation receipt the engine's `startChild` keeps, as far as this seam reads it. */
interface ActivationReceipt {
  childId?: unknown
  result?: unknown
}

/**
 * The parent session id one activation spec names, or `undefined`.
 *
 * The spec crosses an engine seam, so the read is defensive like every other read
 * here; a spec without a live parent has no window to open and no row to protect.
 * @param spec - the activation spec, in either shape.
 * @returns the parent session id, or `undefined`.
 */
function specParentId(spec: ActivationSpecView): string | undefined {
  try {
    const parent = (spec as unknown as Record<string, unknown>)['parent']
    if (parent === null || typeof parent !== 'object') return undefined
    // The live engine hands an Agent across, which carries its own id; the
    // engine harness's stand-in nests it under session. Read both, live first.
    // `spec` is the wrapper's own normalized copy (`withActivationParent`), so
    // the flat field exists whenever either spec shape carried a parent.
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

/**
 * Claim the child one activation receipt names as the engine's own.
 *
 * The receipt is the earliest fact this seam sees - earlier than the recorder's
 * row, which the engine only emits after its progress batch crosses the guest
 * realm. A claim here is what lets the foreign-child bridge drop an engine child
 * whose first event already went by: hasPendingEngineSpawn covers the window,
 * this covers the child once it has a name. Never throws: the claim is a
 * presentation guard.
 * @param receipt - what `startActivation` returned.
 */
function claimActivationChild(receipt: unknown): void {
  try {
    const childId = field(receipt, 'childId')
    if (childId !== undefined) rememberOwnedChild(childId)
  } catch {
    // A receipt this seam cannot read costs the claim, not the child.
  }
}

/**
 * Read one field off a settled child result without trusting its shape: the
 * receipt and its result cross a provider seam, so every read is defensive and a
 * hostile getter must not break the engine call that produced it.
 * @param value - the receipt or the settled result.
 * @param key - the field to read.
 * @returns The string value, or `undefined`.
 */
function field(value: unknown, key: string): string | undefined {
  try {
    if (value === null || typeof value !== 'object') return undefined
    const read = (value as Record<string, unknown>)[key]
    return typeof read === 'string' ? read : undefined
  } catch {
    return undefined
  }
}

/** The route label a child asked for (`provider/model`, or `inherit`). */
function requestedRoute(spec: ActivationSpecView): string {
  const agentOptions = specRouteOptions(spec)
  const provider = typeof agentOptions?.provider === 'string' ? agentOptions.provider : undefined
  const model = typeof agentOptions?.model === 'string' ? agentOptions.model : undefined
  if (provider !== undefined && model !== undefined) return `${provider}/${model}`
  return model ?? 'inherit'
}

/**
 * What this seam reads out of an activation spec: the child's title line and the
 * route it asked for.
 *
 * Exported because it is the whole of the spec-shape contract and both shapes are
 * real: the published engine sends it flat, the older host mirror nested it under
 * `request`. A case that drives only one shape cannot see the other break, which
 * is exactly how the seam read nothing on every production run while the unit
 * cases were green.
 * @param spec - the activation spec, in either shape.
 * @returns The title line and the route label (`provider/model`, or `inherit`).
 */
export function activationFacts(spec: ActivationSpecView): { title: string, route: string } {
  return { title: promptTitle(spec), route: requestedRoute(spec) }
}

/** The child's display title: the first line of the prompt, as the label rewrite reads it. */
function promptTitle(spec: ActivationSpecView): string {
  const blocks = promptBlocks(spec)
  const first = Array.isArray(blocks) ? blocks.find(block => typeof block?.text === 'string') : undefined
  const text = typeof first?.text === 'string' ? first.text : ''
  const cut = text.indexOf('\n')
  return (cut === -1 ? text : text.slice(0, cut)).trim()
}

/**
 * The terminal facts one child settlement carries, in the ledger's vocabulary.
 *
 * Two readers need them — the ledger (what the report is repaired from) and the
 * refusal (what the guest is told, so it can stop preferring a dead route) — and
 * they must not disagree about the same settlement, so they read it here once.
 * The provider's words are not on the result for an in-process child, so the
 * child's own session is where the failure is found (`sessionVerdict`).
 * @param settled - what the activation's `result` resolved with.
 * @param session - the child's live session, captured at start.
 * @param position - the session's event position at start.
 * @returns The terminal facts, never throwing.
 */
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

/**
 * Observe one child activation's terminal state into the log.
 *
 * This is the half of the null-collapse seam the plugin can see: the engine's
 * guest only receives `null` for a child that did not finish cleanly, but the
 * activation receipt's `result` settles with the real `stopReason` and the
 * provider's `diagnostic`. The observer is attached beside the engine's own
 * handling and never replaces it: it does not await, does not alter the promise
 * the engine holds, and swallows nothing it would have to report.
 *
 * The provider's own words are not on that result for an in-process child
 * (`captureLocalResult` carries no `diagnostic`), so the child's live session is
 * captured here — while the engine still holds it — and read at settlement for
 * the failure its own log recorded (`src/child-evidence.ts`). The capture is
 * taken at start because the engine disposes the child before the settlement
 * reaches this seam; a read-only observation that arrives later finds nothing.
 * @param outcomes - the log to write into.
 * @param spec - the activation spec the engine built (before the label rewrite).
 * @param receipt - what `startActivation` returned.
 * @param lookupSession - resolves a child session id to its live session object.
 */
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
        // The log is a diagnostic; a refused write must not reject this handler,
        // which would surface as an unhandled rejection of the engine's own run.
      }
    }
    void (result as Promise<unknown>).then(
      settled => { record(terminalFacts(settled, session, position)) },
      (error: unknown) => {
        // The seam's infrastructure rejection: the run handle itself failed, so the
        // child never produced a stop reason. Its message is the only cause there is.
        record({ stopReason: 'rejected', diagnostic: error instanceof Error ? error.message : String(error) })
      },
    )
  } catch {
    // Observation is a diagnostic, never a run input: a receipt this seam cannot
    // read costs the evidence, not the child.
  }
}

/**
 * Refuse a child's result when its death is evidence about the route.
 *
 * Why this exists (D-120 修法二): the guest only ever sees `null` for a child that
 * did not finish cleanly, so a provider 5xx, a dropped connection and a 429 all
 * arrive as one `format-error` — a class the dead-route table refuses to count,
 * because a genuine format gap is the child's form and not the transport. The
 * table therefore stayed empty on real runs while the child sessions said `503`
 * in so many words. The host cannot rewrite the report into a routing decision
 * (`reclassifyNullCollapses` runs after the last call), so the one honest channel
 * left is the rejection: the activation's `result` is replaced with a promise
 * that fails with {@link childDeathRejection}'s line, which the engine renders
 * into the guest's `AGENT_RESULT` error and `src/script.ts` reads back.
 *
 * Scope is deliberate and narrow: exactly the families {@link childDeathRejection}
 * names. The four transport families are refused because the script can take the
 * task off a route that keeps dying; `model-unavailable` (401/403, an unknown model)
 * is refused because the script can stop resubmitting a key the gateway will refuse
 * identically. Only the four transports are ever counted as a dead route
 * (`ROUTE_HEALTH_FAMILIES` in `src/script.ts`) — a refused key buys a route switch,
 * never a verdict about the route. A cancellation and a real format gap keep the
 * null shape, so the report repair still owns them and no route is blamed for the
 * child's form. The receipt is otherwise the engine's own: every other property,
 * `dispose` included, is forwarded unchanged, and a settlement that resolves
 * normally is passed through untouched.
 * @param receipt - what `startActivation` returned.
 * @param spec - the activation spec the engine built (before the label rewrite).
 * @param lookupSession - resolves a child session id to its live session object.
 * @returns The receipt the engine should keep, or the original when it cannot be read.
 */
function refusedReceipt<T>(receipt: T, spec: ActivationSpecView, lookupSession: SessionLookup): T {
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
    // The engine's own consumer may be the only one; a refusal nobody awaited
    // must not become an unhandled rejection of the host process.
    guarded.catch(() => {})
    return new Proxy(activation as object, {
      get(target, property, receiver) {
        if (property === 'result') return guarded
        return Reflect.get(target, property, receiver)
      },
    }) as T
  } catch {
    // A receipt this seam cannot read keeps the engine's own promise: a routing
    // improvement is never worth breaking a child run.
    return receipt
  }
}

/** Resolve a child session id to the live session object, or nothing. */
type SessionLookup = (childId: string) => unknown

/**
 * The live-session lookup this seam uses: the host's session store, read the way
 * every other transcript read in this plugin reads it (`ctx.get('sessions')` —
 * the documented accessor, because `sessions` is not in this plugin's `inject`
 * list). The engine's own context is the one resolved from, since that is the
 * scope the child sessions are created in.
 * @param resolveService - the engine-context service resolver.
 * @returns A lookup that answers `undefined` instead of throwing.
 */
function sessionLookupFor(resolveService: (name: string) => unknown): SessionLookup {
  return (childId: string) => {
    try {
      const store = resolveService('sessions') as { get?: (id: string) => unknown } | undefined
      if (store === undefined || store === null || typeof store.get !== 'function') return undefined
      return store.get(childId) ?? undefined
    } catch {
      return undefined
    }
  }
}

/**
 * A view of the subagent seam whose `startActivation` rewrites each child's
 * label, records the child's terminal state, and refuses a transport death so the
 * guest can stop preferring that route (D-120). Every other member reaches the
 * real service. The real service object is never mutated.
 */
function labeledSubagents(subagents: object, outcomes: ChildOutcomeLog, lookupSession: SessionLookup): object {
  return new Proxy(subagents, {
    get(target, property, receiver) {
      if (property === 'startActivation') {
        const start = Reflect.get(target, property, receiver) as StartActivation
        return async (spec: ActivationSpecView) => {
          // The spec the underlying start sees: the engine's own, with the parent
          // hoisted to the flat level when the engine nested it under `request`
          // (the installed engine does). Every parent read below is on this copy.
          const activated = withActivationParent(spec)
          // The spawn window: from here until the receipt names the child, the
          // bridge cannot tell this child from a tool-spawned one, and the child's
          // first event beats every claim (the panel-fixes-37 double row). Marking
          // the parent lets the bridge hold unknown children across that window;
          // the receipt then claims the child by id. A spawn that fails releases
          // the window in the finally clause below.
          const parentId = specParentId(activated)
          if (parentId !== undefined) rememberPendingEngineSpawn(parentId)
          try {
            const receipt = await start.call(target, rewriteActivationLabel(activated))
            claimActivationChild(receipt)
            // Recorded from the engine's own receipt, and refused on a *copy*: the
            // ledger needs the settlement even when the guest is told it failed.
            observeActivation(outcomes, spec, receipt, lookupSession)
            return refusedReceipt(receipt, spec, lookupSession)
          } finally {
            if (parentId !== undefined) releasePendingEngineSpawn(parentId)
          }
        }
      }
      return Reflect.get(target, property, receiver)
    },
  })
}

/**
 * The twin engine's context: a minimal service holder resolved from the
 * injected engine's OWN context (`Service.ctx` — the scope the real engine
 * runs in), NOT from the plugin's context and NOT as a proxy. Two cordis
 * facts shape this: the plugin's context cannot see the engine bundle's
 * services at all (isolate scoping — only injected names bridge), and on any
 * cordis context a *property* read of a service is isolate-guarded while the
 * explicit `ctx.get(name)` resolution is not ("cannot get property … without
 * inject" vs the service itself). So each member is read as a property first
 * (how the engine's own `start()` reaches them once running) and falls back
 * to `ctx.get(name)`. `reflect.provide` is neutralized so the `Service` base
 * leaves the twin unregistered and the runtime's own `workflowEngine`
 * service untouched.
 */
function twinContext(injected: object, outcomes: ChildOutcomeLog): Context {
  const engineCtx = (injected as { ctx?: unknown }).ctx as
    | (Record<string, unknown> & { get?: (name: string) => unknown })
    | undefined
  if (engineCtx === undefined || typeof engineCtx !== 'object') {
    throw new Error('the injected engine carries no context (Service.ctx missing)')
  }
  const resolveService = (name: string): unknown => {
    try {
      const value = engineCtx[name]
      if (value !== undefined) return value
    } catch {
      // Property access is isolate-guarded on cordis contexts; the explicit
      // resolution API below is not.
    }
    return typeof engineCtx.get === 'function' ? engineCtx.get(name) : undefined
  }
  const subagents = resolveService('subagents')
  const holder = {
    subagents: subagents === null || typeof subagents !== 'object'
      ? subagents
      : labeledSubagents(subagents as object, outcomes, sessionLookupFor(resolveService)),
    ptcRuntime: resolveService('ptcRuntime'),
    sandboxPolicy: resolveService('sandboxPolicy'),
    workingDirectory: resolveService('workingDirectory'),
    events: resolveService('events'),
    logger: resolveService('logger'),
    reflect: { provide: () => {} },
  }
  return holder as unknown as Context
}

/** The published PTC engine's own DI marker (dsh-workflow-ptc `PtcWorkflowEngine.inject`). */
const PTC_ENGINE_INJECT = ['subagents', 'ptcRuntime', 'sandboxPolicy', 'workingDirectory']

/**
 * Whether the injected engine is the published PTC engine, recognized by its
 * own static DI marker on its constructor — deliberately not `instanceof`,
 * because the runtime and the plugin load the package as separate module
 * instances, and deliberately not bare constructor re-invocation, which would
 * also rebuild a test fake's class.
 */
function isPublishedPtcEngine(injected: object): boolean {
  const proto = Object.getPrototypeOf(injected) as object | null
  const Ctor = (proto === null ? undefined : (proto as { constructor?: unknown }).constructor) as unknown
  if (typeof Ctor !== 'function') return false
  const inject = (Ctor as { inject?: unknown }).inject
  return Array.isArray(inject)
    && inject.length === PTC_ENGINE_INJECT.length
    && PTC_ENGINE_INJECT.every((name, index) => inject[index] === name)
}

function buildTwin(
  injected: object,
  log: TeamEngineLog | undefined,
  outcomes: ChildOutcomeLog,
): WorkflowEngine | undefined {
  if (!isPublishedPtcEngine(injected)) return undefined
  const Ctor = Object.getPrototypeOf(injected)?.constructor
  try {
    const twin = new (Ctor as new (ctx: Context, config: Config) => WorkflowEngine)(
      twinContext(injected, outcomes),
      mirroredConfig(injected),
    )
    if (typeof twin.start === 'function') return twin
  } catch (error) {
    log?.warn(`team engine: the PTC engine twin could not be built on this context: ${error instanceof Error ? error.message : String(error)}`)
    return undefined
  }
  log?.warn('team engine: the PTC engine twin built without a start(); using the injected engine')
  return undefined
}

const twins = new WeakMap<object, WorkflowEngine>()

/**
 * The engine the plugin's runs execute on.
 *
 * When the runtime injected the published PTC engine, this is a twin of it
 * over a label-rewriting context view (cached per context — cordis may return
 * a derived view of the service per access, so the context, not the service
 * instance, is the stable identity); otherwise the injected engine is returned
 * unchanged, because the label rewrite is defined against the PTC host's
 * `startActivation` call and cannot be presumed elsewhere. Every fallback is
 * announced through `log` once per context, so a silently degraded display
 * name is observable in the log alone.
 * @param ctx - the plugin's runtime context; its `workflowEngine` is the contract.
 * @param log - optional host logger for the fallback announcements.
 * @returns the engine to start runs on.
 */
export function teamWorkflowEngine(ctx: Context, log?: TeamEngineLog): WorkflowEngine {
  const injected = (ctx as { workflowEngine?: unknown }).workflowEngine
  if (injected === null || typeof injected !== 'object'
    || typeof (injected as WorkflowEngine).start !== 'function') {
    return injected as WorkflowEngine
  }
  const cached = twins.get(ctx as object)
  if (cached !== undefined) return cached
  let engine = injected as WorkflowEngine
  if (isPublishedPtcEngine(injected as object)) {
    const twin = buildTwin(injected as object, log, childOutcomeLog(ctx))
    if (twin !== undefined) engine = twin
  } else {
    const Ctor = Object.getPrototypeOf(injected as object)?.constructor as { name?: string } | undefined
    log?.warn(`team engine: the injected workflowEngine is not the published PTC engine (constructor ${Ctor?.name ?? 'unknown'}); child labels stay engine-generated`)
  }
  twins.set(ctx as object, engine)
  return engine
}

/** The one method of the host logger the seam needs. */
export interface TeamEngineLog {
  warn(message: string): unknown
}

const outcomeLogs = new WeakMap<object, ChildOutcomeLog>()

/**
 * The child-outcome log this context's engine writes into.
 *
 * One log per context, created on first use and shared by the twin and the run
 * that drives it: `mark()` before a run and `since(mark)` after it are what make
 * the evidence per-run without giving every run its own engine. A context whose
 * engine the plugin does not decorate (a non-PTC engine, a bare unit-test
 * context) gets an empty log, so `since()` answers "no evidence" rather than
 * "nothing happened".
 * @param ctx - the plugin's runtime context, the same object passed to `teamWorkflowEngine`.
 * @returns The context's child-outcome log.
 */
export function childOutcomeLog(ctx: Context): ChildOutcomeLog {
  const key = ctx as object
  if (key === null || typeof key !== 'object') return emptyChildOutcomeLog()
  const cached = outcomeLogs.get(key)
  if (cached !== undefined) return cached
  const created = createChildOutcomeLog()
  outcomeLogs.set(key, created)
  return created
}

/**
 * The cause phrase for one child, as the memory archive needs it: `undefined` when
 * this run recorded nothing for that child.
 * @param log - the context's child-outcome log.
 * @param childId - the child session id the engine reported.
 * @returns A bounded one-line cause, or `undefined`.
 */
export function childOutcomeCause(log: ChildOutcomeLog, childId: string | undefined): string | undefined {
  if (childId === undefined) return undefined
  const outcome: ChildOutcome | undefined = log.of(childId)
  return outcome === undefined ? undefined : childStopPhrase(outcome)
}
