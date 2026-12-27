
import { POINTER_CHARS, judgeEvidenceText, looksLikeCheckpointId, looksLikeCommand, looksLikeFilePath, splitInlineLine } from './pointer.js'

export type HandoffEvidenceKind = 'path' | 'command' | 'checkpoint'

export interface HandoffUnverifiedPointer {
  raw: string
  reason: HandoffErrorText
}

export interface HandoffEvidencePointer {
  path?: string
  command?: string
  checkpoint?: string
  checksum?: string
  line?: number
  unverified?: HandoffUnverifiedPointer
}

export interface HandoffContract {
  conclusion: string
  evidence: HandoffEvidencePointer[]
  openQuestions: string[]
  nextSteps: string[]
}

export interface HandoffErrorText {
  zh: string
  en: string
}

export const HANDOFF_LIMITS = {
  conclusionChars: 4_000,
  itemChars: 600,
  pathChars: 400,
  pointerChars: POINTER_CHARS,
  evidenceItems: 32,
  questionItems: 32,
  stepItems: 32,
} as const

export const HANDOFF_ERRORS = {
  MISSING_CONCLUSION: {
    zh: '交接契约缺少“结论”：结论不能为空，必须是一行非空文字。',
    en: 'Handoff contract is missing "conclusion": conclusion must be a non-empty string.',
  },
  MISSING_EVIDENCE: {
    zh: '交接契约缺少“证据指针”：至少需要一条可复验的证据指针。',
    en: 'Handoff contract is missing "evidence": at least one verifiable evidence pointer is required.',
  },
  MISSING_OPEN_QUESTIONS: {
    zh: '交接契约缺少“未决问题”：至少需要一条未决问题。',
    en: 'Handoff contract is missing "open questions": at least one open question is required.',
  },
  MISSING_NEXT_STEPS: {
    zh: '交接契约缺少“下一步”：至少需要一条下一步。',
    en: 'Handoff contract is missing "next steps": at least one next step is required.',
  },
  EVIDENCE_NOT_VERIFIABLE: {
    zh: '不是可指回的指针：既不是文件路径（可带行号）、可重跑的命令，也不是 checkpoint 标识；纯文字自述不算证据。',
    en: 'Not a pointer: not a file path (with an optional line), a re-runnable command, or a checkpoint id; bare prose is not evidence.',
  },
  EVIDENCE_CHECKSUM_MALFORMED: {
    zh: 'checksum 不是 7-128 位十六进制，指不回被引用的内容。',
    en: 'checksum is not 7-128 hex characters, so it does not point at the referenced content.',
  },
  EVIDENCE_LINE_MALFORMED: {
    zh: 'line 不是 ≥1 的整数行号，定位不到被引用的位置。',
    en: 'line is not an integer line number >= 1, so it locates nothing.',
  },
  EVIDENCE_MULTIPLE_TARGETS: {
    zh: '一条证据只能指向一种目标（path / command / checkpoint），这里同时给了多个。',
    en: 'One pointer names exactly one target (path / command / checkpoint); this entry names more than one.',
  },
  EVIDENCE_EMPTY: {
    zh: '这条证据是空的：既没有路径、命令，也没有 checkpoint 标识。',
    en: 'This pointer is empty: it names no path, no command, and no checkpoint.',
  },
  TOO_MANY_ITEMS: {
    zh: '这一项超过条数上限：请合并或删减，不是补更多。',
    en: 'This field is over its item limit: merge or drop items, do not add more.',
  },
  TOO_LONG_TEXT: {
    zh: '这一项超过长度上限：请写短，不是补长。',
    en: 'This field is over its length limit: write it shorter, not longer.',
  },
} as const satisfies Record<string, HandoffErrorText>

export class HandoffContractError extends Error {
  readonly field: string
  readonly zh: string
  readonly en: string
  constructor(field: string, text: HandoffErrorText, detail?: string) {
    const zh = detail === undefined ? text.zh : `${text.zh}（${detail}）`
    const en = detail === undefined ? text.en : `${text.en} (${detail})`
    super(`${zh} / ${en}`)
    this.name = 'HandoffContractError'
    this.field = field
    this.zh = zh
    this.en = en
  }
}

function record(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new HandoffContractError(path, HANDOFF_ERRORS.EVIDENCE_NOT_VERIFIABLE, `handoff ${path} must be an object / 交接契约 ${path} 必须是对象`)
  }
  return value as Record<string, unknown>
}

