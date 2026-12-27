import { createWorkflowEngine } from './workflow-engine.js';
import { HARD_LIMITS } from './config.js';
import { childDeathRejection, childStopPhrase, createChildOutcomeLog, emptyChildOutcomeLog, roleOfChildTitle } from './child-outcomes.js';
import { sessionPosition, sessionVerdict } from './child-evidence.js';
import { rememberOwnedChild, releasePendingEngineSpawn, rememberPendingEngineSpawn, } from './records.js';
export const CHILD_LABEL_LIMIT = 48;
const LABEL_ELLIPSIS = '…';
function promptBlocks(spec) {
    return Array.isArray(spec.prompt) ? spec.prompt : undefined;
}
function specRouteOptions(spec) {
    return spec.agentOptions;
}
function withActivationParent(spec) {
    return spec;
}
export function childLabelFromPrompt(prompt, fallback) {
    if (typeof prompt !== 'string')
        return fallback;
    const newline = prompt.indexOf('\n');
    const line = (newline === -1 ? prompt : prompt.slice(0, newline)).trim();
    if (line === '')
        return fallback;
    const characters = Array.from(line);
    if (characters.length <= CHILD_LABEL_LIMIT)
        return line;
    return `${characters.slice(0, CHILD_LABEL_LIMIT).join('')}${LABEL_ELLIPSIS}`;
}
export function rewriteActivationLabel(spec) {
    const blocks = promptBlocks(spec);
    const first = Array.isArray(blocks)
        ? blocks.find(block => typeof block?.text === 'string')
        : undefined;
    const label = childLabelFromPrompt(first?.text, spec.label);
    return label === spec.label ? spec : { ...spec, label };
}
function legacyEngine(ctx) {
    try {
        const direct = ctx.workflowEngine;
        if (direct !== null && typeof direct === 'object'
            && typeof direct.start === 'function') {
            return direct;
        }
    }
    catch {
    }
    try {
        const holder = ctx;
        if (typeof holder.get === 'function') {
            const viaGet = holder.get.call(ctx, 'workflowEngine');
            if (viaGet !== null && typeof viaGet === 'object'
                && typeof viaGet.start === 'function') {
                return viaGet;
            }
        }
    }
    catch {
    }
    return undefined;
}
export function workflowEngineMaxTotalAgents(ctx) {
    const injected = legacyEngine(ctx);
    if (injected === undefined)
        return HARD_LIMITS.maxTotalAgents;
    const config = injected.config;
    const configured = config === null || typeof config !== 'object' ? undefined : config['maxTotalAgents'];
    return typeof configured === 'number' && Number.isSafeInteger(configured) && configured > 0
        ? configured
        : HARD_LIMITS.maxTotalAgents;
}
function resolveService(ctx, name) {
    try {
        const value = ctx[name];
        if (value !== undefined)
            return value;
    }
    catch {
    }
    try {
        const holder = ctx;
        return typeof holder.get === 'function' ? holder.get.call(ctx, name) : undefined;
    }
    catch {
        return undefined;
    }
}
export function subagentPoolCapacity(ctx, agent) {
    try {
        const runtime = resolveService(ctx, 'subagents');
        if (runtime === null || typeof runtime !== 'object')
            return undefined;
        const capacityOf = runtime.capacityOf;
        if (typeof capacityOf === 'function') {
            try {
                const observed = capacityOf.call(runtime, agent);
                const limit = observed === undefined ? undefined : observed.limit;
                if (typeof limit === 'number' && Number.isSafeInteger(limit) && limit > 0)
                    return limit;
            }
            catch {
            }
        }
        const configured = runtime.maxActiveSubagents;
        return typeof configured === 'number' && Number.isSafeInteger(configured) && configured > 0
            ? configured
            : undefined;
    }
    catch {
        return undefined;
    }
}
function specParentId(spec) {
    try {
        const parent = spec['parent'];
        if (parent === null || typeof parent !== 'object')
            return undefined;
        const direct = parent['id'];
        if (typeof direct === 'string' && direct.trim() !== '')
            return direct;
        const session = parent['session'];
        const nested = session === null || typeof session !== 'object'
            ? undefined
            : session['id'];
        return typeof nested === 'string' && nested.trim() !== '' ? nested : undefined;
    }
    catch {
        return undefined;
    }
}
function claimActivationChild(receipt) {
    try {
        const childId = field(receipt, 'childId');
        if (childId !== undefined)
            rememberOwnedChild(childId);
    }
    catch {
    }
}
function field(value, key) {
    try {
        if (value === null || typeof value !== 'object')
            return undefined;
        const read = value[key];
        return typeof read === 'string' ? read : undefined;
    }
    catch {
        return undefined;
    }
}
function requestedRoute(spec) {
    const agentOptions = specRouteOptions(spec);
    const provider = typeof agentOptions?.provider === 'string' ? agentOptions.provider : undefined;
    const model = typeof agentOptions?.model === 'string' ? agentOptions.model : undefined;
    if (provider !== undefined && model !== undefined)
        return `${provider}/${model}`;
    return model ?? 'inherit';
}
export function activationFacts(spec) {
    return { title: promptTitle(spec), route: requestedRoute(spec) };
}
function promptTitle(spec) {
    const blocks = promptBlocks(spec);
    const first = Array.isArray(blocks) ? blocks.find(block => typeof block?.text === 'string') : undefined;
    const text = typeof first?.text === 'string' ? first.text : '';
    const cut = text.indexOf('\n');
    return (cut === -1 ? text : text.slice(0, cut)).trim();
}
function terminalFacts(settled, session, position) {
    const stopReason = field(settled, 'stopReason') ?? 'completed';
    const engineDiagnostic = field(settled, 'diagnostic');
    const verdict = stopReason === 'completed' ? undefined : sessionVerdict(session, position);
    const detail = engineDiagnostic ?? verdict?.failure?.message;
    return {
        stopReason,
        ...detail === undefined ? {} : { diagnostic: detail },
        ...verdict?.failure?.code === undefined ? {} : { code: verdict.failure.code },
    };
}
function observeActivation(outcomes, spec, receipt, lookupSession) {
    try {
        const activation = (receipt === null || typeof receipt !== 'object' ? undefined : receipt);
        const result = activation?.result;
        if (result === null || typeof result !== 'object' || typeof result.then !== 'function')
            return;
        const childId = field(activation, 'childId');
        const { title, route } = activationFacts(spec);
        const identity = roleOfChildTitle(title);
        const label = typeof spec.label === 'string' ? spec.label : undefined;
        const session = childId === undefined ? undefined : lookupSession(childId);
        const position = sessionPosition(session);
        const base = {
            ...childId === undefined ? {} : { childId },
            ...label === undefined ? {} : { label },
            ...identity === undefined ? {} : { role: identity.role, attempt: identity.attempt },
            route,
        };
        const record = (outcome) => {
            try {
                outcomes.add({ ...base, ...outcome });
            }
            catch {
            }
        };
        void result.then(settled => { record(terminalFacts(settled, session, position)); }, (error) => {
            record({ stopReason: 'rejected', diagnostic: error instanceof Error ? error.message : String(error) });
        });
    }
    catch {
    }
}
function refusedReceipt(receipt, lookupSession) {
    try {
        const activation = (receipt === null || typeof receipt !== 'object' ? undefined : receipt);
        const result = activation?.result;
        if (result === null || typeof result !== 'object' || typeof result.then !== 'function')
            return receipt;
        const childId = field(activation, 'childId');
        const session = childId === undefined ? undefined : lookupSession(childId);
        const position = sessionPosition(session);
        const guarded = Promise.resolve(result).then(settled => {
            const rejection = childDeathRejection(terminalFacts(settled, session, position));
            if (rejection !== undefined)
                throw new Error(rejection);
            return settled;
        });
        guarded.catch(() => { });
        return new Proxy(activation, {
            get(target, property, receiver) {
                if (property === 'result')
                    return guarded;
                return Reflect.get(target, property, receiver);
            },
        });
    }
    catch {
        return receipt;
    }
}
function sessionLookupFor(resolve) {
    return (childId) => {
        try {
            const store = resolve('sessions');
            if (store === undefined || store === null || typeof store.get !== 'function')
                return undefined;
            return store.get(childId) ?? undefined;
        }
        catch {
            return undefined;
        }
    };
}
const engines = new WeakMap();
export function teamWorkflowEngine(ctx, log) {
    const legacy = legacyEngine(ctx);
    if (legacy !== undefined)
        return legacy;
    const key = ctx;
    const cached = engines.get(key);
    if (cached !== undefined)
        return cached;
    const outcomes = childOutcomeLog(ctx);
    const resolve = (name) => resolveService(ctx, name);
    const lookupSession = sessionLookupFor(resolve);
    const host = {
        startActivation: async (spec) => {
            const subagents = resolveService(ctx, 'subagents');
            if (subagents === null || subagents === undefined || typeof subagents.startActivation !== 'function') {
                throw new Error('subagents service is unavailable');
            }
            const activated = rewriteActivationLabel(withActivationParent(spec));
            const parentId = specParentId(activated);
            if (parentId !== undefined)
                rememberPendingEngineSpawn(parentId);
            try {
                const receipt = await subagents.startActivation(activated);
                claimActivationChild(receipt);
                observeActivation(outcomes, spec, receipt, lookupSession);
                return refusedReceipt(receipt, lookupSession);
            }
            finally {
                if (parentId !== undefined)
                    releasePendingEngineSpawn(parentId);
            }
        },
        emit: (eventName, ...args) => {
            try {
                const emitter = ctx;
                if (typeof emitter.emit === 'function')
                    emitter.emit.call(ctx, eventName, ...args);
            }
            catch (error) {
                log?.warn?.(`team engine: a workflow event listener failed for ${eventName}: ${error instanceof Error ? error.message : String(error)}`);
            }
        },
        ...log === undefined ? {} : { logger: log },
    };
    const engine = createWorkflowEngine(host, {
        maxTotalAgents: HARD_LIMITS.maxTotalAgents,
        maxItemsPerCall: 4096,
        syncTimeoutMs: 5000,
    });
    engines.set(key, engine);
    return engine;
}
const outcomeLogs = new WeakMap();
export function childOutcomeLog(ctx) {
    const key = ctx;
    if (key === null || typeof key !== 'object')
        return emptyChildOutcomeLog();
    const cached = outcomeLogs.get(key);
    if (cached !== undefined)
        return cached;
    const created = createChildOutcomeLog();
    outcomeLogs.set(key, created);
    return created;
}
export function childOutcomeCause(log, childId) {
    if (childId === undefined)
        return undefined;
    const outcome = log.of(childId);
    return outcome === undefined ? undefined : childStopPhrase(outcome);
}
//# sourceMappingURL=team-engine.js.map