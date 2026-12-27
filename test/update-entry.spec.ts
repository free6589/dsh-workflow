import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'


const SOURCE = readFileSync(new URL('../src/client/index.js', import.meta.url), 'utf8')

const PKG = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }

const UPDATE_ROUTE = '/dsh-workflow/update'

function loadBundle(): Record<string, any> {
  let registration: { id: string, factory: (require: (id: string) => unknown) => Record<string, any> } | undefined
  const record = globalThis as unknown as { window?: { __ModuleLoader__?: { load(spec: never): void } } | undefined }
  const previous = record.window
  record.window = { __ModuleLoader__: { load: (spec) => { registration = spec } } }
  try {
    new Function(SOURCE)()
  } finally {
    record.window = previous
  }
  expect(registration?.id).toBe('dsh-workflow')
  const react = {
    createElement: (...args: unknown[]) => ({ args }),
    useState: (value: unknown) => [value, () => {}],
    useEffect: () => {},
    useMemo: (factory: () => unknown) => factory(),
    useRef: (value: unknown) => ({ current: value }),
    useSyncExternalStore: () => undefined,
  }
  return registration!.factory(() => react)
}

const bundle = loadBundle()

const isVersion = (value: unknown): value is string =>
  typeof value === 'string' && /^\d+\.\d+\.\d+$/.test(value)

const BASELINE_KEYS = [
  'update.title', 'update.body', 'update.copy', 'update.current',
  'update.state.latest', 'update.state.newer', 'update.terminal',
]

const BUTTON_KEYS = [
  'update.check', 'update.install', 'update.installing',
  'update.refresh', 'update.unavailable', 'update.failed',
]

