import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * The chat task list: a finished subtask must stay clickable.
 *
 * Why this file exists (user report, Round 27): in the chat task list a *running* subtask
 * row (`任务 1 · <title>`) was a link, but every finished row — the planner row
 * `规划助手已完成`, a task's `执行` / `检查` rows — was inert text, so the output of a
 * completed subtask could not be opened at all. The stock renderer
 * (`@deepseek-ai/dsh-client-ui-workflow-run`) gates that link on
 * `member.status === 'running'`; the plugin's own renderer, registered in place of it
 * through the `conversation.chat.node` keyed slot, gates it on "the child session can be
 * opened" instead — which is true after the subtask completes.
 *
 * These tests are deterministic: they load the shipped browser bundle with a recording
 * React stub, call the renderer as a plain function, and read the element tree it returns.
 * No model, no network, no browser.
 */

type Element = { type: unknown, props: Record<string, unknown>, children: unknown[] }

interface PanelBundle {
  NS: string
  DICT: Record<string, Record<string, string>>
  component: (props: Record<string, unknown>) => Element
  nodeKind: string
  definitionKind: string
  eventNames: { runStart: string, agentStart: string, agentTitle: string, agentEnd: string, runEnd: string }
  definition: {
    kind: string
    target?: string
    match: (event: unknown) => { id: string, role: 'start' | 'update' } | null
    start: (context: unknown, match: unknown) => unknown
    update: (context: unknown, match: unknown) => unknown
    buildViewNode: (context: unknown) => Record<string, unknown> | null
  }
  registerDefinition: (conversation: unknown) => (() => void) | undefined
  projectRun: (state: unknown, location: unknown) => Record<string, unknown>
  mount: (
    ctx: unknown,
    workspace: unknown,
    i18n: unknown,
    conversation?: unknown,
  ) => (() => void) | undefined
  agentTitle: (data: Record<string, unknown>) => string | undefined
  translate: (locale: string, key: string, params?: Record<string, unknown>) => string
  translator: (locale: string) => (key: string, params?: Record<string, unknown>) => string
  memberMode: (child: unknown, identity: unknown, parentSessionId: unknown) => string | undefined
  openableKey: (sessions: unknown, phases: unknown, parentSessionId: unknown) => string
  openableMap: (key: string) => Map<string, string>
  runMode: (data: unknown) => string
  phaseSummary: (members: unknown, t: (key: string, params?: Record<string, unknown>) => string) => string
  statusKey: Record<string, string>
}

interface Bundle {
  apply(ctx: unknown): void
  DSH_WORKFLOW_PANEL: PanelBundle
}

/**
 * Load the browser bundle the way the host does, with a React stub that records elements.
 * Hooks are called outside a renderer, so each one returns its initial value: the panel
 * is a pure function of its props for the purpose of these assertions.
 */
function loadBundle(): Bundle {
  const source = readFileSync(new URL('../src/client/index.js', import.meta.url), 'utf8')
  let registration: { id: string, factory: (require: (id: string) => unknown) => Bundle } | undefined
  const globalRecord = globalThis as unknown as { window?: { __ModuleLoader__?: { load(spec: never): void } } | undefined }
  const previous = globalRecord.window
  globalRecord.window = { __ModuleLoader__: { load: (spec) => { registration = spec } } }
  try {
    new Function(source)()
  } finally {
    globalRecord.window = previous
  }
  expect(registration?.id).toBe('dsh-workflow')
  const react = {
    createElement: (type: unknown, props: Record<string, unknown> | null, ...children: unknown[]) => ({
      type,
      props: props ?? {},
      children: children.flat(Infinity) as unknown[],
    }),
    // Hooks are delegated to the harness of the render in progress, so a test can click a
    // disclosure and re-render the way React would (see `render`).
    useState: (initial: unknown) => current().useState(initial),
    useEffect: () => {},
    useMemo: (factory: () => unknown) => factory(),
    useSyncExternalStore: () => undefined,
  }
  return registration!.factory((id) => {
    if (id === 'react') return react
    throw new Error(`the bundle must not require ${id} at load time`)
  })
}

const bundle = loadBundle()
const panel = bundle.DSH_WORKFLOW_PANEL
const zh = panel.translator('zh')
const en = panel.translator('en')

const PARENT = 's-run'
const PLANNER = 'c-plan'
const WORKER = 'c-work'

/** The stock projection's node data shape, as `dsh-client-ui-workflow-run` builds it. */
function runData(status: string, memberStatus: string): Record<string, unknown> {
  return {
    name: '任务团队 · 2 个任务',
    status,
    phases: [
      { key: 'value:2:规划', phase: '规划', members: [{ seq: 1, label: '规划助手', childId: PLANNER, status: memberStatus }] },
      { key: 'value:2:执行', phase: '执行', members: [{ seq: 2, label: '执行', childId: WORKER, status: memberStatus }] },
    ],
  }
}

/** Sessions projection: both children belong to this run's session and project a mode. */
function sessions(modeFor: Record<string, string | undefined> = { [PLANNER]: 'one-shot', [WORKER]: 'continuable' }): Record<string, unknown> {
  const byId: Record<string, unknown> = {}
  const projectionsBySession: Record<string, unknown> = {}
  for (const [childId, mode] of Object.entries(modeFor)) {
    byId[childId] = { id: childId, parentId: PARENT, running: false }
    projectionsBySession[childId] = mode === undefined ? { values: {} } : { values: { subagent: { mode } } }
  }
  return { byId, projectionsBySession }
}

/** The minimum hook runtime the panel needs: ordered cells that survive a re-render. */
type Harness = { index: number, cells: unknown[], useState(initial: unknown): unknown[] }

let harness: Harness | undefined

/** The harness of the render in progress. */
function current(): Harness {
  if (harness === undefined) throw new Error('the panel rendered outside a harness')
  return harness
}

/** Every element in the returned tree, depth first. */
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

/**
 * Every inline style object of a rendered tree, in document order.
 *
 * The panel's colours live in inline styles (the stock CSS module is not reachable from
 * this bundle), so this is how a test reads what a dot is actually painted with.
 */
