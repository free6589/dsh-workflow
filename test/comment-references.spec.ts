import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * Comment-to-test truth guard.
 *
 * Source comments point at the test that would fail if their claim broke
 * ("`test/progress.spec.ts` pins the shapes"). That pointer is the reader's only
 * cheap way to check the claim, so when the named file does not exist the comment
 * becomes a false assurance: the reader assumes a gate stands where nothing stands.
 * `src/records.ts` drifted exactly that way — it credited `test/records.spec.ts`,
 * a file that was never there while the shapes were really pinned by
 * `test/progress.spec.ts` and `test/progress-tab.spec.ts`. This test turns every
 * such pointer into a checked contract: a comment that names a spec file which does
 * not exist fails here instead of misleading the next reader.
 *
 * Scope and matching rules:
 * - every `.ts` under `src/`, plus the `.js` fragments under `src/client/`;
 * - `src/client/index.js` is skipped: it is assembled by `scripts/assemble-client.mjs`
 *   from those fragments and repeats their comments verbatim, so scanning it would
 *   report each fragment reference a second time and point at a generated file;
 * - a reference is `test/<path>.spec.ts`, matched with a negative lookbehind so a
 *   longer token such as `foo-test/x.spec.ts` is not mistaken for a repo path —
 *   a path starts at a boundary that is not a word character, `/`, `.` or `-`.
 */

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)))

/** Assembled artefact: repeats fragment comments, so it is not a source of truth. */
const SKIPPED = new Set(['src/client/index.js'])

const REFERENCE = /(?<![\w/.-])test\/[\w./-]+\.spec\.ts/g

function sourcesUnder(dir: string): string[] {
  const found: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      found.push(...sourcesUnder(full))
      continue
    }
    if (!entry.isFile()) continue
    // Fragments are `.js` only directly under `src/client/`; everything else is `.ts`.
    const isFragment = entry.name.endsWith('.js') && dirname(full) === join(repoRoot, 'src/client')
    if (!entry.name.endsWith('.ts') && !isFragment) continue
    const id = relative(repoRoot, full).replaceAll('\\', '/')
    if (SKIPPED.has(id)) continue
    found.push(full)
  }
  return found
}

interface Reference {
  readonly source: string
  readonly line: number
  readonly target: string
}

function referencesIn(file: string): Reference[] {
  const source = relative(repoRoot, file).replaceAll('\\', '/')
  const lines = readFileSync(file, 'utf8').split('\n')
  const found: Reference[] = []
  lines.forEach((text, index) => {
    for (const match of text.matchAll(REFERENCE)) found.push({ source, line: index + 1, target: match[0] })
  })
  return found
}

const references = sourcesUnder(join(repoRoot, 'src')).flatMap(referencesIn)

describe('source comments name test files that exist', () => {
  it('every `test/*.spec.ts` a source comment points at is on disk', () => {
    // Guards against a vacuous pass: a broken pattern would find nothing and prove nothing.
    expect(references.length).toBeGreaterThan(0)

    const missing = references
      .filter(reference => !existsSync(join(repoRoot, reference.target)))
      .map(reference => `${reference.source}:${reference.line} → ${reference.target}`)

    expect(missing, `Comments point at test files that do not exist:\n${missing.join('\n')}`).toEqual([])
  })
})
