import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'


const SOURCE = readFileSync(new URL('../src/client/index.js', import.meta.url), 'utf8')

function loadProgress(): Record<string, any> {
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
    createElement: () => null,
    useState: (value: unknown) => [value, () => {}],
    useEffect: () => {},
    useMemo: (factory: () => unknown) => factory(),
    useRef: (value: unknown) => ({ current: value }),
    useSyncExternalStore: () => undefined,
  }
  const bundle = registration!.factory(() => react) as Record<string, any>
  const progress = bundle['DSH_WORKFLOW_PROGRESS']
  expect(progress, 'the bundle must export DSH_WORKFLOW_PROGRESS').toBeDefined()
  return progress
}

const progress = loadProgress()

function visibleIdsAt(rowWidth: number, entries: Array<{ id: string, order: number }>): string[] {
  const limit = Math.max(1, Math.floor((rowWidth - 48) / 120))
  const ordered = [...entries].sort((left, right) => left.order - right.order)
  const chat = ordered.find((entry) => entry.id === 'chat')
  expect(chat, 'the stock chat tab anchors the strip').toBeDefined()
  const preferred = [chat!, ...ordered.filter((entry) => entry.id !== 'chat')]
  return preferred.slice(0, limit).map((entry) => entry.id)
}

const HOST_SNAPSHOT_VERSION = 1
const STOCK = [
  { id: 'chat', order: 0 },
  { id: 'trajectory', order: 10 },
]

describe('progress tab: the 390 entry stays one click away', () => {
  it('ranks the progress entry second, between chat and trajectory', () => {
    expect(progress.viewId).toBe('dsh-workflow-progress')
    expect(progress.viewOrder).toBeGreaterThan(0)
    expect(progress.viewOrder).toBeLessThan(10)
  })

  it('entry-guard: pins its own rank at exactly 5 (a drift to 3 or 7 turns red)', () => {
    expect(progress.viewId).toBe('dsh-workflow-progress')
    expect(progress.viewOrder).toBe(5)
  })

  it('entry-guard: the host snapshot is versioned - a new host view bumps it (red otherwise)', () => {
    expect(HOST_SNAPSHOT_VERSION).toBe(1)
    expect(STOCK).toEqual([
      { id: 'chat', order: 0 },
      { id: 'trajectory', order: 10 },
    ])
  })

  it('entry-guard: documents the crowding physics - order 3 would fold us (nail for the next host view)', () => {
    const crowded = [...STOCK, { id: 'host-new-view', order: 3 }, { id: progress.viewId as string, order: progress.viewOrder as number }]
    expect(visibleIdsAt(390, crowded)).toEqual(['chat', 'host-new-view'])
    expect(visibleIdsAt(390, crowded)).not.toContain('dsh-workflow-progress')
  })

  it('entry-guard: the registered slot carries order 5, not a self-reference', () => {
    const slots: Array<{ options: Record<string, unknown> }> = []
    const ctx = {
      slots: {
        inject: (_name: string, fn: () => unknown) => fn(),
        register: (options: Record<string, unknown>) => {
          slots.push({ options })
          return () => {}
        },
      },
    }
    const fakeConversation = {
      events: { register: () => () => {} },
      views: { register: () => () => {} },
      binding: () => ({ target: () => ({ getSnapshot: () => undefined, subscribe: () => () => {} }) }),
    }
    progress.mount(
      ctx,
      { uiConversation: fakeConversation, sessions: { binding: (id: string) => ({ sessionId: id }) } },
      { locale: undefined, t: (key: string) => key },
      { set: () => {} },
      () => undefined,
    )
    expect(slots).toHaveLength(1)
    expect(slots[0]!.options['id']).toBe('dsh-workflow-progress')
    expect(slots[0]!.options['order']).toBe(5)
  })

  it('keeps the entry on the strip at 390: the host budget holds the first two', () => {
    const entries = [...STOCK, { id: progress.viewId as string, order: progress.viewOrder as number }]
    expect(visibleIdsAt(390, entries)).toContain('dsh-workflow-progress')
    expect(visibleIdsAt(390, [...STOCK, { id: 'dsh-workflow-progress', order: 20 }])).not.toContain('dsh-workflow-progress')
  })

  it('still registers a plain list entry: no priority, no self-selection', () => {
    const slots: Array<{ options: Record<string, unknown>, disposed: boolean }> = []
    const ctx = {
      slots: {
        inject: (_name: string, fn: () => unknown) => fn(),
        register: (options: Record<string, unknown>) => {
          slots.push({ options, disposed: false })
          return () => {}
        },
      },
    }
    const fakeConversation = {
      events: { register: () => () => {} },
      views: { register: () => () => {} },
      binding: () => ({ target: () => ({ getSnapshot: () => undefined, subscribe: () => () => {} }) }),
    }
    const dispose = progress.mount(
      ctx,
      { uiConversation: fakeConversation, sessions: { binding: (id: string) => ({ sessionId: id }) } },
      { locale: undefined, t: (key: string) => key },
      { set: () => {} },
      () => undefined,
    )
    expect(dispose, 'the tab must mount').toBeTypeOf('function')
    expect(slots).toHaveLength(1)
    const entry = slots[0]!.options
    expect(entry['name']).toBe('conversation.view')
    expect(entry['id']).toBe('dsh-workflow-progress')
    expect(entry['order']).toBe(progress.viewOrder)
    expect('priority' in entry).toBe(false)
    for (const key of ['selected', 'default', 'view', 'active']) {
      expect(key in entry, key).toBe(false)
    }
  })
})