describe('settings-page upgrade entry', () => {
  it('exposes the installed and latest versions plus the plugin-add command', () => {
    const update = bundle['DSH_WORKFLOW_UPDATE'] as { version: unknown, latest: unknown, command: unknown }
    expect(isVersion(update.version), String(update.version)).toBe(true)
    expect(isVersion(update.latest), String(update.latest)).toBe(true)
    expect(update.version).toBe(PKG.version)
    expect(typeof update.command).toBe('string')
    expect(update.command as string).toContain('dsh plugin')
    expect(update.command as string).toContain('add github:free6589/dsh-workflow#v')
  })

  it('states whether an upgrade is needed instead of leaving two numbers to compare', () => {
    const update = bundle['DSH_WORKFLOW_UPDATE'] as { version: string, latest: string, state: unknown }
    const upToDate = update.version === update.latest
    expect(update.state).toBe(upToDate ? 'latest' : 'newer')
  })

  it('carries the seven upgrade keys in both languages, with different prose', () => {
    for (const key of BASELINE_KEYS) {
      const zh = bundle['DSH_WORKFLOW_DICT']['zh'][key] as unknown
      const en = bundle['DSH_WORKFLOW_DICT']['en'][key] as unknown
      expect(typeof zh, `zh ${key}`).toBe('string')
      expect(typeof en, `en ${key}`).toBe('string')
      expect((zh as string).length, `zh ${key}`).toBeGreaterThan(0)
      expect((en as string).length, `en ${key}`).toBeGreaterThan(0)
      expect(zh, key).not.toBe(en)
    }
    expect(bundle['DSH_WORKFLOW_DICT']['en']['update.body']).toContain('{current}')
    expect(bundle['DSH_WORKFLOW_DICT']['en']['update.body']).toContain('{target}')
    expect(bundle['DSH_WORKFLOW_DICT']['zh']['update.body']).toContain('{current}')
    expect(bundle['DSH_WORKFLOW_DICT']['zh']['update.body']).toContain('{target}')
  })

  it('renders the upgrade card outside the save form (read-only, additive)', () => {
    const { UpdateCard } = bundle['DSH_WORKFLOW_INTERNALS'] as { UpdateCard: (props: unknown) => unknown }
    expect(typeof UpdateCard).toBe('function')
    const zhT = bundle['DSH_WORKFLOW_INTERNALS'].translator('zh') as (key: string, params?: Record<string, unknown>) => string
    const rendered = JSON.stringify((UpdateCard as (props: unknown) => unknown)({ t: zhT }))
    expect(rendered).toContain('data-gw-update')
    expect(rendered).toContain('data-gw-update-command')
    expect(rendered).toContain('data-gw-update-terminal')
    expect(rendered).toContain('data-action')
    expect(rendered).toContain('update-copy')
    expect(rendered).not.toContain('data-field')
  })

  it('prints no verdict until an answer can back it', async () => {
    const net = queueFetch([{ body: NEWER }])
    const card = mountCard({ t: en, updateFetch: net.fetchImpl })
    expect(verdictOf(card.run())).toBeUndefined()
    expect(net.calls).toHaveLength(0)

    const blind = queueFetch([{
      body: {
        ok: true, action: 'status',
        update: { current: '1.2.4', latest: null, latestSource: 'none', canInstall: false, command: '' },
      },
    }])
    const blindCard = mountCard({ t: en, updateFetch: blind.fetchImpl })
    const blindTree = await blindCard.click('update-check')
    expect(verdictOf(blindTree)).toBeUndefined()
    expect(attr(blindTree, 'data-gw-update-phase')).toBe('check')
    expect(JSON.stringify(blindTree)).not.toContain('latest release')
    expect(JSON.stringify(blindTree)).toContain('could not read the release list')

    for (const attrName of ['data-gw-update-command', 'data-gw-update-terminal', 'update-copy']) {
      expect(JSON.stringify(blindTree), `${attrName} in the blind answer`).not.toContain(attrName)
    }

    expect(verdictOf(await card.click('update-check'))).toBe('newer')
  })

  it('does not tell the reader to refresh when nothing was installed', async () => {
    const net = queueFetch([{
      body: {
        ok: true, action: 'status',
        update: { current: '1.2.4', latest: '1.2.4', latestSource: 'remote', canInstall: false, command: '' },
      },
    }])
    const card = mountCard({ t: en, updateFetch: net.fetchImpl })
    const tree = await card.click('update-check')

    expect(elementWith(tree, 'data-gw-update-state')).toBeDefined()
    expect(attr(tree, 'data-gw-update-phase')).toBe('latest')
    expect(walk(tree).find((element) => element.props['data-gw-update-refresh'] !== undefined)).toBeUndefined()
  })

  it('the card copy never renders a dictionary key id', () => {
    const internals = bundle['DSH_WORKFLOW_INTERNALS'] as {
      translator(locale: string): (key: string, params?: Record<string, unknown>) => string
      UpdateCard(props: unknown): unknown
    }
    for (const locale of ['zh', 'en']) {
      const t = internals.translator(locale)
      const rendered = JSON.stringify(internals.UpdateCard({ t }))
      for (const key of BASELINE_KEYS) {
        expect(rendered, `${locale} ${key}`).not.toContain(key)
      }
    }
  })
})


type Element = { type: unknown, props: Record<string, unknown>, children: unknown[] }

function walk(node: unknown, out: Element[] = []): Element[] {
  if (node === null || node === undefined || typeof node !== 'object') return out
  if (Array.isArray(node)) {
    for (const child of node) walk(child, out)
    return out
  }
  const element = node as Element
  if ('type' in element && 'props' in element) {
    out.push(element)
    walk(element.children, out)
  }
  return out
}

type Frame = { cells: unknown[], index: number }

let frame: Frame | undefined

