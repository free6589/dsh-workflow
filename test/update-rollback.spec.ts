import { readFileSync } from 'node:fs'
import { Readable } from 'node:stream'
import { describe, expect, it, vi } from 'vitest'
import {
  cacheDisabled,
  handleUpdateRoute,
  installUpdateRoute,
  RELEASE_CACHE_TTL_MS,
  RELEASE_TAG_PATTERN,
  releaseSpec,
  releaseTagCache,
  UPDATE_CACHE_ENV,
  UPDATE_BUNDLE_NAME,
  UPDATE_ROUTE_PATH,
} from '../src/update-surface.js'
import type {
  ReleaseTagCache,
  UpdateHostContext,
  UpdateInstallOptions,
  UpdatePluginManager,
  UpdateRouteDeps,
} from '../src/update-surface.js'

const PKG = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }


interface FakeResponse {
  statusCode: number
  headers: Record<string, string>
  setHeader(name: string, value: string): void
  end(chunk?: string): void
  readonly body: string
}

function fakeResponse(): FakeResponse {
  const chunks: string[] = []
  return {
    statusCode: 0,
    headers: {},
    setHeader(name, value) { this.headers[name] = value },
    end(chunk) { if (chunk !== undefined) chunks.push(chunk) },
    get body() { return chunks.join('') },
  }
}

function fakeRequest(method: string, body?: unknown): never {
  const payload = body === undefined ? [] : [Buffer.from(JSON.stringify(body))]
  return Object.assign(Readable.from(payload), {
    method,
    headers: {},
    url: UPDATE_ROUTE_PATH,
    destroy: () => {},
  }) as never
}

function tagListResponse(names: readonly string[]): { ok: true, text(): Promise<string> } {
  return { ok: true, text: async () => JSON.stringify(names.map((name) => ({ name }))) }
}

interface Row { name: string, version?: string, source?: string }

interface ManagerState {
  rows: Row[]
  installs: { spec: string, options: UpdateInstallOptions | undefined }[]
}

function fakeManager(options: {
  rows?: Row[]
  onInstall?: (call: { options: UpdateInstallOptions | undefined, state: ManagerState, index: number }) => void
} = {}): { manager: UpdatePluginManager, state: ManagerState } {
  const state: ManagerState = {
    rows: options.rows?.map(row => ({ ...row })) ?? [{ name: UPDATE_BUNDLE_NAME, version: '0.13.31' }],
    installs: [],
  }
  return {
    state,
    manager: {
      async listBundles() { return state.rows.map(row => ({ ...row })) },
      async installBundle(spec: string, installOptions?: UpdateInstallOptions) {
        state.installs.push({ spec, options: installOptions })
        if (options.onInstall !== undefined) {
          options.onInstall({ options: installOptions, state, index: state.installs.length })
          return { changed: true }
        }
        const expected = installOptions?.expected
        if (expected !== undefined) {
          state.rows = state.rows.some(row => row.name === expected.name)
            ? state.rows.map(row => row.name === expected.name ? { ...row, version: expected.version } : row)
            : [...state.rows, { name: expected.name, version: expected.version }]
        }
        return { changed: true }
      },
    },
  }
}

function deps(options: {
  manager?: UpdatePluginManager
  discover?: () => Promise<readonly string[] | undefined>
  updateCache?: ReleaseTagCache
} = {}): UpdateRouteDeps {
  return {
    ...options.manager === undefined ? {} : { pluginManager: options.manager },
    discover: options.discover ?? (async () => ['v0.13.31', 'v0.13.32']),
    ...options.updateCache === undefined ? {} : { updateCache: options.updateCache },
  }
}

async function call(
  routeDeps: UpdateRouteDeps,
  method: string,
  body?: unknown,
): Promise<{ status: number, json: Record<string, unknown> | undefined }> {
  const response = fakeResponse()
  await handleUpdateRoute(routeDeps, fakeRequest(method, body), response as never)
  let json: Record<string, unknown> | undefined
  try {
    json = JSON.parse(response.body) as Record<string, unknown>
  } catch {
    json = undefined
  }
  return { status: response.statusCode, json }
}

