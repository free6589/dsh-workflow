/**
 * Audit-layer renderer: the complete machine record, on demand.
 *
 * `renderReport` renders the concise view every caller already parses; this
 * module renders *every* field of the validated `WorkflowReport` — plan
 * provenance, the wave partition, the boundary ledger, per-attempt outcomes,
 * verifier judgments, evidence, test commands, the full call trail, dead
 * routes, the limits and all five chains — so nothing the run captured is lost
 * at the display layer.
 *
 * The record is the validated report object: the host checks it with
 * `assertWorkflowReport`, the memory recorder archives it as structured events,
 * and it ships as the canonical tool result. Rendering here is a pure read, so a
 * trail that is never asked for is display-only and can never delete the record.
 *
 * The output deliberately avoids the exact line shapes `src/carryover.ts`
 * parses out of the report (`DSH Workflow: STATUS`, `Objective:`,
 * `Confirmed evidence:`, `Incomplete:`, `Uncertainties:`, `Final answer:`, and
 * the `- id: status (N attempts) — title` task rows), so an audit section
 * appended to a rendered report cannot corrupt the cross-round digest.
 */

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

/**
 * Upper bound on one audit trail. Generous by design — the point of the audit
 * layer is zero record loss — but not unbounded: a hostile or pathological
 * record cannot balloon the rendered message. When the bound fires, the trail
 * says so explicitly instead of ending silently.
 */
export const AUDIT_MAX_CHARS = 96_000

/** Per-line clip. Long record values stay visible up to this bound. */
const AUDIT_LINE_CHARS = 2_000

/**
 * Every role the record can carry a chain for, in the order the report names
 * them. `supervisor` sits before `synthesizer` because that is the order the
 * run calls them in — and because "every field" is false if a role that
 * inherits silently vanishes from the list.
 */
const ROLES = ['planner', 'worker', 'verifier', 'supervisor', 'synthesizer'] as const

/** Clip one record value onto a single bounded line. */
function clip(value: string, max: number = AUDIT_LINE_CHARS): string {
  const compact = value.replace(/\s+/g, ' ').trim()
  return compact.length <= max ? compact : `${compact.slice(0, Math.max(0, max - 1))}…`
}

/** Id list as one value: `none` says the run changed nothing there. */
function ids(values: readonly string[], copy: ReportCopy): string {
  return values.length === 0 ? copy.audit.none : values.map(value => clip(value, 200)).join(', ')
}

/**
 * Append one `header (count):` section with `- ` rows.
 *
 * Empty sections are skipped: nothing to show, and the closing note below still
 * certifies the trail covered the whole record.
 */
function section(out: string[], indent: string, header: string, rows: readonly string[], copy: ReportCopy): void {
  if (rows.length === 0) return
  out.push(`${indent}${copy.audit.sectionHeading(header, rows.length)}`)
  for (const row of rows) out.push(`${indent}- ${row}`)
}

/** Render one recorded child call with every diagnostic field it carried. */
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

/** Render one dead route: the label, the transport family, the streak. */
function deadRoute(entry: DeadRouteEntry, copy: ReportCopy): string {
  return copy.audit.deadRouteRow(clip(entry.route, 300), entry.class, entry.streak)
}

/** Render one attempt's executor payload: every field the worker declared. */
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

/** Render one attempt's verifier payload: every judgment and its evidence. */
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

/** Render one attempt: outcome, both payloads, the classified failure, the error. */
function attempt(out: string[], entry: AttemptReport, copy: ReportCopy): void {
  const head: string[] = [copy.audit.attempt(entry.attempt)]
  if (entry.route !== undefined) head.push(copy.audit.routeWord(clip(entry.route, 300)))
  // Both flags say how this attempt reached its payload, which the outcome alone
  // cannot: a resubmit is not a retry, and a re-fired judge did not re-run the work.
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

/** Render one task: its declared shape and the full attempt history. */
function task(out: string[], entry: TaskReport, copy: ReportCopy): void {
  out.push(copy.audit.task(entry.id, clip(entry.title, 200), entry.status))
  // Not the report's own `Objective:` prefix — `src/carryover.ts` compiles the
  // digest objective from any line with that prefix, so a task line would
  // overwrite the round's.
  // These row helpers carry their own two-space indent (the trail's task body is
  // one level in), so the caller must not add another.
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

/** Render one plan task: its declared shape and its schedule position. */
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
  // The scheduler reads both of these; a record that drops them cannot explain
  // why a task ran where it ran. `assertWorkflowReport` does not echo them onto
  // the validated plan today, so they appear only when the record carries them.
  if (entry.wave !== undefined) extras.push(copy.audit.wave(entry.wave + 1))
  if (entry.dependsOn !== undefined && entry.dependsOn.length > 0) {
    extras.push(copy.audit.dependsOn(entry.dependsOn.map(item => clip(item, 200)).join(', ')))
  }
  if (entry.originGoalId !== undefined) extras.push(copy.audit.originGoalInline(clip(entry.originGoalId, 200)))
  if (extras.length > 0) out.push(`  ${extras.join('; ')}`)
}

/** Render one wave-boundary decision: what it saw, what it changed. */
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

/**
 * Render the complete technical record of a validated report.
 *
 * Deterministic, pure, and ordered like the report itself. Bounded by
 * {@link AUDIT_MAX_CHARS}; a truncated trail ends with an explicit marker
 * naming the bound and pointing at the record object, never a silent cut.
 *
 * @param report - the validated report whose record is rendered in full.
 * @param lang - language of the trail's scaffolding. Default `en`, which is the
 *   exact text this module printed before it had a language at all.
 * @returns the audit trail text.
 */
export function renderAuditTrail(report: WorkflowReport, lang: ReportLang = 'en'): string {
  const copy = REPORT_COPY[lang]
  // The plan summary is a data line, not prose: its keys and values stay in the
  // record's own vocabulary in both languages, like `Limits:` and `Chains:` below.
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
  // P1-5: the host's shared subagent pool is the ceiling maxConcurrency has to
  // fit under; say which one was in force, and the width it left the run when it
  // bound. A run that was narrowed by the pool must not read like a run that
  // simply chose to be narrower.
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
  // The run-level settlement the answer states in prose, as data.
  if (report.stop !== undefined) out.push(copy.audit.stopCause(copy.stopCauseWord(report.stop.cause)))
  if (report.guard !== undefined) {
    out.push(copy.audit.guardSettlement(report.guard.findings, report.guard.terminated))
  }
  // The findings behind that count (item 12). The settlement line says how many;
  // these rows say what each one was — which child, which liveness signal, what
  // the guardian did about it — so a run that only finished because it was rescued
  // no longer reads like a run that met no trouble. Two shapes are avoided on
  // purpose: no `- id: status (N attempts) — title` row and no carry-over section
  // header, so nothing above can be re-parsed out of these rows.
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