const clickReact = {
  createElement: (type: unknown, props: Record<string, unknown> | null, ...children: unknown[]): unknown => {
    const element: Element = { type, props: props ?? {}, children: children.flat(Infinity) as unknown[] }
    return typeof type === 'function' ? (type as (props: Record<string, unknown>) => unknown)(element.props) : element
  },
  useState: (initial: unknown): unknown[] => {
    const live = frame
    const seed = (): unknown => (typeof initial === 'function' ? (initial as () => unknown)() : initial)
    if (live === undefined) return [seed(), () => {}]
    const at = live.index++
    if (at >= live.cells.length) live.cells[at] = seed()
    return [live.cells[at], (next: unknown) => {
      live.cells[at] = typeof next === 'function' ? (next as (value: unknown) => unknown)(live.cells[at]) : next
    }]
  },
  useEffect: () => {},
  useRef: (initial: unknown) => ({ current: initial === undefined ? null : initial }),
  useMemo: (factory: () => unknown) => factory(),
  useSyncExternalStore: () => undefined,
}

const clickable = ((): Record<string, any> => {
  let registration: { id: string, factory: (require: (id: string) => unknown) => Record<string, any> } | undefined
  const record = globalThis as unknown as { window?: { __ModuleLoader__?: { load(spec: never): void } } | undefined }
  const previous = record.window
  record.window = { __ModuleLoader__: { load: (spec) => { registration = spec } } }
  try {
    new Function(SOURCE)()
  } finally {
    record.window = previous
  }
  expect(registration?.id).toBe('dsh-workflow')
  return registration!.factory((id) => {
    if (id === 'react') return clickReact
    throw new Error(`the bundle must not require ${id} at load time`)
  })
})()

const internals = clickable['DSH_WORKFLOW_INTERNALS'] as Record<string, any>
const dicts = clickable['DSH_WORKFLOW_DICT'] as { zh: Record<string, string>, en: Record<string, string> }
const en = internals.translator('en') as (key: string, params?: Record<string, unknown>) => string
const zh = internals.translator('zh') as (key: string, params?: Record<string, unknown>) => string

function mountCard(props: Record<string, unknown>) {
  const local: Frame = { cells: [], index: 0 }
  const run = (): unknown => {
    const before = frame
    frame = local
    local.index = 0
    try {
      return (internals.UpdateCard as (props: Record<string, unknown>) => unknown)(props)
    } finally {
      frame = before
    }
  }
  const settle = async (): Promise<void> => {
    for (let turn = 0; turn < 4; turn += 1) await new Promise((resolve) => setTimeout(resolve, 0))
  }
  const click = async (action: string): Promise<unknown> => {
    const button = walk(run()).find((element) => element.props['data-action'] === action)
    expect(button, `the card renders a ${action} button`).toBeDefined()
    await (button!.props['onClick'] as (() => unknown) | undefined)?.()
    await settle()
    return run()
  }
  return { run, click, settle }
}

function elementWith(tree: unknown, key: string): Element {
  const element = walk(tree).find((candidate) => candidate.props[key] !== undefined)
  expect(element, `an element carrying ${key}`).toBeDefined()
  return element!
}

function verdictOf(tree: unknown): unknown {
  const element = walk(tree).find((candidate) => candidate.props['data-gw-update-state'] !== undefined)
  return element?.props['data-gw-update-state']
}

function attr(tree: unknown, key: string): unknown {
  return elementWith(tree, key).props[key]
}

function commandLine(tree: unknown): string {
  return elementWith(tree, 'data-gw-update-command').children
    .filter((child) => typeof child === 'string')
    .join('')
}

function actions(tree: unknown): unknown[] {
  return walk(tree)
    .filter((element) => element.props['data-action'] !== undefined)
    .map((element) => element.props['data-action'])
}

function actionElement(tree: unknown, action: string): Element | undefined {
  return walk(tree).find((element) => element.props['data-action'] === action)
}

type Call = { url: string, method: string, body: Record<string, unknown> | undefined }
type Answer = { status?: number, body?: unknown, throws?: boolean, holds?: boolean }