function wiringContext(options: {
  lookup?: Record<string, unknown>
} = {}): { ctx: UpdateHostContext, routes: { path: string, handler: (req: never, res: FakeResponse) => Promise<void> | void }[] } {
  const routes: { path: string, handler: (req: never, res: FakeResponse) => Promise<void> | void }[] = []
  const child: UpdateHostContext = {
    webServer: {
      register: (route: { kind: 'exact', path: string, handler: (req: never, res: FakeResponse) => Promise<void> | void }) => {
        routes.push(route)
        return () => {}
      },
    } as unknown as NonNullable<UpdateHostContext['webServer']>,
    connection: { requestRejection: () => undefined },
    effect: (installer: () => undefined | (() => unknown)) => { installer(); return undefined },
  }
  const ctx: UpdateHostContext = {
    inject: (_names: readonly string[], callback: (child: UpdateHostContext) => void) => { callback(child) },
    get: (name: string) => options.lookup?.[name],
  }
  return { ctx, routes }
}

async function getStatus(routeDeps: UpdateRouteDeps): Promise<Record<string, unknown>> {
  const result = await call(routeDeps, 'GET', undefined)
  expect(result.status).toBe(200)
  const update = result.json?.update
  expect(update).toBeTypeOf('object')
  return update as Record<string, unknown>
}


describe('the install source stays one exact tag shape', () => {
  it('keeps RELEASE_TAG_PATTERN byte-for-byte and the spec builder pinned to it', () => {
    expect(RELEASE_TAG_PATTERN.source).toBe(
      /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.source,
    )
    expect(releaseSpec('0.13.32')).toBe('github:free6589/dsh-workflow#v0.13.32')
    expect(() => releaseSpec('0.13.32-rc1')).toThrow()
    expect(() => releaseSpec('main')).toThrow()
  })
})


describe('a failed install answers with the copy-paste command', () => {
  it('pins the command to the requested release when the install throws', async () => {
    const token = `ghp_${'B'.repeat(36)}`
    const { manager, state } = fakeManager({
      onInstall: () => { throw new Error(`pnpm run failed: ${token}`) },
    })
    const result = await call(deps({ manager }), 'POST', { action: 'install', tag: 'v0.13.32' })
    expect(result.status).toBe(502)
    expect(result.json).toMatchObject({ ok: false, code: 'update/install', rolledBack: false })
    const command = result.json?.command
    expect(typeof command).toBe('string')
    expect(String(command)).toContain('dsh plugin --profile <profile> add')
    expect(String(command)).toContain('github:free6589/dsh-workflow#v0.13.32')
    expect(String(result.json?.error)).not.toContain(token)
    expect(state.installs).toHaveLength(1)
  })

  it('pins the command when the install lands on another version and is rolled back', async () => {
    const source = 'github:free6589/dsh-workflow#0123456789abcdef'
    const { manager, state } = fakeManager({
      rows: [{ name: UPDATE_BUNDLE_NAME, version: '0.13.31', source }],
      onInstall: ({ options, state: s, index }) => {
        if (index === 1) {
          s.rows = [{ ...s.rows[0]!, version: '0.13.33' }]
          return
        }
        s.rows = [{ ...s.rows[0]!, version: options?.expected?.version ?? '0.13.31' }]
      },
    })
    const result = await call(deps({ manager }), 'POST', { action: 'install', tag: 'v0.13.32' })
    expect(result.status).toBe(502)
    expect(result.json).toMatchObject({
      ok: false,
      code: 'update/readback',
      rolledBack: true,
      restored: '0.13.31',
    })
    expect(String(result.json?.command)).toContain('#v0.13.32')
    expect(state.installs[1]!.spec).toBe(source)
  })

  it('still answers the command when the profile had no readable row at all', async () => {
    const { manager } = fakeManager({ rows: [], onInstall: () => { throw new Error('pnpm exited 1') } })
    const result = await call(deps({ manager }), 'POST', { action: 'install', tag: 'v0.13.32' })
    expect(result.status).toBe(502)
    expect(result.json).toMatchObject({ ok: false, code: 'update/install', rolledBack: false })
    expect(String(result.json?.command)).toContain('#v0.13.32')
  })

  it('names the command inside the no-manager and unreadable-release-list refusals', async () => {
    const noManager = await call(deps(), 'POST', { action: 'install', tag: 'v0.13.32' })
    expect(noManager.status).toBe(503)
    expect(noManager.json).toMatchObject({ ok: false, code: 'update/unavailable' })
    expect(String(noManager.json?.error)).toContain('dsh plugin')
    expect(String(noManager.json?.error)).toContain('#v0.13.32')

    const { manager } = fakeManager()
    const offline = await call(
      deps({ manager, discover: async () => undefined }),
      'POST',
      { action: 'install', tag: 'v0.13.32' },
    )
    expect(offline.status).toBe(503)
    expect(offline.json).toMatchObject({ ok: false, code: 'update/discover' })
    expect(String(offline.json?.error)).toContain('#v0.13.32')
  })
})


