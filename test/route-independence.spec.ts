import { describe, expect, it } from 'vitest'
import { resolveConfig, verifierSameRouteWarning } from '../src/config.js'
import { validateRoutes } from '../src/settings.js'
import type { Context } from '@deepseek-ai/cordis'


function bareCtx(): Context {
  return { get: () => undefined } as unknown as Context
}

describe('D: a verifier on the worker route is not an independent check', () => {
  it('names the same route when the verifier chain repeats the worker chain', () => {
    const config = resolveConfig({
      roles: {
        worker: [{ provider: 'p1', model: 'm1' }],
        verifier: [{ provider: 'p1', model: 'm1' }],
      },
    } as never)
    const warning = verifierSameRouteWarning(config)
    expect(warning, 'an identical verifier chain produced no warning').toBeDefined()
    expect(warning).toContain('roles.verifier repeats roles.worker')
    expect(warning).toContain('p1/m1')
    expect(warning).toContain('同一个模型')
    expect(warning).toContain('不是独立核验')

    const routes = validateRoutes(bareCtx(), config)
    expect(routes.errors, 'the identity must never refuse the load').toEqual([])
    expect(routes.notes).toContain(warning)
  })

  it('says nothing when the two chains really are routed apart', () => {
    const config = resolveConfig({
      roles: {
        worker: [{ provider: 'p1', model: 'm1' }],
        verifier: [{ provider: 'p2', model: 'm2' }],
      },
    } as never)
    expect(verifierSameRouteWarning(config)).toBeUndefined()
    const routes = validateRoutes(bareCtx(), config)
    expect(routes.errors).toEqual([])
    expect(routes.notes.join(' ')).not.toContain('roles.verifier')
    expect(routes.notes.join(' ')).not.toContain('同一个模型')
  })

  it('catches the shape with nothing configured at all', () => {
    const config = resolveConfig({} as never)
    const warning = verifierSameRouteWarning(config)
    expect(warning, 'a profile with no chains produced no warning').toBeDefined()
    expect(warning).toContain('both unconfigured')
    expect(warning).toContain('同一个模型')
    const routes = validateRoutes(bareCtx(), config)
    expect(routes.errors).toEqual([])
    expect(routes.notes).toContain(warning)
  })

  it('catches an unconfigured verifier beside a configured worker', () => {
    const config = resolveConfig({ roles: { worker: [{ provider: 'p1', model: 'm1' }] } } as never)
    const warning = verifierSameRouteWarning(config)
    expect(warning, 'a lone worker chain produced no warning').toBeDefined()
    expect(warning).toContain('roles.verifier is unconfigured')
    expect(warning).toContain('p1/m1')
    expect(warning).toContain('不是独立核验')
    const routes = validateRoutes(bareCtx(), config)
    expect(routes.errors).toEqual([])
    expect(routes.notes).toContain(warning)
  })

  it('treats the mirror image as the same uncertainty', () => {
    const config = resolveConfig({ roles: { verifier: [{ provider: 'p2', model: 'm2' }] } } as never)
    const warning = verifierSameRouteWarning(config)
    expect(warning).toBeDefined()
    expect(warning).toContain('roles.worker is unconfigured')
    expect(warning).toContain('p2/m2')
    expect(validateRoutes(bareCtx(), config).errors).toEqual([])
  })

  it('compares the model, not the per-route lane ceiling', () => {
    const config = resolveConfig({
      roles: {
        worker: [{ provider: 'p1', model: 'm1', maxInFlight: 2 }],
        verifier: [{ provider: 'p1', model: 'm1', maxInFlight: 5 }],
      },
    } as never)
    expect(verifierSameRouteWarning(config)).toContain('repeats roles.worker')
  })

  it('keeps chain order in the comparison', () => {
    const config = resolveConfig({
      roles: {
        worker: [{ provider: 'p1', model: 'm1' }, { provider: 'p1', model: 'm2' }],
        verifier: [{ provider: 'p1', model: 'm2' }, { provider: 'p1', model: 'm1' }],
      },
    } as never)
    expect(verifierSameRouteWarning(config)).toBeUndefined()
  })

  it('bears the consequence in both shipped languages', () => {
    const shapes = [
      {},
      { roles: { worker: [{ provider: 'p1', model: 'm1' }] } },
      { roles: { verifier: [{ provider: 'p2', model: 'm2' }] } },
      { roles: {
        worker: [{ provider: 'p1', model: 'm1' }],
        verifier: [{ provider: 'p1', model: 'm1' }],
      } },
    ]
    for (const raw of shapes) {
      const config = resolveConfig(raw as never)
      const warning = verifierSameRouteWarning(config)
      expect(warning, JSON.stringify(raw)).toBeDefined()
      expect(warning as string, JSON.stringify(raw)).toContain('同一个模型')
      expect(warning as string, JSON.stringify(raw)).toMatch(/[A-Za-z]{4,}/)
      const routes = validateRoutes(bareCtx(), config)
      expect(routes.errors, JSON.stringify(raw)).toEqual([])
      expect(routes.notes, JSON.stringify(raw)).toContain(warning)
    }
  })
})
