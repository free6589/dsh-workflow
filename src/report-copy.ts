
import { countOf } from './plural.js'
import type { FailureCategory, FailureClass, FinalStatus, PlanReport, StopCause } from './types.js'

export type ReportLang = 'zh' | 'en'

export const REPORT_LANGUAGES: readonly ReportLang[] = ['zh', 'en']

export function resolveReportLang(value: unknown): ReportLang {
  return value === 'en' ? 'en' : 'zh'
}

type TaskStatus = 'verified' | 'failed' | 'blocked'

export interface ReportCopy {

  header(status: FinalStatus): string
  objective(text: string): string
  plan(source: PlanReport['source'], tasks: number, verified: number): string
  waveReason(reason: string): string
  failures(entries: string): string
  failureEntry(count: number, category: FailureCategory): string
  planFailure(klass: FailureClass, category?: FailureCategory): string
  wave(at: number, total: number): string
  taskRow(id: string, status: TaskStatus, attempts: number, title: string): string
  incompleteRow(category: FailureCategory | undefined, reason: string): string
  failureReasonMissing: string
  summaryEmpty: string
  confirmedHeading: string
  confirmedRow(taskId: string, criterion: string, evidence: string): string
  incompleteHeading: string
  incompleteItem(taskId: string, category: FailureCategory | undefined, reason: string): string
  finalAnswerHeading: string
  summaryReview(review: string, suffix: string): string
  summaryShipped(draft: number): string
  summaryRejected(drafts: number, stage: string, reason: string): string
  synthesisUnavailable(error: string): string
  modelRoutes(entries: string): string
  deadline(ms: number): string
  childBudget(ms: number): string
  routeSwitchesHeading: string
  routeSwitchRow(role: string, attempt: number, route: string, klass: string, reason: string): string
  deadRoutesHeading: string
  deadRouteRow(route: string, klass: string, streak: number): string
  overflowLocalHeading: string
  overflowHintHeading: string
  overflowRow(role: string, attempt: number, route: string, kind: 'full' | 'busy', skipped: string, waited: string): string
  errorsHeading: string
  errorRow(phase: string, category: FailureCategory | undefined, message: string): string
  uncertaintiesHeading: string
  uncertaintyRow(taskId: string, text: string): string
  stop(narration: string): string
  moreRows(count: number): string
  truncated: string
  inherit: string
  statusWord(status: FinalStatus): string
  taskStatusWord(status: TaskStatus): string
  planSourceWord(source: PlanReport['source']): string
  categoryWord(category: FailureCategory): string
  failureClassWord(klass: FailureClass): string
  stopCauseWord(cause: StopCause): string


  audit: {
    title: string
    status(text: string): string
    objectiveFull(text: string): string
    schema(text: string): string
    plan(text: string): string
    planFailure(klass: string, category: string, reason: string): string
    planSplits(count: number): string
    planWaves: string
    planReplans: string
    limits(text: string): string
    chains(text: string): string
    calls(count: number): string
    synthesis(text: string): string
    stopCause(cause: string): string
    guardSettlement(findings: number, terminated: number): string
    guardianFindings: string
    guardianFindingRow(seq: number, label: string, signal: string, action: string, atMs: number, reason: string): string
    tasks(count: number): string
    deadRoutes: string
    confirmed: string
    incomplete: string
    errors: string
    uncertainties: string
    complete: string
    truncatedAt(max: number): string
    attempt(number: number): string
    execution(status: string, summary: string): string
    verification(verdict: string, confidence: string): string
    failure(klass: string, category: string, reason: string): string
    attemptError(detail: string): string
    task(id: string, title: string, status: string): string
    taskObjective(text: string): string
    expectedOutput(text: string): string
    acceptance(count: number, text: string): string
    context(text: string): string
    constraints(text: string): string
    writesPaths(value: string): string
    writesPathsUnlisted: string
    writesPathsNone: string
    originGoal(text: string): string
    taskError(text: string): string
    planTask(id: string, title: string, objective: string, expected: string): string
    wave(value: number): string
    dependsOn(text: string): string
    originGoalInline(text: string): string
    replan(version: number, wave: number, decision: string, reason: string, added: string, updated: string, removed: string, reordered: string): string
    yes: string
    no: string
    none: string
    noReason: string
    emptyWave: string
    waveRow(at: number, ids: string): string
    executionStatus(status: string): string
    met(met: boolean): string
    commandStatus(status: string): string
    outcome(ok: boolean, klass: string): string
    callTask(taskId: string): string
    callQueued(ms: number): string
    callSkipped(labels: string): string
    confidence(word: string): string
    verdict(word: string): string
    sectionHeading(heading: string, count: number): string
    deliverables: string
    evidence: string
    tests: string
    filesChanged: string
    executionUncertainties: string
    criteria: string
    checkedEvidence: string
    commands: string
    issues: string
    callRow(role: string, chainIndex: number, attempt: number, route: string): string
    deadRouteRow(route: string, klass: string, streak: number): string
    routeWord(route: string): string
    resubmit: string
    judgeRetried: string
    passed(passed: boolean): string
    criteriaInline(text: string): string
    contextInline(text: string): string
    constraintsInline(text: string): string
    writesPathsInline(value: string): string
    writesPathsInlineUnlisted: string
    writesPathsInlineNone: string
  }
}

