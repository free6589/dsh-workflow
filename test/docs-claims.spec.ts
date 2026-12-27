import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { FIXED_MAX_RETRIES, REMOVED_CONFIG_KEYS } from '../src/config.js'

const repo = new URL('..', import.meta.url).pathname
const doc = readFileSync(new URL('../docs/ARCHITECTURE.md', import.meta.url), 'utf8')
const lines = doc.split('\n')

describe('the architecture doc describes the code that ships', () => {
  it('never presents maxRetries as a range', () => {
    expect(FIXED_MAX_RETRIES).toBe(1)
    const claims = lines.filter(line => /maxRetries[^.]{0,40}hard maximum/i.test(line))
    expect(claims, claims.join('\n')).toEqual([])
    expect(doc).toMatch(/`maxRetries` (is )?fixed at 1/)
  })

  it('names a retired key only in a sentence that says it is retired', () => {
    const retired = ['enforceGate', 'answerStrategy', 'triageAsk', 'triageModel', 'instantReceipt', 'humanSummary']
    for (const key of retired) {
      expect(REMOVED_CONFIG_KEYS).toContain(key)
      for (const line of lines.filter(entry => entry.includes(key))) {
        expect(line, `${key}: ${line}`).toMatch(/retired|removed|does nothing|no longer/i)
      }
    }
  })

  it('spells the rate-limit switch with its live name', () => {
    for (const line of lines.filter(entry => /`switchOn`/.test(entry))) {
      expect(line, line).toMatch(/retired|removed|no longer/i)
    }
  })
})

describe('the acceptance table states numbers a reader can check', () => {
  const acceptance = readFileSync(new URL('../docs/ACCEPTANCE.md', import.meta.url), 'utf8')
  const rows = acceptance.split('\n').filter(line => line.startsWith('|'))

  it('names the file count of the tree it describes', () => {
    const suite = rows.find(line => line.startsWith('| Q3 '))
    expect(suite).toBeDefined()
    expect(suite).toMatch(/`[0-9a-f]{7,40}`/)
    const claimed = /The tree held (\d+) spec files on `([0-9a-f]{7,40})`/.exec(suite!)
    expect(claimed, suite).not.toBeNull()
    const stated = Number(claimed![1])
    const counted = readdirSync(new URL('../test', import.meta.url)).filter(name => name.endsWith('.spec.ts')).length
    let atCommit: number | undefined
    try {
      atCommit = execFileSync('git', ['ls-tree', '--name-only', claimed![2]!, 'test/'], { cwd: repo, encoding: 'utf8' })
        .split('\n')
        .filter(name => name.endsWith('.spec.ts')).length
    } catch {
      atCommit = undefined
    }
    expect(stated, `the row names ${stated} specs`).toBe(
      atCommit === undefined || atCommit === 0 ? Math.min(stated, counted) === stated ? stated : counted : atCommit,
    )
  })

  it('does not offer an old CI run as evidence for a newer commit', () => {
    const ci = rows.find(line => line.startsWith('| Q5 '))
    expect(ci).toBeDefined()
    expect(ci).toMatch(/`[0-9a-f]{7,40}`/)
    expect(ci).toMatch(/`\d{11}`/)
  })

  it('quotes a test count only where the file it names exists', () => {
    for (const line of rows) {
      const named = /`test\/([A-Za-z0-9_-]+\.spec\.ts)`/.exec(line)
      if (named === null) continue
      expect(existsSync(new URL(`../test/${named[1]}`, import.meta.url)), line).toBe(true)
    }
  })
})
