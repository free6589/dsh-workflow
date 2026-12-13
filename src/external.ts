/**
 * The foreign-child bridge: other entrances' subagents, translated into progress rows.
 *
 * The progress page reads one thing only — the `plugin:dsh-workflow/progress/*` records
 * this plugin's recorder writes (`src/records.ts`). A child the engine opened is paired
 * with `agent-start`/`agent-end` by the engine's own events, so the page draws it. A child
 * opened by another entrance has none of that: the `subagent` tool, an agent team, a
 * skill's headless run — each keeps its whole life in its own session log, and the parent
 * conversation gains not one progress record. On screen that is "work is running, the page
 * is empty", and "the child rendered pictures the page never shows".
 *
 * This layer pays that debt from the outside, with three rules:
 *
 * - **Only a child, and only a foreign one.** A session is translated when the harness
 *   itself classifies it as a subagent child (`header.origin === 'subagent'`) *and* names
 *   its parent (`header.parentSession`). A child this plugin's engine opened is skipped:
 *   `records.ts` claims every child id it writes a row for ({@link isOwnedChild}), and this
 *   layer also claims a child id the moment it sees that row go by, so one call can never
 *   be two rows. A claim lands after the engine's row, though, and a child's first event
 *   can beat that row: while the engine's spawn seam has an activation in flight for the
 *   parent (`hasPendingEngineSpawn`), this layer holds an unknown child's row instead of
 *   racing the claim — the race that wrote one 外部子代理 row beside every engine row in
 *   the panel-fixes-37 sample.
 * - **Join the run the reader is looking at, or open one.** When the parent has a workflow
 *   run still open, the child becomes one more row inside it (its own phase, so the page
 *   draws it as a card of its own) instead of displacing it — the page shows one run at a
 *   time. With nothing open, the child gets a standalone `external:<childId>` run, which
 *   this layer closes when the child's turn ends.
 * - **Nothing is rewritten, nothing is replayed.** The bridge writes only while an event
 *   arrives, and it reads the parent's own facts from the same event feed it is already
 *   listening to rather than by scanning a log. A conversation with no foreign child keeps
 *   byte-for-byte the page it had.
 *
 * Pictures travel as **references** (`agent-image`: attachment id plus intrinsic size), so
 * the record stays small and the page resolves the bytes through the session's own
 * attachment authorization — the same call the chat's image rows use.
 *
 * @module dsh-workflow/external
 */

import type { Session } from '@deepseek-ai/dsh-session'
import type { WorkflowAgentOutcome, WorkflowStopReason } from '@deepseek-ai/dsh-workflow'
import { appendPluginRecord } from '@deepseek-ai/dsh-session'
import {
  PROGRESS_AGENT_END,
  PROGRESS_AGENT_IMAGE,
  PROGRESS_AGENT_START,
  PROGRESS_AGENT_TITLE,
  PROGRESS_IMAGE_LIMIT,
  PROGRESS_IMAGE_MEDIA_TYPES,
  PROGRESS_RUN_END,
  PROGRESS_RUN_START,
  PROGRESS_VIOLATION,
  hasPendingEngineSpawn,
  isOwnedChild,
  normalizeProgressRecord,
  onPendingEngineSpawnReleased,
} from './records.js'
import type { ProgressImageRef } from './records.js'
import { readModeRecord } from './mode.js'
import { redactError, redactSecrets } from './redact.js'

/** Prefix of the run id this layer opens for a child that had no run to join. */
export const EXTERNAL_RUN_PREFIX = 'external:'

/**
 * The lowest member `seq` this layer allocates.
 *
 * The engine numbers its own calls from 1 inside a run, and both writers append to one log
 * the fold keys by `seq`. Starting far above the engine's range keeps a translated row from
 * ever merging with a real call; the counter then follows whatever this layer has already
 * written into that conversation.
 */
export const EXTERNAL_SEQ_BASE = 1_000_000

/** Children tracked at once (the oldest is forgotten; its records stay in the log). */
export const EXTERNAL_CHILD_LIMIT = 32

/** Conversations whose run state is remembered at once (bounded for a long-lived host). */
export const EXTERNAL_SESSION_LIMIT = 64

/** Runs remembered as open per conversation; a deeper stack is a producer defect. */
const EXTERNAL_OPEN_RUN_LIMIT = 8

/** Foreign child events buffered while the parent may still claim the child as an engine child. */
const EXTERNAL_PENDING_CHILD_LIMIT = EXTERNAL_CHILD_LIMIT
/** Essential events retained for one buffered child until the spawn window closes. */
const EXTERNAL_PENDING_EVENT_LIMIT = 32

/** The event types one child session is translated from. */
const TRANSLATED_EVENTS: ReadonlySet<string> = new Set([
  'subagent/catalog',
  'turn/start',
  'turn/end',
  'tool/result',
  'assistant/message',
  'user/message',
])

/** What one live session's header says about where it came from. */
export interface ExternalSessionHeader {
  readonly origin?: string
  readonly parentSession?: string
}