function queueFetch(script: Answer[]) {
  const calls: Call[] = []
  const held: Array<() => void> = []
  const fetchImpl = async (url: string, init: Record<string, unknown>): Promise<{ status: number, json: () => Promise<unknown> }> => {
    const body = typeof init['body'] === 'string' ? JSON.parse(init['body']) as Record<string, unknown> : undefined
    calls.push({ url, method: String(init['method'] ?? 'GET'), body })
    const answer = script.shift()
    if (answer === undefined) throw new Error(`the card made an unscripted call: ${String(init['method'])} ${url}`)
    if (answer.holds === true) await new Promise<void>((resolve) => { held.push(resolve) })
    if (answer.throws === true) throw new Error('socket closed')
    return { status: answer.status ?? 200, json: async () => answer.body }
  }
  return {
    calls,
    release: () => { for (const open of held.splice(0)) open() },
    fetchImpl,
  }
}

const NEWER = {
  ok: true,
  action: 'status',
  update: {
    current: '0.13.31', latest: '0.13.32', latestSource: 'remote', canInstall: true,
    command: 'dsh plugin --profile web add github:free6589/dsh-workflow#v0.13.32',
  },
}

const NEWEST_COMMAND = 'dsh plugin --profile web add github:free6589/dsh-workflow#v0.13.32'

const UNAVAILABLE = {
  ok: true,
  action: 'status',
  update: {
    current: '0.13.31', latest: '0.13.32', latestSource: 'remote', canInstall: false,
    reason: 'update/unavailable', command: 'dsh plugin add github:free6589/dsh-workflow#v0.13.32',
  },
}

const INSTALLED = {
  ok: true,
  action: 'install',
  installed: { from: '0.13.31', to: '0.13.32', spec: 'github:free6589/dsh-workflow#v0.13.32', saveExact: true },
}

async function withClipboard(body: (copied: string[]) => Promise<void>): Promise<void> {
  const copied: string[] = []
  const record = globalThis as unknown as Record<string, unknown>
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  Object.defineProperty(globalThis, 'navigator', {
    value: { clipboard: { writeText: async (text: string) => { copied.push(text) } } },
    configurable: true,
    writable: true,
  })
  try {
    await body(copied)
  } finally {
    if (descriptor === undefined) Reflect.deleteProperty(globalThis, 'navigator')
    else Object.defineProperty(globalThis, 'navigator', descriptor)
    void record
  }
}


