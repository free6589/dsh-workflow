
export type DispatcherLifecycle = 'pending' | 'running' | 'completed' | 'blocked'

export type DispatcherOp = 'create' | 'update-pending' | 'reassign' | 'mark-blocked'

export interface DispatcherTask {
  id: string
  title: string
  status: DispatcherLifecycle
  owner?: string
  creator?: string
  objective?: string
  blockedReason?: string
  queueSeq?: number
  verdict?: 'pass' | 'fail'
}

export type DispatcherTaskPatch = {
  [K in keyof DispatcherTask]?: DispatcherTask[K] | undefined
}

export interface TaskReader {
  get(id: string): DispatcherTask | undefined
  has(id: string): boolean
}

export type DispatcherIntent =
  | {
      op: 'create'
      id: string
      title: string
      objective?: string
      owner?: string
      creator?: string
    }
  | { op: 'update-pending'; id: string; title?: string; objective?: string }
  | { op: 'reassign'; id: string; owner: string; reason?: string }
  | { op: 'mark-blocked'; id: string; reason: string }

export type DispatcherEffect =
  | { kind: 'insert'; task: DispatcherTask }
  | { kind: 'patch'; id: string; patch: DispatcherTaskPatch }

export type DispatcherRefusalCode =
  | 'forbidden:completed-immutable'
  | 'forbidden:running-immutable'
  | 'forbidden:verdict-immutable'
  | 'invalid:unknown-op'
  | 'invalid:task-missing'
  | 'invalid:duplicate-id'
  | 'invalid:not-pending'
  | 'invalid:already-blocked'
  | 'invalid:bad-intent'
  | 'invalid:bad-address'
  | 'invalid:session-inactive'

export type DispatcherDecision =
  | { ok: true; op: DispatcherOp; id: string; effect: DispatcherEffect }
  | { ok: false; op: string; id?: string; code: DispatcherRefusalCode; message: string }

export const DISPATCHER_OPS: readonly DispatcherOp[] = [
  'create',
  'update-pending',
  'reassign',
  'mark-blocked',
]

const ADDRESS_MAX_CHARS = 200
const ADDRESS_SEGMENT_MAX_CHARS = 64
const ADDRESS_SEGMENT = /^[a-z0-9][a-z0-9-]*$/

function isPathWithDepth(value: string, minSegments: number): boolean {
  if (value.length === 0 || value.length > ADDRESS_MAX_CHARS) return false
  const segments = value.split('/')
  return (
    segments.length >= minSegments &&
    segments.every(
      segment => segment.length > 0 && segment.length <= ADDRESS_SEGMENT_MAX_CHARS && ADDRESS_SEGMENT.test(segment),
    )
  )
}

export function isAddressPath(value: string): boolean {
  return isPathWithDepth(value, 1)
}

export function isFullSubagentPath(value: string): boolean {
  return isPathWithDepth(value, 2)
}

export function resultRecipient(task: DispatcherTask): string | undefined {
  return task.creator ?? task.owner
}

function refusal(
  op: string,
  code: DispatcherRefusalCode,
  message: string,
  id?: string,
): DispatcherDecision {
  return {
    ok: false,
    op,
    ...(id === undefined ? {} : { id }),
    code,
    message,
  }
}

function carriesVerdict(intent: Record<string, unknown>): boolean {
  if (Object.prototype.hasOwnProperty.call(intent, 'verdict')) return true
  const patch = intent['patch']
  return (
    typeof patch === 'object' &&
    patch !== null &&
    Object.prototype.hasOwnProperty.call(patch, 'verdict')
  )
}

function completedRefusal(op: string, id: string): DispatcherDecision {
  return refusal(
    op,
    'forbidden:completed-immutable',
    `dispatcher refused ${op} on task "${id}": completed tasks are immutable (已完成任务不可修改)`,
    id,
  )
}

function runningRefusal(op: string, id: string): DispatcherDecision {
  return refusal(
    op,
    'forbidden:running-immutable',
    `dispatcher refused ${op} on task "${id}": running tasks cannot be modified (正在跑的任务不可修改)`,
    id,
  )
}

