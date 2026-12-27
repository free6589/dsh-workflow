
import type { IncomingMessage, ServerResponse } from 'node:http'
import { resolveConnection, trustFenceRejection } from './connection-trust.js'
import type { ConnectionTrustFence } from './connection-trust.js'
import { readFileSync } from 'node:fs'
import { redactError } from './redact.js'
import type { WorkflowLogger } from './run.js'

export const UPDATE_ROUTE_PATH = '/dsh-workflow/update'

export const UPDATE_ROUTE_METHODS: readonly string[] = ['GET', 'POST']

export const UPDATE_REPO = 'free6589/dsh-workflow'

export const UPDATE_BUNDLE_NAME = 'dsh-workflow'

export const RELEASE_TAG_PATTERN = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/

const VERSION_PATTERN = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/

const RELEASE_TAGS_URL = `https://api.github.com/repos/${UPDATE_REPO}/tags?per_page=100`

const RELEASE_DISCOVERY_TIMEOUT_MS = 5_000

export const RELEASE_CACHE_TTL_MS = 60_000

export const UPDATE_CACHE_ENV = 'DSH_WORKFLOW_UPDATE_CACHE'

const MAX_TAGS_BYTES = 1024 * 1024

const MAX_BODY_BYTES = 8 * 1024

const MAX_PACKAGE_BYTES = 64 * 1024

const PACKAGE_JSON_URL = new URL('../package.json', import.meta.url)

class BodyTooLarge extends Error {
  constructor() {
    super(`request body exceeds ${MAX_BODY_BYTES} bytes`)
    this.name = 'BodyTooLarge'
  }
}

export type UpdateErrorCode =
  | 'update/method'
  | 'update/body'
  | 'update/action'
  | 'update/spec'
  | 'update/tag'
  | 'update/unknown-tag'
  | 'update/not-newer'
  | 'update/current'
  | 'update/discover'
  | 'update/unavailable'
  | 'update/install'
  | 'update/readback'
  | 'update/internal'

export class UpdateError extends Error {
  readonly code: UpdateErrorCode
  readonly command: string | undefined

  constructor(code: UpdateErrorCode, message: string, command?: string) {
    super(message)
    this.name = 'UpdateError'
    this.code = code
    this.command = command
  }
}

export interface UpdateBundleRow {
  readonly name?: unknown
  readonly version?: unknown
  readonly source?: unknown
}

export interface UpdateInstallOptions {
  readonly saveExact?: boolean
  readonly expected?: { readonly name: string, readonly version: string }
}

export interface UpdatePluginManager {
  listBundles(): Promise<readonly UpdateBundleRow[]>
  installBundle(spec: string, options?: UpdateInstallOptions): Promise<unknown>
}

const updateInstallLocks = new WeakMap<object, Promise<void>>()

async function withUpdateInstallLock<T>(manager: UpdatePluginManager, work: () => Promise<T>): Promise<T> {
  const key = manager as object
  const previous = updateInstallLocks.get(key)
  let release!: () => void
  const gate = new Promise<void>((resolve) => { release = resolve })
  const queued = previous === undefined ? gate : previous.then(() => gate)
  updateInstallLocks.set(key, queued)
  try {
    await previous
    return await work()
  } finally {
    release()
    if (updateInstallLocks.get(key) === queued) updateInstallLocks.delete(key)
  }
}

export type UpdateConnection = ConnectionTrustFence

export interface UpdateWebServer {
  register(route: {
    readonly kind: 'exact'
    readonly path: string
    readonly handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>
  }): unknown
}

export interface UpdateHostContext {
  readonly webServer?: UpdateWebServer | undefined
  readonly connection?: UpdateConnection | undefined
  readonly pluginManager?: unknown
  readonly get?: ((name: string) => unknown) | undefined
  readonly inject?: unknown
  readonly effect?: (installer: () => undefined | (() => unknown)) => unknown
}

