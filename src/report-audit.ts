
import type { ReplanDecision } from './replan.js'
import { REPORT_COPY } from './report-copy.js'
import type { ReportCopy, ReportLang } from './report-copy.js'
import type {
  AttemptReport,
  DeadRouteEntry,
  ExecutionResult,
  NormalizedTask,
  RouteTrailEntry,
  TaskReport,
  VerificationResult,
  WorkflowReport,
} from './types.js'

export const AUDIT_MAX_CHARS = 96_000

const AUDIT_LINE_CHARS = 2_000

const ROLES = ['planner', 'worker', 'verifier', 'supervisor', 'synthesizer'] as const

function clip(value: string, max: number = AUDIT_LINE_CHARS): string {
  const compact = value.replace(/\s+/g, ' ').trim()
  return compact.length <= max ? compact : `${compact.slice(0, Math.max(0, max - 1))}…`
}

function ids(values: readonly string[], copy: ReportCopy): string {
  return values.length === 0 ? copy.audit.none : values.map(value => clip(value, 200)).join(', ')
}

function section(out: string[], indent: string, header: string, rows: readonly string[], copy: ReportCopy): void {
  if (rows.length === 0) return
  out.push(`${indent}${copy.audit.sectionHeading(header, rows.length)}`)
  for (const row of rows) out.push(`${indent}- ${row}`)
}

function callTrail(entry: RouteTrailEntry, copy: ReportCopy): string {
  const parts: string[] = [
    copy.audit.callRow(entry.role, entry.chainIndex, entry.attempt, clip(entry.route, 300)),
    copy.audit.outcome(entry.outcome !== 'failed', entry.failureClass ?? 'unknown'),
  ]
  if (entry.taskId !== undefined) parts.push(copy.audit.callTask(clip(entry.taskId, 200)))
  if (entry.reason !== undefined && entry.reason !== '') parts.push(clip(entry.reason))
  if (entry.queuedMs !== undefined && entry.queuedMs > 0) parts.push(copy.audit.callQueued(entry.queuedMs))
  if (entry.skippedBusy !== undefined && entry.skippedBusy.length > 0) {
    parts.push(copy.audit.callSkipped(entry.skippedBusy.map(label => clip(label, 300)).join(', ')))
  }
  return parts.join(' — ')
}

function deadRoute(entry: DeadRouteEntry, copy: ReportCopy): string {
  return copy.audit.deadRouteRow(clip(entry.route, 300), entry.class, entry.streak)
}

function execution(out: string[], indent: string, payload: ExecutionResult, copy: ReportCopy): void {
  out.push(`${indent}${copy.audit.execution(copy.audit.executionStatus(payload.status), clip(payload.summary))}`)
  const deeper = `${indent}  `
  section(out, deeper, copy.audit.deliverables, payload.deliverables.map(item =>
    `${clip(item.description, 600)} → ${clip(item.locator, 600)}`), copy)
  section(out, deeper, copy.audit.evidence, payload.evidence.map(item =>
    `${clip(item.claim)} ← ${clip(item.source, 600)}`), copy)
  section(out, deeper, copy.audit.tests, payload.testsRun.map(item =>
    `[${copy.audit.commandStatus(item.status)}] ${clip(item.command, 600)}${item.detail === '' ? '' : ` — ${clip(item.detail, 600)}`}`), copy)
  section(out, deeper, copy.audit.filesChanged, payload.filesChanged.map(item => clip(item, 600)), copy)
  section(out, deeper, copy.audit.executionUncertainties, payload.uncertainties.map(item => clip(item)), copy)
}

function verification(out: string[], indent: string, payload: VerificationResult, copy: ReportCopy): void {
  out.push(`${indent}${copy.audit.verification(copy.audit.verdict(payload.verdict), copy.audit.confidence(payload.confidence))}`)
  const deeper = `${indent}  `
  section(out, deeper, copy.audit.criteria, payload.criteria.map(item =>
    `[${copy.audit.met(item.met)}] ${clip(item.criterion, 600)} → ${clip(item.evidence)}`), copy)
  section(out, deeper, copy.audit.checkedEvidence, payload.checkedEvidence.map(item =>
    `${clip(item.kind, 200)} ${clip(item.locator, 600)} — ${clip(item.finding)}`), copy)
  section(out, deeper, copy.audit.commands, payload.commandsRun.map(item =>
    `[${copy.audit.commandStatus(item.status)}] ${clip(item.command, 600)}${item.detail === '' ? '' : ` — ${clip(item.detail, 600)}`}`), copy)
  section(out, deeper, copy.audit.issues, payload.issues.map(item => clip(item)), copy)
}

