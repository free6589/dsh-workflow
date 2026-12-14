/**
 * 报告文案：中英两版 / the report's copy, in both shipped languages.
 *
 * The rendered report used to be English only — every field label, every status
 * word, the audit trail's whole scaffolding — so an operator whose interface runs
 * in Chinese got a Chinese progress page and an English result. That is the
 * mixed-language delivery this module exists to end: the report is now written in
 * the interface's language, and both variants are defined here, side by side, so a
 * label can never be added to one and forgotten in the other.
 *
 * Two rules decide what belongs here and what does not:
 *
 * - **Prose and labels are copy; record values are data.** A status word a reader
 *   reads (`verified`), a plan provenance (`caller`), a failure category
 *   (`infrastructure`) are translated. A route label, a command, a path, a digest,
 *   a `check=pass verify=pass` marker are record values: they are quoted verbatim
 *   in both languages, because a translated command is a wrong command.
 * - **The English variant is byte-identical to what the report printed before.**
 *   `src/carryover.ts` parses a rendered report back out of the transcript by its
 *   English signatures (`DSH Workflow: STATUS`, `Objective:`, `Confirmed
 *   evidence:`, …), and `renderReport` therefore defaults to `en`. The Chinese
 *   variant is display text on the tool surface: it is what a caller reads, it is
 *   never appended to a session as a `dsh-workflow` report message, so
 *   cross-round carry-over keeps reading the one shape it was written for.
 *
 * @see renderReport in `src/report.ts`
 * @see renderAuditTrail in `src/report-audit.ts`
 */

import { countOf } from './plural.js'
import type { FailureCategory, FailureClass, FinalStatus, PlanReport, StopCause } from './types.js'

/** Language a rendered report is written in. */
export type ReportLang = 'zh' | 'en'

/** The two shipped languages, in the order the settings page lists them. */
export const REPORT_LANGUAGES: readonly ReportLang[] = ['zh', 'en']

/** Resolve a language from an untrusted value; anything but `en` stays Chinese. */
export function resolveReportLang(value: unknown): ReportLang {
  return value === 'en' ? 'en' : 'zh'
}

/** The status words a report row may print. */
type TaskStatus = 'verified' | 'failed' | 'blocked'

/**
 * Every string the report and the audit trail print.
 *
 * Functions rather than templates where the two languages order the sentence
 * differently (Chinese joins a name to its reason with `：`, English with `: ` and
 * a space before the reason), so neither variant has to bend around the other's
 * grammar.
 */
export interface ReportCopy {
  /* ------------------------------------------------------------- the report -- */

