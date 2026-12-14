/**
 * One read-only progress view over two registries that used to need two places.
 *
 * "What is still going?" is answered partly by this plugin's background registry
 * (`state.background.list()`) and partly by the host task board's card columns. An
 * operator had to open both. This module joins them into one answer without ever
 * merging them: each half keeps its own grouping and its own counts, and nothing
 * is added across the seam — a run is not a card, and "3 runs, 4 cards" must never
 * become "7 things".
 *
 * The board is another plugin's Cordis service. It is read structurally and never
 * imported (importing it would pin this package to another package's version), so
 * the view has to be honest about three different answers:
 *
 * - no board mounted: the text says the board is not mounted and that this column
 *   is empty. It does not pretend the merge happened.
 * - a board whose snapshot is missing, throws, or has a shape this module does not
 *   recognise: `present: true, readable: false`. The board exists; its card list
 *   could not be read, and the text says that instead of "0 cards".
 * - a readable snapshot: cards carry the board's own column words.
 *
 * Everything here is a function of the values handed in — no run is started, no
 * card is moved, nothing is written — which is also what makes every state an
 * operator can be in testable without a context, a workflow, or a board.
 */

import type { BackgroundRunStatus, BackgroundRunView } from '../background.js'
import type { TaskBoardFace } from '../card-export/board.js'
import { RECEIPT_COPY } from '../report-copy.js'
import type { ReportLang } from '../report-copy.js'
import { formatElapsed } from '../run.js'

/** One run, flattened to the fields the view shows. */
export interface OverviewRun {
  /** The run number the admission handed back. */
  runId: string
  status: BackgroundRunStatus
  /** ISO timestamp of admission. */
  startedAt: string
  elapsedMs: number
  /** The objective as the caller sent it; the text row clips it, this keeps it whole. */
  objective: string
  /** The conversation that owns the run, when the agent exposed one. */
  sessionId?: string
  /**
   * True when the plugin's own unload closed the run rather than the run failing.
   *
   * The registry already separates these (`BackgroundRunView.cancelled`), and the rest of
   * the plugin reports them differently, so a view that dropped the field would read a
   * shutdown as a failure.
   */
  cancelled?: boolean
  /** Why the run ended without a report, when the registry recorded a reason. */
  error?: string
  /** What the run warned about, when it warned at all. */
  warnings?: string[]
}

/** One card, flattened to the fields the view shows. */
export interface OverviewCard {
  id: string
  title: string
  /** The board's own column word, verbatim; never folded into another column. */
  status: string
  /** Present only on a subtask. */
  parentId?: string
  /** The board's own archive stamp, when it carries one: such a card is off the board. */
  archivedAt?: unknown
  /** True when the board hides the card; hidden is off the board too. */
  hidden?: unknown
}

/** The column words this module knows by name. */
export const OVERVIEW_COLUMNS = ['backlog', 'todo', 'running', 'done', 'failed'] as const

/** One column this module counts by name. */
export type OverviewColumn = typeof OVERVIEW_COLUMNS[number]

/** What the board half of the view knows. */
export interface OverviewBoard {
  /** True when the profile exposes the `taskBoard` service at all. */
  present: boolean
  /** True when a snapshot was read and its shape understood. */
  readable: boolean
  /** Every card the snapshot held, one row each; empty when there was nothing to read. */
  cards: OverviewCard[]
  /** Cards in the board's `todo` column: the work waiting to be picked up. */
  waiting: number
  /** Cards per column this module knows; a card is counted once, in its own column. */
  columns: Record<OverviewColumn, number>
  /** Cards whose column word this module does not know, counted apart from the rest. */
  unknownColumns: number
  /**
   * Cards the board no longer shows — archived, or hidden off it.
   *
   * `src/card-import/select.ts` refuses to take one of these for the same reason: an
   * archived card is not work waiting to be picked up. Counting them here would tell a
   * reader there is work on a board that shows none, so they are counted apart.
   */
  offBoard: number
}

