
import { randomUUID } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { isAbsolute, resolve } from 'node:path'
import { normalizeWritePath, pathsOverlap } from '../paths.js'
import { quoteIsAssertion } from './approval.js'
import { blocksFile, type BlockLedgerOptions } from './paths.js'
import { appendBlockRowIfSplitMissing, canonicalJson, findBlockBySplit, sha256Hex } from './store.js'
import {
  BLOCK_INTAKE_LIMITS,
  BLOCK_LEDGER_VERSION,
  BlockIntakeError,
  type ApprovalKind,
  type BlockApproval,
  type BlockEntry,
  type BlockExecution,
  type BlockPreview,
  type BlockRow,
  type BlockStartResult,
  type BlockStatus,
} from './types.js'

export interface BlockEntryInput {
  title: string
  objective: string
  deliverable: string
  acceptance: string[]
  writesPaths?: string[]
  dependsOn?: string[]
  execution?: BlockExecution
  owner?: string
}

export interface PreviewInput {
  sessionId: string
  objective: string
  blocks: BlockEntryInput[]
  constraints?: string[]
  nonGoals?: string[]
  verify?: { blockSupervisor?: boolean }
  root?: string
  now?: number
}

export interface StartInput {
  sessionId: string
  previewId: string
  splitHash: string
  approval: { kind: ApprovalKind; quote: string; sourceMessageId?: string }
  messagesAfterPreview: string[]
  approved: boolean
  now?: number
}

export interface NormalizedBlock {
  title: string
  objective: string
  deliverable: string
  acceptance: string[]
  writesPaths: string[]
  dependsOn: string[]
  execution: BlockExecution
  owner?: string
}

export interface BlockSplit {
  objective: string
  blocks: NormalizedBlock[]
  constraints: string[]
  nonGoals: string[]
}

export interface StoredPreview {
  previewId: string
  sessionId: string
  splitHash: string
  render: string
  warnings: string[]
  expiresAt: string
  expiresAtMs: number
  createdAtMs: number
  split: BlockSplit
  verify?: { blockSupervisor?: boolean }
  root?: string
}

const APPROVAL_KINDS = new Set<string>(['preview', 'user', 'question-reply', 'request', 'operator', 'policy'])
const EXECUTIONS = new Set<string>(['foreman', 'workflow'])

const previews = new Map<string, StoredPreview>()

function fail(message: string): never {
  throw new BlockIntakeError('invalid', message)
}

function requireText(field: string, value: unknown, maxChars: number): string {
  if (typeof value !== 'string') fail(`${field} 必须是字符串`)
  const text = value.trim()
  if (text === '') fail(`${field} 不能为空`)
  if (text.length > maxChars) fail(`${field} 超过 ${maxChars} 个字符（实际 ${text.length}）`)
  return text
}

export function carriesQuote(message: string, quote: string): boolean {
  const needle = quote.replace(/\s+/gu, '')
  if (needle === '') return false
  return message.replace(/\s+/gu, '').includes(needle)
}

function requireList(
  field: string,
  value: unknown,
  maxItems: number,
  maxChars: number,
  minItems: number,
): string[] {
  if (!Array.isArray(value)) fail(`${field} 必须是字符串数组`)
  const out: string[] = []
  value.forEach((item, index) => {
    if (typeof item !== 'string') fail(`${field}[${index}] 必须是字符串`)
    const text = item.trim()
    if (text === '') return
    if (text.length > maxChars) fail(`${field}[${index}] 超过 ${maxChars} 个字符（实际 ${text.length}）`)
    if (!out.includes(text)) out.push(text)
  })
  if (out.length < minItems) {
    fail(`${field} 至少 ${minItems} 条（收到 ${out.length} 条，空串不算）`)
  }
  if (out.length > maxItems) fail(`${field} 最多 ${maxItems} 条（实际 ${out.length}）`)
  return out
}

