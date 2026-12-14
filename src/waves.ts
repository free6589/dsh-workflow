/**
 * Wave bookkeeping shared by the report renderer and the human delivery layer.
 *
 * The wave scheduler itself lives in the generated workflow script (`src/script.ts`),
 * because that is the only place that can see a child call. This module is the host
 * half: the wave ceiling the script also enforces, and the one sentence a single-wave
 * report has to carry (A5).
 *
 * "Single wave" covers two different runs that look alike in a report: a plan with one
 * task (nothing to split) and a plan whose tasks could not run together (a dependency
 * chain, or write paths that overlap in the one shared working directory). Saying only
 * "1 wave" leaves a reader unable to tell a small job from a jammed one, which is why
 * the reason is part of the rendered report instead of a guess a reader has to make.
 */

import { normalizeWritesPaths, tasksConflict } from './paths.js'

/** Maximum waves a plan may declare. The script enforces the same number. */
export const WAVE_LIMIT = 8

/** Why a plan is a single wave, as the one sentence a report appends. */
export type SingleWaveCause = 'single-task' | 'dependency-chain' | 'write-overlap' | 'planned'

/** The minimum a task row must expose for {@link singleWaveCause}. */
export interface WaveReasonTask {
  readonly writesPaths: string[] | null
  readonly dependsOn?: readonly string[]
}

/**
 * Classify why one plan is a single wave.
 *
 * The order matters: one task is a fact about the objective, a declared dependency is
 * a fact about the plan, and an overlap or an unknown path is a fact about the working
 * directory. The first fact that explains it wins, so the sentence names the closest
 * cause instead of the most general one.
 * @param tasks - plan tasks, in plan order.
 * @param waveCount - waves the plan actually has (absent reads as one).
 * @returns the cause, or undefined when the plan really has more than one wave.
 */
export function singleWaveCause(
  tasks: readonly WaveReasonTask[],
  waveCount: number | undefined,
): SingleWaveCause | undefined {
  const waves = waveCount === undefined ? 1 : Math.max(1, Math.trunc(waveCount))
  if (waves > 1) return undefined
  // No tasks means no plan, which is not a plan that chose one wave: a failed run used to
  // print "Single wave because the objective is one indivisible unit" under a `Plan: no
  // plan; 0 task(s)` line, explaining a split that never existed.
  if (tasks.length === 0) return undefined
  if (tasks.length === 1) return 'single-task'
  if (tasks.some(task => (task.dependsOn ?? []).length > 0)) return 'dependency-chain'
  // An undeclared path set (`null`) may write anything, so two such tasks cannot be
  // assumed independent — the scheduler serializes them for the same reason.
  const unknown = tasks.filter(task => task.writesPaths === null)
  if (unknown.length > 1) return 'write-overlap'
  for (let i = 0; i < tasks.length; i += 1) {
    for (let j = i + 1; j < tasks.length; j += 1) {
      const left = tasks[i]!.writesPaths
      const right = tasks[j]!.writesPaths
      if (left === null || right === null) return 'write-overlap'
      // Report-side overlap uses the same rule as the scheduler (src/paths.ts):
      // declared lists are normalized first, and a declaration that normalizes to
      // nothing usable (`undefined`) is "unknown" — it conflicts with everything,
      // the same conservative treatment the scheduler gives it. Only `[]` (writes
      // nothing) is parallel-safe.
      const normalLeft = normalizeWritesPaths(left)
      const normalRight = normalizeWritesPaths(right)
      if (normalLeft === undefined || normalRight === undefined) return 'write-overlap'
      if (tasksConflict(normalLeft, normalRight)) return 'write-overlap'
    }
  }
  return 'planned'
}

/**
 * The one sentence a single-wave report carries, in the reader's language.
 *
 * A one-task plan also gets a sentence, because "we did not split it" is a decision a
 * reader is entitled to see; a multi-wave plan gets nothing (there is nothing to
 * explain).
 * @param cause - result of {@link singleWaveCause}.
 * @param language - copy language.
 * @returns the sentence, without a trailing newline.
 */
export function singleWaveReason(cause: SingleWaveCause, language: 'zh' | 'en' = 'zh'): string {
  switch (cause) {
    case 'single-task':
      return language === 'en'
        ? 'Single wave because the objective is one indivisible unit: splitting it would only add a hand-off.'
        : '单线执行，因为这件事本身无法再拆：再拆只会多一道交接。'
    case 'dependency-chain':
      return language === 'en'
        ? 'Single wave because the tasks declare dependencies on earlier work, so they have to run in order.'
        : '单线执行，因为任务之间声明了依赖，必须先做的做完才能接着做。'
    case 'write-overlap':
      return language === 'en'
        ? 'Single wave because the tasks write the same paths in one shared directory, so running them together would corrupt each other\'s work.'
        : '单线执行，因为多个任务要在同一个目录里写同一批文件，同时跑会互相覆盖。'
    case 'planned':
    default:
      return language === 'en'
        ? 'Single wave because the planner found no honest independent split for this objective.'
        : '单线执行，因为规划时找不到既独立又诚实的拆法。'
  }
}

/**
 * The sentence for a plan, or undefined when it has nothing to explain.
 * @param tasks - plan tasks, in plan order.
 * @param waveCount - waves the plan declares.
 * @param language - copy language.
 * @returns the sentence, or undefined for a multi-wave plan.
 */
export function planWaveReason(
  tasks: readonly WaveReasonTask[],
  waveCount: number | undefined,
  language: 'zh' | 'en' = 'zh',
  /**
   * Where the plan came from. `unavailable` is accepted and treated as "not a planner's
   * measurement", because that is exactly what it is.
   */
  source?: 'planner' | 'caller' | 'fallback' | 'unavailable',
): string | undefined {
  const cause = singleWaveCause(tasks, waveCount)
  if (cause === undefined) return undefined
  // `planned` is the sentence for "a planner looked and found no honest split". A plan the
  // caller supplied, or one that fell back after planning failed, has no such measurement
  // behind it, and the catch-all told the reader one was made.
  if (cause === 'planned' && source !== undefined && source !== 'planner') {
    return source === 'caller'
      ? (language === 'en'
        ? 'Single wave because the caller supplied the whole plan as one wave.'
        : '单线执行：这一波的任务是调用方直接给的。')
      : (language === 'en'
        ? 'Single wave because the plan is a degraded fallback, not a measured split.'
        : '单线执行：这是规划失败后的降级计划，不是量出来的拆法。')
  }
  return singleWaveReason(cause, language)
}