const EN: ReportCopy = {
  header: status => `DSH Workflow: ${status.toUpperCase()}`,
  objective: text => `Objective: ${text}`,
  plan: (source, tasks, verified) => `Plan: ${source}; ${countOf(tasks, 'task')}; ${verified} verified`,
  waveReason: reason => `Wave reason: ${reason}`,
  failures: entries => `Failures: ${entries}`,
  failureEntry: (count, category) => `${count} ${category}`,
  planFailure: (klass, category) => `Plan failure: ${klass}${category === undefined ? '' : ` (${category})`}`,
  wave: (at, total) => `Wave ${at}/${total}:`,
  taskRow: (id, status, attempts, title) => `- ${id}: ${status} (${attempts} attempt${attempts === 1 ? '' : 's'}) — ${title}`,
  incompleteRow: (category, reason) => `  incomplete${category === undefined ? '' : ` (${category})`}: ${reason}`,
  failureReasonMissing: '(no failure reason recorded)',
  summaryEmpty: '(the synthesizer returned no text)',
  confirmedHeading: 'Confirmed evidence:',
  confirmedRow: (taskId, criterion, evidence) => `- ${taskId}: ${criterion} → ${evidence}`,
  incompleteHeading: 'Incomplete:',
  incompleteItem: (taskId, category, reason) => `- ${taskId}${category === undefined ? '' : ` (${category})`}: ${reason}`,
  finalAnswerHeading: 'Final answer:',
  summaryReview: (review, suffix) => `Summary review: ${review}${suffix}`,
  summaryShipped: draft => ` · final: draft ${draft}`,
  summaryRejected: (drafts, stage, reason) => ` · rejected: draft ${drafts} (${stage}: ${reason})`,
  synthesisUnavailable: error => `Synthesis: model narrative unavailable (${error}); the report above is complete`,
  modelRoutes: entries => `Model routes: ${entries}`,
  deadline: ms => `Deadline: ${ms} ms per run (enforced by the plugin)`,
  childBudget: ms => `Child budget: ${ms} ms per call (the run stops waiting on one call after this long)`,
  routeSwitchesHeading: 'Route switches:',
  routeSwitchRow: (role, attempt, route, klass, reason) => `- ${role} attempt ${attempt} via ${route}: ${klass} — ${reason}`,
  deadRoutesHeading: 'Dead routes (two consecutive transport failures; live routes are tried first):',
  deadRouteRow: (route, klass, streak) => `- ${route}: ${klass} (${streak} in a row)`,
  overflowLocalHeading: 'Route overflows (full lane yielded, not failures):',
  overflowHintHeading: 'Route overflows (cross-run hint):',
  overflowRow: (role, attempt, route, kind, skipped, waited) =>
    `- ${role} attempt ${attempt} via ${route}: skipped ${kind} ${skipped}${waited}`,
  errorsHeading: 'Errors:',
  errorRow: (phase, category, message) => `- ${phase}${category === undefined ? '' : ` (${category})`}: ${message}`,
  uncertaintiesHeading: 'Uncertainties:',
  uncertaintyRow: (taskId, text) => `- ${taskId}: ${text}`,
  stop: narration => `Stop: ${narration}`,
  moreRows: count => `- … +${count} more (see the canonical structured result)`,
  truncated: '[output truncated; see the canonical structured result for full details]',
  inherit: 'inherit',
  statusWord: status => status.toUpperCase(),
  taskStatusWord: status => status,
  planSourceWord: source => source,
  categoryWord: category => category,
  failureClassWord: klass => klass,
  stopCauseWord: cause => cause,

  audit: {
    title: 'Technical audit trail (complete machine record; display-only copy — hiding this section never deletes the validated report it renders):',
    status: text => `Status: ${text}`,
    objectiveFull: text => `Objective (full): ${text}`,
    schema: text => `Schema: ${text}`,
    plan: text => `Plan: ${text}`,
    planFailure: (klass, category, reason) => `Plan failure: ${klass}${category} — ${reason}`,
    planSplits: count => `Plan splits (${count}):`,
    planWaves: 'Plan waves',
    planReplans: 'Plan replans',
    limits: text => `Limits: ${text}`,
    chains: text => `Chains: ${text}`,
    calls: count => `Calls (${count} recorded child calls, in order):`,
    synthesis: text => `Synthesis: ${text}`,
    stopCause: cause => `Stop cause: ${cause}`,
    guardSettlement: (findings, terminated) => `Guard settlement: ${countOf(findings, 'finding')}, ${countOf(terminated, 'subagent')} terminated`,
    guardianFindings: 'Guardian findings',
    guardianFindingRow: (seq, label, signal, action, atMs, reason) =>
      `seq ${seq} "${label}" — ${signal} — ${action} — at ${atMs} ms — ${reason}`,
    tasks: count => `Tasks (${count}):`,
    deadRoutes: 'Dead routes',
    confirmed: 'Confirmed evidence',
    incomplete: 'Incomplete',
    errors: 'Errors',
    uncertainties: 'Uncertainties',
    complete: 'Audit trail complete.',
    truncatedAt: max => `[audit trail truncated at ${max} characters; the validated report object remains the complete record]`,
    attempt: number => `Attempt ${number}`,
    execution: (status, summary) => `Execution: ${status} — ${summary}`,
    verification: (verdict, confidence) => `Verification: ${verdict} — confidence ${confidence}`,
    failure: (klass, category, reason) => `Failure: ${klass}${category} — ${reason}`,
    attemptError: detail => `Attempt error: ${detail}`,
    task: (id, title, status) => `Task ${id} — ${title} — ${status.toUpperCase()}`,
    taskObjective: text => `  Task objective: ${text}`,
    expectedOutput: text => `  Expected output: ${text}`,
    acceptance: (count, text) => `  Acceptance criteria (${count}): ${text}`,
    context: text => `  Context: ${text}`,
    constraints: text => `  Constraints: ${text}`,
    writesPaths: value => `  Writes paths: ${value}`,
    writesPathsUnlisted: 'unlisted (the plan did not say)',
    writesPathsNone: 'none declared',
    originGoal: text => `  Origin goal: ${text}`,
    taskError: text => `  Task error: ${text}`,
    planTask: (id, title, objective, expected) =>
      `- plan task ${id} "${title}": objective=${objective}; expected output=${expected}`,
    wave: value => `wave=${value}`,
    dependsOn: text => `depends on=${text}`,
    originGoalInline: text => `origin goal=${text}`,
    replan: (version, wave, decision, reason, added, updated, removed, reordered) =>
      `version ${version} at wave ${wave} — ${decision} — ${reason} — added: ${added} — updated: ${updated} — removed: ${removed} — reordered: ${reordered}`,
    yes: 'yes',
    no: 'no',
    none: 'none',
    noReason: '(no reason recorded)',
    emptyWave: '(empty)',
    waveRow: (at, ids) => `wave ${at}: ${ids}`,
    executionStatus: status => status,
    met: met => (met ? 'met' : 'not met'),
    commandStatus: status => status,
    outcome: (ok, klass) => (ok ? 'ok' : `failed ${klass}`),
    callTask: taskId => `task ${taskId}`,
    callQueued: ms => `queued ${ms} ms`,
    callSkipped: labels => `skipped busy: ${labels}`,
    confidence: word => word,
    verdict: word => word,
    sectionHeading: (heading, count) => `${heading} (${count}):`,
    deliverables: 'Deliverables',
    evidence: 'Evidence',
    tests: 'Tests',
    filesChanged: 'Files changed',
    executionUncertainties: 'Execution uncertainties',
    criteria: 'Criteria',
    checkedEvidence: 'Checked evidence',
    commands: 'Commands',
    issues: 'Issues',
    callRow: (role, chainIndex, attempt, route) => `${role} chain ${chainIndex} attempt ${attempt} via ${route}`,
    deadRouteRow: (route, klass, streak) => `${route}: ${klass} (${streak} in a row)`,
    routeWord: route => `route ${route}`,
    resubmit: 'same-attempt resubmit',
    judgeRetried: 'judge re-fired',
    passed: passed => (passed ? 'passed' : 'not passed'),
    criteriaInline: text => `criteria: ${text}`,
    contextInline: text => `context=${text}`,
    constraintsInline: text => `constraints=${text}`,
    writesPathsInline: value => `writes paths=${value}`,
    writesPathsInlineUnlisted: 'writes paths=unlisted (the plan did not say)',
    writesPathsInlineNone: 'writes paths=none declared',
  },
}