function normalizePaths(field: string, value: unknown): string[] {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) fail(`${field} 必须是字符串数组`)
  if (value.length > BLOCK_INTAKE_LIMITS.writesPathsPerBlock) {
    fail(`${field} 最多 ${BLOCK_INTAKE_LIMITS.writesPathsPerBlock} 条（实际 ${value.length}）`)
  }
  const out: string[] = []
  value.forEach((item, index) => {
    if (typeof item !== 'string') fail(`${field}[${index}] 必须是字符串`)
    const text = item.trim()
    if (text === '') return
    if (text.length > BLOCK_INTAKE_LIMITS.pathChars) {
      fail(`${field}[${index}] 超过 ${BLOCK_INTAKE_LIMITS.pathChars} 个字符（实际 ${text.length}）`)
    }
    const normalized = normalizeWritePath(text)
    if (normalized === undefined) return
    if (!out.includes(normalized)) out.push(normalized)
  })
  return out
}

function normalizeEntry(raw: BlockEntryInput, index: number): NormalizedBlock {
  const at = `blocks[${index}]`
  if (typeof raw !== 'object' || raw === null) fail(`${at} 必须是对象`)
  const title = requireText(`${at}.title`, raw.title, BLOCK_INTAKE_LIMITS.titleChars)
  const objective = requireText(`${at}.objective`, raw.objective, BLOCK_INTAKE_LIMITS.objectiveChars)
  const deliverable = requireText(`${at}.deliverable`, raw.deliverable, BLOCK_INTAKE_LIMITS.deliverableChars)
  const acceptance = requireList(
    `${at}.acceptance`,
    raw.acceptance,
    BLOCK_INTAKE_LIMITS.criteriaPerBlock,
    BLOCK_INTAKE_LIMITS.criterionChars,
    1,
  )
  const writesPaths = normalizePaths(`${at}.writesPaths`, raw.writesPaths)
  const dependsOn =
    raw.dependsOn === undefined
      ? []
      : requireList(
          `${at}.dependsOn`,
          raw.dependsOn,
          BLOCK_INTAKE_LIMITS.writesPathsPerBlock,
          BLOCK_INTAKE_LIMITS.titleChars,
          0,
        )
  const execution = raw.execution ?? 'foreman'
  if (!EXECUTIONS.has(execution)) fail(`${at}.execution 必须是 foreman 或 workflow`)
  const owner = raw.owner === undefined ? undefined : requireText(`${at}.owner`, raw.owner, BLOCK_INTAKE_LIMITS.ownerChars)
  return {
    title,
    objective,
    deliverable,
    acceptance,
    writesPaths,
    dependsOn,
    execution,
    ...(owner === undefined ? {} : { owner }),
  }
}

function normalizeVerify(value: unknown): { blockSupervisor?: boolean } | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'object') fail('verify 必须是对象')
  const blockSupervisor = (value as { blockSupervisor?: unknown }).blockSupervisor
  return typeof blockSupervisor === 'boolean' ? { blockSupervisor } : {}
}

export function canonicalDirectory(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const text = value.trim()
  if (text === '' || !isAbsolute(text)) return undefined
  try {
    return realpathSync.native(text)
  } catch {
    return resolve(text)
  }
}

export function normalizeSplit(input: PreviewInput): BlockSplit {
  if (typeof input !== 'object' || input === null) fail('预览入参必须是对象')
  const objective = requireText('objective', input.objective, BLOCK_INTAKE_LIMITS.objectiveChars)
  if (!Array.isArray(input.blocks)) fail('blocks 必须是数组')
  if (input.blocks.length === 0) fail('blocks 至少 1 块')
  if (input.blocks.length > BLOCK_INTAKE_LIMITS.blocksPerPreview) {
    fail(`blocks 最多 ${BLOCK_INTAKE_LIMITS.blocksPerPreview} 块（实际 ${input.blocks.length} 块）`)
  }
  const blocks = input.blocks.map(normalizeEntry)
  const constraints =
    input.constraints === undefined
      ? []
      : requireList('constraints', input.constraints, BLOCK_INTAKE_LIMITS.writesPathsPerBlock, BLOCK_INTAKE_LIMITS.objectiveChars, 0)
  const nonGoals =
    input.nonGoals === undefined
      ? []
      : requireList('nonGoals', input.nonGoals, BLOCK_INTAKE_LIMITS.writesPathsPerBlock, BLOCK_INTAKE_LIMITS.objectiveChars, 0)
  return { objective, blocks, constraints, nonGoals }
}

