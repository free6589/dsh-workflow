/**
 * Handoff contract rendering (交接契约渲染): fixed four-line bilingual block.
 *
 * This module is intentionally additive: it never parses or rewrites the main
 * report flow. `src/report.ts` calls {@link renderHandoff} (or
 * {@link renderHandoffSection}) to append the contract block when a validated
 * contract is attached to the report.
 *
 * A pointer the contract marked `unverified` is printed on the evidence line
 * with {@link UNVERIFIED_EVIDENCE_MARKER} in front, so the downgrade is visible
 * in the text the next agent actually reads — and, because the marker is ASCII,
 * it survives any language choice and can be grepped for. The four-line shape
 * never changes: an annotation rides inside the evidence row, it does not add a
 * fifth one.
 */

import type { HandoffContract, HandoffEvidencePointer } from './contract.js'

/** Reader's language; picks which heading copy is used. Default `zh`. */
export type HandoffLang = 'zh' | 'en'

/** Fixed four-line headings, in output order (conclusion / evidence / open questions / next steps). */
export const HANDOFF_HEADINGS: Record<HandoffLang, [string, string, string, string]> = {
  zh: ['结论', '证据指针', '未决问题', '下一步'],
  en: ['Conclusion', 'Evidence', 'Open questions', 'Next steps'],
}

/** The marker every unverified evidence pointer is printed with. */
export const UNVERIFIED_EVIDENCE_MARKER = 'unverified evidence pointer:'

/** Maximum characters of one rendered evidence item (a pointer or an annotation). */
const EVIDENCE_ITEM_CHARS = 400

function oneLine(value: string, max: number): string {
  const compact = value.replace(/\s+/g, ' ').trim()
  return compact.length <= max ? compact : `${compact.slice(0, max - 1)}…`
}

/** One verified pointer: its target, then the check bits that narrow it. */
function formatPointer(pointer: HandoffEvidencePointer): string {
  const targets: string[] = []
  if (pointer.path !== undefined) targets.push(pointer.path)
  if (pointer.command !== undefined) targets.push(`$ ${pointer.command}`)
  if (pointer.checkpoint !== undefined) targets.push(`checkpoint ${pointer.checkpoint}`)
  const parts = [targets.length === 0 ? '—' : targets.join(' ')]
  const checkBits: string[] = []
  if (pointer.checksum !== undefined) checkBits.push(`checksum ${pointer.checksum}`)
  if (pointer.line !== undefined) checkBits.push(`line ${pointer.line}`)
  if (checkBits.length > 0) parts.push(checkBits.join(', '))
  return parts.join(' — ')
}

/** One unverified pointer: the marker, what was written, and why it is not evidence. */
function formatUnverified(pointer: HandoffEvidencePointer, lang: HandoffLang): string {
  const note = pointer.unverified
  if (note === undefined) return ''
  const reason = lang === 'zh' ? note.reason.zh : note.reason.en
  const wrapped = lang === 'zh' ? `（${reason}）` : ` (${reason})`
  return `${UNVERIFIED_EVIDENCE_MARKER} ${note.raw}${wrapped}`
}

/**
 * Render one validated contract as a fixed four-line block.
 *
 * @param contract - already validated by `assertHandoffContract`.
 * @param lang - heading language (default `zh`; content is rendered as given).
 * @returns the block: four labelled lines, always in the same order.
 */
export function renderHandoff(contract: HandoffContract, lang: HandoffLang = 'zh'): string {
  const [conclusionLabel, evidenceLabel, openLabel, nextLabel] = HANDOFF_HEADINGS[lang] ?? HANDOFF_HEADINGS.zh
  const sep = lang === 'zh' ? '：' : ': '
  const joiner = lang === 'zh' ? '；' : '; '
  const verified: string[] = []
  const unverified: string[] = []
  for (const pointer of contract.evidence) {
    if (pointer.unverified === undefined) verified.push(formatPointer(pointer))
    else unverified.push(formatUnverified(pointer, lang))
  }
  // Verified pointers first: the downgrade is the exception and reads as one.
  const evidenceText = [...verified, ...unverified]
    .filter(item => item !== '')
    .map(item => oneLine(item, EVIDENCE_ITEM_CHARS))
    .join(joiner)
  return [
    `${conclusionLabel}${sep}${oneLine(contract.conclusion, 600)}`,
    `${evidenceLabel}${sep}${evidenceText === '' ? '—' : evidenceText}`,
    `${openLabel}${sep}${contract.openQuestions.map(item => oneLine(item, 300)).join(joiner)}`,
    `${nextLabel}${sep}${contract.nextSteps.map(item => oneLine(item, 300)).join(joiner)}`,
  ].join('\n')
}

/**
 * Render the full section block a report appends: a `Handoff:` / `交接契约：`
 * header followed by the fixed four-line block.
 */
export function renderHandoffSection(contract: HandoffContract, lang: HandoffLang = 'zh'): string {
  const header = lang === 'zh' ? '交接契约：' : 'Handoff:'
  return `${header}\n${renderHandoff(contract, lang)}`
}