  /** `DSH Workflow: COMPLETED` */
  header(status: FinalStatus): string
  /** `Objective: …` */
  objective(text: string): string
  /** `Plan: caller; 3 tasks; 2 verified` (singular at one) */
  plan(source: PlanReport['source'], tasks: number, verified: number): string
  /** `Wave reason: …` */
  waveReason(reason: string): string
  /** `Failures: 1 infrastructure, 2 quality` */
  failures(entries: string): string
  /** One entry of the failures line: `2 quality`. */
  failureEntry(count: number, category: FailureCategory): string
  /** `Plan failure: budget-exhausted (configuration)` */
  planFailure(klass: FailureClass, category?: FailureCategory): string
  /** `Wave 2/3:` */
  wave(at: number, total: number): string
  /** `- a: verified (2 attempts) — title` */
  taskRow(id: string, status: TaskStatus, attempts: number, title: string): string
  /** `  incomplete (quality): reason` */
  incompleteRow(category: FailureCategory | undefined, reason: string): string
  /** `(no failure reason recorded)` — a failed row with an empty error. */
  failureReasonMissing: string
  /** `(the synthesizer returned no text)` — a blank summary under `Final answer:`. */
  summaryEmpty: string
  /** `Confirmed evidence:` */
  confirmedHeading: string
  /** `- a: criterion → evidence` */
  confirmedRow(taskId: string, criterion: string, evidence: string): string
  /** `Incomplete:` */
  incompleteHeading: string
  /** `- a (quality): reason` */
  incompleteItem(taskId: string, category: FailureCategory | undefined, reason: string): string
  /** `Final answer:` */
  finalAnswerHeading: string
  /** `Summary review: …` */
  summaryReview(review: string, suffix: string): string
  /** The shipped/rejected suffix of the summary review line. */
  summaryShipped(draft: number): string
  /** The rejected suffix, naming the stage and its reason. */
  summaryRejected(drafts: number, stage: string, reason: string): string
  /** `Synthesis: model narrative unavailable (…); the report above is complete` */
  synthesisUnavailable(error: string): string
  /** `Model routes: …` */
  modelRoutes(entries: string): string
  /** `Deadline: 900000 ms per run (enforced by the plugin)` */
  deadline(ms: number): string
  /** `Child budget: … ms per call (…)` */
  childBudget(ms: number): string
  /** `Route switches:` */
  routeSwitchesHeading: string
  /** One failed-switch row. */
  routeSwitchRow(role: string, attempt: number, route: string, klass: string, reason: string): string
  /** `Dead routes (two consecutive transport failures; live routes are tried first):` */
  deadRoutesHeading: string
  /** One dead-route row. */
  deadRouteRow(route: string, klass: string, streak: number): string
  /** `Route overflows (full lane yielded, not failures):` */
  overflowLocalHeading: string
  /** `Route overflows (cross-run hint):` */
  overflowHintHeading: string
  /** One local-yield row. */
  overflowRow(role: string, attempt: number, route: string, kind: 'full' | 'busy', skipped: string, waited: string): string
  /** `Errors:` */
  errorsHeading: string
  /** One error row. */
  errorRow(phase: string, category: FailureCategory | undefined, message: string): string
  /** `Uncertainties:` */
  uncertaintiesHeading: string
  /** `- a: text` */
  uncertaintyRow(taskId: string, text: string): string
  /** `Stop: …` */
  stop(narration: string): string
  /** The `- … +N more (see the canonical structured result)` line. */
  moreRows(count: number): string
  /** The truncation marker that closes a report cut at `MAX_RENDER_CHARS`. */
  truncated: string
  /** `inherit`, the route word for a role with no chain. */
  inherit: string
  /** A status word for the report header. */
  statusWord(status: FinalStatus): string
  /** A task row's status word. */
  taskStatusWord(status: TaskStatus): string
  /** A plan provenance word. */
  planSourceWord(source: PlanReport['source']): string
  /** A failure category word. */
  categoryWord(category: FailureCategory): string
  /** A failure class word. */
  failureClassWord(klass: FailureClass): string
  /** A stop cause word, for the audit trail's data line. */
  stopCauseWord(cause: StopCause): string

  /* -------------------------------------------------------- the audit trail -- */