function styleObjects(tree: unknown): Array<Record<string, unknown>> {
  return walk(tree)
    .map(node => node.props['style'])
    .filter((style): style is Record<string, unknown> => typeof style === 'object' && style !== null && !Array.isArray(style))
}

/**
 * Render the panel the way the framework would, then expand it if it starts collapsed.
 *
 * A finished run starts collapsed (the stock panel does the same), so a test that wants to
 * click a finished row has to open the run first — which is what a reader does too.
 */
function render(data: Record<string, unknown>, overrides: Record<string, unknown> = {}) {
  const opened: unknown[] = []
  const props: Record<string, unknown> = {
    node: { kind: 'workflow-run', data },
    sessionId: PARENT,
    useSessions: (selector: (value: unknown) => unknown) => selector(overrides['sessions'] ?? sessions()),
    openSession: (target: unknown) => { opened.push(target) },
    t: zh,
    ...overrides,
  }
  const cells: unknown[] = []
  const local: Harness = {
    index: 0,
    cells,
    useState(initial) {
      const at = this.index++
      if (at >= this.cells.length) this.cells[at] = typeof initial === 'function' ? (initial as () => unknown)() : initial
      const set = (next: unknown) => {
        this.cells[at] = typeof next === 'function' ? (next as (value: unknown) => unknown)(this.cells[at]) : next
      }
      return [this.cells[at], set]
    },
  }
  const previous = harness
  harness = local
  const run = () => {
    local.index = 0
    return panel.component(props)
  }
  let element: Element
  try {
    element = run()
    const toggle = walk(element).find(node => node.props['data-run-toggle'] === true)
    if (toggle !== undefined && toggle.props['aria-expanded'] === false) {
      ;(toggle.props['onClick'] as () => void)()
      element = run()
    }
  } finally {
    harness = previous
  }
  const rows = walk(element).filter(node => node.props['data-member-status'] !== undefined)
  return { element, rows, opened }
}