/** The unified answer: two groups, side by side, never added together. */
export interface Overview {
  runs: {
    /** Runs still going, in registry order. */
    running: OverviewRun[]
    /** Settled runs this instance still retains; empty when the caller left them out. */
    finished: OverviewRun[]
    /** How many settled runs the registry holds, whether or not their rows were requested. */
    finishedCount: number
    /**
     * How many of those settled cleanly (status `completed`). Counted here rather than
     * derived from `finished`, because leaving the rows out must not change the answer.
     */
    completedCount: number
  }
  board: OverviewBoard
}

/** What the caller managed to read from the board: nothing, or one snapshot value. */
export type BoardRead = { present: false } | { present: true, snapshot: unknown }

/**
 * Read the board's own state, or say there is none.
 *
 * A profile without the board (no service, or an object that is not a board) answers
 * `{ present: false }`. A board that cannot answer this time — no `snapshot`, or one
 * that throws — answers `{ present: true }` with an `undefined` snapshot, which the
 * gather turns into `readable: false` rather than an invented empty board.
 * @param face - the resolved board face, or `undefined` when there is none.
 * @returns what could be read.
 */
export function readBoard(face: TaskBoardFace | undefined): BoardRead {
  if (face === undefined) return { present: false }
  const snapshot = face.snapshot
  if (typeof snapshot !== 'function') return { present: true, snapshot: undefined }
  try {
    return { present: true, snapshot: (snapshot as () => unknown).call(face) }
  } catch {
    return { present: true, snapshot: undefined }
  }
}

/** An object with keys, or nothing; arrays and primitives are not records here. */
function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  return value as Record<string, unknown>
}

/** Every card the snapshot holds, or `undefined` when the shape is not a board. */
function parseCards(snapshot: unknown): OverviewCard[] | undefined {
  const tasks = asRecord(snapshot)?.['tasks']
  if (!Array.isArray(tasks)) return undefined
  const cards: OverviewCard[] = []
  for (const task of tasks) {
    const row = asRecord(task)
    if (row === undefined) continue
    const id = row['id']
    // A card without an id cannot be named, so it cannot be listed either.
    if (typeof id !== 'string' || id === '') continue
    const card: OverviewCard = {
      id,
      title: typeof row['title'] === 'string' ? row['title'] : '',
      status: typeof row['status'] === 'string' ? row['status'] : '',
    }
    const parentId = row['parentId']
    if (typeof parentId === 'string' && parentId !== '') card.parentId = parentId
    // Kept, not dropped: the count of cards the board no longer shows is a fact about the
    // board, and a reader who sees the count can ask why it is not zero.
    if (row['archivedAt'] !== undefined) card.archivedAt = row['archivedAt']
    if (row['hidden'] !== undefined) card.hidden = row['hidden']
    cards.push(card)
  }
  return cards
}

/** Whether the board no longer shows a card: archived, or hidden off it. */
function isOffBoard(card: OverviewCard): boolean {
  if (card.archivedAt !== undefined && card.archivedAt !== null) return true
  return card.hidden === true
}

/** The board half: absence, unreadable, or the cards themselves. */
function boardView(read: BoardRead): OverviewBoard {
  const empty = (): OverviewBoard => ({
    present: read.present,
    readable: false,
    cards: [],
    waiting: 0,
    columns: { backlog: 0, todo: 0, running: 0, done: 0, failed: 0 },
    unknownColumns: 0,
    offBoard: 0,
  })
  if (!read.present) return empty()
  const cards = parseCards(read.snapshot)
  if (cards === undefined) return empty()
  const columns: Record<OverviewColumn, number> = { backlog: 0, todo: 0, running: 0, done: 0, failed: 0 }
  let unknownColumns = 0
  let offBoard = 0
  for (const card of cards) {
    if (isOffBoard(card)) {
      offBoard += 1
      continue
    }
    if ((OVERVIEW_COLUMNS as readonly string[]).includes(card.status)) columns[card.status as OverviewColumn] += 1
    else unknownColumns += 1
  }
  return { present: true, readable: true, cards, waiting: columns.todo, columns, unknownColumns, offBoard }
}

