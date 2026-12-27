import { readFileSync } from 'node:fs'
import { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  Config,
  HARD_LIMITS,
  LIMIT_CAPS,
  REMOVED_CONFIG_KEYS,
  limitOverrunWarning,
  removedKeyWarning,
  repairLimitOverruns,
  resolveConfig,
  snapshotConfig,
  takeLimitOverruns,
  takeRemovedKeys,
} from '../src/config.js'
import { apply } from '../src/index.js'

beforeEach(() => { takeLimitOverruns(); takeRemovedKeys() })

const parsed = (raw: Record<string, unknown>): Record<string, unknown> =>
  snapshotConfig(Config(raw as never) as Record<string, unknown>) as Record<string, unknown>

describe('config limit repair (B07)', () => {
  it('clamps a stored overrun to its cap with one bilingual warning per field', () => {
    const raw = { maxConcurrency: 120 } as never
    expect(() => resolveConfig({ maxConcurrency: 120 } as never)).toThrow(/maxConcurrency must be an integer between 1 and 100/)

    const { repaired, warnings } = repairLimitOverruns(raw)
    expect((repaired as Record<string, unknown>).maxConcurrency).toBe(HARD_LIMITS.maxConcurrency)
    expect((repaired as Record<string, unknown>).maxConcurrency).toBe(100)
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('maxConcurrency is 120')
    expect(warnings[0]).toContain('over the hard maximum 100')
    expect(warnings[0]).toContain('已按 100 生效（原值 120 超过上限 100），请在设置页确认')

    expect(raw).toEqual({ maxConcurrency: 120 })
  })

  it('clamps in the schema the host validates before apply() — the layer that died', () => {
    const result = (Config as unknown as { '~standard': { validate(input: unknown): { issues?: unknown, value: unknown } } })['~standard']
      .validate({ maxConcurrency: 120 })
    expect(result.issues).toBeUndefined()
    expect(snapshotConfig(result.value as Record<string, unknown>)).toMatchObject({ maxConcurrency: 100 })
    expect(parsed({ maxConcurrency: 120 })).toMatchObject({ maxConcurrency: 100 })
    expect(takeLimitOverruns()).toEqual([
      { field: 'maxConcurrency', stored: 120, cap: 100 },
    ])
    parsed({ maxConcurrency: 120 })
    expect(takeLimitOverruns()).toHaveLength(1)
  })

  it('keeps the schema fail-closed for everything that is not an overrun (R-06)', () => {
    expect(() => Config({ maxConcurrency: 0 } as never)).toThrow(/maxConcurrency expected number >= 1/)
    expect(() => Config({ maxConcurrency: 2.5 } as never)).toThrow(/multiple of 1/)
    expect(() => Config({ maxConcurrency: '8' } as never)).toThrow(/expected number/)
    expect(parsed({})).toMatchObject({ maxConcurrency: 10 })
    expect(parsed({ maxConcurrency: 100 })).toMatchObject({ maxConcurrency: 100 })
    expect(takeLimitOverruns()).toEqual([])
  })

  it('leaves a legal value untouched and says nothing', () => {
    const raw = { maxConcurrency: 100 }
    const { repaired, warnings } = repairLimitOverruns(raw)
    expect(warnings).toEqual([])
    expect(repaired).toBe(raw)
    expect(resolveConfig(repaired).maxConcurrency).toBe(100)
  })

  it('clamps only the field that overruns', () => {
    const { repaired, warnings } = repairLimitOverruns({ maxConcurrency: 101 })
    expect(repaired).toEqual({ maxConcurrency: 100 })
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('maxConcurrency')
  })

  it('leaves a below-minimum or non-numeric value to the validator (R-06)', () => {
    const zero = { maxConcurrency: 0 }
    expect(repairLimitOverruns(zero)).toEqual({ repaired: zero, warnings: [] })
    expect(() => resolveConfig(zero)).toThrow(/maxConcurrency must be an integer between 1 and 100/)

    const text = { maxConcurrency: '8' } as never
    expect(repairLimitOverruns(text).warnings).toEqual([])
    expect(() => resolveConfig(text)).toThrow(/maxConcurrency must be an integer/)
  })
})

