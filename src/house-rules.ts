/**
 * House rules: the long-term prompt rule a session carries while its workflow switch is on.
 *
 * The operator's complaint (2026-11-29, requirement §9) is that the switch used to be
 * decoration: turning it on changed nothing the model could see, so a session still had to
 * name `dsh_workflow` out loud before multi-step work went through the plugin. The fix is
 * one fixed rule block the model reads on every request for as long as the switch is on.
 * Turning the switch off removes the rule; the tool is then used only when the user names it.
 *
 * **Why a prompt section and not `agent/pre-step`.** The first version of this module did
 * append the rule to the user-authored message the step entered with: the words stayed a
 * byte-identical prefix, but the message the loop committed — the one written to the session
 * file — carried nine extra lines, and the transcript showed the operator's own turn with
 * the plugin's rule glued to it. That contradicts the plugin's standing contract that a user
 * message reaches the model and the log exactly as the user wrote it, so the append was
 * wrong even though the intent (one durable rule, per session) was right. A
 * `ctx.systemPrompt.section` is the Host's own channel for exactly this: registered once at
 * load, but with `text` as a function it is evaluated at **every** assembly with that
 * assembly's agent, which is what lets it answer "on for this conversation, off for that
 * one" without writing a byte into the conversation. Nothing is appended to a message, the
 * batch is handed over as the very same decision object, and the archived session holds the
 * operator's words alone.
 *
 * **The rule itself is a router, not an enforcement.** Three self-checks decide whether a
 * request is workflow work (touch things / more than one step / needs acceptance), and the
 * named forbidden list keeps multi-step work on this plugin's one road instead of the
 * built-in team collaboration, the shared task board or a bare subagent. Nothing here can
 * stop a model that ignores the rule — the Host gives a plugin no tool-call veto — which is
 * why `src/external.ts` also watches the session afterwards and records a violation when a
 * foreign child works while the switch is on (see `PROGRESS_VIOLATION` in `src/records.ts`).
 *
 * **A child is not the user.** A delegated session's prompt is its parent's task text, and
 * the parent already runs under the rule; a child that carried it too would nest the rule
 * under the workflow that follows it. The section answers the empty string for every
 * delegated session, the same rule the narrow heartbeat listener and the forced-team route
 * apply.
 *
 * **Off is silence, and it is silence the model can see nothing of.** A session with no
 * toggle record, or with `enabled: false`, gets an empty section: the assembled prompt is
 * the prompt the deployment would have had without this feature, and a section that
 * renders to nothing is dropped before it reaches a request.
 *
 * @module dsh-workflow/house-rules
 */

import type { Session } from '@deepseek-ai/dsh-session'
import type { ResolvedConfig } from './types.js'
import { readModeRecord } from './mode.js'
import { isDelegatedSession } from './force-team.js'
import type { NamingLanguage } from './naming.js'
import { namingLanguageFromSettings } from './naming.js'
import { redactError } from './redact.js'

/** Language of the rule block: one of the two languages this plugin ships copy for. */
export type HouseRuleLang = NamingLanguage

/** Section name of the rule in the assembled system prompt. */
export const HOUSE_RULE_SECTION = 'dsh-workflow:house-rules'

/**
 * The fixed rule block, Chinese.
 *
 * The three checks are the operator's own three questions, in the operator's order. The
 * routing sentence is deliberately asymmetric: a "yes" is a hard requirement, an "all no"
 * is a plain answer, and "unsure" goes to the workflow because a background run costs less
 * than a bypass. The forbidden line is a routing rule, not a blanket ban: it names what
 * must not replace acceptance, and the one thing that is downstream of the work rather
 * than a detour around it (a card the workflow exported, naming its run).
 * @param toolName - the live tool name (`config.toolName`), so a renamed tool stays named.
 * @returns the block, as one multi-line string.
 */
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

/** The same rule block, English, with the same three checks in the same order. */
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

/** The rule block for one language. */
export function houseRuleText(toolName: string, lang: HouseRuleLang): string {
  return lang === 'zh' ? houseRuleTextZh(toolName) : houseRuleTextEn(toolName)
}

/**
 * Whether this session carries the house rules.
 *
 * Only the session's **own** toggle record counts — not the deployment default. The
 * composer switch and `/workflow status` already report a session with no record as "not set
 * yet", and the house rules must agree with the switch the user is looking at: a default
 * that says "on" must not silently attach a rule the pill denies. An unreadable session
 * answers false rather than guessing, because injecting a rule into a conversation that
 * never opted in is the mistake this section cannot undo.
 * @param session - the session whose toggle is read.
 * @returns true only for an explicit per-session `enabled: true`.
 */
