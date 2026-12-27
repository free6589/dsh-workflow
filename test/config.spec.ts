import { describe, expect, it } from 'vitest'
import {
  CONFIG_KEYS,
  CONFIG_VERSION,
  Config,
  DEFAULT_BLOCK_INTAKE,
  DEFAULT_MAX_CONCURRENCY,
  DEFAULT_REPLAN,
  DEFAULT_TIMEOUT_MS,
  FIXED_MAX_RETRIES,
  HARD_LIMITS,
  REMOVED_CONFIG_KEYS,
  ROLE_KEYS,
  ROUTE_KEYS,
  describeResolvedConfig,
  removedKeyWarning,
  resolveConfig,
  snapshotConfig,
  takeRemovedKeys,
} from '../src/config.js'
import { declareSettingsSurface, describeSelf, describeSurface, validateRoutes } from '../src/settings.js'
import { realSettingsDescriptor } from './settings-fixture.js'
import { pluginRecordOf } from '@deepseek-ai/dsh-session-store'
import { createSession } from './session-fixture.js'
import type { Context } from '@deepseek-ai/cordis'
import type { ResolvedConfig } from '../src/types.js'
import { ROUTING_RECORD, recordRouting } from '../src/records.js'
import { buildWorkflowRequest, WORKFLOW_SCRIPT } from '../src/script.js'
import { execution, failingVerification, task, verification } from './fixtures.js'
import {runWorkflowScript, type ScriptAgent, roleOf} from './helpers.js'


function ctxWith(services: Record<string, unknown>): Context {
  return {
    get(name: string) {
      return services[name]
    },
  } as unknown as Context
}

function configWith(overrides: Record<string, unknown> = {}): ResolvedConfig {
  return resolveConfig({ roles: { worker: [{ provider: 'p1', model: 'm1' }] }, ...overrides } as never)
}

