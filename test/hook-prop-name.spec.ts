import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'


const SOURCE = readFileSync(new URL('../src/client/index.js', import.meta.url), 'utf8')

function standardHookPropName(name: string): string {
  return `use${name[0]?.toUpperCase() ?? ''}${name.slice(1)}`
}

function registeredHooks(source: string): string[] {
  const names: string[] = []
  for (const match of source.matchAll(/hooks:\s*\{\s*([A-Za-z_$][\w$]*)\s*:/g)) {
    const name = match[1]
    if (name === undefined) continue
    if (!names.includes(name)) names.push(name)
  }
  return names
}

describe('standard hook prop names', () => {
  it('registers at least one hook (the guard is not vacuous)', () => {
    expect(registeredHooks(SOURCE).length).toBeGreaterThan(0)
  })

  it('reads every registered hook under the name the renderer derives', () => {
    const missing: string[] = []
    for (const hook of registeredHooks(SOURCE)) {
      if (!SOURCE.includes(`props.${standardHookPropName(hook)}`)) missing.push(`${hook} → props.${standardHookPropName(hook)}`)
    }
    expect(missing).toEqual([])
  })

  it('reads no hook under the un-capitalized name', () => {
    const wrong: string[] = []
    for (const hook of registeredHooks(SOURCE)) {
      const uncapitalized = `props.use${hook}`
      if (standardHookPropName(hook) === uncapitalized) continue
      if (SOURCE.includes(uncapitalized)) wrong.push(uncapitalized)
    }
    expect(wrong).toEqual([])
  })

  it('names the progress source exactly as the renderer does', () => {
    expect(registeredHooks(SOURCE)).toContain('workflowProgress')
    expect(SOURCE).toContain('props.useWorkflowProgress')
    expect(SOURCE).not.toContain('props.useworkflowProgress')
  })
})