function attempt(out: string[], entry: AttemptReport, copy: ReportCopy): void {
  const head: string[] = [copy.audit.attempt(entry.attempt)]
  if (entry.route !== undefined) head.push(copy.audit.routeWord(clip(entry.route, 300)))
  if (entry.resubmitted === true) head.push(copy.audit.resubmit)
  if (entry.judgeRetried === true) head.push(copy.audit.judgeRetried)
  head.push(copy.audit.passed(entry.passed))
  out.push(`  ${head.join(' — ')}`)
  if (entry.execution !== null) execution(out, '    ', entry.execution, copy)
  if (entry.verification !== null) verification(out, '    ', entry.verification, copy)
  if (entry.failure !== undefined) {
    const category = entry.failure.category === undefined ? '' : ` (${copy.categoryWord(entry.failure.category)})`
    out.push(`  ${copy.audit.failure(copy.failureClassWord(entry.failure.class), category, clip(entry.failure.reason || copy.audit.noReason))}`)
  }
  if (entry.error !== undefined && entry.error !== '') out.push(`  ${copy.audit.attemptError(clip(entry.error))}`)
}

function task(out: string[], entry: TaskReport, copy: ReportCopy): void {
  out.push(copy.audit.task(entry.id, clip(entry.title, 200), entry.status))
  out.push(copy.audit.taskObjective(clip(entry.objective)))
  out.push(copy.audit.expectedOutput(clip(entry.expectedOutput)))
  out.push(copy.audit.acceptance(entry.acceptanceCriteria.length, entry.acceptanceCriteria.map(item => clip(item, 300)).join(' | ')))
  if (entry.context !== '') out.push(copy.audit.context(clip(entry.context)))
  if (entry.constraints.length > 0) out.push(copy.audit.constraints(entry.constraints.map(item => clip(item, 300)).join('; ')))
  if (entry.writesPaths === null) out.push(copy.audit.writesPaths(copy.audit.writesPathsUnlisted))
  else if (entry.writesPaths.length === 0) out.push(copy.audit.writesPaths(copy.audit.writesPathsNone))
  else out.push(copy.audit.writesPaths(entry.writesPaths.map(item => clip(item, 300)).join('; ')))
  if (entry.originGoalId !== undefined) out.push(copy.audit.originGoal(clip(entry.originGoalId, 200)))
  if (entry.error !== undefined && entry.error !== '') out.push(copy.audit.taskError(clip(entry.error)))
  for (const row of entry.attempts) attempt(out, row, copy)
}

function planTask(out: string[], entry: NormalizedTask, copy: ReportCopy): void {
  out.push(copy.audit.planTask(clip(entry.id, 64), clip(entry.title, 200), clip(entry.objective), clip(entry.expectedOutput)))
  const extras: string[] = []
  if (entry.acceptanceCriteria.length > 0) {
    extras.push(copy.audit.criteriaInline(entry.acceptanceCriteria.map(criterion => clip(criterion, 300)).join(' | ')))
  }
  if (entry.context !== '') extras.push(copy.audit.contextInline(clip(entry.context)))
  if (entry.constraints.length > 0) extras.push(copy.audit.constraintsInline(entry.constraints.map(item => clip(item, 300)).join('; ')))
  if (entry.writesPaths === undefined || entry.writesPaths === null) extras.push(copy.audit.writesPathsInlineUnlisted)
  else if (entry.writesPaths.length === 0) extras.push(copy.audit.writesPathsInlineNone)
  else extras.push(copy.audit.writesPathsInline(entry.writesPaths.map(item => clip(item, 300)).join('; ')))
  if (entry.wave !== undefined) extras.push(copy.audit.wave(entry.wave + 1))
  if (entry.dependsOn !== undefined && entry.dependsOn.length > 0) {
    extras.push(copy.audit.dependsOn(entry.dependsOn.map(item => clip(item, 200)).join(', ')))
  }
  if (entry.originGoalId !== undefined) extras.push(copy.audit.originGoalInline(clip(entry.originGoalId, 200)))
  if (extras.length > 0) out.push(`  ${extras.join('; ')}`)
}

function replan(entry: ReplanDecision, copy: ReportCopy): string {
  return copy.audit.replan(
    entry.version,
    entry.wave,
    entry.decision,
    clip(entry.reason || copy.audit.noReason),
    ids(entry.addedTaskIds, copy),
    ids(entry.updatedTaskIds, copy),
    ids(entry.removedTaskIds, copy),
    entry.reordered ? copy.audit.yes : copy.audit.no,
  )
}