describe('configuration surface', () => {
  it('refuses an unknown key instead of silently dropping it', () => {
    expect(() => resolveConfig({ maxRetires: 2 } as never)).toThrow(/unknown configuration key "maxRetires"/)
    for (const key of CONFIG_KEYS) expect(() => resolveConfig({ [key]: undefined } as never)).not.toThrow()
  })

  it('refuses an unknown key one level down instead of silently dropping it (round 35)', () => {
    expect(() => resolveConfig({ roles: { reviewer: [{ model: 'r1' }] } } as never))
      .toThrow(/unknown configuration key "roles\.reviewer"; accepted roles: planner, worker, verifier, synthesizer, supervisor/)
    expect(() => resolveConfig({ roles: { worker: [{ model: 'w1', maxInflight: 3 }] } } as never))
      .toThrow(/unknown configuration key "roles\.worker\[0\]\.maxInflight" \(did you mean "maxInFlight"\?\)/)
    expect(() => resolveConfig({ roles: { planner: [{ model: 'p1' }, { model: 'p2', weight: 2 }] } } as never))
      .toThrow(/unknown configuration key "roles\.planner\[1\]\.weight"; accepted route keys: provider, model, maxInFlight/)

    const fromSchema = snapshotConfig(Config({ roles: { reviewer: [{ model: 'r1' }] } } as never) as Record<string, unknown>)
    expect(Object.keys(fromSchema.roles as object)).toContain('reviewer')
    expect(() => resolveConfig(fromSchema as never)).toThrow(/unknown configuration key "roles\.reviewer"/)

    const ok = resolveConfig({
      roles: {
        planner: ['p1'],
        worker: [{ provider: 'x', model: 'w1', maxInFlight: 2 }],
        verifier: [],
        synthesizer: [{ model: 's1' }],
        supervisor: [],
      },
    } as never)
    expect(Object.keys(ok.roles)).toEqual([...ROLE_KEYS])
    expect(ok.roles.worker).toEqual([{ provider: 'x', model: 'w1', maxInFlight: 2 }])
    expect([...ROLE_KEYS]).toEqual(['planner', 'worker', 'verifier', 'synthesizer', 'supervisor'])
    expect([...ROUTE_KEYS]).toEqual(['provider', 'model', 'maxInFlight'])
  })

  it('refuses a `roles` value that is not an object instead of loading five empty chains (round 37)', () => {
    expect(() => resolveConfig({ roles: 'worker:m1' } as never))
      .toThrow(/roles must be an object of role chains \(planner, worker, verifier, synthesizer, supervisor\), got a string "worker:m1"/)
    expect(() => resolveConfig({ roles: [{ model: 'm1' }] } as never))
      .toThrow(/roles must be an object of role chains .*, got an array of 1/)
    expect(() => resolveConfig({ roles: null } as never))
      .toThrow(/roles must be an object of role chains .*, got null/)
    expect(() => resolveConfig({ roles: 42 } as never))
      .toThrow(/roles must be an object of role chains .*, got a number 42/)

    expect(resolveConfig({} as never).roles.planner).toEqual([])
    expect(resolveConfig({ roles: {} } as never).roles.worker).toEqual([])
    expect(resolveConfig({ roles: { worker: ['w1'] } } as never).roles.worker).toEqual([{ model: 'w1' }])
    expect(() => resolveConfig({ roles: { worker: 'w1' } } as never))
      .toThrow(/roles\.worker must be an array of routes/)
  })

  it('ignores every removed key and hands the load path its name (D-155)', () => {
    expect(CONFIG_KEYS).toEqual([
      'toolName', 'workflowDefault', 'taskTitleLanguage', 'roles', 'guardianModel', 'synthesis',
      'maxConcurrency', 'maxTasks', 'timeoutMs', 'childTimeoutMs', 'replan', 'warnOnCrossRunWriteOverlap',
      'switchOnRateLimit', 'verificationLevel', 'loopEnabled', 'loopMaxRounds', 'loopFailStreak', 'loopIntervalMin',
      'iterateIntervalMin', 'iterateTemplate', 'blockIntake',
      'forceTeamRouting', 'scheduleVerifiedWork', 'configVersion',
    ])
    expect(REMOVED_CONFIG_KEYS).toHaveLength(26)
    for (const key of REMOVED_CONFIG_KEYS) {
      expect(() => resolveConfig({ [key]: 1 } as never), key).not.toThrow()
      expect(takeRemovedKeys(), key).toEqual([key])
      expect(removedKeyWarning(key), key).toContain(`"${key}"`)
    }
    expect(resolveConfig({} as never).taskTitleLanguage).toBe('follow')
    for (const value of ['follow', 'input', 'zh', 'en'] as const) {
      expect(resolveConfig({ taskTitleLanguage: value } as never).taskTitleLanguage).toBe(value)
    }
    expect(() => resolveConfig({ taskTitleLanguage: 'auto' } as never)).toThrow(/taskTitleLanguage/)
    expect(() => resolveConfig({ maxConcurreny: 2 } as never)).toThrow(/did you mean "maxConcurrency"/)
  })

  it('names a removed switching key as ignored, keeps typo hints for the rest (round 61, D-155)', () => {
    expect(() => resolveConfig({ switchOn: ['timeout'] } as never)).not.toThrow()
    expect(takeRemovedKeys()).toEqual(['switchOn'])
    expect(removedKeyWarning('switchOn')).toContain('"switchOn"')
    expect(() => resolveConfig({ maxConcurreny: 2 } as never))
      .toThrow(/did you mean "maxConcurrency"/)
  })

  it('refuses a configuration written for a newer version', () => {
    expect(() => resolveConfig({ configVersion: CONFIG_VERSION + 1 } as never))
      .toThrow(/configVersion must be an integer between 1 and 2/)
  })

  it('normalizes a bare model id shorthand into a route (migration)', () => {
    const config = resolveConfig({ roles: { worker: ['fast', 'slow'] } } as never)
    expect(config.roles.worker).toEqual([{ model: 'fast' }, { model: 'slow' }])
    expect(() => resolveConfig({ roles: { worker: [''] } } as never)).toThrow(/must name a model, not an empty string/)
  })

  it('treats an empty chain as inherit rather than an error', () => {
    const config = resolveConfig({ roles: { planner: [], worker: [], verifier: [], synthesizer: [] } } as never)
    expect(config.roles.worker).toEqual([])
    expect(config.synthesis).toBe('layered')
  })

  it('refuses a model repeated inside one chain', () => {
    expect(() => resolveConfig({ roles: { worker: [{ model: 'm' }, { model: 'm' }] } } as never))
      .toThrow(/repeats the same route twice: \/m/)
  })

  it('refuses an empty model, an over-long id and a too-long chain', () => {
    expect(() => resolveConfig({ roles: { worker: [{ model: '' }] } } as never)).toThrow(/model must be a non-empty model id/)
    expect(() => resolveConfig({ roles: { worker: [{ model: 'x'.repeat(HARD_LIMITS.routeChars + 1) }] } } as never))
      .toThrow(/longer than 120 characters/)
    expect(() => resolveConfig({ roles: { worker: Array.from({ length: HARD_LIMITS.chainLength + 1 }, (_unused, index) => ({ model: `m${index}` })) } } as never))
      .toThrow(/maximum chain length is 50/)
  })

  it('refuses a non-string model/provider with the key and shape named (round 38)', () => {
    expect(() => resolveConfig({ roles: { worker: [{ model: 42 }] } } as never))
      .toThrow(/roles\.worker\[0\]\.model must be a model id string, got number/)
    expect(() => resolveConfig({ roles: { worker: [{ provider: 42, model: 'x' }] } } as never))
      .toThrow(/roles\.worker\[0\]\.provider must be a provider id string, got number/)
    expect(() => resolveConfig({ roles: { worker: [{ provider: {}, model: 'x' }] } } as never))
      .toThrow(/roles\.worker\[0\]\.provider must be a provider id string, got object/)
  })

  it('takes guardianModel as one route only: a chain or array is refused (Q8)', () => {
    expect(() => resolveConfig({ guardianModel: [{ model: 'm1' }, { model: 'm2' }] } as never))
      .toThrow(/guardianModel must be a single route object \{provider\?, model\}, got an array of 2/)
    expect(() => resolveConfig({ guardianModel: [] } as never))
      .toThrow(/guardianModel must be a single route object/)
    expect(resolveConfig({ guardianModel: { provider: 'p', model: 'm' } } as never).guardianModel)
      .toEqual({ provider: 'p', model: 'm' })
    expect(resolveConfig({ guardianModel: { model: 'm' } } as never).guardianModel)
      .toEqual({ model: 'm' })
    expect(resolveConfig({}).guardianModel).toBeUndefined()
  })

  it('treats a blank guardianModel model as unconfigured and refuses non-string fields (round 53)', () => {
    expect(resolveConfig({ guardianModel: { provider: 'p', model: '   ' } } as never).guardianModel)
      .toBeUndefined()
    expect(resolveConfig({ guardianModel: { model: '  ' } } as never).guardianModel)
      .toBeUndefined()
    expect(() => resolveConfig({ guardianModel: { model: 42 } } as never))
      .toThrow(/guardianModel\.model must be a model id string, got number/)
    expect(() => resolveConfig({ guardianModel: { provider: {}, model: 'm' } } as never))
      .toThrow(/guardianModel\.provider must be a provider id string, got object/)
  })

  it('refuses an unknown guardianModel field with the key named (round 53)', () => {
    expect(() => resolveConfig({ guardianModel: { model: 'm', maxInFlight: 2 } } as never))
      .toThrow(/unknown configuration key "guardianModel\.maxInFlight"/)
  })

  it('ignores a removed switching policy key and says so (D-155)', () => {
    expect(() => resolveConfig({ switchOn: ['timeout'] } as never)).not.toThrow()
    expect(takeRemovedKeys()).toEqual(['switchOn'])
    expect(removedKeyWarning('switchOn')).toMatch(/switchOn.*ignored|ignored.*switchOn/s)
  })

  it('fills every documented default through the schema', () => {
    const defaults = snapshotConfig(Config({}) as Record<string, unknown>) as Record<string, unknown>
    expect(defaults).toMatchObject({
      maxConcurrency: DEFAULT_MAX_CONCURRENCY,
      maxTasks: 10,
      synthesis: 'layered',
      workflowDefault: 'off',
      replan: true,
      switchOnRateLimit: true,
      loopEnabled: false,
      loopMaxRounds: 10,
      loopFailStreak: 3,
      loopIntervalMin: 0,
      configVersion: CONFIG_VERSION,
    })
  })

  it('defaults the intake on, and names the two deleted switches as removed (M3.3)', () => {
    expect(DEFAULT_BLOCK_INTAKE).toBe(true)
    expect(resolveConfig({} as never).blockIntake).toBe(true)
    expect(snapshotConfig(Config({}))).toMatchObject({ blockIntake: true })
    for (const key of ['mode', 'legacyGate']) {
      expect(REMOVED_CONFIG_KEYS).toContain(key)
      expect(CONFIG_KEYS).not.toContain(key)
      expect(() => resolveConfig({ [key]: true } as never)).not.toThrow()
      expect(takeRemovedKeys()).toEqual([key])
      expect(removedKeyWarning(key)).toContain(`"${key}"`)
    }
    expect(describeResolvedConfig(resolveConfig({}))).toContain('blockIntake=on')
    expect(describeResolvedConfig(resolveConfig({ blockIntake: false } as never))).toContain('blockIntake=off')
  })

  it('validates the four repeat-run keys and defaults a loop off and bounded', () => {
    expect(resolveConfig({} as never)).toMatchObject({
      loopEnabled: false, loopMaxRounds: 10, loopFailStreak: 3, loopIntervalMin: 0,
    })
    const parsed = snapshotConfig(Config({ loopEnabled: true, loopMaxRounds: 4, loopFailStreak: 2, loopIntervalMin: 90 }))
    expect(parsed).toMatchObject({ loopEnabled: true, loopMaxRounds: 4, loopFailStreak: 2, loopIntervalMin: 90 })
    expect(resolveConfig(parsed as never)).toMatchObject({
      loopEnabled: true, loopMaxRounds: 4, loopFailStreak: 2, loopIntervalMin: 90,
    })
    expect(() => Config({ loopEnabled: 'on' } as never)).toThrow(/loopEnabled expected boolean/)
    expect(() => resolveConfig({ loopEnabled: 'on' } as never)).toThrow(/loopEnabled must be true or false/)
    expect(() => resolveConfig({ loopMaxRounds: 0 } as never)).toThrow(/loopMaxRounds must be an integer between 1 and 100/)
    expect(() => resolveConfig({ loopFailStreak: 21 } as never)).toThrow(/loopFailStreak must be an integer between 1 and 20/)
    expect(() => resolveConfig({ loopIntervalMin: -1 } as never)).toThrow(/loopIntervalMin must be an integer between 0 and 10080/)
    expect(() => resolveConfig({ loopIntervalMin: 10081 } as never)).toThrow(/loopIntervalMin must be an integer between 0 and 10080/)
  })

  it('carries bilingual metadata on the four repeat-run keys, agreeing with the envelope', () => {
    interface SchemaNode {
      meta: Record<string, unknown>
      inner?: { meta: Record<string, unknown> }
    }
    const dict = (Config as unknown as { dict: Record<string, SchemaNode> }).dict
    const LOOP_KEYS = ['loopEnabled', 'loopMaxRounds', 'loopFailStreak', 'loopIntervalMin'] as const
    const node = (key: typeof LOOP_KEYS[number]): SchemaNode => {
      const found = dict[key]
      if (found === undefined) throw new Error(`Config schema has no ${key}`)
      return found
    }
    const description = (key: typeof LOOP_KEYS[number]): string => {
      const text = node(key).meta.description
      expect(typeof text, `${key} carries no schema description`).toBe('string')
      return text as string
    }
    for (const key of LOOP_KEYS) {
      const text = description(key)
      expect(text, `${key} description has no Chinese half`).toMatch(/[\u4e00-\u9fff]/)
      expect(text, `${key} description has no English half`).toMatch(/[A-Za-z]{3,}/)
    }
    expect(description('loopMaxRounds')).toContain(`1-${HARD_LIMITS.loopMaxRounds}`)
    expect(description('loopFailStreak')).toContain(`1-${HARD_LIMITS.loopFailStreak}`)
    expect(description('loopIntervalMin')).toContain(`0-${HARD_LIMITS.loopIntervalMin}`)
    expect(node('loopMaxRounds').meta.max).toBe(HARD_LIMITS.loopMaxRounds)
    expect(node('loopFailStreak').meta.max).toBe(HARD_LIMITS.loopFailStreak)
    expect(node('loopIntervalMin').meta.max).toBe(HARD_LIMITS.loopIntervalMin)
    expect(node('loopMaxRounds').inner?.meta.min).toBe(1)
    expect(node('loopFailStreak').inner?.meta.min).toBe(1)
    expect(node('loopIntervalMin').inner?.meta.min).toBe(0)
    expect(description('loopIntervalMin')).toContain('not "start now"')
    expect(() => Config({ loopMaxRounds: 0 } as never)).toThrow(/loopMaxRounds/)
    expect(() => Config({ loopFailStreak: 0 } as never)).toThrow(/loopFailStreak/)
    expect(() => Config({ loopIntervalMin: -1 } as never)).toThrow(/loopIntervalMin/)
    const refs = (Config.toJSON() as { refs?: Record<string, { meta?: { description?: unknown } }> }).refs ?? {}
    const onWire = new Set(Object.values(refs)
      .map(ref => ref.meta?.description)
      .filter((text): text is string => typeof text === 'string'))
    for (const key of LOOP_KEYS) {
      expect(onWire, `${key} description is missing from Config.toJSON().refs`).toContain(description(key))
    }
  })

  it('fixes the removed retry count at 1 and the synthesis default at layered', () => {
    expect(resolveConfig({} as never).maxRetries).toBe(FIXED_MAX_RETRIES)
    expect(FIXED_MAX_RETRIES).toBe(1)
    expect(resolveConfig({} as never).synthesis).toBe('layered')
    expect(() => resolveConfig({ synthesis: 'deterministic' } as never))
      .toThrow(/synthesis must be "model" or "layered"/)
  })

  it('gates the workflow behind the per-session workflow-mode default, off by default', () => {
    expect(resolveConfig({} as never).workflowDefault).toBe('off')
    expect(resolveConfig({ workflowDefault: 'on' } as never).workflowDefault).toBe('on')
    expect(resolveConfig({ workflowDefault: 'off' } as never).workflowDefault).toBe('off')
    expect((snapshotConfig(Config({} as never)) as Record<string, unknown>).workflowDefault).toBe('off')
    expect(() => Config({ workflowDefault: 'sometimes' } as never)).toThrow()
    expect(() => resolveConfig({ workflowDefault: 'sometimes' } as never)).toThrow(/workflowDefault must be "on" or "off"/)
  })

  it('refuses an unknown workflow-mode default on the direct-construction path', () => {
    expect(() => resolveConfig({ workflowDefault: 'sometimes' } as never))
      .toThrow('workflowDefault must be "on" or "off", got "sometimes"')
    expect(() => resolveConfig({ workflowDefault: true } as never))
      .toThrow(/workflowDefault must be "on" or "off"/)
    expect(resolveConfig({ workflowDefault: 'on' } as never).workflowDefault).toBe('on')
    expect(resolveConfig({ workflowDefault: 'off' } as never).workflowDefault).toBe('off')
    expect(describeResolvedConfig(resolveConfig({ workflowDefault: 'on' } as never))).toContain('workflowDefault=on')
  })

  it('names workflowDefault in the one-line effective-configuration signature', () => {
    expect(describeResolvedConfig(resolveConfig({}))).toContain('workflowDefault=off')
    expect(describeResolvedConfig(resolveConfig({ workflowDefault: 'on' } as never))).toContain('workflowDefault=on')
  })

  it('defaults the mid-run replan switch on, carries it through the schema, and states it bilingually', () => {
    expect(DEFAULT_REPLAN).toBe(true)
    expect(resolveConfig({} as never).replan).toBe(true)
    expect((snapshotConfig(Config({} as never)) as Record<string, unknown>).replan).toBe(true)
    const parsed = snapshotConfig(Config({ replan: false } as never))
    expect(parsed).toMatchObject({ replan: false })
    expect(resolveConfig(parsed as never)).toMatchObject({ replan: false })
    interface SchemaNode {
      meta: Record<string, unknown>
    }
    const dict = (Config as unknown as { dict: Record<string, SchemaNode> }).dict
    const text = dict['replan']?.meta?.description
    expect(typeof text, 'replan carries no schema description').toBe('string')
    expect(text as string, 'replan description has no Chinese half').toMatch(/[\u4e00-\u9fff]/)
    expect(text as string, 'replan description has no English half').toMatch(/[A-Za-z]{3,}/)
    const refs = (Config.toJSON() as { refs?: Record<string, { meta?: { description?: unknown } }> }).refs ?? {}
    const onWire = new Set(Object.values(refs)
      .map(ref => ref.meta?.description)
      .filter((item): item is string => typeof item === 'string'))
    expect(onWire, 'replan description is missing from Config.toJSON().refs').toContain(text as string)
    expect(() => Config({ replan: 'on' } as never)).toThrow(/replan expected boolean/)
    expect(() => resolveConfig({ replan: 'on' } as never)).toThrow(/replan must be true or false/)
  })
})