describe('LIMIT_CAPS: one clamp table for every user-configurable numeric cap (B02, T4)', () => {
  it('clamps each listed limit in the schema, records one note, and repairs the same number', () => {
    expect(Object.keys(LIMIT_CAPS).sort()).toEqual(['childTimeoutMs', 'iterateIntervalMin', 'loopFailStreak', 'loopIntervalMin', 'loopMaxRounds', 'maxConcurrency', 'maxTasks'])
    for (const [field, cap] of Object.entries(LIMIT_CAPS)) {
      takeLimitOverruns()
      const stored = cap + 1
      expect({ field, parsed: parsed({ [field]: stored })[field] }).toEqual({ field, parsed: cap })
      expect(takeLimitOverruns()).toEqual([{ field, stored, cap }])
      const { repaired, warnings } = repairLimitOverruns({ [field]: stored } as never)
      expect({ field, repaired: (repaired as Record<string, unknown>)[field] }).toEqual({ field, repaired: cap })
      expect(warnings).toEqual([limitOverrunWarning({ field: field as keyof typeof LIMIT_CAPS, stored, cap })])
      expect(() => resolveConfig({ [field]: stored } as never)).toThrow(new RegExp(field))
      expect((resolveConfig(repaired) as unknown as Record<string, number>)[field]).toBe(cap)
    }
  })

  it('keeps the documented envelope and reads every cap off HARD_LIMITS', () => {
    expect(LIMIT_CAPS.maxConcurrency).toBe(HARD_LIMITS.maxConcurrency)
    expect(LIMIT_CAPS.maxTasks).toBe(HARD_LIMITS.maxTasks)
    expect([LIMIT_CAPS.maxConcurrency, LIMIT_CAPS.maxTasks]).toEqual([100, 100])
    expect(LIMIT_CAPS.loopMaxRounds).toBe(HARD_LIMITS.loopMaxRounds)
    expect(LIMIT_CAPS.loopFailStreak).toBe(HARD_LIMITS.loopFailStreak)
    expect(LIMIT_CAPS.loopIntervalMin).toBe(HARD_LIMITS.loopIntervalMin)
    expect([LIMIT_CAPS.loopMaxRounds, LIMIT_CAPS.loopFailStreak, LIMIT_CAPS.loopIntervalMin]).toEqual([100, 20, 10_080])
    expect(Object.keys(LIMIT_CAPS)).not.toContain('maxInFlight')
    expect(Object.keys(LIMIT_CAPS)).not.toContain('timeoutMs')
    expect(LIMIT_CAPS.childTimeoutMs).toBe(7_200_000)
    expect(LIMIT_CAPS.childTimeoutMs).toBe(HARD_LIMITS.childTimeoutMs.max)
    expect(resolveConfig({ childTimeoutMs: 7_200_000 } as never).childTimeoutMs).toBe(7_200_000)
    expect(resolveConfig({}).childTimeoutMs).toBe(7_200_000)
    expect(resolveConfig({ timeoutMs: 0 } as never).timeoutMs).toBe(0)
    expect(resolveConfig({ timeoutMs: 7_200_000 } as never).timeoutMs).toBe(7_200_000)
    expect(() => Config({ maxTasks: '500' } as never)).toThrow(/maxTasks expected number/)
    expect(takeLimitOverruns()).toEqual([])
  })

  it('ignores every removed key and names it, all 26 (D-155)', () => {
    expect(REMOVED_CONFIG_KEYS).toHaveLength(26)
    for (const key of REMOVED_CONFIG_KEYS) {
      const resolved = resolveConfig({ [key]: 1 } as never)
      expect(resolved, key).toEqual(resolveConfig({}))
      expect(takeRemovedKeys(), key).toEqual([key])
      expect(removedKeyWarning(key), key).toContain(`"${key}"`)
      expect(repairLimitOverruns({ [key]: 1 } as never).warnings).toEqual([])
    }
    expect(takeLimitOverruns()).toEqual([])
    expect(takeRemovedKeys()).toEqual([])
  })

  it('does not clamp a removed numeric key to a cap it cannot deliver (round 40, D-155)', () => {
    for (const raw of [{ maxRetries: 5 }, { maxActiveRuns: 5 }, { historyTurns: 1000001 }]) {
      const { repaired, warnings } = repairLimitOverruns(raw as never)
      expect(repaired).toEqual(raw)
      expect(warnings).toEqual([])
      expect(resolveConfig(repaired)).toEqual(resolveConfig({}))
    }
    expect(takeLimitOverruns()).toEqual([])
    const { repaired, warnings } = repairLimitOverruns({ maxConcurrency: 120 } as never)
    expect(repaired).toEqual({ maxConcurrency: 100 })
    expect(warnings).toHaveLength(1)
    expect(resolveConfig(repaired).maxConcurrency).toBe(100)
  })
})

