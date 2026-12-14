/**
 * One rule for "does this evidence lead back?" — shared by both handoffs.
 *
 * Two handoffs exist in this repository, and only one of them carries production
 * traffic:
 *
 * | side | entry | who writes it | who reads it |
 * | --- | --- | --- | --- |
 * | report | `src/report.ts` with the `handoff` option | the plugin's own report | a person, or another agent's context |
 * | desk | `dsh_close_block` → `src/supervisor/checks.ts` | the closing model, four lines | the next agent, and the judge |
 *
 * Both ask one question about the evidence row: does it name something the
 * reader can open, run again, or look up? That question is answered here and
 * nowhere else. `./contract.ts` validates one pointer per entry with
 * {@link judgeEvidenceText}; `src/supervisor/checks.ts` reads a whole evidence
 * line with {@link judgeEvidenceLine}. A second copy of the rules would drift,
 * and the two handoffs would then disagree about the same string.
 *
 * The judgement is structural: no filesystem, no model. It says what the text
 * is, not whether the artifact behind it still exists.
 */

import type { HandoffEvidencePointer } from './contract.js'

/** Maximum characters of one pointer text. */
export const POINTER_CHARS = 400

/** What one evidence pointer aims at. */
export type HandoffPointerKind = 'path' | 'command' | 'checkpoint'

/**
 * Why a text is not a pointer, as a key into `HANDOFF_ERRORS` in `./contract.ts`.
 * A key rather than the message, so this module stays free of the copy and the
 * two sides cannot end up with two different explanations.
 */
export type HandoffPointerCode = 'EVIDENCE_EMPTY' | 'EVIDENCE_NOT_VERIFIABLE'

/**
 * The outcome of judging one pointer: the pointer, or the reason it is not one.
 *
 * `verifiable: false` is not a failure of the handoff. The desk downgrades and
 * annotates, the contract keeps the text and marks it `unverified`; nothing is
 * thrown away.
 */
export type HandoffPointerJudgement =
  | { verifiable: true, pointer: HandoffEvidencePointer }
  | { verifiable: false, code: HandoffPointerCode }

/**
 * True when the path looks like a file reference rather than bare prose.
 * A verifiable pointer names a file: an absolute path, a `file://` URL, or a
 * relative path with a directory separator or file extension.
 */
export function looksLikeFilePath(path: string): boolean {
  const trimmed = path.trim()
  if (trimmed.length < 3) return false
  if (trimmed.startsWith('file://')) return true
  if (trimmed.startsWith('/') || trimmed.startsWith('./') || trimmed.startsWith('../')) return true
  if (/^[A-Za-z]:[\\/]/.test(trimmed)) return true
  if (trimmed.includes('/')) return true
  if (trimmed.includes('\\')) return true
  if (/\.[A-Za-z0-9]{1,10}$/.test(trimmed)) return true
  return false
}

/**
 * True when the text is a command someone can run again.
 *
 * Structural, not a shell parse: the first word must be a program name or a
 * path (ASCII, no spaces), and the text must either have another word or a
 * shell operator. That is what separates `npm test` from `it works` and from a
 * bare run id, which is a checkout id and not a command.
 */
export function looksLikeCommand(text: string): boolean {
  const trimmed = text.trim()
  if (trimmed === '' || trimmed.length > POINTER_CHARS) return false
  if (/[\r\n]/.test(trimmed)) return false
  const tokens = trimmed.split(/\s+/)
  const hasOperator = /[|<>;&]|\$\(/.test(trimmed)
  if (!hasOperator && tokens.length < 2) return false
  const first = tokens[0] ?? ''
  return /^[A-Za-z0-9_$~][\w./@+=:-]*$/.test(first) && /[A-Za-z]/.test(first)
}

/**
 * True when the text is a checkpoint identifier: one ASCII token, no spaces, at
 * least three characters. A run id from `src/checkpoint/` is the shape this is
 * written for; a path to a checkpoint file is the `path` kind instead.
 */
export function looksLikeCheckpointId(text: string): boolean {
  const trimmed = text.trim()
  if (trimmed.length < 3 || trimmed.length > 128) return false
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(trimmed)) return false
  // A hex id is an id even when every digit happens to be a letter.
  if (/^[0-9a-f]{7,64}$/i.test(trimmed)) return true
  // A day is a day. "yesterday, 2026-12-14" is not a thing anyone can go back to, and a
  // row written that way would otherwise count as evidence.
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return false
  // An identifier has a number in it, or it is long enough to be one: a bare word picked
  // out of a sentence ("all", "tests") is prose that happened to be short.
  if (!/\d/.test(trimmed)) return false
  return /[-_.:]/.test(trimmed) || trimmed.length >= 8
}