function verdictRefusal(op: string, id?: string): DispatcherDecision {
  return refusal(
    op,
    'forbidden:verdict-immutable',
    `dispatcher refused ${op}${id === undefined ? '' : ` on task "${id}"`}: the verdict belongs to the verifier and the dispatcher must never write it (不可改写 verifier 的 verdict)`,
    id,
  )
}

function addressRefusal(
  op: string,
  field: 'owner' | 'creator',
  value: string,
  id?: string,
): DispatcherDecision {
  return refusal(
    op,
    'invalid:bad-address',
    `dispatcher refused ${op}${id === undefined ? '' : ` on task "${id}"`}: ${field} "${value}" is not a full subagent path (要写全路径，例如 lead/worker-1)`,
    id,
  )
}

export function decideIntent(read: TaskReader, intent: DispatcherIntent): DispatcherDecision {
  if (carriesVerdict(intent as unknown as Record<string, unknown>)) {
    return verdictRefusal(intent.op, 'id' in intent ? String(intent.id) : undefined)
  }
  switch (intent.op) {
    case 'create': {
      if (intent.id.trim() === '' || intent.title.trim() === '') {
        return refusal(intent.op, 'invalid:bad-intent', 'dispatcher refused create: id and title must be non-empty', intent.id)
      }
      if (read.has(intent.id)) {
        return refusal(intent.op, 'invalid:duplicate-id', `dispatcher refused create: task "${intent.id}" already exists`, intent.id)
      }
      if (intent.owner !== undefined && !isFullSubagentPath(intent.owner)) {
        return addressRefusal(intent.op, 'owner', intent.owner, intent.id)
      }
      if (intent.creator !== undefined && !isAddressPath(intent.creator)) {
        return addressRefusal(intent.op, 'creator', intent.creator, intent.id)
      }
      return {
        ok: true,
        op: 'create',
        id: intent.id,
        effect: {
          kind: 'insert',
          task: {
            id: intent.id,
            title: intent.title,
            status: 'pending',
            ...(intent.objective === undefined ? {} : { objective: intent.objective }),
            ...(intent.owner === undefined ? {} : { owner: intent.owner }),
            ...(intent.creator === undefined ? {} : { creator: intent.creator }),
          },
        },
      }
    }
    case 'update-pending': {
      const current = read.get(intent.id)
      if (current === undefined) {
        return refusal(intent.op, 'invalid:task-missing', `dispatcher refused update-pending: task "${intent.id}" does not exist`, intent.id)
      }
      if (current.status === 'completed') return completedRefusal(intent.op, intent.id)
      if (current.status === 'running') return runningRefusal(intent.op, intent.id)
      if (current.status !== 'pending') {
        return refusal(intent.op, 'invalid:not-pending', `dispatcher refused update-pending on task "${intent.id}": only pending (not started) tasks can be edited; blocked tasks go through reassign (只能修改未开始任务)`, intent.id)
      }
      if (intent.title === undefined && intent.objective === undefined) {
        return refusal(intent.op, 'invalid:bad-intent', `dispatcher refused update-pending on task "${intent.id}": nothing to update (title or objective required)`, intent.id)
      }
      return {
        ok: true,
        op: 'update-pending',
        id: intent.id,
        effect: {
          kind: 'patch',
          id: intent.id,
          patch: {
            ...(intent.title === undefined ? {} : { title: intent.title }),
            ...(intent.objective === undefined ? {} : { objective: intent.objective }),
          },
        },
      }
    }
    case 'reassign': {
      const current = read.get(intent.id)
      if (current === undefined) {
        return refusal(intent.op, 'invalid:task-missing', `dispatcher refused reassign: task "${intent.id}" does not exist`, intent.id)
      }
      if (current.status === 'completed') return completedRefusal(intent.op, intent.id)
      if (current.status === 'running') return runningRefusal(intent.op, intent.id)
      if (!isFullSubagentPath(intent.owner)) {
        return addressRefusal(intent.op, 'owner', intent.owner, intent.id)
      }
      const patch: DispatcherTaskPatch = { owner: intent.owner }
      if (current.status === 'blocked') {
        patch.status = 'pending'
        patch.blockedReason = undefined
      }
      return { ok: true, op: 'reassign', id: intent.id, effect: { kind: 'patch', id: intent.id, patch } }
    }
    case 'mark-blocked': {
      const current = read.get(intent.id)
      if (current === undefined) {
        return refusal(intent.op, 'invalid:task-missing', `dispatcher refused mark-blocked: task "${intent.id}" does not exist`, intent.id)
      }
      if (current.status === 'completed') return completedRefusal(intent.op, intent.id)
      if (current.status === 'running') return runningRefusal(intent.op, intent.id)
      if (current.status === 'blocked') {
        return refusal(
          intent.op,
          'invalid:already-blocked',
          `dispatcher refused mark-blocked on task "${intent.id}": it is already blocked; use reassign to return it to pending before another attempt`,
          intent.id,
        )
      }
      if (intent.reason.trim() === '') {
        return refusal(intent.op, 'invalid:bad-intent', `dispatcher refused mark-blocked on task "${intent.id}": reason must be non-empty`, intent.id)
      }
      return {
        ok: true,
        op: 'mark-blocked',
        id: intent.id,
        effect: { kind: 'patch', id: intent.id, patch: { status: 'blocked', blockedReason: intent.reason } },
      }
    }
  }
}

