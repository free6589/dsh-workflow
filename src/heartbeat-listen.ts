
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Session } from '@deepseek-ai/dsh-session'
import { blockLedgerDir, canonicalJson } from './block/index.js'
import type { BlockLedgerOptions } from './block/index.js'
import { isLoopHeartbeat } from './loop.js'
import type { LoopBrakeCode, LoopBrakeInput, LoopBrakePort } from './loop-brakes.js'
import { redactError } from './redact.js'
import type { ResolvedConfig } from './types.js'

export const HEARTBEATS_LISTEN_FILE = 'heartbeats-listen.jsonl' as const

export const HEARTBEAT_LISTEN_LIMIT = 200

export type HeartbeatListenOutcome = 'observed' | 'continued' | 'stopped'

export interface HeartbeatListenObservation {
  v: 1
  kind: 'heartbeat-listen'
  sessionId: string
  outcome: HeartbeatListenOutcome
  code?: string
  at: string
}

export function heartbeatsListenFile(options: BlockLedgerOptions = {}): string {
  return join(blockLedgerDir(options), HEARTBEATS_LISTEN_FILE)
}

function outcomeOf(value: unknown): HeartbeatListenOutcome | undefined {
  return value === 'observed' || value === 'continued' || value === 'stopped' ? value : undefined
}

export function readHeartbeatListenObservations(options: BlockLedgerOptions = {}): HeartbeatListenObservation[] {
  let text: string
  try {
    text = readFileSync(heartbeatsListenFile(options), 'utf8')
  } catch {
    return []
  }
  const out: HeartbeatListenObservation[] = []
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue
    try {
      const parsed = JSON.parse(line) as Partial<HeartbeatListenObservation>
      if (parsed.v !== 1 || parsed.kind !== 'heartbeat-listen') continue
      if (typeof parsed.sessionId !== 'string' || typeof parsed.at !== 'string') continue
      const outcome = outcomeOf(parsed.outcome)
      if (outcome === undefined) continue
      out.push({
        v: 1,
        kind: 'heartbeat-listen',
        sessionId: parsed.sessionId,
        outcome,
        ...typeof parsed.code === 'string' ? { code: parsed.code } : {},
        at: parsed.at,
      })
    } catch {
      continue
    }
  }
  return out
}

function appendObservation(observation: HeartbeatListenObservation, options: BlockLedgerOptions): void {
  const file = heartbeatsListenFile(options)
  mkdirSync(dirname(file), { recursive: true })
  const existing = (() => {
    try {
      return readFileSync(file, 'utf8')
    } catch {
      return ''
    }
  })()
  const line = canonicalJson(observation)
  const body = existing === '' || existing.endsWith('\n') ? `${existing}${line}\n` : `${existing}\n${line}\n`
  writeFileSync(file, body, 'utf8')
}

export interface HeartbeatPayload {
  agent?: { session?: Session } | undefined
  messages?: unknown[] | undefined
}

function messageText(message: { content?: unknown }): string {
  const content = message.content
  if (!Array.isArray(content)) return ''
  const parts: string[] = []
  for (const part of content) {
    const block = part as { type?: unknown, text?: unknown }
    if (block?.type === 'text' && typeof block.text === 'string') parts.push(block.text)
  }
  return parts.join('\n').trim()
}

export function isHeartbeatMessage(message: HeartbeatMessageLike | null | undefined): boolean {
  if (message === null || message === undefined) return false
  const source = (message as { source?: unknown }).source as { kind?: unknown } | undefined
  if (source?.kind !== 'schedule') return false
  return isLoopHeartbeat(messageText(message))
}

function sessionIdOf(payload: HeartbeatPayload): string {
  const id = payload.agent?.session?.id
  const text = id === undefined ? '' : String(id)
  return text === '' ? 'unknown-agent' : text
}

interface HeartbeatMessageLike {
  content?: unknown
  source?: unknown
}

function heartbeatOf(payload: HeartbeatPayload): HeartbeatMessageLike | undefined {
  const messages = payload.messages
  if (!Array.isArray(messages)) return undefined
  return messages.find(message => isHeartbeatMessage(message as HeartbeatMessageLike | null | undefined)) as
    HeartbeatMessageLike | undefined
}

export type HeartbeatReview =
  | { kind: 'pass', reason: 'subagent' | 'loop-continuation' }
  | { kind: 'stop', agentId: string, code: LoopBrakeCode, detail: string }

