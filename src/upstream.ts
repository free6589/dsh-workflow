
export const UPSTREAM_LIMITS = {
  perTaskChars: 2000,
  totalChars: 12000,
  items: 4,
} as const

export interface UpstreamEvidenceSource {
  readonly id: string
  readonly summary: string
  readonly deliverables?: readonly { readonly description: string, readonly locator: string }[]
  readonly evidence?: readonly { readonly claim: string, readonly source: string }[]
  readonly filesChanged?: readonly string[]
  readonly testsRun?: readonly { readonly command: string, readonly status: string, readonly detail?: string }[]
}

export interface UpstreamDigest {
  readonly text: string
  readonly missing: readonly string[]
}

export const UPSTREAM_HEADER = 'UPSTREAM EVIDENCE (produced by tasks this run already verified; build on it, and never treat it as evidence for your own acceptance criteria):'

export function upstreamDigest(
  entries: readonly UpstreamEvidenceSource[],
  declared: readonly string[],
  limits: { readonly perTaskChars: number, readonly totalChars: number, readonly items: number },
): UpstreamDigest {
  const maxItems = Math.max(1, Math.floor(limits.items))

  function clip(value: unknown, max: number): string {
    const text = typeof value === 'string' ? value.trim() : ''
    if (text.length <= max) return text
    return text.slice(0, Math.max(0, max - 3)) + '...'
  }

  function hasArtifact(entry: UpstreamEvidenceSource): boolean {
    const deliverables = Array.isArray(entry.deliverables) ? entry.deliverables : []
    const evidence = Array.isArray(entry.evidence) ? entry.evidence : []
    const files = Array.isArray(entry.filesChanged) ? entry.filesChanged : []
    const tests = Array.isArray(entry.testsRun) ? entry.testsRun : []
    for (let i = 0; i < deliverables.length; i += 1) {
      const item = deliverables[i]
      if (item && clip(item.description, 10) !== '' && clip(item.locator, 10) !== '') return true
    }
    for (let i = 0; i < evidence.length; i += 1) {
      const item = evidence[i]
      if (item && clip(item.claim, 10) !== '' && clip(item.source, 10) !== '') return true
    }
    for (let i = 0; i < files.length; i += 1) {
      if (clip(files[i], 10) !== '') return true
    }
    for (let i = 0; i < tests.length; i += 1) {
      const item = tests[i]
      if (item && item.status === 'passed' && clip(item.command, 10) !== '') return true
    }
    return false
  }

  function blockOf(entry: UpstreamEvidenceSource, budget: number): string {
    const lines: string[] = []
    const summary = clip(entry.summary, 600)
    lines.push('task ' + entry.id + ': ' + (summary === '' ? '(no summary)' : summary))
    const deliverables = Array.isArray(entry.deliverables) ? entry.deliverables : []
    for (let i = 0; i < deliverables.length && i < maxItems; i += 1) {
      const item = deliverables[i]
      if (!item) continue
      const description = clip(item.description, 200)
      const locator = clip(item.locator, 240)
      if (description === '' || locator === '') continue
      lines.push('  - deliverable: ' + description + ' -- ' + locator)
    }
    const evidence = Array.isArray(entry.evidence) ? entry.evidence : []
    for (let i = 0; i < evidence.length && i < maxItems; i += 1) {
      const item = evidence[i]
      if (!item) continue
      const claim = clip(item.claim, 200)
      const source = clip(item.source, 240)
      if (claim === '' || source === '') continue
      lines.push('  - evidence: ' + claim + ' -- ' + source)
    }
    const files = Array.isArray(entry.filesChanged) ? entry.filesChanged : []
    for (let i = 0; i < files.length && i < maxItems; i += 1) {
      const file = clip(files[i], 240)
      if (file !== '') lines.push('  - changed: ' + file)
    }
    const tests = Array.isArray(entry.testsRun) ? entry.testsRun : []
    for (let i = 0; i < tests.length && i < maxItems; i += 1) {
      const item = tests[i]
      if (!item || item.status !== 'passed') continue
      const command = clip(item.command, 240)
      if (command !== '') lines.push('  - ran: ' + command + ' (passed)')
    }
    return clip(lines.join('\n'), budget)
  }

  const usable: UpstreamEvidenceSource[] = []
  const missing: string[] = []
  for (let d = 0; d < declared.length; d += 1) {
    const id = declared[d]
    if (id === undefined) continue
    let found: UpstreamEvidenceSource | undefined
    for (let e = 0; e < entries.length; e += 1) {
      const candidate = entries[e]
      if (candidate !== undefined && candidate.id === id) { found = candidate; break }
    }
    if (found === undefined || !hasArtifact(found)) { missing.push(id); continue }
    usable.push(found)
  }
  if (usable.length === 0) return { text: '', missing }

  const headerRoom = Math.max(0, Math.floor(limits.totalChars) - UPSTREAM_HEADER.length - 1)
  const share = Math.max(1, Math.min(Math.floor(limits.perTaskChars), Math.floor(headerRoom / usable.length)))
  const lines: string[] = [UPSTREAM_HEADER]
  for (let i = 0; i < usable.length; i += 1) {
    const entry = usable[i]
    if (entry !== undefined) lines.push(blockOf(entry, share))
  }
  return { text: lines.join('\n'), missing }
}

export function upstreamDigestSource(): string {
  return [
    `const UPSTREAM_HEADER = ${JSON.stringify(UPSTREAM_HEADER)};`,
    `const UPSTREAM_LIMITS = ${JSON.stringify(UPSTREAM_LIMITS)};`,
    `const upstreamDigest = ${upstreamDigest.toString()};`,
  ].join('\n')
}