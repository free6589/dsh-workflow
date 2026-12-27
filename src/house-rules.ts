
import type { Session } from '@deepseek-ai/dsh-session'
import type { ResolvedConfig } from './types.js'
import { readModeRecord } from './mode.js'
import { isDelegatedSession } from './force-team.js'
import type { NamingLanguage } from './naming.js'
import { namingLanguageFromSettings } from './naming.js'
import { redactError } from './redact.js'

export type HouseRuleLang = NamingLanguage

export const HOUSE_RULE_SECTION = 'dsh-workflow:house-rules'

export function houseRuleTextZh(toolName: string): string {
  return [
    '【家规 · 这个会话的工作流开关是开的】',
    '每一轮先过三条自查，再决定怎么答：',
    '1. 动不动东西？要改文件、代码、配置，或调用外部服务吗？',
    '2. 超不超过一步？要拆任务、派工人、或跑一阵吗？',
    '3. 要不要验收？要对账、上真机、或发版吗？',
    '三条里有一条「是」→ 必须走' + toolName + ' 后台跑，不许自己一步步做完。',
    '三条全「否」→ 直接聊，别开工作流。',
    '拿不准 → 走' + toolName + '：后台不碍事，绕开比走错贵。',
    '禁走名单：别用自带团队协作、共享任务板或裸子代理搭一套平行编排去替掉验收；多步活儿只有' + toolName + ' 一条路。',
    '例外：接一张由工作流导出、卡上写明来自哪个 run 的收尾卡。这是活儿的下游，不是绕路。',
  ].join('\n')
}

export function houseRuleTextEn(toolName: string): string {
  return [
    '[House rule · this session\'s workflow switch is on]',
    'Before answering, run three checks:',
    '1. Does it touch things? Files, code, configuration, or an external service?',
    '2. Is it more than one step? Split tasks, dispatch workers, or run for a while?',
    '3. Does it need acceptance? Reconciliation, a real-machine run, or a release?',
    'Any "yes" → it must run through ' + toolName + ' in the background; do not work through it step by step yourself.',
    'All "no" → just answer; do not open a workflow.',
    'Unsure → use ' + toolName + ': a background run costs nothing, and bypassing costs more than choosing wrong.',
    'Forbidden: using the built-in team collaboration, the shared task board, or bare subagents to run a parallel orchestration that replaces acceptance. Multi-step work has exactly one road: ' + toolName + '.',
    'One exception: a card the workflow itself exported, one that names the run it came from. Picking that up is downstream of the work, not a way around it.',
  ].join('\n')
}

export function houseRuleText(toolName: string, lang: HouseRuleLang): string {
  return lang === 'zh' ? houseRuleTextZh(toolName) : houseRuleTextEn(toolName)
}

export function houseRulesOn(session: Session | undefined): boolean {
  return readModeRecord(session)?.enabled === true
}

export function houseRuleSectionText(
  session: Session | undefined,
  toolName: string,
  lang: HouseRuleLang,
): string {
  if (isDelegatedSession(session)) return ''
  if (!houseRulesOn(session)) return ''
  return houseRuleText(toolName, lang)
}

interface AssemblyContext {
  agent?: { session?: Session } | undefined
}

interface SectionHost {
  section?: (section: {
    name: string
    order: number
    text: string | ((context: AssemblyContext) => string)
    interpolate?: boolean
  }) => unknown
  getSectionOrder?: (name: 'TEAM_POLICY') => number
}

interface SettingsHost {
  get?: (name: string) => unknown
}

export interface HouseRuleInput {
  ctx: { systemPrompt?: unknown, get?: unknown }
  logger: { warn(message: string): void }
  config: ResolvedConfig
  readConfig?: (() => ResolvedConfig) | undefined
}

function houseRuleLanguage(ctx: HouseRuleInput['ctx']): HouseRuleLang | undefined {
  const get = (ctx as SettingsHost).get
  if (typeof get !== 'function') return undefined
  let settings: { describe?: (options?: { redactSecrets?: boolean }) => { ns?: unknown, value?: unknown }[] } | undefined
  try {
    settings = get.call(ctx, 'settings') as typeof settings
  } catch {
    return 'zh'
  }
  if (settings === undefined || typeof settings.describe !== 'function') return undefined
  try {
    return namingLanguageFromSettings(settings.describe({ redactSecrets: true }))
  } catch {
    return 'zh'
  }
}

export function installHouseRules(input: HouseRuleInput): () => void {
  const { ctx, logger } = input
  const prompt = ctx.systemPrompt as SectionHost | undefined
  if (prompt === undefined || typeof prompt.section !== 'function') return () => {}

  const scope = (): ResolvedConfig => {
    if (input.readConfig === undefined) return input.config
    try {
      return input.readConfig()
    } catch {
      return input.config
    }
  }

  const warned = new Set<string>()
  let language: HouseRuleLang | undefined

  const text = (context: AssemblyContext): string => {
    try {
      language ??= houseRuleLanguage(ctx)
      return houseRuleSectionText(context.agent?.session, scope().toolName, language ?? 'zh')
    } catch (error) {
      const detail = redactError(error)
      if (!warned.has(detail)) {
        warned.add(detail)
        logger.warn('house rules: could not read this session\'s mode toggle, leaving the rule out: ' + detail)
      }
      return ''
    }
  }

  const order = typeof prompt.getSectionOrder === 'function'
    ? prompt.getSectionOrder('TEAM_POLICY')
    : 600
  const dispose = prompt.section({ name: HOUSE_RULE_SECTION, order, text, interpolate: false })
  return typeof dispose === 'function' ? dispose as () => void : () => {}
}