describe('every degraded GET status keeps its own stated answer and the command', () => {
  it('answers the timeout like offline: no latest, the build-version command', async () => {
    const timeoutError = new Error('The operation was aborted due to timeout')
    timeoutError.name = 'TimeoutError'
    const { manager } = fakeManager()
    const update = await getStatus(deps({
      manager,
      discover: async () => { throw timeoutError },
    }))
    expect(update).toMatchObject({ latest: null, latestSource: 'none', canInstall: false, reason: 'update/discover' })
    expect(String(update.command)).toContain('dsh plugin')
    expect(String(update.command)).toContain(`#v${PKG.version}`)
  })

  it('answers offline the same way, with the command as the only way out', async () => {
    const { manager } = fakeManager()
    const update = await getStatus(deps({ manager, discover: async () => undefined }))
    expect(update).toMatchObject({ latest: null, latestSource: 'none', canInstall: false, reason: 'update/discover' })
    expect(String(update.command)).toContain('dsh plugin')
  })

  it('answers a missing plugin manager with update/unavailable and the command', async () => {
    const update = await getStatus(deps())
    expect(update).toMatchObject({ current: null, canInstall: false, reason: 'update/unavailable' })
    expect(String(update.command)).toContain('dsh plugin')
  })

  it('answers an unreadable profile with update/current and never invents a version', async () => {
    const { manager } = fakeManager()
    const broken: UpdatePluginManager = {
      listBundles: () => { throw new Error('profile is unreadable') },
      installBundle: manager.installBundle,
    }
    const update = await getStatus(deps({ manager: broken }))
    expect(update).toMatchObject({ current: null, canInstall: false, reason: 'update/current' })
    expect(String(update.command)).toContain('dsh plugin')
  })
})


describe('the default lookup cache is bounded, failure-proof and switchable', () => {
  it('exposes the shipped TTL', () => {
    expect(RELEASE_CACHE_TTL_MS).toBe(60_000)
  })

  it('reuses one successful read within the TTL and re-reads after it', async () => {
    let now = 1_000
    let reads = 0
    const cache = releaseTagCache({
      read: async () => {
        reads += 1
        return ['v0.13.32']
      },
      now: () => now,
    })
    const first = await cache.read()
    expect(first).toEqual(['v0.13.32'])
    expect(await cache.read()).toEqual(['v0.13.32'])
    expect(await cache.read()).toEqual(['v0.13.32'])
    expect(reads).toBe(1)
    now += RELEASE_CACHE_TTL_MS - 1
    expect(await cache.read()).toEqual(['v0.13.32'])
    expect(reads).toBe(1)
    now += 1
    expect(await cache.read()).toEqual(['v0.13.32'])
    expect(reads).toBe(2)
  })

  it('never caches a failed read, so recovery from an outage is immediate', async () => {
    let now = 1_000
    let offline = true
    let reads = 0
    const cache = releaseTagCache({
      read: async () => {
        reads += 1
        if (offline) return undefined
        return ['v0.13.32']
      },
      now: () => now,
    })
    expect(await cache.read()).toBeUndefined()
    expect(cache.get()).toBeUndefined()
    offline = false
    expect(await cache.read()).toEqual(['v0.13.32'])
    expect(reads).toBe(2)
    expect(cache.get()).toEqual(['v0.13.32'])
  })

  it('shares one in-flight lookup across concurrent requests', async () => {
    let reads = 0
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    const cache = releaseTagCache({
      read: async () => {
        reads += 1
        await gate
        return ['v0.13.32']
      },
    })
    const first = cache.read()
    const second = cache.read()
    release()
    const [a, b] = await Promise.all([first, second])
    expect(a).toEqual(['v0.13.32'])
    expect(b).toEqual(['v0.13.32'])
    expect(reads).toBe(1)
  })

  it('reads the env switch: off values disable it, other values keep it', async () => {
    for (const value of ['off', 'false', '0', ' OFF ', 'False']) {
      expect(cacheDisabled(value), value).toBe(true)
    }
    for (const value of [undefined, '', 'on', 'true', '1', 'no-cache']) {
      expect(cacheDisabled(value), String(value)).toBe(false)
    }

    let reads = 0
    const disabled = releaseTagCache({
      read: async () => {
        reads += 1
        return ['v0.13.32']
      },
      envValue: 'off',
    })
    expect(await disabled.read()).toEqual(['v0.13.32'])
    expect(await disabled.read()).toEqual(['v0.13.32'])
    expect(disabled.get()).toBeUndefined()
    expect(reads).toBe(2)
  })
})

