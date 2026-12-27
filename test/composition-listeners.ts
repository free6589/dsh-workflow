import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { UserMessage } from '@deepseek-ai/dsh-llm'

export interface ComposedListener {
  package: string
  provenance: string
  prepend?: boolean
  handler: (payload: ComposedPayload, next: () => Promise<ComposedDecision>) => Promise<ComposedDecision>
}

export interface ComposedPayload {
  agent: ComposedAgent
  messages: UserMessage[]
  turn: number
  step: number
  signal: AbortSignal
}

export type ComposedDecision =
  | { kind: 'reject' }
  | { kind: 'enter'; messages: UserMessage[]; startsRequestSeries?: true }

export interface ComposedAgent {
  id: string
  session: { id: string; header: { id: string; origin?: string; parentSession?: string; agentPreset?: string } }
}

export function message(text: string, kind: string, extra: Record<string, unknown> = {}): UserMessage {
  return createUserMessage({
    content: [{ type: 'text', text }],
    source: { kind, ...extra } as never,
  }) as UserMessage
}

export interface ComposedEffects {
  observed: { package: string; kind: string }[]
  appended: { package: string; kind: string; text: string }[]
  effects: { package: string; effect: string; detail?: string }[]
}

function appendContext(
  effects: ComposedEffects,
  pkg: string,
  decision: ComposedDecision,
  text: string,
  kind: string,
): ComposedDecision {
  if (decision.kind === 'reject') return decision
  effects.appended.push({ package: pkg, kind, text })
  return { ...decision, messages: [...decision.messages, message(text, kind)] }
}

export function archivedSessionGate(effects: ComposedEffects, archived: string[], sessions: Map<string, ComposedAgent['session']>): ComposedListener {
  const underArchived = (agent: ComposedAgent): boolean => {
    const seen = new Set<string>()
    let header: ComposedAgent['session']['header'] | undefined = agent.session.header
    while (header !== undefined && !seen.has(header.id)) {
      if (archived.includes(header.id)) return true
      seen.add(header.id)
      if (header.origin !== 'subagent' || header.parentSession === undefined) return false
      const parent = sessions.get(header.parentSession)
      if (parent === undefined) return archived.includes(header.parentSession)
      header = parent.header
    }
    return false
  }
  return {
    package: 'dsh-api-session-controller',
    provenance: 'lib/index.js:2516',
    handler: (payload, next) => {
      if (underArchived(payload.agent)) {
        effects.effects.push({ package: 'dsh-api-session-controller', effect: 'reject-archived' })
        return Promise.resolve({ kind: 'reject' })
      }
      return next()
    },
  }
}

export function goalRoundDriver(effects: ComposedEffects): ComposedListener {
  return {
    package: 'dsh-goal-round-driver',
    provenance: 'lib/index.js:291',
    handler: async (payload, next) => {
      const submitted = payload.messages.find(message => {
        const source = message.source as { kind?: string; round?: number } | undefined
        return source?.kind === 'goal' && (source.round ?? 0) > 0
      })
      if (submitted === undefined) return next()
      const decision = await next()
      effects.observed.push({ package: 'dsh-goal-round-driver', kind: decision.kind })
      if (payload.signal.aborted) return decision
      if (decision.kind === 'reject') {
        effects.effects.push({
          package: 'dsh-goal-round-driver',
          effect: 'goal-blocked',
          detail: 'prompt-rejected',
        })
        return decision
      }
      effects.effects.push({ package: 'dsh-goal-round-driver', effect: 'starts-request-series' })
      return { ...decision, startsRequestSeries: true }
    },
  }
}

export function planMode(effects: ComposedEffects, active: boolean): ComposedListener {
  return {
    package: 'dsh-plan-mode',
    provenance: 'lib/index.js:151',
    handler: async (payload, next) => {
      const decision = await next()
      effects.observed.push({ package: 'dsh-plan-mode', kind: decision.kind })
      if (decision.kind === 'reject' || payload.signal.aborted || !active) return decision
      return appendContext(effects, 'dsh-plan-mode', decision, 'plan mode is active', 'plan/mode')
    },
  }
}

export function compactionBasic(effects: ComposedEffects): ComposedListener {
  return {
    package: 'dsh-compaction-basic',
    provenance: 'lib/index.js:839',
    handler: async (payload, next) => {
      if (!payload.signal.aborted) {
        effects.effects.push({ package: 'dsh-compaction-basic', effect: 'compact-if-needed' })
      }
      return next()
    },
  }
}

export function agentInstructions(effects: ComposedEffects): ComposedListener {
  return {
    package: 'dsh-agent-instructions',
    provenance: 'lib/index.js:1406',
    handler: async (payload, next) => {
      const decision = await next()
      effects.observed.push({ package: 'dsh-agent-instructions', kind: decision.kind })
      if (decision.kind === 'reject') return decision
      if (payload.step === 1 && decision.messages.length === 0) return decision
      return appendContext(effects, 'dsh-agent-instructions', decision, 'workspace instructions', 'agent-instructions')
    },
  }
}

