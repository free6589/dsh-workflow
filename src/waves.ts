
import { normalizeWritesPaths, tasksConflict } from './paths.js'

export const WAVE_LIMIT = 8

export type SingleWaveCause = 'single-task' | 'dependency-chain' | 'write-overlap' | 'planned'

export interface WaveReasonTask {
  readonly writesPaths: string[] | null
  readonly dependsOn?: readonly string[]
}

export function singleWaveCause(
  tasks: readonly WaveReasonTask[],
  waveCount: number | undefined,
): SingleWaveCause | undefined {
  const waves = waveCount === undefined ? 1 : Math.max(1, Math.trunc(waveCount))
  if (waves > 1) return undefined
  if (tasks.length === 0) return undefined
  if (tasks.length === 1) return 'single-task'
  if (tasks.some(task => (task.dependsOn ?? []).length > 0)) return 'dependency-chain'
  const unknown = tasks.filter(task => task.writesPaths === null)
  if (unknown.length > 1) return 'write-overlap'
  for (let i = 0; i < tasks.length; i += 1) {
    for (let j = i + 1; j < tasks.length; j += 1) {
      const left = tasks[i]!.writesPaths
      const right = tasks[j]!.writesPaths
      if (left === null || right === null) return 'write-overlap'
      const normalLeft = normalizeWritesPaths(left)
      const normalRight = normalizeWritesPaths(right)
      if (normalLeft === undefined || normalRight === undefined) return 'write-overlap'
      if (tasksConflict(normalLeft, normalRight)) return 'write-overlap'
    }
  }
  return 'planned'
}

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

export function planWaveReason(
  tasks: readonly WaveReasonTask[],
  waveCount: number | undefined,
  language: 'zh' | 'en' = 'zh',
  source?: 'planner' | 'caller' | 'fallback' | 'unavailable',
): string | undefined {
  const cause = singleWaveCause(tasks, waveCount)
  if (cause === undefined) return undefined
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
