import { Readable } from 'node:stream'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Session } from '@deepseek-ai/dsh-session'
import { createSession } from './session-fixture.js'
import { workflowCommand } from '../src/command.js'
import { readModeRecord } from '../src/mode.js'
import { canAcceptBlock } from '../src/user-source.js'
import { handleModeRoute, installModeRoute, MODE_ROUTE_PATH } from '../src/mode-surface.js'
import type { ModeHostContext, ModeRouteDeps, ModeState } from '../src/mode-surface.js'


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

function fakeRequest(method: string, body?: unknown, url?: string): never {
  const payload = body === undefined
    ? []
    : [Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))]
  const stream = Readable.from(payload)
  return Object.assign(stream, {
    method,
    headers: {},
    url: url ?? MODE_ROUTE_PATH,
    destroy: () => {},
  }) as never
}


const SESSION = '7f2c5b64-1111-2222-3333-444455556666'
const OTHER_SESSION = '9a1db8e2-aaaa-bbbb-cccc-ddddeeeeffff'

function session(id = SESSION): Session {
  return createSession(id as never)
}

function storeOf(sessions: readonly Session[]): { get(id: string): Session | undefined } {
  return { get: (id: string) => sessions.find(candidate => String(candidate.id) === id) }
}

function deps(
  sessions: readonly Session[],
  fallback = true,
  extra: Partial<ModeRouteDeps> = {},
): ModeRouteDeps {
  return { sessions: storeOf(sessions), fallback: () => fallback, ...extra }
}

async function call(
  routeDeps: ModeRouteDeps,
  method: string,
  body?: unknown,
  url?: string,
): Promise<{ status: number; body: string; json: Record<string, unknown> | undefined; response: FakeResponse }> {
  const response = fakeResponse()
  await handleModeRoute(routeDeps, fakeRequest(method, body, url), response as never)
  let json: Record<string, unknown> | undefined
  try {
    json = JSON.parse(response.body) as Record<string, unknown>
  } catch {
    json = undefined
  }
  return { status: response.statusCode, body: response.body, json, response }
}

function modeOf(result: { json: Record<string, unknown> | undefined }): ModeState {
  const mode = result.json?.mode
  expect(mode).toBeTypeOf('object')
  return mode as ModeState
}


describe('switch status: one record, and the live fallback when there is none', () => {
  it('reports the deployment default when the session has no record', async () => {
    const target = session()
    const on = await call(deps([target], true), 'POST', { action: 'status', sessionId: SESSION })
    expect(on.status).toBe(200)
    expect(on.json).toMatchObject({ ok: true, action: 'status' })
    expect(modeOf(on)).toEqual({
      enabled: true,
      source: 'default',
      setBy: null,
      turn: null,
      workflowMode: null,
      fallback: true,
    })
    expect(readModeRecord(target)).toBeUndefined()

    const off = await call(deps([target], false), 'POST', { action: 'status', sessionId: SESSION })
    expect(modeOf(off)).toMatchObject({ enabled: false, source: 'default', fallback: false })
  })

  it('reports the record over the fallback, in both directions', async () => {
    const target = session()
    await call(deps([target], true), 'POST', { action: 'set', sessionId: SESSION, enabled: false })
    const read = await call(deps([target], true), 'POST', { action: 'status', sessionId: SESSION })
    expect(modeOf(read)).toMatchObject({
      enabled: false,
      source: 'record',
      setBy: 'switch:mode',
      fallback: true,
    })

    await call(deps([target], false), 'POST', { action: 'set', sessionId: SESSION, enabled: true })
    const again = await call(deps([target], false), 'POST', { action: 'status', sessionId: SESSION })
    expect(modeOf(again)).toMatchObject({ enabled: true, source: 'record', fallback: false })
  })

  it('leaves another session\'s switch untouched', async () => {
    const first = session(SESSION)
    const second = session(OTHER_SESSION)
    await call(deps([first, second], true), 'POST', { action: 'set', sessionId: SESSION, enabled: false })
    const secondRead = await call(deps([first, second], true), 'POST', { action: 'status', sessionId: OTHER_SESSION })
    expect(modeOf(secondRead)).toMatchObject({ enabled: true, source: 'default' })
    expect(readModeRecord(second)).toBeUndefined()
  })
})