export function renderAuditTrail(report: WorkflowReport, lang: ReportLang = 'en'): string {
  const copy = REPORT_COPY[lang]
  const plan: string[] = [`source=${report.plan.source}`, `tasks=${report.plan.tasks.length}`]
  if (report.plan.waves !== undefined) plan.push(`waves=${report.plan.waves.length}`)
  if (report.plan.version !== undefined) plan.push(`version=${report.plan.version}`)
  if (report.plan.error !== undefined && report.plan.error !== '') {
    plan.push(`planning error=${clip(report.plan.error)}`)
  }
  const out: string[] = [
    copy.audit.title,
    copy.audit.status(copy.statusWord(report.status)),
    copy.audit.objectiveFull(clip(report.objective)),
    copy.audit.schema(report.schemaVersion),
    copy.audit.plan(plan.join('; ')),
  ]
  if (report.plan.failure !== undefined && report.plan.failure !== null) {
    const category = report.plan.failure.category === undefined ? '' : ` (${copy.categoryWord(report.plan.failure.category)})`
    out.push(copy.audit.planFailure(copy.failureClassWord(report.plan.failure.class), category, clip(report.plan.failure.reason || copy.audit.noReason)))
  }
  if (report.plan.tasks.length > 0) {
    out.push(copy.audit.planSplits(report.plan.tasks.length))
    for (const item of report.plan.tasks) planTask(out, item, copy)
  }
  if (report.plan.waves !== undefined) {
    section(out, '', copy.audit.planWaves, report.plan.waves.map((wave, index) =>
      copy.audit.waveRow(index + 1, wave.length === 0 ? copy.audit.emptyWave : wave.map(id => clip(id, 64)).join(', '))), copy)
  }
  if (report.plan.replans !== undefined) {
    section(out, '', copy.audit.planReplans, report.plan.replans.map(row => replan(row, copy)), copy)
  }
  const limits: string[] = [
    `maxConcurrency=${report.limits.maxConcurrency}`,
    `maxRetries=${report.limits.maxRetries}`,
    `maxTasks=${report.limits.maxTasks}`,
    `maxTotalAgents=${report.limits.maxTotalAgents}`,
  ]
  if (report.limits.timeoutMs !== undefined) limits.push(`deadline=${report.limits.timeoutMs} ms`)
  if (report.limits.poolCapacity !== undefined) limits.push(`pool=${report.limits.poolCapacity}`)
  if (report.limits.effectiveConcurrency !== undefined) limits.push(`effective=${report.limits.effectiveConcurrency}`)
  if (report.limits.childTimeoutMs !== undefined) limits.push(`child budget=${report.limits.childTimeoutMs} ms`)
  out.push(copy.audit.limits(limits.join('; ')))
  out.push(copy.audit.chains(ROLES.map(role => `${role}=${report.routing[role].length === 0 ? copy.inherit : report.routing[role].join(' → ')}`).join('; ')))
  if (report.routes.length > 0) {
    out.push(copy.audit.calls(report.routes.length))
    for (const entry of report.routes) out.push(`- ${callTrail(entry, copy)}`)
  }
  const synthesis: string[] = [`mode=${report.synthesis.mode}`]
  if (report.synthesis.summary !== undefined) synthesis.push(`summary=${clip(report.synthesis.summary)}`)
  if (report.synthesis.error !== undefined) synthesis.push(`error=${clip(report.synthesis.error)}`)
  if (report.synthesis.review !== undefined) synthesis.push(`review=${clip(report.synthesis.review)}`)
  out.push(copy.audit.synthesis(synthesis.join('; ')))
  if (report.stop !== undefined) out.push(copy.audit.stopCause(copy.stopCauseWord(report.stop.cause)))
  if (report.guard !== undefined) {
    out.push(copy.audit.guardSettlement(report.guard.findings, report.guard.terminated))
  }
  if (report.guardian !== undefined && report.guardian.findings.length > 0) {
    section(out, '', copy.audit.guardianFindings, report.guardian.findings.map(finding =>
      copy.audit.guardianFindingRow(
        finding.seq,
        clip(finding.label, 200),
        finding.signal,
        finding.action,
        finding.atMs,
        clip(finding.reason),
      )), copy)
  }
  if (report.tasks.length > 0) {
    out.push(copy.audit.tasks(report.tasks.length))
    for (const entry of report.tasks) task(out, entry, copy)
  }
  if (report.deadRoutes !== undefined) {
    section(out, '', copy.audit.deadRoutes, report.deadRoutes.map(entry => deadRoute(entry, copy)), copy)
  }
  section(out, '', copy.audit.confirmed, report.confirmed.map(item =>
    `${item.taskId}: ${clip(item.criterion, 600)} → ${clip(item.evidence)}`), copy)
  section(out, '', copy.audit.incomplete, report.incomplete.map(item =>
    `${item.taskId}${item.category === undefined ? '' : ` (${copy.categoryWord(item.category)})`}: ${clip(item.reason)}`), copy)
  section(out, '', copy.audit.errors, report.errors.map(item =>
    `${item.phase}: ${clip(item.message)}${item.category === undefined ? '' : ` (${copy.categoryWord(item.category)})`}`), copy)
  section(out, '', copy.audit.uncertainties, report.uncertainties.map(item =>
    `${item.taskId}: ${clip(item.text)}`), copy)
  const text = out.join('\n')
  if (text.length <= AUDIT_MAX_CHARS) return `${text}\n${copy.audit.complete}`
  return `${text.slice(0, AUDIT_MAX_CHARS)}\n${copy.audit.truncatedAt(AUDIT_MAX_CHARS)}`
}