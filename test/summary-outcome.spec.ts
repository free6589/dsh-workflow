import { describe, expect, it } from 'vitest'
import { createSession } from './session-fixture.js'
import type { Session as SessionType } from '@deepseek-ai/dsh-session'
import { resolveConfig } from '../src/config.js'
import { parseMemberLabel } from '../src/naming.js'
import {
  PROGRESS_AGENT_END,
  PROGRESS_AGENT_START,
  PROGRESS_RUN_END,
  PROGRESS_RUN_START,
  PROGRESS_SUMMARY_FINAL,
  PROGRESS_SUMMARY_REJECTED,
  PROGRESS_SUMMARY_REJECTED_REASON_CHARS,
  createWorkflowProgressRecorder,
} from '../src/records.js'
import { deriveProgressFlow, foldProgressRuns } from '../src/progress-tab.js'
import type { ProgressEventRecord } from '../src/progress-tab.js'
import { assertWorkflowReport, shippedSummaryDraft, summaryGateOutcome } from '../src/report.js'
import { buildWorkflowRequest } from '../src/script.js'
import { teamWorkflowEngine } from '../src/team-engine.js'
import type { NormalizedTask, WorkflowReport } from '../src/types.js'
import { createEngineHarness, type ChildAnswer, type ChildCall } from './engine-harness.js'
import { execution, task, verification } from './fixtures.js'
import { settledWithin, taskFromPrompt } from './helpers.js'


const OBJECTIVE = 'Ship the verified result'
const SETTLE_BUDGET_MS = 15_000

function config(overrides: Record<string, unknown> = {}): ReturnType<typeof resolveConfig> {
  return resolveConfig({ maxConcurrency: 1, maxTasks: 4, childTimeoutMs: 7_200_000, ...overrides })
}

function roleOfCall(call: { prompt: string }): string {
  const head = call.prompt.split('\n')[0]!.trim()
  return parseMemberLabel(head, 'zh')?.role
    ?? parseMemberLabel(head.split('·')[0]!.trim(), 'zh')?.role
    ?? ''
}

interface RealRun {
  report: WorkflowReport
  children: ChildCall[]
}

async function runReal(
  answer: (call: ChildCall) => ChildAnswer,
  cfg: ReturnType<typeof resolveConfig>,
  options: { tasks?: NormalizedTask[] } = {},
): Promise<RealRun> {
  const harness = createEngineHarness(async call => answer(call))
  try {
    const payload = buildWorkflowRequest(OBJECTIVE, options.tasks, cfg, 'zh')
    const engine = teamWorkflowEngine(harness.ctx as never, { warn() {} })
    const run = engine.start({
      script: payload.script,
      meta: { name: '任务团队', description: 'summary outcome run' },
      args: payload.args,
      parent: { session: { header: {}, id: 'summary-outcome-parent' } } as never,
      maxTotalAgents: payload.maxTotalAgents,
    })
    const result = await settledWithin(run.result, SETTLE_BUDGET_MS, 'the summary outcome twin run')
    await run.dispose()
    return { report: assertWorkflowReport(result.value, OBJECTIVE, cfg), children: harness.children }
  } finally {
    await harness.dispose()
  }
}

const CITED_ABSENT = '结果已核验，详见 `out/never-produced.bin`。'