function loadDisplayCopy(): { text: (t: (key: string) => string, state: Record<string, unknown>) => string, translate: (locale: string, key: string) => string } {
  const source = readFileSync(new URL('../src/client/index.js', import.meta.url), 'utf8')
  let registration: { id: string, factory: (require: (id: string) => unknown) => Record<string, any> } | undefined
  const record = globalThis as unknown as { window?: { __ModuleLoader__?: { load(spec: never): void } } | undefined }
  const previous = record.window
  record.window = { __ModuleLoader__: { load: (spec) => { registration = spec } } }
  try {
    new Function(source)()
  } finally {
    record.window = previous
  }
  expect(registration?.id).toBe('dsh-workflow')
  const react = {
    createElement: () => null,
    useState: (value: unknown) => [value, () => {}],
    useEffect: () => {},
    useRef: (value: unknown) => ({ current: value }),
    useMemo: (factory: () => unknown) => factory(),
    useSyncExternalStore: () => undefined,
  }
  const bundle = registration!.factory((id) => {
    if (id === 'react') return react
    throw new Error(`the bundle must not require ${id} at load time`)
  })
  return {
    text: bundle['DSH_WORKFLOW_MODE'].text,
    translate: (locale, key) => bundle['DSH_WORKFLOW_INTERNALS'].translate(locale, key),
  }
}

describe('the switch and the route disagree on purpose: effective value vs the session\'s own record (D-154)', () => {
  it('answers {enabled:true, source:"default"} and displays "not set yet" for one unrecorded session', async () => {
    const target = session()
    const answer = await call(deps([target], true), 'POST', { action: 'status', sessionId: SESSION })
    expect(answer.status).toBe(200)
    expect(modeOf(answer)).toEqual({
      enabled: true,
      source: 'default',
      setBy: null,
      turn: null,
      workflowMode: null,
      fallback: true,
    })
    expect(readModeRecord(target)).toBeUndefined()

    const display = loadDisplayCopy()
    for (const locale of ['zh', 'en']) {
      const t = (key: string) => display.translate(locale, key)
      const line = display.text(t, { phase: 'ready', mode: modeOf(answer) })
      expect(line, `${locale}: unrecorded session shows the no-record word`).toBe(display.translate(locale, 'mode.switch.notOn'))
      expect(line, `${locale}: and never the on-word`).not.toBe(display.translate(locale, 'mode.switch.on'))
    }
  })
})