export interface InstallUpdateRouteOptions {
  readonly ctx: UpdateHostContext
  readonly discover?: (() => Promise<readonly string[] | undefined>) | undefined
  readonly releaseCache?: ReleaseTagCache | undefined
  readonly logger?: WorkflowLogger | undefined
}

export interface ReleaseTagCache {
  get(): readonly string[] | undefined
  set(tags: readonly string[] | undefined): void
}

export function releaseTagCache(options: {
  read: () => Promise<readonly string[] | undefined>
  ttlMs?: number
  now?: () => number
  envValue?: string
}): ReleaseTagCache & { read(): Promise<readonly string[] | undefined> } {
  const ttl = typeof options.ttlMs === 'number' && Number.isFinite(options.ttlMs) && options.ttlMs > 0
    ? options.ttlMs
    : RELEASE_CACHE_TTL_MS
  const now = options.now ?? Date.now
  const disabled = cacheDisabled(options.envValue)
  let tags: readonly string[] | undefined
  let storedAt = 0
  let inFlight: Promise<readonly string[] | undefined> | undefined
  return {
    get(): readonly string[] | undefined {
      if (disabled) return undefined
      if (tags !== undefined && now() - storedAt < ttl) return tags
      return undefined
    },
    set(next: readonly string[] | undefined): void {
      if (disabled || next === undefined) return
      tags = next
      storedAt = now()
    },
    async read(): Promise<readonly string[] | undefined> {
      if (disabled) return options.read()
      const fresh = this.get()
      if (fresh !== undefined) return fresh
      if (inFlight === undefined) {
        inFlight = options.read()
          .then((answer) => {
            this.set(answer)
            return answer
          })
          .finally(() => { inFlight = undefined })
      }
      return inFlight
    },
  }
}

export function cacheDisabled(value: string | undefined): boolean {
  if (value === undefined) return false
  const normalized = value.trim().toLowerCase()
  return normalized === 'off' || normalized === 'false' || normalized === '0'
}

export interface UpdateRouteDeps {
  readonly pluginManager?: UpdatePluginManager | undefined
  readonly resolvePluginManager?: (() => UpdatePluginManager | undefined) | undefined
  readonly discover?: (() => Promise<readonly string[] | undefined>) | undefined
  readonly updateCache?: ReleaseTagCache | undefined
  readonly connection?: UpdateConnection | undefined
  readonly logger?: WorkflowLogger | undefined
}

export type UpdateReason = 'update/unavailable' | 'update/latest' | 'update/discover' | 'update/current'

export interface UpdateStatus {
  current: string | null
  latest: string | null
  latestSource: 'remote' | 'none'
  canInstall: boolean
  reason?: UpdateReason
  command: string
}

interface InstalledRow {
  version: string | null
  source: string | null
  read: boolean
}

export function releaseSpec(version: string): string {
  if (!VERSION_PATTERN.test(version)) {
    throw new UpdateError('update/tag', `${JSON.stringify(version)} is not a release version, so no spec can be built from it`)
  }
  return `github:${UPDATE_REPO}#v${version}`
}

