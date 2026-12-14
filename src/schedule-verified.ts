/**
 * Verified work for scheduler-triggered turns: one fixed instruction on a Schedule
 * delivery, and nothing else.
 *
 * **Why this module exists.** The plugin's repeat-run surfaces (`src/loop.ts`) already
 * ride the Host Schedule, but a delivery is only ever a message: DSH hands it to the
 * session as `source.kind === 'schedule'` and the session runs one ordinary turn.
 * Whether that turn produced a *verified* answer was left to the model, and the prompt
 * this repository ships asks for none — the loop's own default says "continue this
 * session's unfinished work" (`src/loop.ts:437-444`). So "every morning, check these five
 * things and tell me what broke" ran as chat, and `docs/COMPARISON-AGENT-TEAMS.md:288-292`
 * recorded the gap as an open feature rather than a guarantee.
 *
 * **What the entry actually is, measured.** There is no plugin-side door a delivery goes
 * through. `agent/pre-step` is the only admission point the Host gives a plugin
 * (`src/force-team.ts:5-10`), and what it receives is the batch of messages the turn is
 * about to run with. The workflow path is entered by a *tool call*, not by a delivery:
 * the two places that call `state.background.admit` + `runWorkflow` are the workflow tool
 * (`src/index.ts:510-535`) and the board-run tool (`src/index.ts:914-928`). A delivery
 * reaches neither on its own, so a listener cannot put it on the verified path — it can
 * only make the delivery ask to be taken there.
 *
 * **Why an instruction and not a run of this module's own.** A listener that started its
 * own run would leave the delivery's turn running next to it: two runs, two quotas, one
 * question. Refusing the turn instead has a measured failure mode in this repository
 * (D-169, `src/force-team.ts:22-31`: a turn that ends with no answer at all), and a
 * scheduled beat whose answer is "nothing" is worse than the unverified answer it
 * replaced. So this is a lever, not a gate: a model that ignores the instruction answers
 * the turn normally, exactly as before this module existed.
 *
 * **Off is inert, and off is the default.** No listener is registered when the switch is
 * off, so the chain such a profile carries is the pre-feature chain. On is opt-in because
 * it changes what a beat costs: a delivery told to run a verified workflow spends several
 * child calls where it used to spend one (`src/config.ts`, `DEFAULT_SCHEDULE_VERIFIED_WORK`).
 *
 * **No Schedule, no delivery.** When the composition has no Schedule service, nothing on
 * this Host can produce a `source.kind === 'schedule'` message; a message that claims to
 * be one is then forged, so the instruction is not appended. The probe is optional and
 * only ever a guard — it never decides whether the ordinary path works.
 */

import type { Session } from '@deepseek-ai/dsh-session'
import type { UserMessage } from '@deepseek-ai/dsh-llm'
import { isDelegatedSession, languageOf } from './force-team.js'
import type { ForceTeamLang } from './force-team.js'
import { redactError } from './redact.js'
import type { ResolvedConfig } from './types.js'

/** What the loop proposed to the step, as far as this module reads it. */
type PreStepDecision = { kind: 'enter', messages: UserMessage[], startsRequestSeries?: true }

/** Payload shape of one `agent/pre-step` dispatch (only the fields read here). */
export interface ScheduleVerifiedPayload {
  agent?: { session?: Session } | undefined
  messages?: UserMessage[] | undefined
}

/** The message shape this module reads; everything else is opaque. */
interface MessageLike {
  content?: unknown
  source?: unknown
}

/** Plain text of one message, so the instruction can follow its language. */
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

/**
 * The English instruction: a command about the shape of the turn, not a suggestion.
 *
 * It names the tool because a delivery that does not name the verified engine is the
 * exact case this module exists for, and it states the evidence rule in the words the
 * report itself uses, so the instruction and the verdict cannot drift apart.
 * @param toolName - the configured model-facing tool name.
 * @returns the block appended to a delivery's message.
 */
function instructionEn(toolName: string): string {
  return [
    'Scheduled delivery: this turn was started by the scheduler, not typed by a person, so nobody is watching it finish.',
    `Run what it asks for as a verified workflow: call ${toolName} with the delivery's own text as the objective, and give every outcome it must reach a testable acceptance check.`,
    "Answer with that run's report, not with a summary of your own.",
    'Every acceptance criterion needs its own result and non-empty evidence; a pass with no evidence is not a pass, and a check nobody ran is not evidence.',
    'If no run can be started, say so and name the reason instead of answering from memory.',
  ].join(' ')
}

/**
 * The Chinese instruction, the same command in the language of the delivery.
 * @param toolName - the configured model-facing tool name.
 * @returns the block appended to a delivery's message.
 */
function instructionZh(toolName: string): string {
  return [
    '定时投递：这一轮由调度器发起，不是人打的字，没人在旁边等结果。',
    `把它要做的事当成一次带验证的工作流来跑：调用 ${toolName}，以这次投递的原文作为目标，每条要达成的结果都配一条可检验的验收条件。`,
    '用这次运行的报告作答，不要拿你自己写的摘要顶替。',
    '每条验收都要有自己的结果和非空证据；没有证据的「通过」不算通过，没人跑过的检查不算证据。',
    '起不了这次运行，就直接说清楚原因，不要凭记忆作答。',
  ].join(' ')
}