describe('B04: repair announcements share the schema path', () => {
  it('leaves the schema note and the schema sentence, so one set covers both layers', () => {
    takeLimitOverruns()
    const { warnings } = repairLimitOverruns({ maxConcurrency: 101 })
    const notes = takeLimitOverruns()
    expect(notes).toEqual([{ field: 'maxConcurrency', stored: 101, cap: 100 }])
    expect(warnings).toEqual([limitOverrunWarning(notes[0]!)])
    repairLimitOverruns({ maxConcurrency: 101 })
    expect(takeLimitOverruns()).toHaveLength(1)
  })

  it('does not record a note for a limit it only passes over', () => {
    takeLimitOverruns()
    expect(repairLimitOverruns({ maxConcurrency: 100, maxTasks: 1 }).warnings).toEqual([])
    expect(takeLimitOverruns()).toEqual([])
  })
})

class FakeCtx {
  readonly warnings: string[] = []
  readonly infos: string[] = []
  readonly toolsByName = new Map<string, { name: string }>()
  get tool(): { name: string } | undefined { return this.toolsByName.get('dsh_workflow') }
  readonly tools = {
    register: (tool: { name: string }) => {
      this.toolsByName.set(tool.name, tool)
      return () => { if (this.toolsByName.get(tool.name) === tool) this.toolsByName.delete(tool.name) }
    },
  }
  readonly systemPrompt = {
    section: () => () => {},
    getSectionOrder: () => 2600,
  }
  logger = () => ({
    warn: (message: string) => { this.warnings.push(message) },
    info: (message: string) => { this.infos.push(message) },
  })
  effect = (installer: () => unknown) => installer()
  readonly on = (): (() => void) => () => {}
}