describe('a Host squad cannot fill a role', () => {
  it('refuses a squad in a route object, naming the key and the reason', () => {
    expect(() => resolveConfig({ roles: { worker: [{ squad: 'team-a' }] } } as never))
      .toThrow(/unknown configuration key "roles\.worker\[0\]\.squad": a squad cannot fill a route here/)
    expect(() => resolveConfig({ roles: { verifier: [{ provider: 'p1', model: 'm1', squad: 'team-a' }] } } as never))
      .toThrow(/not as a service this plugin can read[\s\S]*write the route as \{provider, model\}/)
    expect(() => resolveConfig({ roles: { worker: [{ squad: 'team-a' }] } } as never))
      .toThrow(/accepted route keys: provider, model, maxInFlight/)
  })

  it('refuses a role written as a squad object instead of a chain', () => {
    expect(() => resolveConfig({ roles: { worker: { squad: 'team-a' } } } as never))
      .toThrow(/unknown configuration key "roles\.worker\.squad": a role cannot point at a squad here/)
    expect(() => resolveConfig({ roles: { worker: { squad: 'team-a' } } } as never))
      .toThrow(/write roles\.worker as an array of \{provider, model\} routes/)
  })

  it('leaves provider/model routing and route validation exactly as they were', () => {
    const resolved = resolveConfig({
      roles: {
        worker: [{ provider: 'p1', model: 'm1' }],
        verifier: ['v1'],
      },
    } as never)
    expect(resolved.roles.worker).toEqual([{ provider: 'p1', model: 'm1' }])
    expect(resolved.roles.verifier).toEqual([{ model: 'v1' }])
    const ctx = ctxWith({ llm: { listProviders: () => [{ id: 'p1', name: 'Provider One' }] } })
    const verdict = validateRoutes(ctx, configWith())
    expect(verdict.errors).toEqual([])
    expect(verdict.notes.join(' ')).toContain('exposes no settings service')
  })
})