  audit: {
    /** The trail's opening sentence. */
    title: string
    /** `Status: PARTIAL` */
    status(text: string): string
    /** `Objective (full): …` */
    objectiveFull(text: string): string
    /** `Schema: dsh-workflow/v1` */
    schema(text: string): string
    /** `Plan: source=…; tasks=…` */
    plan(text: string): string
    /** `Plan failure: …` */
    planFailure(klass: string, category: string, reason: string): string
    /** `Plan splits (3):` */
    planSplits(count: number): string
    /** `Plan waves` section heading. */
    planWaves: string
    /** `Plan replans` section heading. */
    planReplans: string
    /** `Limits: …` */
    limits(text: string): string
    /** `Chains: …` */
    chains(text: string): string
    /** `Calls (12 recorded child calls, in order):` */
    calls(count: number): string
    /** `Synthesis: …` */
    synthesis(text: string): string
    /** `Stop cause: deadline` */
    stopCause(cause: string): string
    /** `Guard settlement: …` */
    guardSettlement(findings: number, terminated: number): string
    /** `Guardian findings` section heading: the rows behind the settlement count. */
    guardianFindings: string
    /** One finding row: `seq 3 "执行 3" — timeout — rescue — at 1765… ms — reason`. */
    guardianFindingRow(seq: number, label: string, signal: string, action: string, atMs: number, reason: string): string
    /** `Tasks (3):` */
    tasks(count: number): string
    /** `Dead routes` section heading. */
    deadRoutes: string
    /** `Confirmed evidence` section heading. */
    confirmed: string
    /** `Incomplete` section heading. */
    incomplete: string
    /** `Errors` section heading. */
    errors: string
    /** `Uncertainties` section heading. */
    uncertainties: string
    /** The closing line of an untruncated trail. */
    complete: string
    /** The closing line of a truncated trail. */
    truncatedAt(max: number): string
    /** The `Attempt N` word that opens one attempt row. */
    attempt(number: number): string
    /** `Execution: completed — summary` */
    execution(status: string, summary: string): string
    /** `Verification: pass — confidence high` */
    verification(verdict: string, confidence: string): string
    /** `Failure: x (category) — reason` */
    failure(klass: string, category: string, reason: string): string
    /** `Attempt error: …` */
    attemptError(detail: string): string
    /** `Task a — title — VERIFIED` */
    task(id: string, title: string, status: string): string
    /** `  Task objective: …` */
    taskObjective(text: string): string
    /** `  Expected output: …` */
    expectedOutput(text: string): string
    /** `  Acceptance criteria (2): …` */
    acceptance(count: number, text: string): string
    /** `  Context: …` */
    context(text: string): string
    /** `  Constraints: …` */
    constraints(text: string): string
    /** `  Writes paths: …` / unlisted / none declared */
    writesPaths(value: string): string
    /** The two fixed values of {@link writesPaths}. */
    writesPathsUnlisted: string
    writesPathsNone: string
    /** `  Origin goal: …` */
    originGoal(text: string): string
    /** `  Task error: …` */
    taskError(text: string): string
    /** `- plan task a "title": objective=…; expected output=…` */
    planTask(id: string, title: string, objective: string, expected: string): string
    /** `  wave=2` */
    wave(value: number): string
    /** `depends on=…` */
    dependsOn(text: string): string
    /** `origin goal=…` */
    originGoalInline(text: string): string
    /** `version 2 at wave 1 — applied — reason — added: …` */
    replan(version: number, wave: number, decision: string, reason: string, added: string, updated: string, removed: string, reordered: string): string
    /** The two words of the replan row's `reordered` field. */
    yes: string
    no: string
    /** `none`, the empty id-list value. */
    none: string
    /** `(no reason recorded)` */
    noReason: string
    /** `(empty)`, the empty wave value. */
    emptyWave: string
    /** `wave 1: a, b` */
    waveRow(at: number, ids: string): string
    /** `Audit trail complete.`'s counterpart for a trail that is not truncated. */
    executionStatus(status: string): string
    /** A verifier criterion's met/not-met word. */
    met(met: boolean): string
    /** A test or command row's status word. */
    commandStatus(status: string): string
    /** A trail route-call outcome word. */
    outcome(ok: boolean, klass: string): string
    /** The `task a` suffix of a call-trail row. */
    callTask(taskId: string): string
    /** The `queued N ms` suffix of a call-trail row. */
    callQueued(ms: number): string
    /** The `skipped busy: …` suffix of a call-trail row. */
    callSkipped(labels: string): string
    /** A confidence word. */
    confidence(word: string): string
    /** A verdict word (`pass` / `fail`). */
    verdict(word: string): string
    /** A section heading for the audit trail's `section()` helper. */
    sectionHeading(heading: string, count: number): string
    /** The children of one attempt row, one word each. */
    deliverables: string
    evidence: string
    tests: string
    filesChanged: string
    executionUncertainties: string
    criteria: string
    checkedEvidence: string
    commands: string
    issues: string
    /** `planner chain 0 attempt 1 via a/b — ok` */
    callRow(role: string, chainIndex: number, attempt: number, route: string): string
    /** One dead-route row of the audit trail: `a/b: server-error (2 in a row)` */
    deadRouteRow(route: string, klass: string, streak: number): string
    /** `route a/b` */
    routeWord(route: string): string
    /** `same-attempt resubmit` */
    resubmit: string
    /** `judge re-fired` */
    judgeRetried: string
    /** `passed` / `not passed` */
    passed(passed: boolean): string
    /** The `criteria: a | b` entry of a plan task's inline field list. */
    criteriaInline(text: string): string
    /** The `context=…`, `constraints=…` entries of the same list. */
    contextInline(text: string): string
    constraintsInline(text: string): string
    /** The `writes paths=…` entries of the same list. */
    writesPathsInline(value: string): string
    writesPathsInlineUnlisted: string
    writesPathsInlineNone: string
  }
}

