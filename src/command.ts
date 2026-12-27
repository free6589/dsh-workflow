
import { homedir } from 'node:os'
import type { Context } from '@deepseek-ai/cordis'
import type { Session } from '@deepseek-ai/dsh-session'
import { readModeRecord, setMode } from './mode.js'
import { countOf } from './plural.js'
import { redactError } from './redact.js'
import type { ModeRecord } from './mode.js'
import { isPromptShapedArgument, refuseDiscardedCommandPrompt } from './intake.js'
import { readLatestCheckpointSync, resumeDecision } from './checkpoint/wiring.js'
import { PROGRESS_AGENT_END, PROGRESS_AGENT_START, PROGRESS_GUARDIAN_END, PROGRESS_RUN_END, PROGRESS_RUN_START, normalizeProgressRecord } from './records.js'

export interface WorkflowCommandAgent {
  session?: Session | undefined
  turn?: number | undefined
}

export interface WorkflowCommandInvocation {
  agent: WorkflowCommandAgent
  rawInput: string
}

export interface WorkflowCommandResult {
  kind: 'success' | 'error'
  text: string
}

export interface WorkflowCommandDefinition {
  name: string
  description: string
  input: { hint: string }
  handler: (invocation: WorkflowCommandInvocation) => WorkflowCommandResult | Promise<WorkflowCommandResult>
}

interface CommandsSurface {
  register(definition: WorkflowCommandDefinition): unknown
}

export interface CommandLogger {
  warn?(message: string): void
}

function currentStateText(record: ModeRecord | undefined): string {
  if (record === undefined) return 'no toggle was recorded'
  return `the toggle is still ${record.enabled ? 'on' : 'off'}`
}

function toggleFailureText(reason: string, current: ModeRecord | undefined): string {
  return `DSH Workflow toggle not changed: ${reason}. In this session ${currentStateText(current)}.`
}


export function toggleApplied(wrote: boolean, current: ModeRecord | undefined, enable: boolean): boolean {
  return wrote && current !== undefined && current.enabled === enable
}

export const WORKFLOW_USAGE_TEXT = 'Usage: /workflow [on|off|status]. This text was not sent as a prompt, so nothing ran.'

export interface RunStatusFacts {
  runId?: string
  name?: string
  stopReason?: string
  inFlight: { seq: number, label: string, phase?: string, childId?: string }[]
  guard?: { findings: number, cancelled: boolean }
}

export function readRunStatusFacts(session: Session | undefined): RunStatusFacts {
  const facts: RunStatusFacts = { inFlight: [] }
  if (session === undefined || typeof session.ownEvents !== 'function') return facts
  const started = new Map<number, { label: string, phase?: string, childId?: string }>()
  const settled = new Set<number>()
  let sawGuard = false
  for (const event of session.ownEvents()) {
    const rawType = (event as { type?: unknown }).type
    const data = (event as { data?: Record<string, unknown> }).data
    if (typeof rawType !== 'string' || data === undefined || data === null) continue
    const type = normalizeProgressRecord(rawType)
    if (type === PROGRESS_RUN_START) {
      if (typeof data['runId'] === 'string') facts.runId = data['runId']
      if (typeof data['name'] === 'string') facts.name = data['name']
      delete facts.stopReason
      delete facts.guard
      started.clear()
      settled.clear()
      sawGuard = false
      continue
    }
    if (type === PROGRESS_AGENT_START) {
      const seq = Number(data['seq'])
      if (!Number.isFinite(seq)) continue
      started.set(seq, {
        label: typeof data['label'] === 'string' ? data['label'] : '',
        ...typeof data['phase'] === 'string' ? { phase: data['phase'] } : {},
        ...typeof data['childId'] === 'string' && data['childId'] !== '' ? { childId: data['childId'] } : {},
      })
      continue
    }
    if (type === PROGRESS_AGENT_END) {
      const seq = Number(data['seq'])
      if (Number.isFinite(seq)) settled.add(seq)
      continue
    }
    if (type === PROGRESS_RUN_END) {
      if (typeof data['stopReason'] === 'string') facts.stopReason = data['stopReason']
      continue
    }
    if (type === PROGRESS_GUARDIAN_END) {
      const findings = Number(data['findingCount'])
      const cancelled = data['cancelled'] === true
      if (Number.isFinite(findings)) {
        facts.guard = { findings, cancelled }
        sawGuard = true
      }
    }
  }
  facts.inFlight = [...started.entries()]
    .filter(([seq]) => !settled.has(seq))
    .sort((left, right) => left[0] - right[0])
    .map(([seq, member]) => ({ seq, ...member }))
  if (!sawGuard) delete facts.guard
  return facts
}

function stopWords(stopReason: string | undefined): string {
  if (stopReason === undefined) return 'still running, or it never settled'
  if (stopReason === 'completed') return 'finished on its own terms'
  if (stopReason === 'cancelled') return 'cancelled (by the caller, a deadline, or a plugin unload — see the checkpoint cause)'
  return `stopped with ${stopReason}`
}



