import { describe, expect, it } from 'vitest'
import { resolveConfig } from '../src/config.js'
import { apply } from '../src/index.js'
import { assertWorkflowReport, failureReport, renderReport } from '../src/report.js'
import { maxTotalAgentsFor, routeBudgetFor } from '../src/script.js'
import { renderAuditTrail } from '../src/report-audit.js'
import { RECEIPT_COPY, REPORT_COPY, resolveReportLang } from '../src/report-copy.js'
import type { WorkflowReport } from '../src/types.js'

const OBJECTIVE = '把这一批接口的失败原因归类，并给出可执行的修复顺序'
const CONFIG = resolveConfig({
  maxConcurrency: 3,
  maxTasks: 8,
  timeoutMs: 900_000,
  childTimeoutMs: 120_000,
  roles: {
    planner: [{ model: 'p1' }],
    worker: [{ model: 'w1' }],
    verifier: [{ model: 'v1' }],
    supervisor: [{ model: 's1' }],
    synthesizer: [{ model: 'y1' }],
  },
})


function verifiedTask(id: string, criterion: string, summary: string): WorkflowReport['tasks'][number] {
  return {
    id,
    title: `任务 ${id}`,
    objective: `做 ${id}`,
    expectedOutput: `产出 ${id}`,
    acceptanceCriteria: [criterion],
    context: '共享工作目录',
    constraints: ['只改这一批'],
    writesPaths: ['src/a.ts'],
    status: 'verified',
    attempts: [{
      attempt: 1,
      execution: {
        summary,
        status: 'completed',
        deliverables: [{ description: '报告', locator: 'file:///tmp/out.md' }],
        evidence: [{ claim: '改了 a.ts', source: 'src/a.ts' }],
        testsRun: [{ command: 'npm test -- a', status: 'passed', detail: 'ok' }],
        filesChanged: ['src/a.ts'],
        uncertainties: [],
      },
      verification: {
        verdict: 'pass',
        confidence: 'high',
        criteria: [{ criterion, met: true, evidence: `已核对 ${criterion}` }],
        checkedEvidence: [{ kind: 'file', locator: 'file:///tmp/out.md', finding: '看到结果' }],
        commandsRun: [{ command: 'npm test -- a', status: 'passed', detail: 'ok' }],
        issues: [],
      },
      passed: true,
      error: '',
    }],
    error: '',
  }
}

function failedTask(id: string, criterion: string, reason: string): WorkflowReport['tasks'][number] {
  const base = verifiedTask(id, criterion, '')
  return {
    ...base,
    status: 'failed',
    attempts: [{
      ...base.attempts[0]!,
      passed: false,
      error: reason,
      failure: { class: 'server-error', reason, category: 'infrastructure' },
    }],
    error: reason,
  }
}

function richReport(): WorkflowReport {
  const rows = [verifiedTask('a', 'a 能用', '改好了 a'), failedTask('b', 'b 能用', '连续三次 503')]
  const planRows = rows.map(({ status: _status, attempts: _attempts, error: _error, ...planned }) => planned)
  const candidate = {
    schemaVersion: 'dsh-workflow/v1',
    status: 'partial',
    objective: OBJECTIVE,
    plan: {
      source: 'planner',
      tasks: planRows,
      waves: [['a'], ['b']],
      version: 2,
      replans: [{ version: 2, wave: 1, decision: 'applied', reason: '并入一条新要求', addedTaskIds: ['b'], updatedTaskIds: [], removedTaskIds: [], reordered: true }],
    },
    tasks: rows,
    confirmed: [{ taskId: 'a', criterion: 'a 能用', evidence: '已核对 a 能用' }],
    incomplete: [{ taskId: 'b', reason: '连续三次 503', category: 'infrastructure' }],
    uncertainties: [{ taskId: 'a', text: '只在一台机器上测过' }],
    errors: [{ phase: 'Worker', message: 'route 1 exhausted', category: 'infrastructure' }],
    routes: [{
      role: 'worker',
      chainIndex: 0,
      route: 'bifrost/w1',
      attempt: 1,
      outcome: 'failed',
      failureClass: 'server-error',
      reason: '503',
      queuedMs: 12,
    }],
    deadRoutes: [{ route: 'bifrost/w1', class: 'server-error', streak: 2 }],
    routing: {
      planner: ['bifrost/p1'],
      worker: ['bifrost/w1'],
      verifier: ['bifrost/v1'],
      supervisor: ['bifrost/s1'],
      synthesizer: ['bifrost/y1'],
    },
    synthesis: {
      mode: 'deterministic',
      summary: '鉴权先修，再修重试。',
      review: 'check=pass verify=pass drafts=2',
    },
    limits: {
      maxConcurrency: 3,
      maxRetries: 1,
      maxTasks: 8,
      maxTotalAgents: maxTotalAgentsFor(2, 1, routeBudgetFor(CONFIG)),
      timeoutMs: 900_000,
      childTimeoutMs: 120_000,
    },
    stop: { cause: 'deadline' },
    guard: { findings: 1, terminated: 1, by: 'deadline' },
  }
  return assertWorkflowReport(candidate, OBJECTIVE, CONFIG)
}


