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
import { countOf } from './plural.js';
/** The two shipped languages, in the order the settings page lists them. */
export const REPORT_LANGUAGES = ['zh', 'en'];
/** Resolve a language from an untrusted value; anything but `en` stays Chinese. */
export function resolveReportLang(value) {
    return value === 'en' ? 'en' : 'zh';
}
/** English: byte-identical to what the report printed before this module existed. */
const EN = {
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
    overflowRow: (role, attempt, route, kind, skipped, waited) => `- ${role} attempt ${attempt} via ${route}: skipped ${kind} ${skipped}${waited}`,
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
        guardianFindingRow: (seq, label, signal, action, atMs, reason) => `seq ${seq} "${label}" — ${signal} — ${action} — at ${atMs} ms — ${reason}`,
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
        planTask: (id, title, objective, expected) => `- plan task ${id} "${title}": objective=${objective}; expected output=${expected}`,
        wave: value => `wave=${value}`,
        dependsOn: text => `depends on=${text}`,
        originGoalInline: text => `origin goal=${text}`,
        replan: (version, wave, decision, reason, added, updated, removed, reordered) => `version ${version} at wave ${wave} — ${decision} — ${reason} — added: ${added} — updated: ${updated} — removed: ${removed} — reordered: ${reordered}`,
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
};
/** Chinese: the interface language this repository ships for. */
const ZH = {
    header: status => `workflow 工作流：${ZH_STATUS[status]}`,
    objective: text => `目标：${text}`,
    plan: (source, tasks, verified) => `计划：${ZH_PLAN_SOURCE[source]}；共 ${tasks} 个任务；${verified} 个已验证`,
    waveReason: reason => `单线原因：${reason}`,
    failures: entries => `失败：${entries}`,
    failureEntry: (count, category) => `${count} 个${ZH_CATEGORY[category]}`,
    planFailure: (klass, category) => `计划失败：${ZH_FAILURE_CLASS[klass]}${category === undefined ? '' : `（${ZH_CATEGORY[category]}）`}`,
    wave: (at, total) => `第 ${at}/${total} 波：`,
    taskRow: (id, status, attempts, title) => `- ${id}：${ZH_TASK_STATUS[status]}（第 ${attempts} 遍）— ${title}`,
    incompleteRow: (category, reason) => `  未完成${category === undefined ? '' : `（${ZH_CATEGORY[category]}）`}：${reason}`,
    failureReasonMissing: '（没有记录失败原因）',
    summaryEmpty: '（合成没有给出任何文字）',
    confirmedHeading: '已确认的证据：',
    confirmedRow: (taskId, criterion, evidence) => `- ${taskId}：${criterion} → ${evidence}`,
    incompleteHeading: '未完成：',
    incompleteItem: (taskId, category, reason) => `- ${taskId}${category === undefined ? '' : `（${ZH_CATEGORY[category]}）`}：${reason}`,
    finalAnswerHeading: '最终答案：',
    summaryReview: (review, suffix) => `汇总复核：${review}${suffix}`,
    summaryShipped: draft => ` · 定稿：第 ${draft} 稿`,
    summaryRejected: (drafts, stage, reason) => ` · 全被退回：第 ${drafts} 稿（卡在${stage === 'check' ? '检查' : '复核'}：${reason}）`,
    synthesisUnavailable: error => `汇总：模型叙述不可用（${error}）；上面的报告本身是完整的`,
    modelRoutes: entries => `模型路由：${entries}`,
    deadline: ms => `运行死线：每轮 ${ms} 毫秒（由插件强制）`,
    childBudget: ms => `单次调用上限：每次 ${ms} 毫秒（超过就不再等这一次调用）`,
    routeSwitchesHeading: '路由切换：',
    routeSwitchRow: (role, attempt, route, klass, reason) => `- ${role} 第 ${attempt} 遍经 ${route}：${klass} — ${reason}`,
    deadRoutesHeading: '弃用路由（连续两次传输失败；还在的路由优先走）：',
    deadRouteRow: (route, klass, streak) => `- ${route}：${klass}（连续 ${streak} 次）`,
    overflowLocalHeading: '路由让位（满员让出，不算失败）：',
    overflowHintHeading: '路由让位（跨轮提示）：',
    overflowRow: (role, attempt, route, kind, skipped, waited) => `- ${role} 第 ${attempt} 遍经 ${route}：让出${kind === 'full' ? '满员' : '占用的'} ${skipped}${waited}`,
    errorsHeading: '错误：',
    errorRow: (phase, category, message) => `- ${phase}${category === undefined ? '' : `（${ZH_CATEGORY[category]}）`}：${message}`,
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
        guardianFindingRow: (seq, label, signal, action, atMs, reason) => `子代理 ${seq}“${label}”— ${signal} — ${action} — 发生在 ${atMs} ms — ${reason}`,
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
        task: (id, title, status) => `任务 ${id} — ${title} — ${ZH_TASK_STATUS[status] ?? status.toUpperCase()}`,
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
        planTask: (id, title, objective, expected) => `- 计划任务 ${id}“${title}”：目标=${objective}；预期产出=${expected}`,
        wave: value => `第 ${value} 波`,
        dependsOn: text => `依赖=${text}`,
        originGoalInline: text => `来源目标=${text}`,
        replan: (version, wave, decision, reason, added, updated, removed, reordered) => `第 ${version} 版，第 ${wave} 波 — ${decision} — ${reason} — 新增：${added} — 更新：${updated} — 移除：${removed} — 重排：${reordered}`,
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
};
/** The report header's status words. */
const ZH_STATUS = {
    completed: '已完成',
    partial: '部分完成',
    failed: '未通过',
};
/** The task row's status words. */
const ZH_TASK_STATUS = {
    verified: '已验证',
    failed: '未通过',
    blocked: '被阻塞',
};
/** Where the plan came from. */
const ZH_PLAN_SOURCE = {
    caller: '调用方给的',
    planner: '规划出来的',
    fallback: '降级后的',
    unavailable: '没有计划',
};
/** Who has to fix a failure. */
const ZH_CATEGORY = {
    infrastructure: '基础设施',
    quality: '质量',
    configuration: '配置',
    cancelled: '取消',
    unknown: '未分类',
};
/** The failure class, in the reader's words. */
const ZH_FAILURE_CLASS = {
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
};
/** What ended a run. */
const ZH_STOP_CAUSE = {
    unloaded: '插件被卸载',
    caller: '调用方取消',
    deadline: '到时',
    engine: '内部错误',
};
/** A test or command row's status. */
const ZH_COMMAND_STATUS = {
    passed: '通过',
    failed: '未通过',
    not_run: '没跑',
};
/** A verifier's confidence word. */
const ZH_CONFIDENCE = {
    high: '高',
    medium: '中',
    low: '低',
};
/** A verifier's verdict word. */
const ZH_VERDICT = {
    pass: '通过',
    fail: '未通过',
};
/** The copy table, by language. */
export const REPORT_COPY = { zh: ZH, en: EN };
const EN_RECEIPT = {
    stillRunning: (runId, elapsed, statusTool) => `Workflow run ${runId} is still running (${elapsed}). Check its result with ${statusTool} using run_id=${runId}.`,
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
};
const ZH_RECEIPT = {
    stillRunning: (runId, elapsed, statusTool) => `工作流 ${runId} 还在跑（已 ${elapsed}）。用 ${statusTool} 查结果，run_id=${runId}。`,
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
};
/** The receipt copy table, by language. */
export const RECEIPT_COPY = { zh: ZH_RECEIPT, en: EN_RECEIPT };
//# sourceMappingURL=report-copy.js.map