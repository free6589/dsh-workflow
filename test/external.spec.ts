/**
 * The foreign-child bridge (`src/external.ts`): pure rules, then the wiring on real sessions.
 *
 * Requirement (progress-page rework §3): a child another entrance opened — the `subagent`
 * tool, an agent team, a skill's headless run — must show up on the progress page with the
 * pictures it rendered, while a conversation that had no such child keeps the page it had.
 *
 * The test stays inside this repository's boundary: real `Session`, real
 * `appendPluginRecord`, real `foldProgressRuns`; the host's `session/event` feed is emitted
 * by hand (its dispatch belongs to DSH, not to this plugin), and no model or network is
 * involved.
 */
import{ Session, SESSION_FORMAT_VERSION, appendPluginRecord, pluginRecordOf } from '@deepseek-ai/dsh-session'
import{ describe, expect, it } from 'vitest'
import {
  EXTERNAL_SEQ_BASE,
  EXTERNAL_SESSION_LIMIT,
  externalCatalogTitleOf,
  externalImagesOf,
  externalImageRefOf,
  externalParentOf,
  externalRunId,
  externalTaskTitleOf,
  EXTERNAL_CHILD_LIMIT,
  externalStopReason,
  externalTurnOutcome,
  installExternalBridge,
  isExternalRunId,
  nextExternalSeq,
} from '../src/external.js'
import {
  PROGRESS_AGENT_END,
  PROGRESS_AGENT_IMAGE,
  PROGRESS_VIOLATION,
  PROGRESS_AGENT_START,
  PROGRESS_AGENT_TITLE,
  PROGRESS_RUN_END,
  PROGRESS_RUN_START,
  hasPendingEngineSpawn,
  releasePendingEngineSpawn,
  rememberOwnedChild,
  rememberPendingEngineSpawn,
} from '../src/records.js'
import { setMode } from '../src/mode.js'
import { foldProgressRuns } from '../src/progress-tab.js'

/** The header of one subagent child, in the shape the harness writes it. */
function childHeader(id: string, parentId: string) {
  return {
    version: SESSION_FORMAT_VERSION,
    id: id as never,
    createdAt: 0,
    isSeeded: false,
    origin: 'subagent' as const,
    parentSession: parentId as never,
    delegationDepth: 1,
  }
}

/** Every plugin record one session log carries, in log order. */
function recordsOf(session: Session) {
  const out: Array<{ type: string, data: Record<string, unknown> }> = []
  for (const event of session.ownEvents()) {
    const record = pluginRecordOf(event)
    if (record !== undefined) out.push({ type: record.type, data: record.data as Record<string, unknown> })
  }
  return out
}

/**
 * A host whose `on` and `get('sessions')` are the two seams the bridge uses.
 *
 * `record` writes a progress record into a session the way the recorder does and then
 * relays it on the event feed, because a real `appendPluginRecord` publishes: the bridge
 * learns a conversation's open runs from the same feed it translates children from, and a
 * test that skipped the relay would be testing a bridge nobody runs.
 */
function fakeHost() {
  const listeners = new Map<string, Array<(...args: unknown[]) => void>>()
  const sessions = new Map<string, Session>()
  /** How many of each session's own records have already been published on the feed. */
  const published = new Map<string, number>()
  let publishing = false
  const ctx = {
    on(event: string, handler: (...args: unknown[]) => void) {
      const list = listeners.get(event) ?? []
      list.push(handler)
      listeners.set(event, list)
      return () => {
        const at = list.indexOf(handler)
        if (at !== -1) list.splice(at, 1)
      }
    },
    get(name: string) {
      if (name !== 'sessions') return undefined
      return{ get: (id: string) => sessions.get(id) }
    },
  }
  const emit = (event: string, ...args: unknown[]) => {
    for (const handler of Array.from(listeners.get(event) ?? [])) handler(...args)
  }
  /**
   * Publish every record appended since the last pass, the way the real host does.
   *
   * A real `appendPluginRecord` reaches `session/event` like any other append, so the
   * bridge sees its own `agent-start` row go by and claims that child id. A fake feed
   * that only relayed hand-written records hid exactly that feedback: the in-memory
   * `claimed` set stayed clean, the bridge kept translating a child it had already
   * claimed, and the real machine dropped the title, the pictures and the real
   * outcome of every translated child while these tests stayed green.
   */
  const publish = () => {
    if (publishing) return
    publishing = true
    try {
      let appended = true
      while (appended) {
        appended = false
        for (const [id, session] of sessions) {
          const records = session.ownEvents().map((event) => pluginRecordOf(event)).filter((record) => record !== undefined)
          const seen = published.get(id) ?? 0
          for (let at = seen; at < records.length; at += 1) {
            published.set(id, at + 1)
            const record = records[at]
            if (record === undefined) continue
            emit('session/event', session, { type: record.type, data: record.data })
            appended = true
          }
        }
      }
    } finally {
      publishing = false
    }
  }
  return {
    ctx,
    sessions,
    emit: (event: string, ...args: unknown[]) => {
      emit(event, ...args)
      publish()
    },
    publish,
    /** Append a progress record to a session and relay it, as a real append would. */
    record(session: Session, type: string, data: Record<string, unknown>) {
      appendPluginRecord(session, type as never, data as never)
      publish()
    },
    listenerCount(event: string) {
      return (listeners.get(event) ?? []).length
    },
  }
}