describe('apply() load-time limit repair (B07)', () => {
  it('activates on a stored overrun, warns once, and runs at the cap', () => {
    const ctx = new FakeCtx()
    expect(() => apply(ctx as never, { maxConcurrency: 120 } as never)).not.toThrow()
    expect(ctx.tool?.name).toBe('dsh_workflow')
    expect(ctx.warnings.filter(w => w.includes('请在设置页确认'))).toHaveLength(1)
    expect(ctx.warnings.some(w => w.includes('maxConcurrency is 120'))).toBe(true)
    expect(ctx.infos.some(info => info.includes('maxConcurrency=100'))).toBe(true)
  })

  it('announces the schema-clamped overrun the host parsed before apply()', () => {
    const hostConfig = Config({ maxConcurrency: 120 } as never) as Record<string, unknown>
    const ctx = new FakeCtx()
    expect(() => apply(ctx as never, hostConfig as never)).not.toThrow()
    expect(ctx.tool?.name).toBe('dsh_workflow')
    expect(ctx.warnings.filter(w => w.includes('请在设置页确认'))).toHaveLength(1)
    expect(ctx.warnings.some(w => w.includes('maxConcurrency is 120, over the hard maximum 100'))).toBe(true)
    expect(ctx.infos.some(info => info.includes('maxConcurrency=100'))).toBe(true)
    takeLimitOverruns()
    const quiet = new FakeCtx()
    apply(quiet as never, Config({ maxConcurrency: 100 } as never) as never)
    expect(quiet.warnings.filter(w => w.includes('请在设置页确认'))).toEqual([])
  })

  it('contrast: the schema clamps while the programmatic resolver still throws (R-06)', () => {
    expect(parsed({ maxConcurrency: 120 })).toMatchObject({ maxConcurrency: 100 })
    expect(() => resolveConfig({ maxConcurrency: 120 } as never)).toThrow(/maxConcurrency must be an integer between 1 and 100/)
    expect(resolveConfig(parsed({ maxConcurrency: 120 }))).toMatchObject({ maxConcurrency: 100 })
  })

  it('repairs both defect kinds in one load instead of needing two restarts', () => {
    const ctx = new FakeCtx()
    expect(() => apply(ctx as never, { synthesis: 'model', maxConcurrency: 120 } as never)).not.toThrow()
    expect(ctx.tool?.name).toBe('dsh_workflow')
    expect(ctx.warnings.filter(w => w.includes('请在设置页确认'))).toHaveLength(2)
    expect(ctx.warnings.some(w => w.includes('已按 layered 生效，请在设置页确认'))).toBe(true)
    expect(ctx.warnings.some(w => w.includes('已按 100 生效（原值 120 超过上限 100）'))).toBe(true)
    const line = ctx.infos.find(info => info.startsWith('configuration in effect:'))
    expect(line).toContain('synthesis=layered (repaired)')
    expect(line).toContain('maxConcurrency=100')
  })

  it('still throws at load when the repaired shape hides a defect it may not touch', () => {
    const ctx = new FakeCtx()
    expect(() => apply(ctx as never, { maxConcurrency: 8, maxRetires: 2 } as never))
      .toThrow(/unknown configuration key/)
    expect(ctx.tool).toBeUndefined()
    expect(() => apply(new FakeCtx() as never, { maxConcurrency: 0 } as never))
      .toThrow(/maxConcurrency must be an integer between 1 and 100/)
  })
})