describe('switch set: writes the same durable record the command writes', () => {
  it('off writes { enabled:false, setBy:"switch:mode" } and carries no workflow shape', async () => {
    const target = session()
    const result = await call(deps([target], true), 'POST', { action: 'set', sessionId: SESSION, enabled: false })
    expect(result.status).toBe(200)
    expect(result.json).toMatchObject({ ok: true, action: 'set' })
    expect(modeOf(result)).toEqual({
      enabled: false,
      source: 'record',
      setBy: 'switch:mode',
      turn: 0,
      workflowMode: null,
      fallback: true,
    })
    expect(readModeRecord(target)).toMatchObject({ v: 1, enabled: false, setBy: 'switch:mode', turn: 0 })
    expect(readModeRecord(target)?.workflowMode).toBeUndefined()
  })

  it('on selects the full workflow, exactly like an explicit `/workflow`', async () => {
    const target = session()
    const result = await call(deps([target], false), 'POST', { action: 'set', sessionId: SESSION, enabled: true })
    expect(modeOf(result)).toMatchObject({
      enabled: true,
      source: 'record',
      setBy: 'switch:mode',
      turn: 0,
      workflowMode: 'full',
      fallback: false,
    })
    expect(readModeRecord(target)).toMatchObject({ enabled: true, setBy: 'switch:mode', workflowMode: 'full' })
  })

  it('refuses a non-boolean `enabled` without touching the record', async () => {
    const target = session()
    for (const enabled of ['false', 0, null, {}]) {
      const refused = await call(deps([target], true), 'POST', { action: 'set', sessionId: SESSION, enabled })
      expect(refused.status).toBe(400)
      expect(refused.json).toMatchObject({ ok: false, code: 'mode/enabled' })
    }
    expect(readModeRecord(target)).toBeUndefined()
  })

  it('answers mode/write when the session refuses the append, and does not claim the state', async () => {
    const refusing = session()
    Object.defineProperty(refusing, 'ownEvents', { value: () => [], configurable: true })
    const routeDeps: ModeRouteDeps = {
      sessions: { get: () => refusing },
      fallback: () => true,
    }
    const result = await call(routeDeps, 'POST', { action: 'set', sessionId: SESSION, enabled: false })
    expect(result.status).toBe(503)
    expect(result.json).toMatchObject({ ok: false, code: 'mode/write' })
    expect(String(result.json?.error)).toContain('not readable back')
    expect(result.json?.mode).toBeUndefined()
  })
})


describe('switch route refusals', () => {
  it('reads the switch over GET, so a method-refusing middle box cannot blank the button', async () => {
    const target = session()
    const result = await call(
      deps([target], true),
      'GET',
      undefined,
      `${MODE_ROUTE_PATH}?action=status&sessionId=${SESSION}`,
    )
    expect(result.status).toBe(200)
    expect(result.json).toMatchObject({ ok: true, action: 'status' })
    expect(modeOf(result)).toMatchObject({ enabled: true, source: 'default' })
    expect(readModeRecord(target)).toBeUndefined()
  })

  it('refuses a write over GET and any other method, and says which method it refused', async () => {
    const target = session()
    const written = await call(
      deps([target], true),
      'GET',
      undefined,
      `${MODE_ROUTE_PATH}?action=set&sessionId=${SESSION}&enabled=true`,
    )
    expect(written.status).toBe(405)
    expect(written.json).toMatchObject({ ok: false, code: 'mode/method' })
    expect(written.response.headers['allow']).toBe('GET, POST')
    expect(readModeRecord(target)).toBeUndefined()

    const warned: string[] = []
    const put = await call(
      deps([target], true, { logger: { warn: (message: string) => { warned.push(message) } } as never }),
      'PUT',
      { action: 'status', sessionId: SESSION },
    )
    expect(put.status).toBe(405)
    expect(put.json).toMatchObject({ ok: false, code: 'mode/method' })
    expect(put.response.headers['allow']).toBe('GET, POST')
    expect(warned.some(message => message.includes('PUT'))).toBe(true)
  })

  it('rejects an unknown action and a body that is not a JSON object', async () => {
    const target = session()
    const unknown = await call(deps([target], true), 'POST', { action: 'toggle', sessionId: SESSION })
    expect(unknown.status).toBe(400)
    expect(unknown.json).toMatchObject({ ok: false, code: 'mode/action' })

    const notJson = await call(deps([target], true), 'POST', 'not json')
    expect(notJson.status).toBe(400)
    expect(notJson.json).toMatchObject({ ok: false, code: 'mode/body' })

    const arrayBody = await call(deps([target], true), 'POST', '[1,2]')
    expect(arrayBody.status).toBe(400)
    expect(arrayBody.json).toMatchObject({ ok: false, code: 'mode/body' })

    const empty = await call(deps([target], true), 'POST')
    expect(empty.status).toBe(400)
    expect(empty.json).toMatchObject({ ok: false, code: 'mode/body' })
  })

  it('names a missing sessionId separately from a session that is not live', async () => {
    const target = session()
    const missing = await call(deps([target], true), 'POST', { action: 'status' })
    expect(missing.status).toBe(400)
    expect(missing.json).toMatchObject({ ok: false, code: 'mode/request' })

    const warned: string[] = []
    const unknown = await call(
      deps([target], true, { logger: { warn: (message: string) => { warned.push(message) } } as never }),
      'POST',
      { action: 'status', sessionId: OTHER_SESSION },
    )
    expect(unknown.status).toBe(404)
    expect(unknown.json).toMatchObject({ ok: false, code: 'mode/not-live' })
    const message = String(unknown.json?.error ?? '')
    expect(message).not.toContain('no live session')
    expect(message).not.toContain(OTHER_SESSION)
    expect(message).toContain('not live')
    expect(warned.some(line => line.includes(OTHER_SESSION))).toBe(true)
  })

  it('says the Host has no session store rather than answering an invented state', async () => {
    const unavailable = await call({ fallback: () => true }, 'POST', { action: 'status', sessionId: SESSION })
    expect(unavailable.status).toBe(503)
    expect(unavailable.json).toMatchObject({ ok: false, code: 'mode/unavailable' })
  })

  it('states an unreadable configuration rather than guessing a default', async () => {
    const target = session()
    const broken = () => { throw new Error('config is invalid') }
    const result = await call({ sessions: storeOf([target]), fallback: broken }, 'POST', {
      action: 'status',
      sessionId: SESSION,
    })
    expect(result.status).toBe(503)
    expect(result.json).toMatchObject({ ok: false, code: 'mode/config' })
  })

  it('still answers a written record when the configuration is unreadable', async () => {
    const target = session()
    const broken = () => { throw new Error('config is invalid') }
    await call(deps([target], true), 'POST', { action: 'set', sessionId: SESSION, enabled: false })
    const read = await call({ sessions: storeOf([target]), fallback: broken }, 'POST', {
      action: 'status',
      sessionId: SESSION,
    })
    expect(read.status).toBe(200)
    expect(modeOf(read)).toMatchObject({ enabled: false, source: 'record', fallback: null })
  })

  it('refuses a request the composition\'s fence rejects, before any read', async () => {
    const target = session()
    const result = await call(
      deps([target], true, { connection: { requestRejection: () => 403 } }),
      'POST',
      { action: 'set', sessionId: SESSION, enabled: false },
    )
    expect(result.status).toBe(403)
    expect(result.body).toBe('')
    expect(readModeRecord(target)).toBeUndefined()
  })
})