/** The host seams this layer uses: an event feed and the session store. */
export interface ExternalBridgeHost {
  on?: (event: string, handler: (...args: unknown[]) => void) => unknown
  get?: (name: string) => unknown
}

/** What the bridge needs from the plugin that installs it. */
export interface ExternalBridgeInput {
  /** Plugin context: `on` for the host's events, `get` for the session store. */
  ctx: ExternalBridgeHost
  /** Warning sink; a failed translation is reported, never thrown into the turn. */
  logger: { warn(message: string): void }
  /** The row label this composition's copy uses (`外部子代理` / `External subagent`). */
  label: () => string
}

/** One recorded session event as this module reads it (never trusted). */
interface ObservedEvent {
  readonly type?: unknown
  readonly data?: unknown
}

/**
 * The parent session of one foreign child, or `undefined` for anything else.
 *
 * `origin === 'subagent'` is the harness's own classification and `parentSession` is the
 * conversation the child hangs under; both are needed. A top-level session, an ordinary
 * fork, and a child with no recorded parent are all refused — there is no conversation to
 * write a row into, and guessing one would put somebody else's call in a reader's page.
 * @param header - the session header, when it can be read.
 * @returns the parent session id, or `undefined`.
 */
export function externalParentOf(header: ExternalSessionHeader | undefined | null): string | undefined {
  if (header === undefined || header === null) return undefined
  if (header.origin !== 'subagent') return undefined
  const parent = header.parentSession
  return typeof parent === 'string' && parent.trim() !== '' ? parent : undefined
}

/** The run id this layer opens for a child that had no open run to join. */
export function externalRunId(childId: string): string {
  return `${EXTERNAL_RUN_PREFIX}${childId}`
}

/** Whether one run id is a standalone run this layer opened. */
export function isExternalRunId(runId: string): boolean {
  return runId.startsWith(EXTERNAL_RUN_PREFIX)
}

/**
 * The member `seq` a translated row may use next.
 *
 * Above {@link EXTERNAL_SEQ_BASE} and above everything this layer already wrote into the
 * same conversation, so two translated rows never share a `seq` and neither can collide
 * with an engine call.
 * @param highestSeq - the highest member `seq` seen in that conversation so far.
 * @returns the `seq` to use.
 */
export function nextExternalSeq(highestSeq: number): number {
  const highest = Number.isFinite(highestSeq) ? Math.trunc(highestSeq) : 0
  return Math.max(EXTERNAL_SEQ_BASE, highest + 1)
}

/** One plain-object view of an untrusted value. */
function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined
}

/** One positive safe integer, or `undefined`. */
function positive(value: unknown): number | undefined {
  const numeric = Number(value)
  return Number.isSafeInteger(numeric) && numeric > 0 ? numeric : undefined
}

/**
 * One durable image reference, read from either spelling a producer may have written.
 *
 * Image tools write camelCase (`attachmentId`) inside a message block and snake_case
 * (`attachment_id`) in tool meta; both name the same stored object, and the progress record
 * has one shape. Anything short of the six required facts — or a media type the attachment
 * service would never store — is dropped rather than carried as a thumbnail that can only
 * render broken.
 * @param value - one candidate reference.
 * @returns the reference, or `undefined`.
 */
export function externalImageRefOf(value: unknown): ProgressImageRef | undefined {
  const record = asRecord(value)
  if (record === undefined) return undefined
  const id = record['attachmentId'] ?? record['attachment_id']
  const mediaType = record['mediaType'] ?? record['media_type']
  const attachmentId = typeof id === 'string' ? id.trim() : ''
  if (attachmentId === '') return undefined
  if (typeof mediaType !== 'string' || !PROGRESS_IMAGE_MEDIA_TYPES.includes(mediaType)) return undefined
  const bytes = positive(record['bytes'])
  const width = positive(record['width'])
  const height = positive(record['height'])
  if (bytes === undefined || width === undefined || height === undefined) return undefined
  const rawName = record['name']
  const name = typeof rawName === 'string' ? rawName.replace(/\s+/g, ' ').trim() : ''
  return {
    attachmentId,
    mediaType,
    bytes,
    width,
    height,
    ...name === '' ? {} : { name: name.slice(0, 120) },
  }
}

/** The `content` array one event's message carries, in either spelling. */
function contentOf(payload: Record<string, unknown>): unknown[] | undefined {
  const message = asRecord(payload['message'])
  const content = message === undefined ? payload['content'] : message['content']
  return Array.isArray(content) ? content : undefined
}

/** Maximum visible title length for one foreign child task. */
export const EXTERNAL_TASK_TITLE_CHARS = 96

/**
 * Marker blocks the harness wraps around a delegated task message.
 *
 * A `subagent` child's incoming `user/message` carries three blocks: a lead-in
 * (`Agent lead sent a message: `), the real task text, and a delivery trailer
 * (`Your final answer is delivered automatically …`). Reading the first
 * non-empty line verbatim therefore titles every row with the lead-in instead
 * of the task (measured on a live tv-kit child, 2026-12-13: the recorder would
 * have written `Agent lead sent a message:` for all 32 rows). These markers are
 * envelope, never task: they are skipped before the first task line is read.
 */