describe('B07 at the host layer: a real Cordis fiber', () => {
  const FAILED = 3
  const ACTIVE = 2

  async function loadWith(schema: unknown) {
    const ctx = new Context()
    const registeredByName = new Map<string, { name: string }>()
    ctx.provide('tools', { register: (tool: { name: string }) => {
      registeredByName.set(tool.name, tool)
      return () => { if (registeredByName.get(tool.name) === tool) registeredByName.delete(tool.name) }
    } })
    ctx.provide('workflowEngine', { start: () => undefined })
    ctx.provide('systemPrompt', { section: () => () => {}, getSectionOrder: () => 2600 })
    let seen: Record<string, unknown> | undefined
    const fiber = ctx.plugin({
      name: 'dsh-workflow',
      inject: ['tools', 'workflowEngine', 'systemPrompt'],
      Config: schema,
      apply: (inner: never, config: never) => {
        seen = snapshotConfig(config as Record<string, unknown>) as Record<string, unknown>
        return apply(inner, config)
      },
    } as never, { maxConcurrency: 8} as never)
    await new Promise(resolve => setTimeout(resolve, 50))
    const state = (fiber as unknown as { state: number }).state
    await (fiber as unknown as { dispose: () => Promise<void> }).dispose()
    return { state, seen, registered: registeredByName.get('dsh_workflow') }
  }

  it('activates on a stored 8 and hands the plugin 8 (under the 100 cap, T6)', async () => {
    const result = await loadWith(Config)
    expect(result.state).toBe(ACTIVE)
    expect(result.seen).toMatchObject({ maxConcurrency: 8})
    expect(result.registered?.name).toBe('dsh_workflow')
  })

  it('clamps a stored 120 to the 100 cap at the host layer', async () => {
    const ctx = new Context()
    const registeredByName = new Map<string, { name: string }>()
    ctx.provide('tools', { register: (tool: { name: string }) => {
      registeredByName.set(tool.name, tool)
      return () => { if (registeredByName.get(tool.name) === tool) registeredByName.delete(tool.name) }
    } })
    ctx.provide('workflowEngine', { start: () => undefined })
    ctx.provide('systemPrompt', { section: () => () => {}, getSectionOrder: () => 2600 })
    let seen: Record<string, unknown> | undefined
    const fiber = ctx.plugin({
      name: 'dsh-workflow',
      inject: ['tools', 'workflowEngine', 'systemPrompt'],
      Config,
      apply: (inner: never, config: never) => {
        seen = snapshotConfig(config as Record<string, unknown>) as Record<string, unknown>
        return apply(inner, config)
      },
    } as never, { maxConcurrency: 120} as never)
    await new Promise(resolve => setTimeout(resolve, 50))
    const state = (fiber as unknown as { state: number }).state
    await (fiber as unknown as { dispose: () => Promise<void> }).dispose()
    expect(state).toBe(ACTIVE)
    expect(seen).toMatchObject({ maxConcurrency: 100 })
    expect(registeredByName.get('dsh_workflow')?.name).toBe('dsh_workflow')
  })

  it('control: the pre-B07 schema still fails the fiber before apply()', async () => {
    const refusing = z.object({ maxConcurrency: z.number().max(6).default(3) })
    const result = await loadWith(refusing)
    expect(result.state).toBe(FAILED)
    expect(result.registered).toBeUndefined()
    expect(result.seen).toBeUndefined()
  })
})


type Element = { type: unknown, props: Record<string, unknown>, children: unknown[] }
type Translator = (key: string, params?: Record<string, unknown>) => string

interface PageBundle {
  apply(ctx: unknown): void
  DSH_WORKFLOW_DICT: Record<string, Record<string, string>>
  DSH_WORKFLOW_INTERNALS: {
    limitOverrunWarn(value?: Record<string, unknown>): Array<{ key: string, live: number, cap: number }>
    configNotices: { set(next: string[]): void, getSnapshot(): string[] }
    translate(locale: string, key: string, params?: Record<string, unknown>): string
    translator(locale: string): Translator
  }
}

let rendering: { index: number, cells: unknown[] } | undefined

function loadBundle(): PageBundle {
  const source = readFileSync(new URL('../src/client/index.js', import.meta.url), 'utf8')
  let registration: { id: string, factory: (require: (id: string) => unknown) => PageBundle } | undefined
  const globalRecord = globalThis as unknown as { window?: { __ModuleLoader__?: { load(spec: never): void } } | undefined }
  const previous = globalRecord.window
  globalRecord.window = { __ModuleLoader__: { load: (spec) => { registration = spec } } }
  try {
    new Function(source)()
  } finally {
    globalRecord.window = previous
  }
  expect(registration?.id).toBe('dsh-workflow')
  const stubReact = {
    createElement: (type: unknown, props: Record<string, unknown> | null, ...children: unknown[]): unknown => {
      const element: Element = { type, props: props ?? {}, children: children.flat(Infinity) as unknown[] }
      return typeof type === 'function' ? (type as (props: Record<string, unknown>) => unknown)(element.props) : element
    },
    useState: (initial: unknown) => {
      const cells = rendering?.cells ?? []
      const at = rendering === undefined ? 0 : rendering.index++
      if (at >= cells.length) cells[at] = typeof initial === 'function' ? (initial as () => unknown)() : initial
      return [cells[at], (next: unknown) => { cells[at] = typeof next === 'function' ? (next as (value: unknown) => unknown)(cells[at]) : next }]
    },
    useEffect: () => {},
    useMemo: (factory: () => unknown) => factory(),
    useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot(),
  }
  return registration!.factory((id) => {
    if (id === 'react') return stubReact
    throw new Error(`the bundle must not require ${id} at load time`)
  })
}