export function splitHashOf(split: BlockSplit): string {
  return sha256Hex(canonicalJson(split))
}

function executionLabel(execution: BlockExecution): string {
  return execution === 'workflow' ? 'workflow 工作流' : 'foreman 调度'
}


function dependencyCycle(blocks: readonly NormalizedBlock[]): string | undefined {
  const byTitle = new Map(blocks.map(block => [block.title.trim(), block] as const))
  const state = new Map<string, 'visiting' | 'done'>()
  const walk = (title: string, path: string[]): string | undefined => {
    const seen = state.get(title)
    if (seen === 'done') return undefined
    if (seen === 'visiting') return [...path.slice(path.indexOf(title)), title].join(' → ')
    state.set(title, 'visiting')
    for (const dependency of byTitle.get(title)?.dependsOn ?? []) {
      const next = dependency.trim()
      if (!byTitle.has(next)) continue
      const found = walk(next, [...path, title])
      if (found !== undefined) return found
    }
    state.set(title, 'done')
    return undefined
  }
  for (const block of blocks) {
    const found = walk(block.title.trim(), [])
    if (found !== undefined) return found
  }
  return undefined
}

function collectWarnings(split: BlockSplit): string[] {
  const warnings: string[] = []
  const total = split.blocks.length
  if (total >= BLOCK_INTAKE_LIMITS.blocksPerPreview) {
    warnings.push(`块数 ${total} 已到上限 ${BLOCK_INTAKE_LIMITS.blocksPerPreview}，再多就要拆成两单`)
  } else if (total >= BLOCK_INTAKE_LIMITS.blocksPerPreview - 1) {
    warnings.push(`块数 ${total} 接近上限 ${BLOCK_INTAKE_LIMITS.blocksPerPreview}，再加一块就到顶`)
  }
  const seenTitles = new Map<string, number>()
  for (const block of split.blocks) {
    const key = block.title.trim()
    seenTitles.set(key, (seenTitles.get(key) ?? 0) + 1)
  }
  for (const [title, count] of seenTitles) {
    if (count > 1) warnings.push(`有两块都叫「${title}」：依赖是按标题匹配的，这里会指错块`)
  }
  for (let left = 0; left < split.blocks.length; left += 1) {
    for (let right = left + 1; right < split.blocks.length; right += 1) {
      const a = split.blocks[left]!
      const b = split.blocks[right]!
      const shared = a.writesPaths.find(one => b.writesPaths.some(other => pathsOverlap(one, other)))
      if (shared === undefined) continue
      warnings.push(`「${a.title}」和「${b.title}」都声明写 ${shared}：两块并行时会互相覆盖`)
    }
  }
  const cycle = dependencyCycle(split.blocks)
  if (cycle !== undefined) {
    warnings.push(`依赖成环：${cycle}——每一块都在等对方先被接受，谁也开不了工`)
  }
  const titles = new Set(split.blocks.map((block) => block.title))
  split.blocks.forEach((block, index) => {
    const at = `第 ${index + 1} 块「${block.title}」`
    if (block.acceptance.length === 0) {
      warnings.push(`${at}没有写验收条目，完工时没有可核对的标准`)
    }
    if (block.writesPaths.length === 0) {
      warnings.push(`${at}没有声明写范围（writesPaths 为空），并行时可能和别人撞文件`)
    }
    for (const dependency of block.dependsOn) {
      if (!titles.has(dependency)) {
        warnings.push(`${at}依赖「${dependency}」，这一单里找不到同名块`)
      }
    }
    if (block.execution === 'workflow' && block.owner === undefined) {
      warnings.push(`${at}用 workflow 执行但没给 owner（子代理名），派单时不知道交给谁`)
    }
  })
  return warnings
}

