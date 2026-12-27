import { beforeEach, describe, expect, it } from 'vitest'
import { REMOVED_CONFIG_KEYS, removedKeyWarning, resolveConfig, takeRemovedKeys } from '../src/config.js'
import { apply } from '../src/index.js'


class FakeCtx {
  readonly warnings: string[] = []
  readonly infos: string[] = []
  readonly toolsByName = new Map<string, { name: string, execute: (args: unknown, exec: unknown) => Promise<unknown> }>()
  get tool(): { name: string, execute: (args: unknown, exec: unknown) => Promise<unknown> } | undefined {
    return this.toolsByName.get('dsh_workflow')
  }
  readonly tools = {
    register: (tool: { name: string, execute: (args: unknown, exec: unknown) => Promise<unknown> }) => {
      this.toolsByName.set(tool.name, tool)
      return () => { if (this.toolsByName.get(tool.name) === tool) this.toolsByName.delete(tool.name) }
    },
  }
  readonly systemPrompt = {
    section: () => () => {},
    getSectionOrder: () => 2600,
  }
  logger = () => ({
    warn: (message: string) => { this.warnings.push(message) },
    info: (message: string) => { this.infos.push(message) },
  })
  effect = (installer: () => unknown) => installer()
  readonly on = (): (() => void) => () => {}
}

beforeEach(() => { takeRemovedKeys() })

describe('D-155: every removed key loads, contributes nothing, and is named', () => {
  it('loads all 26, records each one once, and carries no value into the result', () => {
    const samples: Record<string, unknown> = { mode: 'triage', grokDefault: 'on', legacyGate: true }
    for (const key of REMOVED_CONFIG_KEYS) {
      expect(() => resolveConfig({ [key]: samples[key] ?? 1 } as never), key).not.toThrow()
      expect(resolveConfig({ [key]: samples[key] ?? 1 } as never), key).toEqual(resolveConfig({}))
      expect(takeRemovedKeys(), key).toEqual([key])
      expect(takeRemovedKeys(), key).toEqual([])
      expect(removedKeyWarning(key), key).toContain(`"${key}"`)
    }
    expect(takeRemovedKeys()).toEqual([])
  })

  it('treats grokDefault as removed rather than an alias for workflowDefault', () => {
    const resolved = resolveConfig({ grokDefault: 'on' } as never)
    expect(resolved.workflowDefault).toBe('off')
    expect(takeRemovedKeys()).toEqual(['grokDefault'])
    expect(removedKeyWarning('grokDefault')).toContain('"grokDefault"')
  })

  it('warns through the load path, with the key named, once — not once per message', async () => {
    const ctx = new FakeCtx()
    expect(() => apply(ctx as never, { mode: 'triage' } as never)).not.toThrow()
    const tool = ctx.tool
    expect(tool?.name).toBe('dsh_workflow')
    const lines = () => ctx.warnings.filter((line) => line.includes('was removed in an earlier release'))
    expect(lines()).toHaveLength(1)
    expect(lines()[0]).toContain('"mode"')
    expect(ctx.infos.some((info) => info.startsWith('configuration in effect:'))).toBe(true)
    expect(lines()[0]).not.toContain('legacyGate')

    const exec = { agent: { session: { header: {} } }, signal: { aborted: false } }
    await expect(tool!.execute({ objective: '' }, exec)).rejects.toThrow(/objective/)
    await expect(tool!.execute({ objective: '' }, exec)).rejects.toThrow(/objective/)
    expect(lines()).toHaveLength(1)
  })

  it('says nothing at all when the patch carries no removed key', () => {
    const ctx = new FakeCtx()
    expect(() => apply(ctx as never, {} as never)).not.toThrow()
    expect(ctx.warnings.filter((line) => line.includes('was removed in an earlier release'))).toEqual([])
    expect(takeRemovedKeys()).toEqual([])
  })
})

describe('D-155 does not widen R-06: unknown keys and misspellings still refuse', () => {
  it('refuses an unknown key with the did-you-mean suggestion on the live surface', () => {
    expect(() => resolveConfig({ maxConcurreny: 2 } as never))
      .toThrow(/unknown configuration key "maxConcurreny" \(did you mean "maxConcurrency"\?\)/)
    expect(takeRemovedKeys()).toEqual([])
  })

  it('refuses an unknown key that only looks like a removed one', () => {
    expect(() => resolveConfig({ modes: 'triage' } as never)).toThrow(/unknown configuration key "modes"/)
    expect(() => resolveConfig({ legacyGates: true } as never)).toThrow(/unknown configuration key "legacyGates"/)
    expect(takeRemovedKeys()).toEqual([])
  })

  it('refuses an unknown role, an unknown route field and an unknown guardian field', () => {
    expect(() => resolveConfig({ roles: { reviewer: [] } } as never))
      .toThrow(/unknown configuration key "roles\.reviewer"/)
    expect(() => resolveConfig({ roles: { worker: [{ model: 'm', maxInflight: 2 }] } } as never))
      .toThrow(/unknown configuration key "roles\.worker\[0\]\.maxInflight" \(did you mean "maxInFlight"\?\)/)
    expect(() => resolveConfig({ guardianModel: { model: 'm', maxInFlight: 2 } } as never))
      .toThrow(/unknown configuration key "guardianModel\.maxInFlight"/)
    expect(takeRemovedKeys()).toEqual([])
  })

  it('refuses a removed key written one level down, where only real keys live', () => {
    expect(() => resolveConfig({ roles: { worker: [{ model: 'm', maxRetries: 2 }] } } as never))
      .toThrow(/unknown configuration key "roles\.worker\[0\]\.maxRetries"/)
    expect(takeRemovedKeys()).toEqual([])
  })
})