describe('the mounted route uses the cache without changing any answer', () => {
  it('keeps one lookup per request when the caller injected its own discovery', async () => {
    let reads = 0
    const { ctx, routes } = wiringContext()
    installUpdateRoute({
      ctx,
      discover: async () => {
        reads += 1
        return ['v0.13.31', 'v0.13.32']
      },
    })
    expect(routes).toHaveLength(1)
    const first = fakeResponse()
    await routes[0]!.handler(fakeRequest('GET', undefined) as never, first)
    const second = fakeResponse()
    await routes[0]!.handler(fakeRequest('GET', undefined) as never, second)
    expect(reads).toBe(2)
    expect(JSON.parse(first.body)).toMatchObject({ ok: true, update: { latest: '0.13.32' } })
    expect(JSON.parse(second.body)).toMatchObject({ ok: true, update: { latest: '0.13.32' } })
  })

  it('serves two GET statuses from one lookup when a release cache is mounted', async () => {
    let reads = 0
    let now = 1_000
    const { manager } = fakeManager()
    const { ctx, routes } = wiringContext({ lookup: { pluginManager: manager } })
    installUpdateRoute({
      ctx,
      releaseCache: releaseTagCache({
        read: async () => {
          reads += 1
          return ['v0.13.31', 'v0.13.32']
        },
        now: () => now,
      }),
    })
    const first = fakeResponse()
    await routes[0]!.handler(fakeRequest('GET', undefined) as never, first)
    const second = fakeResponse()
    await routes[0]!.handler(fakeRequest('GET', undefined) as never, second)
    expect(reads).toBe(1)
    expect(JSON.parse(first.body)).toMatchObject({ ok: true, update: { latest: '0.13.32', canInstall: true } })
    expect(JSON.parse(second.body)).toMatchObject({ ok: true, update: { latest: '0.13.32', canInstall: true } })
    now += RELEASE_CACHE_TTL_MS + 1
    const third = fakeResponse()
    await routes[0]!.handler(fakeRequest('GET', undefined) as never, third)
    expect(reads).toBe(2)
  })

  it('reads once per request when the env switch is off', async () => {
    let fetches = 0
    const previous = process.env[UPDATE_CACHE_ENV]
    process.env[UPDATE_CACHE_ENV] = 'off'
    try {
      vi.stubGlobal('fetch', async () => {
        fetches += 1
        return tagListResponse(['v0.13.31', 'v0.13.32'])
      })
      const { ctx, routes } = wiringContext()
      installUpdateRoute({ ctx })
      const one = fakeResponse()
      await routes[0]!.handler(fakeRequest('GET', undefined) as never, one)
      const two = fakeResponse()
      await routes[0]!.handler(fakeRequest('GET', undefined) as never, two)
      expect(fetches).toBe(2)
      expect(JSON.parse(one.body)).toMatchObject({ ok: true, update: { latest: '0.13.32' } })
      expect(JSON.parse(two.body)).toMatchObject({ ok: true, update: { latest: '0.13.32' } })
    } finally {
      vi.unstubAllGlobals()
      if (previous === undefined) delete process.env[UPDATE_CACHE_ENV]
      else process.env[UPDATE_CACHE_ENV] = previous
    }
  })

  it('serves the second request from the route-built cache when the env switch is unset', async () => {
    let fetches = 0
    const previous = process.env[UPDATE_CACHE_ENV]
    delete process.env[UPDATE_CACHE_ENV]
    try {
      vi.stubGlobal('fetch', async () => {
        fetches += 1
        return tagListResponse(['v0.13.31', 'v0.13.32'])
      })
      const { ctx, routes } = wiringContext()
      installUpdateRoute({ ctx })
      const one = fakeResponse()
      await routes[0]!.handler(fakeRequest('GET', undefined) as never, one)
      const two = fakeResponse()
      await routes[0]!.handler(fakeRequest('GET', undefined) as never, two)
      expect(fetches).toBe(1)
      expect(JSON.parse(one.body)).toMatchObject({ ok: true, update: { latest: '0.13.32' } })
      expect(JSON.parse(two.body)).toMatchObject({ ok: true, update: { latest: '0.13.32' } })
    } finally {
      vi.unstubAllGlobals()
      if (previous === undefined) delete process.env[UPDATE_CACHE_ENV]
      else process.env[UPDATE_CACHE_ENV] = previous
    }
  })
})