describe('the report language: English stays the default and stays byte-identical', () => {
  const report = richReport()

  it('writes exactly the English literals carry-over parses', () => {
    const text = renderReport(report, { showDiagnostics: true })
    expect(text.startsWith('DSH Workflow: PARTIAL\n')).toBe(true)
    expect(text).toContain(`Objective: ${OBJECTIVE}`)
    expect(text).toContain('Confirmed evidence:')
    expect(text).toContain('- a: a 能用 → 已核对 a 能用')
    expect(text).toContain('Incomplete:')
    expect(text).toContain('Uncertainties:')
    expect(text).toContain('Final answer:')
    expect(text).toMatch(/^- b: failed \(1 attempt\) — 任务 b$/m)
    expect(text).toMatch(/^ {2}incomplete \(infrastructure\): 连续三次 503$/m)
  })

  it('treats `lang: en` and an omitted `lang` as the same text', () => {
    expect(renderReport(report)).toBe(renderReport(report, { lang: 'en' }))
    expect(renderReport(report, { auditTrail: true })).toBe(renderReport(report, { lang: 'en', auditTrail: true }))
  })

  it('indents the audit task body one level in both languages', () => {
    const en = renderAuditTrail(report)
    const zh = renderAuditTrail(report, 'zh')
    expect(en).toContain('  Task objective: 做 a')
    expect(en).not.toContain('    Task objective:')
    expect(zh).toContain('  任务目标：做 a')
    expect(zh).not.toContain('    任务目标：')
  })

  it('keeps the audit trail English by default, with its closing note', () => {
    const trail = renderAuditTrail(report)
    expect(trail.startsWith('Technical audit trail')).toBe(true)
    expect(trail.endsWith('Audit trail complete.')).toBe(true)
    expect(trail).toContain('Status: PARTIAL')
    expect(trail).toContain('Plan: source=planner; tasks=2; waves=2; version=2')
    expect(trail).toContain('Attempt 1 — passed')
    expect(trail).toContain('Verification: pass — confidence high')
    expect(trail).toContain('reordered: yes')
    expect(renderAuditTrail(report)).toBe(renderAuditTrail(report, 'en'))
  })

  it('keeps the diagnostics ledger and its truncation marker English', () => {
    const text = renderReport(report, { showDiagnostics: true })
    for (const heading of [
      'Model routes:',
      'Deadline: 900000 ms per run (enforced by the plugin)',
      'Child budget: 120000 ms per call (the run stops waiting on one call after this long)',
      'Route switches:',
      'Dead routes (two consecutive transport failures; live routes are tried first):',
      'Errors:',
    ]) {
      expect(text).toContain(heading)
    }
    expect(text).not.toContain('… +')
  })
})