/**
 * The one instruction block, in the delivery's own language.
 * @param lang - language of the delivery text.
 * @param toolName - the configured model-facing tool name.
 * @returns the text of the block.
 */
export function scheduleVerifiedInstruction(lang: ForceTeamLang, toolName: string): string {
  return lang === 'en' ? instructionEn(toolName) : instructionZh(toolName)
}

/**
 * True when this message was delivered by the Host scheduler.
 *
 * The source kind is the whole test, and it is the Host's own field: a `reminder_prompt`
 * row carries `{ kind: 'schedule' }`, which is why the narrow heartbeat listener reads the
 * same field before it looks for a marker (`src/heartbeat-listen.ts:160-165`). Text is not
 * consulted here, so a delivery this plugin did not write is treated the same as one it
 * did.
 * @param message - one message of the claimed batch; null and undefined are tolerated.
 * @returns true only for a scheduler delivery.
 */
export function isScheduleDelivery(message: MessageLike | null | undefined): boolean {
  if (message === null || message === undefined) return false
  const source = (message as { source?: unknown }).source as { kind?: unknown } | undefined
  return source?.kind === 'schedule'
}

/**
 * The delivery the step should enter with: the same message, plus one trailing block.
 *
 * Identity is preserved — `id`, `role`, `source` and every existing block — because the
 * loop commits this message instead of the one it claimed; a substituted message would
 * rewrite the transcript row the scheduler delivered.
 * @param message - the claimed delivery.
 * @param lang - language of the instruction.
 * @param toolName - the configured model-facing tool name.
 * @returns the message the step should enter with.
 */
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

/** Dependencies of the listener. */
export interface ScheduleVerifiedInput {
  /**
   * Host context; only `on` is used.
   *
   * Typed as `unknown` on purpose, exactly like the two listeners beside this one:
   * cordis's `on` is a generic overload over its own event map, so a structural parameter
   * type cannot name it without importing the whole event table.
   */
  ctx: { on?: unknown }
  logger: { warn(message: string): void }
  /** `true` registers the listener; anything else registers nothing at all. */
  enabled: boolean
  /** Load-time configuration, and the fallback a broken live read degrades to. */
  config: ResolvedConfig
  /** Live configuration reader; omitted means the load-time snapshot is final. */
  readConfig?: (() => ResolvedConfig) | undefined
  /**
   * Whether this Host composes the Schedule service at all.
   *
   * Omitted means "do not ask". `src/index.ts` passes the real probe, so a profile with
   * no Schedule cannot be talked into an instruction by a forged source kind.
   */
  scheduleAvailable?: (() => boolean) | undefined
}

/**
 * Install the scheduler-verified-work listener.
 *
 * @param input - context, logger, the switch, the configuration reader and the probe.
 * @returns The disposer cordis already owns; a no-op when the switch is off.
 */
export function installScheduleVerified(input: ScheduleVerifiedInput): () => void {
  const { ctx, logger, enabled } = input
  // Off is inert: not a listener that returns early, but no listener at all, so the
  // registered chain is exactly the pre-feature one.
  if (enabled !== true) return () => {}
  if (typeof ctx.on !== 'function') return () => {}
  const host = ctx as unknown as { on: (event: string, handler: unknown) => unknown }

  /** The live configuration, degrading to the load-time snapshot like the gate does. */
  const scope = (): ResolvedConfig => {
    if (input.readConfig === undefined) return input.config
    try {
      return input.readConfig()
    } catch {
      return input.config
    }
  }

  /** Whether a delivery can exist here at all; an unreadable probe answers "no". */
  const schedulePresent = (): boolean => {
    if (input.scheduleAvailable === undefined) return true
    try {
      return input.scheduleAvailable()
    } catch (error) {
      logger.warn(`schedule-verified: could not tell whether this Host composes Schedule, appending nothing: ${redactError(error)}`)
      return false
    }
  }

  /**
   * Append the instruction to every delivery in the batch the loop proposed.
   *
   * The only change this listener can make. Whatever `next()` returned is final in every
   * other respect: a downstream `reject` is handed back as the same object, and so is a
   * batch with no delivery in it.
   */
  const handle = async (payload: ScheduleVerifiedPayload, next: () => Promise<PreStepDecision>): Promise<unknown> => {
    const decision = await next()
    // Only an `enter` carries a batch to instruct; a `reject` is that listener's decision.
    if (decision === null || decision === undefined || decision.kind !== 'enter') return decision
    const live = scope()
    if (live.scheduleVerifiedWork !== true) return decision
    if (!schedulePresent()) return decision
    // A delivery inside a child is a mis-targeted beat: the parent's work does not become
    // the child's objective, and the parent would be charged for a run it cannot see.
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