function checkpointCauseWords(cause: string): string {
  if (cause === 'cancelled') return 'someone stopped it on purpose'
  if (cause === 'unloaded') return 'the plugin was unloaded while it was running'
  if (cause === 'timeout') return 'it ran out of time'
  return `stopped with ${cause}`
}

function resumeWaitReason(checkpoint: { time: { updatedAtMs: number } }, reason: string): string {
  const age = Math.max(0, Date.now() - checkpoint.time.updatedAtMs)
  return reason.replace(/\b(\d+) ms\b/g, (_all, raw: string) => humanSpan(Number(raw)))
    + ` (age was ${humanSpan(age)})`.replace(/ \(age was \)$/, '')
}

function humanSpan(ms: number): string {
  const safe = Number.isFinite(ms) && ms > 0 ? ms : 0
  if (safe < 60_000) return `${Math.max(1, Math.round(safe / 1_000))} second${Math.round(safe / 1_000) === 1 ? '' : 's'}`
  if (safe < 3_600_000) {
    const minutes = Math.round(safe / 60_000)
    return `${minutes} minute${minutes === 1 ? '' : 's'}`
  }
  const hours = Math.round(safe / 3_600_000)
  return `${hours} hour${hours === 1 ? '' : 's'}`
}





function deploymentWord(reader: (() => string) | undefined): string {
  if (reader === undefined) return 'unknown'
  try {
    return reader() === 'on' ? 'on' : 'off'
  } catch {
    return 'unknown'
  }
}

export function displayCheckpointPath(path: string): string {
  const normalized = path.replace(/\\/g, '/')
  const home = homedir().replace(/\\/g, '/').replace(/\/+$/, '')
  if (home !== '' && normalized.startsWith(home + '/')) return '~/' + normalized.slice(home.length + 1)
  if (!normalized.startsWith('/')) return normalized
  const name = normalized.slice(normalized.lastIndexOf('/') + 1)
  return name === '' ? '…' : '…/' + name
}

