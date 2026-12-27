
import type { IncomingMessage, ServerResponse } from 'node:http'
import { resolveConnection, trustFenceRejection } from './connection-trust.js'
import type { ConnectionTrustFence } from './connection-trust.js'
import type { Session } from '@deepseek-ai/dsh-session'
import { readModeRecord, setMode } from './mode.js'
import type { ModeRecord } from './mode.js'
import { redactError } from './redact.js'
import type { WorkflowLogger } from './run.js'

export const MODE_ROUTE_PATH = '/dsh-workflow/mode'

export const MODE_ROUTE_METHODS: readonly string[] = ['GET', 'POST']

const MAX_BODY_BYTES = 64 * 1024

class BodyTooLarge extends Error {
  constructor() {
    super(`request body exceeds ${MAX_BODY_BYTES} bytes`)
    this.name = 'BodyTooLarge'
  }
}

export type ModeErrorCode =
  | 'mode/method'
  | 'mode/body'
  | 'mode/action'
  | 'mode/enabled'
  | 'mode/request'
  | 'mode/not-live'
  | 'mode/unavailable'
  | 'mode/config'
  | 'mode/write'
  | 'mode/internal'

export class ModeError extends Error {
  readonly code: ModeErrorCode

  constructor(code: ModeErrorCode, message: string) {
    super(message)
    this.name = 'ModeError'
    this.code = code
  }
}

export interface ModeState {
  enabled: boolean
  source: 'record' | 'default'
  setBy: string | null
  turn: number | null
  workflowMode: 'full' | 'triage' | null
  fallback: boolean | null
}

export interface ModeSessionStore {
  get(id: string): Session | undefined
}

export interface ModeRouteDeps {
  readonly sessions?: ModeSessionStore | undefined
  readonly resolveSessions?: (() => ModeSessionStore | undefined) | undefined
  readonly fallback: () => boolean
  readonly connection?: ModeConnection | undefined
  readonly logger?: WorkflowLogger | undefined
}

export function modeState(deps: Pick<ModeRouteDeps, 'fallback'>, session: Session): ModeState {
  const record = readModeRecord(session)
  let fallback: boolean | null = null
  let failure: unknown
  try {
    fallback = deps.fallback()
  } catch (error) {
    failure = error
  }
  if (record === undefined && fallback === null) {
    throw new ModeError('mode/config', `the configuration could not be read: ${redactError(failure)}`)
  }
  return {
    enabled: record === undefined ? fallback as boolean : record.enabled,
    source: record === undefined ? 'default' : 'record',
    setBy: record?.setBy ?? null,
    turn: record?.turn ?? null,
    workflowMode: record?.workflowMode ?? null,
    fallback,
  }
}

export function applyMode(
  deps: Pick<ModeRouteDeps, 'fallback' | 'logger'>,
  session: Session,
  enabled: boolean,
): ModeState {
  const record: ModeRecord = {
    v: 1,
    enabled,
    turn: 0,
    setBy: 'switch:mode',
    ...enabled ? { workflowMode: 'full' as const } : {},
  }
  const written = setMode(session, record, deps.logger)
  const current = readModeRecord(session)
  const applied = written.ok
    && current !== undefined
    && current.enabled === enabled
    && current.setBy === 'switch:mode'
  if (!applied) {
    throw new ModeError('mode/write', written.reason ?? 'the session did not record it')
  }
  return modeState(deps, session)
}

export interface ModeWebServer {
  register(route: {
    readonly kind: 'exact'
    readonly path: string
    readonly handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>
  }): unknown
}

export type ModeConnection = ConnectionTrustFence

export interface ModeHostContext {
  readonly webServer?: ModeWebServer | undefined
  readonly connection?: ModeConnection | undefined
  readonly sessions?: ModeSessionStore | undefined
  readonly get?: ((name: string) => unknown) | undefined
  readonly inject?: unknown
  readonly effect?: (installer: () => undefined | (() => unknown)) => unknown
}

export interface InstallModeRouteOptions {
  readonly ctx: ModeHostContext
  readonly fallback: () => boolean
  readonly logger?: WorkflowLogger | undefined
}