describe('the script records the gate outcome, not only the passing one', () => {
  it('records every rejected draft in the layered policy together with the last reason', async () => {
    const run = await runReal(call => {
      if (roleOfCall(call) === 'synthesizer') return { structured: { summary: CITED_ABSENT } }
      if (roleOfCall(call) === 'worker') return { structured: execution('did the work') }
      return { structured: verification(taskFromPrompt(call.prompt)) }
    }, config({ synthesis: 'layered', roles: { synthesizer: [{ model: 'writer' }] } }), { tasks: [task('a')] })

    expect(run.report.synthesis.summary ?? '').toContain('任务 a')
    const review = run.report.synthesis.review ?? ''
    expect(review.startsWith('check=fail verify=pass drafts=3 reason=')).toBe(true)
    expect(review).not.toContain('\n')
    expect(review.length).toBeLessThanOrEqual('check=fail verify=pass drafts=3 reason='.length + 300)
    expect(review).toContain('never-produced.bin')
    expect(summaryGateOutcome(review)).toEqual({
      kind: 'rejected',
      drafts: 3,
      stage: 'check',
      reason: expect.stringContaining('never-produced.bin'),
    })
    expect(shippedSummaryDraft(review)).toBeUndefined()
    expect(run.report.synthesis.error ?? '').toContain('polish rejected by the summary gate')
  })

  it('records the same outcome in the plain model policy, which used to record nothing', async () => {
    const run = await runReal(call => {
      if (roleOfCall(call) === 'synthesizer') return { structured: { summary: CITED_ABSENT } }
      if (roleOfCall(call) === 'worker') return { structured: execution('did the work') }
      return { structured: verification(taskFromPrompt(call.prompt)) }
    }, config({ synthesis: 'model', roles: { synthesizer: [{ model: 'writer' }] } }), { tasks: [task('a')] })

    expect(run.report.synthesis.summary).toBeUndefined()
    const review = run.report.synthesis.review ?? ''
    expect(review.startsWith('check=fail verify=pass drafts=3 reason=')).toBe(true)
    expect(summaryGateOutcome(review)).toMatchObject({ kind: 'rejected', drafts: 3, stage: 'check' })
    expect(run.report.synthesis.error ?? '').toContain('no narrative is shipped')
  })

  it('keeps the shipped marker byte-identical in the plain model policy', async () => {
    const summary = 'One task was verified with file evidence; nothing is outstanding.'
    const run = await runReal(call => {
      if (roleOfCall(call) === 'synthesizer') return { structured: { summary } }
      if (roleOfCall(call) === 'worker') return { structured: execution('did the work') }
      return { structured: verification(taskFromPrompt(call.prompt)) }
    }, config({ synthesis: 'model', roles: { synthesizer: [{ model: 'writer' }] } }), { tasks: [task('a')] })

    expect(run.report.synthesis.review).toBe('check=pass verify=pass drafts=1')
  })

  it('writes no marker at all when no draft was ever produced', async () => {
    const run = await runReal(call => {
      if (roleOfCall(call) === 'synthesizer') return { structured: {} }
      if (roleOfCall(call) === 'worker') return { structured: execution('did the work') }
      return { structured: verification(taskFromPrompt(call.prompt)) }
    }, config({ synthesis: 'layered', roles: { synthesizer: [{ model: 'writer' }] } }), { tasks: [task('a')] })

    expect(run.report.synthesis.review).toBeUndefined()
    expect(run.report.synthesis.summary ?? '').toContain('任务 a')
  })
})

describe('summaryGateOutcome: the two outcomes one marker string can state', () => {
  it('reads the shipped form unchanged', () => {
    expect(summaryGateOutcome('check=pass verify=pass drafts=1')).toEqual({ kind: 'shipped', draft: 1 })
    expect(summaryGateOutcome('check=pass verify=pass drafts=12')).toEqual({ kind: 'shipped', draft: 12 })
    expect(summaryGateOutcome('check=pass verify=pass drafts=0')).toBeUndefined()
  })

  it('reads both rejected forms with their stage and reason', () => {
    expect(summaryGateOutcome('check=fail verify=pass drafts=3 reason=cites "x", which the report lacks'))
      .toEqual({ kind: 'rejected', drafts: 3, stage: 'check', reason: 'cites "x", which the report lacks' })
    expect(summaryGateOutcome('check=pass verify=fail drafts=2 reason=the answer omits incomplete task b'))
      .toEqual({ kind: 'rejected', drafts: 2, stage: 'verify', reason: 'the answer omits incomplete task b' })
  })

  it('is not confused by a reason that quotes the marker vocabulary', () => {
    const review = 'check=fail verify=pass drafts=3 reason=the draft repeated drafts=9 reason=nonsense'
    expect(summaryGateOutcome(review)).toEqual({
      kind: 'rejected',
      drafts: 3,
      stage: 'check',
      reason: 'the draft repeated drafts=9 reason=nonsense',
    })
  })

  it('refuses a marker that states no usable outcome', () => {
    expect(summaryGateOutcome('check=fail verify=pass drafts=3')).toBeUndefined()
    expect(summaryGateOutcome('check=fail verify=pass drafts=3 reason=   ')).toBeUndefined()
    expect(summaryGateOutcome('check=fail verify=pass reason=something')).toBeUndefined()
    expect(summaryGateOutcome('check=fail verify=pass drafts=0 reason=something')).toBeUndefined()
    expect(summaryGateOutcome('check=fail verify=fail drafts=2 reason=twice')).toBeUndefined()
    expect(summaryGateOutcome('drafts=3 reason=something')).toBeUndefined()
    expect(summaryGateOutcome('check=maybe verify=pass drafts=3 reason=something')).toBeUndefined()
    expect(summaryGateOutcome(undefined)).toBeUndefined()
    expect(summaryGateOutcome(42)).toBeUndefined()
  })

})