export interface HeartbeatReviewInput {
  loop?: LoopBrakePort | undefined
  payload: HeartbeatPayload
  config: () => LoopBrakeInput['config']
}

export function reviewHeartbeat(input: HeartbeatReviewInput): HeartbeatReview {
  const session = input.payload.agent?.session
  const header = session?.header
  if (header?.origin === 'subagent' || (header?.delegationDepth ?? 0) > 0) return { kind: 'pass', reason: 'subagent' }
  const agentId = sessionIdOf(input.payload)
  const loop = input.loop
  if (loop === undefined) return { kind: 'pass', reason: 'loop-continuation' }
  const round: LoopBrakeInput = { sessionId: agentId, session, config: input.config() }
  const verdict = loop.review(round)
  if (verdict.kind === 'stop') return { kind: 'stop', agentId, code: verdict.code, detail: verdict.detail }
  loop.admit(round)
  return { kind: 'pass', reason: 'loop-continuation' }
}

export interface HeartbeatListenInput {
  ctx: { on?: unknown }
  logger: { warn(message: string): void }
  enabled: boolean
  loop?: LoopBrakePort | undefined
  config: ResolvedConfig
  readConfig?: (() => ResolvedConfig) | undefined
  options?: {
    dir?: string
    now?: () => number
    limit?: number
  }
}

export function installHeartbeatListen(input: HeartbeatListenInput): () => void {
  const { ctx, logger, enabled } = input
  if (enabled !== true) return () => {}
  if (typeof ctx.on !== 'function') return () => {}
  const host = ctx as unknown as { on: (event: string, handler: unknown) => unknown }
  const options: BlockLedgerOptions = input.options?.dir === undefined ? {} : { dir: input.options.dir }
  const now = input.options?.now ?? (() => Date.now())
  const limit = input.options?.limit ?? HEARTBEAT_LISTEN_LIMIT
  let warnedFull = false

  const scope = (): LoopBrakeInput['config'] => {
    if (input.readConfig === undefined) return input.config
    try {
      return input.readConfig()
    } catch {
      return input.config
    }
  }

  const record = (sessionId: string, outcome: HeartbeatListenOutcome, code?: string): void => {
    if (readHeartbeatListenObservations(options).length >= limit) {
      if (!warnedFull) {
        warnedFull = true
        logger.warn(`heartbeat listener: observations reached the ${limit}-line cap; no more are recorded`)
      }
      return
    }
    appendObservation({
      v: 1,
      kind: 'heartbeat-listen',
      sessionId,
      outcome,
      ...code === undefined ? {} : { code },
      at: new Date(now()).toISOString(),
    }, options)
  }

  const tryRecord = (sessionId: string, outcome: HeartbeatListenOutcome, code?: string): void => {
    try {
      record(sessionId, outcome, code)
    } catch (error) {
      logger.warn(`heartbeat listener: could not record the observation: ${redactError(error)}`)
    }
  }

  const isBeat = (payload: HeartbeatPayload): boolean => {
    try {
      return heartbeatOf(payload) !== undefined
    } catch (error) {
      logger.warn(`heartbeat listener: could not tell whether this batch is a heartbeat: ${redactError(error)}`)
      return false
    }
  }

  const handle = async (payload: HeartbeatPayload, next: () => Promise<unknown>): Promise<unknown> => {
    if (!isBeat(payload)) return next()
    let review: HeartbeatReview
    try {
      review = reviewHeartbeat({ loop: input.loop, payload, config: scope })
    } catch (error) {
      logger.warn(`heartbeat listener: the brake review failed, continuing the turn: ${redactError(error)}`)
      return next()
    }
    const sessionId = sessionIdOf(payload)
    if (review.kind === 'stop') {
      tryRecord(sessionId, 'stopped', review.code)
      try {
        await input.loop?.stop({ sessionId, code: review.code, detail: review.detail })
      } catch (error) {
        logger.warn(`heartbeat listener: could not delete the stopped loop's schedule: ${redactError(error)}`)
      }
      return { kind: 'reject' }
    }
    tryRecord(sessionId, 'continued')
    return next()
  }

  const dispose = host.on('agent/pre-step', handle)
  return typeof dispose === 'function' ? dispose as () => void : () => {}
}
