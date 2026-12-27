import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import { Config } from '../src/config.js'
import { plainConfig, projectForm, realSettingsDescriptor, resolveRealProjectionModule, volatileForm } from './settings-fixture.js'

describe('the settings fixture matches the runtime projection', () => {
  it('projects exactly the volatile fields, dropping structural ones', () => {
    const descriptor = realSettingsDescriptor()
    const projected = Object.keys(descriptor.value).sort()
    expect(projected).toHaveLength(19)
    expect(projected).toEqual([
      'childTimeoutMs', 'guardianModel', 'iterateIntervalMin', 'iterateTemplate', 'loopEnabled', 'loopFailStreak',
      'loopIntervalMin', 'loopMaxRounds', 'maxConcurrency', 'maxTasks', 'replan', 'roles',
      'switchOnRateLimit', 'synthesis', 'taskTitleLanguage', 'timeoutMs', 'verificationLevel',
      'warnOnCrossRunWriteOverlap', 'workflowDefault',
    ])
    for (const structural of ['toolName', 'configVersion', 'blockIntake', 'forceTeamRouting', 'scheduleVerifiedWork']) {
      expect(projected).not.toContain(structural)
    }
  })

  it('reports a rebuilt schema whose uid differs from the plain Config', () => {
    const descriptor = realSettingsDescriptor()
    const form = descriptor.schema as { uid?: unknown, refs?: unknown }
    expect(Object.keys(form).sort()).toEqual(['refs', 'uid'])
    expect(form.uid).not.toBe((Config.toJSON() as { uid: number }).uid)
  })

  it('carries the configured values through the projection unchanged', () => {
    const descriptor = realSettingsDescriptor({ maxConcurrency: 2 })
    expect(descriptor.value.maxConcurrency).toBe(2)
    expect(descriptor.value.roles).toBeDefined()
  })

  it('agrees with the installed dsh-settings when one is available', async () => {
    const modulePath = resolveRealProjectionModule()
    if (modulePath === '') {
      expect(modulePath).toBe('')
      return
    }
    const real = await import(pathToFileURL(modulePath).href) as Record<string, (input: unknown, extra?: unknown) => unknown>
    const shape = (form: unknown): unknown => {
      const json = JSON.parse(JSON.stringify((form as { toJSON(): unknown }).toJSON())) as Record<string, unknown>
      delete json.uid
      delete json.refs
      return json
    }
    const ours = volatileForm(Config)
    const theirs = real.volatileForm!(Config)
    expect(shape(ours)).toEqual(shape(theirs))
    expect(Object.keys((ours as { dict: object }).dict).sort())
      .toEqual(Object.keys((theirs as { dict: object }).dict).sort())
    const sample = { maxConcurrency: 2, roles: { worker: [{ provider: 'p', model: 'm' }] } }
    const resolved = Config(sample as never)
    expect(JSON.stringify(plainConfig(resolved))).toBe(JSON.stringify(real.plainConfig!(resolved)))
    expect(JSON.stringify(projectForm(ours, plainConfig(resolved))))
      .toBe(JSON.stringify(real.projectForm!(theirs, real.plainConfig!(resolved))))
    expect(realSettingsDescriptor().value)
      .toEqual(real.projectForm!(theirs, real.plainConfig!(Config({} as never))) as unknown)
  })
})
