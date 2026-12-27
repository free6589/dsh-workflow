
import { homedir } from 'node:os'
import { join } from 'node:path'
import { openTaskboard, type TaskBoard } from './store.js'
import { TASKBOARD_STORE_FILE, type TaskboardOptions } from './types.js'

export const TASKBOARD_DIR_ENV = 'DSH_WORKFLOW_TASKBOARD_DIR' as const

export interface TaskboardDirectoryOptions {
  dir?: string | undefined
}

export function taskboardDir(options: TaskboardDirectoryOptions = {}): string {
  if (options.dir !== undefined && options.dir.trim() !== '') return options.dir
  const override = process.env[TASKBOARD_DIR_ENV]
  if (override !== undefined && override.trim() !== '') return override
  const home = process.env.DSH_HOME
  const base = home !== undefined && home.trim() !== '' ? home : join(homedir(), '.dsh')
  return join(base, 'taskboards', 'dsh-workflow')
}

export function taskboardFile(options: TaskboardDirectoryOptions = {}): string {
  return join(taskboardDir(options), TASKBOARD_STORE_FILE)
}

export function openDefaultTaskboard(
  options: TaskboardDirectoryOptions & TaskboardOptions = {},
): Promise<TaskBoard> {
  return openTaskboard(taskboardDir(options), {
    lockTimeoutMs: options.lockTimeoutMs,
    lockStaleMs: options.lockStaleMs,
  })
}