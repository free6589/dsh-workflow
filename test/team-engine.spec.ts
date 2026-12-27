import { describe, expect, it } from 'vitest'
import { childLabelFromPrompt, childOutcomeCause, childOutcomeLog, rewriteActivationLabel, subagentPoolCapacity, teamWorkflowEngine, workflowEngineMaxTotalAgents } from '../src/team-engine.js'
import { HARD_LIMITS } from '../src/config.js'
import { hasPendingEngineSpawn, isOwnedChild } from '../src/records.js'
import { WORKFLOW_SCRIPT } from '../src/script.js'
import { createEngineHarness } from './engine-harness.js'
import { execution, task, verification } from './fixtures.js'
import { roleOf, runWorkflowScript, taskFromPrompt, type ScriptAgent } from './helpers.js'


const TEXT_ANSWER = { output: [{ type: 'text' as const, text: 'ok' }] }

function firstLine(prompt: string): string {
  const cut = prompt.indexOf('\n')
  return cut === -1 ? prompt : prompt.slice(0, cut)
}

describe('childLabelFromPrompt', () => {
  it('uses the first line, trimmed', () => {
    expect(childLabelFromPrompt('核查本地与远程仓库状态（阶段一）\nbody', 'f')).toBe('核查本地与远程仓库状态（阶段一）')
    expect(childLabelFromPrompt('  规划助手  \nrest', 'f')).toBe('规划助手')
  })

  it('caps at 48 code points with an ellipsis, never splitting a surrogate pair', () => {
    expect(childLabelFromPrompt('核'.repeat(60), 'f')).toBe('核'.repeat(48) + '…')
    expect(childLabelFromPrompt('🚀'.repeat(50), 'f')).toBe('🚀'.repeat(48) + '…')
  })

  it('keeps a single-line prompt whole', () => {
    expect(childLabelFromPrompt('汇总助手', 'f')).toBe('汇总助手')
  })

  it('falls back when the first line is blank or the prompt is not text', () => {
    expect(childLabelFromPrompt('   \nbody', 'f')).toBe('f')
    expect(childLabelFromPrompt('', 'f')).toBe('f')
    expect(childLabelFromPrompt(undefined, 'f')).toBe('f')
    expect(childLabelFromPrompt(42, 'f')).toBe('f')
  })
})

describe('rewriteActivationLabel', () => {
  it('rewrites the label from the prompt and preserves every other field', () => {
    const spec = {
      label: '任务团队 child 3',
      provider: 'spawn',
      delivery: 'caller' as const,
      prompt: [{ type: 'text' as const, text: '核查标题行\nbody' }],
    }
    const rewritten = rewriteActivationLabel(spec)
    expect(rewritten.label).toBe('核查标题行')
    expect(rewritten).toEqual({ ...spec, label: '核查标题行' })
  })

  it('keeps the engine label, identity included, when the prompt has no usable first line', () => {
    const blank = { label: '任务团队 child 1', prompt: [{ type: 'text' as const, text: '   \nbody' }] }
    expect(rewriteActivationLabel(blank)).toBe(blank)
    const missing = { label: '任务团队 child 2' }
    expect(rewriteActivationLabel(missing)).toBe(missing)
  })
})

