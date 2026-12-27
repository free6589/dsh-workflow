import { resolveConnection, trustFenceRejection } from './connection-trust.js';
import { removedKeyWarning } from './config.js';
import { redactError } from './redact.js';
export const CONFIG_NOTICES_ROUTE_PATH = '/dsh-workflow/config-notices';
export const CONFIG_NOTICES_ROUTE_METHODS = ['GET'];
export function configNoticesBody(keys) {
    return { ok: true, notices: keys.map((key) => ({ key, message: removedKeyWarning(key) })) };
}
export function handleConfigNoticesRoute(deps, req, res) {
    try {
        const rejection = trustFenceRejection(deps.connection, req);
        if (rejection !== undefined) {
            res.statusCode = rejection;
            res.end();
            return;
        }
        const method = (req.method ?? 'GET').toUpperCase();
        if (!CONFIG_NOTICES_ROUTE_METHODS.includes(method)) {
            deps.logger?.warn?.(`dsh-workflow config notices route refused ${method} ${typeof req.url === 'string' ? req.url : CONFIG_NOTICES_ROUTE_PATH}: `
                + 'this route only reads');
            res.setHeader('allow', CONFIG_NOTICES_ROUTE_METHODS.join(', '));
            sendJson(res, 405, { ok: false, code: 'notices/method', error: `${method} is not supported: read with GET` });
            return;
        }
        sendJson(res, 200, configNoticesBody(deps.leftovers()));
    }
    catch (error) {
        sendJson(res, 500, { ok: false, code: 'notices/internal', error: redactError(error) });
    }
}
export function installConfigNoticesRoute(options) {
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
            options.logger?.warn?.('dsh-workflow config notices route not mounted: the Host composition has no webServer service, '
                + 'so the settings page cannot show which removed keys the patch still carries');
            return;
        }
        const connection = resolveConnection(child);
        child.effect?.(() => asDisposer(webServer.register({
            kind: 'exact',
            path: CONFIG_NOTICES_ROUTE_PATH,
            handler: (req, res) => handleConfigNoticesRoute({
                leftovers: options.leftovers,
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
function asDisposer(value) {
    return typeof value === 'function' ? value : undefined;
}
function sendJson(res, status, payload) {
    res.statusCode = status;
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.setHeader('cache-control', 'no-store');
    res.end(JSON.stringify(payload));
}
//# sourceMappingURL=config-notices-surface.js.map