describe('the recorder publishes a rejected outcome as its own fact', () => {
  function writesOf(session: SessionType): { type: string, data: Record<string, unknown> }[] {
    return session.ownEvents()
      .map(event => ({ type: event.type, data: event.data as Record<string, unknown> }))
      .filter(write => write.type.startsWith('plugin:dsh-workflow/progress/'))
  }

  let sessionSeq = 0
  const freshSession = (): SessionType => {
    sessionSeq += 1
    return createSession(`sess-summary-rec-${sessionSeq}` as never)
  }

  const loggerWith = (warnings: string[]): { warn: (message: string) => void } => ({
    warn: (message: string) => { warnings.push(message) },
  })

  it('writes the run, the count, the stage and the reason — and nothing else', () => {
    const target = freshSession()
    const recorder = createWorkflowProgressRecorder(target, loggerWith([]))
    recorder.runStart({ id: 'run-1', meta: { name: '任务团队' } })
    recorder.summaryRejected('run-1', { drafts: 3, stage: 'check', reason: 'cites "x"' })
    recorder.runEnd('run-1', 'completed')
    expect(writesOf(target)).toEqual([
      { type: PROGRESS_RUN_START, data: { runId: 'run-1', name: '任务团队' } },
      { type: PROGRESS_SUMMARY_REJECTED, data: { runId: 'run-1', drafts: 3, stage: 'check', reason: 'cites "x"' } },
      { type: PROGRESS_RUN_END, data: { runId: 'run-1', stopReason: 'completed' } },
    ])
    expect(PROGRESS_SUMMARY_REJECTED).toBe('plugin:dsh-workflow/progress/summary-rejected')
    expect(PROGRESS_SUMMARY_REJECTED).not.toBe(PROGRESS_SUMMARY_FINAL)
  })

  it('drops every payload that is not a rejection it can explain', () => {
    const target = freshSession()
    const recorder = createWorkflowProgressRecorder(target, loggerWith([]))
    recorder.runStart({ id: 'run-1', meta: { name: '任务团队' } })
    recorder.summaryRejected('not-ours', { drafts: 3, stage: 'check', reason: 'x' })
    recorder.summaryRejected('run-1', { drafts: 0, stage: 'check', reason: 'x' })
    recorder.summaryRejected('run-1', { drafts: Number.NaN, stage: 'check', reason: 'x' })
    recorder.summaryRejected('run-1', { drafts: 2, stage: 'review' as never, reason: 'x' })
    recorder.summaryRejected('run-1', { drafts: 2, stage: 'check', reason: '   ' })
    recorder.summaryRejected('run-1', { drafts: 2, stage: 'check', reason: 7 as never })
    recorder.runEnd('run-1', 'completed')
    expect(writesOf(target).map(write => write.type)).toEqual([PROGRESS_RUN_START, PROGRESS_RUN_END])
  })

  it('bounds the reason it writes', () => {
    const target = freshSession()
    const recorder = createWorkflowProgressRecorder(target, loggerWith([]))
    recorder.runStart({ id: 'run-1', meta: { name: '任务团队' } })
    recorder.summaryRejected('run-1', { drafts: 2, stage: 'verify', reason: 'x'.repeat(500) })
    const write = writesOf(target).find(candidate => candidate.type === PROGRESS_SUMMARY_REJECTED)
    expect(write).toBeDefined()
    expect((write!.data['reason'] as string).length).toBe(PROGRESS_SUMMARY_REJECTED_REASON_CHARS)
  })

  it('drops the run when the session refuses the append, like the sibling recorders', () => {
    const target = freshSession()
    let records = 0
    const entryOf = (target as unknown as { publicationEntry(): unknown }).publicationEntry.bind(target)
    ;(target as unknown as { publicationEntry(): unknown }).publicationEntry = (() => {
      records += 1
      if (records > 2) throw new Error('session is closed')
      return entryOf()
    })
    const warnings: string[] = []
    const recorder = createWorkflowProgressRecorder(target, loggerWith(warnings))
    recorder.runStart({ id: 'run-1', meta: { name: '任务团队' } })
    recorder.summaryRejected('run-1', { drafts: 2, stage: 'check', reason: 'x' })
    recorder.summaryRejected('run-1', { drafts: 2, stage: 'check', reason: 'again' })
    expect(writesOf(target)).toHaveLength(1)
    expect(warnings.length).toBeGreaterThan(0)
  })
})