export function installModeRoute(options: InstallModeRouteOptions): void {
  const { ctx } = options
  if (typeof ctx.inject !== 'function') return
  const mount = (
    services: readonly string[],
    callback: (child: ModeHostContext) => void,
    guard?: (child: ModeHostContext) => boolean,
  ): void => {
    const inject = ctx.inject as (deps: readonly string[], cb: (child: ModeHostContext) => void) => unknown
    inject(services, (child) => {
      if (guard !== undefined && !guard(child)) return
      callback(child)
    })
  }
  let routeMounted = false
  const mountRoute = (child: ModeHostContext): void => {
    if (routeMounted) return
    routeMounted = true
    const webServer = child.webServer
    if (webServer === undefined) {
      options.logger?.warn?.(
        'dsh-workflow mode route not mounted: the Host composition has no webServer service, '
        + 'so the settings-page workflow switch answers through the Host fallback instead of this plugin',
      )
      return
    }
    const resolveSessions = (): ModeSessionStore | undefined => storeOf(serviceOf(child, 'sessions'))
      ?? storeOf(serviceOf(ctx, 'sessions'))
    const connection = resolveConnection<ModeConnection>(child)
    child.effect?.(() => asDisposer(webServer.register({
      kind: 'exact',
      path: MODE_ROUTE_PATH,
      handler: (req, res) => handleModeRoute({
        resolveSessions,
        fallback: options.fallback,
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

function serviceOf(source: ModeHostContext | undefined, name: string): unknown {
  if (source === undefined) return undefined
  let direct: unknown
  try {
    direct = (source as unknown as Record<string, unknown>)[name]
  } catch {
    direct = undefined
  }
  if (direct !== undefined && direct !== null) return direct
  return typeof source.get === 'function' ? source.get(name) : undefined
}

function storeOf(value: unknown): ModeSessionStore | undefined {
  const candidate = value as ModeSessionStore | undefined
  return typeof candidate?.get === 'function' ? candidate : undefined
}

export async function handleModeRoute(
  deps: ModeRouteDeps,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  try {
    const rejection = trustFenceRejection(deps.connection, req)
    if (rejection !== undefined) {
      res.statusCode = rejection
      res.end()
      return
    }
    const sessions = deps.resolveSessions !== undefined ? deps.resolveSessions() : deps.sessions
    if (typeof sessions?.get !== 'function') {
      throw new ModeError('mode/unavailable', 'this Host has no live-session store, so the switch cannot read a session')
    }
    const method = (req.method ?? 'GET').toUpperCase()
    if (!MODE_ROUTE_METHODS.includes(method)) {
      deps.logger?.warn?.(
        `dsh-workflow mode route refused ${method} ${typeof req.url === 'string' ? req.url : MODE_ROUTE_PATH}: `
        + 'this route reads with GET ?action=status&sessionId=… and writes with POST {action:"set"}',
      )
      throw new ModeError('mode/method', `${method} is not supported: read with GET, write with POST`)
    }
    const body = method === 'GET' ? readQueryBody(req) : await readJsonBody(req)
    if (body === undefined) {
      throw new ModeError('mode/body', 'a JSON object body is required')
    }
    const action = body.action
    if (action !== 'status' && action !== 'set') {
      throw new ModeError('mode/action', `unknown action ${JSON.stringify(action)}; expected status or set`)
    }
    const sessionId = body.sessionId
    if (typeof sessionId !== 'string' || sessionId.trim() === '') {
      throw new ModeError('mode/request', 'sessionId is required')
    }
    const session = sessions.get(sessionId)
    if (session === undefined) {
      deps.logger?.warn?.('dsh-workflow mode route: this Host has no live session ' + sessionId)
      throw new ModeError(
        'mode/not-live',
        'this session is not live in this Host, so its workflow switch cannot be read: '
        + 'the switch only answers while the session is running',
      )
    }
    if (action === 'status') {
      sendJson(res, 200, { ok: true, action, mode: modeState(deps, session) })
      return
    }
    const enabled = body.enabled
    if (typeof enabled !== 'boolean') {
      throw new ModeError('mode/enabled', 'enabled must be a boolean for action "set"')
    }
    sendJson(res, 200, { ok: true, action, mode: applyMode(deps, session, enabled) })
  } catch (error) {
    if (error instanceof BodyTooLarge) {
      sendJson(res, 413, { ok: false, code: 'mode/body', error: error.message })
      return
    }
    if (error instanceof ModeError) {
      const status = statusForModeCode(error.code)
      if (status === 405) res.setHeader('allow', MODE_ROUTE_METHODS.join(', '))
      sendJson(res, status, { ok: false, code: error.code, error: error.message })
      return
    }
    sendJson(res, 500, { ok: false, code: 'mode/internal', error: redactError(error) })
  }
}

function statusForModeCode(code: ModeErrorCode): number {
  switch (code) {
    case 'mode/method': return 405
    case 'mode/body': return 400
    case 'mode/action': return 400
    case 'mode/enabled': return 400
    case 'mode/request': return 400
    case 'mode/not-live': return 404
    case 'mode/unavailable': return 503
    case 'mode/config': return 503
    case 'mode/write': return 503
    case 'mode/internal': return 500
  }
}

function readQueryBody(req: IncomingMessage): Record<string, unknown> | undefined {
  const url = typeof req.url === 'string' ? req.url : ''
  const at = url.indexOf('?')
  if (at < 0) return undefined
  const query = new URLSearchParams(url.slice(at + 1))
  const action = query.get('action') ?? 'status'
  if (action !== 'status') {
    throw new ModeError('mode/method', `GET may only read: this route writes over POST (action=${JSON.stringify(action)})`)
  }
  return { action, sessionId: query.get('sessionId') ?? '' }
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown> | undefined> {
  const raw = await new Promise<string>((resolve, reject) => {
    let size = 0
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(new BodyTooLarge())
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
    req.on('aborted', () => reject(new Error('aborted')))
  })
  if (raw.trim() === '') return undefined
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return undefined
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return undefined
  return parsed as Record<string, unknown>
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