/** One run, flattened. */
function runOf(view: BackgroundRunView): OverviewRun {
  const row: OverviewRun = {
    runId: view.runId,
    status: view.status,
    startedAt: view.startedAt,
    elapsedMs: Math.max(0, Math.trunc(view.elapsedMs)),
    objective: view.objective,
  }
  if (view.sessionId !== undefined) row.sessionId = view.sessionId
  if (view.cancelled !== undefined) row.cancelled = view.cancelled
  if (view.error !== undefined) row.error = view.error
  if (view.warnings !== undefined && view.warnings.length > 0) row.warnings = view.warnings
  return row
}

/**
 * Join the two registries into one read-only view.
 *
 * The two halves are counted separately and stay separate: `runs.finishedCount` is a
 * count of runs, `board.waiting` is a count of cards, and no field is the sum of the
 * two. A `finished` list is left out on request, but its count is still reported —
 * leaving the rows out is a display choice, not a claim that the runs never happened.
 * @param input - the run views, what could be read from the board, and the display switch.
 * @returns the unified view.
 */
export function gatherOverview(input: {
  runs: readonly BackgroundRunView[]
  board: BoardRead
  includeFinished?: boolean
}): Overview {
  const rows = input.runs.map(runOf)
  const running = rows.filter(row => row.status === 'running')
  const settled = rows.filter(row => row.status !== 'running')
  return {
    runs: {
      running,
      finished: input.includeFinished === false ? [] : settled,
      finishedCount: settled.length,
      completedCount: settled.filter(row => row.status === 'completed').length,
    },
    board: boardView(input.board),
  }
}

/** How much of a run's objective one text row shows; the JSON keeps it whole. */
const OBJECTIVE_CHARS = 60
/** How many waiting cards the text lists before it says how many it left out. */
const WAITING_ROWS = 8
/** How many runs the text lists before it says how many it left out. */
const RUN_ROWS = 8

/** Clip for display only; the record itself is never clipped. */
function clip(text: string): string {
  return text.length <= OBJECTIVE_CHARS ? text : text.slice(0, OBJECTIVE_CHARS) + '…'
}

/**
 * One run row.
 *
 * A cancelled run reads as cancelled and a failed one carries its reason: the registry
 * records both, and a row that said only "not passed" would send the reader to the JSON to
 * find out whether the work failed or the plugin was unloaded.
 */
function runRow(run: OverviewRun, lang: ReportLang): string {
  const word = run.status === 'running' ? (lang === 'zh' ? '在跑' : 'running') : RECEIPT_COPY[lang].statusWord(run.status)
  const elapsed = formatElapsed(run.elapsedMs)
  const tail: string[] = []
  if (run.cancelled === true) tail.push(lang === 'zh' ? '已取消' : 'cancelled')
  if (run.error !== undefined && run.error !== '') tail.push(clip(run.error))
  const suffix = tail.length === 0 ? '' : (lang === 'zh' ? '｜' : ' | ') + tail.join(lang === 'zh' ? '，' : ', ')
  return lang === 'zh'
    ? '- ' + run.runId + ' ' + word + '（' + elapsed + '）：' + clip(run.objective) + suffix
    : '- ' + run.runId + ' ' + word + ' (' + elapsed + '): ' + clip(run.objective) + suffix
}