function versionParts(version: string): [number, number, number] | undefined {
  const match = VERSION_PATTERN.exec(version)
  if (match === null) return undefined
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

function isNewer(candidate: string, current: string): boolean {
  const a = versionParts(candidate)
  const b = versionParts(current)
  if (a === undefined || b === undefined) return false
  for (let index = 0; index < a.length; index += 1) {
    const left = a[index] as number
    const right = b[index] as number
    if (left !== right) return left > right
  }
  return false
}

function newestTag(tags: readonly string[]): string | null {
  let best: string | null = null
  for (const tag of tags) {
    if (typeof tag !== 'string' || !RELEASE_TAG_PATTERN.test(tag)) continue
    const version = tag.slice(1)
    if (best === null || isNewer(version, best)) best = version
  }
  return best
}

function buildVersion(): string | null {
  try {
    const raw = readFileSync(PACKAGE_JSON_URL, 'utf8')
    if (raw.length > MAX_PACKAGE_BYTES) return null
    const manifest = JSON.parse(raw) as { version?: unknown }
    return typeof manifest.version === 'string' && VERSION_PATTERN.test(manifest.version)
      ? manifest.version
      : null
  } catch {
    return null
  }
}

function installCommand(version: string | null): string {
  if (version === null) return `dsh plugin --profile <profile> add github:${UPDATE_REPO}`
  try {
    return `dsh plugin --profile <profile> add ${releaseSpec(version)}`
  } catch {
    return `dsh plugin --profile <profile> add github:${UPDATE_REPO}`
  }
}

export async function discoverReleaseTags(): Promise<readonly string[] | undefined> {
  const fetchImpl = (globalThis as { fetch?: unknown }).fetch
  if (typeof fetchImpl !== 'function') return undefined
  try {
    const response = await (fetchImpl as typeof fetch)(RELEASE_TAGS_URL, {
      headers: { accept: 'application/vnd.github+json', 'user-agent': `${UPDATE_BUNDLE_NAME}-update-check` },
      signal: AbortSignal.timeout(RELEASE_DISCOVERY_TIMEOUT_MS),
    })
    if (!response.ok) return undefined
    const raw = await response.text()
    if (raw.length > MAX_TAGS_BYTES) return undefined
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return undefined
    const names: string[] = []
    for (const entry of parsed) {
      const name = (entry as { name?: unknown } | null)?.name
      if (typeof name === 'string' && RELEASE_TAG_PATTERN.test(name)) names.push(name)
    }
    return names
  } catch {
    return undefined
  }
}

export function installUpdateRoute(options: InstallUpdateRouteOptions): void {
  const { ctx } = options
  if (typeof ctx.inject !== 'function') return
  const mount = (
    services: readonly string[],
    callback: (child: UpdateHostContext) => void,
    guard?: (child: UpdateHostContext) => boolean,
  ): void => {
    const inject = ctx.inject as (deps: readonly string[], cb: (child: UpdateHostContext) => void) => unknown
    inject(services, (child) => {
      if (guard !== undefined && !guard(child)) return
      callback(child)
    })
  }
  let routeMounted = false
  const mountRoute = (child: UpdateHostContext): void => {
    if (routeMounted) return
    routeMounted = true
    const webServer = child.webServer
    if (webServer === undefined) {
      options.logger?.warn?.(
        'dsh-workflow update route not mounted: the Host composition has no webServer service, '
        + 'so the settings-page upgrade falls back to its copy-paste command instead of this plugin',
      )
      return
    }
    const resolvePluginManager = (): UpdatePluginManager | undefined => managerOf(serviceOf(child, 'pluginManager'))
      ?? managerOf(serviceOf(ctx, 'pluginManager'))
    const discover = options.discover ?? discoverReleaseTags
    const envValue = process.env[UPDATE_CACHE_ENV]
    const releaseCache = options.releaseCache
      ?? (options.discover === undefined
        ? releaseTagCache({
          read: discover,
          ...envValue === undefined ? {} : { envValue },
        })
        : undefined)
    const connection = resolveConnection<UpdateConnection>(child)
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
    })))
  }
  mount(['webServer', 'connection', 'connection:authentication'], mountRoute)
  mount(['webServer', 'connection'], (child) => {
    if (child.get?.('connection:authentication') !== undefined) return
    mountRoute(child)
  })
}