describe('foreign-child bridge: pure rules', () => {
  it('recognises only a subagent child with a parent, and never guesses one', () => {
    expect(externalParentOf(childHeader('c1', 'p1'))).toBe('p1')
    expect(externalParentOf({ origin: 'subagent' })).toBeUndefined()
    expect(externalParentOf({ origin: 'subagent', parentSession: '  ' })).toBeUndefined()
    expect(externalParentOf({ parentSession: 'p1' })).toBeUndefined()
    expect(externalParentOf(undefined)).toBeUndefined()
    expect(externalParentOf(null)).toBeUndefined()
  })

  it('names a standalone run by its child, and recognises its own runs', () => {
    expect(externalRunId('kid')).toBe('external:kid')
    expect(isExternalRunId(externalRunId('kid'))).toBe(true)
    expect(isExternalRunId('run-live')).toBe(false)
  })

  it('reads one image reference in both spellings and drops anything half-written', () => {
    const camel = { attachmentId: 'a1', mediaType: 'image/png', bytes: 20, width: 4, height: 5, name: 'x.png' }
    expect(externalImageRefOf(camel)).toEqual(camel)
    expect(externalImageRefOf({ attachment_id: 'a1', media_type: 'image/gif', bytes: 9, width: 1, height: 1 }))
      .toEqual({ attachmentId: 'a1', mediaType: 'image/gif', bytes: 9, width: 1, height: 1 })
    expect(externalImageRefOf({ ...camel, mediaType: 'image/svg+xml' })).toBeUndefined()
    expect(externalImageRefOf({ ...camel, width: 0 })).toBeUndefined()
    expect(externalImageRefOf({ ...camel, attachmentId: '  ' })).toBeUndefined()
    expect(externalImageRefOf({ ...camel, bytes: undefined })).toBeUndefined()
    expect(externalImageRefOf(null)).toBeUndefined()
  })

  it('collects pictures from tool meta, a message and a user block, deduplicated and bounded', () => {
    const meta = { meta: { images:[{ attachment_id: 'a1', media_type: 'image/png', bytes: 3, width: 1, height: 1 }] } }
    const message = {
      message: {
        content: [
         { type: 'text', text: 'done' },
         { type: 'image', attachment: { attachmentId: 'a2', mediaType: 'image/jpeg', bytes: 4, width: 2, height: 2 } },
        ],
      },
    }
    expect(externalImagesOf({ ...meta, ...message }).map((image) => image.attachmentId)).toEqual(['a1', 'a2'])
    // `/edit_image` writes its result as a user message: the blocks sit at the top level.
    const userBlock = { content:[{ type: 'image', attachment: { attachmentId: 'a3', mediaType: 'image/webp', bytes: 5, width: 3, height: 3 } }] }
    expect(externalImagesOf(userBlock).map((image) => image.attachmentId)).toEqual(['a3'])
    // One attachment reported by two carriers is one picture.
    const both = {
      meta: { images:[{ attachment_id: 'a2', media_type: 'image/jpeg', bytes: 4, width: 2, height: 2 }] },
      ...message,
    }
    expect(externalImagesOf(both).map((image) => image.attachmentId)).toEqual(['a2'])
    const many = {
      meta: {
        images: Array.from({ length: 9 }, (_, index) => ({
          attachment_id: `b${index}`, media_type: 'image/png', bytes: 1, width: 1, height: 1,
        })),
      },
    }
    expect(externalImagesOf(many)).toHaveLength(6)
    expect(externalImagesOf({ meta: { images: 'nope' } })).toEqual([])
    expect(externalImagesOf({})).toEqual([])
  })


  it('extracts one useful task-title line, strips markdown, redacts secrets and ignores code fences', () => {
    expect(externalTaskTitleOf({
      role: 'user',
      content: [{ type: 'text', text: '# 修复登录接口 token=supersecret123\n第二行不进入标题' }],
    })).toBe('修复登录接口 token=[REDACTED]')
    expect(externalTaskTitleOf({ content: [{ type: 'image' }] })).toBeUndefined()
    expect(externalTaskTitleOf({ content: [{ type: 'text', text: '\n```sh\necho secret\n```' }] })).toBeUndefined()
  })

  it('skips the delegation envelope and titles the row with the real task line', () => {
    expect(externalTaskTitleOf({
      role: 'user',
      content: [
        { type: 'text', text: 'Agent lead sent a message: ' },
        { type: 'text', text: '你负责 tv-kit 服务端管理页这条线。这一轮做第四张卡片\n第二行不进入标题' },
        { type: 'text', text: 'Your final answer is delivered automatically if your parent is still online.' },
      ],
    })).toBe('你负责 tv-kit 服务端管理页这条线。这一轮做第四张卡片')
  })

  it('reads the catalog label as the row title, and refuses an empty one', () => {
    expect(externalCatalogTitleOf({ childId: 'c1', label: '手机端缓存下载路修一个真bug' }))
      .toBe('手机端缓存下载路修一个真bug')
    expect(externalCatalogTitleOf({ childId: 'c1', label: '  ' })).toBeUndefined()
    expect(externalCatalogTitleOf({ childId: 'c1' })).toBeUndefined()
    expect(externalCatalogTitleOf(null)).toBeUndefined()
  })

  it('maps every turn-end reason this build knows, and never invents one', () => {
    expect(externalTurnOutcome({ reason: { kind: 'completed' } })).toBe('completed')
    expect(externalTurnOutcome({ reason: { kind: 'aborted' } })).toBe('cancelled')
    expect(externalTurnOutcome({ reason: { kind: 'blocked' } })).toBe('failed')
    expect(externalTurnOutcome({ reason: { kind: 'error' } })).toBe('failed')
    expect(externalTurnOutcome({ reason: { kind: 'interrupted' } })).toBe('failed')
    expect(externalTurnOutcome({ reason: { kind: 'max-tokens' } })).toBe('failed')
    expect(externalTurnOutcome({ reason: { kind: 'forked' } })).toBeUndefined()
    expect(externalTurnOutcome({})).toBeUndefined()
    expect(externalTurnOutcome(null)).toBeUndefined()
    expect(externalStopReason('completed')).toBe('completed')
    expect(externalStopReason('cancelled')).toBe('cancelled')
    expect(externalStopReason('failed')).toBe('error')
  })

  it('allocates a member seq above the engine range and above anything already written', () => {
    expect(nextExternalSeq(0)).toBe(EXTERNAL_SEQ_BASE)
    expect(nextExternalSeq(3)).toBe(EXTERNAL_SEQ_BASE)
    expect(nextExternalSeq(EXTERNAL_SEQ_BASE + 4)).toBe(EXTERNAL_SEQ_BASE + 5)
    expect(nextExternalSeq(Number.NaN)).toBe(EXTERNAL_SEQ_BASE)
  })
})