export function decideRawIntent(read: TaskReader, raw: Record<string, unknown>): DispatcherDecision {
  const op = raw['op']
  const id = typeof raw['id'] === 'string' ? (raw['id'] as string) : undefined
  if (op === 'set-verdict' || op === 'verdict' || op === 'write-verdict' || carriesVerdict(raw)) {
    return verdictRefusal(typeof op === 'string' ? op : String(op), id)
  }
  if (typeof op !== 'string' || !(DISPATCHER_OPS as readonly string[]).includes(op)) {
    return refusal(
      typeof op === 'string' ? op : String(op),
      'invalid:unknown-op',
      `dispatcher refused ${String(op)}: unknown operation (白名单只允许 create / update-pending / reassign / mark-blocked)`,
      id,
    )
  }
  if (id === undefined || id.trim() === '') {
    return refusal(op, 'invalid:bad-intent', `dispatcher refused ${op}: id must be a non-empty string`)
  }
  const text = (key: string): string | undefined =>
    typeof raw[key] === 'string' ? (raw[key] as string) : undefined
  switch (op as DispatcherOp) {
    case 'create': {
      const title = text('title')
      if (title === undefined) {
        return refusal(op, 'invalid:bad-intent', `dispatcher refused create on task "${id}": title is required`, id)
      }
      return decideIntent(read, {
        op: 'create',
        id,
        title,
        ...(text('objective') === undefined ? {} : { objective: text('objective') as string }),
        ...(text('owner') === undefined ? {} : { owner: text('owner') as string }),
        ...(text('creator') === undefined ? {} : { creator: text('creator') as string }),
      })
    }
    case 'update-pending':
      return decideIntent(read, {
        op: 'update-pending',
        id,
        ...(text('title') === undefined ? {} : { title: text('title') as string }),
        ...(text('objective') === undefined ? {} : { objective: text('objective') as string }),
      })
    case 'reassign': {
      const owner = text('owner')
      if (owner === undefined) {
        return refusal(op, 'invalid:bad-intent', `dispatcher refused reassign on task "${id}": owner is required`, id)
      }
      return decideIntent(read, {
        op: 'reassign',
        id,
        owner,
        ...(text('reason') === undefined ? {} : { reason: text('reason') as string }),
      })
    }
    case 'mark-blocked': {
      const reason = text('reason')
      if (reason === undefined) {
        return refusal(op, 'invalid:bad-intent', `dispatcher refused mark-blocked on task "${id}": reason is required`, id)
      }
      return decideIntent(read, { op: 'mark-blocked', id, reason })
    }
  }
}
