
import { runSlugFromText } from './naming.js'
import { pathsOverlap } from './paths.js'
import { redactError } from './redact.js'
import type { RunOutcome } from './run.js'
import type { FinalStatus, WorkflowReport } from './types.js'

export const FIXED_BACKGROUND_RETENTION = 20

export type BackgroundRunStatus = 'running' | FinalStatus

export interface BackgroundRunView {
  runId: string
  status: BackgroundRunStatus
  startedAt: string
  elapsedMs: number
  objective: string
  sessionId?: string
  report?: WorkflowReport
  error?: string
  cancelled?: boolean
  warnings?: string[]
}

export interface BackgroundAdmission {
  sessionId: string
  objective: string
  nameSlug?: string
  writesPaths?: string[]
}

export type BackgroundSettlement = (view: BackgroundRunView, alreadyWatched: boolean) => void

interface BackgroundRecord {
  runId: string
  sessionId: string
  objective: string
  startedAtMs: number
  finishedAtMs?: number
  settled: boolean
  outcome?: RunOutcome
  error?: string
  cancelled: boolean
  writesPaths?: string[]
  warnings?: string[]
  readonly settle?: BackgroundSettlement
  watchers?: number
  readonly done: Promise<void>
  resolveDone: () => void
  promise: Promise<void>
}

export class BackgroundRuns {
  private readonly records = new Map<string, BackgroundRecord>()
  private seq = 0
  private readonly retention: number

  constructor(retention: number = FIXED_BACKGROUND_RETENTION) {
    this.retention = Math.max(1, Math.trunc(retention))
  }

  admit(
    admission: BackgroundAdmission,
    start: () => Promise<RunOutcome>,
    settle?: BackgroundSettlement,
  ): BackgroundRunView {
    const seq = ++this.seq
    const slug = admission.nameSlug ?? runSlugFromText(admission.objective)
    const runId = slug === '' ? `workflow_${seq}` : `workflow_${slug}_${seq}`
    let resolveDone!: () => void
    const done = new Promise<void>(resolve => { resolveDone = resolve })
    const warnings = admission.writesPaths === undefined
      ? []
      : this.crossRunOverlaps(runId, admission.writesPaths)
    const record: BackgroundRecord = {
      runId,
      sessionId: admission.sessionId,
      objective: admission.objective,
      startedAtMs: Date.now(),
      settled: false,
      cancelled: false,
      done,
      resolveDone,
      promise: Promise.resolve(),
      ...admission.writesPaths === undefined ? {} : { writesPaths: admission.writesPaths },
      ...warnings.length === 0 ? {} : { warnings },
      ...settle === undefined ? {} : { settle },
    }
    this.records.set(runId, record)
    record.promise = this.run(record, start)
    return this.viewOf(record)
  }

  private async run(record: BackgroundRecord, start: () => Promise<RunOutcome>): Promise<void> {
    try {
      const outcome = await start()
      record.outcome = outcome
    } catch (error) {
      record.error = redactError(error)
    } finally {
      record.settled = true
      record.finishedAtMs = Date.now()
      record.resolveDone()
      this.announce(record)
      this.prune()
    }
  }

  private announce(record: BackgroundRecord): void {
    const settle = record.settle
    if (settle === undefined) return
    if (record.cancelled) return
    try {
      settle(this.viewOf(record), (record.watchers ?? 0) > 0)
    } catch {
    }
  }

  private prune(): void {
    const finished = [...this.records.values()].filter(record => record.settled)
    if (finished.length <= this.retention) return
    finished
      .sort((left, right) => (left.finishedAtMs ?? 0) - (right.finishedAtMs ?? 0))
      .slice(0, finished.length - this.retention)
      .forEach(record => this.records.delete(record.runId))
  }