interface FakeRoute {
  kind: string
  path: string
  handler: (req: unknown, res: FakeResponse) => void | Promise<void>
}

function wiring(options: { webServer?: boolean; sessions?: Session[] } = {}) {
  const routes: FakeRoute[] = []
  const effects: (() => unknown)[] = []
  const webServer = {
    register: (route: FakeRoute) => {
      routes.push(route)
      return () => {}
    },
  }
  const sessions = options.sessions ?? []
  const child: ModeHostContext = {
    ...options.webServer === false ? {} : { webServer: webServer as unknown as NonNullable<ModeHostContext['webServer']> },
    connection: { requestRejection: () => undefined },
    sessions: storeOf(sessions),
    effect: ((installer: () => unknown) => {
      const disposer = installer()
      if (typeof disposer === 'function') effects.push(disposer as () => unknown)
      return disposer
    }) as unknown as NonNullable<ModeHostContext['effect']>,
  }
  const ctx: ModeHostContext = {
    sessions: storeOf(sessions),
    inject: (_deps: readonly string[], callback: (child: ModeHostContext) => void) => { callback(child) },
    effect: ((installer: () => unknown) => {
      const disposer = installer()
      if (typeof disposer === 'function') effects.push(disposer as () => unknown)
      return disposer
    }) as unknown as NonNullable<ModeHostContext['effect']>,
  }
  installModeRoute({ ctx, fallback: () => true })
  return { routes, effects }
}

interface CordisDouble {
  injected: Record<string, unknown>
  lookup: Record<string, unknown>
}