export function workflowStatusText(
  session: Session | undefined,
  checkpointDirOverride?: string,
  deploymentDefault?: () => string,
  heartbeats?: string[],
): string {
  if (session === undefined) {
    return 'DSH Workflow status: no session yet. The toggle and the run history belong to a session, so there is nothing to report — send a message first, then /workflow status again.'
  }
  const toggle = readModeRecord(session)
  const facts = readRunStatusFacts(session)
  const sessionId = typeof (session as { id?: unknown } | undefined)?.id === 'string' ? (session as { id: string }).id : undefined
  const latest = readLatestCheckpointSync({
    ...checkpointDirOverride === undefined ? {} : { dir: checkpointDirOverride },
    ...sessionId === undefined ? {} : { sessionId },
    ...facts.runId === undefined ? {} : { runId: facts.runId },
  })
  const lines: string[] = ['DSH Workflow status:']
  lines.push(`- Toggle: ${toggle === undefined
    ? `never set in this session, so runs follow this deployment's default (${deploymentWord(deploymentDefault)})`
    : toggle.enabled ? 'on' : 'off (runs are refused here until it is turned back on)'}`)
  if (heartbeats !== undefined) for (const line of heartbeats) lines.push(`- Heartbeat: ${line}`)
  if (facts.runId === undefined && latest === undefined) {
    lines.push('- Last run: none recorded in this session')
    return lines.join('\n')
  }
  lines.push(`- Last run: ${facts.name ?? latest?.checkpoint.run.name ?? 'unnamed'} (${facts.runId ?? latest?.checkpoint.run.runId ?? 'unknown id'})`)
  lines.push(`- State: ${stopWords(facts.stopReason)}`)
  const stopCause = latest?.checkpoint.run.cause
  if (stopCause !== undefined) lines.push(`- Why it stopped (checkpoint): ${checkpointCauseWords(stopCause)}`)
  const guard = facts.guard
  lines.push(guard === undefined
    ? '- Guard: no guardian settlement recorded for this run'
    : `- Guard: ${countOf(guard.findings, 'finding')}; ${guard.cancelled ? 'it cancelled the run' : 'it never terminated a subagent'}`)
  if (facts.inFlight.length > 0) {
    lines.push(`- Still in flight when the rows ended: ${facts.inFlight.map(member => `${member.childId ?? `#${member.seq}`}${member.phase === undefined ? '' : ` (${member.phase})`}`).join(', ')}`)
  }
  if (latest === undefined) {
    lines.push('- Checkpoint: none readable')
    return lines.join('\n')
  }
  const checkpoint = latest.checkpoint
  const unfinished = checkpoint.tasks.filter(task => task.status !== 'verified').map(task => `${task.id}${task.status === 'pending' ? '' : ` (${task.status})`}`)
  const decision = resumeDecision(checkpoint)
  const writtenAt = new Date(checkpoint.time.updatedAtMs).toISOString()
  const where = displayCheckpointPath(latest.path)
  if (decision.action === 'resume') {
    lines.push(`- Checkpoint: ${checkpoint.run.status} at ${writtenAt} (${where}) — resumable`)
    lines.push('- To continue: send the same request again. The new run carries this checkpoint\'s progress '
      + 'digest into its plan — the engine journals nothing, so tasks are re-planned around what is already '
      + 'verified, not continued mid-task.')
  } else if (decision.action === 'wait') {
    lines.push(`- Checkpoint: ${checkpoint.run.status} at ${writtenAt} (${where}) — not resumable yet`)
    lines.push(`- Why not: ${resumeWaitReason(checkpoint, decision.reason)}`)
    lines.push('- To continue: wait until that process is gone, then run /workflow status again.')
  } else {
    lines.push(`- Checkpoint: ${checkpoint.run.status} at ${writtenAt} (${where}) — not a resume point`)
    lines.push(`- Why not: ${decision.reason}`)
    lines.push('- To continue: send a new request; this run has nothing left to pick up.')
  }
  const running = checkpoint.inFlight ?? []
  if (running.length > 0) {
    lines.push(`- Checkpointed in-flight calls: ${running.map(row => `${row.childId ?? `#${row.seq}`} — ${row.lastStep}`).join('; ')}`)
  }
  lines.push(unfinished.length === 0
    ? '- Unfinished: none; every recorded task verified'
    : `- Unfinished (${unfinished.length}): ${unfinished.join(', ')}`)
  return lines.join('\n')
}

export interface WorkflowCommandOptions {
  heartbeats?: (session: Session | undefined) => Promise<string[]>
  deploymentDefault?: () => string
}


function statusAnswer(
  session: Session | undefined,
  options: WorkflowCommandOptions,
): WorkflowCommandResult | Promise<WorkflowCommandResult> {
  const plain = (): WorkflowCommandResult => ({ kind: 'success', text: workflowStatusText(session, undefined, options.deploymentDefault) })
  if (options.heartbeats === undefined || session === undefined) return plain()
  return options.heartbeats(session).then(
    heartbeats => ({
      kind: 'success',
      text: workflowStatusText(session, undefined, options.deploymentDefault, heartbeats),
    }),
    error => ({
      kind: 'success',
      text: workflowStatusText(session, undefined, options.deploymentDefault, [
        `unknown (the scheduler did not answer: ${redactError(error)})`,
      ]),
    }),
  )
}

export function workflowCommand(logger?: CommandLogger, options: WorkflowCommandOptions = {}): WorkflowCommandDefinition {
  return {
    name: 'workflow',
    description: 'Turn the DSH Workflow on or off, or report the last run',
    input: { hint: '[on|off|status]' },
    handler: ({ agent, rawInput }) => {
      if (typeof rawInput !== 'string') return { kind: 'error', text: WORKFLOW_USAGE_TEXT }
      const arg = rawInput.trim()
      const word = arg.toLowerCase()
      if (word === 'status') return statusAnswer(agent.session, options)
      const enable = arg === '' || word === 'on'
      if (!enable && word !== 'off') {
        return {
          kind: 'error',
          text: isPromptShapedArgument(arg)
            ? refuseDiscardedCommandPrompt(arg).text
            : WORKFLOW_USAGE_TEXT,
        }
      }
      if (agent.session === undefined) {
        return {
          kind: 'error',
          text: `DSH Workflow toggle not changed: no session exists yet, so there is nothing to hold the switch. Send a message first, then /workflow ${enable ? 'on' : 'off'}.`,
        }
      }
      const turn = typeof agent.turn === 'number' && Number.isFinite(agent.turn) ? agent.turn : 0
      const written = setMode(agent.session, {
        v: 1,
        enabled: enable,
        turn,
        setBy: enable ? 'command:/workflow' : 'command:/workflow off',
        ...enable ? { workflowMode: 'full' as const } : {},
      }, logger)
      const current = readModeRecord(agent.session)
      const applied = toggleApplied(written.ok, current, enable)
      if (!applied) {
        return {
          kind: 'error',
          text: toggleFailureText(written.reason ?? 'the session did not record it', current),
        }
      }
      return {
        kind: 'success',
        text: enable
          ? 'DSH Workflow ON — from the next message every turn carries the routing rules: work that changes files, needs more than one step, or needs checking goes to the tool instead of being done inline. The block intake still has its own switch, and messages themselves are never turned into a workflow.'
          : 'DSH Workflow OFF — normal chat, and the tool refuses here until the switch is turned back on (the composer switch, or /workflow on).',
      }
    },
  }
}

export function registerWorkflowCommand(
  ctx: Context,
  logger?: CommandLogger,
  options: WorkflowCommandOptions = {},
): void {
  if (typeof (ctx as { inject?: unknown }).inject !== 'function') return
  ctx.inject(['commands'], (commandCtx) => {
    const commands = (commandCtx as unknown as { commands: CommandsSurface }).commands
    commands.register(workflowCommand(logger, options))
  })
}