function renderPreview(split: BlockSplit, warnings: readonly string[]): string {
  const lines: string[] = []
  lines.push(`接单预览：${split.objective}`)
  lines.push(`这一单切成 ${split.blocks.length} 块。`)
  split.blocks.forEach((block, index) => {
    lines.push('')
    lines.push(`[${index + 1}] ${block.title}（${executionLabel(block.execution)}）`)
    lines.push(`  目标：${block.objective}`)
    lines.push(`  交付物：${block.deliverable}`)
    lines.push('  验收：')
    for (const criterion of block.acceptance) lines.push(`    - ${criterion}`)
    lines.push(`  写范围：${block.writesPaths.length === 0 ? '（没声明）' : block.writesPaths.join('、')}`)
    lines.push(`  依赖：${block.dependsOn.length === 0 ? '无' : block.dependsOn.join('、')}`)
    if (block.owner !== undefined) lines.push(`  交给：${block.owner}`)
  })
  if (split.constraints.length > 0) {
    lines.push('')
    lines.push(`约束：${split.constraints.join('；')}`)
  }
  if (split.nonGoals.length > 0) {
    lines.push(`不做：${split.nonGoals.join('；')}`)
  }
  if (warnings.length > 0) {
    lines.push('')
    lines.push('需要你留意：')
    for (const warning of warnings) lines.push(`  - ${warning}`)
  }
  lines.push('')
  lines.push('回复『确认』开工；要改就直接说改哪一块。')
  return lines.join('\n')
}

function evictOldest(sessionId: string): void {
  const mine = [...previews.values()].filter((entry) => entry.sessionId === sessionId)
  const excess = mine.length - BLOCK_INTAKE_LIMITS.previewsPerSession
  if (excess <= 0) return
  for (const entry of mine.slice(0, excess)) previews.delete(entry.previewId)
}

function evictOldestGlobally(): void {
  const excess = previews.size - BLOCK_INTAKE_LIMITS.previewsTotal
  if (excess <= 0) return
  const oldest = previews.keys()
  for (let index = 0; index < excess; index += 1) {
    const next = oldest.next()
    if (next.done) break
    previews.delete(next.value)
  }
}

export function previewBlocks(input: PreviewInput, options: BlockLedgerOptions = {}): BlockPreview {
  void options
  const sessionId = requireText('sessionId', input.sessionId, 200)
  const split = normalizeSplit(input)
  const splitHash = splitHashOf(split)
  const warnings = collectWarnings(split)
  const render = renderPreview(split, warnings)
  const nowMs = input.now === undefined ? Date.now() : input.now
  const expiresAtMs = nowMs + BLOCK_INTAKE_LIMITS.previewTtlMs
  const previewId = `bp-${randomUUID()}`
  const verify = normalizeVerify(input.verify)
  const root = canonicalDirectory(input.root)
  const stored: StoredPreview = {
    previewId,
    sessionId,
    splitHash,
    render,
    warnings,
    expiresAt: new Date(expiresAtMs).toISOString(),
    expiresAtMs,
    createdAtMs: nowMs,
    split,
    ...(verify === undefined ? {} : { verify }),
    ...(root === undefined ? {} : { root }),
  }
  previews.set(previewId, stored)
  evictOldest(sessionId)
  evictOldestGlobally()
  return {
    previewId,
    splitHash,
    render,
    warnings: [...warnings],
    requiresUserApproval: true,
    expiresAt: stored.expiresAt,
  }
}

export function previewById(previewId: string): StoredPreview | undefined {
  return previews.get(previewId)
}

export function resetPreviews(): void {
  previews.clear()
}

function rowStatus(row: BlockRow): BlockStatus {
  return row.blocks[0]?.status ?? 'open'
}

function dispatchEnvelopeOf(blocks: readonly BlockEntry[]): string {
  const parts = blocks.map((block) => {
    const scope = block.writesPaths.length === 0 ? '不写文件' : `写 ${block.writesPaths.join('、')}`
    const dependency = block.dependsOn.length === 0 ? '无依赖' : `依赖 ${block.dependsOn.join('、')}`
    const owner = block.owner === undefined ? '' : `，交给 ${block.owner}`
    return `${block.id}「${block.title}」${block.execution}${owner}（${scope}，${dependency}）`
  })
  return `派单 ${blocks.length} 块：${parts.join('；')}。`
}

