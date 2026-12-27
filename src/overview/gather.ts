
import type { BackgroundRunStatus, BackgroundRunView } from '../background.js'
import type { TaskBoardFace } from '../card-export/board.js'
import { RECEIPT_COPY } from '../report-copy.js'
import type { ReportLang } from '../report-copy.js'
import { formatElapsed } from '../run.js'

export interface OverviewRun {
  runId: string
  status: BackgroundRunStatus
  startedAt: string
  elapsedMs: number
  objective: string
  sessionId?: string
  cancelled?: boolean
  error?: string
  warnings?: string[]
}

export interface OverviewCard {
  id: string
  title: string
  status: string
  parentId?: string
  archivedAt?: unknown
  hidden?: unknown
}

export const OVERVIEW_COLUMNS = ['backlog', 'todo', 'running', 'done', 'failed'] as const

export type OverviewColumn = typeof OVERVIEW_COLUMNS[number]

export interface OverviewBoard {
  present: boolean
  readable: boolean
  cards: OverviewCard[]
  waiting: number
  columns: Record<OverviewColumn, number>
  unknownColumns: number
  offBoard: number
}

export interface Overview {
  runs: {
    running: OverviewRun[]
    finished: OverviewRun[]
    finishedCount: number
    completedCount: number
  }
  board: OverviewBoard
}

export type BoardRead = { present: false } | { present: true, snapshot: unknown }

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

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  return value as Record<string, unknown>
}

function parseCards(snapshot: unknown): OverviewCard[] | undefined {
  const tasks = asRecord(snapshot)?.['tasks']
  if (!Array.isArray(tasks)) return undefined
  const cards: OverviewCard[] = []
  for (const task of tasks) {
    const row = asRecord(task)
    if (row === undefined) continue
    const id = row['id']
    if (typeof id !== 'string' || id === '') continue
    const card: OverviewCard = {
      id,
      title: typeof row['title'] === 'string' ? row['title'] : '',
      status: typeof row['status'] === 'string' ? row['status'] : '',
    }
    const parentId = row['parentId']
    if (typeof parentId === 'string' && parentId !== '') card.parentId = parentId
    if (row['archivedAt'] !== undefined) card.archivedAt = row['archivedAt']
    if (row['hidden'] !== undefined) card.hidden = row['hidden']
    cards.push(card)
  }
  return cards
}

function isOffBoard(card: OverviewCard): boolean {
  if (card.archivedAt !== undefined && card.archivedAt !== null) return true
  return card.hidden === true
}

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

const OBJECTIVE_CHARS = 60
const WAITING_ROWS = 8
const RUN_ROWS = 8

function clip(text: string): string {
  return text.length <= OBJECTIVE_CHARS ? text : text.slice(0, OBJECTIVE_CHARS) + '…'
}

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

export function renderOverview(view: Overview, lang: ReportLang): string {
  const lines: string[] = []
  const running = view.runs.running.length
  const settled = view.runs.finishedCount
  const completed = view.runs.completedCount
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
