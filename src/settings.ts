import type { Context } from '@deepseek-ai/cordis'
import { CONFIG_KEYS, Config, verifierSameRouteWarning } from './config.js'
import type { ModelRoute, ResolvedConfig, RoleName } from './types.js'


export interface SettingsFormsLike {
  configure?: (presentation: { auto?: boolean }) => unknown
  describe?: (options?: { redactSecrets?: boolean }) => SettingsDescriptorLike[]
}

export interface SettingsDescriptorLike {
  ns: string
  value?: unknown
  autoGenerate?: boolean
  revision?: number
  applies?: string
  schema?: unknown
}

export interface ConfigurableProviderLike {
  provider: string
  settingsNs: string
  settingsPath?: readonly string[]
}

export interface LlmRuntimeLike {
  listProviders?: () => { id: string; name?: string }[]
  listConfigurableProviders?: () => ConfigurableProviderLike[]
}

export interface RouteValidation {
  errors: string[]
  notes: string[]
}

function serviceOf<T>(ctx: Context, name: string): T | undefined {
  try {
    const get = (ctx as unknown as { get?: unknown }).get
    if (typeof get !== 'function') return undefined
    return (get as (key: string) => unknown).call(ctx, name) as T | undefined
  } catch {
    return undefined
  }
}

const ROLE_ORDER: RoleName[] = ['planner', 'worker', 'verifier', 'supervisor', 'synthesizer']

export function declareSettingsSurface(ctx: Context): 'declared' | 'absent' | 'unsupported' {
  try {
    const settings = serviceOf<SettingsFormsLike>(ctx, 'settings')
    if (settings === undefined) return 'absent'
    if (typeof settings.configure !== 'function') return 'unsupported'
    settings.configure({ auto: true })
    return 'declared'
  } catch {
    return 'unsupported'
  }
}

function declaredModels(provider: string, llm: LlmRuntimeLike, settings: SettingsFormsLike): string[] | undefined {
  const dir = llm.listConfigurableProviders?.() ?? []
  const entry = dir.find(item => item.provider === provider)
  if (entry === undefined || typeof settings.describe !== 'function') return undefined
  const descriptor = settings.describe({ redactSecrets: true }).find(item => item.ns === entry.settingsNs)
  if (descriptor === undefined) return undefined
  let node: unknown = descriptor.value
  for (const key of entry.settingsPath ?? []) {
    if (node === null || typeof node !== 'object') return undefined
    node = (node as Record<string, unknown>)[key]
  }
  if (node === null || typeof node !== 'object') return undefined
  const models = (node as Record<string, unknown>).models
  if (!Array.isArray(models)) return undefined
  const ids: string[] = []
  for (const model of models) {
    if (typeof model === 'string') ids.push(model)
    else if (model !== null && typeof model === 'object') {
      const id = (model as Record<string, unknown>).id
      if (typeof id === 'string' && id !== '') ids.push(id)
    }
  }
  return ids.length === 0 ? undefined : ids
}

export function validateRoutes(ctx: Context, config: ResolvedConfig): RouteValidation {
  const errors: string[] = []
  const notes: string[] = []
  const llm = serviceOf<LlmRuntimeLike>(ctx, 'llm')
  const settings = serviceOf<SettingsFormsLike>(ctx, 'settings')
  const configured: { key: string; route: ModelRoute }[] = []
  for (const role of ROLE_ORDER) {
    for (const route of config.roles[role]) configured.push({ key: `roles.${role}`, route })
  }
  if (config.guardianModel !== undefined) configured.push({ key: 'guardianModel', route: config.guardianModel })
  const independence = verifierSameRouteWarning(config)
  if (independence !== undefined) notes.push(independence)
  if (configured.length === 0) return { errors, notes }
  for (const role of ROLE_ORDER) {
    const chain = config.roles[role] ?? []
    if (chain.length < 2) continue
    const allBlank = chain.every(route => route.maxInFlight === undefined)
    if (!allBlank) continue
    notes.push(
      `roles.${role} has ${chain.length} routes but every maxInFlight is blank (= unlimited = never yields); ` +
      `only a capped route yields when full inside one workflow run, and counts are never shared across runs ` +
      `(上限全空=不限=不让路；只有填了上限的路由才会在单次 run 内打满时让路，计数跨 run 不共享)`,
    )
  }
  if (llm === undefined || typeof llm.listProviders !== 'function') {
    notes.push('model routes were not validated: this runtime exposes no llm service')
    return { errors, notes }
  }
  const providers = llm.listProviders()
  if (providers.length === 0) {
    notes.push('model routes were not validated: the provider registry was empty at load')
    return { errors, notes }
  }
  const known = providers.map(item => item.id)
  for (const { key, route } of configured) {
    const provider = route.provider
    if (provider === undefined || provider === '') {
      notes.push(`${key} route ${route.model} inherits the run's provider; only the model id is checked by the engine`)
      continue
    }
    if (!known.includes(provider)) {
      errors.push(`${key} names provider "${provider}", which this runtime does not have; known providers: ${known.join(', ')}`)
      continue
    }
    if (settings === undefined || typeof settings.describe !== 'function') {
      notes.push(`${key} model "${route.model}" was not checked: this runtime exposes no settings service`)
      continue
    }
    const models = declaredModels(provider, llm, settings)
    if (models === undefined) {
      notes.push(`${key} model "${route.model}" was not checked: provider "${provider}" enumerates no models`)
      continue
    }
    if (!models.includes(route.model)) {
      errors.push(
        `${key} names model "${route.model}", which provider "${provider}" does not enumerate; ` +
        `declared: ${models.join(', ')}`,
      )
    }
  }
  return { errors, notes }
}