describe('teamWorkflowEngine', () => {
  it('reads the mirrored engine ceiling and falls back for invalid values', () => {
    expect(HARD_LIMITS.maxTotalAgents).toBe(1000)
    expect(workflowEngineMaxTotalAgents({} as never)).toBe(HARD_LIMITS.maxTotalAgents)
    const engineWith = (maxTotalAgents: unknown) => ({
      workflowEngine: { config: { maxTotalAgents }, start() {} },
    }) as never
    expect(workflowEngineMaxTotalAgents(engineWith(250))).toBe(250)
    expect(workflowEngineMaxTotalAgents(engineWith(0))).toBe(HARD_LIMITS.maxTotalAgents)
    expect(workflowEngineMaxTotalAgents({ workflowEngine: { config: { maxTotalAgents: 250 } } } as never))
      .toBe(HARD_LIMITS.maxTotalAgents)
  })

  it('returns a non-PTC injected engine unchanged', () => {
    const fake = { start: async () => { throw new Error('not used') } }
    const ctx = { workflowEngine: fake } as never
    expect(teamWorkflowEngine(ctx)).toBe(fake)
  })

  it('returns a fake class instance unchanged instead of re-invoking its constructor', () => {
    class FakeTeamEngine {
      calls: unknown[] = []
      async start(request: unknown): Promise<never> {
        this.calls.push(request)
        throw new Error('fake engine')
      }
    }
    const engine = new FakeTeamEngine()
    const ctx = { workflowEngine: engine } as never
    const resolved = teamWorkflowEngine(ctx)
    expect(resolved).toBe(engine)
    expect((resolved as unknown as FakeTeamEngine).calls).toHaveLength(0)
  })

  it('builds and caches a local engine when the context provides no injected engine', () => {
    const ctx = {} as never
    const created = teamWorkflowEngine(ctx)
    expect(typeof created.start).toBe('function')
    expect(teamWorkflowEngine(ctx)).toBe(created)
  })

  it('runs the real engine on a view that gives every child its prompt-first-line label, and leaves the injected engine untouched', async () => {
    const harness = createEngineHarness(() => TEXT_ANSWER)
    try {
      await harness.run("return await agent('核查本地与远程仓库状态（阶段一）\\nbody one', { label: '执行' });")
      expect(harness.children[0]!.label).toBe('执行')

      const twin = teamWorkflowEngine(harness.ctx)
      expect((harness.ctx as unknown as { workflowEngine?: unknown }).workflowEngine).toBeUndefined()
      expect(twin).toBe(teamWorkflowEngine(harness.ctx))
      const run = twin.start({
        script: [
          `const a = await agent('核查本地与远程仓库状态（阶段一）\\nbody two', { label: '执行' });`,
          `const b = await agent('规划助手\\nbody three', {});`,
          `const c = await agent('${'长'.repeat(60)}\\nbody four', { label: '执行' });`,
          `return { a: a, b: b, c: c };`,
        ].join('\n'),
        meta: { name: '任务团队', description: 'team twin run' },
        parent: { session: { header: {}, id: 'contract-parent' } } as never,
      })
      const result = await run.result
      await run.dispose()
      expect(result.stopReason).toBe('completed')
      expect(harness.children[1]!.label).toBe('核查本地与远程仓库状态（阶段一）')
      expect(harness.children[2]!.label).toBe('规划助手')
      expect(harness.children[2]!.label).not.toBe('任务团队 child 2')
      expect(harness.children[3]!.label).toBe('长'.repeat(48) + '…')
      expect(harness.children[1]!.prompt).toBe('核查本地与远程仓库状态（阶段一）\nbody two')
      await harness.run("return await agent('另一行\\nbody five', { label: '执行' });")
      expect(harness.children[4]!.label).toBe('执行')
      expect(teamWorkflowEngine(harness.ctx)).toBe(twin)
    } finally {
      await harness.dispose()
    }
  })

  it('marks the spawn window at the seam and claims the child at the receipt', async () => {
    const harness = createEngineHarness(() => TEXT_ANSWER)
    try {
      const view = harness.ctx as unknown as Record<string, unknown>
      const holder = view as { get?: (name: string) => unknown }
      const raw = (view['subagents'] ?? holder.get?.('subagents')) as {
        startActivation: (spec: unknown) => Promise<{ childId: string }>
      } | undefined
      expect(raw).toBeDefined()
      const original = raw!.startActivation.bind(raw)
      const sampled: Array<{ window: boolean, claimed: boolean }> = []
      raw!.startActivation = async (spec: unknown) => {
        const parent = (spec as { parent?: unknown }).parent
        const direct = typeof (parent as { id?: unknown } | undefined)?.id === 'string'
          ? (parent as { id: string }).id
          : undefined
        const nestedSession = typeof parent === 'object' && parent !== null
          ? (parent as { session?: { id?: unknown } }).session
          : undefined
        const nested = typeof (nestedSession as { id?: unknown } | undefined)?.id === 'string'
          ? (nestedSession as { id: string }).id
          : undefined
        const parentId = direct ?? nested ?? ''
        const receipt = await original(spec)
        sampled.push({ window: hasPendingEngineSpawn(parentId), claimed: isOwnedChild(receipt.childId) })
        return receipt
      }
      const twin = teamWorkflowEngine(harness.ctx)
      const run = twin.start({
        script: "const a = await agent('核查本地与远程仓库状态\\nbody', { label: '执行' });\nreturn { a };",
        meta: { name: '任务团队', description: 'spawn-window run' },
        parent: { session: { header: {}, id: 'contract-parent' } } as never,
      })
      const result = await run.result
      await run.dispose()
      expect(result.stopReason).toBe('completed')
      expect(sampled).toEqual([{ window: true, claimed: false }])
      expect(hasPendingEngineSpawn('contract-parent')).toBe(false)
      expect(isOwnedChild('child-1')).toBe(true)
    } finally {
      await harness.dispose()
    }
  })

  it('records each child outcome on the context log and reads its cause by child id', async () => {
    const harness = createEngineHarness(() => ({
      output: [{ type: 'text' as const, text: '' }],
      stopReason: 'error',
      diagnostic: 'the child run timed out after 1200000 ms',
    }))
    try {
      const outcomes = childOutcomeLog(harness.ctx)
      const engine = teamWorkflowEngine(harness.ctx)
      const mark = outcomes.mark()
      const run = engine.start({
        script: "return await agent('核查本地与远程仓库状态\\nbody', { label: '执行' });",
        meta: { name: '任务团队', description: 'outcome run' },
        parent: { session: { header: {}, id: 'outcome-parent' } } as never,
      })
      const result = await run.result
      await run.dispose()
      expect(result.stopReason).toBe('error')
      const recorded = outcomes.since(mark)
      expect(recorded).toHaveLength(1)
      expect(harness.children[0]!.label).toBe('核查本地与远程仓库状态')
      expect(recorded[0]).toMatchObject({
        childId: 'child-1',
        label: '执行',
        stopReason: 'error',
        diagnostic: 'the child run timed out after 1200000 ms',
      })
      expect(childOutcomeCause(outcomes, 'child-1')).toContain('timed out')
    } finally {
      await harness.dispose()
    }
  })
})