describe('settings-page upgrade card: the button and its four phases', () => {
  it('rests in the check phase and asks nobody: a mount is zero fetch calls', async () => {
    const net = queueFetch([])
    const card = mountCard({ t: en, updateFetch: net.fetchImpl })
    const tree = card.run()
    await card.settle()
    expect(net.calls).toHaveLength(0)
    expect(attr(tree, 'data-gw-update-phase')).toBe('check')
    expect(actions(tree)).toContain('update-check')
    expect(actions(tree)).toContain('update-copy')
    const rendered = JSON.stringify(tree)
    expect(rendered).toContain(internals.PLUGIN_VERSION as string)
    expect(rendered).toContain(internals.UPDATE_LATEST as string)
    expect(rendered).toContain(internals.UPDATE_COMMAND as string)
    expect(rendered).toContain(String(dicts.en['update.check']))
  })

  it('reads the status on click and turns the same button into an install offer', async () => {
    const net = queueFetch([{ body: NEWER }])
    const card = mountCard({ t: en, updateFetch: net.fetchImpl })
    const tree = await card.click('update-check')
    expect(net.calls).toHaveLength(1)
    expect(net.calls[0]!.url).toBe(`${UPDATE_ROUTE}?action=status`)
    expect(net.calls[0]!.method).toBe('GET')
    expect(attr(tree, 'data-gw-update-phase')).toBe('check')
    const install = actionElement(tree, 'update-install')
    expect(install, 'the primary button now installs').toBeDefined()
    expect(JSON.stringify(install)).toContain('0.13.32')
    expect(attr(tree, 'data-gw-update-state')).toBe('newer')
    expect(JSON.stringify(tree)).toContain('0.13.32')
    expect(net.calls.every((call) => call.method === 'GET')).toBe(true)
  })

  it('prints, interpolates and copies the command the Host named, not the stale bundled one', async () => {
    const net = queueFetch([{ body: NEWER }])
    const card = mountCard({ t: en, updateFetch: net.fetchImpl })
    const tree = await card.click('update-check')
    expect(commandLine(tree)).toBe(NEWEST_COMMAND)
    const sentences = walk(tree)
      .map((element) => element.children.filter((child) => typeof child === 'string').join(''))
      .filter((text) => text.includes('latest release'))
    expect(sentences).toHaveLength(1)
    expect(sentences[0]).toContain('latest release 0.13.32')
    expect(sentences[0]).toContain('#v0.13.32')
    expect(sentences[0]).not.toContain('#v0.13.31')
    await withClipboard(async (copied) => {
      await card.click('update-copy')
      expect(copied).toEqual([NEWEST_COMMAND])
    })
  })

  it('keeps the static command byte for byte when no Host answer ever lands', async () => {
    const net = queueFetch([{ throws: true }])
    const card = mountCard({ t: en, updateFetch: net.fetchImpl })
    expect(commandLine(card.run())).toBe(internals.UPDATE_COMMAND)
    const failed = await card.click('update-check')
    expect(commandLine(failed)).toBe(internals.UPDATE_COMMAND)
    await withClipboard(async (copied) => {
      await card.click('update-copy')
      expect(copied).toEqual([internals.UPDATE_COMMAND])
    })
  })

  it('treats a status answer without a usable command as no command at all', async () => {
    const net = queueFetch([{
      body: {
        ok: true,
        action: 'status',
        update: { current: '0.13.31', latest: '0.13.32', latestSource: 'remote', canInstall: true, command: '' },
      },
    }])
    const card = mountCard({ t: en, updateFetch: net.fetchImpl })
    const tree = await card.click('update-check')
    expect(commandLine(tree)).toBe(internals.UPDATE_COMMAND)
  })

  it('installs with one POST, shows the in-flight phase, then lands on latest', async () => {
    const net = queueFetch([{ body: NEWER }, { holds: true, body: INSTALLED }])
    const card = mountCard({ t: en, updateFetch: net.fetchImpl })
    await card.click('update-check')
    const pending = await card.click('update-install')
    expect(attr(pending, 'data-gw-update-phase')).toBe('installing')
    const busy = elementWith(pending, 'data-gw-update-busy')
    expect(busy.props['disabled']).toBe(true)
    expect(JSON.stringify(busy)).toContain(dicts.en['update.installing']!)
    expect(JSON.stringify(pending)).toContain(NEWEST_COMMAND)
    const posts = net.calls.filter((call) => call.method === 'POST')
    expect(posts).toHaveLength(1)
    expect(posts[0]!.url).toBe(UPDATE_ROUTE)
    expect(posts[0]!.body).toEqual({ action: 'install', tag: 'v0.13.32' })

    net.release()
    await card.settle()
    const done = card.run()
    expect(attr(done, 'data-gw-update-phase')).toBe('latest')
    expect(attr(done, 'data-gw-update-current')).toBe('0.13.32')
    expect(attr(done, 'data-gw-update-state')).toBe('latest')
    expect(elementWith(done, 'data-gw-update-refresh')).toBeDefined()
    expect(JSON.stringify(done)).toContain(dicts.en['update.refresh']!)
    expect(net.calls).toHaveLength(2)
    expect(actions(done)).not.toContain('update-install')
  })

  it('states a refused install with its code and keeps the copy path working', async () => {
    const net = queueFetch([
      { body: NEWER },
      { status: 500, body: { ok: false, code: 'update/readback', error: 'the plugin row still reads 0.13.31', rolledBack: true, restored: '0.13.31' } },
    ])
    const card = mountCard({ t: en, updateFetch: net.fetchImpl })
    await card.click('update-check')
    const failed = await card.click('update-install')
    expect(attr(failed, 'data-gw-update-phase')).toBe('failed')
    expect(attr(failed, 'data-gw-update-error-code')).toBe('update/readback')
    expect(String(attr(failed, 'data-gw-update-error'))).toContain('the plugin row still reads 0.13.31')
    expect(JSON.stringify(elementWith(failed, 'data-gw-update-error'))).toContain(dicts.en['update.failed']!.replace('{message}', ''))
    expect(actions(failed)).toContain('update-check')
    expect(actions(failed)).toContain('update-copy')
    await withClipboard(async (copied) => {
      await card.click('update-copy')
      expect(copied).toEqual([NEWEST_COMMAND])
    })
    expect(JSON.stringify(failed)).toContain('0.13.31')
  })

  it('takes the line from the refused install itself, for the page and the copy button', async () => {
    const refusedLine = 'dsh plugin --profile web add github:free6589/dsh-workflow#v0.13.33'
    const net = queueFetch([
      { body: NEWER },
      {
        status: 409,
        body: {
          ok: false,
          code: 'update/unknown-tag',
          error: 'v0.13.32 is not a published release of free6589/dsh-workflow',
          command: refusedLine,
          rolledBack: false,
        },
      },
    ])
    const card = mountCard({ t: en, updateFetch: net.fetchImpl })
    await card.click('update-check')
    const failed = await card.click('update-install')
    expect(attr(failed, 'data-gw-update-phase')).toBe('failed')
    expect(attr(failed, 'data-gw-update-error-code')).toBe('update/unknown-tag')
    expect(commandLine(failed)).toBe(refusedLine)
    const sentences = walk(failed)
      .map((element) => element.children.filter((child) => typeof child === 'string').join(''))
      .filter((text) => text.includes('latest release'))
    expect(sentences).toHaveLength(1)
    expect(sentences[0]).toContain('latest release 0.13.32')
    expect(sentences[0]).toContain('#v0.13.33')
    await withClipboard(async (copied) => {
      await card.click('update-copy')
      expect(copied).toEqual([refusedLine])
    })
  })

  it('keeps the line it already had when the refused install names none', async () => {
    const net = queueFetch([
      { body: NEWER },
      { status: 502, body: { ok: false, code: 'update/install', error: 'pnpm exited 1', command: '', rolledBack: false } },
    ])
    const card = mountCard({ t: en, updateFetch: net.fetchImpl })
    await card.click('update-check')
    const failed = await card.click('update-install')
    expect(attr(failed, 'data-gw-update-phase')).toBe('failed')
    expect(commandLine(failed)).toBe(NEWEST_COMMAND)
    await withClipboard(async (copied) => {
      await card.click('update-copy')
      expect(copied).toEqual([NEWEST_COMMAND])
    })
  })

  it('offers no install where the Host has no plugin manager, and says why', async () => {
    const net = queueFetch([{ body: UNAVAILABLE }])
    const card = mountCard({ t: en, updateFetch: net.fetchImpl })
    const tree = await card.click('update-check')
    expect(attr(tree, 'data-gw-update-phase')).toBe('check')
    expect(actions(tree)).not.toContain('update-install')
    expect(attr(tree, 'data-gw-update-can-install')).toBe('no')
    expect(actions(tree)).toContain('update-copy')
    const note = elementWith(tree, 'data-gw-update-unavailable')
    expect(note.props['data-gw-update-reason']).toBe('update/unavailable')
    expect(JSON.stringify(note)).toContain(dicts.en['update.unavailable']!)
    expect(attr(tree, 'data-gw-update-state')).toBe('newer')
  })

  it('survives a Host that answers nothing and keeps the read-only fallback', async () => {
    const net = queueFetch([{ throws: true }])
    const card = mountCard({ t: en, updateFetch: net.fetchImpl })
    expect(() => card.run()).not.toThrow()
    const failed = await card.click('update-check')
    expect(attr(failed, 'data-gw-update-phase')).toBe('failed')
    expect(attr(failed, 'data-gw-update-error-code')).toBe('update/transport')
    expect(actions(failed)).toContain('update-check')
    expect(actions(failed)).toContain('update-copy')
    const rendered = JSON.stringify(failed)
    expect(rendered).toContain(internals.PLUGIN_VERSION as string)
    expect(rendered).toContain(internals.UPDATE_LATEST as string)
    expect(rendered).toContain(internals.UPDATE_COMMAND as string)
  })

  it('never posts twice for one install, even when the button is pressed again', async () => {
    const net = queueFetch([{ body: NEWER }, { holds: true, body: INSTALLED }])
    const card = mountCard({ t: en, updateFetch: net.fetchImpl })
    await card.click('update-check')
    const pending = await card.click('update-install')
    const busy = actionElement(pending, 'update-install')!
    const again = busy.props['onClick'] as (() => unknown) | undefined
    await again?.()
    await card.settle()
    expect(net.calls.filter((call) => call.method === 'POST')).toHaveLength(1)
    net.release()
    await card.settle()
    expect(net.calls.filter((call) => call.method === 'POST')).toHaveLength(1)
  })

  it('never reloads or navigates the page: the refresh is the reader\'s', async () => {
    expect(SOURCE).not.toMatch(/\blocation\.(?:reload|href|assign|replace)\b/)
    const touched: string[] = []
    const trap = new Proxy({}, {
      get: (_target, key) => { touched.push(String(key)); throw new Error(`the card read location.${String(key)}`) },
      set: (_target, key) => { touched.push(String(key)); throw new Error(`the card wrote location.${String(key)}`) },
    })
    const record = globalThis as unknown as { window?: unknown }
    const previous = record.window
    record.window = { location: trap }
    try {
      const net = queueFetch([{ body: NEWER }, { body: INSTALLED }])
      const card = mountCard({ t: en, updateFetch: net.fetchImpl })
      await card.click('update-check')
      const done = await card.click('update-install')
      expect(attr(done, 'data-gw-update-phase')).toBe('latest')
      expect(touched).toEqual([])
    } finally {
      record.window = previous
    }
  })

  it('carries the six button keys in both languages, with different prose', () => {
    for (const key of BUTTON_KEYS) {
      const zhText = dicts.zh[key]
      const enText = dicts.en[key]
      expect(typeof zhText, `zh ${key}`).toBe('string')
      expect(typeof enText, `en ${key}`).toBe('string')
      expect((zhText as string).length, `zh ${key}`).toBeGreaterThan(0)
      expect((enText as string).length, `en ${key}`).toBeGreaterThan(0)
      expect(zhText, key).not.toBe(enText)
    }
    for (const locale of ['zh', 'en']) {
      expect(dicts[locale as 'zh' | 'en']['update.install']).toContain('{target}')
      expect(dicts[locale as 'zh' | 'en']['update.failed']).toContain('{message}')
    }
  })

  it('never renders an upgrade key id, in any phase', async () => {
    const net = queueFetch([
      { body: NEWER },
      { status: 500, body: { ok: false, code: 'update/install', error: 'the install exited 1', rolledBack: false } },
    ])
    const card = mountCard({ t: zh, updateFetch: net.fetchImpl })
    const trees: unknown[] = [card.run()]
    trees.push(await card.click('update-check'))
    trees.push(await card.click('update-install'))
    for (const tree of trees) {
      const rendered = JSON.stringify(tree)
      for (const key of [...BASELINE_KEYS, ...BUTTON_KEYS]) {
        expect(rendered, `${String(attr(tree, 'data-gw-update-phase'))} ${key}`).not.toContain(key)
      }
    }
  })
})