/** The board summary line, including the two cases where there is nothing to count. */
function boardLine(board: OverviewBoard, lang: ReportLang): string {
  if (!board.present) {
    return lang === 'zh'
      ? '任务板：板没挂，这一栏是空的。'
      : 'Task board: no board is mounted on this profile — this column is empty.'
  }
  if (!board.readable) {
    return lang === 'zh'
      ? '任务板：板在，但这次读不出卡片清单，这一栏是空的。'
      : 'Task board: the board is mounted, but its card list could not be read — this column is empty.'
  }
  if (board.cards.length === 0) {
    return lang === 'zh' ? '任务板：板上没有卡。' : 'Task board: the board holds no card.'
  }
  const parts = lang === 'zh'
    ? ['待接 ' + String(board.waiting) + ' 张']
    : [String(board.waiting) + ' waiting']
  const add = (count: number, zh: string, en: string): void => {
    if (count === 0) return
    parts.push(lang === 'zh' ? zh + ' ' + String(count) + ' 张' : String(count) + ' ' + en)
  }
  add(board.columns.running, '在跑', 'running')
  add(board.columns.done, '已完成', 'done')
  add(board.columns.failed, '失败', 'failed')
  add(board.columns.backlog, '积压', 'backlog')
  add(board.unknownColumns, '列不明', 'unknown column')
  if (board.offBoard > 0) {
    parts.push(lang === 'zh'
      ? '另有 ' + String(board.offBoard) + ' 张已归档或隐藏（不在板上）'
      : String(board.offBoard) + ' archived or hidden off the board')
  }
  return (lang === 'zh' ? '任务板：' : 'Task board: ') + parts.join(lang === 'zh' ? '，' : ', ') + (lang === 'zh' ? '。' : '.')
}

/**
 * The short human rendering: what is running, what settled, what the board waits for,
 * and whether a board answered at all.
 *
 * Deliberately not a copy of the JSON: the counts and the leading card titles are the
 * answer to "what is still going", and the structured value carries the rest.
 * @param view - the gathered view.
 * @param lang - the interface language.
 * @returns one short block of text.
 */
export function renderOverview(view: Overview, lang: ReportLang): string {
  const lines: string[] = []
  const running = view.runs.running.length
  const settled = view.runs.finishedCount
  const completed = view.runs.completedCount
  // "Completed" is claimed only when every settled run completed. A mixed tail is
  // called settled, and still names how many of them completed — a failed run must
  // never read as a finished piece of work.
  const settledZh = completed === settled
    ? '已完成'
    : '已结束' + (completed > 0 ? '（其中已完成 ' + String(completed) + ' 路）' : '')
  const settledEn = completed === settled
    ? 'completed'
    : 'settled' + (completed > 0 ? ' (' + String(completed) + ' completed)' : '')
  if (lang === 'zh') {
    if (running > 0) lines.push('工作流：' + String(running) + ' 路在跑' + (settled > 0 ? '，' + String(settled) + ' 路' + settledZh : '') + '。')
    else if (settled > 0) lines.push('工作流：没有在跑的运行，' + String(settled) + ' 路' + settledZh + '。')
    else lines.push('工作流：这个插件实例没有保留任何运行。')
  } else {
    if (running > 0) lines.push('Workflows: ' + String(running) + ' running' + (settled > 0 ? ', ' + String(settled) + ' ' + settledEn : '') + '.')
    else if (settled > 0) lines.push('Workflows: nothing running, ' + String(settled) + ' ' + settledEn + '.')
    else lines.push('Workflows: this plugin instance retains no run.')
  }
  const rows = [...view.runs.running, ...view.runs.finished]
  const shown = rows.slice(0, RUN_ROWS)
  for (const run of shown) lines.push(runRow(run, lang))
  const runsLeft = rows.length - shown.length
  if (runsLeft > 0) {
    lines.push(lang === 'zh'
      ? '……还有 ' + String(runsLeft) + ' 路运行未列出，见上面的 JSON。'
      : '… ' + String(runsLeft) + ' more run(s); see the JSON above.')
  }
  lines.push(boardLine(view.board, lang))
  if (view.board.readable && view.board.waiting > 0) {
    const waiting = view.board.cards.filter(card => card.status === 'todo' && !isOffBoard(card)).slice(0, WAITING_ROWS)
    for (const card of waiting) {
      lines.push(lang === 'zh'
        ? '- 待接：' + (card.title === '' ? card.id : card.title + '（' + card.id + '）')
        : '- waiting: ' + (card.title === '' ? card.id : card.title + ' (' + card.id + ')'))
    }
    const left = view.board.waiting - waiting.length
    if (left > 0) {
      lines.push(lang === 'zh' ? '……还有 ' + String(left) + ' 张待接卡，见上面的 JSON。' : '… ' + String(left) + ' more waiting card(s); see the JSON above.')
    }
  }
  return lines.join('\n')
}