  private crossRunOverlaps(runId: string, writesPaths: readonly string[]): string[] {
    if (writesPaths.length === 0) return []
    const out: string[] = []
    for (const record of this.records.values()) {
      if (record.settled) continue
      const theirs = record.writesPaths
      if (theirs === undefined || theirs.length === 0) continue
      const shared: string[] = []
      for (const mine of writesPaths) {
        for (const other of theirs) {
          if (!pathsOverlap(mine, other)) continue
          if (!shared.includes(mine)) shared.push(mine)
        }
      }
      if (shared.length === 0) continue
      out.push(
        `run ${runId} declares writes to ${listPaths(shared)}, overlapping run ${record.runId} `
        + `(started ${new Date(record.startedAtMs).toISOString()}) which declares ${listPaths(theirs)}; `
        + 'the plugin serializes tasks inside one run only, so these two runs can write the same path at the same time '
        + '(nothing was blocked and nothing was queued)',
      )
      if (out.length >= CROSS_RUN_WARNING_LIMIT) break
    }
    return out
  }

  view(runId: string): BackgroundRunView | undefined {
    const record = this.records.get(runId)
    return record === undefined ? undefined : this.viewOf(record)
  }

  list(): BackgroundRunView[] {
    return [...this.records.values()]
      .sort((left, right) => {
        if (left.settled !== right.settled) return left.settled ? 1 : -1
        return right.startedAtMs - left.startedAtMs
      })
      .map(record => this.viewOf(record))
  }

  async wait(runId: string, waitMs: number): Promise<BackgroundRunView | undefined> {
    const record = this.records.get(runId)
    if (record === undefined) return undefined
    if (record.settled || waitMs <= 0) return this.viewOf(record)
    record.watchers = (record.watchers ?? 0) + 1
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      await Promise.race([
        record.done,
        new Promise<void>(resolve => {
          timer = setTimeout(resolve, waitMs)
          timer.unref?.()
        }),
      ])
    } finally {
      if (timer !== undefined) clearTimeout(timer)
      record.watchers = Math.max(0, (record.watchers ?? 1) - 1)
    }
    return this.viewOf(record)
  }

  shutdown(): void {
    for (const record of this.records.values()) {
      if (record.settled) continue
      record.cancelled = true
      record.settled = true
      record.finishedAtMs = Date.now()
      record.resolveDone()
    }
    this.records.clear()
  }

  get activeCount(): number {
    let count = 0
    for (const record of this.records.values()) if (!record.settled) count += 1
    return count
  }

  private viewOf(record: BackgroundRecord): BackgroundRunView {
    const end = record.finishedAtMs ?? Date.now()
    const view: BackgroundRunView = {
      runId: record.runId,
      status: record.settled
        ? record.outcome === undefined ? 'failed' : record.outcome.report.status
        : 'running',
      startedAt: new Date(record.startedAtMs).toISOString(),
      elapsedMs: Math.max(0, end - record.startedAtMs),
      objective: record.objective,
      ...record.sessionId === '' ? {} : { sessionId: record.sessionId },
      ...record.cancelled ? { cancelled: true } : {},
    }
    if (record.outcome !== undefined) view.report = record.outcome.report
    else if (record.error !== undefined) view.error = record.error
    if (record.warnings !== undefined && record.warnings.length > 0) view.warnings = record.warnings
    return view
  }
}

export const CROSS_RUN_WARNING_LIMIT = 3

function listPaths(paths: readonly string[]): string {
  const head = paths.slice(0, 3).join(', ')
  return paths.length <= 3 ? head : `${head} (+${paths.length - 3} more)`
}

export interface DeclaredWriter {
  writesPaths?: string[] | null
}

export function declaredWritePaths(tasks: readonly DeclaredWriter[] | undefined): string[] | undefined {
  if (tasks === undefined || tasks.length === 0) return undefined
  const out: string[] = []
  for (const task of tasks) {
    const declared = task.writesPaths
    if (!Array.isArray(declared)) continue
    for (const path of declared) {
      if (typeof path !== 'string' || path.trim() === '') continue
      if (!out.includes(path)) out.push(path)
    }
  }
  return out.length === 0 ? undefined : out
}
