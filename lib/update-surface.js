import { resolveConnection, trustFenceRejection } from './connection-trust.js';
import { readFileSync } from 'node:fs';
import { redactError } from './redact.js';
export const UPDATE_ROUTE_PATH = '/dsh-workflow/update';
export const UPDATE_ROUTE_METHODS = ['GET', 'POST'];
export const UPDATE_REPO = 'free6589/dsh-workflow';
export const UPDATE_BUNDLE_NAME = 'dsh-workflow';
export const RELEASE_TAG_PATTERN = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const VERSION_PATTERN = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const RELEASE_TAGS_URL = `https://api.github.com/repos/${UPDATE_REPO}/tags?per_page=100`;
const RELEASE_DISCOVERY_TIMEOUT_MS = 5_000;
export const RELEASE_CACHE_TTL_MS = 60_000;
export const UPDATE_CACHE_ENV = 'DSH_WORKFLOW_UPDATE_CACHE';
const MAX_TAGS_BYTES = 1024 * 1024;
const MAX_BODY_BYTES = 8 * 1024;
const MAX_PACKAGE_BYTES = 64 * 1024;
const PACKAGE_JSON_URL = new URL('../package.json', import.meta.url);
class BodyTooLarge extends Error {
    constructor() {
        super(`request body exceeds ${MAX_BODY_BYTES} bytes`);
        this.name = 'BodyTooLarge';
    }
}
export class UpdateError extends Error {
    code;
    command;
    constructor(code, message, command) {
        super(message);
        this.name = 'UpdateError';
        this.code = code;
        this.command = command;
    }
}
const updateInstallLocks = new WeakMap();
async function withUpdateInstallLock(manager, work) {
    const key = manager;
    const previous = updateInstallLocks.get(key);
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const queued = previous === undefined ? gate : previous.then(() => gate);
    updateInstallLocks.set(key, queued);
    try {
        await previous;
        return await work();
    }
    finally {
        release();
        if (updateInstallLocks.get(key) === queued)
            updateInstallLocks.delete(key);
    }
}
export function releaseTagCache(options) {
    const ttl = typeof options.ttlMs === 'number' && Number.isFinite(options.ttlMs) && options.ttlMs > 0
        ? options.ttlMs
        : RELEASE_CACHE_TTL_MS;
    const now = options.now ?? Date.now;
    const disabled = cacheDisabled(options.envValue);
    let tags;
    let storedAt = 0;
    let inFlight;
    return {
        get() {
            if (disabled)
                return undefined;
            if (tags !== undefined && now() - storedAt < ttl)
                return tags;
            return undefined;
        },
        set(next) {
            if (disabled || next === undefined)
                return;
            tags = next;
            storedAt = now();
        },
        async read() {
            if (disabled)
                return options.read();
            const fresh = this.get();
            if (fresh !== undefined)
                return fresh;
            if (inFlight === undefined) {
                inFlight = options.read()
                    .then((answer) => {
                    this.set(answer);
                    return answer;
                })
                    .finally(() => { inFlight = undefined; });
            }
            return inFlight;
        },
    };
}
export function cacheDisabled(value) {
    if (value === undefined)
        return false;
    const normalized = value.trim().toLowerCase();
    return normalized === 'off' || normalized === 'false' || normalized === '0';
}
export function releaseSpec(version) {
    if (!VERSION_PATTERN.test(version)) {
        throw new UpdateError('update/tag', `${JSON.stringify(version)} is not a release version, so no spec can be built from it`);
    }
    return `github:${UPDATE_REPO}#v${version}`;
}
function versionParts(version) {
    const match = VERSION_PATTERN.exec(version);
    if (match === null)
        return undefined;
    return [Number(match[1]), Number(match[2]), Number(match[3])];
}
function isNewer(candidate, current) {
    const a = versionParts(candidate);
    const b = versionParts(current);
    if (a === undefined || b === undefined)
        return false;
    for (let index = 0; index < a.length; index += 1) {
        const left = a[index];
        const right = b[index];
        if (left !== right)
            return left > right;
    }
    return false;
}
function newestTag(tags) {
    let best = null;
    for (const tag of tags) {
        if (typeof tag !== 'string' || !RELEASE_TAG_PATTERN.test(tag))
            continue;
        const version = tag.slice(1);
        if (best === null || isNewer(version, best))
            best = version;
    }
    return best;
}
function buildVersion() {
    try {
        const raw = readFileSync(PACKAGE_JSON_URL, 'utf8');
        if (raw.length > MAX_PACKAGE_BYTES)
            return null;
        const manifest = JSON.parse(raw);
        return typeof manifest.version === 'string' && VERSION_PATTERN.test(manifest.version)
            ? manifest.version
            : null;
    }
    catch {
        return null;
    }
}
function installCommand(version) {
    if (version === null)
        return `dsh plugin --profile <profile> add github:${UPDATE_REPO}`;
    try {
        return `dsh plugin --profile <profile> add ${releaseSpec(version)}`;
    }
    catch {
        return `dsh plugin --profile <profile> add github:${UPDATE_REPO}`;
    }
}
export async function discoverReleaseTags() {
    const fetchImpl = globalThis.fetch;
    if (typeof fetchImpl !== 'function')
        return undefined;
    try {
        const response = await fetchImpl(RELEASE_TAGS_URL, {
            headers: { accept: 'application/vnd.github+json', 'user-agent': `${UPDATE_BUNDLE_NAME}-update-check` },
            signal: AbortSignal.timeout(RELEASE_DISCOVERY_TIMEOUT_MS),
        });
        if (!response.ok)
            return undefined;
        const raw = await response.text();
        if (raw.length > MAX_TAGS_BYTES)
            return undefined;
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed))
            return undefined;
        const names = [];
        for (const entry of parsed) {
            const name = entry?.name;
            if (typeof name === 'string' && RELEASE_TAG_PATTERN.test(name))
                names.push(name);
        }
        return names;
    }
    catch {
        return undefined;
    }
}
export function installUpdateRoute(options) {
    const { ctx } = options;
    if (typeof ctx.inject !== 'function')
        return;
    const mount = (services, callback, guard) => {
        const inject = ctx.inject;
        inject(services, (child) => {
            if (guard !== undefined && !guard(child))
                return;
            callback(child);
        });
    };
    let routeMounted = false;
    const mountRoute = (child) => {
        if (routeMounted)
            return;
        routeMounted = true;
        const webServer = child.webServer;
        if (webServer === undefined) {
            options.logger?.warn?.('dsh-workflow update route not mounted: the Host composition has no webServer service, '
                + 'so the settings-page upgrade falls back to its copy-paste command instead of this plugin');
            return;
        }
        const resolvePluginManager = () => managerOf(serviceOf(child, 'pluginManager'))
            ?? managerOf(serviceOf(ctx, 'pluginManager'));
        const discover = options.discover ?? discoverReleaseTags;
        const envValue = process.env[UPDATE_CACHE_ENV];
        const releaseCache = options.releaseCache
            ?? (options.discover === undefined
                ? releaseTagCache({
                    read: discover,
                    ...envValue === undefined ? {} : { envValue },
                })
                : undefined);
        const connection = resolveConnection(child);
        child.effect?.(() => asDisposer(webServer.register({
            kind: 'exact',
            path: UPDATE_ROUTE_PATH,
            handler: (req, res) => handleUpdateRoute({
                resolvePluginManager,
                discover,
                ...releaseCache === undefined ? {} : { updateCache: releaseCache },
                ...connection === undefined ? {} : { connection },
                ...options.logger === undefined ? {} : { logger: options.logger },
            }, req, res),
        })));
    };
    mount(['webServer', 'connection', 'connection:authentication'], mountRoute);
    mount(['webServer', 'connection'], (child) => {
        if (child.get?.('connection:authentication') !== undefined)
            return;
        mountRoute(child);
    });
}
function serviceOf(source, name) {
    if (source === undefined)
        return undefined;
    let direct;
    try {
        direct = source[name];
    }
    catch {
        direct = undefined;
    }
    if (direct !== undefined && direct !== null)
        return direct;
    return typeof source.get === 'function' ? source.get(name) : undefined;
}
function managerOf(value) {
    const candidate = value;
    return typeof candidate?.listBundles === 'function' && typeof candidate.installBundle === 'function'
        ? candidate
        : undefined;
}
function managerFor(deps) {
    return deps.resolvePluginManager !== undefined
        ? deps.resolvePluginManager()
        : managerOf(deps.pluginManager);
}
function discoveryFor(deps) {
    const discover = deps.discover ?? discoverReleaseTags;
    if (deps.updateCache === undefined)
        return discover;
    return () => deps.updateCache === undefined ? discover() : cachedRead(deps.updateCache, discover);
}
async function cachedRead(cache, discover) {
    const reader = cache;
    if (typeof reader.read === 'function')
        return reader.read();
    const fresh = cache.get();
    if (fresh !== undefined)
        return fresh;
    const answer = await discover();
    if (answer !== undefined)
        cache.set(answer);
    return answer;
}
async function readTags(deps) {
    return readThrough(deps, discoveryFor(deps));
}
async function readTagsForInstall(deps) {
    const hit = deps.updateCache?.get();
    if (hit !== undefined)
        return { tags: stringTags(hit), cached: true };
    return { tags: await readTags(deps), cached: false };
}
async function readTagsFresh(deps) {
    const tags = await readThrough(deps, deps.discover ?? discoverReleaseTags);
    if (tags !== undefined)
        deps.updateCache?.set(tags);
    return tags;
}
async function readThrough(deps, read) {
    let tags;
    try {
        tags = await read();
    }
    catch (error) {
        deps.logger?.warn?.(`dsh-workflow update route could not read the release tags: ${redactError(error)}`);
        return undefined;
    }
    if (!Array.isArray(tags))
        return undefined;
    return stringTags(tags);
}
function stringTags(tags) {
    return tags.filter((tag) => typeof tag === 'string');
}
async function readInstalledRow(manager, logger) {
    let rows;
    try {
        rows = await manager.listBundles();
    }
    catch (error) {
        logger?.warn?.(`dsh-workflow update route could not read the installed bundles: ${redactError(error)}`);
        return { version: null, source: null, read: false };
    }
    const row = rows.find(candidate => candidate !== null && typeof candidate === 'object'
        && candidate.name === UPDATE_BUNDLE_NAME);
    const version = typeof row?.version === 'string' && row.version.trim() !== '' ? row.version.trim() : null;
    const source = typeof row?.source === 'string' && row.source.trim() !== '' ? row.source.trim() : null;
    return { version, source, read: true };
}
async function buildStatus(deps, manager) {
    const tags = await readTags(deps);
    const latest = tags === undefined ? null : newestTag(tags);
    const installed = manager === undefined
        ? { version: null, source: null, read: false }
        : await readInstalledRow(manager, deps.logger);
    const current = installed.version;
    let reason;
    if (manager === undefined)
        reason = 'update/unavailable';
    else if (latest === null)
        reason = 'update/discover';
    else if (current === null)
        reason = 'update/current';
    else if (!isNewer(latest, current))
        reason = 'update/latest';
    return {
        current,
        latest,
        latestSource: tags === undefined ? 'none' : 'remote',
        canInstall: reason === undefined,
        ...reason === undefined ? {} : { reason },
        command: installCommand(latest ?? buildVersion()),
    };
}
async function rollBack(manager, previous, currentVersion, logger) {
    if (previous.version === null)
        return { rolledBack: false };
    if (currentVersion === previous.version)
        return { rolledBack: false };
    let spec;
    if (previous.source !== null)
        spec = previous.source;
    else {
        try {
            spec = releaseSpec(previous.version);
        }
        catch {
            spec = undefined;
        }
    }
    if (spec === undefined)
        return { rolledBack: false };
    try {
        await manager.installBundle(spec, {
            saveExact: true,
            expected: { name: UPDATE_BUNDLE_NAME, version: previous.version },
        });
    }
    catch (error) {
        logger?.warn?.(`dsh-workflow update route could not restore ${UPDATE_BUNDLE_NAME}@${previous.version}: ${redactError(error)}`);
    }
    const after = await readInstalledRow(manager, logger);
    return after.version === previous.version
        ? { rolledBack: true, restored: previous.version }
        : { rolledBack: false };
}
export async function handleUpdateRoute(deps, req, res) {
    try {
        const rejection = trustFenceRejection(deps.connection, req);
        if (rejection !== undefined) {
            res.statusCode = rejection;
            res.end();
            return;
        }
        const method = (req.method ?? 'GET').toUpperCase();
        if (!UPDATE_ROUTE_METHODS.includes(method)) {
            deps.logger?.warn?.(`dsh-workflow update route refused ${method} ${typeof req.url === 'string' ? req.url : UPDATE_ROUTE_PATH}: `
                + 'this route reads with GET ?action=status and installs with POST {action:"install",tag}');
            throw new UpdateError('update/method', `${method} is not supported: read with GET, install with POST`);
        }
        const body = method === 'GET'
            ? readQueryBody(req)
            : await readJsonBody(req);
        if (body === undefined) {
            throw new UpdateError('update/body', 'a JSON object body is required');
        }
        if (method === 'GET') {
            sendJson(res, 200, { ok: true, action: 'status', update: await buildStatus(deps, managerFor(deps)) });
            return;
        }
        const action = body.action;
        if (action !== 'install') {
            throw new UpdateError('update/action', `unknown action ${JSON.stringify(action)}; this route installs with {"action":"install","tag":"vX.Y.Z"}`);
        }
        const specFields = Object.keys(body).filter(key => /spec/i.test(key));
        if (specFields.length > 0) {
            throw new UpdateError('update/spec', `this route builds the installation spec itself; refuse ${specFields.join(', ')}`);
        }
        const tag = body.tag;
        if (typeof tag !== 'string' || !RELEASE_TAG_PATTERN.test(tag)) {
            throw new UpdateError('update/tag', `tag must be a release tag of ${UPDATE_REPO} (vX.Y.Z), not ${JSON.stringify(tag)}`);
        }
        const target = tag.slice(1);
        const manager = managerFor(deps);
        const read = await readTagsForInstall(deps);
        let tags = read.tags;
        let latest = tags === undefined ? null : newestTag(tags);
        if (manager === undefined) {
            const command = installCommand(latest ?? buildVersion());
            throw new UpdateError('update/unavailable', `this Host has no plugin-manager service, so the upgrade cannot run here; run ${command} in a terminal`, command);
        }
        if (tags === undefined) {
            throw new UpdateError('update/discover', `the release list of ${UPDATE_REPO} could not be read, so ${tag} cannot be confirmed; run ${installCommand(target)} in a terminal`, installCommand(target));
        }
        if (!tags.includes(tag)) {
            if (read.cached) {
                tags = await readTagsFresh(deps);
                latest = tags === undefined ? null : newestTag(tags);
            }
            if (tags === undefined) {
                throw new UpdateError('update/discover', `the release list of ${UPDATE_REPO} could not be re-read, so ${tag} cannot be confirmed; run ${installCommand(target)} in a terminal`, installCommand(target));
            }
            if (!tags.includes(tag)) {
                throw new UpdateError('update/unknown-tag', `${tag} is not a published release of ${UPDATE_REPO}`, installCommand(latest ?? buildVersion()));
            }
        }
        await withUpdateInstallLock(manager, async () => {
            const previous = await readInstalledRow(manager, deps.logger);
            if (!previous.read) {
                throw new UpdateError('update/current', 'the installed plugin state could not be read, so the upgrade was refused; retry when the profile manager is readable', installCommand(latest ?? target));
            }
            if (previous.version !== null && !isNewer(target, previous.version)) {
                throw new UpdateError('update/not-newer', `${target} is not newer than the installed ${previous.version}`, installCommand(latest ?? target));
            }
            const spec = releaseSpec(target);
            let failure;
            try {
                await manager.installBundle(spec, {
                    saveExact: true,
                    expected: { name: UPDATE_BUNDLE_NAME, version: target },
                });
            }
            catch (error) {
                failure = error;
            }
            const installed = await readInstalledRow(manager, deps.logger);
            if (installed.version === target) {
                sendJson(res, 200, {
                    ok: true,
                    action: 'install',
                    installed: { from: previous.version, to: installed.version, spec, saveExact: true },
                });
                return;
            }
            const restored = await rollBack(manager, previous, installed.version, deps.logger);
            const code = failure === undefined ? 'update/readback' : 'update/install';
            const message = failure === undefined
                ? `the installation did not land on ${target}${installed.version === null ? '' : ` (the profile reads ${installed.version})`}`
                : redactError(failure);
            const failureCommand = installCommand(latest ?? target);
            sendJson(res, statusForUpdateCode(code), {
                ok: false,
                code,
                error: message,
                command: failureCommand,
                rolledBack: restored.rolledBack,
                ...restored.restored === undefined ? {} : { restored: restored.restored },
            });
        });
    }
    catch (error) {
        if (error instanceof BodyTooLarge) {
            sendJson(res, 413, { ok: false, code: 'update/body', error: error.message });
            return;
        }
        if (error instanceof UpdateError) {
            const status = statusForUpdateCode(error.code);
            if (status === 405)
                res.setHeader('allow', UPDATE_ROUTE_METHODS.join(', '));
            sendJson(res, status, {
                ok: false,
                code: error.code,
                error: error.message,
                ...error.command === undefined ? {} : { command: error.command },
                rolledBack: false,
            });
            return;
        }
        sendJson(res, 500, { ok: false, code: 'update/internal', error: redactError(error) });
    }
}
function statusForUpdateCode(code) {
    switch (code) {
        case 'update/method': return 405;
        case 'update/body': return 400;
        case 'update/action': return 400;
        case 'update/spec': return 400;
        case 'update/tag': return 400;
        case 'update/unknown-tag': return 409;
        case 'update/not-newer': return 409;
        case 'update/current': return 503;
        case 'update/discover': return 503;
        case 'update/unavailable': return 503;
        case 'update/install': return 502;
        case 'update/readback': return 502;
        case 'update/internal': return 500;
    }
}
function readQueryBody(req) {
    const url = typeof req.url === 'string' ? req.url : '';
    const at = url.indexOf('?');
    if (at < 0)
        return { action: 'status' };
    const query = new URLSearchParams(url.slice(at + 1));
    const action = query.get('action') ?? 'status';
    if (action !== 'status') {
        throw new UpdateError('update/method', `GET may only read: this route installs over POST (action=${JSON.stringify(action)})`);
    }
    return { action };
}
async function readJsonBody(req) {
    const raw = await new Promise((resolve, reject) => {
        let size = 0;
        const chunks = [];
        req.on('data', (chunk) => {
            size += chunk.length;
            if (size > MAX_BODY_BYTES) {
                reject(new BodyTooLarge());
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        req.on('error', reject);
        req.on('aborted', () => reject(new Error('aborted')));
    });
    if (raw.trim() === '')
        return undefined;
    let parsed;
    try {
        parsed = JSON.parse(raw);
    }
    catch {
        return undefined;
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
        return undefined;
    return parsed;
}
function asDisposer(value) {
    return typeof value === 'function' ? value : undefined;
}
function sendJson(res, status, payload) {
    res.statusCode = status;
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.setHeader('cache-control', 'no-store');
    res.end(JSON.stringify(payload));
}
//# sourceMappingURL=update-surface.js.map