describe('route validation against the runtime', () => {
  const knownProvider = { id: 'p1', name: 'Provider One' }

  it('fails on a provider the runtime does not have', () => {
    const ctx = ctxWith({ llm: { listProviders: () => [knownProvider] } })
    expect(validateRoutes(ctx, configWith()).errors).toEqual([])
    const missing = validateRoutes(ctx, resolveConfig({ roles: { worker: [{ provider: 'nope', model: 'm1' }] } } as never))
    expect(missing.errors[0]).toContain('names provider "nope"')
    expect(missing.errors[0]).toContain('known providers: p1')
  })

  it('fails on a provider the runtime does not have for the supervisor chain', () => {
    const ctx = ctxWith({ llm: { listProviders: () => [knownProvider] } })
    expect(validateRoutes(ctx, configWith()).errors).toEqual([])
    const missing = validateRoutes(ctx, resolveConfig({ roles: { supervisor: [{ provider: 'nope', model: 'm1' }] } } as never))
    expect(missing.errors[0]).toContain('roles.supervisor names provider "nope"')
    expect(missing.errors[0]).toContain('known providers: p1')
  })

  it('fails on a model the provider enumerates but does not declare', () => {
    const ctx = ctxWith({
      llm: {
        listProviders: () => [knownProvider],
        listConfigurableProviders: () => [{ provider: 'p1', settingsNs: 'llm-p1', settingsPath: ['providers', 'p1'] }],
      },
      settings: {
        describe: () => [{
          ns: 'llm-p1',
          value: { providers: { p1: { models: [{ id: 'm1' }, { id: 'm2' }] } } },
          autoGenerate: true,
        }],
      },
    })
    expect(validateRoutes(ctx, configWith()).errors).toEqual([])
    const bad = validateRoutes(ctx, resolveConfig({ roles: { worker: [{ provider: 'p1', model: 'nope' }] } } as never))
    expect(bad.errors[0]).toContain('names model "nope"')
    expect(bad.errors[0]).toContain('declared: m1, m2')
  })

  it('checks every routed role, the supervisor included', () => {
    const ctx = ctxWith({
      llm: {
        listProviders: () => [knownProvider],
        listConfigurableProviders: () => [{ provider: 'p1', settingsNs: 'llm-p1', settingsPath: ['providers', 'p1'] }],
      },
      settings: {
        describe: () => [{
          ns: 'llm-p1',
          value: { providers: { p1: { models: [{ id: 'm1' }] } } },
          autoGenerate: true,
        }],
      },
    })
    for (const role of ['planner', 'worker', 'verifier', 'supervisor', 'synthesizer'] as const) {
      const fine = validateRoutes(ctx, resolveConfig({ roles: { [role]: [{ provider: 'p1', model: 'm1' }] } } as never))
      expect(fine.errors, role).toEqual([])
      const noProvider = validateRoutes(ctx, resolveConfig({ roles: { [role]: [{ provider: 'nope', model: 'm1' }] } } as never))
      expect(noProvider.errors.join(' '), role).toContain(`roles.${role} names provider "nope"`)
      const noModel = validateRoutes(ctx, resolveConfig({ roles: { [role]: [{ provider: 'p1', model: 'm2' }] } } as never))
      expect(noModel.errors.join(' '), role).toContain(`roles.${role} names model "m2"`)
    }
  })

  it('notes instead of failing when the runtime cannot judge the route', () => {
    const noModels = ctxWith({
      llm: {
        listProviders: () => [knownProvider],
        listConfigurableProviders: () => [{ provider: 'p1', settingsNs: 'llm-p1', settingsPath: ['providers', 'p1'] }],
      },
      settings: { describe: () => [{ ns: 'llm-p1', value: { providers: { p1: {} } } }] },
    })
    const free = validateRoutes(noModels, configWith())
    expect(free.errors).toEqual([])
    expect(free.notes.join(' ')).toContain('enumerates no models')

    const noLlm = validateRoutes(ctxWith({}), configWith())
    expect(noLlm.errors).toEqual([])
    expect(noLlm.notes.join(' ')).toContain('exposes no llm service')

    const empty = validateRoutes(ctxWith({ llm: { listProviders: () => [] } }), configWith())
    expect(empty.errors).toEqual([])
    expect(empty.notes.join(' ')).toContain('registry was empty at load')
  })

  it('notes an all-blank supervisor chain, never fails it', () => {
    const ctx = ctxWith({ llm: { listProviders: () => [knownProvider] } })
    const blank = validateRoutes(ctx, resolveConfig({ roles: { supervisor: [
      { provider: 'p1', model: 'm1' },
      { provider: 'p1', model: 'm2' },
    ] } } as never))
    expect(blank.errors).toEqual([])
    expect(blank.notes.join(' ')).toContain('roles.supervisor has 2 routes but every maxInFlight is blank')

    const capped = validateRoutes(ctx, resolveConfig({ roles: { supervisor: [
      { provider: 'p1', model: 'm1', maxInFlight: 2 },
      { provider: 'p1', model: 'm2' },
    ] } } as never))
    expect(capped.notes.join(' ')).not.toContain('roles.supervisor has 2 routes')
  })

  it('reports the generated settings page for this plugin', () => {
    const descriptor = realSettingsDescriptor()
    expect(Object.keys(descriptor.schema as Record<string, unknown>).sort()).toEqual(['refs', 'uid'])
    const projected = Object.keys(descriptor.value).sort()
    expect(projected).not.toContain('toolName')
    expect(projected).not.toContain('configVersion')
    expect(projected).toEqual([
      'childTimeoutMs', 'guardianModel', 'iterateIntervalMin', 'iterateTemplate', 'loopEnabled',
      'loopFailStreak', 'loopIntervalMin', 'loopMaxRounds', 'maxConcurrency', 'maxTasks', 'replan',
      'roles', 'switchOnRateLimit', 'synthesis', 'taskTitleLanguage', 'timeoutMs', 'verificationLevel',
      'warnOnCrossRunWriteOverlap', 'workflowDefault',
    ])
    expect(projected).toHaveLength(19)
    const ctx = ctxWith({
      settings: { configure: () => () => {}, describe: () => [descriptor] },
    })
    expect(declareSettingsSurface(ctx)).toBe('declared')
    expect(describeSelf(ctx, ['dsh-workflow'])).toEqual({
      ns: 'dsh-workflow',
      autoGenerate: true,
      applies: 'live',
      fields: [...CONFIG_KEYS],
      schemaMatches: false,
      matchedBy: 'id',
    })
    expect(describeSelf(ctx)).toMatchObject({ ns: 'dsh-workflow', matchedBy: 'value' })
    const surface = describeSurface(ctx)
    expect(surface.level).toBe('info')
    expect(surface.text).toContain('identified by value')
    expect(surface.text).toContain(`19 of ${CONFIG_KEYS.length} field(s) on the page`)
    const foreign = ctxWith({
      settings: {
        describe: () => [{ ns: 'other', schema: { uid: 999_999, refs: {} }, value: { theme: 'dark' } }],
      },
    })
    expect(describeSelf(foreign)).toBeUndefined()
  })

  it('matches the plain Config schema by uid when no volatile rebound happened', () => {
    const schema = Config.toJSON() as { uid: number; refs: unknown }
    const ctx = ctxWith({ settings: { configure: () => () => {}, describe: () => [{ ns: 'dsh-workflow', autoGenerate: true, applies: 'live', schema }] } })
    expect(describeSelf(ctx)).toMatchObject({ ns: 'dsh-workflow', matchedBy: 'uid', schemaMatches: true })
  })

  it('keeps the generated script clamps identical to HARD_LIMITS (single source)', () => {
    expect(WORKFLOW_SCRIPT).toContain(
      `Math.min(${HARD_LIMITS.maxConcurrency}, argNumber(args ? args.maxConcurrency : undefined, ${DEFAULT_MAX_CONCURRENCY}))`,
    )
    expect(WORKFLOW_SCRIPT).toContain(
      `Math.min(${HARD_LIMITS.maxRetries}, argNumber(args ? args.maxRetries : undefined, ${FIXED_MAX_RETRIES}))`,
    )
    expect(WORKFLOW_SCRIPT).toContain(`Math.min(${HARD_LIMITS.maxTasks}, argNumber(args ? args.maxTasks : undefined, 10))`)
    expect(WORKFLOW_SCRIPT).toContain(`chainLength: ${HARD_LIMITS.chainLength},`)
    expect(WORKFLOW_SCRIPT).toContain(`routeInFlightMax: ${HARD_LIMITS.routeInFlight.max}`)
  })

  it('pins the documented run limits: default 10/1, hard maximum 100/3', () => {
    expect(HARD_LIMITS.maxConcurrency).toBe(100)
    expect(FIXED_MAX_RETRIES).toBe(1)
    expect(DEFAULT_MAX_CONCURRENCY).toBe(10)
    expect(resolveConfig({} as never)).toMatchObject({ maxConcurrency: 10, maxRetries: 1 })
    expect(() => resolveConfig({ maxConcurrency: HARD_LIMITS.maxConcurrency + 1 } as never)).toThrow(/maxConcurrency/)
    expect(resolveConfig({ maxConcurrency: 100 } as never)).toMatchObject({ maxConcurrency: 100, maxRetries: 1 })
  })

  it('applies the documented defaults inside the script, without swallowing an explicit 0', async () => {
    const agent: ScriptAgent = async (_prompt, options) => {
      if (roleOf(options.label) === 'worker') return execution('did it')
      return verification(task('a'))
    }
    const { args } = buildWorkflowRequest(
      'Ship the verified result',
      [task('a')],
      resolveConfig({ maxConcurrency: 1, maxTasks: 4 }),
    )
    const withoutLimits = { ...args } as Record<string, unknown>
    delete withoutLimits['maxConcurrency']
    delete withoutLimits['maxRetries']
    const defaulted = await runWorkflowScript(WORKFLOW_SCRIPT, withoutLimits, agent)
    expect(defaulted.report.limits).toMatchObject({ maxConcurrency: 10, maxRetries: 1 })

    const explicitZero = await runWorkflowScript(WORKFLOW_SCRIPT, { ...args }, agent)
    expect(explicitZero.report.limits).toMatchObject({ maxConcurrency: 1, maxRetries: 1 })
  })

  it('degrades quietly on a runtime without a settings service', () => {
    expect(declareSettingsSurface(ctxWith({}))).toBe('absent')
    expect(declareSettingsSurface(ctxWith({ settings: {} }))).toBe('unsupported')
    expect(describeSelf(ctxWith({}), ['dsh-workflow'])).toBeUndefined()
  })
})