export function houseRulesOn(session: Session | undefined): boolean {
  return readModeRecord(session)?.enabled === true
}

/**
 * The rule text one assembly should carry, or the empty string for "nothing".
 *
 * Pure on purpose: every input is a parameter, so the policy ("whose session, which
 * switch, what does the model read") can be pinned without registering a prompt at all.
 * A session that is a delegated child answers `''` even when its toggle happens to say
 * on, and an unreadable session answers `''` rather than guessing — the caller logs that
 * case, because a silent empty rule is a switch that looks on and does nothing.
 * @param session - the session this assembly belongs to.
 * @param toolName - the live tool name to name in the rule.
 * @param lang - language of the block.
 * @returns the rule block, or `''` when this session carries no rule.
 */
export function houseRuleSectionText(
  session: Session | undefined,
  toolName: string,
  lang: HouseRuleLang,
): string {
  if (isDelegatedSession(session)) return ''
  if (!houseRulesOn(session)) return ''
  return houseRuleText(toolName, lang)
}

/** The decision-relevant slice of one `AssembleContext` (see `@deepseek-ai/dsh-system-prompt`). */
interface AssemblyContext {
  agent?: { session?: Session } | undefined
}

/** The prompt-registry seam this module uses. */
interface SectionHost {
  section?: (section: {
    name: string
    order: number
    text: string | ((context: AssemblyContext) => string)
    interpolate?: boolean
  }) => unknown
  getSectionOrder?: (name: 'TEAM_POLICY') => number
}

/** The deployment settings seam, read the way the progress panel names its rows. */
interface SettingsHost {
  get?: (name: string) => unknown
}

/** Dependencies of the section registration. */
export interface HouseRuleInput {
  /**
   * Host context; `systemPrompt` is used, plus `get` for the deployment language.
   * Typed structurally for the same reason the forced-team listener does it: cordis's
   * `on` and service accessors are generic overloads over the host's own event map, and
   * the runtime check below is what actually guards them.
   */
  ctx: { systemPrompt?: unknown, get?: unknown }
  logger: { warn(message: string): void }
  /** Load-time configuration, and the fallback a broken live read degrades to. */
  config: ResolvedConfig
  /** Live configuration reader; omitted means the load-time snapshot is final. */
  readConfig?: (() => ResolvedConfig) | undefined
}

/**
 * The deployment's language for the rule block.
 *
 * The rule used to copy the language of the message it rode on; with no message to read,
 * it follows the same locale preference the progress panel uses for its row labels, so a
 * Chinese page gets the Chinese rule and an English one gets the English rule. An
 * unreadable settings document answers Chinese, which is this repository's default
 * language: guessing English from an absent setting would put an English rule into a
 * Chinese conversation. `undefined` is a different answer — "the service is not composed
 * yet" — so the caller can ask again instead of freezing the fallback for the whole load.
 * @param ctx - the host context.
 * @returns the language to render the rule in, or `undefined` when no answer is available.
 */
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

/**
 * Register the house-rule section for the life of the plugin.
 *
 * Always registered: the switch is per-session durable state that can change between
 * turns, so there is no load-time switch that could decide this once. The registration
 * itself is unconditional and cheap — a session whose switch is off renders the empty
 * string, which the prompt renderer drops, so "off attaches nothing" is still a fact
 * about the request rather than a promise.
 * @param input - context, logger and the configuration reader.
 * @returns the disposer cordis already owns.
 */
export function installHouseRules(input: HouseRuleInput): () => void {
  const { ctx, logger } = input
  const prompt = ctx.systemPrompt as SectionHost | undefined
  if (prompt === undefined || typeof prompt.section !== 'function') return () => {}

  /** The live configuration, degrading to the load-time snapshot. */
  const scope = (): ResolvedConfig => {
    if (input.readConfig === undefined) return input.config
    try {
      return input.readConfig()
    } catch {
      return input.config
    }
  }

  // One line per distinct failure: the section text runs once per assembly, so an
  // unreadable session would otherwise warn on every step of every turn.
  const warned = new Set<string>()
  // The locale is read once. `describe()` walks the settings document, and this provider
  // runs on every step of every turn; a locale change therefore applies from the next
  // load, which is the same lifetime as the section registration itself. An assembly that
  // runs before the settings service is composed leaves it unset and asks again next time.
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
  // `interpolate: false`: the rule is literal prose, and a future edit that happens to
  // contain `{{` must not be read as a prompt variable reference.
  const dispose = prompt.section({ name: HOUSE_RULE_SECTION, order, text, interpolate: false })
  return typeof dispose === 'function' ? dispose as () => void : () => {}
}
