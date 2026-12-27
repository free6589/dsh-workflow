import vm from 'node:vm'
import type { Context } from '@deepseek-ai/cordis'
import { SystemPrompt } from '@deepseek-ai/dsh-system-prompt'
import { ToolRuntime } from '@deepseek-ai/dsh-tools'
import { parseMemberLabel } from '../src/naming.js'
import type { NormalizedTask, RoleName, WorkflowReport } from '../src/types.js'

export interface AgentCall {
  prompt: string
  label: string
  phase?: string
  schema?: unknown
  provider?: string
  model?: string
}

export type ScriptAgentOptions = { label: string; phase?: string; schema?: unknown; provider?: string; model?: string }

export type ScriptAgent = (prompt: string, options: ScriptAgentOptions) => Promise<unknown>

export interface ScriptRun {
  report: WorkflowReport
  events: string[]
  calls: AgentCall[]
}

export async function runWorkflowScript(
  script: string,
  args: Record<string, unknown>,
  agent: ScriptAgent,
  globals: Record<string, unknown> = {},
): Promise<ScriptRun> {
  const events: string[] = []
  const calls: AgentCall[] = []
  const wrapped: ScriptAgent = async (prompt, options) => {
    calls.push({
      prompt,
      label: options.label,
      ...options.phase === undefined ? {} : { phase: options.phase },
      ...options.schema === undefined ? {} : { schema: options.schema },
      ...options.provider === undefined ? {} : { provider: options.provider },
      ...options.model === undefined ? {} : { model: options.model },
    })
    return agent(prompt, options)
  }
  const context = vm.createContext({
    ...globals,
    agent: wrapped,
    phase: (title: string) => { events.push(`phase:${title}`) },
    log: (message: string) => { events.push(`log:${message}`) },
    args,
  })
  const report = await vm.runInContext(`(async () => {\n${script}\n})()`, context) as WorkflowReport
  return { report, events, calls }
}

export function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

export function taskFromPrompt(prompt: string): NormalizedTask {
  const match = /TASK:\n(\{[\s\S]*?\})\n\n/.exec(prompt)
  if (match === null) throw new Error(`prompt carries no task JSON: ${prompt.slice(0, 120)}`)
  return JSON.parse(match[1]!) as NormalizedTask
}

export function roleOf(label: string | undefined, language: 'zh' | 'en' = 'zh'): RoleName | undefined {
  return parseMemberLabel(label ?? '', language)?.role
}

export function attemptOf(label: string | undefined, language: 'zh' | 'en' = 'zh'): number {
  return parseMemberLabel(label ?? '', language)?.attempt ?? 0
}

export function indexOfPhase(phase: string | undefined): number {
  const match = /(?:任务|Task) (\d+) ·/.exec(phase ?? '')
  return match === null ? 0 : Number(match[1])
}

export async function settledWithin<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  const state: { done: boolean, value?: T, error?: unknown, failed: boolean } = { done: false, failed: false }
  const tracked = promise.then(
    value => { state.done = true; state.value = value },
    error => { state.done = true; state.failed = true; state.error = error },
  )
  const deadline = Date.now() + ms
  while (!state.done) {
    if (Date.now() >= deadline) throw new Error(`${what} did not settle within ${ms} ms`)
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  await tracked
  if (state.failed) throw state.error
  return state.value as T
}

export function idOfPhase(phase: string | undefined): string {
  const match = /· (.+)$/.exec(phase ?? '')
  if (match === null) return ''
  const title = match[1]!.replace(/…$/, '')
  const named = /^Task (.+)$/.exec(title)
  return named === null ? title : named[1]!
}

export function provideSessionProjections(ctx: Context): void {
  ctx.provide('sessionProjections', {
    register: () => ({
      stateOf: () => ({ sections: [], complete: false, needsRebuild: false }),
    }),
  })
}

export async function mountSystemPrompt(ctx: Context): Promise<void> {
  provideSessionProjections(ctx)
  await ctx.plugin(SystemPrompt)
}

export function testSubagents(): Record<string, unknown> {
  return {
    async startActivation(): Promise<never> {
      throw new Error('test mount must not start a child agent')
    },
    capacityOf: () => ({ running: 0, limit: 8 }),
    maxActiveSubagents: 8,
    getProvider: () => undefined,
  }
}

export function provideTestSubagents(ctx: Context): void {
  ctx.provide('subagents', testSubagents())
}

interface ToolSource {
  get?: (name: string, scope?: unknown) => unknown
  getAll: (scope?: unknown) => unknown[]
}

export function toolRootRegistry(): {
  include(source: ToolSource): () => void
  get(name: string, scope?: unknown): unknown
  getAll(scope?: unknown): unknown[]
} {
  const sources: ToolSource[] = []
  return {
    include(source) {
      sources.push(source)
      return () => {
        const at = sources.indexOf(source)
        if (at !== -1) sources.splice(at, 1)
      }
    },
    get(name, scope) {
      for (let index = sources.length - 1; index >= 0; index -= 1) {
        const found = sources[index]!.get?.(name, scope)
        if (found !== undefined) return found
      }
      return undefined
    },
    getAll(scope) {
      const listed: unknown[] = []
      const names = new Set<string>()
      for (const source of sources) {
        for (const tool of source.getAll(scope)) {
          const name = (tool as { name?: unknown }).name
          if (typeof name === 'string') {
            if (names.has(name)) continue
            names.add(name)
          }
          listed.push(tool)
        }
      }
      return listed
    },
  }
}

export async function mountToolRuntime(ctx: Context): Promise<void> {
  await ctx.plugin(ToolRuntime)
  ctx.tools.setRoot(toolRootRegistry() as never)
}