const EXTERNAL_TASK_PREFIX_MARKERS: readonly string[] = [
  'agent lead sent a message:',
]
const EXTERNAL_TASK_SUFFIX_MARKERS: readonly string[] = [
  'your final answer is delivered automatically',
]

/** Whether one line is delegation envelope rather than task text. */
function isTaskEnvelopeLine(line: string): boolean {
  const lowered = line.toLowerCase()
  for (const marker of EXTERNAL_TASK_PREFIX_MARKERS) {
    if (lowered === marker || lowered.startsWith(marker)) return true
  }
  for (const marker of EXTERNAL_TASK_SUFFIX_MARKERS) {
    if (lowered === marker || lowered.startsWith(marker)) return true
  }
  return false
}

/**
 * The first meaningful text line of a child's incoming task message.
 *
 * This is deliberately a title, not a transcript: only one line is copied into the
 * parent session, secrets are redacted, and fenced code is never promoted to a title.
 * Delegation envelope lines are skipped first, so a wrapped task message titles
 * the row with its own first line rather than with the lead-in.
 */
export function externalTaskTitleOf(data: unknown): string | undefined {
  const payload = asRecord(data)
  if (payload === undefined) return undefined
  const content = contentOf(payload)
  if (content === undefined) return undefined
  for (const block of content) {
    const record = asRecord(block)
    if (record === undefined || record['type'] !== 'text' || typeof record['text'] !== 'string') continue
    let inFence = false
    for (const rawLine of record['text'].split(/\r?\n/)) {
      const line = rawLine.trim()
      if (line.startsWith('```')) {
        inFence = !inFence
        continue
      }
      if (inFence || line === '' || isTaskEnvelopeLine(line)) continue
      const candidate = line
        .replace(/^#{1,6}\s+/, '')
        .replace(/^(?:[-*+]\s+|\d+[.)]\s+)/, '')
        .replace(/^>\s?/, '')
        .trim()
      const safe = redactSecrets(candidate).replace(/\s+/g, ' ').trim()
      if (safe === '' || isTaskEnvelopeLine(safe)) continue
      return Array.from(safe).slice(0, EXTERNAL_TASK_TITLE_CHARS).join('')
    }
  }
  return undefined
}

/**
 * The display title one `subagent/catalog` record names for its child.
 *
 * The parent session records one `subagent/catalog` per spawned child, carrying
 * the child's short label (`手机端缓存下载路修一个真bug`). That record is the
 * parent's own fact — not a line scraped from the child's transcript — so it is
 * the primary title source; the scraped `user/message` line is the fallback for
 * producers that never write a catalog entry.
 * @param data - the catalog record payload.
 * @returns the bounded title, or `undefined` when the record names none.
 */
export function externalCatalogTitleOf(data: unknown): string | undefined {
  const payload = asRecord(data)
  if (payload === undefined) return undefined
  const raw = payload['label']
  const label = typeof raw === 'string' ? redactSecrets(raw).replace(/\s+/g, ' ').trim() : ''
  if (label === '') return undefined
  return Array.from(label).slice(0, EXTERNAL_TASK_TITLE_CHARS).join('')
}

/**
 * The pictures one child session event carries, in reading order, deduplicated.
 *
 * Three carriers are read because three producers exist and none of them is privileged:
 * a tool result keeps its own projection in `meta.images` (snake_case), a message keeps
 * them as `content` blocks (an `image` block naming an `attachment`), and `/edit_image`
 * writes its result as a user message whose blocks carry them. Reading all three means this
 * layer does not depend on which tool rendered the picture — an image tool, a screenshot, a
 * skill, a command.
 * @param data - the event payload.
 * @returns at most {@link PROGRESS_IMAGE_LIMIT} distinct references.
 */
export function externalImagesOf(data: unknown): ProgressImageRef[] {
  const payload = asRecord(data)
  if (payload === undefined) return []
  const out: ProgressImageRef[] = []
  const push = (value: unknown): void => {
    if (out.length >= PROGRESS_IMAGE_LIMIT) return
    const ref = externalImageRefOf(value)
    if (ref === undefined) return
    if (out.some((known) => known.attachmentId === ref.attachmentId)) return
    out.push(ref)
  }
  const meta = asRecord(payload['meta'])
  const metaImages = meta === undefined ? undefined : meta['images']
  if (Array.isArray(metaImages)) {
    for (const value of metaImages) push(value)
  }
  const content = contentOf(payload)
  if (content !== undefined) {
    for (const block of content) {
      const record = asRecord(block)
      if (record === undefined || record['type'] !== 'image') continue
      push(record['attachment'])
    }
  }
  return out
}