const ZH: ReportCopy = {
  header: status => `workflow 工作流：${ZH_STATUS[status]}`,
  objective: text => `目标：${text}`,
  plan: (source, tasks, verified) => `计划：${ZH_PLAN_SOURCE[source]}；共 ${tasks} 个任务；${verified} 个已验证`,
  waveReason: reason => `单线原因：${reason}`,
  failures: entries => `失败：${entries}`,
  failureEntry: (count, category) => `${count} 个${ZH_CATEGORY[category]}`,
  planFailure: (klass, category) =>
    `计划失败：${ZH_FAILURE_CLASS[klass]}${category === undefined ? '' : `（${ZH_CATEGORY[category]}）`}`,
  wave: (at, total) => `第 ${at}/${total} 波：`,
  taskRow: (id, status, attempts, title) => `- ${id}：${ZH_TASK_STATUS[status]}（第 ${attempts} 遍）— ${title}`,
  incompleteRow: (category, reason) => `  未完成${category === undefined ? '' : `（${ZH_CATEGORY[category]}）`}：${reason}`,
  failureReasonMissing: '（没有记录失败原因）',
  summaryEmpty: '（合成没有给出任何文字）',
  confirmedHeading: '已确认的证据：',
  confirmedRow: (taskId, criterion, evidence) => `- ${taskId}：${criterion} → ${evidence}`,
  incompleteHeading: '未完成：',
  incompleteItem: (taskId, category, reason) =>
    `- ${taskId}${category === undefined ? '' : `（${ZH_CATEGORY[category]}）`}：${reason}`,
  finalAnswerHeading: '最终答案：',
  summaryReview: (review, suffix) => `汇总复核：${review}${suffix}`,
  summaryShipped: draft => ` · 定稿：第 ${draft} 稿`,
  summaryRejected: (drafts, stage, reason) => ` · 全被退回：第 ${drafts} 稿（卡在${stage === 'check' ? '检查' : '复核'}：${reason}）`,
  synthesisUnavailable: error => `汇总：模型叙述不可用（${error}）；上面的报告本身是完整的`,
  modelRoutes: entries => `模型路由：${entries}`,
  deadline: ms => `运行死线：每轮 ${ms} 毫秒（由插件强制）`,
  childBudget: ms => `单次调用上限：每次 ${ms} 毫秒（超过就不再等这一次调用）`,
  routeSwitchesHeading: '路由切换：',
  routeSwitchRow: (role, attempt, route, klass, reason) =>
    `- ${role} 第 ${attempt} 遍经 ${route}：${klass} — ${reason}`,
  deadRoutesHeading: '弃用路由（连续两次传输失败；还在的路由优先走）：',
  deadRouteRow: (route, klass, streak) => `- ${route}：${klass}（连续 ${streak} 次）`,
  overflowLocalHeading: '路由让位（满员让出，不算失败）：',
  overflowHintHeading: '路由让位（跨轮提示）：',
  overflowRow: (role, attempt, route, kind, skipped, waited) =>
    `- ${role} 第 ${attempt} 遍经 ${route}：让出${kind === 'full' ? '满员' : '占用的'} ${skipped}${waited}`,
  errorsHeading: '错误：',
  errorRow: (phase, category, message) =>
    `- ${phase}${category === undefined ? '' : `（${ZH_CATEGORY[category]}）`}：${message}`,
  uncertaintiesHeading: '不确定的：',
  uncertaintyRow: (taskId, text) => `- ${taskId}：${text}`,
  stop: narration => `停下：${narration}`,
  moreRows: count => `- … 另有 ${count} 项（见结构化结果）`,
  truncated: '[输出被截断；完整内容见结构化结果]',
  inherit: '沿用默认',
  statusWord: status => ZH_STATUS[status],
  taskStatusWord: status => ZH_TASK_STATUS[status],
  planSourceWord: source => ZH_PLAN_SOURCE[source],
  categoryWord: category => ZH_CATEGORY[category],
  failureClassWord: klass => ZH_FAILURE_CLASS[klass],
  stopCauseWord: cause => ZH_STOP_CAUSE[cause],

  audit: {
    title: '技术审计记录（完整机器记录；这只是显示副本——不看这一节也不会删掉它渲染的那份已校验报告）：',
    status: text => `状态：${text}`,
    objectiveFull: text => `目标（全文）：${text}`,
    schema: text => `结构版本：${text}`,
    plan: text => `计划：${text}`,
    planFailure: (klass, category, reason) => `计划失败：${klass}${category} — ${reason}`,
    planSplits: count => `计划拆分（${count}）：`,
    planWaves: '计划分波',
    planReplans: '计划调整',
    limits: text => `上限：${text}`,
    chains: text => `模型链：${text}`,
    calls: count => `调用（共记录 ${count} 次子调用，按顺序）：`,
    synthesis: text => `汇总：${text}`,
    stopCause: cause => `停下原因：${cause}`,
    guardSettlement: (findings, terminated) => `守卫结论：${findings} 条发现，${terminated} 个子代理被终止`,
    guardianFindings: '守卫发现',
    guardianFindingRow: (seq, label, signal, action, atMs, reason) =>
      `子代理 ${seq}“${label}”— ${signal} — ${action} — 发生在 ${atMs} ms — ${reason}`,
    tasks: count => `任务（${count}）：`,
    deadRoutes: '弃用路由',
    confirmed: '已确认的证据',
    incomplete: '未完成',
    errors: '错误',
    uncertainties: '不确定的',
    complete: '审计记录完整。',
    truncatedAt: max => `[审计记录在 ${max} 字符处截断；已校验的报告对象仍是完整记录]`,
    attempt: number => `第 ${number} 遍`,
    execution: (status, summary) => `执行：${status} — ${summary}`,
    verification: (verdict, confidence) => `验收：${verdict} — 把握 ${confidence}`,
    failure: (klass, category, reason) => `失败：${klass}${category} — ${reason}`,
    attemptError: detail => `本遍错误：${detail}`,
    task: (id, title, status) => `任务 ${id} — ${title} — ${ZH_TASK_STATUS[status as TaskStatus] ?? status.toUpperCase()}`,
    taskObjective: text => `  任务目标：${text}`,
    expectedOutput: text => `  预期产出：${text}`,
    acceptance: (count, text) => `  验收标准（${count}）：${text}`,
    context: text => `  背景：${text}`,
    constraints: text => `  限制：${text}`,
    writesPaths: value => `  写入路径：${value}`,
    writesPathsUnlisted: '未列（计划没写）',
    writesPathsNone: '未声明任何路径',
    originGoal: text => `  来源目标：${text}`,
    taskError: text => `  任务错误：${text}`,
    planTask: (id, title, objective, expected) =>
      `- 计划任务 ${id}“${title}”：目标=${objective}；预期产出=${expected}`,
    wave: value => `第 ${value} 波`,
    dependsOn: text => `依赖=${text}`,
    originGoalInline: text => `来源目标=${text}`,
    replan: (version, wave, decision, reason, added, updated, removed, reordered) =>
      `第 ${version} 版，第 ${wave} 波 — ${decision} — ${reason} — 新增：${added} — 更新：${updated} — 移除：${removed} — 重排：${reordered}`,
    yes: '是',
    no: '否',
    none: '无',
    noReason: '（没有记录原因）',
    emptyWave: '（空）',
    waveRow: (at, ids) => `第 ${at} 波：${ids}`,
    executionStatus: status => status,
    met: met => (met ? '已满足' : '未满足'),
    commandStatus: status => ZH_COMMAND_STATUS[status] ?? status,
    outcome: (ok, klass) => (ok ? '成功' : `失败 ${klass}`),
    callTask: taskId => `任务 ${taskId}`,
    callQueued: ms => `排队 ${ms} 毫秒`,
    callSkipped: labels => `让出满员：${labels}`,
    confidence: word => ZH_CONFIDENCE[word] ?? word,
    verdict: word => ZH_VERDICT[word] ?? word,
    sectionHeading: (heading, count) => `${heading}（${count}）：`,
    deliverables: '交付物',
    evidence: '证据',
    tests: '测试',
    filesChanged: '改动的文件',
    executionUncertainties: '执行中的不确定',
    criteria: '验收标准',
    checkedEvidence: '核对过的证据',
    commands: '命令',
    issues: '问题',
    callRow: (role, chainIndex, attempt, route) => `${role} 链上第 ${chainIndex} 个，第 ${attempt} 遍，经 ${route}`,
    deadRouteRow: (route, klass, streak) => `${route}：${klass}（连续 ${streak} 次）`,
    routeWord: route => `路由 ${route}`,
    resubmit: '同一次重投',
    judgeRetried: '复核重发',
    passed: passed => (passed ? '通过' : '未通过'),
    criteriaInline: text => `criteria: ${text}`,
    contextInline: text => `context=${text}`,
    constraintsInline: text => `constraints=${text}`,
    writesPathsInline: value => `writes paths=${value}`,
    writesPathsInlineUnlisted: 'writes paths=unlisted (the plan did not say)',
    writesPathsInlineNone: 'writes paths=none declared',
  },
}

