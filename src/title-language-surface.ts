/**
 * Synchronize the active WebUI locale with the Host's workflow title-language reader.
 * Browser-derived locale is not necessarily stored in locale.preference, so the
 * authenticated route carries the active zh/en choice in memory without persisting it.
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { resolveConnection, trustFenceRejection } from './connection-trust.js'
import type { ConnectionTrustFence } from './connection-trust.js'
import { setSyncedWebUiLanguage } from './naming.js'

export const TITLE_LANGUAGE_ROUTE_PATH = '/dsh-workflow/title-language'

interface WebServer {
  register(route: {
    readonly kind: 'exact'
    readonly path: string
    readonly handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>
  }): unknown
}
interface HostContext {
  readonly webServer?: WebServer | undefined
  readonly connection?: ConnectionTrustFence | undefined
  readonly get?: ((name: string) => unknown) | undefined
  readonly inject?: unknown
  readonly effect?: (installer: () => undefined | (() => unknown)) => unknown
}

export function installTitleLanguageRoute(ctx: HostContext): void {
  if (typeof ctx.inject !== 'function') return
  const inject = ctx.inject as (deps: readonly string[], callback: (child: HostContext) => void) => unknown
  let mounted = false
  const mount = (child: HostContext): void => {
    if (mounted || child.webServer === undefined) return
    mounted = true
    const connection = resolveConnection<ConnectionTrustFence>(child)
    child.effect?.(() => {
      const registration = child.webServer!.register({
        kind: 'exact',
        path: TITLE_LANGUAGE_ROUTE_PATH,
        handler: (req, res) => handleTitleLanguageRoute(connection, req, res),
      })
      return typeof registration === 'function' ? registration as () => unknown : undefined
    })
  }
  inject(['webServer', 'connection', 'connection.authentication'], mount)
  inject(['webServer', 'connection'], child => {
    if (child.get?.('connection.authentication') === undefined) mount(child)
  })
}

export async function handleTitleLanguageRoute(
  connection: ConnectionTrustFence | undefined,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const send = (status: number, payload: unknown): void => {
    res.statusCode = status
    res.setHeader('content-type', 'application/json; charset=utf-8')
    res.setHeader('cache-control', 'no-store')
    res.end(JSON.stringify(payload))
  }
  try {
    const rejected = trustFenceRejection(connection, req)
    if (rejected !== undefined) {
      res.statusCode = rejected
      res.end()
      return
    }
    if ((req.method ?? 'GET').toUpperCase() !== 'POST') {
      res.setHeader('allow', 'POST')
      send(405, { ok: false, error: 'POST is required' })
      return
    }
    const raw = await new Promise<string>((resolve, reject) => {
      let size = 0
      const chunks: Buffer[] = []
      req.on('data', (chunk: Buffer) => {
        size += chunk.length
        if (size > 4096) {
          reject(new Error('request body too large'))
          req.destroy()
          return
        }
        chunks.push(chunk)
      })
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
      req.on('error', reject)
      req.on('aborted', () => reject(new Error('request aborted')))
    })
    const body: unknown = JSON.parse(raw)
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      send(400, { ok: false, error: 'A JSON object is required' })
      return
    }
    const language = (body as { language?: unknown }).language
    if (language !== 'zh' && language !== 'en') {
      send(400, { ok: false, error: 'language must be zh or en' })
      return
    }
    send(200, { ok: true, language: setSyncedWebUiLanguage(language) })
  } catch {
    send(400, { ok: false, error: 'The title-language preference could not be read' })
  }
}
