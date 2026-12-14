import { readFileSync } from 'node:fs'
import { load } from 'js-yaml'
import { describe, expect, it } from 'vitest'
import { CONFIG_KEYS, DEFAULT_MAX_CONCURRENCY, DEFAULT_TIMEOUT_MS, FIXED_HISTORY_CHARS, FIXED_HISTORY_TURNS, FIXED_MAX_ACTIVE_RUNS, FIXED_MAX_ACTIVE_RUNS_TOTAL, FIXED_MAX_RETRIES, FIXED_RECORD_LIMIT, HARD_LIMITS, REMOVED_CONFIG_KEYS, resolveConfig } from '../src/config.js'

/**
 * Configuration-surface docs guard (RSI round 3).
 *
 * `src/config.ts` carries two lists: the keys it accepts, and the keys it removed. A
 * removed key is no longer fatal (D-155) but it is still ignored, which is only
 * actionable if the reader is told — the READMEs are where a patch holder learns both
 * what the surface is and which old lines do nothing. This spec makes the two lists in
 * the code the contract for what both READMEs must document, and pins the *behaviour*
 * it documents: removed keys ignored and named, unknown keys refused with a suggestion.
 */

const readme = (name: string) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8')
const readmes = {
  'README.md': readme('README.md'),
  'README.zh-CN.md': readme('README.zh-CN.md'),
}

describe('README documents exactly the configuration surface the code accepts', () => {
  it('tabulates every accepted key', () => {
    for (const [name, text] of Object.entries(readmes)) {
      const tabulated = new Set(
        [...text.matchAll(/^\| `([a-zA-Z]+)` \|/gm)].map((match) => match[1] as string),
      )
      for (const key of CONFIG_KEYS) {
        expect(tabulated, `${name} does not tabulate the accepted key ${key}`).toContain(key)
      }
    }
  })

  it('names every removed key, and says they are ignored rather than fatal', () => {
    for (const [name, text] of Object.entries(readmes)) {
      for (const key of REMOVED_CONFIG_KEYS) {
        expect(
          new RegExp(`\`${key}(?![A-Za-z0-9_])`).test(text),
          `${name} never mentions the removed key ${key}`,
        ).toBe(true)
      }
      // The behaviour the list is about, stated in the file's own language (D-155).
      const ignored = name === 'README.zh-CN.md' ? '忽略' : 'ignored'
      expect(text, `${name} does not say a removed key is ignored`).toContain(ignored)
      // ...and the old promise is gone: no README may still tell a reader that these
      // keys refuse the row, because that is the sentence that cost a workflow.
      expect(text, `${name} still promises a rejection for a removed key`).not.toContain('removed configuration key')
    }
  })

  it('states the same configuration-surface size the code enforces', () => {
    const words: Record<number, { en: string; zh: string }> = {
      13: { en: 'thirteen', zh: '十三个' },
      15: { en: 'fifteen', zh: '十五个' },
      16: { en: 'sixteen', zh: '十六个' },
      17: { en: 'seventeen', zh: '十七个' },
      18: { en: 'eighteen', zh: '十八个' },
      19: { en: 'nineteen', zh: '十九个' },
      20: { en: 'twenty', zh: '二十个' },
      21: { en: 'twenty-one', zh: '二十一个' },
      22: { en: 'twenty-two', zh: '二十二个' },
      23: { en: 'twenty-three', zh: '二十三个' },
      24: { en: 'twenty-four', zh: '二十四个' },
    }
    const expected = words[CONFIG_KEYS.length]
    expect(expected, 'add the spelled-out form for the new key count').toBeDefined()
    expect(readmes['README.md']).toContain(`exactly ${expected!.en} keys`)
    expect(readmes['README.zh-CN.md']).toContain(expected!.zh)
  })

  it('publishes only configuration examples the loader actually accepts', () => {
    for (const [name, text] of Object.entries(readmes)) {
      const blocks = [...text.matchAll(/```ya?ml\n([\s\S]*?)```/g)].map((match) => match[1] as string)
      const configs = blocks
        .map((block) => {
          try {
            return load(block) as unknown
          } catch {
            return undefined
          }
        })
        .filter((doc): doc is Array<{ id?: string; config?: Record<string, unknown> }> => Array.isArray(doc))
        .flatMap((rows) => rows.filter((row) => row?.id === 'dsh-workflow').map((row) => row?.config))
        .filter((config): config is Record<string, unknown> => !!config)
      expect(configs.length, `${name} has no config example to check`).toBeGreaterThan(0)
      for (const config of configs) {
        expect(() => resolveConfig(config), `${name} example is not loadable`).not.toThrow()
      }
    }
  })

  it('quotes the chain limit and the role count the code enforces', () => {
    for (const [name, text] of Object.entries(readmes)) {
      for (const stale of ['three routes', '三条路由', '3 条', 'four role chains', '四条角色链']) {
        expect(text.includes(stale), `${name} still claims "${stale}"`).toBe(false)
      }
    }
    expect(readmes['README.md']).toContain('50 routes')
    expect(readmes['README.zh-CN.md']).toContain('50 条')
  })

  it('sets the per-role-chain hard limit to the chainLength the code enforces', () => {
    expect(readmes['README.md']).toContain('| Routes per role chain | 0 (inherit) | 50 |')
    expect(readmes['README.zh-CN.md']).toContain('| 每角色链路由数 | 0（继承） | 50 |')
  })

  it('keeps the two lists disjoint', () => {
    const accepted = new Set<string>(CONFIG_KEYS)
    for (const key of REMOVED_CONFIG_KEYS) expect(accepted.has(key)).toBe(false)
  })
})