function cordisContext(double: CordisDouble): ModeHostContext {
  const target = {
    inject: (_deps: readonly string[], callback: (child: ModeHostContext) => void) => { callback(proxy) },
    get: (name: string) => double.lookup[name],
    effect: (installer: () => undefined | (() => unknown)) => installer(),
  }
  const proxy: ModeHostContext = new Proxy(target as unknown as ModeHostContext, {
    get(object, property, receiver) {
      if (typeof property !== 'string' || Reflect.has(object, property)) {
        return Reflect.get(object, property, receiver)
      }
      if (Reflect.has(double.injected, property)) return double.injected[property]
      throw new Error(`cannot get property "${property}" without inject`)
    },
    has: (object, property) => Reflect.has(object, property) || Reflect.has(double.injected, property as string),
  })
  return proxy
}

describe('mounting the switch route', () => {
  it('registers one exact route on the switch path, tied to the plugin lifetime', () => {
    const wired = wiring()
    expect(wired.routes).toHaveLength(1)
    expect(wired.routes[0]!.kind).toBe('exact')
    expect(wired.routes[0]!.path).toBe(MODE_ROUTE_PATH)
    expect(MODE_ROUTE_PATH).toBe('/dsh-workflow/mode')
    expect(wired.effects).toHaveLength(1)
  })

  it('registers nothing without a web server, and stays inert without `inject`', () => {
    expect(wiring({ webServer: false }).routes).toHaveLength(0)
    const noInject: ModeHostContext = {}
    expect(() => installModeRoute({ ctx: noInject, fallback: () => true })).not.toThrow()
  })

  it('warns when the composition has no web server, so a silent 405 is diagnosable', () => {
    const warned: string[] = []
    const child: ModeHostContext = {
      connection: { requestRejection: () => undefined },
      effect: (() => {}) as unknown as NonNullable<ModeHostContext['effect']>,
    }
    const ctx: ModeHostContext = {
      inject: (_deps: readonly string[], callback: (child: ModeHostContext) => void) => { callback(child) },
    }
    installModeRoute({ ctx, fallback: () => true, logger: { warn: (message: string) => { warned.push(message) } } as never })
    expect(warned.some(message => message.includes('no webServer'))).toBe(true)
  })

  it('mounts without an injected `sessions` and resolves the store through `get`', async () => {
    const target = session()
    const routes: FakeRoute[] = []
    const webServer = {
      register: (route: FakeRoute) => {
        routes.push(route)
        return () => {}
      },
    }
    const ctx = cordisContext({
      injected: { webServer, connection: { requestRejection: () => undefined } },
      lookup: { sessions: storeOf([target]) },
    })
    installModeRoute({ ctx, fallback: () => true })
    expect(routes).toHaveLength(1)

    const posted = fakeResponse()
    await routes[0]!.handler(fakeRequest('POST', { action: 'status', sessionId: SESSION }), posted)
    expect(posted.statusCode).toBe(200)
    expect(posted.body).not.toContain('mode/internal')
    expect(JSON.parse(posted.body)).toMatchObject({
      ok: true,
      action: 'status',
      mode: { enabled: true, source: 'default', fallback: true },
    })

    const written = fakeResponse()
    await routes[0]!.handler(fakeRequest('POST', { action: 'set', sessionId: SESSION, enabled: false }), written)
    expect(written.statusCode).toBe(200)
    expect(written.body).not.toContain('mode/internal')
    expect(JSON.parse(written.body)).toMatchObject({ ok: true, action: 'set', mode: { enabled: false, source: 'record' } })
    expect(readModeRecord(target)).toMatchObject({ enabled: false, setBy: 'switch:mode' })

    const read = fakeResponse()
    await routes[0]!.handler(
      fakeRequest('GET', undefined, `${MODE_ROUTE_PATH}?action=status&sessionId=${SESSION}`),
      read,
    )
    expect(read.statusCode).toBe(200)
    expect(JSON.parse(read.body)).toMatchObject({ ok: true, mode: { enabled: false, source: 'record' } })
  })

  it('answers a composition with no store at all as unavailable, never as a missing session', async () => {
    const routes: FakeRoute[] = []
    const child: ModeHostContext = {
      webServer: { register: (route: FakeRoute) => { routes.push(route); return () => {} } } as unknown as NonNullable<ModeHostContext['webServer']>,
      connection: { requestRejection: () => undefined },
      effect: ((installer: () => unknown) => {
        installer()
        return () => {}
      }) as unknown as NonNullable<ModeHostContext['effect']>,
    }
    installModeRoute({
      ctx: { inject: (_deps: readonly string[], callback: (child: ModeHostContext) => void) => { callback(child) } },
      fallback: () => true,
    })
    const answer = fakeResponse()
    await routes[0]!.handler(fakeRequest('POST', { action: 'status', sessionId: SESSION }), answer)
    expect(answer.statusCode).toBe(503)
    expect(JSON.parse(answer.body)).toMatchObject({ ok: false, code: 'mode/unavailable' })
  })

  it('drives the switch through the registered handler', async () => {    const target = session()
    const wired = wiring({ sessions: [target] })
    const route = wired.routes[0]!
    const off = fakeResponse()
    await route.handler(
      fakeRequest('POST', { action: 'set', sessionId: SESSION, enabled: false }),
      off,
    )
    expect(off.statusCode).toBe(200)
    expect(readModeRecord(target)).toMatchObject({ enabled: false, setBy: 'switch:mode' })
  })
})