function rec(type: string, data: Record<string, unknown>, seq: number, time?: number): ProgressEventRecord {
  return { type, data, seq, ...time === undefined ? {} : { time } }
}

describe('the fold and the flow read the rejected outcome', () => {
  const rejectedStream = (payload: Record<string, unknown>, seq = 6): ProgressEventRecord[] => [
    rec(PROGRESS_RUN_START, { runId: 'r', name: '任务团队' }, 1, 1_000),
    rec(PROGRESS_AGENT_START, { runId: 'r', seq: 1, label: '汇总·第1稿', phase: '汇总', childId: 'c1' }, 2),
    rec(PROGRESS_AGENT_END, { runId: 'r', seq: 1, outcome: 'completed' }, 3),
    rec(PROGRESS_SUMMARY_REJECTED, { runId: 'r', ...payload }, seq),
    rec(PROGRESS_RUN_END, { runId: 'r', stopReason: 'completed' }, seq + 1),
  ]

  it('carries the verdict onto the run and into the story', () => {
    const [run] = foldProgressRuns(rejectedStream({ drafts: 3, stage: 'check', reason: 'cites "x"' }))
    expect(run!.summaryRejected).toEqual({ drafts: 3, stage: 'check', reason: 'cites "x"' })
    expect(run!.summaryFinalDraft).toBeUndefined()
    expect(run!.members.map((row) => row.label)).toEqual(['汇总·第1稿'])
    const flow = deriveProgressFlow(run!)
    expect(flow.final).toBeUndefined()
    const summary = flow.nodes.filter((node) => node.kind === 'summarize')
    expect(summary).toHaveLength(1)
    expect(summary[0]!.state).toBe('failed')
    expect(summary[0]!.rejected).toEqual({ drafts: 3, stage: 'check', reason: 'cites "x"' })
    expect(flow.nodes.filter((node) => node.rejected !== undefined)).toHaveLength(1)
  })

  it('takes the first valid claim and refuses half-facts', () => {
    const [first] = foldProgressRuns(rejectedStream({ drafts: 2, stage: 'verify', reason: 'the answer omits b' }, 4))
    expect(first!.summaryRejected).toEqual({ drafts: 2, stage: 'verify', reason: 'the answer omits b' })

    for (const payload of [
      { drafts: 0, stage: 'check', reason: 'x' },
      { drafts: 2, stage: 'review', reason: 'x' },
      { drafts: 2, stage: 'check', reason: '  ' },
      { drafts: 2, stage: 'check' },
    ]) {
      const [run] = foldProgressRuns(rejectedStream(payload))
      expect(run!.summaryRejected, JSON.stringify(payload)).toBeUndefined()
      const flow = deriveProgressFlow(run!)
      expect(flow.nodes.some((node) => node.rejected !== undefined), JSON.stringify(payload)).toBe(false)
      expect(flow.nodes.filter((node) => node.kind === 'summarize').map((node) => node.state)).toEqual(['done'])
    }
  })

  it('prefers a shipped draft when a stream somehow carries both facts', () => {
    const [run] = foldProgressRuns([
      ...rejectedStream({ drafts: 3, stage: 'check', reason: 'cites "x"' }, 6),
      rec(PROGRESS_SUMMARY_FINAL, { runId: 'r', draft: 1 }, 8),
    ])
    const flow = deriveProgressFlow(run!)
    expect(flow.final).toMatchObject({ draft: 1 })
    expect(flow.nodes.some((node) => node.rejected !== undefined)).toBe(false)
    expect(flow.nodes.filter((node) => node.kind === 'summarize').map((node) => node.state)).toEqual(['done'])
  })

  it('leaves a run with neither fact saying nothing at all', () => {
    const [run] = foldProgressRuns([
      rec(PROGRESS_RUN_START, { runId: 'r', name: '任务团队' }, 1, 1_000),
      rec(PROGRESS_AGENT_START, { runId: 'r', seq: 1, label: '汇总·第1稿', phase: '汇总', childId: 'c1' }, 2),
    ])
    expect(run!.summaryRejected).toBeUndefined()
    const flow = deriveProgressFlow(run!)
    expect(flow.final).toBeUndefined()
    expect(flow.nodes.some((node) => node.rejected !== undefined)).toBe(false)
  })
})