describe('chat task list: a finished subtask stays clickable', () => {
  it('renders the planner row as a link when it is still running (parity with the stock panel)', () => {
    const { rows } = render(runData('running', 'running'))
    expect(rows).toHaveLength(2)
    for (const row of rows) {
      expect(row.type).toBe('button')
      expect(row.props['data-member-openable']).toBe('true')
    }
  })

  it('gives every keyboard-operated session panel control a visible focus ring', () => {
    const { element } = render(runData('running', 'running'))
    const style = walk(element).find(node => node.props['data-gw-workflow-panel-focus'] === true)
    expect(style?.type).toBe('style')
    expect(style?.children.join('')).toContain('[data-dsh-workflow-panel] button:focus-visible')
    expect(style?.children.join('')).toContain('outline-offset: 2px')
  })

  it('describes the member link with its current visible status', () => {
    const { rows } = render(runData('running', 'completed'))
    for (const row of rows.filter(item => item.type === 'button')) {
      const statusId = row.props['aria-describedby']
      expect(typeof statusId).toBe('string')
      const status = walk(row).find(node => node.props['id'] === statusId)
      expect(status?.props['data-member-status-text']).toBe(true)
      expect(status?.children.join('')).toBe('已完成')
    }
  })

  it('connects run and phase disclosure buttons to their controlled panels', () => {
    const { element } = render(runData('running', 'running'))
    const nodes = walk(element)
    const runToggle = nodes.find(node => node.props['data-run-toggle'] === true)
    expect(runToggle?.props['aria-expanded']).toBe(true)
    const runPanelId = runToggle?.props['aria-controls']
    expect(typeof runPanelId).toBe('string')
    const runPanel = nodes.find(node => node.props['id'] === runPanelId)
    expect(runPanel?.type).toBe('div')
    const phaseToggles = nodes.filter(node => node.props['data-phase-toggle'] === true)
    expect(phaseToggles.length).toBeGreaterThan(0)
    for (const toggle of phaseToggles) {
      const target = nodes.find(node => node.props['id'] === toggle.props['aria-controls'])
      expect(typeof toggle.props['aria-controls']).toBe('string')
      expect(target?.type).toBe('div')
    }
  })

  it('exposes full run, phase, member and status text when visual labels are ellipsized', () => {
    const data = runData('completed', 'completed')
    data.name = 'A deliberately long workflow run title that will be truncated in the compact chat header'
    const phases = data.phases as Array<{ phase: string, members: Array<{ label: string }> }>
    phases[0]!.phase = 'A deliberately long planning phase title that exceeds the compact phase heading'
    phases[0]!.members[0]!.label = 'A deliberately long planner member name that cannot fit in the narrow chat row'
    const { element } = render(data)
    const nodes = walk(element)
    expect(nodes.find(node => node.props['data-run-title'] === true)?.props['title']).toBe(data.name)
    expect(nodes.find(node => node.props['data-phase-title'] === true)?.props['title']).toBe(phases[0]!.phase)
    expect(nodes.find(node => node.props['data-member-label'] === true)?.props['title']).toBe(phases[0]!.members[0]!.label)
    const memberStatus = nodes.find(node => node.props['data-member-status-text'] === true)
    const memberTitle = memberStatus?.props['title']
    expect(typeof memberTitle).toBe('string')
    expect((memberTitle as string).length).toBeGreaterThan(0)
    const runStatus = nodes.find(node => node.props['data-run-status-text'] === true)
    const runTitle = runStatus?.props['title']
    expect(typeof runTitle).toBe('string')
    expect((runTitle as string).length).toBeGreaterThan(0)
  })
  it('keeps the link on a completed subtask (the reported regression)', () => {
    const { rows } = render(runData('completed', 'completed'))
    expect(rows).toHaveLength(2)
    for (const row of rows) {
      expect(row.type).toBe('button')
      expect(row.props['data-member-openable']).toBe('true')
      expect(row.props['data-member-status']).toBe('completed')
    }
    const planner = rows[0]!
    expect(planner.props['aria-label']).toBe('打开 规划助手')
  })

  /**
   * A bridged row's label is a placeholder: the bridge writes `外部子代理` when it opens the
   * row and the child's own task title later, on its own record. The card header keeps the
   * placeholder (it says what the card holds), the row takes the title (it says what the
   * work was), and the phase header — named after the same placeholder — is not drawn.
   */
  function bridgedRun(title?: string): Record<string, unknown> {
    return {
      name: '外部子代理',
      status: 'running',
      phases: [{
        key: 'value:5:外部子代理',
        phase: '外部子代理',
        members: [{
          seq: 1_000_000,
          label: '外部子代理',
          childId: WORKER,
          ...title === undefined ? {} : { title },
          status: 'running',
        }],
      }],
    }
  }

  it('prints the bridged row\'s own task title instead of the placeholder label', () => {
    const { rows } = render(bridgedRun('查天气'))
    expect(rows).toHaveLength(1)
    const label = walk(rows[0]!).find(node => node.props['data-member-label'] === true)
    expect(label?.children.join('')).toBe('查天气')
    // The full text survives the ellipsis, and the link's accessible name follows it.
    expect(label?.props['title']).toBe('查天气')
    expect(rows[0]!.props['aria-label']).toBe('打开 查天气')
  })

  it('falls back to the recorded label when no title arrived', () => {
    for (const data of [bridgedRun(), bridgedRun('')]) {
      const { rows } = render(data)
      expect(rows).toHaveLength(1)
      const label = walk(rows[0]!).find(node => node.props['data-member-label'] === true)
      expect(label?.children.join('')).toBe('外部子代理')
      expect(rows[0]!.props['aria-label']).toBe('打开 外部子代理')
    }
  })

  it('drops a phase header that repeats the run title, and keeps the group name', () => {
    const { element } = render(bridgedRun('查天气'))
    const nodes = walk(element)
    expect(nodes.some(node => node.props['data-phase-toggle'] === true)).toBe(false)
    expect(nodes.some(node => node.props['data-phase-title'] === true)).toBe(false)
    const group = nodes.find(node => node.props['data-phase-suppressed'] === true)
    expect(group).toBeDefined()
    // The rows did not lose their group: assistive technology still reads the phase name.
    expect(group?.props['role']).toBe('group')
    expect(group?.props['aria-label']).toBe('外部子代理')
    expect(nodes.some(node => node.props['data-member-status'] !== undefined)).toBe(true)
    // The run's own disclosure still points at a container that exists.
    const runToggle = nodes.find(node => node.props['data-run-toggle'] === true)
    expect(nodes.find(node => node.props['id'] === runToggle?.props['aria-controls'])).toBeDefined()
  })

  it('keeps both phase headers when the run and its phases are named differently', () => {
    const { element } = render(runData('running', 'running'))
    expect(walk(element).filter(node => node.props['data-phase-toggle'] === true)).toHaveLength(2)
  })

  it('keeps the link on a failed, cancelled or interrupted subtask', () => {
    for (const status of ['failed', 'cancelled', 'interrupted']) {
      const { rows } = render(runData('failed', status))
      expect(rows).toHaveLength(2)
      for (const row of rows) {
        expect(row.type).toBe('button')
        expect(row.props['data-member-status']).toBe(status)
      }
    }
  })

  it('preserves the link reference across the running → completed → failed transitions', () => {
    const keyFor = (status: string) => panel.openableKey(sessions(), (runData(status, status)['phases'] as unknown[]), PARENT)
    const running = keyFor('running')
    const completed = keyFor('completed')
    const failed = keyFor('failed')
    // The child sessions are the same objects in all three states: only their status moved,
    // so the navigation reference must not move at all.
    expect(completed).toBe(running)
    expect(failed).toBe(running)
    expect(panel.openableMap(running).get(PLANNER)).toBe('one-shot')
    expect(panel.openableMap(running).get(WORKER)).toBe('continuable')
    // …and the row really is still a link in each state, not merely equal on paper.
    for (const status of ['running', 'completed', 'failed']) {
      const { rows } = render(runData(status, status))
      expect(rows.every(row => row.type === 'button')).toBe(true)
    }
  })

  it('opens the completed subtask with its own child session and mode', () => {
    const { rows, opened } = render(runData('completed', 'completed'))
    ;(rows[0]!.props['onClick'] as () => void)()
    ;(rows[1]!.props['onClick'] as () => void)()
    expect(opened).toEqual([
      { parentSessionId: PARENT, childSessionId: PLANNER, mode: 'one-shot' },
      { parentSessionId: PARENT, childSessionId: WORKER, mode: 'continuable' },
    ])
  })

  it('leaves a row inert when its child cannot be opened', () => {
    const cases: Array<[string, Record<string, unknown>]> = [
      ['no projection', { sessions: sessions({ [PLANNER]: undefined, [WORKER]: undefined }) }],
      ['external child', { sessions: sessions({ [PLANNER]: 'external', [WORKER]: 'external' }) }],
      ['unknown mode', { sessions: sessions({ [PLANNER]: 'unknown', [WORKER]: 'unknown' }) }],
      ['another parent', { sessionId: 's-other' }],
    ]
    for (const [label, overrides] of cases) {
      const { rows } = render(runData('completed', 'completed'), overrides)
      expect(rows, label).toHaveLength(2)
      for (const row of rows) {
        expect(row.type, label).toBe('div')
        expect(row.props['data-member-openable'], label).toBe('false')
        expect(row.props['onClick'], label).toBeUndefined()
      }
    }
  })

  it('never opens a child that belongs to a different run session', () => {
    expect(panel.memberMode({ id: PLANNER, parentId: 's-elsewhere' }, { mode: 'one-shot' }, PARENT)).toBeUndefined()
    expect(panel.memberMode({ id: PLANNER, parentId: PARENT }, { mode: 'one-shot' }, PARENT)).toBe('one-shot')
    expect(panel.memberMode(undefined, { mode: 'one-shot' }, PARENT)).toBeUndefined()
    expect(panel.memberMode({ id: PLANNER, parentId: PARENT }, undefined, PARENT)).toBeUndefined()
  })
})