export interface SettingsSelfView {
  ns?: string
  autoGenerate?: boolean
  applies?: string
  fields: string[]
  schemaMatches: boolean
  matchedBy?: 'id' | 'uid' | 'value'
}

export function describeSelf(ctx: Context, entryIds?: readonly string[]): SettingsSelfView | undefined {
  try {
    const settings = serviceOf<SettingsFormsLike>(ctx, 'settings')
    if (settings === undefined || typeof settings.describe !== 'function') return undefined
    const descriptors = settings.describe({ redactSecrets: true })
    const ownUid = (Config.toJSON() as { uid?: unknown }).uid
    const uidOf = (item: SettingsDescriptorLike): unknown =>
      (item.schema as { uid?: unknown } | undefined)?.uid
    const distinctive = ['roles', 'synthesis']
    const looksLikeUs = (item: SettingsDescriptorLike): boolean => {
      const value = (item.value ?? {}) as Record<string, unknown>
      return distinctive.every(key => key in value)
    }
    let found: { item: SettingsDescriptorLike; how: 'id' | 'uid' | 'value' } | undefined
    if (entryIds !== undefined) {
      const byId = descriptors.find(item => entryIds.includes(item.ns))
      if (byId !== undefined) found = { item: byId, how: 'id' }
    }
    if (found === undefined && ownUid !== undefined) {
      const byUid = descriptors.find(item => uidOf(item) === ownUid)
      if (byUid !== undefined) found = { item: byUid, how: 'uid' }
    }
    if (found === undefined) {
      const byValue = descriptors.find(looksLikeUs)
      if (byValue !== undefined) found = { item: byValue, how: 'value' }
    }
    if (found === undefined) return undefined
    const mine = found.item
    return {
      ns: mine.ns,
      ...mine.autoGenerate === undefined ? {} : { autoGenerate: mine.autoGenerate },
      ...mine.applies === undefined ? {} : { applies: mine.applies },
      fields: [...CONFIG_KEYS],
      schemaMatches: ownUid !== undefined && uidOf(mine) === ownUid,
      matchedBy: found.how,
    }
  } catch {
    return undefined
  }
}

export interface SurfaceReport {
  text: string
  level: 'info' | 'warn'
}

export function describeSurface(ctx: Context, entryIds?: readonly string[]): SurfaceReport {
  const declared = declareSettingsSurface(ctx)
  if (declared === 'absent') {
    return {
      text: 'settings surface: none in this runtime (no settings service); configure through the profile patch',
      level: 'warn',
    }
  }
  if (declared === 'unsupported') {
    return {
      text: 'settings surface: this runtime has a settings service without the automatic-page hook; configure through the profile patch',
      level: 'warn',
    }
  }
  const view = describeSelf(ctx, entryIds)
  if (view === undefined) {
    return {
      text: 'settings surface: declared auto, but no generated descriptor was readable yet; edits still land in the profile patch',
      level: 'info',
    }
  }
  const auto = view.autoGenerate === false ? 'page suppressed' : 'page auto-generated'
  const applies = view.applies === undefined ? 'applies unknown' : `applies ${view.applies}`
  const identity = view.schemaMatches
    ? 'schema matches'
    : `schema not matched by uid, identified by ${view.matchedBy ?? 'nothing'}`
  const projected = view.fields.filter(key => key !== 'toolName' && key !== 'configVersion'
    && key !== 'blockIntake' && key !== 'forceTeamRouting' && key !== 'scheduleVerifiedWork')
  return {
    text: `settings surface: ${auto} for "${view.ns}" (${projected.length} of ${view.fields.length} field(s) on the page, ${applies}, ${identity}); edits apply to the next message`,
    level: 'info',
  }
}
