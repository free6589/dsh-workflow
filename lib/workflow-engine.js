import { randomUUID } from 'node:crypto';
import { availableParallelism } from 'node:os';
import vm from 'node:vm';
export class WorkflowError extends Error {
    code;
    fatal;
    constructor(message, code, options) {
        super(message, options);
        this.name = 'WorkflowError';
        this.code = code;
        this.fatal = true;
    }
}
export function isFatalWorkflowError(error) {
    return error instanceof WorkflowError && error.fatal;
}
export class MaterializeError extends Error {
    path;
    reason;
    constructor(path, reason) {
        super(`${path}: ${reason}`);
        this.name = 'MaterializeError';
        this.path = path;
        this.reason = reason;
    }
}
function renderThrown(error) {
    try {
        const record = error;
        const stack = record?.stack;
        if (typeof stack === 'string' && stack.length > 0)
            return stack;
        const message = record?.message;
        if (typeof message === 'string' && message.length > 0)
            return message;
        return String(error);
    }
    catch {
        return '[unrenderable thrown value]';
    }
}
function hasPlainPrototype(value) {
    const prototype = Object.getPrototypeOf(value);
    if (prototype === null)
        return true;
    if (typeof prototype !== 'object' || prototype === null)
        return false;
    return Object.getPrototypeOf(prototype) === null;
}
export function materializeFromRealm(value, root = 'value') {
    if (value === undefined)
        return undefined;
    try {
        return materialize(value, root, new Set());
    }
    catch (error) {
        if (error instanceof MaterializeError)
            throw error;
        throw new MaterializeError(root, `reading the value threw: ${renderThrown(error)}`);
    }
}
function materialize(value, path, seen) {
    switch (typeof value) {
        case 'boolean':
        case 'string':
            return value;
        case 'number':
            if (!Number.isFinite(value))
                throw new MaterializeError(path, 'non-finite numbers are not JSON data');
            return value;
        case 'bigint':
            throw new MaterializeError(path, 'bigints are not JSON data');
        case 'function':
            throw new MaterializeError(path, 'functions are not plain JSON data');
        case 'symbol':
            throw new MaterializeError(path, 'symbols are not plain JSON data');
        case 'undefined':
            throw new MaterializeError(path, 'undefined is not JSON data');
        case 'object':
            break;
    }
    if (value === null)
        return null;
    const objectValue = value;
    if (seen.has(objectValue))
        throw new MaterializeError(path, 'circular references are not JSON data');
    seen.add(objectValue);
    try {
        if (Array.isArray(objectValue))
            return materializeArray(objectValue, path, seen);
        return materializeObject(objectValue, path, seen);
    }
    finally {
        seen.delete(objectValue);
    }
}
function materializeArray(value, path, seen) {
    const out = [];
    for (let index = 0; index < value.length; index++) {
        if (!(index in value))
            throw new MaterializeError(`${path}[${index}]`, 'sparse arrays are not JSON data');
        out.push(materialize(value[index], `${path}[${index}]`, seen));
    }
    for (const key of Object.keys(value)) {
        const index = Number(key);
        if (!Number.isInteger(index) || index < 0 || index >= value.length) {
            throw new MaterializeError(`${path}.${key}`, 'arrays with non-index properties are not JSON data');
        }
    }
    if (Object.getOwnPropertySymbols(value).length > 0) {
        throw new MaterializeError(path, 'symbol-keyed properties are not plain JSON data');
    }
    return out;
}
function materializeObject(value, path, seen) {
    if (!hasPlainPrototype(value)) {
        throw new MaterializeError(path, 'only plain objects and arrays are JSON data (exotic prototype)');
    }
    if (Object.getOwnPropertySymbols(value).length > 0) {
        throw new MaterializeError(path, 'symbol-keyed properties are not plain JSON data');
    }
    const out = {};
    for (const key of Object.keys(value)) {
        Object.defineProperty(out, key, {
            value: materialize(value[key], `${path}.${key}`, seen),
            enumerable: true,
            writable: true,
            configurable: true,
        });
    }
    return out;
}
const META_FIELDS = new Set(['name', 'description', 'phases']);
export function validateWorkflowMeta(value) {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        throw new WorkflowError('invalid meta: meta must be an object', 'META_INVALID');
    }
    const record = value;
    const violations = [];
    for (const key of Object.keys(record)) {
        if (!META_FIELDS.has(key))
            violations.push(`meta.${key} is not a recognized field (name/description/phases)`);
    }
    if (typeof record.name !== 'string' || record.name.length === 0)
        violations.push('meta.name must be a non-empty string');
    if (typeof record.description !== 'string' || record.description.length === 0) {
        violations.push('meta.description must be a non-empty string');
    }
    const phases = [];
    if (record.phases !== undefined) {
        if (!Array.isArray(record.phases))
            violations.push('meta.phases must be an array');
        else {
            record.phases.forEach((phase, index) => {
                if (typeof phase !== 'object' || phase === null || Array.isArray(phase)) {
                    violations.push(`meta.phases[${index}] must be an object`);
                    return;
                }
                const entry = phase;
                for (const key of Object.keys(entry)) {
                    if (key !== 'title' && key !== 'detail')
                        violations.push(`meta.phases[${index}].${key} is not a recognized field`);
                }
                if (typeof entry.title !== 'string' || entry.title.length === 0) {
                    violations.push(`meta.phases[${index}].title must be a non-empty string`);
                }
                if (entry.detail !== undefined && typeof entry.detail !== 'string') {
                    violations.push(`meta.phases[${index}].detail must be a string`);
                }
                if (typeof entry.title === 'string' && entry.title.length > 0) {
                    if (entry.detail === undefined)
                        phases.push({ title: entry.title });
                    else if (typeof entry.detail === 'string')
                        phases.push({ title: entry.title, detail: entry.detail });
                }
            });
        }
    }
    if (violations.length > 0)
        throw new WorkflowError(`invalid meta: ${violations.join('; ')}`, 'META_INVALID');
    return {
        name: record.name,
        description: record.description,
        phases,
    };
}
const SUPPORTED_AGENT_OPTIONS = new Set(['label', 'phase', 'schema', 'provider', 'model']);
const DEFERRED_AGENT_OPTIONS = new Set(['effort', 'isolation', 'agentType']);
const CONSTRAINT_KEYWORDS = new Set(['type', 'oneOf', 'properties', 'required', 'additionalProperties', 'items', 'enum', 'const']);
const ANNOTATION_KEYWORDS = new Set(['description', 'title', 'default', 'examples']);
const SCHEMA_TYPES = ['object', 'array', 'string', 'number', 'integer', 'boolean', 'null'];
const ONE_OF_SIBLING_KEYWORDS = ['properties', 'required', 'additionalProperties', 'items', 'enum', 'const'];
const KEYWORD_TYPES = {
    properties: ['object'],
    required: ['object'],
    additionalProperties: ['object'],
    items: ['array'],
    enum: ['string', 'number', 'integer', 'boolean', 'null'],
    const: ['string', 'number', 'integer', 'boolean', 'null'],
};
function isPlainObject(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function isJsonNumber(value) {
    return typeof value === 'number' && Number.isFinite(value) && !Object.is(value, -0);
}
function isSchemaType(value) {
    return typeof value === 'string' && SCHEMA_TYPES.includes(value);
}
function scalarMatches(type, value) {
    switch (type) {
        case 'string':
            return typeof value === 'string';
        case 'number':
            return isJsonNumber(value);
        case 'integer':
            return isJsonNumber(value) && Number.isInteger(value);
        case 'boolean':
            return typeof value === 'boolean';
        case 'null':
            return value === null;
        default:
            return false;
    }
}
class SchemaSubsetError extends Error {
    constructor(violations) {
        super(`unsupported JSON schema: ${violations.join('; ')}`);
        this.name = 'SchemaSubsetError';
    }
}
function validateSchemaNode(node, path, violations) {
    if (!isPlainObject(node)) {
        violations.push(`${path} must be a schema object`);
        return;
    }
    for (const key of Object.keys(node)) {
        if (CONSTRAINT_KEYWORDS.has(key) || ANNOTATION_KEYWORDS.has(key))
            continue;
        violations.push(`${path}.${key} is not a supported keyword (subset: type/oneOf/properties/required/additionalProperties/items/enum/const + annotations)`);
    }
    if (Object.hasOwn(node, 'description') && typeof node.description !== 'string') {
        violations.push(`${path}.description must be a string`);
    }
    if (Object.hasOwn(node, 'title') && typeof node.title !== 'string')
        violations.push(`${path}.title must be a string`);
    const hasType = Object.hasOwn(node, 'type');
    const hasOneOf = Object.hasOwn(node, 'oneOf');
    if (hasType && hasOneOf) {
        violations.push(`${path} cannot declare both type and oneOf`);
        return;
    }
    if (!hasType && !hasOneOf) {
        for (const key of ONE_OF_SIBLING_KEYWORDS) {
            if (Object.hasOwn(node, key))
                violations.push(`${path}.${key} requires type or oneOf`);
        }
        return;
    }
    if (hasOneOf) {
        for (const key of ONE_OF_SIBLING_KEYWORDS) {
            if (Object.hasOwn(node, key))
                violations.push(`${path}.${key} is not supported beside oneOf`);
        }
        const oneOf = node.oneOf;
        if (!Array.isArray(oneOf) || oneOf.length < 2) {
            violations.push(`${path}.oneOf must be an array of at least two schemas`);
            return;
        }
        oneOf.forEach((branch, index) => {
            validateSchemaNode(branch, `${path}.oneOf[${index}]`, violations);
        });
        return;
    }
    const type = node.type;
    if (!isSchemaType(type)) {
        violations.push(Array.isArray(type)
            ? `${path}.type must be a single type string (type arrays are not supported)`
            : `${path}.type must be one of ${SCHEMA_TYPES.join('/')}`);
        return;
    }
    for (const [key, types] of Object.entries(KEYWORD_TYPES)) {
        if (Object.hasOwn(node, key) && !types.includes(type)) {
            violations.push(`${path}.${key} is not supported on type "${type}"`);
        }
    }
    switch (type) {
        case 'object': {
            const properties = node.properties;
            if (Object.hasOwn(node, 'properties')) {
                if (!isPlainObject(properties))
                    violations.push(`${path}.properties must be an object of schemas`);
                else {
                    for (const [name, schema] of Object.entries(properties)) {
                        validateSchemaNode(schema, `${path}.properties.${name}`, violations);
                    }
                }
            }
            if (Object.hasOwn(node, 'required')) {
                const required = node.required;
                if (!Array.isArray(required) || required.some(entry => typeof entry !== 'string')) {
                    violations.push(`${path}.required must be an array of strings`);
                }
                else {
                    const declared = isPlainObject(properties) ? properties : {};
                    for (const key of required) {
                        if (typeof key === 'string' && !Object.hasOwn(declared, key)) {
                            violations.push(`${path}.required names "${key}" which is not in properties`);
                        }
                    }
                }
            }
            if (Object.hasOwn(node, 'additionalProperties') && typeof node.additionalProperties !== 'boolean') {
                violations.push(`${path}.additionalProperties must be a boolean`);
            }
            break;
        }
        case 'array':
            if (Object.hasOwn(node, 'items'))
                validateSchemaNode(node.items, `${path}.items`, violations);
            break;
        default: {
            const hasEnum = Object.hasOwn(node, 'enum');
            const allowed = hasEnum ? node.enum : undefined;
            const enumValid = Array.isArray(allowed) && allowed.length > 0 && allowed.every(entry => scalarMatches(type, entry));
            if (hasEnum && !enumValid)
                violations.push(`${path}.enum must be a non-empty array of ${type} values`);
            if (Object.hasOwn(node, 'const')) {
                const declaredConst = node.const;
                if (!scalarMatches(type, declaredConst)) {
                    violations.push(`${path}.const must be a ${type} value`);
                }
                else if (enumValid && Array.isArray(allowed) && !allowed.some(entry => Object.is(entry, declaredConst))) {
                    violations.push(`${path}.const must be one of ${path}.enum when both are declared`);
                }
            }
            break;
        }
    }
}
function assertObjectJsonSchema(schema) {
    const violations = [];
    validateSchemaNode(schema, 'schema', violations);
    if (violations.length === 0 && (!isPlainObject(schema) || !Object.hasOwn(schema, 'type') || schema.type !== 'object')) {
        violations.push('schema.type must be "object" (structured output is object-rooted)');
    }
    if (violations.length > 0)
        throw new SchemaSubsetError(violations);
}
function matchesSchema(value, schema) {
    if (Object.hasOwn(schema, 'oneOf')) {
        const branches = schema.oneOf;
        if (!Array.isArray(branches))
            return false;
        let matched = 0;
        for (const branch of branches) {
            if (!isPlainObject(branch))
                return false;
            if (matchesSchema(value, branch)) {
                matched += 1;
                if (matched > 1)
                    return false;
            }
        }
        return matched === 1;
    }
    if (Object.hasOwn(schema, 'enum')) {
        const allowed = schema.enum;
        if (!Array.isArray(allowed) || !allowed.some(entry => Object.is(entry, value)))
            return false;
    }
    if (Object.hasOwn(schema, 'const') && !Object.is(schema.const, value))
        return false;
    switch (schema.type) {
        case 'object': {
            if (!isPlainObject(value))
                return false;
            const properties = isPlainObject(schema.properties) ? schema.properties : {};
            if (Array.isArray(schema.required)) {
                for (const key of schema.required) {
                    if (typeof key === 'string' && !Object.hasOwn(value, key))
                        return false;
                }
            }
            for (const [key, entry] of Object.entries(value)) {
                if (Object.hasOwn(properties, key)) {
                    const propertySchema = properties[key];
                    if (!isPlainObject(propertySchema) || !matchesSchema(entry, propertySchema))
                        return false;
                }
                else if (schema.additionalProperties === false) {
                    return false;
                }
            }
            return true;
        }
        case 'array': {
            if (!Array.isArray(value))
                return false;
            if (Object.hasOwn(schema, 'items')) {
                const items = schema.items;
                if (!isPlainObject(items))
                    return false;
                for (const entry of value) {
                    if (!matchesSchema(entry, items))
                        return false;
                }
            }
            return true;
        }
        case 'string':
            return typeof value === 'string';
        case 'number':
            return isJsonNumber(value);
        case 'integer':
            return isJsonNumber(value) && Number.isInteger(value);
        case 'boolean':
            return typeof value === 'boolean';
        case 'null':
            return value === null;
        default:
            return false;
    }
}
const OUTPUT_FORMAT_PREFIX = '\n\nOUTPUT FORMAT: reply with ONLY a single JSON object (no prose, no markdown outside the JSON) that satisfies this JSON Schema:\n';
function tryParseJson(text) {
    try {
        const value = JSON.parse(text);
        return { ok: true, value };
    }
    catch {
        return { ok: false };
    }
}
function balancedObjectAt(text, start) {
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let index = start; index < text.length; index++) {
        const char = text.charAt(index);
        if (inString) {
            if (escaped) {
                escaped = false;
                continue;
            }
            if (char === '\\') {
                escaped = true;
                continue;
            }
            if (char === '"')
                inString = false;
            continue;
        }
        if (char === '"') {
            inString = true;
            continue;
        }
        if (char === '{')
            depth += 1;
        else if (char === '}') {
            depth -= 1;
            if (depth === 0)
                return text.slice(start, index + 1);
        }
    }
    return undefined;
}
function scanBraceJson(text) {
    let start = text.indexOf('{');
    while (start !== -1) {
        const candidate = balancedObjectAt(text, start);
        if (candidate !== undefined) {
            const parsed = tryParseJson(candidate);
            if (parsed.ok)
                return parsed;
        }
        start = text.indexOf('{', start + 1);
    }
    return { ok: false };
}
function extractJsonValue(text) {
    const trimmed = text.trim();
    if (trimmed.length > 0) {
        const whole = tryParseJson(trimmed);
        if (whole.ok)
            return whole;
    }
    const fencePattern = /```(?:json)?\s*([\s\S]*?)```/gi;
    for (const match of text.matchAll(fencePattern)) {
        const content = match[1];
        if (content === undefined)
            continue;
        const parsed = tryParseJson(content.trim());
        if (parsed.ok)
            return parsed;
    }
    return scanBraceJson(text);
}
function defaultLabel(prompt) {
    const newline = prompt.indexOf('\n');
    const line = newline === -1 ? prompt : prompt.slice(0, newline);
    return line.length <= 48 ? line : `${line.slice(0, 47)}…`;
}
function outputText(blocks) {
    return blocks
        .filter(block => block.type === 'text')
        .map(block => (typeof block.text === 'string' ? block.text : ''))
        .join('');
}
function resolveLimit(value, fallback, name) {
    if (value === undefined)
        return fallback;
    if (!Number.isSafeInteger(value) || value < 1) {
        throw new WorkflowError(`${name} must be a positive safe integer`, 'INVALID_ARGUMENT');
    }
    return value;
}
function resolveConcurrency(value) {
    if (value === undefined || value === 0)
        return Math.min(16, Math.max(1, availableParallelism() - 2));
    if (!Number.isSafeInteger(value) || value < 0) {
        throw new WorkflowError('maxConcurrentAgents must be a non-negative safe integer', 'INVALID_ARGUMENT');
    }
    return value;
}
function resolveEngineConfig(options) {
    const provider = options.provider ?? 'spawn';
    const maxConcurrentAgents = resolveConcurrency(options.maxConcurrentAgents);
    const maxTotalAgents = resolveLimit(options.maxTotalAgents, 1000, 'maxTotalAgents');
    const maxItemsPerCall = resolveLimit(options.maxItemsPerCall, 4096, 'maxItemsPerCall');
    const syncTimeoutMs = options.syncTimeoutMs ?? 5000;
    if (!Number.isFinite(syncTimeoutMs) || syncTimeoutMs <= 0) {
        throw new WorkflowError('syncTimeoutMs must be a positive finite number', 'INVALID_ARGUMENT');
    }
    return { provider, maxConcurrentAgents, maxTotalAgents, maxItemsPerCall, syncTimeoutMs };
}
class WorkflowRunImpl {
    id;
    meta;
    result;
    host;
    config;
    request;
    compiled;
    maxTotalAgents;
    info;
    context;
    abortController = new AbortController();
    active = new Map();
    slotWaiters = [];
    disposePromises = new Map();
    pendingCleanups = new Set();
    cancelPromise;
    resolveCancel = () => { };
    resultPromise;
    resolveResult = () => { };
    begun;
    resolveBegun = () => { };
    onExternalAbort = () => {
        this.cancel();
    };
    cancelled = false;
    cancelReason = '';
    settled = false;
    started = 0;
    activeSlots = 0;
    currentPhase;
    drivePromise;
    disposePromise;
    constructor(host, config, request, meta, compiled, id, maxTotalAgents, args) {
        this.host = host;
        this.config = config;
        this.request = request;
        this.meta = meta;
        this.compiled = compiled;
        this.id = id;
        this.maxTotalAgents = maxTotalAgents;
        this.info = { id, meta };
        this.cancelPromise = new Promise(resolve => {
            this.resolveCancel = resolve;
        });
        this.resultPromise = new Promise(resolve => {
            this.resolveResult = resolve;
        });
        this.result = this.resultPromise;
        this.begun = new Promise(resolve => {
            this.resolveBegun = resolve;
        });
        const globals = {
            agent: Object.freeze((prompt, opts) => this.contain(this.agent(prompt, opts))),
            parallel: Object.freeze((thunks) => this.contain(this.parallel(thunks))),
            pipeline: Object.freeze((items, ...stages) => this.contain(this.pipeline(items, stages))),
            phase: Object.freeze((title) => {
                this.phase(title);
            }),
            log: Object.freeze((message) => {
                this.log(message);
            }),
            args,
        };
        this.context = vm.createContext(globals, { name: `workflow:${meta.name}` });
    }
    launch() {
        this.emit('workflow/start', this.info);
        this.begin();
    }
    cancel(reason = 'workflow cancelled') {
        if (this.cancelled)
            return;
        this.cancelled = true;
        this.cancelReason = reason;
        this.abortController.abort(reason);
        this.resolveCancel();
        for (const entry of this.active.values()) {
            void this.ensureDispose(entry.activation);
            this.endAgent(entry, 'cancelled');
        }
        if (!this.settled) {
            this.settle({
                value: null,
                stopReason: 'cancelled',
                error: `workflow run cancelled: ${reason}`,
                agentsStarted: this.started,
            });
        }
    }
    dispose() {
        this.cancel('workflow disposed');
        if (this.disposePromise === undefined)
            this.disposePromise = this.finishCleanup();
        return this.disposePromise;
    }
    begin() {
        const signal = this.request.signal;
        if (signal !== undefined) {
            signal.addEventListener('abort', this.onExternalAbort, { once: true });
            if (signal.aborted)
                this.cancel();
        }
        this.drivePromise = this.drive();
        void this.drivePromise.then(result => {
            this.settle(result);
        });
        this.resolveBegun();
    }
    async finishCleanup() {
        await this.begun;
        const running = this.drivePromise;
        if (running !== undefined)
            await running.catch(() => { });
        const awaited = new Set();
        for (;;) {
            const batch = [];
            for (const pending of this.pendingCleanups) {
                if (awaited.has(pending))
                    continue;
                awaited.add(pending);
                batch.push(pending);
            }
            for (const [activation, task] of this.disposePromises) {
                if (awaited.has(activation))
                    continue;
                awaited.add(activation);
                batch.push(task);
            }
            if (batch.length === 0)
                break;
            await Promise.all(batch);
        }
    }
    emit(eventName, ...args) {
        const emit = this.host.emit;
        if (emit === undefined)
            return;
        try {
            emit.call(this.host, eventName, ...args);
        }
        catch (error) {
            this.warn(`workflow event listener failed for ${eventName}: ${renderThrown(error)}`);
        }
    }
    warn(message) {
        try {
            this.host.logger?.warn(message);
        }
        catch {
            return;
        }
    }
    settle(result) {
        if (this.settled)
            return;
        this.settled = true;
        const signal = this.request.signal;
        if (signal !== undefined)
            signal.removeEventListener('abort', this.onExternalAbort);
        this.resolveResult(result);
        this.emit('workflow/end', this.info, {
            stopReason: result.stopReason,
            ...(result.error !== undefined ? { error: result.error } : {}),
            agentsStarted: result.agentsStarted,
        });
    }
    contain(promise) {
        promise.catch(() => { });
        return promise;
    }
    async drive() {
        if (this.cancelled) {
            return {
                value: null,
                stopReason: 'cancelled',
                error: `workflow run cancelled: ${this.cancelReason}`,
                agentsStarted: this.started,
            };
        }
        try {
            const raw = await this.compiled.runInContext(this.context, { timeout: this.config.syncTimeoutMs });
            let value;
            try {
                value = raw === undefined ? null : materializeFromRealm(raw, 'workflow result');
            }
            catch (error) {
                if (error instanceof MaterializeError) {
                    const failure = new WorkflowError(`the workflow's return value is not plain JSON data — ${error.message}. Return only JSON-serializable objects/arrays/scalars.`, 'RESULT_UNSERIALIZABLE', { cause: error });
                    return {
                        value: null,
                        stopReason: 'error',
                        error: `RESULT_UNSERIALIZABLE: ${renderThrown(failure)}`,
                        agentsStarted: this.started,
                    };
                }
                throw error;
            }
            return { value, stopReason: 'completed', agentsStarted: this.started };
        }
        catch (error) {
            return { value: null, stopReason: 'error', error: renderThrown(error), agentsStarted: this.started };
        }
    }
    acquireSlot() {
        if (this.activeSlots < this.config.maxConcurrentAgents) {
            this.activeSlots += 1;
            return Promise.resolve();
        }
        return new Promise(resolve => {
            this.slotWaiters.push(() => {
                this.activeSlots += 1;
                resolve();
            });
        });
    }
    releaseSlot() {
        this.activeSlots -= 1;
        const next = this.slotWaiters.shift();
        if (next !== undefined)
            next();
    }
    ensureDispose(activation) {
        const existing = this.disposePromises.get(activation);
        if (existing !== undefined)
            return existing;
        let pending;
        try {
            pending = Promise.resolve(activation.dispose());
        }
        catch (error) {
            this.warn(`workflow agent dispose failed: ${renderThrown(error)}`);
            pending = Promise.resolve();
        }
        const task = pending.catch(error => {
            this.warn(`workflow agent dispose failed: ${renderThrown(error)}`);
        });
        this.disposePromises.set(activation, task);
        return task;
    }
    endAgent(entry, outcome) {
        if (entry.ended)
            return;
        entry.ended = true;
        this.active.delete(entry.info.seq);
        this.emit('workflow/agent-end', this.info, { ...entry.info, outcome });
    }
    async agent(rawPrompt, rawOpts) {
        if (this.cancelled)
            throw new WorkflowError('workflow run cancelled', 'CANCELLED');
        if (typeof rawPrompt !== 'string' || rawPrompt.length === 0) {
            throw new WorkflowError('agent() requires a non-empty prompt string', 'INVALID_ARGUMENT');
        }
        const opts = this.readAgentOptions(rawOpts);
        if (this.started >= this.maxTotalAgents) {
            throw new WorkflowError(`this run reached its total agent cap (${this.maxTotalAgents}) — a runaway-loop backstop; raise the applicable maxTotalAgents limit if the scale is intentional`, 'AGENT_CAP');
        }
        this.started += 1;
        const seq = this.started;
        const label = opts.label ?? defaultLabel(rawPrompt);
        const phase = opts.phase ?? this.currentPhase;
        await this.acquireSlot();
        try {
            if (this.cancelled)
                throw new WorkflowError('workflow run cancelled', 'CANCELLED');
            const promptText = opts.schema === undefined
                ? rawPrompt
                : rawPrompt + OUTPUT_FORMAT_PREFIX + JSON.stringify(opts.schema);
            const agentOptions = {
                ...(opts.provider !== undefined ? { provider: opts.provider } : {}),
                ...(opts.model !== undefined ? { model: opts.model } : {}),
            };
            const spec = {
                provider: this.request.subagentProvider ?? this.config.provider,
                label,
                prompt: [{ type: 'text', text: promptText }],
                parent: this.request.parent,
                signal: this.abortController.signal,
                delivery: 'caller',
                ...(opts.provider !== undefined || opts.model !== undefined ? { agentOptions } : {}),
            };
            let startPromise;
            try {
                startPromise = Promise.resolve(this.host.startActivation(spec));
            }
            catch (error) {
                startPromise = Promise.reject(error);
            }
            const startOutcome = await Promise.race([
                startPromise.then(activation => ({ kind: 'started', activation }), error => ({ kind: 'start-error', error })),
                this.cancelPromise.then(() => ({ kind: 'cancelled' })),
            ]);
            if (startOutcome.kind === 'cancelled') {
                const lateCleanup = startPromise.then(activation => this.ensureDispose(activation), () => undefined);
                this.pendingCleanups.add(lateCleanup);
                void lateCleanup.then(() => {
                    this.pendingCleanups.delete(lateCleanup);
                });
                throw new WorkflowError('workflow run cancelled', 'CANCELLED');
            }
            if (startOutcome.kind === 'start-error') {
                throw new WorkflowError(`agent() could not start a child: ${renderThrown(startOutcome.error)}`, 'AGENT_START', { cause: startOutcome.error });
            }
            const activation = startOutcome.activation;
            if (this.cancelled) {
                void this.ensureDispose(activation);
                throw new WorkflowError('workflow run cancelled', 'CANCELLED');
            }
            const info = {
                seq,
                label,
                ...(phase !== undefined ? { phase } : {}),
                childId: activation.childId ?? '',
            };
            const entry = { info, activation, ended: false };
            this.active.set(seq, entry);
            this.emit('workflow/agent-start', this.info, info);
            try {
                const resultOutcome = await Promise.race([
                    activation.result.then(result => ({ kind: 'result', result }), error => ({ kind: 'result-error', error })),
                    this.cancelPromise.then(() => ({ kind: 'cancelled' })),
                ]);
                if (resultOutcome.kind === 'cancelled') {
                    throw new WorkflowError('workflow run cancelled', 'CANCELLED');
                }
                if (resultOutcome.kind === 'result-error') {
                    this.endAgent(entry, 'failed');
                    throw new WorkflowError(`child agent run failed: ${renderThrown(resultOutcome.error)}`, 'AGENT_RESULT', { cause: resultOutcome.error });
                }
                const result = resultOutcome.result;
                if (result.stopReason !== 'completed') {
                    this.endAgent(entry, 'failed');
                    return null;
                }
                const text = outputText(result.output);
                if (opts.schema === undefined) {
                    this.endAgent(entry, 'completed');
                    return text;
                }
                const parsed = extractJsonValue(text);
                if (parsed.ok && matchesSchema(parsed.value, opts.schema)) {
                    this.endAgent(entry, 'completed');
                    return parsed.value;
                }
                this.endAgent(entry, 'failed');
                return null;
            }
            finally {
                await this.ensureDispose(entry.activation);
            }
        }
        finally {
            this.releaseSlot();
        }
    }
    readAgentOptions(rawOpts) {
        if (rawOpts === undefined)
            return {};
        let opts;
        try {
            opts = materializeFromRealm(rawOpts, 'agent() options');
        }
        catch (error) {
            if (!(error instanceof MaterializeError))
                throw error;
            throw new WorkflowError(`agent() options must be plain JSON data — ${error.message}`, 'INVALID_ARGUMENT', {
                cause: error,
            });
        }
        if (typeof opts !== 'object' || opts === null || Array.isArray(opts)) {
            throw new WorkflowError('agent() options must be an object', 'INVALID_ARGUMENT');
        }
        const record = opts;
        for (const key of Object.keys(record)) {
            if (SUPPORTED_AGENT_OPTIONS.has(key))
                continue;
            if (DEFERRED_AGENT_OPTIONS.has(key)) {
                throw new WorkflowError(`agent() option "${key}" is deferred and not supported by this engine (supported: label, phase, schema, provider, model)`, 'UNSUPPORTED_OPTION');
            }
            throw new WorkflowError(`agent() option "${key}" is not recognized (supported: label, phase, schema, provider, model)`, 'UNSUPPORTED_OPTION');
        }
        for (const key of ['label', 'phase', 'provider', 'model']) {
            const value = record[key];
            if (value !== undefined && typeof value !== 'string') {
                throw new WorkflowError(`agent() option "${key}" must be a string`, 'INVALID_ARGUMENT');
            }
        }
        let schema;
        if (record.schema !== undefined) {
            try {
                assertObjectJsonSchema(record.schema);
                schema = record.schema;
            }
            catch (error) {
                if (!(error instanceof SchemaSubsetError))
                    throw error;
                throw new WorkflowError(`agent() schema is outside the supported subset — ${error.message}`, 'UNSUPPORTED_SCHEMA', {
                    cause: error,
                });
            }
        }
        const label = typeof record.label === 'string' ? record.label : undefined;
        const phase = typeof record.phase === 'string' ? record.phase : undefined;
        const provider = typeof record.provider === 'string' ? record.provider : undefined;
        const model = typeof record.model === 'string' ? record.model : undefined;
        return {
            ...(label !== undefined ? { label } : {}),
            ...(phase !== undefined ? { phase } : {}),
            ...(provider !== undefined ? { provider } : {}),
            ...(model !== undefined ? { model } : {}),
            ...(schema !== undefined ? { schema } : {}),
        };
    }
    phase(title) {
        if (typeof title !== 'string' || title.length === 0) {
            throw new WorkflowError('phase() requires a non-empty title string', 'INVALID_ARGUMENT');
        }
        this.currentPhase = title;
        this.emit('workflow/phase', this.info, title);
    }
    log(message) {
        if (typeof message !== 'string')
            throw new WorkflowError('log() requires a message string', 'INVALID_ARGUMENT');
        this.emit('workflow/log', this.info, message);
    }
    assertItemCap(length, hook) {
        if (length > this.config.maxItemsPerCall) {
            throw new WorkflowError(`${hook} received ${length} items — over the per-call cap (${this.config.maxItemsPerCall}); split the work or raise maxItemsPerCall in the engine config`, 'ITEM_CAP');
        }
    }
    async parallel(rawThunks) {
        if (!Array.isArray(rawThunks)) {
            throw new WorkflowError('parallel() requires an array of zero-argument functions', 'INVALID_ARGUMENT');
        }
        const items = rawThunks;
        this.assertItemCap(items.length, 'parallel()');
        const thunks = [];
        for (let index = 0; index < items.length; index++) {
            const thunk = items[index];
            if (typeof thunk !== 'function') {
                throw new WorkflowError(`parallel() item ${index} is not a function`, 'INVALID_ARGUMENT');
            }
            thunks.push(thunk);
        }
        return Promise.all(thunks.map(async (thunk) => {
            try {
                return await thunk();
            }
            catch (error) {
                if (isFatalWorkflowError(error))
                    throw error;
                return null;
            }
        }));
    }
    async pipeline(rawItems, rawStages) {
        if (!Array.isArray(rawItems))
            throw new WorkflowError('pipeline() requires an items array', 'INVALID_ARGUMENT');
        const items = rawItems;
        this.assertItemCap(items.length, 'pipeline()');
        const stageList = Array.isArray(rawStages) ? rawStages : [];
        if (stageList.length === 0) {
            throw new WorkflowError('pipeline() requires at least one stage function', 'INVALID_ARGUMENT');
        }
        const stages = [];
        for (let index = 0; index < stageList.length; index++) {
            const stage = stageList[index];
            if (typeof stage !== 'function') {
                throw new WorkflowError(`pipeline() stage ${index} is not a function`, 'INVALID_ARGUMENT');
            }
            stages.push(stage);
        }
        return Promise.all(items.map(async (item, index) => {
            let value = item;
            try {
                for (const stage of stages)
                    value = await stage(value, item, index);
                return value;
            }
            catch (error) {
                if (isFatalWorkflowError(error))
                    throw error;
                return null;
            }
        }));
    }
}
export function createWorkflowEngine(host, options = {}) {
    const config = resolveEngineConfig(options);
    return {
        start(request) {
            const meta = validateWorkflowMeta(request.meta);
            if (typeof request.script !== 'string') {
                throw new WorkflowError('workflow script must be a string', 'INVALID_ARGUMENT');
            }
            let compiled;
            try {
                compiled = new vm.Script(`(async () => {\n${request.script}\n})()`, {
                    filename: `workflow:${meta.name}`,
                    lineOffset: -1,
                });
            }
            catch (error) {
                throw new WorkflowError(`workflow script does not parse: ${String(error)}`, 'SCRIPT_PARSE', { cause: error });
            }
            const maxTotalAgents = request.maxTotalAgents ?? config.maxTotalAgents;
            if (!Number.isSafeInteger(maxTotalAgents) || maxTotalAgents < 1 || maxTotalAgents > config.maxTotalAgents) {
                throw new WorkflowError(`maxTotalAgents must be a safe integer between 1 and ${config.maxTotalAgents}`, 'INVALID_ARGUMENT');
            }
            let args;
            try {
                args = structuredClone(request.args ?? {});
            }
            catch (error) {
                throw new WorkflowError('workflow args must be structured-cloneable data', 'INVALID_ARGUMENT', { cause: error });
            }
            const id = randomUUID();
            const run = new WorkflowRunImpl(host, config, request, meta, compiled, id, maxTotalAgents, args);
            run.launch();
            return run;
        },
    };
}
//# sourceMappingURL=workflow-engine.js.map