const bundle = loadBundle()
const { limitOverrunWarn, configNotices, translate, translator } = bundle.DSH_WORKFLOW_INTERNALS

function renderWith(value: Record<string, unknown>, user?: Record<string, unknown>): unknown {
  const snapshot = {
    status: 'ready',
    view: {
      writable: true,
      namespaces: [{ ns: 'dsh-workflow', revision: 1, value, ...user === undefined ? {} : { user } }],
    },
    error: null,
  }
  const face = {
    subscribe: () => () => {},
    getSnapshot: () => snapshot,
    ensure: async () => undefined,
  }
  let page: { options: Record<string, unknown>, component: (props: Record<string, unknown>) => unknown } | undefined
  bundle.apply({
    effect: (fn: () => unknown) => {
      const dispose = fn()
      return typeof dispose === 'function' ? dispose : () => {}
    },
    inject: () => ({}),
    configForms: {
      describe: () => face,
      whileServed: (_ns: string[], fn: () => unknown) => fn(),
      get: () => ({ mutate: async () => true }),
    },
    slots: {
      inject: (_name: string, fn: () => unknown) => fn(),
      register: (options: Record<string, unknown>, component: (props: Record<string, unknown>) => unknown) => {
        if (options['name'] !== 'plugins.item') return () => {}
        page = { options, component }
        return () => { page = undefined }
      },
    },
  })
  const options = page!.options
  const injected = (options['inject'] as () => Record<string, unknown>)()
  const props = { ...injected, t: translator('zh') } as Record<string, unknown>
  rendering = { index: 0, cells: [] }
  try {
    return page!.component(props)
  } finally {
    rendering = undefined
  }
}

function walk(node: unknown, out: Element[] = []): Element[] {
  if (node === null || node === undefined || typeof node === 'boolean') return out
  if (Array.isArray(node)) {
    for (const child of node) walk(child, out)
    return out
  }
  if (typeof node === 'object') {
    const element = node as Element
    out.push(element)
    for (const child of element.children) walk(child, out)
    return out
  }
  return out
}

function texts(node: unknown): string[] {
  if (node === null || node === undefined || typeof node === 'boolean') return []
  if (typeof node === 'string' || typeof node === 'number') return [String(node)]
  if (Array.isArray(node)) return node.flatMap(child => texts(child))
  const element = node as Element
  return element.children.flatMap(child => texts(child))
}

