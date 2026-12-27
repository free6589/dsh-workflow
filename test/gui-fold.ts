export interface PanelEvent {
  readonly type: string
  readonly data: Readonly<Record<string, unknown>>
}

export interface FoldedMember {
  seq: number
  label: string
  status: string
}

export interface FoldedPhase {
  key: string
  phase: string | null
  members: FoldedMember[]
}

export interface FoldedNode {
  name: string
  status: string
  phases: FoldedPhase[]
  members: FoldedMember[]
}

function workflowPhaseKey(phase: string | null): string {
  return phase === null ? 'missing' : `value:${phase.length}:${phase}`
}

function statusFromStopReason(stopReason: string): string {
  switch (stopReason) {
    case 'completed': return 'completed'
    case 'cancelled': return 'cancelled'
    case 'error': return 'failed'
    default: return stopReason
  }
}

function statusFromOutcome(outcome: string): string {
  switch (outcome) {
    case 'completed': return 'completed'
    case 'cancelled': return 'cancelled'
    case 'failed': return 'failed'
    default: return outcome
  }
}

export function foldLikeTheGui(events: readonly PanelEvent[]): FoldedNode | undefined {
  let node: { name: string, members: { seq: number, label: string, phase: string | null, outcome?: string }[] } | undefined
  let stopReason: string | undefined
  for (const event of events) {
    if (event.type === 'plugin:dsh-workflow/progress/run-start') {
      node = { name: String(event.data.name ?? ''), members: [] }
      continue
    }
    if (node === undefined) continue
    if (event.type === 'plugin:dsh-workflow/progress/agent-start') {
      node.members.push({
        seq: Number(event.data.seq),
        label: String(event.data.label ?? ''),
        phase: typeof event.data.phase === 'string' ? event.data.phase : null,
      })
      continue
    }
    if (event.type === 'plugin:dsh-workflow/progress/agent-end') {
      node.members = node.members.map(member => member.seq === Number(event.data.seq)
        ? { ...member, outcome: String(event.data.outcome ?? 'failed') }
        : member)
      continue
    }
    if (event.type === 'plugin:dsh-workflow/progress/run-end') stopReason = String(event.data.stopReason ?? 'error')
  }
  if (node === undefined) return undefined
  const phases = new Map<string, FoldedPhase>()
  const members: FoldedMember[] = []
  for (const member of node.members) {
    const key = workflowPhaseKey(member.phase)
    let group = phases.get(key)
    if (group === undefined) {
      group = { key, phase: member.phase, members: [] }
      phases.set(key, group)
    }
    const row = {
      seq: member.seq,
      label: member.label,
      status: member.outcome === undefined ? 'running' : statusFromOutcome(member.outcome),
    }
    group.members.push(row)
    members.push(row)
  }
  return {
    name: node.name,
    status: stopReason === undefined ? 'running' : statusFromStopReason(stopReason),
    phases: [...phases.values()],
    members,
  }
}

export function foldVerified(node: FoldedNode | undefined): boolean {
  return node !== undefined && node.status === 'completed'
}