describe('the report language: Chinese is Chinese scaffolding over verbatim data', () => {
  const report = richReport()
  const zh = renderReport(report, { lang: 'zh', showDiagnostics: true })
  const zhTrail = renderAuditTrail(report, 'zh')

  it('translates every field label and every status word', () => {
    expect(zh.startsWith('workflow 工作流：部分完成\n')).toBe(true)
    expect(zh).toContain(`目标：${OBJECTIVE}`)
    expect(zh).toContain('计划：规划出来的；共 2 个任务；1 个已验证')
    expect(zh).toContain('已确认的证据：')
    expect(zh).toContain('未完成：')
    expect(zh).toContain('不确定的：')
    expect(zh).toContain('最终答案：')
    expect(zh).toContain('失败：1 个基础设施')
    expect(zh).toContain('第 1/2 波：')
    expect(zh).toContain('- b：未通过（第 1 遍）— 任务 b')
    expect(zh).toContain('  未完成（基础设施）：连续三次 503')
  })

  it('leaves no English scaffolding behind', () => {
    for (const english of [
      'DSH Workflow:',
      'Objective:',
      'Confirmed evidence:',
      'Incomplete:',
      'Uncertainties:',
      'Final answer:',
      'Model routes:',
      'Errors:',
      'Deadline:',
    ]) {
      expect(zh, english).not.toContain(english)
    }
    for (const english of ['Technical audit trail', 'Status:', 'Attempt 1', 'Audit trail complete.']) {
      expect(zhTrail, english).not.toContain(english)
    }
  })

  it('keeps record values verbatim in Chinese', () => {
    expect(zh).toContain('bifrost/w1')
    expect(zh).toContain('已核对 a 能用')
    expect(zhTrail).toContain('file:///tmp/out.md')
    expect(zh).toContain('check=pass verify=pass drafts=2')
    expect(zh).toContain('bifrost/p1')
    expect(zhTrail).toContain('bifrost/w1')
    expect(zhTrail).toContain('npm test -- a')
  })

  it('translates the stop sentence and the guard line with the rest', () => {
    expect(zh).toMatch(/^停下：/m)
    expect(zh).toMatch(/^守卫：1 条发现，终止了 1 个子代理；本轮由时限取消。$/m)
  })

  it('keeps the audit trail\'s inline field keys machine-form in Chinese', () => {
    expect(renderAuditTrail(report, 'zh')).toContain('计划：source=planner; tasks=2; waves=2; version=2')
    expect(renderAuditTrail(report, 'zh')).toContain('criteria: a 能用')
    expect(renderAuditTrail(report, 'zh')).toContain('writes paths=src/a.ts')
    expect(renderAuditTrail(report, 'zh')).toContain('maxConcurrency=3')
    expect(renderAuditTrail(report, 'zh')).toContain('planner=bifrost/p1')
  })

  it('renders the audit trail in Chinese, closing note included', () => {
    expect(zhTrail.startsWith('技术审计记录')).toBe(true)
    expect(zhTrail.endsWith('审计记录完整。')).toBe(true)
    expect(zhTrail).toContain('状态：部分完成')
    expect(zhTrail).toContain('目标（全文）：')
    expect(zhTrail).toContain('计划拆分（2）：')
    expect(zhTrail).toContain('上限：')
    expect(zhTrail).toContain('停下原因：到时')
    expect(zhTrail).toContain('守卫结论：1 条发现，1 个子代理被终止')
    expect(zhTrail).toContain('任务（2）：')
    expect(zhTrail).toContain('第 1 遍 — 通过')
  })

  it('says the same things in both languages: one report, two renderings', () => {
    expect(zh.split('\n')).toHaveLength(renderReport(report, { showDiagnostics: true }).split('\n').length)
    expect(zhTrail.split('\n')).toHaveLength(renderAuditTrail(report).split('\n').length)
    for (const text of [zh, zhTrail]) {
      expect(text).toContain('a')
      expect(text).toContain('b')
      expect(text).toContain('bifrost/w1')
    }
  })

  it('keeps the truncation markers in the renderer language', () => {
    const huge: WorkflowReport = {
      ...report,
      synthesis: { ...report.synthesis, summary: '答'.repeat(2_000) },
      confirmed: Array.from({ length: 12 }, (_, index) => ({
        taskId: 'a',
        criterion: `criterion ${index} ${'c'.repeat(200)}`,
        evidence: 'x'.repeat(400),
      })),
    }
    expect(renderReport(huge, { lang: 'zh' })).toContain('[输出被截断；完整内容见结构化结果]')
    expect(renderReport(huge, { lang: 'en' })).toContain('[output truncated; see the canonical structured result for full details]')
  })
})


describe('the report language: a failure report is translated the same way', () => {
  const failed = failureReport(OBJECTIVE, CONFIG, 'Timeout', 'the deadline fired')

  it('renders the failure in both languages', () => {
    expect(renderReport(failed, { lang: 'en' })).toContain('DSH Workflow: FAILED')
    expect(renderReport(failed, { lang: 'zh' })).toContain('workflow 工作流：未通过')
    expect(renderReport(failed, { lang: 'zh' })).toContain('未完成：')
    expect(renderReport(failed, { lang: 'zh' })).toContain('the deadline fired')
  })
})