describe('configuration reaches the run', () => {
  it('uses the built-in switching policy (T4: switchOn removed, always built-in)', async () => {
    const agent: ScriptAgent = async (_prompt, options) => {
      if (roleOf(options.label) === 'worker') throw Object.assign(new Error('429 Too Many Requests'), { code: 'AGENT_RESULT' })
      return verification(task('a'))
    }
    const build = () => {
      const config = resolveConfig({
        maxConcurrency: 1,
        maxTasks: 4,
        roles: { worker: [{ model: 'w1' }, { model: 'w2' }] },
      })
      return { args: buildWorkflowRequest('Ship the verified result', [task('a')], config).args, config }
    }
    const builtIn = build()
    const a = await runWorkflowScript(WORKFLOW_SCRIPT, builtIn.args, agent)
    expect(a.calls.filter(call => roleOf(call.label) === 'worker')).toHaveLength(4)
    expect(a.report.status).toBe('failed')
    const failed = (a.report.routes as { role: string; route: string; outcome: string; failureClass?: string }[])
      .filter(entry => entry.outcome === 'failed')
    expect(failed.map(entry => entry.route)).toEqual(['w1', 'w2', 'w1', 'w2'])
    expect(failed.every(entry => entry.role === 'worker')).toBe(true)
    expect(failed[0]?.failureClass).toBe('rate-limit')
  })

  it('keeps a 429 on its route when the operator unticks the switch (Sec.3-2)', async () => {
    const agent: ScriptAgent = async (_prompt, options) => {
      if (roleOf(options.label) === 'worker') throw Object.assign(new Error('429 Too Many Requests'), { code: 'AGENT_RESULT' })
      return verification(task('a'))
    }
    const config = resolveConfig({
      maxConcurrency: 1,
      maxTasks: 4,
      switchOnRateLimit: false,
      roles: { worker: [{ model: 'w1' }, { model: 'w2' }] },
    })
    const args = buildWorkflowRequest('Ship the verified result', [task('a')], config).args
    expect(args.switchOn).not.toContain('rate-limit')
    expect(args.switchOn).toContain('server-error')
    const run = await runWorkflowScript(WORKFLOW_SCRIPT, args, agent)
    const routes = (run.report.routes as { route: string, failureClass?: string }[])
      .filter(entry => entry.failureClass === 'rate-limit')
    expect(routes.map(entry => entry.route)).toEqual(['w1', 'w1'])
    expect(run.calls.filter(call => roleOf(call.label) === 'worker')).toHaveLength(2)
  })

  it('budgets an empty plan exactly like a missing one (t27/F3)', () => {
    const config = resolveConfig({ maxTasks: 6, roles: { worker: [{ model: 'w1' }, { model: 'w2' }] } } as never)
    const withEmpty = buildWorkflowRequest('Ship the verified result', [], config)
    const withNone = buildWorkflowRequest('Ship the verified result', undefined, config)
    expect(withEmpty.maxTotalAgents).toBe(withNone.maxTotalAgents)
    expect(withEmpty.maxTotalAgents).toBeGreaterThan(3)
    expect(withEmpty.args.tasks).toBeNull()
  })

  it('bounds the run ledger by recordLimit and writes nothing at 0', () => {
    const entry = {
      objective: 'ship it',
      routing: { planner: [], worker: ['p/first', 'p/second'], verifier: [], supervisor: [], synthesizer: [] } as never,
      synthesis: 'deterministic' as const,
      routes: [
        { role: 'worker' as const, chainIndex: 0, route: 'p/first', attempt: 1, outcome: 'failed' as const, failureClass: 'server-error' as const, reason: 'boom' },
        { role: 'worker' as const, chainIndex: 1, route: 'p/second', attempt: 1, outcome: 'ok' as const },
      ],
    }
    const count = (limit: number): number => {
      const session = createSession(`sess-record-${limit}` as never)
      recordRouting(session, entry, undefined, limit)
      return session.ownEvents()
        .map(event => pluginRecordOf(event))
        .filter(record => record !== undefined && record.type === ROUTING_RECORD)
        .length
    }
    expect(count(0)).toBe(0)
    expect(count(64)).toBe(1)
  })
})