/**
 * Split the `path:12` / `path:12-30` / `path#L12` / `path#L12-L30` spellings
 * this repository already uses (`src/supervisor/checks.ts` documents the same
 * set) into the path and the first line number.
 */
export function splitInlineLine(text: string): { base: string, line?: number } {
  const hash = /^(.*)#L(\d+)(?:-L\d+)?$/.exec(text)
  if (hash !== null && hash[1] !== undefined && hash[2] !== undefined) {
    return { base: hash[1], line: Number(hash[2]) }
  }
  const colon = text.lastIndexOf(':')
  if (colon > 1) {
    const tail = text.slice(colon + 1)
    if (/^\d+(?:-\d+)?$/.test(tail)) {
      const first = tail.split('-')[0] ?? ''
      const line = Number(first)
      if (Number.isSafeInteger(line) && line >= 1) return { base: text.slice(0, colon), line }
    }
  }
  return { base: text }
}

/**
 * Judge one evidence pointer.
 *
 * A command is tested first: `git show HEAD:src/a.ts` contains a path, and the
 * pointer it makes is the command, which can be run again.
 *
 * @param text - the pointer as written.
 * @returns the pointer, or the catalogue key of the reason it is not one.
 */
export function judgeEvidenceText(text: string): HandoffPointerJudgement {
  const trimmed = text.trim()
  if (trimmed === '') return { verifiable: false, code: 'EVIDENCE_EMPTY' }
  if (looksLikeCommand(trimmed)) return { verifiable: true, pointer: { command: trimmed } }
  const inline = splitInlineLine(trimmed)
  if (inline.line !== undefined && looksLikeFilePath(inline.base)) {
    return { verifiable: true, pointer: { path: inline.base, line: inline.line } }
  }
  if (looksLikeFilePath(trimmed)) return { verifiable: true, pointer: { path: trimmed } }
  if (looksLikeCheckpointId(trimmed)) return { verifiable: true, pointer: { checkpoint: trimmed } }
  return { verifiable: false, code: 'EVIDENCE_NOT_VERIFIABLE' }
}

/** The label a four-line handoff puts in front of its evidence row. */
const EVIDENCE_LABEL = /^\s*(?:证据指针|证据|evidence)\s*[:：]\s*/i

/** What separates one claimed pointer from the next inside a line of prose. */
const PIECES = /[、，,；;|（）()【】[\]\s]+/

/** A checkpoint id read out of a sentence has to look like an id, not like a word. */
const ID_SHAPED = /[0-9.:_-]/

/**
 * Judge one whole evidence line of the four-line handoff.
 *
 * The desk's evidence row is a sentence, not an array of pointers: it is written
 * as `证据：<what I claim>`, and a real pointer may sit inside it next to prose.
 * So the line is read three ways, in order, and the first answer wins:
 *
 * 1. the whole line as one pointer (a row that is nothing but a pointer);
 * 2. every piece between separators, and between spaces, as one pointer;
 * 3. otherwise it is prose, and the reader is told so.
 *
 * Step 2 accepts a `path` or a `command` from any piece, but a `checkpoint` only
 * when the piece looks like an id: a bare ASCII word is a checkpoint id by shape,
 * so `我跑过了 unit test` would otherwise pass on the word `test`.
 *
 * @param line - the evidence row as written, label included.
 * @returns the pointer it points at, or the catalogue key of why it points at nothing.
 */
export function judgeEvidenceLine(line: string): HandoffPointerJudgement {
  const body = line.replace(EVIDENCE_LABEL, '')
  const whole = judgeEvidenceText(body)
  if (whole.verifiable) return whole
  for (const piece of body.split(PIECES)) {
    const text = piece.trim()
    if (text.length < 3) continue
    const judged = judgeEvidenceText(text)
    if (!judged.verifiable) continue
    if (judged.pointer.checkpoint !== undefined && !ID_SHAPED.test(text)) continue
    return judged
  }
  return whole
}
