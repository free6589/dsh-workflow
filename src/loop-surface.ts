
import type { IncomingMessage, ServerResponse } from 'node:http'
import { resolveConnection, trustFenceRejection } from './connection-trust.js'
import type { ConnectionTrustFence } from './connection-trust.js'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { ToolRunContext } from '@deepseek-ai/dsh-tools'
import { LOOP_ROUTE_PATH, LOOP_TOOL_NAME, ITERATE_ROUTE_PATH, LoopError } from './loop.js'
import type { LoopService, LoopSnapshot } from './loop.js'
import { redactError } from './redact.js'
import type { WorkflowLogger } from './run.js'

const MAX_BODY_BYTES = 64 * 1024

class BodyTooLarge extends Error {
  constructor() {
    super(`request body exceeds ${MAX_BODY_BYTES} bytes`)
    this.name = 'BodyTooLarge'
  }
}

export interface LoopWebServer {
  register(route: {
    readonly kind: 'exact'
    readonly path: string
    readonly handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>
  }): unknown
}

export type LoopConnection = ConnectionTrustFence

export interface LoopHostContext {
  readonly tools?: { register(tool: unknown): unknown }
  readonly webServer?: LoopWebServer
  readonly connection?: LoopConnection
  readonly get?: ((name: string) => unknown) | undefined
  readonly inject?: unknown
  readonly on?: (event: string, listener: (request: { readonly sessionId?: unknown; readonly sessionIds?: unknown }) => unknown) => unknown
  readonly effect?: (installer: () => undefined | (() => unknown)) => unknown
}

export interface InstallLoopOptions {
  readonly ctx: LoopHostContext
  readonly loop: LoopService
  readonly logger: WorkflowLogger
  readonly iterate?: LoopService
}

export function installLoop(options: InstallLoopOptions): void {
  const { ctx, loop, logger } = options

  const forgetSession = (sessionId: string): Promise<void> => {
    try {
      return Promise.resolve(loop.forgetSession(sessionId)).catch((error: unknown) => {
        logger.warn(`loop cleanup for archived session ${sessionId} failed: ${redactError(error)}`)
      }).then(() => undefined)
    } catch (error) {
      logger.warn(`loop cleanup for archived session ${sessionId} failed: ${redactError(error)}`)
      return Promise.resolve()
    }
  }
  const onArchived = (request: { readonly sessionId?: unknown }): void => {
    const sessionId = typeof request?.sessionId === 'string' ? request.sessionId : ''
    if (sessionId === '') return
    void forgetSession(sessionId)
  }
  const onStopped = (request: { readonly sessionIds?: unknown }): Promise<void> => {
    const ids = Array.isArray(request?.sessionIds)
      ? request.sessionIds.filter((id): id is string => typeof id === 'string' && id !== '')
      : []
    return Promise.all(ids.map((id) => forgetSession(id))).then(() => undefined)
  }
  ctx.effect?.(() => {
    const stop = ctx.on?.('workspace/session-stop', onStopped)
    const archived = ctx.on?.('workspace/session-archived', onArchived)
    return () => {
      asDisposer(stop)?.()
      asDisposer(archived)?.()
    }
  })

  ctx.effect?.(() => async () => {
    try {
      await loop.stopAll('plugin unload')
    } catch (error) {
      logger.warn(`loop cleanup on unload failed: ${redactError(error)}`)
    }
  })

  const mount = (
    services: readonly string[],
    callback: (child: LoopHostContext) => void,
    guard?: (child: LoopHostContext) => boolean,
  ): void => {
    if (typeof ctx.inject !== 'function') return
    const inject = ctx.inject as (deps: readonly string[], cb: (child: LoopHostContext) => void) => unknown
    inject(services, (child) => {
      if (guard !== undefined && !guard(child)) return
      callback(child)
    })
  }

  mount(['schedule', 'tools'], (child) => {
    child.effect?.(() => asDisposer(child.tools?.register(createLoopTool(loop))))
  })

  let routeMounted = false
  const mountRoute = (child: LoopHostContext): void => {
    if (routeMounted) return
    routeMounted = true
    const webServer = child.webServer
    if (webServer === undefined) return
    const connection = resolveConnection<LoopConnection>(child)
    const register = (): undefined | (() => unknown) => {
      const dispose = webServer.register({
        kind: 'exact',
        path: LOOP_ROUTE_PATH,
        handler: (req, res) => handleLoopRoute(loop, connection, req, res),
      })
      if (options.iterate !== undefined) {
        const iterate = options.iterate
        const iterateDispose = webServer.register({
          kind: 'exact',
          path: ITERATE_ROUTE_PATH,
          handler: (req, res) => handleLoopRoute(iterate, connection, req, res, dispatchIterateAction),
        })
        return asDisposer(dispose) === undefined && asDisposer(iterateDispose) === undefined
          ? undefined
          : () => {
            asDisposer(dispose)?.()
            asDisposer(iterateDispose)?.()
          }
      }
      return asDisposer(dispose)
    }
    child.effect?.(register)
  }
  mount(['webServer', 'connection', 'connection:authentication'], mountRoute)
  mount(['webServer', 'connection'], (child) => {
    if (child.get?.('connection:authentication') !== undefined) return
    mountRoute(child)
  })
}