function serviceOf(source: UpdateHostContext | undefined, name: string): unknown {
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

function managerOf(value: unknown): UpdatePluginManager | undefined {
  const candidate = value as UpdatePluginManager | undefined
  return typeof candidate?.listBundles === 'function' && typeof candidate.installBundle === 'function'
    ? candidate
    : undefined
}

function managerFor(deps: UpdateRouteDeps): UpdatePluginManager | undefined {
  return deps.resolvePluginManager !== undefined
    ? deps.resolvePluginManager()
    : managerOf(deps.pluginManager)
}

function discoveryFor(deps: UpdateRouteDeps): () => Promise<readonly string[] | undefined> {
  const discover = deps.discover ?? discoverReleaseTags
  if (deps.updateCache === undefined) return discover
  return () => deps.updateCache === undefined ? discover() : cachedRead(deps.updateCache, discover)
}

async function cachedRead(
  cache: ReleaseTagCache,
  discover: () => Promise<readonly string[] | undefined>,
): Promise<readonly string[] | undefined> {
  const reader = cache as ReleaseTagCache & { read?: () => Promise<readonly string[] | undefined> }
  if (typeof reader.read === 'function') return reader.read()
  const fresh = cache.get()
  if (fresh !== undefined) return fresh
  const answer = await discover()
  if (answer !== undefined) cache.set(answer)
  return answer
}

async function readTags(deps: UpdateRouteDeps): Promise<readonly string[] | undefined> {
  return readThrough(deps, discoveryFor(deps))
}

async function readTagsForInstall(
  deps: UpdateRouteDeps,
): Promise<{ tags: readonly string[] | undefined, cached: boolean }> {
  const hit = deps.updateCache?.get()
  if (hit !== undefined) return { tags: stringTags(hit), cached: true }
  return { tags: await readTags(deps), cached: false }
}

async function readTagsFresh(deps: UpdateRouteDeps): Promise<readonly string[] | undefined> {
  const tags = await readThrough(deps, deps.discover ?? discoverReleaseTags)
  if (tags !== undefined) deps.updateCache?.set(tags)
  return tags
}

async function readThrough(
  deps: UpdateRouteDeps,
  read: () => Promise<readonly string[] | undefined>,
): Promise<readonly string[] | undefined> {
  let tags: unknown
  try {
    tags = await read()
  } catch (error) {
    deps.logger?.warn?.(`dsh-workflow update route could not read the release tags: ${redactError(error)}`)
    return undefined
  }
  if (!Array.isArray(tags)) return undefined
  return stringTags(tags)
}

function stringTags(tags: readonly unknown[]): readonly string[] {
  return tags.filter((tag): tag is string => typeof tag === 'string')
}

async function readInstalledRow(manager: UpdatePluginManager, logger?: WorkflowLogger): Promise<InstalledRow> {
  let rows: readonly UpdateBundleRow[]
  try {
    rows = await manager.listBundles()
  } catch (error) {
    logger?.warn?.(`dsh-workflow update route could not read the installed bundles: ${redactError(error)}`)
    return { version: null, source: null, read: false }
  }
  const row = rows.find(candidate => candidate !== null && typeof candidate === 'object'
    && (candidate as { name?: unknown }).name === UPDATE_BUNDLE_NAME)
  const version = typeof row?.version === 'string' && row.version.trim() !== '' ? row.version.trim() : null
  const source = typeof row?.source === 'string' && row.source.trim() !== '' ? row.source.trim() : null
  return { version, source, read: true }
}

async function buildStatus(
  deps: UpdateRouteDeps,
  manager: UpdatePluginManager | undefined,
): Promise<UpdateStatus> {
  const tags = await readTags(deps)
  const latest = tags === undefined ? null : newestTag(tags)
  const installed = manager === undefined
    ? { version: null, source: null, read: false }
    : await readInstalledRow(manager, deps.logger)
  const current = installed.version
  let reason: UpdateReason | undefined
  if (manager === undefined) reason = 'update/unavailable'
  else if (latest === null) reason = 'update/discover'
  else if (current === null) reason = 'update/current'
  else if (!isNewer(latest, current)) reason = 'update/latest'
  return {
    current,
    latest,
    latestSource: tags === undefined ? 'none' : 'remote',
    canInstall: reason === undefined,
    ...reason === undefined ? {} : { reason },
    command: installCommand(latest ?? buildVersion()),
  }
}

async function rollBack(
  manager: UpdatePluginManager,
  previous: InstalledRow,
  currentVersion: string | null,
  logger?: WorkflowLogger,
): Promise<{ rolledBack: boolean, restored?: string }> {
  if (previous.version === null) return { rolledBack: false }
  if (currentVersion === previous.version) return { rolledBack: false }
  let spec: string | undefined
  if (previous.source !== null) spec = previous.source
  else {
    try {
      spec = releaseSpec(previous.version)
    } catch {
      spec = undefined
    }
  }
  if (spec === undefined) return { rolledBack: false }
  try {
    await manager.installBundle(spec, {
      saveExact: true,
      expected: { name: UPDATE_BUNDLE_NAME, version: previous.version },
    })
  } catch (error) {
    logger?.warn?.(`dsh-workflow update route could not restore ${UPDATE_BUNDLE_NAME}@${previous.version}: ${redactError(error)}`)
  }
  const after = await readInstalledRow(manager, logger)
  return after.version === previous.version
    ? { rolledBack: true, restored: previous.version }
    : { rolledBack: false }
}

export async function handleUpdateRoute(
  deps: UpdateRouteDeps,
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
    const method = (req.method ?? 'GET').toUpperCase()
    if (!UPDATE_ROUTE_METHODS.includes(method)) {
      deps.logger?.warn?.(
        `dsh-workflow update route refused ${method} ${typeof req.url === 'string' ? req.url : UPDATE_ROUTE_PATH}: `
        + 'this route reads with GET ?action=status and installs with POST {action:"install",tag}',
      )
      throw new UpdateError('update/method', `${method} is not supported: read with GET, install with POST`)
    }
    const body = method === 'GET'
      ? readQueryBody(req)
      : await readJsonBody(req)
    if (body === undefined) {
      throw new UpdateError('update/body', 'a JSON object body is required')
    }
    if (method === 'GET') {
      sendJson(res, 200, { ok: true, action: 'status', update: await buildStatus(deps, managerFor(deps)) })
      return
    }
    const action = body.action
    if (action !== 'install') {
      throw new UpdateError('update/action', `unknown action ${JSON.stringify(action)}; this route installs with {"action":"install","tag":"vX.Y.Z"}`)
    }
    const specFields = Object.keys(body).filter(key => /spec/i.test(key))
    if (specFields.length > 0) {
      throw new UpdateError('update/spec', `this route builds the installation spec itself; refuse ${specFields.join(', ')}`)
    }
    const tag = body.tag
    if (typeof tag !== 'string' || !RELEASE_TAG_PATTERN.test(tag)) {
      throw new UpdateError('update/tag', `tag must be a release tag of ${UPDATE_REPO} (vX.Y.Z), not ${JSON.stringify(tag)}`)
    }
    const target = tag.slice(1)
    const manager = managerFor(deps)
    const read = await readTagsForInstall(deps)
    let tags = read.tags
    let latest = tags === undefined ? null : newestTag(tags)
    if (manager === undefined) {
      const command = installCommand(latest ?? buildVersion())
      throw new UpdateError(
        'update/unavailable',
        `this Host has no plugin-manager service, so the upgrade cannot run here; run ${command} in a terminal`,
        command,
      )
    }
    if (tags === undefined) {
      throw new UpdateError(
        'update/discover',
        `the release list of ${UPDATE_REPO} could not be read, so ${tag} cannot be confirmed; run ${installCommand(target)} in a terminal`,
        installCommand(target),
      )
    }
    if (!tags.includes(tag)) {
      if (read.cached) {
        tags = await readTagsFresh(deps)
        latest = tags === undefined ? null : newestTag(tags)
      }
      if (tags === undefined) {
        throw new UpdateError(
          'update/discover',
          `the release list of ${UPDATE_REPO} could not be re-read, so ${tag} cannot be confirmed; run ${installCommand(target)} in a terminal`,
          installCommand(target),
        )
      }
      if (!tags.includes(tag)) {
        throw new UpdateError(
          'update/unknown-tag',
          `${tag} is not a published release of ${UPDATE_REPO}`,
          installCommand(latest ?? buildVersion()),
        )
      }
    }
    await withUpdateInstallLock(manager, async () => {
      const previous = await readInstalledRow(manager, deps.logger)
      if (!previous.read) {
        throw new UpdateError(
          'update/current',
          'the installed plugin state could not be read, so the upgrade was refused; retry when the profile manager is readable',
          installCommand(latest ?? target),
        )
      }
      if (previous.version !== null && !isNewer(target, previous.version)) {
        throw new UpdateError(
          'update/not-newer',
          `${target} is not newer than the installed ${previous.version}`,
          installCommand(latest ?? target),
        )
      }
      const spec = releaseSpec(target)
      let failure: unknown
      try {
        await manager.installBundle(spec, {
          saveExact: true,
          expected: { name: UPDATE_BUNDLE_NAME, version: target },
        })
      } catch (error) {
        failure = error
      }
      const installed = await readInstalledRow(manager, deps.logger)
      if (installed.version === target) {
        sendJson(res, 200, {
          ok: true,
          action: 'install',
          installed: { from: previous.version, to: installed.version, spec, saveExact: true },
        })
        return
      }
      const restored = await rollBack(manager, previous, installed.version, deps.logger)
      const code: UpdateErrorCode = failure === undefined ? 'update/readback' : 'update/install'
      const message = failure === undefined
        ? `the installation did not land on ${target}${installed.version === null ? '' : ` (the profile reads ${installed.version})`}`
        : redactError(failure)
      const failureCommand = installCommand(latest ?? target)
      sendJson(res, statusForUpdateCode(code), {
        ok: false,
        code,
        error: message,
        command: failureCommand,
        rolledBack: restored.rolledBack,
        ...restored.restored === undefined ? {} : { restored: restored.restored },
      })
    })
  } catch (error) {
    if (error instanceof BodyTooLarge) {
      sendJson(res, 413, { ok: false, code: 'update/body', error: error.message })
      return
    }
    if (error instanceof UpdateError) {
      const status = statusForUpdateCode(error.code)
      if (status === 405) res.setHeader('allow', UPDATE_ROUTE_METHODS.join(', '))
      sendJson(res, status, {
        ok: false,
        code: error.code,
        error: error.message,
        ...error.command === undefined ? {} : { command: error.command },
        rolledBack: false,
      })
      return
    }
    sendJson(res, 500, { ok: false, code: 'update/internal', error: redactError(error) })
  }
}

function statusForUpdateCode(code: UpdateErrorCode): number {
  switch (code) {
    case 'update/method': return 405
    case 'update/body': return 400
    case 'update/action': return 400
    case 'update/spec': return 400
    case 'update/tag': return 400
    case 'update/unknown-tag': return 409
    case 'update/not-newer': return 409
    case 'update/current': return 503
    case 'update/discover': return 503
    case 'update/unavailable': return 503
    case 'update/install': return 502
    case 'update/readback': return 502
    case 'update/internal': return 500
  }
}

function readQueryBody(req: IncomingMessage): Record<string, unknown> | undefined {
  const url = typeof req.url === 'string' ? req.url : ''
  const at = url.indexOf('?')
  if (at < 0) return { action: 'status' }
  const query = new URLSearchParams(url.slice(at + 1))
  const action = query.get('action') ?? 'status'
  if (action !== 'status') {
    throw new UpdateError(
      'update/method',
      `GET may only read: this route installs over POST (action=${JSON.stringify(action)})`,
    )
  }
  return { action }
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
