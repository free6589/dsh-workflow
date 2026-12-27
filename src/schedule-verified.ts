
import type { Session } from '@deepseek-ai/dsh-session'
import type { UserMessage } from '@deepseek-ai/dsh-llm'
import { isDelegatedSession, languageOf } from './force-team.js'
import type { ForceTeamLang } from './force-team.js'
import { redactError } from './redact.js'
import type { ResolvedConfig } from './types.js'

type PreStepDecision = { kind: 'enter', messages: UserMessage[], startsRequestSeries?: true }

export interface ScheduleVerifiedPayload {
  agent?: { session?: Session } | undefined
  messages?: UserMessage[] | undefined
}

interface MessageLike {
  content?: unknown
  source?: unknown
}

function messageText(message: MessageLike): string {
  const content = message.content
  if (!Array.isArray(content)) return ''
  const parts: string[] = []
  for (const part of content) {
    const block = part as { type?: unknown, text?: unknown }
    if (block?.type === 'text' && typeof block.text === 'string') parts.push(block.text)
  }
  return parts.join('\n').trim()
}

function instructionEn(toolName: string): string {
  return [
    'Scheduled delivery: this turn was started by the scheduler, not typed by a person, so nobody is watching it finish.',
    `Run what it asks for as a verified workflow: call ${toolName} with the delivery's own text as the objective, and give every outcome it must reach a testable acceptance check.`,
    "Answer with that run's report, not with a summary of your own.",
    'Every acceptance criterion needs its own result and non-empty evidence; a pass with no evidence is not a pass, and a check nobody ran is not evidence.',
    'If no run can be started, say so and name the reason instead of answering from memory.',
  ].join(' ')
}

function instructionZh(toolName: string): string {
  return [
    '定时投递：这一轮由调度器发起，不是人打的字，没人在旁边等结果。',
    `把它要做的事当成一次带验证的工作流来跑：调用 ${toolName}，以这次投递的原文作为目标，每条要达成的结果都配一条可检验的验收条件。`,
    '用这次运行的报告作答，不要拿你自己写的摘要顶替。',
    '每条验收都要有自己的结果和非空证据；没有证据的「通过」不算通过，没人跑过的检查不算证据。',
    '起不了这次运行，就直接说清楚原因，不要凭记忆作答。',
  ].join(' ')
}

export function scheduleVerifiedInstruction(lang: ForceTeamLang, toolName: string): string {
  return lang === 'en' ? instructionEn(toolName) : instructionZh(toolName)
}

export function isScheduleDelivery(message: MessageLike | null | undefined): boolean {
  if (message === null || message === undefined) return false
  const source = (message as { source?: unknown }).source as { kind?: unknown } | undefined
  return source?.kind === 'schedule'
}

export function withScheduleVerifiedInstruction(
  message: UserMessage,
  lang: ForceTeamLang,
  toolName: string,
): UserMessage {
  return {
    ...message,
    content: [...message.content, { type: 'text', text: scheduleVerifiedInstruction(lang, toolName) }],
  }
}

export interface ScheduleVerifiedInput {
  ctx: { on?: unknown }
  logger: { warn(message: string): void }
  enabled: boolean
  config: ResolvedConfig
  readConfig?: (() => ResolvedConfig) | undefined
  scheduleAvailable?: (() => boolean) | undefined
}

export function installScheduleVerified(input: ScheduleVerifiedInput): () => void {
  const { ctx, logger, enabled } = input
  if (enabled !== true) return () => {}
  if (typeof ctx.on !== 'function') return () => {}
  const host = ctx as unknown as { on: (event: string, handler: unknown) => unknown }

  const scope = (): ResolvedConfig => {
    if (input.readConfig === undefined) return input.config
    try {
      return input.readConfig()
    } catch {
      return input.config
    }
  }

  const schedulePresent = (): boolean => {
    if (input.scheduleAvailable === undefined) return true
    try {
      return input.scheduleAvailable()
    } catch (error) {
      logger.warn(`schedule-verified: could not tell whether this Host composes Schedule, appending nothing: ${redactError(error)}`)
      return false
    }
  }

  const handle = async (payload: ScheduleVerifiedPayload, next: () => Promise<PreStepDecision>): Promise<unknown> => {
    const decision = await next()
    if (decision === null || decision === undefined || decision.kind !== 'enter') return decision
    const live = scope()
    if (live.scheduleVerifiedWork !== true) return decision
    if (!schedulePresent()) return decision
    if (isDelegatedSession(payload.agent?.session)) return decision
    const messages = Array.isArray(decision.messages) ? decision.messages : []
    const deliveries = messages.filter(message => isScheduleDelivery(message as MessageLike | null | undefined))
    if (deliveries.length === 0) return decision
    const rewritten = messages.map((message) => {
      if (!deliveries.includes(message)) return message
      return withScheduleVerifiedInstruction(message, languageOf(messageText(message as MessageLike)), live.toolName)
    })
    return { ...decision, messages: rewritten }
  }

  const dispose = host.on('agent/pre-step', handle)
  return typeof dispose === 'function' ? dispose as () => void : () => {}
}