export function createLoopTool(loop: LoopService) {
  return defineTool({
    name: LOOP_TOOL_NAME,
    description: [
      'Read or stop this session\'s loop heartbeat (a durable schedule that resumes unfinished work).',
      'The heartbeat can only be opened by the user from the composer switch; `open` here is refused by design.',
    ].join(' '),
    parameters: {
      action: {
        type: 'string' as const,
        required: true as const,
        enum: ['status', 'close', 'open'],
        description: 'status reads the loop, close deletes it, open is refused (user-only).',
      },
      sessionId: {
        type: 'string' as const,
        description: 'Session whose loop is read. Defaults to the calling session; an agent may only address its own.',
      },
      intervalMinutes: {
        type: 'number' as const,
        description: 'Only meaningful for `open`, which this tool refuses.',
      },
      prompt: {
        type: 'string' as const,
        description: 'Only meaningful for `open`, which this tool refuses.',
      },
    },
    output: {
      schema: { type: 'json' as const },
      render: (_args, value) => [{ type: 'text' as const, text: renderLoopResult(value as unknown as LoopToolResult) }],
    },
    isConcurrencySafe: () => false,
    async execute(args, exec: ToolRunContext) {
      const agentSessionId = String(exec.agent?.session?.id ?? '')
      if (agentSessionId === '') throw new Error(`${LOOP_TOOL_NAME} requires a calling agent`)
      const action = String(args.action ?? '')
      const requested = typeof args.sessionId === 'string' && args.sessionId.trim() !== ''
        ? args.sessionId.trim()
        : agentSessionId
      if (action === 'open') {
        throw new LoopError(
          'loop/user-only',
          "a loop heartbeat can be opened only by the user from the composer switch; an agent cannot open one on the user's behalf",
        )
      }
      if (action !== 'status' && action !== 'close') {
        throw new Error(`${LOOP_TOOL_NAME} action must be one of status, close, open (got "${action}")`)
      }
      if (requested !== agentSessionId) {
        throw new Error(`${LOOP_TOOL_NAME} may only address the calling session; "${requested}" is not "${agentSessionId}"`)
      }
      const loopState = action === 'close'
        ? await loop.close({ sessionId: requested }, agentSessionId)
        : await loop.status({ sessionId: requested })
      return { ok: true, action, loop: loopState } as never
    },
  })
}

export interface LoopToolResult {
  readonly ok: boolean
  readonly action?: string
  readonly loop?: LoopSnapshot
}