describe('client settings page: over-limit banner (B07, T5: only maxConcurrency/maxTasks are page fields)', () => {
  it('finds a live value above the hard maximum and ignores a legal one', () => {
    expect(limitOverrunWarn({ maxConcurrency: 120 })).toEqual([
      { key: 'maxConcurrency', live: 120, cap: 100 },
    ])
    expect(limitOverrunWarn({ maxConcurrency: 100 })).toEqual([])
    expect(limitOverrunWarn({ maxTasks: 500, maxConcurrency: 10 })).toEqual([
      { key: 'maxTasks', live: 500, cap: 100 },
    ])
    expect(limitOverrunWarn(undefined)).toEqual([])
    expect(limitOverrunWarn({ maxConcurrency: '120' })).toEqual([])
    expect(limitOverrunWarn({ maxConcurrency: 0 })).toEqual([])
    expect(limitOverrunWarn({ maxRetries: 5, timeoutMs: 999_999_999 })).toEqual([])
  })

  it('reads the stored user layer, not the clamped projected value (B01)', () => {
    expect(limitOverrunWarn({ value: { maxConcurrency: 100 }, user: { maxConcurrency: 120 } })).toEqual([
      { key: 'maxConcurrency', live: 120, cap: 100 },
    ])
    expect(limitOverrunWarn({ value: { maxConcurrency: 120 } })).toEqual([
      { key: 'maxConcurrency', live: 120, cap: 100 },
    ])
    expect(limitOverrunWarn({ user: { maxTasks: 500 } })).toEqual([
      { key: 'maxTasks', live: 500, cap: 100 },
    ])
    expect(limitOverrunWarn({ value: { maxConcurrency: 120 }, user: { maxConcurrency: 10 } })).toEqual([])
  })

  it('shows one yellow line per overrun, naming the saved value and the cap', () => {
    const tree = renderWith({ maxConcurrency: 120, roles: {} })
    const banner = walk(tree).find(element => element.props['data-warn'] === 'limits')
    expect(banner).toBeDefined()
    const keys = walk(banner).map(element => element.props['data-warn-key']).filter(Boolean)
    expect(keys).toEqual(['maxConcurrency'])
    const copy = texts(banner).join('\n')
    expect(copy).toContain(bundle.DSH_WORKFLOW_DICT['zh']!['warn.limit.title'])
    expect(copy).toContain('120')
    expect(copy).toContain('100')
  })

  it('drops the banner once the saved value is legal', () => {
    const tree = renderWith({ maxConcurrency: 10, roles: {} })
    expect(walk(tree).some(element => element.props['data-warn'] === 'limits')).toBe(false)
  })

  it('carries the notice in both languages, not as a key', () => {
    const zh = translator('zh')
    const english = translate('en', 'warn.limit.detail', { field: 'Jobs at once', live: '8', cap: '6' })
    const chinese = zh('warn.limit.detail', { field: '同时干几件', live: '8', cap: '6' })
    expect(english).not.toBe('warn.limit.detail')
    expect(english).not.toBe(chinese)
    expect(english).toContain('8')
    expect(english).toContain('6')
    expect(chinese).toContain('同时干几件')
    for (const locale of ['en', 'zh']) {
      const dict = bundle.DSH_WORKFLOW_DICT[locale]!
      expect(dict['warn.limit.title']!.length).toBeGreaterThan(3)
      expect(dict['warn.limit.detail']!.length).toBeGreaterThan(3)
    }
  })
})

describe('client settings page: leftover removed-key banner (D-155)', () => {
  afterEach(() => { configNotices.set([]) })

  it('renders one line per leftover key, naming each one', () => {
    configNotices.set(['mode', 'legacyGate'])
    const tree = renderWith({ maxTasks: 10, roles: {} })
    const banner = walk(tree).find(element => element.props['data-warn'] === 'removed')
    expect(banner).toBeDefined()
    const keys = walk(banner).map(element => element.props['data-warn-key']).filter(Boolean)
    expect(keys).toEqual(['mode', 'legacyGate'])
    const copy = texts(banner).join('\n')
    expect(copy).toContain(bundle.DSH_WORKFLOW_DICT['zh']!['warn.removed.title'])
    expect(copy).toContain('mode')
    expect(copy).toContain('legacyGate')
  })

  it('renders nothing when the route has nothing to report', () => {
    expect(walk(renderWith({ maxTasks: 10, roles: {} })).some(element => element.props['data-warn'] === 'removed')).toBe(false)
    configNotices.set([])
    expect(walk(renderWith({ maxTasks: 10, roles: {} })).some(element => element.props['data-warn'] === 'removed')).toBe(false)
  })

  it('carries the sentence in both languages, not as a key', () => {
    const english = translate('en', 'warn.removed.detail', { key: 'mode' })
    const chinese = translator('zh')('warn.removed.detail', { key: 'mode' })
    expect(english).not.toBe('warn.removed.detail')
    expect(english).not.toBe(chinese)
    expect(english).toContain('mode')
    expect(chinese).toContain('mode')
  })
})