/**
 * The outcome one `turn/end` really reported.
 *
 * The harness spells the reasons; the progress rows spell outcomes, and the two sets are
 * not the same size. Everything that ended the child's turn without finishing its work is
 * `failed`, `aborted` is the reader's own cancellation, and a reason this build does not
 * know — `forked` is a fork-seed marker, never a live ending — settles nothing, so the row
 * keeps waiting instead of being claimed done or broken.
 * @param data - the `turn/end` payload.
 * @returns the outcome, or `undefined` when the reason is not one this build maps.
 */
export function externalTurnOutcome(data: unknown): WorkflowAgentOutcome | undefined {
  const payload = asRecord(data)
  const reason = payload === undefined ? undefined : asRecord(payload['reason'])
  const kind = reason === undefined ? undefined : reason['kind']
  if (kind === 'completed') return 'completed'
  if (kind === 'aborted') return 'cancelled'
  if (kind === 'blocked' || kind === 'error' || kind === 'interrupted' || kind === 'max-tokens') return 'failed'
  return undefined
}

/** The run-end word for one settled member outcome. */
export function externalStopReason(outcome: WorkflowAgentOutcome): WorkflowStopReason {
  if (outcome === 'completed') return 'completed'
  return outcome === 'cancelled' ? 'cancelled' : 'error'
}

/** What one conversation's own progress stream says about its runs, as this layer tracks it. */
interface SessionRuns {
  /** Run ids still open, oldest first. */
  open: string[]
  /** Highest member `seq` this conversation has seen. */
  seqHigh: number
}

/** What one tracked child is doing, as this layer knows it. */
interface TrackedChild {
  parentId: string
  runId: string
  seq: number
  /** Whether this layer opened the run (true) or joined the workflow's own (false). */
  synthetic: boolean
  /** Whether the row was already settled by a `turn/end`. */
  settled: boolean
  /** Attachment ids already recorded for this row. */
  images: Set<string>
  /** Whether this child's run is closed; no later event writes into it. */
  closed: boolean
  /** First task title copied from the child's incoming user message. */
  title?: string
  /** A title write is queued after the parent's own publication finishes. */
  titlePending?: boolean
}

/** Events from an unknown child that arrived during an engine spawn race window. */
interface BufferedChild {
  parentId: string
  events: ObservedEvent[]
  /** Bounded title only; the user's full message is never buffered. */
  title?: string
}

/** A settled child can be retired; an in-flight child must keep its slot until it ends. */
function childCanBeRetired(child: TrackedChild): boolean {
  return child.closed || (child.settled && !child.synthetic)
}

/**
 * Install the bridge for the life of the plugin.
 *
 * Every step is best-effort and contained: a foreign event shape, a session that cannot be
 * read, a refused append each cost one row on a page, never the turn that produced the
 * event. Both listeners go away with the returned disposer, so a plugin reload leaves no
 * ownerless work behind.
 * @param input - the host seams, a warning sink and the row label.
 * @returns a disposer that drops the listeners and the tracking state.
 */
