#!/usr/bin/env node

import { execFileSync } from 'node:child_process'
import { existsSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'


function resolveProjection() {
  if (process.argv[2] !== undefined) return process.argv[2]
  if (process.env.DSH_SETTINGS_MODULE) return process.env.DSH_SETTINGS_MODULE
  const candidates = []
  try {
    const executable = realpathSync(execFileSync('which', ['dsh'], { encoding: 'utf8' }).trim())
    const dshRoot = dirname(dirname(executable))
    candidates.push(join(dshRoot, 'node_modules', '@deepseek-ai', 'dsh-settings', 'lib/types/schema.js'))
    candidates.push(join(dirname(dshRoot), 'dsh-settings', 'lib/types/schema.js'))
  } catch {  }
  return candidates.find(candidate => existsSync(candidate)) ?? ''
}

const modulePath = resolveProjection()
if (modulePath === '') {
  console.log('SKIP: no dsh-settings module found; pass one as an argument')
  process.exit(0)
}

const real = await import(pathToFileURL(modulePath).href)
const { Config, CONFIG_KEYS } = await import('../lib/config.js')
const { describeSelf, describeSurface } = await import('../lib/settings.js')

const form = real.volatileForm(Config)
const descriptor = {
  ns: 'dsh-workflow',
  autoGenerate: true,
  applies: 'live',
  revision: 0,
  schema: form.toJSON(),
  value: real.projectForm(form, real.plainConfig(Config({}))),
}

const services = { settings: { configure: () => () => {}, describe: () => [descriptor] } }
const ctx = { get: name => services[name] }
const view = describeSelf(ctx)
const surface = describeSurface(ctx)
const printed = surface.level === 'warn' ? `WARN  ${surface.text}` : `INFO  ${surface.text}`

const failures = []
if (view === undefined) failures.push('describeSelf() did not recognise the descriptor')
if (view?.matchedBy !== 'value') failures.push(`matchedBy was ${String(view?.matchedBy)}, expected "value"`)
if (view?.fields?.length !== CONFIG_KEYS.length) failures.push(`fields was ${String(view?.fields?.length)}, expected ${CONFIG_KEYS.length}`)
if (surface.level !== 'info') failures.push(`diagnostics level was ${surface.level}, expected "info"`)
if (!surface.text.includes('identified by value')) failures.push('diagnostics line does not name the identity path')
if (surface.text.includes('no generated descriptor')) failures.push('diagnostics still claims the page is unreadable')

console.log(`projection module: ${modulePath}`)
console.log(`projected fields: ${Object.keys(descriptor.value).length} (toolName present: ${'toolName' in descriptor.value})`)
console.log(`descriptor line: ${printed}`)
if (failures.length > 0) {
  console.log(`FAIL: ${failures.join('; ')}`)
  process.exit(1)
}
console.log('PASS: the built plugin recognises the runtime descriptor and prints an informative line')
