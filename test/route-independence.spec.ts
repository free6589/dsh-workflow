import { describe, expect, it } from 'vitest'
import { resolveConfig, verifierSameRouteWarning } from '../src/config.js'
import { validateRoutes } from '../src/settings.js'
import type { Context } from '@deepseek-ai/cordis'

/**
 * D — a verifier that resolves to the worker's own route has to be said out loud.
 *
 * The repository invariant is that execution and verification stay independent
 * (`AGENTS.md` §5.4). Nothing enforced it before this check: the settings page
 * accepts `roles.verifier` equal to `roles.worker`, and a run then has one model
 * write the work and confirm its own work — a failure no run can observe, which
 * is what makes it worth a load-time warning.
 *
 * Two contracts these tests hold the check to:
 *
 * 1. It reports; it never refuses a load. Every shape below asserts the same
 *    empty `errors`, because a working profile must not lose its settings page
 *    over a routing choice it can fix there.
 * 2. It is quiet unless the two roles cannot be told apart. A profile that
 *    routed them apart gets no line at all.
 */

/** A context double that exposes no services: the check must not need any. */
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
    // The consequence is the point: one model deciding its own work stands.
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
    // The load path stays silent about these two roles: the note is the plugin's
    // only output here, so no note means no warning line.
    const routes = validateRoutes(bareCtx(), config)
    expect(routes.errors).toEqual([])
    expect(routes.notes.join(' ')).not.toContain('roles.verifier')
    expect(routes.notes.join(' ')).not.toContain('同一个模型')
  })

  it('catches the shape with nothing configured at all', () => {
    // Both chains empty is provable identity, not a missing setting: the script
    // calls such a child with no provider/model, so both roles ride the run's own
    // route. This is the most self-checking profile there is, and the one a
    // warning-free default would have hidden forever.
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
    // One layer configured: the worker is pinned and the verifier rides the run's
    // own route. On any single-model profile that is the worker's very model.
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
    // A pinned verifier beside an unpinned worker cannot be shown different
    // either, and picking only the direction that feels likely would be a guess
    // about which role the user pinned on purpose.
    const config = resolveConfig({ roles: { verifier: [{ provider: 'p2', model: 'm2' }] } } as never)
    const warning = verifierSameRouteWarning(config)
    expect(warning).toBeDefined()
    expect(warning).toContain('roles.worker is unconfigured')
    expect(warning).toContain('p2/m2')
    expect(validateRoutes(bareCtx(), config).errors).toEqual([])
  })

  it('compares the model, not the per-route lane ceiling', () => {
    // `maxInFlight` is how many calls a route takes at once, not which model
    // answers, so a cap difference must not read as independence.
    const config = resolveConfig({
      roles: {
        worker: [{ provider: 'p1', model: 'm1', maxInFlight: 2 }],
        verifier: [{ provider: 'p1', model: 'm1', maxInFlight: 5 }],
      },
    } as never)
    expect(verifierSameRouteWarning(config)).toContain('repeats roles.worker')
  })

  it('keeps chain order in the comparison', () => {
    // The same two routes in a different order start the verifier on a different
    // model than the worker, so the chains are not identical and nothing is said.
    const config = resolveConfig({
      roles: {
        worker: [{ provider: 'p1', model: 'm1' }, { provider: 'p1', model: 'm2' }],
        verifier: [{ provider: 'p1', model: 'm2' }, { provider: 'p1', model: 'm1' }],
      },
    } as never)
    expect(verifierSameRouteWarning(config)).toBeUndefined()
  })

  it('bears the consequence in both shipped languages', () => {
    // Every shape states what a same-route check costs the user, in the same
    // bilingual style as `removedKeyWarning` / `limitOverrunWarning`.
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
      // The note is the only carrier: the load must log it, not throw it.
      const routes = validateRoutes(bareCtx(), config)
      expect(routes.errors, JSON.stringify(raw)).toEqual([])
      expect(routes.notes, JSON.stringify(raw)).toContain(warning)
    }
  })
})
