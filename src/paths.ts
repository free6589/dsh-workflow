
export const WRITE_PATH_LIMITS = {
  items: 16,
  chars: 300,
  total: 64,
} as const

export function normalizeWritePath(raw: string): string | undefined {
  const text = raw.trim().replace(/\\/g, '/')
  if (text === '') return undefined
  const absolute = text.startsWith('/')
  const parts: string[] = []
  for (const segment of text.split('/')) {
    if (segment === '' || segment === '.') continue
    if (segment === '..') {
      if (parts.length > 0) parts.pop()
      continue
    }
    parts.push(segment.toLowerCase())
  }
  if (parts.length === 0) return absolute ? '/' : '.'
  return (absolute ? '/' : '') + parts.join('/')
}

export function pathsOverlap(left: string, right: string): boolean {
  if (left === right) return true
  if (left === '/' || left === '.' || right === '/' || right === '.') return true
  const prefix = (shorter: string, longer: string): boolean => {
    const base = shorter.endsWith('/') ? shorter : `${shorter}/`
    return longer.startsWith(base)
  }
  return prefix(left, right) || prefix(right, left)
}

export function normalizeWritesPaths(raw: unknown): string[] | undefined {
  if (raw === undefined || raw === null) return undefined
  if (!Array.isArray(raw)) return undefined
  if (raw.length > WRITE_PATH_LIMITS.items) return undefined
  const out: string[] = []
  for (const item of raw) {
    if (typeof item !== 'string') return undefined
    const trimmed = item.trim()
    if (trimmed.length > WRITE_PATH_LIMITS.chars) return undefined
    if (trimmed === '') continue
    const normalized = normalizeWritePath(trimmed)
    if (normalized === undefined) continue
    if (!out.includes(normalized)) out.push(normalized)
  }
  return out
}

export function tasksConflict(
  left: readonly string[] | undefined,
  right: readonly string[] | undefined,
): boolean {
  if (left === undefined || right === undefined) return true
  if (left.length === 0 || right.length === 0) return false
  for (const a of left) {
    for (const b of right) {
      if (pathsOverlap(a, b)) return true
    }
  }
  return false
}

export function hasDeclaredPaths(declarations: readonly (readonly string[] | undefined)[]): boolean {
  return declarations.some(entry => entry !== undefined)
}
