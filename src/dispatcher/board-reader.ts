
import { TaskboardError, type TaskBoard } from '../taskboard/store.js'
import type { DispatcherLifecycle, DispatcherTask, TaskReader } from './policy.js'
import type { TaskStatus } from '../taskboard/types.js'

function mapStatus(
  status: TaskStatus,
  detail: string | null,
  owner: string | null,
): { status: DispatcherLifecycle, blockedReason?: string } {
  if (status === 'in_progress') return { status: 'running' }
  if (status === 'failed') {
    if (detail === null) return { status: 'blocked' }
    return { status: 'blocked', blockedReason: detail }
  }
  if (status === 'blocked' && owner === 'dispatcher' && detail !== null) {
    return { status, blockedReason: detail }
  }
  return { status }
}

export function boardReader(board: TaskBoard): TaskReader {
  return {
    has: (id: string): boolean => board.has(id),
    get: (id: string): DispatcherTask | undefined => {
      let record
      try {
        record = board.get(id)
      } catch (error) {
        if (error instanceof TaskboardError && error.code === 'not-found') return undefined
        throw error
      }
      const mapped = mapStatus(record.status, record.detail, record.owner)
      const task: DispatcherTask = {
        id: record.id,
        title: record.title,
        status: mapped.status,
      }
      if (record.owner !== null && record.owner !== 'dispatcher') task.owner = record.owner
      if (mapped.blockedReason !== undefined) task.blockedReason = mapped.blockedReason
      return task
    },
  }
}
