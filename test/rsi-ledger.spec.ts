import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'


const read = (path: string) => readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), 'utf8')
const exists = (path: string) => existsSync(fileURLToPath(new URL(`../${path}`, import.meta.url)))
const LIVE = exists('.rsi/ROUND.md')

interface LedgerRow {
  round: number | string
  theme?: string
  status?: string
  tag?: string | null
  ci?: string
  evidence?: string
  at?: string
  commit?: string
}

const roundNumbers = LIVE
  ? [...read('.rsi/ROUND.md').matchAll(/^## Round (\d+)/gm)]
    .map(match => Number(match[1]))
    .sort((left, right) => left - right)
  : []
const ledgerRows: LedgerRow[] = LIVE
  ? read('.rsi/ledger.jsonl')
    .split('\n')
    .filter(line => line.trim() !== '')
    .map(line => JSON.parse(line) as LedgerRow)
  : []
const ledgerRounds = ledgerRows
  .map(row => row.round)
  .filter((round): round is number => typeof round === 'number')
  .sort((left, right) => left - right)

describe.skipIf(!LIVE)('the RSI ledger admits every documented round', () => {
  it('parses both records', () => {
    expect(roundNumbers.length).toBeGreaterThan(0)
    expect(ledgerRows.length).toBeGreaterThan(0)
  })

  it('admits the newest round report, which is what the heartbeat gate reads', () => {
    const newestReport = Math.max(...roundNumbers)
    expect(ledgerRounds).toContain(newestReport)
    expect(Math.max(...ledgerRounds)).toBeGreaterThanOrEqual(newestReport)
  })

  it('never names a round the reports do not carry', () => {
    expect(Math.max(...ledgerRounds)).toBeLessThanOrEqual(Math.max(...roundNumbers))
  })

  it('carries the fields a reviewer or the guard reads', () => {
    for (const row of ledgerRows) {
      expect(String(row.round), JSON.stringify(row)).toMatch(/^\d+[a-z]?$/)
      expect(row.theme, `round ${row.round} has no theme`).toBeTruthy()
      expect(['OK', 'BLOCKED'], `round ${row.round} has no status`).toContain(row.status)
      expect(row.at, `round ${row.round} has no timestamp`).toBeTruthy()
      expect(row.evidence, `round ${row.round} has no evidence path`).toBeTruthy()
      expect(exists(row.evidence as string), `round ${row.round} points at a missing evidence path`).toBe(true)
    }
  })

  it('keeps the trailing round report closed', () => {
    const sections = read('.rsi/ROUND.md').split(/^## Round \d+/m)
    const trailing = sections[sections.length - 1]
    expect(trailing).toMatch(/^- \*\*status:\*\* (OK|STOP|BLOCKED)/m)
  })
})