export async function startBlock(
  input: StartInput,
  options: BlockLedgerOptions = {},
): Promise<BlockStartResult> {
  const sessionId = requireText('sessionId', input.sessionId, 200)
  const previewId = requireText('previewId', input.previewId, 200)
  const splitHash = requireText('splitHash', input.splitHash, 200)
  const approval = input.approval
  if (typeof approval !== 'object' || approval === null) fail('approval 必须是对象')
  if (!APPROVAL_KINDS.has(approval.kind)) fail('approval.kind 不是已知的审批来源')
  const quote = requireText('approval.quote', approval.quote, BLOCK_INTAKE_LIMITS.quoteChars)
  const nowMs = input.now === undefined ? Date.now() : input.now
  const messages = Array.isArray(input.messagesAfterPreview)
    ? input.messagesAfterPreview.filter((message): message is string => typeof message === 'string')
    : []

  const existing = await findBlockBySplit(sessionId, splitHash, options)
  if (existing !== undefined) {
    return {
      blockId: existing.id,
      status: rowStatus(existing),
      ledgerPath: blocksFile(options),
      dispatchEnvelope: dispatchEnvelopeOf(existing.blocks),
      reused: true,
    }
  }

  const preview = previews.get(previewId)
  if (preview === undefined || preview.sessionId !== sessionId) {
    throw new BlockIntakeError('not-found', `这个会话里没有预览 ${previewId}，请重新出单`)
  }
  if (nowMs >= preview.expiresAtMs) {
    throw new BlockIntakeError('preview-expired', `预览 ${previewId} 已在 ${preview.expiresAt} 过期，请重新出单`)
  }
  if (splitHash !== preview.splitHash) {
    throw new BlockIntakeError(
      'split-changed',
      `切分已经变了：预览是 ${preview.splitHash}，这次提交的是 ${splitHash}，请重新出单`,
    )
  }
  if (!messages.some((message) => carriesQuote(message, quote) && quoteIsAssertion(message, quote))) {
    throw new BlockIntakeError('approval-required', `预览之后没有一条消息明确说出「${quote}」（把它否掉或写成问句的不算），不能开工`)
  }
  if (input.approved !== true) {
    throw new BlockIntakeError('not-approval', '这一单还没有被明确点头（approved 不是 true），不能开工')
  }

  const atIso = new Date(nowMs).toISOString()
  const blocks: BlockEntry[] = preview.split.blocks.map((block, index) => ({
    id: `blk-${index + 1}`,
    title: block.title,
    objective: block.objective,
    deliverable: block.deliverable,
    acceptance: [...block.acceptance],
    writesPaths: [...block.writesPaths],
    dependsOn: [...block.dependsOn],
    execution: block.execution,
    ...(block.owner === undefined ? {} : { owner: block.owner }),
    status: 'open',
    tasks: [],
  }))
  const sourceMessageId = approval.sourceMessageId?.trim()
  const approvalRow: BlockApproval = {
    kind: approval.kind,
    quote,
    at: atIso,
    ...(sourceMessageId === undefined || sourceMessageId === '' ? {} : { sourceMessageId }),
  }
  const row: BlockRow = {
    v: BLOCK_LEDGER_VERSION,
    id: randomUUID(),
    sessionId,
    objective: preview.split.objective,
    splitHash,
    ...(preview.root === undefined ? {} : { root: preview.root }),
    approval: approvalRow,
    blocks,
    ...(preview.verify === undefined ? {} : { verify: { ...preview.verify } }),
    version: 1,
    createdAt: atIso,
    updatedAt: atIso,
    rowHash: '',
  }
  const committed = await appendBlockRowIfSplitMissing(row, options)
  const written = committed.row
  return {
    blockId: written.id,
    status: rowStatus(written),
    ledgerPath: blocksFile(options),
    dispatchEnvelope: dispatchEnvelopeOf(written.blocks),
    reused: committed.reused,
  }
}