function renderLoopResult(result: LoopToolResult): string {
  const loop = result.loop
  if (loop === undefined) return 'Loop heartbeat: no state was read.'
  if (!loop.open) {
    return `Loop heartbeat: closed for session ${loop.sessionId}.`
  }
  const every = loop.intervalMinutes === undefined ? 'unknown interval' : `every ${loop.intervalMinutes} min`
  const rounds = loop.rounds === undefined ? 'unbounded' : `${loop.rounds} round${loop.rounds === 1 ? '' : 's'} at most`
  const next = loop.nextAt === undefined ? 'next occurrence unknown' : `next at ${loop.nextAt}`
  return `Loop heartbeat: open for session ${loop.sessionId} (${every}, ${rounds}; ${next}).`
}

export async function handleLoopRoute(
  loop: LoopService,
  connection: LoopConnection | undefined,
  req: IncomingMessage,
  res: ServerResponse,
  dispatch: typeof dispatchLoopAction = dispatchLoopAction,
): Promise<void> {
  try {
    const rejection = trustFenceRejection(connection, req)
    if (rejection !== undefined) {
      res.statusCode = rejection
      res.end()
      return
    }
    if (req.method !== 'POST') {
      sendJson(res, 405, { ok: false, code: 'loop/method', error: 'POST only' })
      return
    }
    const body = await readJsonBody(req)
    if (body === undefined) {
      sendJson(res, 400, { ok: false, code: 'loop/body', error: 'a JSON object body is required' })
      return
    }
    const sessionId = body.sessionId
    const action = body.action
    const snapshot = await dispatch(loop, action, sessionId, body)
    sendJson(res, 200, { ok: true, action, loop: snapshot })
  } catch (error) {
    if (error instanceof BodyTooLarge) {
      sendJson(res, 413, { ok: false, code: 'loop/body', error: error.message })
      return
    }
    if (error instanceof LoopError) {
      sendJson(res, statusForLoopCode(error.code), { ok: false, code: error.code, error: error.message })
      return
    }
    sendJson(res, 500, { ok: false, code: 'loop/internal', error: redactError(error) })
  }
}

async function dispatchLoopAction(
  loop: LoopService,
  action: unknown,
  sessionId: unknown,
  body: Record<string, unknown>,
): Promise<LoopSnapshot> {
  if (typeof sessionId !== 'string') throw new LoopError('loop/session', 'sessionId is required')
  if (action === 'status') return loop.status({ sessionId })
  if (action === 'close') return loop.close({ sessionId })
  if (action === 'open') {
    const intervalMinutes = body.intervalMinutes
    if (intervalMinutes !== undefined && typeof intervalMinutes !== 'number') {
      throw new LoopError('loop/interval', 'intervalMinutes must be a number')
    }
    const prompt = body.prompt
    if (prompt !== undefined && typeof prompt !== 'string') {
      throw new LoopError('loop/prompt', 'prompt must be a string')
    }
    return loop.open({
      sessionId,
      ...intervalMinutes === undefined ? {} : { intervalMinutes },
      ...prompt === undefined ? {} : { prompt },
    })
  }
  throw new LoopError('loop/action', `unknown action ${JSON.stringify(action)}; expected open, close or status`)
}

export async function dispatchIterateAction(
  loop: LoopService,
  action: unknown,
  sessionId: unknown,
): Promise<LoopSnapshot> {
  if (typeof sessionId !== 'string') throw new LoopError('loop/session', 'sessionId is required')
  if (action === 'status') return loop.status({ sessionId })
  if (action === 'close') return loop.close({ sessionId })
  if (action === 'open') return loop.open({ sessionId })
  throw new LoopError('loop/action', `unknown action ${JSON.stringify(action)}; expected open, close or status`)
}

function statusForLoopCode(code: string): number {
  switch (code) {
    case 'loop/user-only': return 403
    case 'loop/unavailable': return 503
    case 'loop/schedule-refused': return 409
    case 'loop/internal': return 500
    default: return 400
  }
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
