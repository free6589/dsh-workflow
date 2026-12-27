
import type { IncomingMessage, ServerResponse } from 'node:http'
import { resolveConnection, trustFenceRejection } from './connection-trust.js'
import type { ConnectionTrustFence } from './connection-trust.js'
import { removedKeyWarning } from './config.js'
import { redactError } from './redact.js'
import type { WorkflowLogger } from './run.js'

export const CONFIG_NOTICES_ROUTE_PATH = '/dsh-workflow/config-notices'

export const CONFIG_NOTICES_ROUTE_METHODS: readonly string[] = ['GET']

export interface ConfigNotice {
  readonly key: string
  readonly message: string
}

export interface ConfigNoticesWebServer {
  register(route: {
    readonly kind: 'exact'
    readonly path: string
    readonly handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>
  }): unknown
}

export type ConfigNoticesConnection = ConnectionTrustFence

export interface ConfigNoticesHostContext {
  readonly webServer?: ConfigNoticesWebServer | undefined
  readonly connection?: ConfigNoticesConnection | undefined
  readonly get?: ((name: string) => unknown) | undefined
  readonly inject?: unknown
  readonly effect?: (installer: () => undefined | (() => unknown)) => unknown
}

export interface ConfigNoticesRouteDeps {
  readonly leftovers: () => readonly string[]
  readonly connection?: ConfigNoticesConnection | undefined
  readonly logger?: WorkflowLogger | undefined
}

export function configNoticesBody(keys: readonly string[]): { ok: true, notices: ConfigNotice[] } {
  return { ok: true, notices: keys.map((key) => ({ key, message: removedKeyWarning(key) })) }
}

export function handleConfigNoticesRoute(
  deps: ConfigNoticesRouteDeps,
  req: IncomingMessage,
  res: ServerResponse,
): void {
  try {
    const rejection = trustFenceRejection(deps.connection, req)
    if (rejection !== undefined) {
      res.statusCode = rejection
      res.end()
      return
    }
    const method = (req.method ?? 'GET').toUpperCase()
    if (!CONFIG_NOTICES_ROUTE_METHODS.includes(method)) {
      deps.logger?.warn?.(
        `dsh-workflow config notices route refused ${method} ${typeof req.url === 'string' ? req.url : CONFIG_NOTICES_ROUTE_PATH}: `
        + 'this route only reads',
      )
      res.setHeader('allow', CONFIG_NOTICES_ROUTE_METHODS.join(', '))
      sendJson(res, 405, { ok: false, code: 'notices/method', error: `${method} is not supported: read with GET` })
      return
    }
    sendJson(res, 200, configNoticesBody(deps.leftovers()))
  } catch (error) {
    sendJson(res, 500, { ok: false, code: 'notices/internal', error: redactError(error) })
  }
}

export function installConfigNoticesRoute(options: {
  readonly ctx: ConfigNoticesHostContext
  readonly leftovers: () => readonly string[]
  readonly logger?: WorkflowLogger | undefined
}): void {
  const { ctx } = options
  if (typeof ctx.inject !== 'function') return
  const mount = (
    services: readonly string[],
    callback: (child: ConfigNoticesHostContext) => void,
    guard?: (child: ConfigNoticesHostContext) => boolean,
  ): void => {
    const inject = ctx.inject as (deps: readonly string[], cb: (child: ConfigNoticesHostContext) => void) => unknown
    inject(services, (child) => {
      if (guard !== undefined && !guard(child)) return
      callback(child)
    })
  }
  let routeMounted = false
  const mountRoute = (child: ConfigNoticesHostContext): void => {
    if (routeMounted) return
    routeMounted = true
    const webServer = child.webServer
    if (webServer === undefined) {
      options.logger?.warn?.(
        'dsh-workflow config notices route not mounted: the Host composition has no webServer service, '
        + 'so the settings page cannot show which removed keys the patch still carries',
      )
      return
    }
    const connection = resolveConnection<ConfigNoticesConnection>(child)
    child.effect?.(() => asDisposer(webServer.register({
      kind: 'exact',
      path: CONFIG_NOTICES_ROUTE_PATH,
      handler: (req, res) => handleConfigNoticesRoute({
        leftovers: options.leftovers,
        ...connection === undefined ? {} : { connection },
        ...options.logger === undefined ? {} : { logger: options.logger },
      }, req, res),
    })))
  }
  mount(['webServer', 'connection', 'connection:authentication'], mountRoute)
  mount(['webServer', 'connection'], (child) => {
    if (child.get?.('connection:authentication') !== undefined) return
    mountRoute(child)
  })
}

function asDisposer(value: unknown): undefined | (() => unknown) {
  return typeof value === 'function' ? value as () => unknown : undefined
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(payload))
}
