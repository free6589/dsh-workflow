import { resolveConnection, trustFenceRejection } from './connection-trust.js';
import { readModeRecord, setMode } from './mode.js';
import { redactError } from './redact.js';
export const MODE_ROUTE_PATH = '/dsh-workflow/mode';
export const MODE_ROUTE_METHODS = ['GET', 'POST'];
const MAX_BODY_BYTES = 64 * 1024;
class BodyTooLarge extends Error {
    constructor() {
        super(`request body exceeds ${MAX_BODY_BYTES} bytes`);
        this.name = 'BodyTooLarge';
    }
}
export class ModeError extends Error {
    code;
    constructor(code, message) {
        super(message);
        this.name = 'ModeError';
        this.code = code;
    }
}
export function modeState(deps, session) {
    const record = readModeRecord(session);
    let fallback = null;
    let failure;
    try {
        fallback = deps.fallback();
    }
    catch (error) {
        failure = error;
    }
    if (record === undefined && fallback === null) {
        throw new ModeError('mode/config', `the configuration could not be read: ${redactError(failure)}`);
    }
    return {
        enabled: record === undefined ? fallback : record.enabled,
        source: record === undefined ? 'default' : 'record',
        setBy: record?.setBy ?? null,
        turn: record?.turn ?? null,
        workflowMode: record?.workflowMode ?? null,
        fallback,
    };
}
export function applyMode(deps, session, enabled) {
    const record = {
        v: 1,
        enabled,
        turn: 0,
        setBy: 'switch:mode',
        ...enabled ? { workflowMode: 'full' } : {},
    };
    const written = setMode(session, record, deps.logger);
    const current = readModeRecord(session);
    const applied = written.ok
        && current !== undefined
        && current.enabled === enabled
        && current.setBy === 'switch:mode';
    if (!applied) {
        throw new ModeError('mode/write', written.reason ?? 'the session did not record it');
    }
    return modeState(deps, session);
}
export function installModeRoute(options) {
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
            options.logger?.warn?.('dsh-workflow mode route not mounted: the Host composition has no webServer service, '
                + 'so the settings-page workflow switch answers through the Host fallback instead of this plugin');
            return;
        }
        const resolveSessions = () => storeOf(serviceOf(child, 'sessions'))
            ?? storeOf(serviceOf(ctx, 'sessions'));
        const connection = resolveConnection(child);
        child.effect?.(() => asDisposer(webServer.register({
            kind: 'exact',
            path: MODE_ROUTE_PATH,
            handler: (req, res) => handleModeRoute({
                resolveSessions,
                fallback: options.fallback,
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
function storeOf(value) {
    const candidate = value;
    return typeof candidate?.get === 'function' ? candidate : undefined;
}
export async function handleModeRoute(deps, req, res) {
    try {
        const rejection = trustFenceRejection(deps.connection, req);
        if (rejection !== undefined) {
            res.statusCode = rejection;
            res.end();
            return;
        }
        const sessions = deps.resolveSessions !== undefined ? deps.resolveSessions() : deps.sessions;
        if (typeof sessions?.get !== 'function') {
            throw new ModeError('mode/unavailable', 'this Host has no live-session store, so the switch cannot read a session');
        }
        const method = (req.method ?? 'GET').toUpperCase();
        if (!MODE_ROUTE_METHODS.includes(method)) {
            deps.logger?.warn?.(`dsh-workflow mode route refused ${method} ${typeof req.url === 'string' ? req.url : MODE_ROUTE_PATH}: `
                + 'this route reads with GET ?action=status&sessionId=… and writes with POST {action:"set"}');
            throw new ModeError('mode/method', `${method} is not supported: read with GET, write with POST`);
        }
        const body = method === 'GET' ? readQueryBody(req) : await readJsonBody(req);
        if (body === undefined) {
            throw new ModeError('mode/body', 'a JSON object body is required');
        }
        const action = body.action;
        if (action !== 'status' && action !== 'set') {
            throw new ModeError('mode/action', `unknown action ${JSON.stringify(action)}; expected status or set`);
        }
        const sessionId = body.sessionId;
        if (typeof sessionId !== 'string' || sessionId.trim() === '') {
            throw new ModeError('mode/request', 'sessionId is required');
        }
        const session = sessions.get(sessionId);
        if (session === undefined) {
            deps.logger?.warn?.('dsh-workflow mode route: this Host has no live session ' + sessionId);
            throw new ModeError('mode/not-live', 'this session is not live in this Host, so its workflow switch cannot be read: '
                + 'the switch only answers while the session is running');
        }
        if (action === 'status') {
            sendJson(res, 200, { ok: true, action, mode: modeState(deps, session) });
            return;
        }
        const enabled = body.enabled;
        if (typeof enabled !== 'boolean') {
            throw new ModeError('mode/enabled', 'enabled must be a boolean for action "set"');
        }
        sendJson(res, 200, { ok: true, action, mode: applyMode(deps, session, enabled) });
    }
    catch (error) {
        if (error instanceof BodyTooLarge) {
            sendJson(res, 413, { ok: false, code: 'mode/body', error: error.message });
            return;
        }
        if (error instanceof ModeError) {
            const status = statusForModeCode(error.code);
            if (status === 405)
                res.setHeader('allow', MODE_ROUTE_METHODS.join(', '));
            sendJson(res, status, { ok: false, code: error.code, error: error.message });
            return;
        }
        sendJson(res, 500, { ok: false, code: 'mode/internal', error: redactError(error) });
    }
}
function statusForModeCode(code) {
    switch (code) {
        case 'mode/method': return 405;
        case 'mode/body': return 400;
        case 'mode/action': return 400;
        case 'mode/enabled': return 400;
        case 'mode/request': return 400;
        case 'mode/not-live': return 404;
        case 'mode/unavailable': return 503;
        case 'mode/config': return 503;
        case 'mode/write': return 503;
        case 'mode/internal': return 500;
    }
}
function readQueryBody(req) {
    const url = typeof req.url === 'string' ? req.url : '';
    const at = url.indexOf('?');
    if (at < 0)
        return undefined;
    const query = new URLSearchParams(url.slice(at + 1));
    const action = query.get('action') ?? 'status';
    if (action !== 'status') {
        throw new ModeError('mode/method', `GET may only read: this route writes over POST (action=${JSON.stringify(action)})`);
    }
    return { action, sessionId: query.get('sessionId') ?? '' };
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
//# sourceMappingURL=mode-surface.js.map