export function sessionReference(effects: ComposedEffects): ComposedListener {
  return {
    package: 'dsh-session-reference',
    provenance: 'lib/index.js:470',
    prepend: true,
    handler: async (_payload, next) => {
      const decision = await next()
      effects.observed.push({ package: 'dsh-session-reference', kind: decision.kind })
      if (decision.kind === 'reject') return decision
      return appendContext(effects, 'dsh-session-reference', decision, 'session reference snapshot', 'session-reference')
    },
  }
}

export function toolSkill(effects: ComposedEffects): ComposedListener[] {
  return [{
    package: 'dsh-tool-skill',
    provenance: 'lib/index.js:896',
    handler: async (_payload, next) => {
      const decision = await next()
      effects.observed.push({ package: 'dsh-tool-skill', kind: decision.kind })
      if (decision.kind === 'reject') return decision
      return appendContext(effects, 'dsh-tool-skill', decision, 'skill content', 'skill-invocation')
    },
  }, {
    package: 'dsh-tool-skill',
    provenance: 'lib/index.js:931',
    handler: async (_payload, next) => {
      const decision = await next()
      effects.observed.push({ package: 'dsh-tool-skill', kind: decision.kind })
      if (decision.kind === 'reject') return decision
      return appendContext(effects, 'dsh-tool-skill', decision, 'skill catalog', 'skill-catalog')
    },
  }]
}

export function timeContext(effects: ComposedEffects): ComposedListener {
  return {
    package: 'dsh-time-context',
    provenance: 'lib/index.js:215',
    handler: async (payload, next) => {
      const decision = await next()
      effects.observed.push({ package: 'dsh-time-context', kind: decision.kind })
      if (decision.kind === 'reject' || payload.signal.aborted) return decision
      return appendContext(effects, 'dsh-time-context', decision, 'current time', 'time-context')
    },
  }
}

export function tmuxContext(effects: ComposedEffects): ComposedListener {
  return {
    package: 'dsh-tmux-context',
    provenance: 'lib/index.js:2265',
    handler: async (payload, next) => {
      const decision = await next()
      effects.observed.push({ package: 'dsh-tmux-context', kind: decision.kind })
      if (decision.kind === 'reject' || payload.signal.aborted || payload.step !== 1) return decision
      return appendContext(effects, 'dsh-tmux-context', decision, 'tmux reading', 'tmux-context')
    },
  }
}

export function repeatToolReminder(effects: ComposedEffects): ComposedListener {
  return {
    package: 'dsh-repeat-tool-reminder',
    provenance: 'lib/index.js:2261',
    handler: (payload, next) => {
      if (payload.messages.some(message => (message.source as { kind?: string }).kind === 'user')) {
        effects.effects.push({ package: 'dsh-repeat-tool-reminder', effect: 'reset-chains' })
      }
      return next()
    },
  }
}

export function sessionCheckpointPolicy(effects: ComposedEffects): ComposedListener {
  return {
    package: 'dsh-session-checkpoint-policy',
    provenance: 'lib/index.js:72',
    handler: async (_payload, next) => {
      effects.effects.push({ package: 'dsh-session-checkpoint-policy', effect: 'flush-session' })
      return next()
    },
  }
}

export function authContext(effects: ComposedEffects): ComposedListener {
  return {
    package: 'dsh-client-connection',
    provenance: 'fixture-only: stands in for the remaining context appenders',
    handler: async (_payload, next) => {
      const decision = await next()
      if (decision.kind === 'reject') return decision
      return appendContext(effects, 'dsh-client-connection', decision, 'runtime context', 'runtime-context')
    },
  }
}

export function inTreeListeners(effects: ComposedEffects, options: { archived?: string[]; sessions?: Map<string, ComposedAgent['session']>; planModeActive?: boolean; listenerOrder?: 'goal-driver-outer' | 'archived-outer' } = {}): ComposedListener[] {
  const archived = archivedSessionGate(effects, options.archived ?? [], options.sessions ?? new Map())
  const driver = goalRoundDriver(effects)
  const order = options.listenerOrder === 'goal-driver-outer' ? [driver, archived] : [archived, driver]
  return [
    sessionReference(effects),
    ...order,
    compactionBasic(effects),
    planMode(effects, options.planModeActive ?? true),
    timeContext(effects),
    tmuxContext(effects),
    ...toolSkill(effects),
    repeatToolReminder(effects),
    sessionCheckpointPolicy(effects),
    agentInstructions(effects),
    authContext(effects),
  ]
}
