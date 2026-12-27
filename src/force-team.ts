
import type { Session } from '@deepseek-ai/dsh-session'
import type { UserMessage } from '@deepseek-ai/dsh-llm'
import type { ResolvedConfig } from './types.js'
import { readModeRecord } from './mode.js'
import { redactError } from './redact.js'
import { isUserAuthoredSource } from './user-source.js'

export const FORCE_TEAM_KEYWORDS_ZH = ['开团', '组队', '分工'] as const

export const FORCE_TEAM_KEYWORDS_EN = ['delegate', 'form a team', 'split the work'] as const

export type ForceTeamLang = 'zh' | 'en'

export const TEAM_INSTRUCTION_ZH = [
  '【强制：这一轮走团队模式】',
  '这一轮不许单条作答。按顺序做完这三步：',
  '1. 先拆活——把要做的事拆成可以并行的任务，每个任务写清产出和验收标准；',
  '2. 再并发执行——用工作流/团队工具把这些任务并发派给子代理，不要自己一个个做完；',
  '3. 最后汇总——所有任务回来后按验收标准逐条核对，再给结论，没通过的必须写明没过。',
  '第一步是拆活，现在就做。',
].join('\n')

export const TEAM_INSTRUCTION_EN = [
  '[Mandatory: this turn runs as a team]',
  'A single answer is not acceptable this turn. Do these three in order:',
  '1. split the work: break it into tasks that can run in parallel, each with its output and its acceptance check;',
  '2. run them concurrently: dispatch those tasks to subagents through the workflow or team tool instead of working through them yourself;',
  '3. summarise: when every task is back, check each against its acceptance criteria and then answer; anything that failed must be reported as failed.',
  'Start by splitting the work, now.',
].join('\n')

export function teamInstruction(lang: ForceTeamLang): string {
  return lang === 'zh' ? TEAM_INSTRUCTION_ZH : TEAM_INSTRUCTION_EN
}

const CJK = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\uf900-\ufaff]/

export function languageOf(text: string): ForceTeamLang {
  if (CJK.test(text)) return 'zh'
  return /[A-Za-z]/.test(text) ? 'en' : 'zh'
}

function englishPattern(keyword: string): RegExp {
  const body = keyword.trim().split(/\s+/).map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+')
  return new RegExp(`(?<![A-Za-z0-9_])${body}(?![A-Za-z0-9_])`, 'i')
}

const ENGLISH_PATTERNS = FORCE_TEAM_KEYWORDS_EN.map(englishPattern)

export function asksForTeam(text: string): boolean {
  if (text === '') return false
  if (FORCE_TEAM_KEYWORDS_ZH.some(keyword => text.includes(keyword))) return true
  return ENGLISH_PATTERNS.some(pattern => pattern.test(text))
}

function asMessage(value: unknown): UserMessage | undefined {
  if (value === null || typeof value !== 'object') return undefined
  const candidate = value as { content?: unknown, source?: unknown }
  if (!Array.isArray(candidate.content)) return undefined
  return value as UserMessage
}

export function messageText(message: UserMessage): string {
  const parts: string[] = []
  for (const block of Array.isArray(message.content) ? message.content : []) {
    const candidate = block as { type?: unknown, text?: unknown }
    if (candidate.type === 'text' && typeof candidate.text === 'string') parts.push(candidate.text)
  }
  return parts.join('\n')
}

export function withTeamInstruction(message: UserMessage, lang: ForceTeamLang): UserMessage {
  return {
    ...message,
    content: [...message.content, { type: 'text', text: teamInstruction(lang) }],
  }
}

export function workflowModeOn(session: Session | undefined, deploymentDefault: boolean): boolean {
  return readModeRecord(session)?.enabled ?? deploymentDefault
}

export function isDelegatedSession(session: Session | undefined): boolean {
  try {
    const header = (session as { header?: { origin?: unknown, delegationDepth?: unknown } } | undefined)?.header
    if (header === undefined || header === null) return false
    if (header.origin === 'subagent') return true
    return typeof header.delegationDepth === 'number' && header.delegationDepth > 0
  } catch {
    return true
  }
}

type PreStepDecision = { kind: 'enter', messages: UserMessage[], startsRequestSeries?: true }

export interface ForceTeamPayload {
  agent?: { session?: Session } | undefined
  messages?: UserMessage[] | undefined
}

export interface ForceTeamInput {
  ctx: { on?: unknown }
  logger: { warn(message: string): void }
  enabled: boolean
  config: ResolvedConfig
  readConfig?: (() => ResolvedConfig) | undefined
}

export function installForceTeam(input: ForceTeamInput): () => void {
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

  const handle = async (payload: ForceTeamPayload, next: () => Promise<PreStepDecision>): Promise<unknown> => {
    const decision = await next()
    if (decision === null || decision === undefined || decision.kind !== 'enter') return decision
    const live = scope()
    if (live.forceTeamRouting !== true) return decision
    const session = payload.agent?.session
    if (isDelegatedSession(session)) return decision
    let modeOn: boolean
    try {
      modeOn = workflowModeOn(session, live.workflowDefault === 'on')
    } catch (error) {
      logger.warn(`force-team: could not read this session's mode toggle, passing the turn through: ${redactError(error)}`)
      return decision
    }
    if (!modeOn) return decision

    const messages = Array.isArray(decision.messages) ? decision.messages : []
    const matched = messages.filter((raw) => {
      const message = asMessage(raw)
      return message !== undefined && isUserAuthoredSource(message.source) && asksForTeam(messageText(message))
    })
    if (matched.length === 0) return decision
    const rewritten = messages.map((message) => {
      if (!matched.includes(message)) return message
      return withTeamInstruction(message, languageOf(messageText(message)))
    })
    return { ...decision, messages: rewritten }
  }

  const dispose = host.on('agent/pre-step', handle)
  return typeof dispose === 'function' ? dispose as () => void : () => {}
}
