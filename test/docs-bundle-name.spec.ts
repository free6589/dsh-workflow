import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'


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
