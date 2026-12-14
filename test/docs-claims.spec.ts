import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { FIXED_MAX_RETRIES, REMOVED_CONFIG_KEYS } from '../src/config.js'

/**
 * The architecture document is read as a description of what the code does. Four sentences
 * had drifted away from it: `maxRetries` was described as a range ending at 3 while the
 * resolver fixes it at 1, and `enforceGate`, `answerStrategy` and a bare `switchOn` were
 * named as live settings after the keys were retired. This spec pins the two shapes that
 * made those sentences wrong, so a future edit cannot quietly reintroduce them.
 */
const repo = new URL('..', import.meta.url).pathname
const doc = readFileSync(new URL('../docs/ARCHITECTURE.md', import.meta.url), 'utf8')
const lines = doc.split('\n')

describe('the architecture doc describes the code that ships', () => {
  it('never presents maxRetries as a range', () => {
    // "default 1, hard maximum 3" reads as "you may configure 2 or 3"; the resolver ignores
    // a stored value and always uses FIXED_MAX_RETRIES.
    expect(FIXED_MAX_RETRIES).toBe(1)
    // The line may mention a hard maximum for another limit; what it may not do is attach
    // one to `maxRetries`.
    const claims = lines.filter(line => /maxRetries[^.]{0,40}hard maximum/i.test(line))
    expect(claims, claims.join('\n')).toEqual([])
    // And the doc has to say what the value actually is.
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
    // `switchOn` is the retired key; `switchOnRateLimit` is the setting.
    for (const line of lines.filter(entry => /`switchOn`/.test(entry))) {
      expect(line, line).toMatch(/retired|removed|no longer/i)
    }
  })
})

describe('the acceptance table states numbers a reader can check', () => {
  const acceptance = readFileSync(new URL('../docs/ACCEPTANCE.md', import.meta.url), 'utf8')
  const rows = acceptance.split('\n').filter(line => line.startsWith('|'))

  it('names the file count of the tree it describes', () => {
    // Q3 said "264 tests / 18 files" while the tree held 159 spec files: a bare count goes
    // stale without saying so. The row must carry the commit it was measured on.
    const suite = rows.find(line => line.startsWith('| Q3 '))
    expect(suite).toBeDefined()
    expect(suite).toMatch(/`[0-9a-f]{7,40}`/)
    // The sentence names the file count *at a commit*, so it stays true after the tree grows.
    // It is checked against that commit when history is present (`fetch-depth: 1` in CI means
    // it may not be), and against this tree otherwise: a number that contradicts both is the
    // claim that was wrong.
    const claimed = /The tree held (\d+) spec files on `([0-9a-f]{7,40})`/.exec(suite!)
    expect(claimed, suite).not.toBeNull()
    const stated = Number(claimed![1])
    const counted = readdirSync(new URL('../test', import.meta.url)).filter(name => name.endsWith('.spec.ts')).length
    // CI checks out one commit, so the named one is usually absent: then the only claim that
    // can be checked is that the sentence describes a tree no larger than this one. With
    // history present, the sentence is held to that commit exactly.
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
    // The row used to list fourteen run ids from an earlier era with no commit attached.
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