const ZH_STATUS: Record<FinalStatus, string> = {
  completed: '已完成',
  partial: '部分完成',
  failed: '未通过',
}

const ZH_TASK_STATUS: Record<TaskStatus, string> = {
  verified: '已验证',
  failed: '未通过',
  blocked: '被阻塞',
}

const ZH_PLAN_SOURCE: Record<PlanReport['source'], string> = {
  caller: '调用方给的',
  planner: '规划出来的',
  fallback: '降级后的',
  unavailable: '没有计划',
}

const ZH_CATEGORY: Record<FailureCategory, string> = {
  infrastructure: '基础设施',
  quality: '质量',
  configuration: '配置',
  cancelled: '取消',
  unknown: '未分类',
}

const ZH_FAILURE_CLASS: Record<FailureClass, string> = {
  'rate-limit': '限流',
  'server-error': '服务端错误',
  connection: '连接失败',
  timeout: '超时',
  'model-unavailable': '模型不可用',
  'format-error': '格式错误',
  'task-failed': '任务未通过',
  'verification-failed': '验收未通过',
  'agent-start-failed': '子代理没起来',
  'budget-exhausted': '预算用尽',
  cancelled: '被取消',
  unknown: '未知',
}

const ZH_STOP_CAUSE: Record<StopCause, string> = {
  unloaded: '插件被卸载',
  caller: '调用方取消',
  deadline: '到时',
  engine: '内部错误',
}

