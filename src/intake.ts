/**
 * Prompt intake: the bounds a pasted task prompt has to fit through, and the
 * refusal text when it does not.
 *
 * The module was written against two entry points, and both of them had a silent
 * path before this change:
 *
 * - **the gate** (`agent/pre-step`) used to refuse a message over the workflow
 *   objective budget. That gateway and `inspectPrompt` were deleted with M3.3
 *   (2026-11-25), and the refusal it returned went with them: no listener on
 *   `agent/pre-step` reads a message's length any more.
 * - **the `/workflow` command** (`src/command.ts`) parses the whole first line as a
 *   command, so a message that opens with `/workflow` — the shape every stored team
 *   task prompt uses, because it is meant for a workflow-enabled session — never
 *   arrives as a message at all. The grammar used to answer any argument other
 *   than `on`/`off` with one terse usage line, and the whole prompt was gone: the
 *   measured case dropped 2 041 characters with nothing left in the transcript
 *   to explain it (two independent sessions, see
 *   `docs/knowledge/VALIDATION.md`).
 *
 * This module owns the limits, the detection of the argument shape (a typo versus a
 * swallowed prompt), and the single bilingual refusal text the command layer emits.
 * Both languages are always emitted, in this order, because the intake boundary is
 * the point where a reader has no other place to learn why their message did
 * nothing.
 */

import { TASK_LIMITS } from './input.js'

/**
 * Intake bounds.
 *
 * The prompt budget is the workflow objective budget, not a smaller local
 * constant: this is the number the engine is handed for an objective, and one
 * number has to keep meaning one thing. The
 * command-argument bound only decides *which* refusal text a non-toggle argument
 * gets — a one-line typo keeps the terse grammar line, a multi-line or long
 * argument is a dropped prompt and gets the full one.
 */
export const INTAKE_LIMITS = {
  /** One pasted prompt: the largest objective the workflow can be handed. */
  promptChars: TASK_LIMITS.objectiveChars,
  /** A `/workflow` argument at least this long (or multi-line) is a prompt, not a typo. */
  commandPromptChars: 200,
} as const

/** Why a prompt was refused at intake. */
export type IntakeRefusalCode = 'command-prompt'

/** A refusal with everything the message-repair action needs, in both languages. */
export interface IntakeRefusal {
  /** Stable code; recorded as the delivery outcome. */
  code: IntakeRefusalCode
  /** Characters measured in the refused text. */
  chars: number
  /**
   * The limit that was applied, echoed so the text can be checked against the code.
   */
  limit?: number
  /** The refusal, English first then Simplified Chinese. */
  text: string
}

/**
 * One task prompt section of the documented template: a heading and its body.
 *
 * `assembleTaskPrompt` renders these into one prompt and measures it against the
 * same budget a commission is held to, so the template the repository documents is
 * checked by assembly rather than by reading (see `docs/task-prompt-template.md`
 * and `test/intake.spec.ts`). It has no production caller today: only tests
 * assemble the template.
 */
export interface PromptSection {
  /** Markdown heading, rendered on its own line. */
  heading: string
  /** Body text, rendered under the heading. */
  body: string
}

/** One line, English, then one line, Simplified Chinese. */
function bilingual(en: string, zh: string, nextEn: string, nextZh: string): string {
  return [en, zh, nextEn, nextZh].join('\n')
}

/**
 * Refusal for a text that was swallowed by a slash-command line.
 *
 * `/workflow` takes no prompt: a message that opens with it is parsed as a command,
 * so the argument is the whole rest of the message and the command's grammar
 * decides its fate. This refusal states the measured size, that the text was
 * discarded rather than shortened, and the one action that delivers it.
 *
 * @param arg - the argument the command was given, i.e. everything after `/workflow`.
 */
export function refuseDiscardedCommandPrompt(arg: string): IntakeRefusal {
  const chars = arg.trim().length
  return {
    code: 'command-prompt',
    chars,
    limit: INTAKE_LIMITS.promptChars,
    text: bilingual(
      `Usage: /workflow [on|off]. This text was not sent as a prompt: /workflow takes only the arguments "on" or "off", so the ${chars} characters after it were discarded and nothing ran.`,
      `用法：/workflow [on|off]。这段文字没有作为提示词发出：/workflow 只接受 on 或 off，其后的 ${chars} 个字符已被丢弃，没有任何步骤执行。`,
      'remove the leading /workflow and send the text again as its own message',
      '去掉开头的 /workflow，把这段文字另作一条消息重新发送',
    ),
  }
}

/**
 * True when a non-toggle command argument is a prompt rather than a typo.
 *
 * A one-line argument of a few words is a usage mistake; an argument with
 * several lines, or more than {@link INTAKE_LIMITS.commandPromptChars} characters,
 * is a pasted prompt that the command swallowed. The shape is what picks the
 * refusal, so a short accident does not get a four-line report and a dropped
 * prompt does not get a one-line usage line.
 */
export function isPromptShapedArgument(arg: string): boolean {
  const trimmed = arg.trim()
  return trimmed.includes('\n') || trimmed.length > INTAKE_LIMITS.commandPromptChars
}

/**
 * Assemble one task prompt from sections, and measure it against the budget.
 *
 * Rendering is deterministic and byte-stable: every section is a heading line
 * and its body, sections are joined by a blank line, and no body is reflowed.
 * The result carries the assembled size and how many messages the same text
 * would need if it did not fit, so the documented template can be checked
 * against the limit by a test instead of by reading.
 *
 * @param sections - heading/body pairs, in the order they should read.
 * @param limit - the budget applied; defaults to the intake prompt budget.
 */
export function assembleTaskPrompt(
  sections: readonly PromptSection[],
  limit = INTAKE_LIMITS.promptChars,
): { text: string, chars: number, fits: boolean, parts: number } {
  const text = sections.map(section => `${section.heading}\n${section.body}`).join('\n\n')
  const chars = text.length
  return {
    text,
    chars,
    fits: chars <= limit,
    parts: Math.max(1, Math.ceil(chars / limit)),
  }
}