describe('foreign-child bridge: one live conversation', () => {
  const LABEL = '外部子代理'

  function setUp() {
    const host = fakeHost()
    const parent = Session.create('parent-1' as never)
    host.sessions.set('parent-1', parent)
    const stop = installExternalBridge({ ctx: host.ctx, logger: { warn: () => {} }, label: () => LABEL })
    return{ host, parent, stop }
  }

  function child(host: ReturnType<typeof fakeHost>, id: string, parentId = 'parent-1') {
    const session = Session.create(id as never, [], childHeader(id, parentId) as never)
    host.sessions.set(id, session)
    return session
  }

  it('joins the run the reader is looking at instead of displacing it', () => {
    const{ host, parent } = setUp()
    host.record(parent, PROGRESS_RUN_START, { runId: 'run-live', name: '任务团队' })
    const kid = child(host, 'child-join')
    host.emit('session/event', kid, { type: 'turn/start', data: { turn: 1 } })
    host.emit('session/event', kid, {
      type: 'tool/result',
      data: {
        turn: 1, step: 1,
        meta: { images:[{ attachment_id: 'att-1', media_type: 'image/png', bytes: 9, width: 3, height: 3, name: 'shot.png' }] },
      },
    })
    host.emit('session/event', kid, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } })

    const records = recordsOf(parent)
    // No second run node: the child is one more row on the run the reader is looking at.
    expect(records.filter((record) => record.type === PROGRESS_RUN_START)).toHaveLength(1)
    const start = records.find((record) => record.type === PROGRESS_AGENT_START)
    expect(start?.data).toMatchObject({ runId: 'run-live', label: LABEL, phase: LABEL, childId: 'child-join' })
    expect(Number(start?.data['seq'])).toBeGreaterThanOrEqual(EXTERNAL_SEQ_BASE)
    const image = records.find((record) => record.type === PROGRESS_AGENT_IMAGE)
    expect(image?.data['images']).toEqual([
     { attachmentId: 'att-1', mediaType: 'image/png', bytes: 9, width: 3, height: 3, name: 'shot.png' },
    ])
    // A joined run belongs to the workflow: this layer must not close it.
    expect(records.some((record) => record.type === PROGRESS_RUN_END)).toBe(false)
  })

  it('opens a standalone run when the conversation has none open, and closes it with the turn', () => {
    const{ host, parent } = setUp()
    const kid = child(host, 'child-alone')
    host.emit('session/event', kid, { type: 'turn/start', data: { turn: 1 } })
    host.emit('session/event', kid, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } })

    const records = recordsOf(parent)
    expect(records[0]).toEqual({ type: PROGRESS_RUN_START, data: { runId: externalRunId('child-alone'), name: LABEL } })
    const runEnd = records.find((record) => record.type === PROGRESS_RUN_END)
    expect(runEnd?.data['stopReason']).toBe('completed')

    const [run] = foldProgressRuns(records.map((record, index) => ({  ...record, seq: index, time: 1_000 + index })))
    expect(run?.runId).toBe(externalRunId('child-alone'))
    expect(run?.stopReason).toBe('completed')
    expect(run?.members).toHaveLength(1)
    expect(run?.members[0]).toMatchObject({ label: LABEL, childId: 'child-alone', outcome: 'completed' })
  })


  it('records the first user task line as a bounded, redacted row title', () => {
    const { host, parent } = setUp()
    const kid = child(host, 'child-titled')
    host.emit('session/event', kid, { type: 'turn/start', data: { turn: 1 } })
    host.emit('session/event', kid, {
      type: 'user/message',
      data: { role: 'user', content: [{ type: 'text', text: '修复登录接口 token=supersecret123\n不要把第二行复制到进度页' }] },
    })
    host.emit('session/event', kid, {
      type: 'user/message',
      data: { role: 'user', content: [{ type: 'text', text: '后续消息不得覆盖原始任务标题' }] },
    })
    host.emit('session/event', kid, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } })

    const records = recordsOf(parent)
    const titles = records.filter((record) => record.type === PROGRESS_AGENT_TITLE)
    expect(titles).toHaveLength(1)
    expect(titles[0]?.data).toMatchObject({
      runId: externalRunId('child-titled'),
      title: '修复登录接口 token=[REDACTED]',
    })
    expect(JSON.stringify(records)).not.toContain('supersecret123')
    const [run] = foldProgressRuns(records.map((record, index) => ({ ...record, seq: index, time: 1_000 + index })))
    expect(run?.members[0]?.title).toBe('修复登录接口 token=[REDACTED]')
  })

  it('keeps a live parent run when other conversations rotate through the bounded state cache', () => {
    const { host, parent } = setUp()
    host.record(parent, PROGRESS_RUN_START, { runId: 'run-live-cache', name: '任务团队' })

    // Sixty-four closed conversations are enough to pressure the bounded cache.
    // None should displace the still-open run belonging to parent-1.
    for (let index = 0; index < EXTERNAL_SESSION_LIMIT; index += 1) {
      const otherId = `other-parent-${index}`
      const other = Session.create(otherId as never)
      host.sessions.set(otherId, other)
      const runId = `other-run-${index}`
      host.record(other, PROGRESS_RUN_START, { runId, name: 'Other workflow' })
      host.record(other, PROGRESS_RUN_END, { runId, stopReason: 'completed' })
    }

    const kid = child(host, 'child-after-session-cache-eviction')
    host.emit('session/event', kid, { type: 'turn/start', data: { turn: 1 } })

    const start = recordsOf(parent).find((record) =>
      record.type === PROGRESS_AGENT_START && record.data['childId'] === 'child-after-session-cache-eviction')
    expect(start?.data['runId']).toBe('run-live-cache')
    expect(recordsOf(parent).filter((record) => record.type === PROGRESS_RUN_START)).toHaveLength(1)
  })

  it('gives a second foreign child its own run instead of folding it into the first', () => {
    const{ host, parent } = setUp()
    const first = child(host, 'child-a')
    host.emit('session/event', first, { type: 'turn/start', data: { turn: 1 } })
    const second = child(host, 'child-b')
    host.emit('session/event', second, { type: 'turn/start', data: { turn: 1 } })
    const starts = recordsOf(parent).filter((record) => record.type === PROGRESS_RUN_START)
    expect(starts.map((record) => record.data['runId'])).toEqual([externalRunId('child-a'), externalRunId('child-b')])
  })

  it('keeps active child rows tracked at the limit and only admits an overflow child after a slot frees', () => {
    const { host, parent } = setUp()
    const first = child(host, 'child-active-first')
    host.emit('session/event', first, { type: 'turn/start', data: { turn: 1 } })
    for (let index = 0; index < EXTERNAL_CHILD_LIMIT; index += 1) {
      const kid = child(host, `child-active-${index}`)
      host.emit('session/event', kid, { type: 'turn/start', data: { turn: 1 } })
    }
    const overflow = child(host, 'child-active-overflow')
    host.emit('session/event', overflow, { type: 'turn/start', data: { turn: 1 } })

    host.emit('session/event', first, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } })
    // The overflow child's later event may now be admitted, but the first child
    // must not be resurrected as a second row when its settlement arrives.
    host.emit('session/event', overflow, { type: 'assistant/message', data: { content: [{ type: 'text', text: 'done' }] } })

    const records = recordsOf(parent)
    const firstStarts = records.filter((record) =>
      record.type === PROGRESS_AGENT_START && record.data['childId'] === 'child-active-first')
    const firstEnds = records.filter((record) =>
      record.type === PROGRESS_AGENT_END && record.data['runId'] === externalRunId('child-active-first'))
    const overflowStarts = records.filter((record) =>
      record.type === PROGRESS_AGENT_START && record.data['childId'] === 'child-active-overflow')
    expect(firstStarts).toHaveLength(1)
    expect(firstEnds).toHaveLength(1)
    expect(overflowStarts).toHaveLength(1)
  })

  it('carries the pictures into the folded row the page draws', () => {
    const{ host, parent } = setUp()
    const kid = child(host, 'child-image')
    host.emit('session/event', kid, { type: 'turn/start', data: { turn: 1 } })
    host.emit('session/event', kid, {
      type: 'user/message',
      data: {
        role: 'user',
        content:[{ type: 'image', attachment: { attachmentId: 'att-9', mediaType: 'image/webp', bytes: 8, width: 4, height: 2 } }],
      },
    })
    host.emit('session/event', kid, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } })
    const [run] = foldProgressRuns(recordsOf(parent).map((record, index) => ({  ...record, seq: index, time: 1 })))
    expect(run?.members[0]?.images).toEqual([
     { attachmentId: 'att-9', mediaType: 'image/webp', bytes: 8, width: 4, height: 2 },
    ])
  })

  it('skips a child this plugin opened itself, by either witness', () => {
    // The registry the recorder fills.
    rememberOwnedChild('child-owned')
    const owned = setUp()
    const kid = child(owned.host, 'child-owned')
    owned.host.emit('session/event', kid, { type: 'turn/start', data: { turn: 1 } })
    owned.host.emit('session/event', kid, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } })
    expect(recordsOf(owned.parent)).toEqual([])

    // The engine row seen on the feed before the child's first event.
    const seen = setUp()
    seen.host.record(seen.parent, PROGRESS_RUN_START, { runId: 'run-x', name: '任务团队' })
    seen.host.record(seen.parent, PROGRESS_AGENT_START, { runId: 'run-x', seq: 1, label: '执行', childId: 'child-seen' })
    const kid2 = child(seen.host, 'child-seen')
    seen.host.emit('session/event', kid2, { type: 'turn/start', data: { turn: 1 } })
    // Only the recorder's own two rows exist: the bridge wrote nothing for this child.
    expect(recordsOf(seen.parent).filter((record) => record.type === PROGRESS_AGENT_START)).toHaveLength(1)
  })

  it('titles the row from the parent catalog even when the child message is envelope-only', () => {
    const { host, parent } = setUp()
    const kid = child(host, 'child-catalog-only')
    // The parent records the catalog while spawning; the child's task message
    // carries nothing but delegation envelope around the same task.
    host.emit('session/event', parent, {
      type: 'subagent/catalog',
      data: { version: 3, childId: 'child-catalog-only', mode: 'continuable', label: '做栏目录制管理页' },
    })
    host.emit('session/event', kid, { type: 'turn/start', data: { turn: 1 } })
    host.emit('session/event', kid, {
      type: 'user/message',
      data: {
        role: 'user',
        content: [
          { type: 'text', text: 'Agent lead sent a message: ' },
          { type: 'text', text: '做栏目录制管理页——12 个央视栏目的状态页' },
        ],
      },
    })
    host.emit('session/event', kid, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } })

    const records = recordsOf(parent)
    const titles = records.filter((record) => record.type === PROGRESS_AGENT_TITLE)
    expect(titles).toHaveLength(1)
    expect(titles[0]?.data).toMatchObject({ runId: externalRunId('child-catalog-only'), title: '做栏目录制管理页' })
  })

  it('keeps translating a child whose own row has already claimed it (real feed order)', async () => {
    // The exact order one real machine run produced (2026-12-13, session-2562563f):
    // the child's turn/start opens the row, the host publishes that `agent-start`
    // back on the feed (which claims the child id), and only then do the parent's
    // catalog and the child's own message arrive. Claiming is what a row does to its
    // own child, so it must not stop the bridge from naming, picturing or settling it.
    const { host, parent } = setUp()
    const kid = child(host, 'child-real-order')
    host.emit('session/event', kid, { type: 'turn/start', data: { turn: 1 } })
    host.emit('session/event', parent, {
      type: 'subagent/catalog',
      data: { version: 3, childId: 'child-real-order', mode: 'continuable', label: '查天气' },
    })
    host.emit('session/event', kid, {
      type: 'user/message',
      data: {
        role: 'user',
        content: [
          { type: 'text', text: 'Agent lead sent a message: ' },
          { type: 'text', text: '查一下新加坡今天的天气，用一句话回答' },
          { type: 'text', text: 'Your final answer is delivered automatically if your parent is still online.' },
        ],
      },
    })
    host.emit('session/event', kid, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } })
    // The catalog names the row from inside the parent's own publication, so it is
    // written on a microtask, after that publication closes.
    await Promise.resolve()

    const records = recordsOf(parent)
    const titles = records.filter((record) => record.type === PROGRESS_AGENT_TITLE)
    expect(titles).toHaveLength(1)
    expect(titles[0]?.data).toMatchObject({ runId: externalRunId('child-real-order'), title: '查天气' })
    // The row must settle from the child's own `turn/end`, not from its disposal —
    // a disposal-settled row reports `failed` no matter how the work really ended.
    const ends = records.filter((record) => record.type === PROGRESS_AGENT_END)
    expect(ends).toHaveLength(1)
    expect(ends[0]?.data).toMatchObject({ outcome: 'completed' })
  })

  it('lets a queued catalog title win over a message that arrives in the same tick', async () => {
    const { host, parent } = setUp()
    const kid = child(host, 'child-same-tick')
    host.emit('session/event', kid, { type: 'turn/start', data: { turn: 1 } })
    host.emit('session/event', parent, {
      type: 'subagent/catalog',
      data: { version: 3, childId: 'child-same-tick', mode: 'continuable', label: '查天气' },
    })
    // The task message is translated synchronously; it must not steal the name the
    // catalog already queued, even though its own write happens on a later tick.
    host.emit('session/event', kid, {
      type: 'user/message',
      data: { role: 'user', content: [{ type: 'text', text: '查一下新加坡今天的天气' }] },
    })
    await Promise.resolve()

    const titles = recordsOf(parent).filter((record) => record.type === PROGRESS_AGENT_TITLE)
    expect(titles).toHaveLength(1)
    expect(titles[0]?.data).toMatchObject({ title: '查天气' })
  })

  it('writes one row per engine child even when its first event beats every claim (panel-fixes-37 race)', () => {
    const raced = setUp()
    // The run the reader is watching, as the ffba6eca sample had it open.
    raced.host.record(raced.parent, PROGRESS_RUN_START,{  runId: 'run-37', name: '任务团队' })
    // The twin engine starts spawning under this parent: the window opens before the child exists.
    rememberPendingEngineSpawn('parent-1')
    expect(hasPendingEngineSpawn('parent-1')).toBe(true)
    const kid = child(raced.host, 'af937915-253b-43d0-b135-38f9bafaab51')
    // The child's first event arrives while the activation is still in flight — the race the
    // sample logged: the bridge used to answer it with a 外部子代理 row of its own.
    raced.host.emit('session/event', kid,{  type: 'turn/start', data:{  turn: 1 } })
    // The receipt names the child: the engine claims it and the window closes.
    rememberOwnedChild('af937915-253b-43d0-b135-38f9bafaab51')
    releasePendingEngineSpawn('parent-1')
    expect(hasPendingEngineSpawn('parent-1')).toBe(false)
    // The child keeps talking, then the engine's own row lands with the real label.
    raced.host.emit('session/event', kid,{  type: 'turn/end', data:{  turn: 1, reason:{  kind: 'completed' } } })
    raced.host.record(raced.parent, PROGRESS_AGENT_START, {
      runId: 'run-37', seq: 1, label: '执行', childId: 'af937915-253b-43d0-b135-38f9bafaab51',
    })
    const starts = recordsOf(raced.parent).filter((record) => record.type === PROGRESS_AGENT_START)
    expect(starts).toHaveLength(1)
    expect(starts[0]?.data).toMatchObject({ runId: 'run-37', seq: 1, label: '执行', childId: 'af937915-253b-43d0-b135-38f9bafaab51' })
    // No settle of the bridge's own may exist either: the race wrote its failed 外部子代理 end.
    expect(recordsOf(raced.parent).some((record) => record.type === 'plugin:dsh-workflow/progress/agent-end')).toBe(false)
  })

  it('replays a truly foreign child whose whole turn ends during an engine spawn window', () => {
    const mixed = setUp()
    rememberPendingEngineSpawn('parent-1')
    const foreign = child(mixed.host, 'child-inside-window')
    mixed.host.emit('session/event', foreign, { type: 'turn/start', data: { turn: 1 } })
    mixed.host.emit('session/event', foreign, {
      type: 'user/message',
      data: { role: 'user', content: [{ type: 'text', text: '修复子代理标题丢失' }] },
    })
    mixed.host.emit('session/event', foreign, {
      type: 'tool/result',
      data: {
        meta: {
          images: [{ attachment_id: 'inside-window', media_type: 'image/png', bytes: 4, width: 2, height: 2 }],
        },
      },
    })
    mixed.host.emit('session/event', foreign, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } })

    expect(recordsOf(mixed.parent).filter((record) => record.type === PROGRESS_AGENT_START)).toHaveLength(0)
    releasePendingEngineSpawn('parent-1')

    const records = recordsOf(mixed.parent)
    const start = records.find((record) => record.type === PROGRESS_AGENT_START)
    expect(start?.data).toMatchObject({ childId: 'child-inside-window', label: LABEL })
    expect(records.filter((record) => record.type === PROGRESS_AGENT_IMAGE)).toHaveLength(1)
    expect(records.find((record) => record.type === PROGRESS_AGENT_TITLE)?.data).toMatchObject({
      title: '修复子代理标题丢失',
    })
    const end = records.find((record) => record.type === 'plugin:dsh-workflow/progress/agent-end')
    expect(end?.data).toMatchObject({ outcome: 'completed' })
  })

  it('still writes a truly foreign child that spoke during an engine spawn window', () => {
    const mixed = setUp()
    rememberPendingEngineSpawn('parent-1')
    // A tool-spawned child, not the engine's: it first speaks inside the window.
    const foreign = child(mixed.host, 'child-tool')
    mixed.host.emit('session/event', foreign,{  type: 'turn/start', data:{  turn: 1 } })
    releasePendingEngineSpawn('parent-1')
    // The window is closed; the child's next event opens its row and the turn settles it.
    mixed.host.emit('session/event', foreign, {
      type: 'user/message',
      data:{  role: 'user', content:[{ type: 'text', text: '继续' }] },
    })
    mixed.host.emit('session/event', foreign,{  type: 'turn/end', data:{  turn: 1, reason:{  kind: 'completed' } } })
    const starts = recordsOf(mixed.parent).filter((record) => record.type === PROGRESS_AGENT_START)
    expect(starts).toHaveLength(1)
    expect(starts[0]?.data).toMatchObject({ childId: 'child-tool', label: LABEL })
    const ends = recordsOf(mixed.parent).filter((record) => record.type === 'plugin:dsh-workflow/progress/agent-end')
    expect(ends[0]?.data['outcome']).toBe('completed')
  })

  it('ignores a top-level session, and a child whose parent cannot be reached', () => {
    const{ host, parent } = setUp()
    const top = Session.create('top-level' as never)
    host.sessions.set('top-level', top)
    host.emit('session/event', top, { type: 'turn/start', data: { turn: 1 } })
    expect(recordsOf(top)).toEqual([])
    expect(recordsOf(parent)).toEqual([])
    // A child whose parent is not live has nowhere to write: appending needs a real session.
    const orphan = Session.create('child-orphan' as never, [], childHeader('child-orphan', 'missing-parent') as never)
    host.sessions.set('child-orphan', orphan)
    host.emit('session/event', orphan, { type: 'turn/start', data: { turn: 1 } })
    expect(recordsOf(orphan)).toEqual([])
  })

  it('settles a row honestly when the child disappears mid-turn', () => {
    const{ host, parent } = setUp()
    const kid = child(host, 'child-gone')
    host.emit('session/event', kid, { type: 'turn/start', data: { turn: 1 } })
    host.emit('session/disposed', kid)
    const records = recordsOf(parent)
    const end = records.find((record) => record.type === 'plugin:dsh-workflow/progress/agent-end')
    expect(end?.data['outcome']).toBe('failed')
    expect(records.find((record) => record.type === PROGRESS_RUN_END)?.data['stopReason']).toBe('error')
    expect(records.some((record) => record.type === PROGRESS_AGENT_IMAGE)).toBe(false)
  })

  it('records a house-rule violation for a bare child when the switch is on, and nothing when off or joined', () => { 
    const on = setUp()
    const record = { v: 1 as const, enabled: true, turn: 1, setBy: 'test' }
    expect(setMode(on.parent, record).ok).toBe(true)
    const kid = child(on.host, 'child-rule')
    const turnStart = { type: 'turn/start', data: { turn: 1 } }
    on.host.emit('session/event', kid, turnStart)
    const records = recordsOf(on.parent)
    const violation = records.find((entry) => entry.type === PROGRESS_VIOLATION)
    const expected = { runId: externalRunId('child-rule'), childId: 'child-rule', label: LABEL }
    expect(violation?.data).toEqual(expected)
    const mapped = records.map(function (entry, index) { return Object.assign({}, entry, { seq: index, time: 1_000 + index }) })
    const [run] = foldProgressRuns(mapped)
    const first = { childId: 'child-rule', label: LABEL }
    expect(run?.violations?.[0]).toMatchObject(first)

    const off = setUp()
    const kid2 = child(off.host, 'child-off')
    off.host.emit('session/event', kid2, turnStart)
    expect(recordsOf(off.parent).some((entry) => entry.type === PROGRESS_VIOLATION)).toBe(false)

    const joined = setUp()
    const started = { runId: 'run-live', name: '任务团队' }
    joined.host.record(joined.parent, PROGRESS_RUN_START, started)
    const kid3 = child(joined.host, 'child-joined')
    joined.host.emit('session/event', kid3, turnStart)
    expect(recordsOf(joined.parent).some((entry) => entry.type === PROGRESS_VIOLATION)).toBe(false)
  })

  it('writes nothing at all for a conversation with no foreign activity', () => {
    const{ parent } = setUp()
    expect(recordsOf(parent)).toEqual([])
    expect(foldProgressRuns([])).toEqual([])
  })

  it('drops both listeners and all tracking state on dispose', () => {
    const{ host, stop } = setUp()
    expect(host.listenerCount('session/event')).toBe(1)
    expect(host.listenerCount('session/disposed')).toBe(1)
    stop()
    expect(host.listenerCount('session/event')).toBe(0)
    expect(host.listenerCount('session/disposed')).toBe(0)
    // A post-dispose event reaches nobody and writes nothing.
    const kid = child(host, 'child-after')
    host.emit('session/event', kid, { type: 'turn/start', data: { turn: 1 } })
    expect(recordsOf(kid)).toEqual([])
  })
})