const ZH_COMMAND_STATUS: Record<string, string> = {
  passed: '通过',
  failed: '未通过',
  not_run: '没跑',
}

const ZH_CONFIDENCE: Record<string, string> = {
  high: '高',
  medium: '中',
  low: '低',
}

const ZH_VERDICT: Record<string, string> = {
  pass: '通过',
  fail: '未通过',
}

export const REPORT_COPY: Record<ReportLang, ReportCopy> = { zh: ZH, en: EN }


export interface ReceiptCopy {
  stillRunning(runId: string, elapsed: string, statusTool: string): string
  stillRunningShort(runId: string, elapsed: string): string
  waitEnded(waited: string, asked?: string): string
  endedWithoutReport(runId: string, cause: string): string
  producedNoReport(runId: string, cause: string): string
  noneRetained: string
  settled(runId: string, status: string, elapsed: string): string
  listRow(runId: string, status: string, elapsed: string, objective: string): string
  unknownCause: string
  statusWord(status: FinalStatus): string
}

const EN_RECEIPT: ReceiptCopy = {
  stillRunning: (runId, elapsed, statusTool) =>
    `Workflow run ${runId} is still running (${elapsed}). Check its result with ${statusTool} using run_id=${runId}.`,
  stillRunningShort: (runId, elapsed) => `Workflow run ${runId} is still running (${elapsed}).`,
  waitEnded: (waited, asked) => (asked === undefined
    ? `Waited ${waited} and it is still running; nothing is lost, ask again with wait_ms for the result.`
    : `You asked to wait ${asked} but the longest wait is bounded, so it waited ${waited} and is still running; nothing is lost, ask again for the result.`),
  endedWithoutReport: (runId, cause) => `Workflow run ${runId} ended without a report: ${cause}`,
  producedNoReport: (runId, cause) => `Workflow run ${runId} produced no report: ${cause}`,
  noneRetained: 'No workflow run is retained by this plugin instance.',
  settled: (runId, status, elapsed) => `Workflow run ${runId} (${status}, ${elapsed}):`,
  listRow: (runId, status, elapsed, objective) => `${runId}  ${status}  ${elapsed}  ${objective}`,
  unknownCause: 'unknown cause',
  statusWord: status => status,
}