describe('the block intake reads the switch this route wrote', () => {
  it('refuses a block after the route turns the session off, and accepts it again after on', async () => {
    const target = session()
    expect(canAcceptBlock(target), 'no record, no admission').toBe(false)

    await call(deps([target], true), 'POST', { action: 'set', sessionId: SESSION, enabled: true })
    expect(canAcceptBlock(target)).toBe(true)

    await call(deps([target], true), 'POST', { action: 'set', sessionId: SESSION, enabled: false })
    expect(canAcceptBlock(target), 'an explicit off is never an admission').toBe(false)
  })
})


describe('the switch survives a restart, because it is the session log', () => {
  it('reads the same value from a session restored from the written events', async () => {
    const target = session()
    await call(deps([target], true), 'POST', { action: 'set', sessionId: SESSION, enabled: false })
    const restored = createSession(OTHER_SESSION, { seed: target.ownEvents() })
    const read = await call(deps([restored], true), 'POST', { action: 'status', sessionId: OTHER_SESSION })
    expect(read.status).toBe(200)
    expect(modeOf(read)).toMatchObject({ enabled: false, source: 'record', setBy: 'switch:mode', fallback: true })
  })
})


describe('the button and `/workflow` write one record, never two', () => {
  it('reads back the state the command wrote, and the command reads back the button', async () => {
    const target = session()
    expect(workflowCommand().handler({ agent: { session: target, turn: 3 }, rawInput: 'off' }))
      .toMatchObject({ kind: 'success' })
    const afterCommand = await call(deps([target], true), 'POST', { action: 'status', sessionId: SESSION })
    expect(modeOf(afterCommand)).toMatchObject({ enabled: false, source: 'record', setBy: 'command:/workflow off' })

    await call(deps([target], true), 'POST', { action: 'set', sessionId: SESSION, enabled: true })
    expect(readModeRecord(target)).toMatchObject({ enabled: true, setBy: 'switch:mode', workflowMode: 'full' })

    expect(workflowCommand().handler({ agent: { session: target, turn: 4 }, rawInput: 'on' }))
      .toMatchObject({ kind: 'success' })
    expect(readModeRecord(target)).toMatchObject({ enabled: true, setBy: 'command:/workflow' })
    const final = await call(deps([target], true), 'POST', { action: 'status', sessionId: SESSION })
    expect(modeOf(final)).toMatchObject({ enabled: true, source: 'record', setBy: 'command:/workflow' })
  })
})