describe('the update route, as the card calls it', () => {
  it('pins the path the Host lane mounts, and exports the two verbs', () => {
    expect(internals.UPDATE_ROUTE_PATH).toBe(UPDATE_ROUTE)
    expect(typeof internals.checkUpdate).toBe('function')
    expect(typeof internals.installUpdate).toBe('function')
  })

  it('turns every silent transport into a stated code, and never throws', async () => {
    const check = internals.checkUpdate as (fetchImpl?: unknown) => Promise<Record<string, unknown>>
    const install = internals.installUpdate as (tag: string, fetchImpl?: unknown) => Promise<Record<string, unknown>>

    await expect(check(undefined)).resolves.toMatchObject({ ok: false, code: 'update/transport' })
    await expect(check(async () => { throw new Error('socket closed') })).resolves.toMatchObject({ ok: false, code: 'update/transport' })
    await expect(check(async () => ({ status: 200, json: async () => { throw new Error('not json') } }))).resolves.toMatchObject({ ok: false, code: 'update/response' })
    await expect(check(async () => ({ status: 200, json: async () => ({ ok: true }) }))).resolves.toMatchObject({ ok: false, code: 'update/response' })
    await expect(check(async () => ({ status: 403, json: async () => undefined }))).resolves.toMatchObject({ ok: false, code: 'update/user-only' })
    await expect(check(async () => ({ status: 405, json: async () => undefined }))).resolves.toMatchObject({ ok: false, code: 'update/method' })
    await expect(check(async () => ({ status: 500, json: async () => ({ ok: false, code: 'update/discover', error: 'the release feed is unreachable' }) })))
      .resolves.toMatchObject({ ok: false, code: 'update/discover', error: 'the release feed is unreachable' })

    await expect(check(async () => ({ status: 200, json: async () => NEWER })))
      .resolves.toMatchObject({ ok: true, update: { current: '0.13.31', latest: '0.13.32', canInstall: true } })
    await expect(install('v0.13.32', async () => ({
      status: 500,
      json: async () => ({
        ok: false,
        code: 'update/unknown-tag',
        error: 'no such tag',
        command: 'dsh plugin --profile web add github:free6589/dsh-workflow#v0.13.33',
        rolledBack: true,
        restored: '0.13.31',
      }),
    }))).resolves.toMatchObject({
      ok: false,
      code: 'update/unknown-tag',
      rolledBack: true,
      restored: '0.13.31',
      command: 'dsh plugin --profile web add github:free6589/dsh-workflow#v0.13.33',
    })
    await expect(install('v0.13.32', undefined)).resolves.toMatchObject({ ok: false, code: 'update/transport' })
  })
})

