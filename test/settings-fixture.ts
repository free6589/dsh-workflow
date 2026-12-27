import { execFileSync } from 'node:child_process'
import { existsSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import z from '@deepseek-ai/schemastery'
import { isVolatile } from '@deepseek-ai/cosmokit'
import { Config } from '../src/config.js'


export function plainConfig(value: unknown): unknown {
  if (isVolatile(value as never)) return plainConfig((value as { get(): unknown }).get())
  if (Array.isArray(value)) return value.map(plainConfig)
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, plainConfig(child)]))
  }
  return value
}

export function volatileForm(schema: unknown): unknown {
  const node = schema as { meta?: { volatile?: unknown }, type?: string, dict?: Record<string, unknown> }
  if (node.meta?.volatile) return schema
  if (node.type === 'object') {
    const dict = Object.fromEntries(Object.entries(node.dict ?? {}).flatMap(([key, child]) => {
      const field = volatileForm(child)
      return field === undefined ? [] : [[key, field]]
    }))
    return Object.keys(dict).length === 0 ? undefined : z.object(dict as never)
  }
  return undefined
}

export function projectForm(schema: unknown, value: unknown): unknown {
  const node = schema as { type?: string, dict?: Record<string, unknown> }
  if (node.type === 'object' && value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(node.dict ?? {}).flatMap(([key, child]) => {
      const field = Reflect.get(value, key)
      return field === undefined ? [] : [[key, projectForm(child, field)]]
    }))
  }
  return value
}

export interface RealDescriptor {
  ns: string
  schema: unknown
  value: Record<string, unknown>
  autoGenerate: boolean
  applies: 'live'
  revision: number
}

export function realSettingsDescriptor(
  config: Record<string, unknown> = {},
  ns = 'dsh-workflow',
): RealDescriptor {
  const form = volatileForm(Config) as { toJSON(): unknown } | undefined
  if (form === undefined) throw new Error('volatileForm returned no form for this plugin Config')
  const resolved = Config(config as never) as Record<string, unknown>
  return {
    ns,
    schema: form.toJSON(),
    value: projectForm(form, plainConfig(resolved)) as Record<string, unknown>,
    autoGenerate: true,
    applies: 'live',
    revision: 0,
  }
}

export function resolveRealProjectionModule(): string {
  const requireFromHere = createRequire(import.meta.url)
  const candidates: string[] = []
  const fromPackage = (name: string, suffix: string[]): void => {
    try {
      const packageJson = requireFromHere.resolve(name)
      candidates.push(join(dirname(packageJson), ...suffix, 'lib/types/schema.js'))
    } catch {  }
  }
  fromPackage('@deepseek-ai/dsh-settings/package.json', [])
  fromPackage('@deepseek-ai/dsh/package.json', ['node_modules', '@deepseek-ai', 'dsh-settings'])
  try {
    const executable = realpathSync(execFileSync('which', ['dsh'], { encoding: 'utf8' }).trim())
    const dshRoot = dirname(dirname(executable))
    const scope = dirname(dshRoot)
    candidates.push(join(dshRoot, 'node_modules', '@deepseek-ai', 'dsh-settings', 'lib/types/schema.js'))
    candidates.push(join(scope, 'dsh-settings', 'lib/types/schema.js'))
  } catch {  }
  const override = process.env.DSH_SETTINGS_MODULE
  if (override !== undefined && override !== '') candidates.unshift(override)
  return candidates.find(candidate => existsSync(candidate)) ?? ''
}