describe('chat task list: wording and disclosure', () => {
  it('words every status in both shipped languages', () => {
    expect(panel.statusKey).toEqual({
      running: 'status.running',
      completed: 'status.completed',
      failed: 'status.failed',
      cancelled: 'status.cancelled',
      interrupted: 'status.interrupted',
      // The sixth entry is not a status the stock fold emits: it is what a row says when
      // the engine reports one this bundle does not word, so the reader gets a sentence
      // instead of the engine's own token.
      unknown: 'status.unknown',
    })
    expect(zh('status.completed')).toBe('已完成')
    expect(en('status.completed')).toBe('Completed')
    expect(zh('status.unknown')).toBe('状态未知')
    expect(en('status.unknown')).toBe('Unknown')
    expect(zh('member.open', { name: '规划助手' })).toBe('打开 规划助手')
    expect(en('member.open', { name: 'Planner' })).toBe('Open Planner')
    // No Chinese leaks into the English dictionary.
    for (const [key, value] of Object.entries(panel.DICT['en']!)) {
      expect(/[\u4e00-\u9fff]/.test(value), key).toBe(false)
    }
  })

  it('colours every status through a --dsw-alias token, never a frozen hex', () => {
    // A status dot is a design-system state, so its colour has to follow the theme. Each
    // value is `var(--dsw-alias-…, <fallback>)`: the token is what renders, and the
    // fallback keeps a composition without design tokens rendering at all.
    const expected: Record<string, string> = {
      running: '--dsw-alias-state-business-primary',
      completed: '--dsw-alias-state-success-primary',
      // Amber, not red: the task card speaks the progress page's vocabulary (§19.2 /
      // §19.6), where red never means "this task did not pass".
      failed: '--dsw-alias-state-warn-primary',
      cancelled: '--dsw-alias-state-warn-primary',
      interrupted: '--dsw-alias-state-warn-primary',
    }
    const dotOf = (status: string): string => {
      const { element } = render(runData(status, status))
      const dots = styleObjects(element)
        .map(style => style['background'])
        .filter((value): value is string => typeof value === 'string' && value !== 'currentColor')
      expect(dots.length, status).toBeGreaterThan(0)
      return dots[dots.length - 1]!
    }
    // The run tail's dot is the last one drawn.
    for (const [status, token] of Object.entries(expected)) {
      const background = dotOf(status)
      expect(background, status).toContain(`var(${token}`)
      expect(background, status).toMatch(/,\s*#[0-9a-f]{6}\)$/)
    }
  })

  it('renders a status it does not know as neutral copy on the idle token', () => {
    const { element } = render(runData('queued', 'queued'))
    const texts = walk(element).flatMap(node => node.children.filter(child => typeof child === 'string'))
    expect(texts).toContain('状态未知')
    // The engine's own token is a machine word and must not reach the reader.
    expect(texts).not.toContain('queued')
    const backgrounds = styleObjects(element)
      .map(style => style['background'])
      .filter((value): value is string => typeof value === 'string')
    expect(backgrounds.some(value => value.includes('--dsw-alias-state-idle-primary'))).toBe(true)
    expect(backgrounds).not.toContain('#8a8a8a')
  })

  it('summarises a phase the way the stock panel does', () => {
    const completed = [{ status: 'completed' }, { status: 'completed' }]
    expect(panel.phaseSummary(completed, zh)).toBe('已完成 2')
    // A mixing phase used to name only its running member, so a phase of two read
    // "运行中 1" beside its own "2 个成员" chip and the finished member vanished.
    const mixed = [{ status: 'completed' }, { status: 'running' }]
    expect(panel.phaseSummary(mixed, zh)).toBe('已完成 1 · 运行中 1')
    const interrupted = [{ status: 'completed' }, { status: 'interrupted' }]
    expect(panel.phaseSummary(interrupted, zh)).toBe('已完成 1 · 已中断 1')
  })

  it('folds run status into a disclosure mode', () => {
    expect(panel.runMode(runData('running', 'running'))).toBe('running')
    expect(panel.runMode(runData('completed', 'completed'))).toBe('clean')
    expect(panel.runMode(runData('failed', 'failed'))).toBe('abnormal')
    expect(panel.runMode(runData('cancelled', 'cancelled'))).toBe('abnormal')
  })

  it('renders the run header with its member count and status', () => {
    const { element } = render(runData('completed', 'completed'))
    const texts = walk(element)
      .map(node => node.children.filter(child => typeof child === 'string'))
      .flat()
    expect(texts).toContain('任务团队 · 2 个任务')
    expect(texts).toContain('2 个成员')
    expect(texts).toContain('已完成')
  })
})

describe('chat task list: slot registration', () => {
  type Captured = { options: Record<string, unknown>, component: unknown }

  function fakeSlots(fail = false) {
    const captured: Captured[] = []
    return {
      captured,
      slots: {
        inject: (_name: string, factory: () => unknown) => factory(),
        register: (options: Record<string, unknown>, component: unknown) => {
          if (fail) throw new Error('duplicate key')
          captured.push({ options, component })
          return () => {}
        },
      },
    }
  }

  it('re-registers the workflow-run key of the chat node slot', () => {
    const { slots, captured } = fakeSlots()
    const opened: unknown[] = []
    const dispose = panel.mount({ slots }, { openSession: (target: unknown) => { opened.push(target) } }, { locale: 'zh', t: zh })
    expect(typeof dispose).toBe('function')
    expect(captured).toHaveLength(1)
    expect(captured[0]!.options['name']).toBe('conversation.chat.node')
    expect(captured[0]!.options['key']).toBe('workflow-run')
    // The runtime shadows a keyed entry by priority: the same key at the *same*
    // priority throws (and fails the other registrant's whole plugin boot), and
    // "lowest renders". The stock renderer registers at the default 0, so this
    // registration must sit strictly below it (measured: without the priority the
    // stock `dsh-client-ui-workflow-run` boot failed on a real Web GUI).
    expect(captured[0]!.options['priority']).toBe(-1)
    // A locale face is present, so the entry names its namespace and gets a live `t`.
    expect(captured[0]!.options['locale']).toBe('dsh-workflow-panel')
    expect(captured[0]!.component).toBe(panel.component)
    const face = (captured[0]!.options['inject'] as () => Record<string, unknown>)()
    ;(face['openSession'] as (target: unknown) => void)({ parentSessionId: PARENT, childSessionId: PLANNER, mode: 'one-shot' })
    expect(opened).toEqual([{ parentSessionId: PARENT, childSessionId: PLANNER, mode: 'one-shot' }])
    expect((face['panelT'] as (key: string) => string)('status.completed')).toBe('已完成')
  })

  it('omits the locale namespace when the composition has no locale face', () => {
    const { slots, captured } = fakeSlots()
    panel.mount({ slots }, { openSession: () => {} }, { locale: undefined, t: en })
    expect(captured[0]!.options['locale']).toBeUndefined()
    const face = (captured[0]!.options['inject'] as () => Record<string, unknown>)()
    expect((face['panelT'] as (key: string) => string)('status.completed')).toBe('Completed')
  })

  it('keeps the plugin alive when the registration is refused', () => {
    const { slots } = fakeSlots(true)
    const warn = console.warn
    const warnings: string[] = []
    console.warn = (message: string) => { warnings.push(String(message)) }
    try {
      expect(panel.mount({ slots }, { openSession: () => {} }, { locale: 'zh', t: zh })).toBeUndefined()
    } finally {
      console.warn = warn
    }
    expect(warnings.join('\n')).toContain('workflow-run task panel could not be registered')
  })
})

/**
 * The soak-A defect: the chat task list showed **no run block at all**.
 *
 * D-180 moved the progress facts from `tool-workflow/*` session events to
 * `plugin:dsh-workflow/progress/*` plugin records, so sessions would open again. The
 * stock chat-node producer still matched only the four old names, so nothing folded the
 * new records into a `workflow-run` node: the renderer below was registered and never
 * called, and the chat drew nothing for the whole run.
 *
 * These tests drive the Definition this bundle now registers — the producer half — with
 * the records the recorder actually writes, and read the node it publishes. They fail on
 * the pre-fix tree with `definition is undefined` / `buildViewNode returned null`.
 */
describe('chat task list: the node producer folds this plugin\'s records', () => {
  type Match = { id: string, role: 'start' | 'update' }

  /** One recorded progress record, in the shape a reader gets it back. */
  function record(type: string, data: Record<string, unknown>) {
    return { type, seq: 0, time: 0, data }
  }

  /**
   * Drive the shipped Definition the way the conversation assembler does.
   *
   * `start` is called with the first `start` match, `update` with each later one; the
   * result is the node `buildViewNode` publishes, or `undefined` when it publishes none.
   */
  function foldThroughDefinition(events: Array<{ type: string, seq: number, time: number, data: Record<string, unknown> }>) {
    const definition = panel.definition as {
      kind: string
      target?: string
      match: (event: unknown) => Match | null
      start: (context: unknown, match: unknown) => unknown
      update: (context: unknown, match: unknown) => unknown
      buildViewNode: (context: unknown) => Record<string, unknown> | null
    }
    expect(definition, 'the bundle must export the producer it registers').toBeDefined()

    let context: Record<string, unknown> = { key: 'k', kind: definition.kind, id: '', matches: [], start: undefined, state: undefined, current: new Map() }
    for (const event of events) {
      const match = definition.match(event)
      if (match === null) continue
      // The assembler's own location for a record outside a turn: `unresolved`.
      const located = { event, role: match.role, location: { kind: 'unresolved' } }
      if (match.role === 'start' && context['start'] === undefined) {
        context = { ...context, id: match.id, start: located, state: definition.start(context, located) }
      } else {
        context = { ...context, state: definition.update({ ...context, state: context['state'] }, located) }
      }
    }
    if (context['start'] === undefined) return undefined
    return definition.buildViewNode(context)
  }

  it('claims exactly the five record names the recorder writes', () => {
    const definition = panel.definition as { match: (event: unknown) => Match | null }
    for (const name of [panel.eventNames.runStart, panel.eventNames.agentStart, panel.eventNames.agentTitle,
      panel.eventNames.agentEnd, panel.eventNames.runEnd]) {
      expect(definition.match(record(name, { runId: 'run-1' })), name).not.toBeNull()
    }
    // Nothing else: the stock names belong to the stock Definition, and claiming one here
    // would draw a second node for a session that carries both spellings.
    for (const name of ['tool-workflow/run-start', 'tool-workflow/agent-start', 'assistant/message', 'plugin:dsh-workflow/progress/summary-final']) {
      expect(definition.match(record(name, { runId: 'run-1' })), name).toBeNull()
    }
    // A record with no run id cannot key a Context, so it is not claimed either.
    expect(definition.match(record(panel.eventNames.runStart, {}))).toBeNull()
    expect(definition.match(record(panel.eventNames.runStart, { runId: 7 }))).toBeNull()
  })

  it('emits a workflow-run node the panel renderer is registered for', () => {
    const node = foldThroughDefinition([
      record(panel.eventNames.runStart, { runId: 'run-1', name: '任务团队 · 1 个任务' }),
      record(panel.eventNames.agentStart, { runId: 'run-1', seq: 1, label: '执行', phase: '任务 1', childId: PLANNER }),
      record(panel.eventNames.agentEnd, { runId: 'run-1', seq: 1, outcome: 'completed' }),
      record(panel.eventNames.runEnd, { runId: 'run-1', stopReason: 'completed' }),
    ])
    expect(node, 'a completed run must publish a node').not.toBeNull()
    // The kind is the stock chat-node kind on purpose: that is the key the renderer is
    // registered under, and the two halves have to meet for anything to be drawn.
    expect(node!['kind']).toBe('workflow-run')
    expect(node!['kind']).toBe(panel.nodeKind)
    expect(node!['target']).toBe('chat')
    expect(node!['visibility']).toBe('visible')
    const data = node!['data'] as Record<string, unknown>
    expect(data['name']).toBe('任务团队 · 1 个任务')
    expect(data['status']).toBe('completed')
    expect(data['phases']).toEqual([
      { key: 'value:4:任务 1', phase: '任务 1', members: [{ seq: 1, label: '执行', childId: PLANNER, status: 'completed' }] },
    ])
  })

  it('names a bridged row with the title its own record carries', () => {
    const node = foldThroughDefinition([
      record(panel.eventNames.runStart, { runId: 'external:c-1', name: '外部子代理' }),
      record(panel.eventNames.agentStart, { runId: 'external:c-1', seq: 1_000_000, label: '外部子代理', phase: '外部子代理', childId: WORKER }),
      record(panel.eventNames.agentTitle, { runId: 'external:c-1', seq: 1_000_000, title: '查天气' }),
    ])
    const data = node!['data'] as Record<string, unknown>
    // The header keeps the bridge's own word for what the card holds; the row carries the
    // task. Both fields travel: the renderer picks, the producer does not rewrite.
    expect(data['name']).toBe('外部子代理')
    expect(data['phases']).toEqual([
      {
        key: 'value:5:外部子代理',
        phase: '外部子代理',
        members: [{ seq: 1_000_000, label: '外部子代理', childId: WORKER, title: '查天气', status: 'running' }],
      },
    ])
  })

  it('leaves a row alone when its title names a seq nobody opened', () => {
    const node = foldThroughDefinition([
      record(panel.eventNames.runStart, { runId: 'run-1', name: '任务团队 · 1 个任务' }),
      record(panel.eventNames.agentStart, { runId: 'run-1', seq: 1, label: '执行', childId: PLANNER }),
      record(panel.eventNames.agentTitle, { runId: 'run-1', seq: 99, title: '查天气' }),
    ])
    const phases = (node!['data'] as Record<string, unknown>)['phases'] as Array<Record<string, unknown>>
    // No invented row, and the existing one gains no title.
    expect(phases).toEqual([
      { key: 'missing', phase: null, members: [{ seq: 1, label: '执行', childId: PLANNER, status: 'running' }] },
    ])
  })

  it('normalizes a title the way the progress page does: one line, capped', () => {
    expect(panel.agentTitle({ title: '  查\n\t天气  ' })).toBe('查 天气')
    expect(panel.agentTitle({ title: '   ' })).toBeUndefined()
    expect(panel.agentTitle({ title: 7 })).toBeUndefined()
    expect(panel.agentTitle({})).toBeUndefined()
    expect(Array.from(panel.agentTitle({ title: '字'.repeat(200) })!)).toHaveLength(96)
  })

  it('renders the emitted node through the panel without inventing a status', () => {
    // End to end over the two halves: fold the records, then draw what came out. This is
    // the assertion the soak saw fail as "no run block at all".
    const node = foldThroughDefinition([
      record(panel.eventNames.runStart, { runId: 'run-1', name: '任务团队 · 1 个任务' }),
      record(panel.eventNames.agentStart, { runId: 'run-1', seq: 1, label: '执行', phase: '任务 1', childId: PLANNER }),
    ])
    expect(node).not.toBeNull()
    const { element } = render(node!['data'] as Record<string, unknown>)
    expect(walk(element).find(entry => entry.props['data-workflow-run'] === true), 'the run section is drawn').toBeDefined()
    const texts = walk(element).map(entry => entry.children.filter(child => typeof child === 'string')).flat()
    expect(texts).toContain('任务团队 · 1 个任务')
    expect(texts).toContain('运行中')
  })

  it('keeps an unphased call out of a group named after the empty string', () => {
    const node = foldThroughDefinition([
      record(panel.eventNames.runStart, { runId: 'run-1', name: '任务团队' }),
      record(panel.eventNames.agentStart, { runId: 'run-1', seq: 1, label: '规划助手', childId: PLANNER }),
      record(panel.eventNames.agentStart, { runId: 'run-1', seq: 2, label: '执行', phase: '', childId: WORKER }),
    ])
    const phases = (node!['data'] as Record<string, unknown>)['phases'] as Array<Record<string, unknown>>
    // An omitted phase is `null` (group `missing`); the empty string stays its own group.
    expect(phases.map(phase => phase['phase'])).toEqual([null, ''])
  })

  it('settles a row by seq and words a rejection as failed', () => {
    const node = foldThroughDefinition([
      record(panel.eventNames.runStart, { runId: 'run-1', name: '任务团队' }),
      record(panel.eventNames.agentStart, { runId: 'run-1', seq: 1, label: '执行', childId: PLANNER }),
      record(panel.eventNames.agentStart, { runId: 'run-1', seq: 2, label: '检查', childId: WORKER }),
      record(panel.eventNames.agentEnd, { runId: 'run-1', seq: 2, outcome: 'failed' }),
      record(panel.eventNames.runEnd, { runId: 'run-1', stopReason: 'error' }),
    ])
    const data = node!['data'] as Record<string, unknown>
    const members = (data['phases'] as Array<{ members: Array<{ seq: number, status: string }> }>).flatMap(phase => phase.members)
    expect(members).toEqual([
      // This row never reported an end, and the run is over. `running` was the old answer,
      // which described a finished run as still working; `error` says nothing about this
      // member in particular, so the honest word is `unknown`.
      expect.objectContaining({ seq: 1, status: 'unknown' }),
      expect.objectContaining({ seq: 2, status: 'failed' }),
    ])
    // `error` is the engine's word; the panel says `failed` (the stock mapping).
    expect(data['status']).toBe('failed')
  })

  it('registers the producer alongside the renderer, and drops both on dispose', () => {
    const registered: Array<Record<string, unknown>> = []
    const disposed: string[] = []
    const slots: Array<{ options: Record<string, unknown> }> = []
    const ctx = {
      slots: {
        inject: (_name: string, fn: () => unknown) => fn(),
        register: (options: Record<string, unknown>) => {
          slots.push({ options })
          return () => { disposed.push('renderer') }
        },
      },
    }
    const conversation = {
      events: {
        register: (definition: Record<string, unknown>) => {
          registered.push(definition)
          return () => { disposed.push('producer') }
        },
      },
    }
    const dispose = panel.mount(ctx, { openSession: () => {} }, { locale: 'zh', t: zh }, conversation)
    expect(typeof dispose).toBe('function')
    expect(registered).toHaveLength(1)
    expect(registered[0]).toBe(panel.definition)
    expect(slots).toHaveLength(1)
    expect(slots[0]!.options['key']).toBe('workflow-run')
    dispose!()
    expect(disposed.sort()).toEqual(['producer', 'renderer'])
  })

  it('still mounts the renderer when the composition has no conversation registry', () => {
    // A workspace without `uiConversation`: the shadow renderer is still worth having (it
    // fixes the openable rows of a stock-produced node), and only the run block is lost.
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
    const dispose = panel.mount(ctx, { openSession: () => {} }, { locale: undefined, t: en }, undefined)
    expect(typeof dispose).toBe('function')
    expect(slots).toHaveLength(1)
  })

  it('keeps the plugin alive when the producer registration is refused', () => {
    const slots: Array<Record<string, unknown>> = []
    const ctx = {
      slots: {
        inject: (_name: string, fn: () => unknown) => fn(),
        register: (options: Record<string, unknown>) => {
          slots.push(options)
          return () => {}
        },
      },
    }
    const warn = console.warn
    const warnings: string[] = []
    console.warn = (message: string) => { warnings.push(String(message)) }
    let dispose: (() => void) | undefined
    try {
      dispose = panel.mount(ctx, { openSession: () => {} }, { locale: 'zh', t: zh }, {
        events: { register: () => { throw new Error('duplicate kind') } },
      })
    } finally {
      console.warn = warn
    }
    // The renderer still landed, so the mount reports success and only the producer warns.
    expect(typeof dispose).toBe('function')
    expect(slots).toHaveLength(1)
    expect(warnings.join('\n')).toContain('chat node producer could not be registered')
  })
})

/**
 * The wiring that makes the producer reach a live composition.
 *
 * The block above drives the Definition in isolation, and the mount tests above drive
 * `mount()` with a conversation face handed in by the test itself. Neither says the
 * *shell* ever hands one over. That is where the defect lived: the panel is mounted from
 * the `uiWorkspace` fiber, the registry arrives on the `uiConversation` fiber, and the two
 * land independently — in the shipped composition the workspace one usually lands first.
 * A panel mounted before the registry existed has no producer for the life of the page,
 * the chat draws no run block, and every test that only drives `mount()` stays green.
 *
 * These drive `apply()` with a context whose `inject` seam runs the callbacks the way
 * Cordis does, so they see what really gets registered.
 */
describe('chat task list: the shell hands the panel its producer', () => {
  /** A `ctx` shaped like the one `apply()` walks: slots, config form, nested inject. */
  function shellContext(options: { workspace?: boolean, conversation?: boolean, failProducer?: boolean } = {}) {
    const slots: Array<{ options: Record<string, unknown>, disposed: boolean }> = []
    const registrations: Array<Record<string, unknown>> = []
    const warned: string[] = []
    /** The disposers each injection handed back, in the order the scopes were entered. */
    const scopeDisposers: Array<{ deps: string[], dispose: () => void }> = []
    const face = {
      subscribe: () => () => {},
      getSnapshot: () => ({ status: 'ready', view: { namespaces: [{ ns: 'dsh-workflow', value: { roles: {} } }] } }),
      ensure: async () => undefined,
    }
    const workspace = { openSession: () => {} }
    const conversation = {
      events: {
        register: (definition: Record<string, unknown>) => {
          if (options.failProducer === true) throw new Error('duplicate kind')
          registrations.push(definition)
          return () => { registrations.splice(registrations.indexOf(definition), 1) }
        },
      },
      views: { register: () => () => {} },
    }
    const sessions = { binding: () => undefined, subagentAddress: () => undefined }
    const ctx = {
      effect: (fn: () => unknown) => {
        const dispose = fn()
        return typeof dispose === 'function' ? dispose : () => {}
      },
      // Cordis' seam: the callback runs only once every requested service is present.
      inject: (deps: string[], callback: (scope: Record<string, unknown>) => unknown) => {
        // The locale fiber is not part of what these tests read, and `apply` remounts the
        // panel from inside it as well; leaving it out keeps one arrival path per test.
        if (deps.includes('locale')) return {}
        const scope: Record<string, unknown> = {}
        if (deps.includes('uiWorkspace') && options.workspace !== false) scope['uiWorkspace'] = workspace
        if (deps.includes('uiConversation') && options.conversation !== false) {
          scope['uiConversation'] = conversation
          scope['sessions'] = sessions
        }
        if (!deps.every(dep => scope[dep] !== undefined)) return {}
        // `apply` opens one nested fiber inside this callback (the tab's optional
        // `conversation` face); it is not what these tests read, so it stays empty.
        const result = callback({ ...scope, inject: () => ({}) })
        const dispose: unknown = result
        if (typeof dispose === 'function') scopeDisposers.push({ deps, dispose: dispose as () => void })
        return result === undefined ? {} : result
      },
      configForms: {
        describe: () => face,
        whileServed: (_ns: string[], fn: () => unknown) => {
          const dispose = fn()
          return typeof dispose === 'function' ? dispose : () => {}
        },
        get: () => ({ mutate: async () => true }),
      },
      slots: {
        inject: (_name: string, fn: () => unknown) => fn(),
        register: (options: Record<string, unknown>) => {
          const entry = { options, disposed: false }
          slots.push(entry)
          return () => { entry.disposed = true }
        },
      },
    }
    const warn = console.warn
    console.warn = (...args: unknown[]) => { warned.push(args.map(String).join(' ')) }
    return {
      ctx,
      slots,
      registrations,
      warned,
      scopeDisposers,
      restore: () => { console.warn = warn },
      liveSlots: () => slots.filter(entry => !entry.disposed),
    }
  }

  /**
   * This bundle's producer registrations of one Definition kind.
   *
   * The registry is shared: the progress tab registers its own `dsh-workflow-progress-run`
   * Definition through the same `events.register`, so a bare count would read the tab's
   * contribution as the panel's.
   */
  function producers(harness: ReturnType<typeof shellContext>, kind: string) {
    return harness.registrations.filter(definition => definition['kind'] === kind)
  }

  /** The live `conversation.chat.node` entry for the run block, if one is mounted. */
  function panelSlot(harness: ReturnType<typeof shellContext>) {
    return harness.liveSlots().find(entry => entry.options['name'] === 'conversation.chat.node'
      && entry.options['key'] === panel.nodeKind)
  }

  it('registers the producer when the conversation face is present', () => {
    const harness = shellContext()
    try {
      bundle.apply(harness.ctx)
      const produced = producers(harness, panel.definitionKind)
      expect(produced, 'the run-block producer reaches the registry').toHaveLength(1)
      expect(produced[0]).toBe(panel.definition)
      expect(panel.definition.kind).toBe(panel.definitionKind)
      // And the renderer is mounted under the kind the producer emits, or the two halves
      // never meet and the chat draws nothing for the run.
      expect(panelSlot(harness), 'the renderer is mounted for the emitted kind').toBeDefined()
      expect(panel.nodeKind).toBe('workflow-run')
    } finally {
      harness.restore()
    }
  })

  it('mounts the renderer without a producer when there is no conversation face', () => {
    // A composition with a workspace but no `uiConversation`: the shadow renderer still
    // earns its place (it fixes the openable rows of a stock-produced node), and the only
    // loss is this plugin's own run block. Nothing throws, nothing is claimed.
    const harness = shellContext({ conversation: false })
    try {
      expect(() => bundle.apply(harness.ctx)).not.toThrow()
      expect(producers(harness, panel.definitionKind)).toHaveLength(0)
      expect(panelSlot(harness), 'the renderer is still mounted').toBeDefined()
    } finally {
      harness.restore()
    }
  })

  it('mounts neither when no workspace ever arrives', () => {
    // The panel is a workspace-fiber registration: without that face there is no session
    // to open a child into, so it stays out and the producer stays out with it.
    const harness = shellContext({ workspace: false })
    try {
      bundle.apply(harness.ctx)
      // The tab does not need a workspace, so it may still register its own Definition;
      // this reads the panel's kind, not the registry count.
      expect(producers(harness, panel.definitionKind)).toHaveLength(0)
      expect(panelSlot(harness)).toBeUndefined()
    } finally {
      harness.restore()
    }
  })

  it('drops the producer when the conversation scope leaves', () => {
    const harness = shellContext()
    try {
      bundle.apply(harness.ctx)
      expect(producers(harness, panel.definitionKind)).toHaveLength(1)
      const scope = harness.scopeDisposers.find(entry => entry.deps.includes('uiConversation'))
      expect(scope, 'the uiConversation scope handed back a disposer').toBeDefined()
      scope!.dispose()
      // The registry the producer was registered into is going away: keeping the
      // registration would leave a disposer belonging to a dead fiber.
      expect(producers(harness, panel.definitionKind)).toHaveLength(0)
    } finally {
      harness.restore()
    }
  })

  it('keeps the plugin alive when the registry refuses the producer', () => {
    // A refusal costs the run block and says so; it must never take the settings page,
    // the renderer or the switches down with it.
    const harness = shellContext({ failProducer: true })
    try {
      expect(() => bundle.apply(harness.ctx)).not.toThrow()
      expect(panelSlot(harness), 'the renderer survives the refusal').toBeDefined()
      expect(harness.warned.join('\n')).toContain('chat node producer could not be registered')
    } finally {
      harness.restore()
    }
  })
})

// ---------------------------------------------------------------------------
// A run that is over must not describe itself as still working.
// ---------------------------------------------------------------------------

describe('the run block words a finished run as finished', () => {
  const member = (seq: number, label: string, status: string) => ({ seq, label, childId: `child-${seq}`, status })

  it('reads an end record without a reason as an end, not as "still running"', () => {
    // The fold recorded only `stopReason`, so an end record that carried none was the same
    // value as "no end record yet": that run kept saying 运行中.
    const data = panel.projectRun({ name: 'r', ended: true, members: [{ seq: 1, label: 'a', childId: 'c1' }] }, undefined) as {
      status: string
      phases: Array<{ members: Array<{ status: string }> }>
    }
    expect(data.status).toBe('interrupted')
    expect(data.phases[0]!.members[0]!.status).toBe('interrupted')
  })

  it('never leaves a member running inside a run that ended', () => {
    // A cancelled run took its children with it, so that word is true of the member too.
    type Projected = { status: string, phases: Array<{ members: Array<{ status: string }> }> }
    const one = (extra: Record<string, unknown>) => panel.projectRun({ name: 'r', ended: true, members: [{ seq: 1, label: 'a', childId: 'c1' }], ...extra }, undefined) as Projected
    expect(one({ stopReason: 'cancelled' }).phases[0]!.members[0]!.status).toBe('cancelled')
    // "completed" says nothing about a member this record never saw settle.
    expect(one({ stopReason: 'completed' }).phases[0]!.members[0]!.status).toBe('unknown')
    // And a run still in flight keeps the honest word.
    const live = panel.projectRun({ name: 'r', members: [{ seq: 1, label: 'a', childId: 'c1' }] }, undefined) as { status: string, phases: Array<{ members: Array<{ status: string }> }> }
    expect(live.status).toBe('running')
    expect(live.phases[0]!.members[0]!.status).toBe('running')
  })

  it('names the finished members of a phase that also has one running', () => {
    // The phase header dropped its finished members whenever any member was still active,
    // so a phase of three read "Running 1" beside its own "3 members" chip.
    const data = panel.projectRun({
      name: 'r',
      members: [
        { seq: 1, label: 'a', childId: 'c1' },
        { seq: 2, label: 'b', childId: 'c2' },
        { seq: 3, label: 'c', childId: 'c3' },
      ],
    }, undefined)
    const done = {
      ...data,
      phases: [{ key: 'p', phase: null, members: [member(1, 'a', 'completed'), member(2, 'b', 'completed'), member(3, 'c', 'running')] }],
    }
    const phase = done.phases[0]!
    expect(panel.phaseSummary(phase.members, zh)).toBe('已完成 2 · 运行中 1')
    const rendered = render(done)
    const summary = walk(rendered.element).find(node => node.props['data-phase-status-text'] !== undefined)
    expect(summary?.children?.[0]).toBe('已完成 2 · 运行中 1')
  })
})
