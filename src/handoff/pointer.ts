
import type { HandoffEvidencePointer } from './contract.js'

export const POINTER_CHARS = 400

export type HandoffPointerKind = 'path' | 'command' | 'checkpoint'

export type HandoffPointerCode = 'EVIDENCE_EMPTY' | 'EVIDENCE_NOT_VERIFIABLE'

export type HandoffPointerJudgement =
  | { verifiable: true, pointer: HandoffEvidencePointer }
  | { verifiable: false, code: HandoffPointerCode }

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

export function looksLikeCheckpointId(text: string): boolean {
  const trimmed = text.trim()
  if (trimmed.length < 3 || trimmed.length > 128) return false
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(trimmed)) return false
  if (/^[0-9a-f]{7,64}$/i.test(trimmed)) return true
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return false
  if (!/\d/.test(trimmed)) return false
  return /[-_.:]/.test(trimmed) || trimmed.length >= 8
}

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

const EVIDENCE_LABEL = /^\s*(?:证据指针|证据|evidence)\s*[:：]\s*/i

const PIECES = /[、，,；;|（）()【】[\]\s]+/

const ID_SHAPED = /[0-9.:_-]/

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
