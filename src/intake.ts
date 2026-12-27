
import { TASK_LIMITS } from './input.js'

export const INTAKE_LIMITS = {
  promptChars: TASK_LIMITS.objectiveChars,
  commandPromptChars: 200,
} as const

export type IntakeRefusalCode = 'command-prompt'

export interface IntakeRefusal {
  code: IntakeRefusalCode
  chars: number
  limit?: number
  text: string
}

export interface PromptSection {
  heading: string
  body: string
}

function bilingual(en: string, zh: string, nextEn: string, nextZh: string): string {
  return [en, zh, nextEn, nextZh].join('\n')
}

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

export function isPromptShapedArgument(arg: string): boolean {
  const trimmed = arg.trim()
  return trimmed.includes('\n') || trimmed.length > INTAKE_LIMITS.commandPromptChars
}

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