function nonEmptyString(value: unknown, path: string, max: number, missing: HandoffErrorText): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new HandoffContractError(path, missing)
  }
  const trimmed: string = value.trim()
  if (trimmed.length > max) {
    throw new HandoffContractError(path, HANDOFF_ERRORS.TOO_LONG_TEXT, `exceeds ${max} characters / 超过 ${max} 字符`)
  }
  return trimmed
}

function stringList(value: unknown, path: string, maxItems: number, maxChars: number, missing: HandoffErrorText): string[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new HandoffContractError(path, missing)
  }
  if (value.length > maxItems) {
    throw new HandoffContractError(path, HANDOFF_ERRORS.TOO_MANY_ITEMS, `exceeds ${maxItems} items / 超过 ${maxItems} 条`)
  }
  return value.map((item: unknown, index: number) => {
    if (typeof item !== 'string' || item.trim() === '') {
      throw new HandoffContractError(`${path}[${index}]`, missing)
    }
    const trimmed: string = item.trim()
    if (trimmed.length > maxChars) {
      throw new HandoffContractError(`${path}[${index}]`, HANDOFF_ERRORS.TOO_LONG_TEXT, `exceeds ${maxChars} characters / 超过 ${maxChars} 字符`)
    }
    return trimmed
  })
}

function bound(text: string, max: number): string {
  const compact = text.replace(/\s+/g, ' ').trim()
  return compact.length <= max ? compact : `${compact.slice(0, max - 1)}…`
}

function rawPointerText(entry: unknown): string {
  if (typeof entry === 'string') return bound(entry, HANDOFF_LIMITS.pointerChars)
  if (typeof entry === 'object' && entry !== null && !Array.isArray(entry)) {
    const source = entry as Record<string, unknown>
    const parts: string[] = []
    for (const key of ['path', 'command', 'checkpoint', 'checksum', 'line'] as const) {
      const value = source[key]
      if (value === undefined || value === null) continue
      parts.push(`${key}=${typeof value === 'string' ? value.trim() : String(value)}`)
    }
    if (parts.length > 0) return bound(parts.join(' '), HANDOFF_LIMITS.pointerChars)
  }
  try {
    return bound(JSON.stringify(entry) ?? '', HANDOFF_LIMITS.pointerChars)
  } catch {
    return bound(String(entry), HANDOFF_LIMITS.pointerChars)
  }
}

type PointerCheck =
  | { ok: true; pointer: HandoffEvidencePointer }
  | { ok: false; reason: HandoffErrorText }

function checkText(text: string): PointerCheck {
  const judged = judgeEvidenceText(text)
  if (!judged.verifiable) return { ok: false, reason: HANDOFF_ERRORS[judged.code] }
  return { ok: true, pointer: judged.pointer }
}

function checkObject(entry: Record<string, unknown>): PointerCheck {
  const targets: Array<{ kind: HandoffEvidenceKind; value: unknown }> = []
  for (const kind of ['path', 'command', 'checkpoint'] as const) {
    const value = entry[kind]
    if (value === undefined || value === null) continue
    targets.push({ kind, value })
  }
  if (targets.length === 0) return { ok: false, reason: HANDOFF_ERRORS.EVIDENCE_EMPTY }
  if (targets.length > 1) return { ok: false, reason: HANDOFF_ERRORS.EVIDENCE_MULTIPLE_TARGETS }
  const target = targets[0]!
  if (typeof target.value !== 'string') return { ok: false, reason: HANDOFF_ERRORS.EVIDENCE_NOT_VERIFIABLE }
  const text = target.value.trim()
  if (text === '') return { ok: false, reason: HANDOFF_ERRORS.EVIDENCE_EMPTY }
  if (text.length > HANDOFF_LIMITS.pointerChars) return { ok: false, reason: HANDOFF_ERRORS.EVIDENCE_NOT_VERIFIABLE }

  let checksum: string | undefined
  const checksumRaw = entry['checksum']
  if (checksumRaw !== undefined && checksumRaw !== null) {
    if (typeof checksumRaw !== 'string' || !/^[0-9a-f]{7,128}$/i.test(checksumRaw.trim())) {
      return { ok: false, reason: HANDOFF_ERRORS.EVIDENCE_CHECKSUM_MALFORMED }
    }
    checksum = checksumRaw.trim().toLowerCase()
  }
  let line: number | undefined
  const lineRaw = entry['line']
  if (lineRaw !== undefined && lineRaw !== null) {
    if (typeof lineRaw !== 'number' || !Number.isSafeInteger(lineRaw) || lineRaw < 1 || lineRaw > 10_000_000) {
      return { ok: false, reason: HANDOFF_ERRORS.EVIDENCE_LINE_MALFORMED }
    }
    line = lineRaw
  }

  const pointer: HandoffEvidencePointer = {}
  if (target.kind === 'path') {
    const inline = splitInlineLine(text)
    if (inline.line !== undefined && looksLikeFilePath(inline.base)) {
      pointer.path = inline.base
      if (line === undefined) line = inline.line
    } else if (looksLikeFilePath(text)) {
      pointer.path = text
    } else {
      return { ok: false, reason: HANDOFF_ERRORS.EVIDENCE_NOT_VERIFIABLE }
    }
  } else if (target.kind === 'command') {
    if (!looksLikeCommand(text)) return { ok: false, reason: HANDOFF_ERRORS.EVIDENCE_NOT_VERIFIABLE }
    pointer.command = text
  } else {
    if (!looksLikeCheckpointId(text)) return { ok: false, reason: HANDOFF_ERRORS.EVIDENCE_NOT_VERIFIABLE }
    pointer.checkpoint = text
  }
  if (checksum !== undefined) pointer.checksum = checksum
  if (line !== undefined) pointer.line = line
  return { ok: true, pointer }
}