describe('t47: the effective configuration is nameable', () => {
  it('names the deadline and every role chain, with "inherit" for an unset role', () => {
    const described = describeResolvedConfig(resolveConfig({}))
    expect(described).toContain('timeoutMs=0')
    expect(described).toContain('roles=planner:inherit worker:inherit verifier:inherit synthesizer:inherit supervisor:inherit')
  })

  it('shows the chains in order, so a fallback is visible without a run', () => {
    const described = describeResolvedConfig(resolveConfig({
      roles: {
        worker: [
          { provider: 'bifrost-completions', model: 'wb/cn:no-such-model-probe' },
          { provider: 'bifrost-completions', model: 'wb/cn:deepseek-v4.1-flash' },
        ],
      },
    }))
    expect(described).toContain('worker:bifrost-completions/wb/cn:no-such-model-probe→bifrost-completions/wb/cn:deepseek-v4.1-flash')
    expect(described).toContain('planner:inherit')
  })

  it('travels into the workflow request, so the report can state the deadline', () => {
    const config = resolveConfig({ maxConcurrency: 1 })
    const request = buildWorkflowRequest('Ship the verified result', [task('a')], config)
    expect((request.args as { timeoutMs: number }).timeoutMs).toBe(0)
  })
})

describe('t49: a non-blocking verifier note does not fail a verified task', () => {
  it('keeps the task verified and carries the notes into the report', async () => {
    const config = resolveConfig({ maxConcurrency: 1, maxTasks: 4 })
    const plan = [task('a')]
    const agent: ScriptAgent = async (_prompt, options) => {
      if (roleOf(options.label) === 'worker') return execution('did it')
      if (roleOf(options.label) === 'verifier') {
        return verification(plan[0]!, {
          issues: [
            'Minor inaccuracy, non-blocking: the executor summary says "All five acceptance checks pass" although there are seven acceptance criteria. The substance of all seven still verified true on disk.',
            'Criterion 5 is verifiable only by attribution, not by a VCS diff: the workspace is not a git repository.',
          ],
        })
      }
      throw new Error(`unexpected label ${options.label}`)
    }
    const { args } = buildWorkflowRequest('Ship the verified result', plan, config)
    const out = await runWorkflowScript(WORKFLOW_SCRIPT, { ...args }, agent)
    expect(out.report.status).toBe('completed')
    expect(out.report.incomplete).toHaveLength(0)
    const notes = (out.report.uncertainties as { taskId: string; text: string }[])
      .filter(item => item.text.startsWith('verifier note:'))
    expect(notes).toHaveLength(2)
    expect(notes[0]?.taskId).toBe('a')
    expect(notes[0]?.text).toContain('Minor inaccuracy')
  })

  it('still fails when the same verifier marks a criterion unmet', async () => {
    const config = resolveConfig({ maxConcurrency: 1, maxTasks: 4 })
    const plan = [task('a', ['first holds', 'second holds'])]
    const agent: ScriptAgent = async (_prompt, options) => {
      if (roleOf(options.label) === 'worker') return execution('did it')
      if (roleOf(options.label) === 'verifier') {
        return verification(plan[0]!, {
          criteria: [
            { criterion: 'first holds', met: true, evidence: 'seen in file:///tmp/x' },
            { criterion: 'second holds', met: false, evidence: 'not found' },
          ],
          issues: ['the second criterion is not satisfied'],
        })
      }
      throw new Error(`unexpected label ${options.label}`)
    }
    const { args } = buildWorkflowRequest('Ship the verified result', plan, config)
    const out = await runWorkflowScript(WORKFLOW_SCRIPT, { ...args }, agent)
    expect(out.report.status).toBe('failed')
    expect(JSON.stringify(out.report.incomplete)).toContain('criterion not met')
  })

  it('still fails when the verifier verdict is fail, notes or not', async () => {
    const config = resolveConfig({ maxConcurrency: 1, maxTasks: 4 })
    const plan = [task('a')]
    const agent: ScriptAgent = async (_prompt, options) => {
      if (roleOf(options.label) === 'worker') return execution('did it')
      if (roleOf(options.label) === 'verifier') return failingVerification(plan[0]!)
      throw new Error(`unexpected label ${options.label}`)
    }
    const { args } = buildWorkflowRequest('Ship the verified result', plan, config)
    const out = await runWorkflowScript(WORKFLOW_SCRIPT, { ...args }, agent)
    expect(out.report.status).toBe('failed')
    expect(JSON.stringify(out.report.incomplete)).toContain('verifier verdict was fail')
  })
})

