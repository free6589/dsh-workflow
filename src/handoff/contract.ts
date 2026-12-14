/**
 * Handoff contract (交接契约): fixed four-line handoff for the next agent.
 *
 * The contract is exactly four rows:
 *
 * 1. 结论 / Conclusion — what was decided or achieved.
 * 2. 证据指针 / Evidence — pointers that lead back to something the next agent
 *    can open and look at: a file path (optionally with a line and/or a
 *    checksum), a command that can be run again, or a checkpoint id. Bare
 *    prose is never evidence.
 * 3. 未决问题 / Open questions — what is still unknown or disputed.
 * 4. 下一步 / Next steps — what the next agent should do.
 *
 * Two different things can go wrong, and they are not the same failure:
 *
 * - A missing row fails closed: {@link assertHandoffContract} throws a
 *   {@link HandoffContractError} that carries both languages, so the next agent
 *   is rejected with a reason instead of silently continuing on half a handoff.
 * - A weak evidence pointer degrades: the pointer is kept verbatim, marked
 *   `unverified`, and every renderer prints `unverified evidence pointer: …`.
 *   The next agent still gets the conclusion, the open questions and the next
 *   steps — and it is told, inside the same block, that the evidence does not
 *   hold up. Throwing instead would delete the three rows that did hold up at
 *   the exact moment they are worth the most.
 *
 * The judgement is structural only: this module never touches the filesystem.
 * The report travels — into a conversation, a carry-over digest, another
 * agent's context — so an existence check made here would be a claim about this
 * machine at this second: the reader cannot re-run it, and it goes stale the
 * moment an artifact is rebuilt. Saying plainly what was written is more useful
 * than pretending to verify it.
 */

import { POINTER_CHARS, judgeEvidenceText, looksLikeCheckpointId, looksLikeCommand, looksLikeFilePath, splitInlineLine } from './pointer.js'

/** What one evidence pointer aims at. */
export type HandoffEvidenceKind = 'path' | 'command' | 'checkpoint'

/**
 * Why a pointer is not evidence, in both languages. Carried by the pointer
 * itself, so the annotation can be rendered in either language later.
 */
export interface HandoffUnverifiedPointer {
  /** The pointer as the caller wrote it, in compact `key=value` form and bounded. */
  raw: string
  /** What is wrong with it, bilingual. */
  reason: HandoffErrorText
}

/**
 * One evidence pointer.
 *
 * Exactly one of `path` / `command` / `checkpoint` names the target; `checksum`
 * and `line` are optional check bits that narrow it. A pointer that fails the
 * structural check carries `unverified` instead of a target: it is kept, not
 * dropped, so the reader sees what was actually claimed.
 */
export interface HandoffEvidencePointer {
  /** Checkpoint file path or artifact file path (e.g. `checkpoints/run.json`, `src/report.ts`). */
  path?: string
  /** A command the next agent can run again (e.g. `npm test`, `git show HEAD:src/a.ts`). */
  command?: string
  /** A checkpoint identifier (e.g. a run id written by `src/checkpoint/`). */
  checkpoint?: string
  /** Checksum of the referenced content (hex, 7-128 characters). */
  checksum?: string
  /** 1-based line number inside the referenced file. */
  line?: number
  /** Present only when the pointer could not be verified structurally. */
  unverified?: HandoffUnverifiedPointer
}

/** The fixed four-line handoff contract. */
export interface HandoffContract {
  /** 结论 / Conclusion. */
  conclusion: string
  /** 证据指针 / Evidence pointers (at least one; weak ones are marked, not dropped). */
  evidence: HandoffEvidencePointer[]
  /** 未决问题 / Open questions (at least one). */
  openQuestions: string[]
  /** 下一步 / Next steps (at least one). */
  nextSteps: string[]
}

/** Bilingual error text: Chinese first, English second. */
export interface HandoffErrorText {
  zh: string
  en: string
}

/** Bounds for handoff fields (same scale as the checkpoint text bounds). */
export const HANDOFF_LIMITS = {
  /** Maximum characters of the conclusion. */
  conclusionChars: 4_000,
  /** Maximum characters of one open question / next step. */
  itemChars: 600,
  /** Maximum characters of one evidence path. */
  pathChars: 400,
  /** Maximum characters of one evidence pointer (a path, a command, a checkpoint id, or a raw text). */
  pointerChars: POINTER_CHARS,
  /** Maximum evidence pointers in one contract. */
  evidenceItems: 32,
  /** Maximum open questions in one contract. */
  questionItems: 32,
  /** Maximum next steps in one contract. */
  stepItems: 32,
} as const

/**
 * Bilingual error catalogue. Every validation failure maps to one entry here,
 * so the caller can show either language without re-deriving the message. The
 * `EVIDENCE_*` entries are also the reasons a pointer is marked unverified.
 */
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

/** Why a handoff operation failed. `field` drives test and caller branching. */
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

/** Collapse whitespace and cut to `max`, so an annotation always stays on one line. */
function bound(text: string, max: number): string {
  const compact = text.replace(/\s+/g, ' ').trim()
  return compact.length <= max ? compact : `${compact.slice(0, max - 1)}…`
}

/** A compact, single-line rendering of a pointer entry, for the annotation. */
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

/** The outcome of checking one pointer: a pointer, or the reason it is not one. */
type PointerCheck =
  | { ok: true; pointer: HandoffEvidencePointer }
  | { ok: false; reason: HandoffErrorText }

/**
 * One text pointer, judged by the rule both handoffs share (`./pointer.ts`).
 * The catalogue key it answers with is mapped to the bilingual message here, so
 * the reason a desk annotation prints and the reason a rendered report prints
 * are the same sentence.
 * @param text - the pointer as written.
 * @returns the pointer, or the reason it is not one.
 */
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

/**
 * A pointer that already carries a valid `unverified` note is carried through
 * unchanged, so validating a validated contract is a no-op. Trusting the note
 * can only ever weaken a pointer, never fake a verification.
 */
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
  // Every other string in this contract is bounded; a reason a caller writes is no
  // exception, or one handoff can carry an unbounded paragraph into the verdict record.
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

/**
 * Validate an unknown value as a handoff contract.
 *
 * A missing row fails closed. A weak evidence pointer does not: it is kept and
 * marked `unverified`, because the block is what the next agent reads.
 */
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

/** True when the value already satisfies the contract's shape; never throws. */
export function isHandoffContract(value: unknown): value is HandoffContract {
  try {
    assertHandoffContract(value)
    return true
  } catch {
    return false
  }
}

/** The pointers that failed the structural check, in order. Empty when every pointer holds up. */
export function handoffUnverifiedPointers(contract: HandoffContract): HandoffEvidencePointer[] {
  return contract.evidence.filter(pointer => pointer.unverified !== undefined)
}
