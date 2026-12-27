
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { WorkflowStartRequest } from '../workflow-engine.js'
import { sha256Hex } from '../block/index.js'
import { canonicalJson } from '../block/index.js'
import type { BlockEntry, BlockTaskRow, VerdictCriterion, VerdictReason } from '../block/index.js'
import type { ModelRoute } from '../types.js'

export type RouteChoice = { provider?: string, model?: string }
import { teamWorkflowEngine } from '../team-engine.js'
import type { TeamEngineLog } from '../team-engine.js'
import { redactError } from '../redact.js'
import type { WorkflowLogger } from '../run.js'

export const SUPERVISOR_RUN_NAME = 'Block supervisor'

export const SUPERVISOR_LABEL = 'block-supervisor'

export const SUPERVISOR_FAILED = '监工调用失败'

export const SKIPPED_JUDGE_NOTE = '未过监工：按调用方要求跳过（verify.blockSupervisor=false），这一条没有判过'

const ANSWER_SCHEMA = {
  type: 'object',
  required: ['criteria'],
  properties: {
    criteria: {
      type: 'array',
      items: {
        type: 'object',
        required: ['text', 'met', 'evidence'],
        properties: {
          text: { type: 'string' },
          met: { type: 'boolean' },
          evidence: { type: 'array', items: { type: 'string' } },
        },
      },
    },
  },
} as const

export function supervisorScript(prompt: string, route: RouteChoice): string {
  const call: Record<string, unknown> = { label: SUPERVISOR_LABEL, phase: 'Verdict', schema: ANSWER_SCHEMA }
  if (route.provider !== undefined) call['provider'] = route.provider
  if (route.model !== undefined) call['model'] = route.model
  return `const value = await agent(${JSON.stringify(prompt)}, ${JSON.stringify(call)})
if (typeof value === 'string') return { answer: value }
if (value && typeof value === 'object') return { answer: value }
return { answer: null }
`
}

export function supervisorPrompt(
  block: BlockEntry,
  tasks: readonly BlockTaskRow[],
  handoff: string,
): string {
  const criteria = block.acceptance.map((text, index) => `${index + 1}. ${text}`).join('\n')
  const split = tasks.length === 0
    ? '（这次交工没有报任务拆法）'
    : tasks.map(task => `- ${task.title}：${task.acceptanceCriteria.join('；')}${task.writesPaths.length === 0 ? '' : `（写 ${task.writesPaths.join('、')}）`}`).join('\n')
  return [
    `你是「${block.title}」这一块的独立监工。只判一件事：交接里写的东西，是否真的满足了下面每一条验收。`,
    '',
    `目标：${block.objective}`,
    `交付物：${block.deliverable}`,
    '',
    '验收条件（逐条判）：',
    criteria,
    '',
    '交工报上来的任务拆法：',
    split,
    '',
    '四行交接：',
    handoff.trim(),
    '',
    '规则：',
    '1. 每条验收给一个 met（true/false）和 evidence（交接里支持它的原话，逐字引用；没有就留空数组）。',
    '2. 交接没有提到的验收一律 met=false。不要推测，不要替它补证据。',
    '3. 只回一个 JSON 对象：{"criteria":[{"text":"<验收原文>","met":true,"evidence":["<交接原话>"]}]}。',
  ].join('\n')
}

export type SupervisorAnswer =
  | { ok: true, criteria: VerdictCriterion[], route: string, retried: boolean }
  | { ok: false, reason: string, route: string, retried: boolean }

function routeLabel(route: RouteChoice): string {
  if (route.model === undefined) return 'inherit'
  return route.provider === undefined || route.provider === '' ? route.model : `${route.provider}/${route.model}`
}

export function parseSupervisorAnswer(
  answer: unknown,
  expected: readonly string[],
): { ok: true, criteria: VerdictCriterion[] } | { ok: false, reason: string } {
  const payload = typeof answer === 'string' ? tryJson(answer) : answer
  const rows = (payload as { criteria?: unknown } | null | undefined)?.criteria
  if (!Array.isArray(rows)) return { ok: false, reason: '答案里没有 criteria 数组' }
  const byText = new Map<string, VerdictCriterion>()
  for (const row of rows) {
    if (typeof row !== 'object' || row === null) return { ok: false, reason: 'criteria 里有一项不是对象' }
    const entry = row as { text?: unknown, met?: unknown, evidence?: unknown }
    if (typeof entry.text !== 'string' || entry.text.trim() === '') return { ok: false, reason: '有一条验收没有 text' }
    if (typeof entry.met !== 'boolean') return { ok: false, reason: `「${entry.text}」的 met 不是布尔值` }
    if (!Array.isArray(entry.evidence) || entry.evidence.some(item => typeof item !== 'string')) {
      return { ok: false, reason: `「${entry.text}」的 evidence 不是字符串数组` }
    }
    byText.set(entry.text.replace(/\s+/g, ' ').trim(), {
      text: entry.text.trim(),
      met: entry.met,
      evidence: (entry.evidence as string[]).map(item => item.trim()).filter(item => item !== ''),
    })
  }
  const criteria: VerdictCriterion[] = []
  for (const text of expected) {
    const found = byText.get(text.replace(/\s+/g, ' ').trim())
    if (found === undefined) return { ok: false, reason: `监工漏判了验收「${text}」` }
    criteria.push(found)
  }
  return { ok: true, criteria }
}

function tryJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text)
    if (fenced === null) return undefined
    try {
      return JSON.parse(fenced[1]!)
    } catch {
      return undefined
    }
  }
}

export interface SupervisorCallInput {
  ctx: Context
  logger: WorkflowLogger
  agent: Agent
  prompt: string
  routes: readonly ModelRoute[]
  criteria: readonly string[]
  signal?: AbortSignal
}

export async function callBlockSupervisor(input: SupervisorCallInput): Promise<SupervisorAnswer> {
  const { ctx, logger, agent, prompt } = input
  const routes: RouteChoice[] = input.routes.length === 0 ? [{}] : [...input.routes]
  let lastReason = '监工没有给出答案'
  let used = routeLabel(routes[0]!)

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const route = routes[Math.min(attempt, routes.length - 1)]!
    used = routeLabel(route)
    const outcome = await oneCall(ctx, logger, agent, prompt, route, attempt > 0, input.signal)
    if (outcome.ok) {
      const parsed = parseSupervisorAnswer(outcome.answer, input.criteria)
      if (parsed.ok) return { ok: true, criteria: parsed.criteria, route: used, retried: attempt > 0 }
      lastReason = parsed.reason
      continue
    }
    lastReason = outcome.reason
  }
  return { ok: false, reason: lastReason, route: used, retried: true }
}

async function oneCall(
  ctx: Context,
  logger: WorkflowLogger,
  agent: Agent,
  prompt: string,
  route: RouteChoice,
  resubmit: boolean,
  signal: AbortSignal | undefined,
): Promise<{ ok: true, answer: unknown } | { ok: false, reason: string }> {
  const shaped = resubmit
    ? `${prompt}\n\n上一次的答案不是可解析的 JSON。只回 JSON 对象，不要解释，不要代码块。`
    : prompt
  const request: WorkflowStartRequest = {
    script: supervisorScript(shaped, route),
    meta: {
      name: SUPERVISOR_RUN_NAME,
      description: 'Judge one finished block against its acceptance criteria (one child call).',
      phases: [{ title: 'Verdict', detail: 'One judge reads the handoff and answers per criterion.' }],
    },
    args: {},
    parent: agent,
    ...signal === undefined ? {} : { signal },
    maxTotalAgents: 1,
  }
  try {
    const run = await teamWorkflowEngine(ctx, logger as TeamEngineLog).start(request)
    const result = await run.result
    try { await run.dispose() } catch {  }
    if (result.stopReason !== 'completed') {
      return { ok: false, reason: `监工这一轮停了：${result.stopReason}${result.error === undefined ? '' : `（${result.error}）`}` }
    }
    const value = result.value as { answer?: unknown } | null
    const answer = value === null || value === undefined ? undefined : value.answer
    if (answer === undefined || answer === null || answer === '') {
      logger.warn(`block supervisor produced no answer (agentsStarted=${result.agentsStarted})`)
      return { ok: false, reason: '监工没有交出任何答案' }
    }
    return { ok: true, answer }
  } catch (error) {
    logger.warn(`block supervisor call failed: ${redactError(error)}`)
    return { ok: false, reason: redactError(error) }
  }
}

export function evidenceHashOf(input: {
  blockId: string
  acceptance: readonly string[]
  tasks: readonly BlockTaskRow[]
  handoff: string
  override?: { who: string; why: string }
}): string {
  return sha256Hex(canonicalJson({
    blockId: input.blockId,
    acceptance: input.acceptance,
    tasks: input.tasks.map(task => ({
      title: task.title,
      acceptanceCriteria: task.acceptanceCriteria,
      writesPaths: task.writesPaths,
    })),
    handoff: input.handoff.replace(/\r\n/g, '\n').trim(),
    ...(input.override === undefined ? {} : { override: input.override }),
  }))
}

export function reasonsFromCriteria(criteria: readonly VerdictCriterion[]): VerdictReason[] {
  return criteria
    .filter(criterion => !criterion.met)
    .map(criterion => ({
      criterion: criterion.text,
      evidence: criterion.evidence.length === 0 ? '(交接里没有对着它的原话)' : criterion.evidence.join('；'),
      why: '监工认为这条验收没有被交接里的证据满足',
    }))
}