describe('the run deadline is user-configurable (0 = unlimited)', () => {
  it('defaults to unlimited (0) and carries that value into the request and the log line', () => {
    const config = resolveConfig({})
    expect(config.timeoutMs).toBe(0)
    expect(DEFAULT_TIMEOUT_MS).toBe(config.timeoutMs)
    const request = buildWorkflowRequest('Ship the verified result', [task('a')], config)
    expect((request.args as { timeoutMs: number }).timeoutMs).toBe(0)
    expect(describeResolvedConfig(config)).toContain('timeoutMs=0')
  })

  it('accepts any non-negative integer, including 0 for unlimited', () => {
    expect(resolveConfig({ timeoutMs: 0 }).timeoutMs).toBe(0)
    expect(resolveConfig({ timeoutMs: 1 }).timeoutMs).toBe(1)
    expect(resolveConfig({ timeoutMs: 86_400_000 }).timeoutMs).toBe(86_400_000)
    expect(resolveConfig({ timeoutMs: Number.MAX_SAFE_INTEGER }).timeoutMs).toBe(Number.MAX_SAFE_INTEGER)
    expect(describeResolvedConfig(resolveConfig({ timeoutMs: 0 }))).toContain('timeoutMs=0')
  })

  it('fails closed on a negative, fractional or non-numeric deadline (R-06)', () => {
    for (const bad of [-1, 1.5, Number.NaN, '60000']) {
      expect(() => resolveConfig({ timeoutMs: bad } as never))
        .toThrow(/timeoutMs must be a non-negative integer/)
    }
  })

  it('refuses the same values in the schema, so a profile patch cannot store one', () => {
    expect(() => Config({ timeoutMs: -5 } as never)).toThrow()
    expect(() => Config({ timeoutMs: 1.5 } as never)).toThrow()
  })
})