describe('the copy tables: both languages answer every key', () => {
  it('defines the same keys in both tables', () => {
    const enKeys = Object.keys(REPORT_COPY.en).sort()
    const zhKeys = Object.keys(REPORT_COPY.zh).sort()
    expect(zhKeys).toEqual(enKeys)
    const enAudit = Object.keys(REPORT_COPY.en.audit).sort()
    const zhAudit = Object.keys(REPORT_COPY.zh.audit).sort()
    expect(zhAudit).toEqual(enAudit)
    expect(Object.keys(RECEIPT_COPY.zh).sort()).toEqual(Object.keys(RECEIPT_COPY.en).sort())
  })

  it('resolves an untrusted language tag to one of the two, defaulting to Chinese', () => {
    expect(resolveReportLang('en')).toBe('en')
    expect(resolveReportLang('zh')).toBe('zh')
    expect(resolveReportLang(undefined)).toBe('zh')
    expect(resolveReportLang('fr')).toBe('zh')
    expect(resolveReportLang(42)).toBe('zh')
  })
})


interface ExecutableTool {
  name: string
  output: { render(args: unknown, value: unknown): { type: string; text: string }[] }
}

function hostWith(preference: string | undefined): ExecutableTool[] {
  const tools: ExecutableTool[] = []
  const settings = {
    describe: () => (preference === undefined ? [] : [{ ns: 'locale', value: { preference } }]),
  }
  const shim = {
    on: () => () => {},
    effect: (installer: () => () => void) => installer(),
    logger: () => ({ warn: () => {}, info: () => {}, debug: () => {} }),
    tools: { register: (tool: unknown) => { tools.push(tool as never); return () => {} } },
    systemPrompt: { section: () => () => {}, getSectionOrder: () => 2600 },
    workflowEngine: { start: async () => { throw new Error('not used') } },
    get: (name: string) => (name === 'settings' ? settings : undefined),
  }
  apply(shim as never, {})
  return tools
}

function renderSettled(tool: ExecutableTool, report: WorkflowReport): string {
  return tool.output.render({}, {
    runId: 'wfg-i18n',
    status: report.status,
    startedAt: '2026-12-03T00:00:00.000Z',
    elapsedMs: 1_500,
    objective: OBJECTIVE,
    report,
  }).map(block => block.text).join('\n')
}

describe('the tool surface: the receipt and the report follow the interface language', () => {
  const report = richReport()

  it('renders English for an English interface', () => {
    const [, status] = hostWith('en') as [ExecutableTool, ExecutableTool]
    const text = renderSettled(status, report)
    expect(text).toContain('Workflow run wfg-i18n (partial, 1s):')
    expect(text).toContain('DSH Workflow: PARTIAL')
    expect(text).not.toContain('workflow 工作流')
  })

  it('renders Chinese for a Chinese interface, receipt included', () => {
    const [, status] = hostWith('zh') as [ExecutableTool, ExecutableTool]
    const text = renderSettled(status, report)
    expect(text).toContain('工作流 wfg-i18n（部分完成，用时 1s）：')
    expect(text).toContain('workflow 工作流：部分完成')
    expect(text).not.toContain('Workflow run')
    expect(text).not.toContain('DSH Workflow:')
  })

  it('falls back to Chinese when the host exposes no locale preference', () => {
    const [, status] = hostWith(undefined) as [ExecutableTool, ExecutableTool]
    const text = renderSettled(status, report)
    expect(text).toContain('工作流 wfg-i18n')
  })

  it('translates the running receipt and the no-report receipt', () => {
    const [main, status] = hostWith('zh') as [ExecutableTool, ExecutableTool]
    const running = main.output.render({}, {
      runId: 'wfg-i18n',
      status: 'running',
      startedAt: '2026-12-03T00:00:00.000Z',
      elapsedMs: 2_000,
      objective: OBJECTIVE,
    })[0]!.text
    expect(running).toContain('还在跑')
    expect(running).toContain('dsh_workflow_status')
    expect(running).toContain('run_id=wfg-i18n')
    expect(running).not.toContain('still running')

    const empty = status.output.render({}, [])[0]!.text
    expect(empty).toContain('没有保留任何工作流')
  })

  it('keeps the English receipts exactly as they shipped', () => {
    const [main] = hostWith('en') as [ExecutableTool, ExecutableTool]
    const running = main.output.render({}, {
      runId: 'wfg-i18n',
      status: 'running',
      startedAt: '2026-12-03T00:00:00.000Z',
      elapsedMs: 2_000,
      objective: OBJECTIVE,
    })[0]!.text
    expect(running).toBe(
      'Workflow run wfg-i18n is still running (2s). Check its result with dsh_workflow_status using run_id=wfg-i18n.',
    )
  })
})