/**
 * The settings-page inventory is a promise too. 0.13.35 (M3.3) deleted the mode
 * selector (`auto`/`full`) and `workflowDefault` became the default a session reports
 * before `/workflow`, so a paragraph that still offers the selector sends the reader
 * looking for a control the page does not render.
 */
describe('both READMEs describe the settings page the bundle renders', () => {
  it('no longer promises the deleted mode selector or the old page inventory', () => {
    for (const [name, text] of Object.entries(readmes)) {
      expect(text.includes('`auto`/`full`'), `${name} still promises the deleted mode selector`).toBe(false)
      for (const stale of ['shows five things and nothing else', '只显示五样东西']) {
        expect(text.includes(stale), `${name} still describes the old page inventory`).toBe(false)
      }
    }
  })
})

/**
 * `docs/LOCAL-TESTING.md` is the document an operator follows to install and run this
 * plugin, so every number in it is a promise the code has to keep. RSI round 6 audited
 * the paragraph against `src/config.ts`: the key count and the fixed caps were right,
 * while four install examples still named a `0.2.0`/`0.2.1` tarball that this release
 * never produced, and one troubleshooting example described a *repaired* value as a
 * load-time rejection.
 */
describe('docs/LOCAL-TESTING.md agrees with the code', () => {
  const local = readFileSync(new URL('../docs/LOCAL-TESTING.md', import.meta.url), 'utf8')

  it('names every accepted key and states the count the code enforces', () => {
    const words: Record<number, string> = { 13: 'thirteen', 15: 'fifteen', 16: 'sixteen', 17: 'seventeen', 18: 'eighteen', 19: 'nineteen', 20: 'twenty', 21: 'twenty-one', 22: 'twenty-two', 23: 'twenty-three', 24: 'twenty-four' }
    const spelled = words[CONFIG_KEYS.length]
    expect(spelled, 'add the spelled-out form for the new key count').toBeDefined()
    expect(local).toContain(`exactly ${spelled} keys`)
    for (const key of CONFIG_KEYS) {
      expect(local, `LOCAL-TESTING.md never names the accepted key ${key}`).toContain(`\`${key}\``)
    }
  })

  it('quotes the fixed caps and the deadline default from the constants', () => {
    expect(local).toContain(`maxRetries=${FIXED_MAX_RETRIES}`)
    expect(local).toContain(`maxActiveRuns=${FIXED_MAX_ACTIVE_RUNS}`)
    expect(local).toContain(`\`${FIXED_MAX_ACTIVE_RUNS_TOTAL}\` per process`)
    expect(local).toContain(`defaults to \`${DEFAULT_TIMEOUT_MS}\``)
  })

  it('pins every packed-artifact name to the package version', () => {
    const version = (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version
    const named = [...local.matchAll(/dsh-workflow-(\d+\.\d+\.\d+)\.tgz/g)].map((match) => match[1] as string)
    expect(named.length, 'LOCAL-TESTING.md no longer names the packed artifact').toBeGreaterThan(0)
    for (const found of named) {
      expect(found, 'LOCAL-TESTING.md names a tarball this release never produced').toBe(version)
    }
  })

  it('quotes only load-time messages the code can produce', () => {
    const source = readFileSync(new URL('../src/config.ts', import.meta.url), 'utf8')
    for (const quoted of ['unknown configuration key', 'accepted keys:', 'synthesis must be "model" or "layered", got']) {
      expect(source, `config.ts no longer produces "${quoted}"`).toContain(quoted)
      expect(local, `LOCAL-TESTING.md no longer shows the real message "${quoted}"`).toContain(quoted)
    }
  })
})

describe('both READMEs quote the fixed caps from the constants', () => {
  const readmes = {
    'README.md': readFileSync(new URL('../README.md', import.meta.url), 'utf8'),
    'README.zh-CN.md': readFileSync(new URL('../README.zh-CN.md', import.meta.url), 'utf8'),
  }

  it('states the actual maxConcurrency default and hard limit in both READMEs', () => {
    expect(readmes['README.md']).toContain(`default concurrency ${DEFAULT_MAX_CONCURRENCY}`)
    expect(readmes['README.md']).toContain(`configurable up to ${HARD_LIMITS.maxConcurrency}`)
    expect(readmes['README.zh-CN.md']).toContain(`默认并发数为 ${DEFAULT_MAX_CONCURRENCY}`)
    expect(readmes['README.zh-CN.md']).toContain(`最多可配置为 ${HARD_LIMITS.maxConcurrency}`)
    const architecture = readFileSync(new URL('../docs/ARCHITECTURE.md', import.meta.url), 'utf8')
    expect(architecture).toContain(`default ${DEFAULT_MAX_CONCURRENCY}, hard maximum ${HARD_LIMITS.maxConcurrency}`)
    expect(architecture).toContain('`maxConcurrency` default ' + DEFAULT_MAX_CONCURRENCY + ' / hard maximum ' + HARD_LIMITS.maxConcurrency)
    expect(architecture).not.toContain('default 3, hard maximum 6')
  })

  it('describes Guardian as non-destructive liveness monitoring', () => {
    expect(readmes['README.md']).toContain('without interrupting its active turn or cancelling the workflow')
    expect(readmes['README.zh-CN.md']).toContain('也不会取消')
    expect(readmes['README.zh-CN.md']).not.toContain('最多取消一次运行')
    const architecture = readFileSync(new URL('../docs/ARCHITECTURE.md', import.meta.url), 'utf8')
    expect(architecture).toContain('or cancelling the workflow')
    expect(architecture).not.toContain('cancels the run at most once')
  })

  it('states the unlimited run deadline in both READMEs', () => {
    // Manual item Sec.2-1: the operator's "不限时" is a default, so both READMEs
    // must say the default is 0 (unlimited) — a table that ever drifted back to
    // 60 minutes would be the same complaint the item exists to close.
    expect(readmes['README.md']).toContain('| `timeoutMs` | `0` (unlimited)')
    expect(readmes['README.zh-CN.md']).toContain('| `timeoutMs` | `0`（不限时）')
  })

  it('keeps every fixed cap in step with src/config.ts', () => {
    const facts = [
      `maxRetries=${FIXED_MAX_RETRIES}`,
      `maxActiveRuns=${FIXED_MAX_ACTIVE_RUNS}`,
      `maxActiveRunsTotal=${FIXED_MAX_ACTIVE_RUNS_TOTAL}`,
      `historyTurns=${FIXED_HISTORY_TURNS}`,
      `historyChars=${FIXED_HISTORY_CHARS}`,
      `recordLimit=${FIXED_RECORD_LIMIT}`,
    ]
    for (const fact of facts) {
      for (const [name, text] of Object.entries(readmes)) {
        expect(text, `${name} no longer states ${fact.split('=')[0]} as ${fact.split('=')[1]}`).toContain(fact)
      }
    }
  })
})