function carriedUnverified(entry: Record<string, unknown>): HandoffUnverifiedPointer | undefined {
  const note = entry['unverified']
  if (typeof note !== 'object' || note === null || Array.isArray(note)) return undefined
  const source = note as Record<string, unknown>
  const raw = source['raw']
  const reason = source['reason']
  if (typeof raw !== 'string') return undefined
  if (typeof reason !== 'object' || reason === null || Array.isArray(reason)) return undefined
  const text = reason as Record<string, unknown>
  const zh = text['zh']
  const en = text['en']
  if (typeof zh !== 'string' || typeof en !== 'string') return undefined
  return {
    raw: bound(raw, HANDOFF_LIMITS.pointerChars),
    reason: { zh: bound(zh, HANDOFF_LIMITS.itemChars), en: bound(en, HANDOFF_LIMITS.itemChars) },
  }
}

function evidencePointer(entry: unknown): HandoffEvidencePointer {
  if (typeof entry === 'object' && entry !== null && !Array.isArray(entry)) {
    const carried = carriedUnverified(entry as Record<string, unknown>)
    if (carried !== undefined) return { unverified: carried }
  }
  let check: PointerCheck
  if (typeof entry === 'string') check = checkText(entry.trim())
  else if (typeof entry === 'object' && entry !== null && !Array.isArray(entry)) check = checkObject(entry as Record<string, unknown>)
  else check = { ok: false, reason: HANDOFF_ERRORS.EVIDENCE_NOT_VERIFIABLE }
  if (check.ok) return check.pointer
  return { unverified: { raw: rawPointerText(entry), reason: check.reason } }
}

export function assertHandoffContract(value: unknown): HandoffContract {
  const root = record(value, 'handoff')
  const conclusion = nonEmptyString(root['conclusion'], 'handoff.conclusion', HANDOFF_LIMITS.conclusionChars, HANDOFF_ERRORS.MISSING_CONCLUSION)
  const evidenceRaw: unknown = root['evidence']
  if (!Array.isArray(evidenceRaw) || evidenceRaw.length === 0) {
    throw new HandoffContractError('handoff.evidence', HANDOFF_ERRORS.MISSING_EVIDENCE)
  }
  if (evidenceRaw.length > HANDOFF_LIMITS.evidenceItems) {
    throw new HandoffContractError('handoff.evidence', HANDOFF_ERRORS.TOO_MANY_ITEMS, `exceeds ${HANDOFF_LIMITS.evidenceItems} items / 超过 ${HANDOFF_LIMITS.evidenceItems} 条`)
  }
  const evidence = evidenceRaw.map((item: unknown) => evidencePointer(item))
  const openQuestions = stringList(root['openQuestions'], 'handoff.openQuestions', HANDOFF_LIMITS.questionItems, HANDOFF_LIMITS.itemChars, HANDOFF_ERRORS.MISSING_OPEN_QUESTIONS)
  const nextSteps = stringList(root['nextSteps'], 'handoff.nextSteps', HANDOFF_LIMITS.stepItems, HANDOFF_LIMITS.itemChars, HANDOFF_ERRORS.MISSING_NEXT_STEPS)
  return { conclusion, evidence, openQuestions, nextSteps }
}

export function isHandoffContract(value: unknown): value is HandoffContract {
  try {
    assertHandoffContract(value)
    return true
  } catch {
    return false
  }
}

export function handoffUnverifiedPointers(contract: HandoffContract): HandoffEvidencePointer[] {
  return contract.evidence.filter(pointer => pointer.unverified !== undefined)
}
