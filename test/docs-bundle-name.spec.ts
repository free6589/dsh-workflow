import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * Bundle-name drift guard (text audit 2026-12-07).
 *
 * The bundle patch row's `name:` must be the resolvable package name, not the
 * display title: v1.0.1 fixed exactly this breakage (`name: DSH Workflow`
 * failed activation with `Cannot find package 'DSH Workflow'`). The migration
 * guide reintroduced the title in its copy-paste YAML block and nothing in CI
 * noticed, because no test ever compared the prose with `cordis.patch.yml`.
 *
 * These assertions make the documented row a checked contract:
 * - the canonical `name:` in `cordis.patch.yml` is a package-name shape
 *   (no spaces, no display titles);
 * - every `name:` row inside YAML fences in the migration guide equals it.
 */

const repoFile = (name: string) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8')

const canonicalName = (() => {
  const match = repoFile('cordis.patch.yml').match(/^\s*name:\s*(.+)$/m)
  expect(match, 'cordis.patch.yml carries no name: row').not.toBeNull()
  return ((match as RegExpMatchArray)[1] ?? '').trim()
})()

describe('migration guide repeats the canonical bundle name', () => {
  it('canonical name is a package name, not a display title', () => {
    expect(canonicalName).toMatch(/^[a-z0-9][a-z0-9-]*$/)
  })

  it('every YAML name: row in the migration guide equals the canonical name', () => {
    const guide = repoFile('docs/MIGRATING-TO-DSH-WORKFLOW.md')
    const fences = [...guide.matchAll(/~~~yaml([\s\S]*?)~~~/g)].map((m) => m[1] as string)
    expect(fences.length, 'migration guide has no YAML blocks to check').toBeGreaterThan(0)
    const rows = fences.flatMap((block) =>
      [...block.matchAll(/^\s*name:\s*(.+)$/gm)].map((m) => (m[1] as string).trim()),
    )
    expect(rows.length, 'migration guide YAML blocks carry no name: row').toBeGreaterThan(0)
    for (const row of rows) {
      expect(row, `migration guide pins display title ${row} instead of ${canonicalName}`).toBe(
        canonicalName,
      )
    }
  })
})