export function installExternalBridge(input: ExternalBridgeInput): () => void {
  const host = input.ctx
  if (host === undefined || host === null || typeof host.on !== 'function') return () => {}
  const children = new Map<string, TrackedChild>()
  const runs = new Map<string, SessionRuns>()
  /** Recently retired ids stop late events from reopening an already recorded row. */
  const retiredChildren = new Set<string>()
  const retiredChildOrder: string[] = []
  /**
   * Unknown foreign children are held briefly while the parent may still claim them as engine
   * children. Only essential lifecycle/image events are kept, so an active model conversation
   * cannot turn this race buffer into an unbounded transcript cache.
   */
  const pendingChildren = new Map<string, BufferedChild>()
  const pendingChildOrder: string[] = []
  /** Child ids this layer saw claimed by an engine row (belt and braces beside the registry). */
  const claimed = new Set<string>()
  const claimedOrder: string[] = []
  const warned = new Set<string>()

  /** Whether one child session is the engine's own, by either witness. */
  const isClaimed = (childId: string): boolean => isOwnedChild(childId) || claimed.has(childId)

  /** One live session by id, through the store the composition provides. */
  const sessionOf = (id: string): Session | undefined => {
    if (typeof host.get !== 'function') return undefined
    let store: { get?: (id: string) => unknown } | undefined
    try {
      const found = host.get('sessions')
      store = typeof found === 'object' && found !== null ? found as { get?: (id: string) => unknown } : undefined
    } catch {
      return undefined
    }
    if (store === undefined || typeof store.get !== 'function') return undefined
    try {
      const session = store.get(id)
      return typeof session === 'object' && session !== null ? session as Session : undefined
    } catch {
      return undefined
    }
  }

  /** Append one progress record; a refusal is reported instead of thrown. */
  const append = (target: Session, type: string, data: Record<string, unknown>): boolean => {
    try {
      appendPluginRecord(target, type as never, data as never)
      return true
    } catch (error) {
      input.logger.warn(`foreign-child progress record dropped after ${type} append failed: ${redactError(error)}`)
      return false
    }
  }

  /** Warn once per child, so one broken session cannot flood the log. */
  const warnOnce = (childId: string, message: string): void => {
    if (warned.has(childId)) return
    warned.add(childId)
    input.logger.warn(message)
  }

  /** Remember a child id after retirement so late events cannot reopen a duplicate row. */
  const rememberRetiredChild = (childId: string): void => {
    if (retiredChildren.has(childId)) return
    retiredChildren.add(childId)
    retiredChildOrder.push(childId)
    while (retiredChildOrder.length > EXTERNAL_CHILD_LIMIT * 8) {
      const oldest = retiredChildOrder.shift()
      if (oldest !== undefined) retiredChildren.delete(oldest)
    }
  }

  /**
   * Reserve a child-tracking slot without evicting a child that is still in flight.
   * When the cap is full, only a settled/closed row may be retired; otherwise the
   * incoming child is left untracked until a later event arrives after a slot frees.
   */
  const reserveChildSlot = (childId: string): boolean => {
    if (children.has(childId)) return true
    if (retiredChildren.has(childId)) return false
    if (children.size < EXTERNAL_CHILD_LIMIT) return true
    for (const [oldestId, oldest] of children) {
      if (!childCanBeRetired(oldest)) continue
      children.delete(oldestId)
      rememberRetiredChild(oldestId)
      return true
    }
    return false
  }

  /** Buffer one race-window event without retaining an unbounded transcript. */
  const bufferPendingEvent = (childId: string, parentId: string, event: ObservedEvent): void => {
    const existing = pendingChildren.get(childId)
    const eventType = typeof event.type === 'string' ? event.type : ''
    const isLifecycle = eventType === 'turn/start' || eventType === 'turn/end'
    const images = externalImagesOf(event.data)
    const title = eventType === 'user/message' ? externalTaskTitleOf(event.data) : undefined
    if (!isLifecycle && images.length === 0 && title === undefined) return
    if (existing === undefined) {
      if (pendingChildren.size >= EXTERNAL_PENDING_CHILD_LIMIT) {
        warnOnce('external-pending-capacity', `foreign-child spawn-race buffer reached its ${EXTERNAL_PENDING_CHILD_LIMIT}-child limit; dropping another race-window row`)
        return
      }
      const fresh: BufferedChild = { parentId, events: [] }
      pendingChildren.set(childId, fresh)
      pendingChildOrder.push(childId)
    }
    const target = pendingChildren.get(childId)
    if (target === undefined) return
    if (title !== undefined && target.title === undefined) target.title = title
    if (target.events.length >= EXTERNAL_PENDING_EVENT_LIMIT) return
    if (isLifecycle) {
      target.events.push(event)
    } else if (images.length > 0) {
      // Keep attachment references, not the message/tool payload that carried them.
      target.events.push({
        type: event.type,
        data: { content: images.map((image) => ({ type: 'image', attachment: image })) },
      })
    }
  }

  /** Forget one buffered child and keep its id from reopening after disposal. */
  const forgetPendingChild = (childId: string): void => {
    if (!pendingChildren.has(childId)) return
    pendingChildren.delete(childId)
    const at = pendingChildOrder.indexOf(childId)
    if (at !== -1) pendingChildOrder.splice(at, 1)
  }

  /** The run state of one conversation, created on first use. */
  const runsOf = (sessionId: string): SessionRuns => {
    const known = runs.get(sessionId)
    if (known !== undefined) {
      // Refresh recency, but never let a busy conversation become the next eviction
      // victim merely because many unrelated sessions emitted records afterwards.
      runs.delete(sessionId)
      runs.set(sessionId, known)
      return known
    }

    const fresh: SessionRuns = { open: [], seqHigh: 0 }
    // Closed conversations are safe cache victims. An open run is live state: losing it
    // makes a later foreign child look like a standalone run even though its parent
    // still has a workflow running. The number of live workflow/child sessions is
    // already bounded elsewhere, so pinning these entries does not make the cache grow
    // without bound in normal operation.
    while (runs.size >= EXTERNAL_SESSION_LIMIT) {
      let idleId: string | undefined
      for (const [knownId, state] of runs) {
        if (state.open.length === 0) {
          idleId = knownId
          break
        }
      }
      if (idleId === undefined) break
      runs.delete(idleId)
    }
    runs.set(sessionId, fresh)
    return fresh
  }

  /**
   * Keep one conversation's run state current from its own progress records.
   *
   * The bridge reads the parent's facts from the feed it is already listening to instead of
   * scanning a stored log: `run-start` opens a run, `run-end` closes it, `agent-start` says
   * which `seq` is taken and which child the engine claims. Records written by any build of
   * this plugin arrive here — including this layer's own, whose `external:` ids are then
   * recognised as runs no other child may join.
   */
  const noteProgressRecord = (sessionId: string, type: string, data: Record<string, unknown>): void => {
    const state = runsOf(sessionId)
    if (type === PROGRESS_RUN_START) {
      const runId = typeof data['runId'] === 'string' ? data['runId'] : ''
      if (runId === '') return
      if (!state.open.includes(runId)) {
        state.open.push(runId)
        while (state.open.length > EXTERNAL_OPEN_RUN_LIMIT) state.open.shift()
      }
      return
    }
    if (type === PROGRESS_RUN_END) {
      const runId = typeof data['runId'] === 'string' ? data['runId'] : ''
      const at = state.open.indexOf(runId)
      if (at !== -1) state.open.splice(at, 1)
      return
    }
    if (type !== PROGRESS_AGENT_START) return
    const seq = Number(data['seq'])
    if (Number.isFinite(seq)) state.seqHigh = Math.max(state.seqHigh, Math.trunc(seq))
    const childId = typeof data['childId'] === 'string' ? data['childId'] : ''
    if (childId === '' || claimed.has(childId)) return
    claimed.add(childId)
    claimedOrder.push(childId)
    while (claimedOrder.length > EXTERNAL_CHILD_LIMIT * 8) {
      const dropped = claimedOrder.shift()
      if (dropped !== undefined) claimed.delete(dropped)
    }
  }

  /** The run a foreign child joins: the newest open run that is not one of this layer's. */
  const joinableRunOf = (state: SessionRuns): string | undefined => {
    for (let index = state.open.length - 1; index >= 0; index -= 1) {
      const runId = state.open[index]
      if (runId !== undefined && !isExternalRunId(runId)) return runId
    }
    return undefined
  }

  /**
   * Mark one standalone foreign child as a house-rule violation, when the rule is on.
   *
   * The rule is a prompt-layer instruction (`src/house-rules.ts`): it cannot veto a tool
   * call, so the plugin records the bypass instead of pretending to prevent it. Only the
   * parent session's own toggle counts — the same record the composer switch reads — and
   * only a child that had no workflow run to join is marked: a joined child is work that
   * went through this plugin. A read that throws is reported once and changes nothing.
   * @param parent - the conversation the child hangs under.
   * @param runId - the standalone run this layer opened for it.
   * @param childId - the child session that did the work.
   * @param label - the row label the page draws for it.
   */
  const recordViolation = (parent: Session, runId: string, childId: string, label: string): void => {
    let on = false
    try {
      on = readModeRecord(parent)?.enabled === true
    } catch (error) {
      warnOnce(childId, "house-rule check failed for session " + String(parent.id) + ": " + redactError(error))
      return
    }
    if (!on) return
    append(parent, PROGRESS_VIOLATION, { runId, childId, label })
  }
  /** Open the row (joining an open run, or opening a standalone one) and track it. */
  const openChild = (childId: string, parentId: string): TrackedChild | undefined => {
    if (!reserveChildSlot(childId)) {
      warnOnce('external-child-capacity', `foreign-child tracking reached its ${EXTERNAL_CHILD_LIMIT}-child active limit; waiting for a tracked child to settle before admitting another`)
      return undefined
    }
    const parent = sessionOf(parentId)
    if (parent === undefined) return undefined
    const state = runsOf(parentId)
    const joined = joinableRunOf(state)
    const label = input.label()
    const runId = joined ?? externalRunId(childId)
    if (joined === undefined) {
      // A standalone run carries this layer's own copy as its title: the page then names the
      // node after what it holds, and the reader never sees a workflow title over one row.
      if (!append(parent, PROGRESS_RUN_START, { runId, name: label })) return undefined
      state.open.push(runId)
    }
    const seq = nextExternalSeq(state.seqHigh)
    if (!append(parent, PROGRESS_AGENT_START, { runId, seq, label, phase: label, childId })) return undefined
    state.seqHigh = seq
    // House-rule check (post hoc): a foreign child that opened with no workflow run to join
    // is exactly the bypass the rule forbids, and only a parent whose own switch is on gets
    // the mark. A child that joined a live run did go through the plugin and is left alone.
    if (joined === undefined) recordViolation(parent, runId, childId, label)
    const child: TrackedChild = {
      parentId,
      runId,
      seq,
      synthetic: joined === undefined,
      settled: false,
      images: new Set<string>(),
      closed: false,
    }
    children.set(childId, child)
    // A title that arrived before the row (a catalog record precedes the
    // child's first event, or a race-window buffer held it) lands now, so an
    // early title is never dropped for arriving before its row.
    const early = pendingChildren.get(childId)
    if (early?.title !== undefined) recordTaskTitle(child, early.title)
    return child
  }

  /** Record the pictures one event added to a tracked child, in one bounded batch. */
  const takeImages = (child: TrackedChild, event: ObservedEvent): void => {
    if (child.images.size >= PROGRESS_IMAGE_LIMIT) return
    const fresh: ProgressImageRef[] = []
    for (const image of externalImagesOf(event.data)) {
      if (child.images.has(image.attachmentId)) continue
      if (child.images.size + fresh.length >= PROGRESS_IMAGE_LIMIT) break
      fresh.push(image)
    }
    if (fresh.length === 0) return
    const parent = sessionOf(child.parentId)
    if (parent === undefined) return
    if (!append(parent, PROGRESS_AGENT_IMAGE, { runId: child.runId, seq: child.seq, images: fresh })) return
    for (const image of fresh) child.images.add(image.attachmentId)
  }

  /**
   * Translate one buffered/live child event after the engine-claim race is resolved.
   *
   * While the race window is open, an unknown child is buffered rather than dropped. When the
   * window closes, the exact buffered lifecycle/image events are replayed; if the engine claimed
   * the child meanwhile, the replay is discarded by the claim check.
   */

  /** Add the first known user-task title to the row without copying the transcript. */
  /**
   * Name one row, once.
   *
   * `defer` exists because of one measured constraint: a `subagent/catalog` record is
   * published **on the parent conversation**, so this listener runs inside that
   * session's own append, and the store refuses a reentrant append to the same session
   * (`session append cannot reenter while another append is being published`,
   * `@deepseek-ai/dsh-session` `publicationEntry`). Appending synchronously there threw,
   * the title was dropped, and the row fell back to whatever the child's own message
   * said — measured on a real run, 2026-12-13. A microtask runs after the publication
   * closes, which is the earliest safe moment.
   * @param child - the tracked row to name.
   * @param title - the candidate title.
   * @param defer - queue the write past the current publication instead of writing now.
   */
  const recordTaskTitle = (child: TrackedChild, title: string, defer = false): void => {
    if (child.title !== undefined || child.titlePending === true) return
    const safeTitle = redactSecrets(title).replace(/\s+/g, ' ').trim()
    if (safeTitle === '') return
    const parent = sessionOf(child.parentId)
    if (parent === undefined) return
    const write = (): void => {
      if (!append(parent, PROGRESS_AGENT_TITLE, {
        runId: child.runId,
        seq: child.seq,
        title: Array.from(safeTitle).slice(0, EXTERNAL_TASK_TITLE_CHARS).join(''),
      })) {
        child.titlePending = false
        return
      }
      child.title = safeTitle
      child.titlePending = false
    }
    if (!defer) {
      write()
      return
    }
    child.titlePending = true
    try {
      queueMicrotask(write)
    } catch {
      setTimeout(write, 0)
    }
  }
  const translateForeignEvent = (
    childId: string,
    parentId: string,
    type: string,
    data: Record<string, unknown> | undefined,
    bufferIfPending: boolean,
  ): void => {
    let child = children.get(childId)
    if (child === undefined) {
      if (isClaimed(childId) || retiredChildren.has(childId)) {
        forgetPendingChild(childId)
        return
      }
      if (bufferIfPending && hasPendingEngineSpawn(parentId)) {
        bufferPendingEvent(childId, parentId, { type, data })
        return
      }
      child = openChild(childId, parentId)
      if (child === undefined) return
    }
    if (type === 'user/message') {
      const title = externalTaskTitleOf(data)
      if (title !== undefined) recordTaskTitle(child, title)
    }
    if (child.closed) return
    if (type === 'turn/end') {
      settle(child, { type, data })
      return
    }
    takeImages(child, { type, data })
  }

  /** Replay children whose parent has just finished all pending engine spawns. */
  const replayPendingChildren = (parentId: string): void => {
    const ready = pendingChildOrder
      .filter((childId) => pendingChildren.get(childId)?.parentId === parentId)
    for (const childId of ready) {
      const pending = pendingChildren.get(childId)
      forgetPendingChild(childId)
      if (pending === undefined || isClaimed(childId) || retiredChildren.has(childId)) continue
      try {
        for (const event of pending.events) {
          const type = typeof event.type === 'string' ? event.type : ''
          if (type === '') continue
          translateForeignEvent(childId, parentId, type, asRecord(event.data), false)
        }
      } catch (error) {
        warnOnce(childId, `foreign-child buffered replay failed for session "${childId}": ${redactError(error)}`)
      }
      if (pending.title !== undefined) {
        const child = children.get(childId) ?? openChild(childId, parentId)
        if (child !== undefined) recordTaskTitle(child, pending.title)
      }
    }
  }

  /** Close a standalone run this layer opened, with the word it earned. */
  const closeRun = (child: TrackedChild, stopReason: WorkflowStopReason): void => {
    const parent = sessionOf(child.parentId)
    if (parent === undefined) return
    if (!append(parent, PROGRESS_RUN_END, { runId: child.runId, stopReason })) return
    const state = runsOf(child.parentId)
    const at = state.open.indexOf(child.runId)
    if (at !== -1) state.open.splice(at, 1)
    child.closed = true
  }

  /** Settle the row on `turn/end`, and close a standalone run with the same word. */
  const settle = (child: TrackedChild, event: ObservedEvent): void => {
    if (child.settled) return
    const outcome = externalTurnOutcome(event.data)
    if (outcome === undefined) return
    const parent = sessionOf(child.parentId)
    if (parent === undefined) return
    if (!append(parent, PROGRESS_AGENT_END, { runId: child.runId, seq: child.seq, outcome })) return
    child.settled = true
    if (child.synthetic) closeRun(child, externalStopReason(outcome))
  }

  /** One session event: keep run state, then translate what a foreign child says. */
  const observe = (session: unknown, event: unknown): void => {
    const payload = asRecord(event)
    if (payload === undefined) return
    const type = typeof payload['type'] === 'string' ? payload['type'] : ''
    if (type === '') return
    const data = asRecord(payload['data'])
    const sessionId = typeof (session as { id?: unknown })?.id === 'string' ? (session as { id: string }).id : ''
    if (sessionId === '') return
    const normalized = normalizeProgressRecord(type)
    if (normalized.startsWith('plugin:dsh-workflow/progress/')) {
      if (data !== undefined) noteProgressRecord(sessionId, normalized, data)
      // A progress record is never itself a child event: translating it would make this
      // layer react to its own writes.
      return
    }
    if (!TRANSLATED_EVENTS.has(type)) return
    // `subagent/catalog` is recorded in the parent conversation, not in the
    // child: it names the child's own short label, so it is applied to the
    // tracked row of that child (or buffered when the row does not exist yet).
    // A catalog record for an unknown child never opens a row — a row means a
    // child call that started.
    if (type === 'subagent/catalog') {
      const catalogChild = typeof data?.['childId'] === 'string' ? (data as Record<string, unknown>)['childId'] as string : ''
      // No claim check here: `claimed` also carries this layer's own `agent-start`
      // rows once the host publishes them back on the feed, so filtering on it would
      // drop the catalog of exactly the children this layer tracks. A row is never
      // opened from a catalog record either way — only an existing one is named.
      if (catalogChild === '' || retiredChildren.has(catalogChild)) return
      const catalog = externalCatalogTitleOf(data)
      if (catalog === undefined) return
      const tracked = children.get(catalogChild)
      if (tracked !== undefined) {
        // Published on the parent itself: write after that publication closes.
        recordTaskTitle(tracked, catalog, true)
        return
      }
      const buffered = pendingChildren.get(catalogChild)
      if (buffered !== undefined) {
        if (buffered.title === undefined) buffered.title = catalog
        return
      }
      const parentHeaderId = sessionId
      const fresh: BufferedChild = { parentId: parentHeaderId, events: [], title: catalog }
      if (pendingChildren.size >= EXTERNAL_PENDING_CHILD_LIMIT) return
      pendingChildren.set(catalogChild, fresh)
      pendingChildOrder.push(catalogChild)
      return
    }
    const header = (session as { header?: ExternalSessionHeader }).header
    const parentId = externalParentOf(header)
    if (parentId === undefined) return
    // A child this layer tracks is claimed too — by its own row, which the host
    // publishes back on this same feed. Skipping on `claimed` alone therefore
    // dropped every later event of a translated child (its task title, its
    // pictures, its real `turn/end` outcome); only a child with no row of ours
    // may be skipped as someone else's.
    if (retiredChildren.has(sessionId)) return
    if (isClaimed(sessionId) && !children.has(sessionId)) return
    try {
      translateForeignEvent(sessionId, parentId, type, data, true)
    } catch (error) {
      warnOnce(sessionId, `foreign-child translation failed for session "${sessionId}": ${redactError(error)}`)
    }
  }

  /** A disposed child: settle a row that will never report back, and close our own run. */
  const disposed = (session: unknown): void => {
    const childId = typeof (session as { id?: unknown })?.id === 'string' ? (session as { id: string }).id : ''
    if (childId === '') return
    // A child that disappears before the spawn window closes must never be replayed later as
    // a ghost row after disposal.
    forgetPendingChild(childId)
    const child = children.get(childId)
    if (child === undefined) {
      rememberRetiredChild(childId)
      return
    }
    children.delete(childId)
    rememberRetiredChild(childId)
    if (child.closed) return
    // A child that went away mid-turn never reported back; `failed` is the honest word, and
    // the fold draws that row as blocked rather than as work that finished.
    if (!child.settled) {
      const parent = sessionOf(child.parentId)
      if (parent !== undefined) append(parent, PROGRESS_AGENT_END, { runId: child.runId, seq: child.seq, outcome: 'failed' })
      child.settled = true
    }
    // A joined run belongs to the workflow that opened it: only a run this layer opened is
    // closed here.
    if (child.synthetic) closeRun(child, 'error')
  }

  const stops: Array<() => void> = []
  stops.push(onPendingEngineSpawnReleased((parentId) => replayPendingChildren(parentId)))
  const stopEvent = host.on('session/event', (session, event) => { observe(session, event) })
  if (typeof stopEvent === 'function') stops.push(stopEvent as () => void)
  const stopDisposed = host.on('session/disposed', (session) => { disposed(session) })
  if (typeof stopDisposed === 'function') stops.push(stopDisposed as () => void)

  return () => {
    for (const stop of stops) {
      try {
        stop()
      } catch {
        /* a disposer that throws must not keep the other one alive */
      }
    }
    children.clear()
    pendingChildren.clear()
    pendingChildOrder.length = 0
    runs.clear()
    retiredChildren.clear()
    retiredChildOrder.length = 0
    claimed.clear()
    claimedOrder.length = 0
    warned.clear()
  }
}
