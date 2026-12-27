import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import Include from '@deepseek-ai/cordis-plugin-include'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import { SystemPrompt } from '@deepseek-ai/dsh-system-prompt'
import { ToolRuntime } from '@deepseek-ai/dsh-tools'
import { afterEach, describe, expect, it } from 'vitest'
import { provideSessionProjections, provideTestSubagents, toolRootRegistry } from './helpers.js'

const roots: string[] = []
const contexts: Context[] = []

afterEach(async () => {
  for (const ctx of contexts.splice(0)) {
    try { await ctx.fiber.dispose() } catch {  }
  }
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('real DSH Loader composition', () => {
  it('loads the built bundle, registers dsh_workflow with the real tool registry, and unregisters on fiber disposal', async () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-workflow-loader-'))
    roots.push(root)
    const fakeEngine = join(root, 'fake-engine.mjs')
    writeFileSync(fakeEngine, [
      "export const name = 'fake-workflow-engine'",
      'export function apply(ctx) {',
      "  ctx.provide('workflowEngine', { start: async () => { throw new Error('not used in loader test') } })",
      '}',
      '',
    ].join('\n'))
    const plugin = pathToFileURL(join(process.cwd(), 'lib', 'index.js')).href
    const yaml = join(root, 'cordis.yml')
    writeFileSync(yaml, [
      '- id: system-prompt',
      "  name: '@deepseek-ai/dsh-system-prompt'",
      '- id: tools',
      "  name: '@deepseek-ai/dsh-tools'",
      '- id: fake-workflow-engine',
      `  name: ${pathToFileURL(fakeEngine).href}`,
      '- id: dsh-workflow',
      `  name: ${plugin}`,
      '  config:',
      '    maxConcurrency: 2',
      '',
    ].join('\n'))

    const ctx = new Context()
    contexts.push(ctx)
    provideSessionProjections(ctx)
    provideTestSubagents(ctx)
    await ctx.plugin(Loader)
    ctx.loader.builtins.include = Include
    await ctx.loader.create({ name: 'cordis:include', config: { path: pathToFileURL(yaml).href } })
    await ctx.loader.await()
    ctx.tools.setRoot(toolRootRegistry() as never)

    expect(ctx.get('systemPrompt')).toBeInstanceOf(SystemPrompt)
    expect(ctx.get('tools')).toBeInstanceOf(ToolRuntime)
    expect(ctx.tools.getAll().map(tool => tool.name)).toContain('dsh_workflow')

    expect((await ctx.systemPrompt.assemble()).sections.some(section => section.name === 'tool:dsh-workflow')).toBe(true)
    const entry = [...ctx.loader.entries()].find(item => item.options.id === 'dsh-workflow')
    expect(entry?.fiber).toBeDefined()
    await entry!.fiber!.dispose()
    await ctx.loader.await()
    expect(ctx.tools.getAll().map(tool => tool.name)).not.toContain('dsh_workflow')
    expect((await ctx.systemPrompt.assemble()).sections.some(section => section.name === 'tool:dsh-workflow')).toBe(false)
  })

  it('mounts the loop tool only while a Schedule service is composed, and withdraws it with that service', async () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-workflow-loop-loader-'))
    roots.push(root)
    const fakeEngine = join(root, 'fake-engine.mjs')
    writeFileSync(fakeEngine, [
      "export const name = 'fake-workflow-engine'",
      'export function apply(ctx) {',
      "  ctx.provide('workflowEngine', { start: async () => { throw new Error('not used in loader test') } })",
      '}',
      '',
    ].join('\n'))
    const fakeSchedule = join(root, 'fake-schedule.mjs')
    writeFileSync(fakeSchedule, [
      "export const name = 'fake-schedule'",
      'export function apply(ctx) {',
      '  ctx.provide(\'schedule\', {',
      "    create: async () => ({ id: 'task-1' }),",
      '    catalog: async () => [],',
      "    edit: async () => ({ id: 'task-1', deleted: true }),",
      '  })',
      '}',
      '',
    ].join('\n'))
    const yaml = join(root, 'cordis.yml')
    writeFileSync(yaml, [
      '- id: system-prompt',
      "  name: '@deepseek-ai/dsh-system-prompt'",
      '- id: tools',
      "  name: '@deepseek-ai/dsh-tools'",
      '- id: fake-workflow-engine',
      `  name: ${pathToFileURL(fakeEngine).href}`,
      '- id: fake-schedule',
      `  name: ${pathToFileURL(fakeSchedule).href}`,
      '- id: dsh-workflow',
      `  name: ${pathToFileURL(join(process.cwd(), 'lib', 'index.js')).href}`,
      '',
    ].join('\n'))

    const ctx = new Context()
    contexts.push(ctx)
    provideSessionProjections(ctx)
    provideTestSubagents(ctx)
    await ctx.plugin(Loader)
    ctx.loader.builtins.include = Include
    await ctx.loader.create({ name: 'cordis:include', config: { path: pathToFileURL(yaml).href } })
    await ctx.loader.await()
    ctx.tools.setRoot(toolRootRegistry() as never)

    const names = () => ctx.tools.getAll().map(tool => tool.name)
    expect(names()).toContain('dsh_workflow')
    expect(names()).toContain('dsh_loop')

    const scheduleEntry = [...ctx.loader.entries()].find(item => item.options.id === 'fake-schedule')
    await scheduleEntry!.fiber!.dispose()
    await ctx.loader.await()
    expect(names()).not.toContain('dsh_loop')
    expect(names()).toContain('dsh_workflow')
  })

  it('is inert when the bundle row is disabled', async () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-workflow-disabled-'))
    roots.push(root)
    const fakeEngine = join(root, 'fake-engine.mjs')
    writeFileSync(fakeEngine, [
      "export const name = 'fake-workflow-engine'",
      'export function apply(ctx) {',
      "  ctx.provide('workflowEngine', { start: async () => { throw new Error('not used') } })",
      '}',
      '',
    ].join('\n'))
    const yaml = join(root, 'cordis.yml')
    writeFileSync(yaml, [
      '- id: system-prompt',
      "  name: '@deepseek-ai/dsh-system-prompt'",
      '- id: tools',
      "  name: '@deepseek-ai/dsh-tools'",
      '- id: fake-workflow-engine',
      `  name: ${pathToFileURL(fakeEngine).href}`,
      '- id: dsh-workflow',
      `  name: ${pathToFileURL(join(process.cwd(), 'lib', 'index.js')).href}`,
      '  disabled: true',
      '',
    ].join('\n'))

    const ctx = new Context()
    contexts.push(ctx)
    provideSessionProjections(ctx)
    provideTestSubagents(ctx)
    await ctx.plugin(Loader)
    ctx.loader.builtins.include = Include
    await ctx.loader.create({ name: 'cordis:include', config: { path: pathToFileURL(yaml).href } })
    await ctx.loader.await()
    ctx.tools.setRoot(toolRootRegistry() as never)

    expect(ctx.tools.getAll().map(tool => tool.name)).not.toContain('dsh_workflow')
    expect((await ctx.systemPrompt.assemble()).sections.some(section => section.name === 'tool:dsh-workflow')).toBe(false)
  })
})