/** English: byte-identical to what the report printed before this module existed. */
const EN: ReportCopy = {
  header: status => `DSH Workflow: ${status.toUpperCase()}`,
  objective: text => `Objective: ${text}`,
  // "verified" is a participle, so it reads the same at any count; the noun needs a form.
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

/** Chinese: the interface language this repository ships for. */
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
    // The inline field keys of one plan row stay machine-form in both languages,
    // like `Limits:` below: this section IS the machine record, and an operator
    // greps `criteria:`/`writes paths=` precisely when the prose has failed them.
    criteriaInline: text => `criteria: ${text}`,
    contextInline: text => `context=${text}`,
    constraintsInline: text => `constraints=${text}`,
    writesPathsInline: value => `writes paths=${value}`,
    writesPathsInlineUnlisted: 'writes paths=unlisted (the plan did not say)',
    writesPathsInlineNone: 'writes paths=none declared',
  },
}

/** The report header's status words. */
const ZH_STATUS: Record<FinalStatus, string> = {
  completed: '已完成',
  partial: '部分完成',
  failed: '未通过',
}

/** The task row's status words. */
const ZH_TASK_STATUS: Record<TaskStatus, string> = {
  verified: '已验证',
  failed: '未通过',
  blocked: '被阻塞',
}

/** Where the plan came from. */
const ZH_PLAN_SOURCE: Record<PlanReport['source'], string> = {
  caller: '调用方给的',
  planner: '规划出来的',
  fallback: '降级后的',
  unavailable: '没有计划',
}

/** Who has to fix a failure. */
const ZH_CATEGORY: Record<FailureCategory, string> = {
  infrastructure: '基础设施',
  quality: '质量',
  configuration: '配置',
  cancelled: '取消',
  unknown: '未分类',
}

/** The failure class, in the reader's words. */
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

/** What ended a run. */
const ZH_STOP_CAUSE: Record<StopCause, string> = {
  unloaded: '插件被卸载',
  caller: '调用方取消',
  deadline: '到时',
  engine: '内部错误',
}

/** A test or command row's status. */
const ZH_COMMAND_STATUS: Record<string, string> = {
  passed: '通过',
  failed: '未通过',
  not_run: '没跑',
}

/** A verifier's confidence word. */
const ZH_CONFIDENCE: Record<string, string> = {
  high: '高',
  medium: '中',
  low: '低',
}

/** A verifier's verdict word. */
const ZH_VERDICT: Record<string, string> = {
  pass: '通过',
  fail: '未通过',
}

/** The copy table, by language. */
export const REPORT_COPY: Record<ReportLang, ReportCopy> = { zh: ZH, en: EN }

/* ----------------------------------------------------------------------------
 * The tool surfaces' own status receipts
 * ------------------------------------------------------------------------- */

/**
 * The sentences the two tools print *around* a report.
 *
 * These are not part of the report: they are the receipt a caller reads when
 * there is no report yet (`still running`), when the run ended without one, or
 * when a list of retained runs is asked for. They used to be English-only
 * template strings, which put an English receipt on a Chinese page even after the
 * report itself was translated — the exact mixed-language delivery this module
 * exists to end.
 */
export interface ReceiptCopy {
  /** `Workflow run wfg-3 is still running (12s). Check its result with dsh_workflow_status using run_id=wfg-3.` */
  stillRunning(runId: string, elapsed: string, statusTool: string): string
  /** The admission's short form, where the caller already has the status tool. */
  stillRunningShort(runId: string, elapsed: string): string
  /**
   * The clause added when a bounded wait ended with the run still going.
   * @param waited - how long the wait lasted.
   * @param asked - what the caller asked for, when it was longer than the cap.
   */
  waitEnded(waited: string, asked?: string): string
  /** `Workflow run wfg-3 ended without a report: <cause>` */
  endedWithoutReport(runId: string, cause: string): string
  /** `Workflow run wfg-3 produced no report: <cause>` */
  producedNoReport(runId: string, cause: string): string
  /** `No workflow run is retained by this plugin instance.` */
  noneRetained: string
  /** The settled run's heading: `Workflow run wfg-3 (completed, 12s):` */
  settled(runId: string, status: string, elapsed: string): string
  /** The list row of one retained run. */
  listRow(runId: string, status: string, elapsed: string, objective: string): string
  /** The fallback cause word when a view records none. */
  unknownCause: string
  /** A report status word, matching the report's own vocabulary. */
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

/** The receipt copy table, by language. */
export const RECEIPT_COPY: Record<ReportLang, ReceiptCopy> = { zh: ZH_RECEIPT, en: EN_RECEIPT }