describe('the card stops offering an upgrade it already made', () => {
  it('prints no command and no copy button once the Host says nothing is newer', async () => {
    const same = { ...NEWER, update: { ...NEWER.update, latest: '0.13.31', current: '0.13.31', canInstall: false } }
    const net = queueFetch([{ body: same }])
    const card = mountCard({ t: en, updateFetch: net.fetchImpl })
    const tree = await card.click('update-check')
    const text = JSON.stringify(tree)
    expect(verdictOf(tree)).toBe('latest')
    expect(text).not.toContain('data-gw-update-command')
    expect(text).not.toContain('update-copy')
    expect(text).not.toContain('Upgrade with')
    expect(text).toContain('Nothing to upgrade')
  })

  it('keeps the check button live after answering "latest"', async () => {
    const same = { ...NEWER, update: { ...NEWER.update, latest: '0.13.31', current: '0.13.31', canInstall: false } }
    const first = queueFetch([{ body: same }])
    const card = mountCard({ t: en, updateFetch: first.fetchImpl })
    const latest = await card.click('update-check')
    const button = walk(latest).find(node => node.props?.['data-action'] === 'update-check')
    expect(button, 'a check button').toBeDefined()
    expect(button?.props?.disabled).toBe(false)
    expect(JSON.stringify(button)).toContain('Check for a newer release')
  })
})