const ZH_RECEIPT: ReceiptCopy = {
  stillRunning: (runId, elapsed, statusTool) =>
    `工作流 ${runId} 还在跑（已 ${elapsed}）。用 ${statusTool} 查结果，run_id=${runId}。`,
  stillRunningShort: (runId, elapsed) => `工作流 ${runId} 还在跑（已 ${elapsed}）。`,
  waitEnded: (waited, asked) => (asked === undefined
    ? `已经等满 ${waited}，它还在跑；结果不会丢，带上 wait_ms 再查一次就能拿到。`
    : `你要等 ${asked}，但一次最多只能等一会儿，实际等了 ${waited}，它还在跑；结果不会丢，再查一次就能拿到。`),
  endedWithoutReport: (runId, cause) => `工作流 ${runId} 结束了，没有留下报告：${cause}`,
  producedNoReport: (runId, cause) => `工作流 ${runId} 没有产出报告：${cause}`,
  noneRetained: '这个插件实例目前没有保留任何工作流。',
  settled: (runId, status, elapsed) => `工作流 ${runId}（${status}，用时 ${elapsed}）：`,
  listRow: (runId, status, elapsed, objective) => `${runId}  ${status}  ${elapsed}  ${objective}`,
  unknownCause: '原因不明',
  statusWord: status => ZH_STATUS[status],
}

export const RECEIPT_COPY: Record<ReportLang, ReceiptCopy> = { zh: ZH_RECEIPT, en: EN_RECEIPT }