describe('subagentPoolCapacity', () => {
  it('reads the live pool ceiling from capacityOf first', () => {
    const ctx = {
      subagents: { capacityOf: () => ({ running: 1, limit: 12 }), maxActiveSubagents: 8 },
    } as never
    expect(subagentPoolCapacity(ctx, {})).toBe(12)
  })

  it('falls back to maxActiveSubagents when capacityOf refuses or has no ceiling', () => {
    const refused = {
      subagents: { capacityOf: () => { throw new Error('no manager') }, maxActiveSubagents: 8 },
    } as never
    expect(subagentPoolCapacity(refused, {})).toBe(8)
    const empty = {
      subagents: { capacityOf: () => undefined, maxActiveSubagents: 5 },
    } as never
    expect(subagentPoolCapacity(empty, {})).toBe(5)
  })

  it('reads the service through ctx.get and answers undefined when the pool publishes nothing', () => {
    const viaGet = {
      get: (name: string) => name === 'subagents'
        ? { capacityOf: () => ({ limit: 4 }) }
        : undefined,
    } as never
    expect(subagentPoolCapacity(viaGet, {})).toBe(4)
    expect(subagentPoolCapacity({ subagents: { capacityOf: () => ({ limit: 0 }) } } as never, {})).toBeUndefined()
    expect(subagentPoolCapacity({} as never, {})).toBeUndefined()
  })
})

describe('every workflow child prompt opens with its display title', () => {
  const scriptedAgent = (language: 'zh' | 'en'): ScriptAgent => async (prompt, options) => {
    const role = roleOf(options.label, language)
    if (role === 'planner') return { tasks: [task('a'), task('b')] }
    if (role === 'worker') return execution('done')
    if (role === 'verifier') return verification(taskFromPrompt(prompt))
    return { summary: 'ok' }
  }

  it('titles the planner, each worker by its task, each verifier by role and task', async () => {
    const { calls } = await runWorkflowScript(WORKFLOW_SCRIPT, {
      objective: 'Ship it',
      maxConcurrency: 1,
      maxRetries: 0,
      maxTasks: 6,
    }, scriptedAgent('zh'))
    const planner = calls.filter(call => roleOf(call.label) === 'planner')
    expect(planner).toHaveLength(1)
    expect(firstLine(planner[0]!.prompt)).toBe('规划（第1次）')
    expect(planner[0]!.label).toBe('规划（第1次）')
    const workers = calls.filter(call => roleOf(call.label) === 'worker')
    expect(workers.map(call => firstLine(call.prompt))).toEqual(['执行 · Task a', '执行 · Task b'])
    const verifiers = calls.filter(call => roleOf(call.label) === 'verifier')
    expect(verifiers.map(call => firstLine(call.prompt))).toEqual(['检查 · Task a', '检查 · Task b'])
    for (const call of calls) expect(firstLine(call.prompt)).not.toMatch(/^(You are the|You write)/)
  })

  it('uses the English copy when the naming language is en', async () => {
    const { calls } = await runWorkflowScript(WORKFLOW_SCRIPT, {
      objective: 'Ship it',
      maxConcurrency: 1,
      maxRetries: 0,
      maxTasks: 6,
      naming: { language: 'en' },
    }, scriptedAgent('en'))
    const planner = calls.filter(call => roleOf(call.label, 'en') === 'planner')
    expect(firstLine(planner[0]!.prompt)).toBe('Plan (call 1)')
    expect(planner[0]!.label).toBe('Plan (call 1)')
    const verifiers = calls.filter(call => roleOf(call.label, 'en') === 'verifier')
    expect(verifiers.map(call => firstLine(call.prompt))).toEqual(['Check · Task a', 'Check · Task b'])
  })
})
