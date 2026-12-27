import { appendPluginRecord } from '@deepseek-ai/dsh-session-store';
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { getSyncedWebUiLanguage, namingLanguageFromSettings, taskGroupTitle } from './naming.js';
import { FIXED_MAX_ACTIVE_RUNS, FIXED_MAX_ACTIVE_RUNS_TOTAL, FIXED_RECORD_LIMIT, FIXED_RECORD_RUNS, FIXED_SHOW_DIAGNOSTICS, FIXED_SHOW_PROGRESS, FIXED_UNLOAD_DRAIN_MS, FIXED_UNLOAD_DRAIN_QUIET_MS, FIXED_UNLOAD_DRAIN_STEP_MS, MAX_TIMER_DELAY_MS, } from './config.js';
import { BackgroundRuns } from './background.js';
import { buildWorkflowRequest } from './script.js';
import { inheritanceForSession } from './carryover.js';
import { childOutcomeCause, childOutcomeLog, subagentPoolCapacity, teamWorkflowEngine, workflowEngineMaxTotalAgents } from './team-engine.js';
import { reclassifyNullCollapses } from './child-outcomes.js';
import { createCheckpointRecorder, findResumableCheckpoint, unloadCheckpointRecorders, resumeCarryover } from './checkpoint/wiring.js';
import { createRunGuardian, guardianChildBudgetMs, guardianReportFindings, openRunGuardianChildren, unloadRunGuardians } from './guardian.js';
import { deliverReport } from './delivery/index.js';
import { assertWorkflowReport, failureReport, guardOf, shippedSummaryDraft, summaryGateOutcome } from './report.js';
import { appendUnloadNotice, boundPlanAnnounceTasks, callSiteFrames, classifyDisposeTrigger, createWorkflowProgressRecorder, PLAN_ANNOUNCE_MARKER, PROGRESS_GUARDIAN_END, PROGRESS_GUARDIAN_FINDING, PROGRESS_GUARDIAN_START, progressStopReason, recordDispose, recordRouting, } from './records.js';
import { createMemoryArchiver, memberFromEnd, memberFromStart, roundArchiveEvidence, roundArchiveSummary } from './memory/recorder.js';
import { redactDeep, redactError, redactSecrets } from './redact.js';
import { closeSteering, mintSteeringToken, openSteering } from './steering.js';
import { countOf } from './plural.js';
export function armRunDeadline(deadlineMs, onDeadline) {
    if (!Number.isFinite(deadlineMs) || deadlineMs <= 0)
        return undefined;
    let remaining = Math.floor(deadlineMs);
    let cancelled = false;
    let timer;
    const schedule = () => {
        if (cancelled)
            return;
        const slice = Math.min(remaining, MAX_TIMER_DELAY_MS);
        remaining -= slice;
        timer = setTimeout(() => {
            timer = undefined;
            if (remaining <= 0) {
                onDeadline();
                return;
            }
            schedule();
        }, slice);
        timer.unref?.();
    };
    schedule();
    return () => {
        cancelled = true;
        if (timer !== undefined)
            clearTimeout(timer);
        timer = undefined;
    };
}
export function createActiveState() {
    return {
        disposed: false,
        pending: 0,
        createdAt: Date.now(),
        controller: new AbortController(),
        runs: new Set(),
        active: new Map(),
        starting: new Map(),
        background: new BackgroundRuns(),
    };
}
export function formatElapsed(ms) {
    const bounded = Math.max(0, Math.trunc(ms));
    if (bounded < 1_000)
        return `${bounded}ms`;
    const totalSeconds = Math.trunc(bounded / 1_000);
    const hours = Math.trunc(totalSeconds / 3_600);
    const minutes = Math.trunc((totalSeconds % 3_600) / 60);
    const seconds = totalSeconds % 60;
    if (hours > 0)
        return `${hours}h${String(minutes).padStart(2, '0')}m`;
    if (minutes > 0)
        return `${minutes}m${String(seconds).padStart(2, '0')}s`;
    return `${seconds}s`;
}
const UNKNOWN_SESSION = 'unknown-session';
function sessionIdOf(agent) {
    const session = sessionOfAgent(agent);
    if (session === undefined)
        return UNKNOWN_SESSION;
    const id = String(session.id ?? '');
    return id === '' ? UNKNOWN_SESSION : id;
}
function runsOfSession(state, sessionId) {
    const infos = [];
    for (const info of state.active.values()) {
        if (info.sessionId === sessionId)
            infos.push(info);
    }
    return infos.sort((left, right) => left.startedAtMs - right.startedAtMs);
}
export function activeCountOfSession(state, sessionId) {
    return (state.starting.get(sessionId) ?? 0) + runsOfSession(state, sessionId).length;
}
export function configRouteLabels(config) {
    const out = [];
    const seen = new Set();
    for (const role of ['planner', 'worker', 'verifier', 'supervisor', 'synthesizer']) {
        for (const route of config.roles[role] ?? []) {
            const model = typeof route.model === 'string' ? route.model.trim() : '';
            if (model === '')
                continue;
            const provider = typeof route.provider === 'string' ? route.provider.trim() : '';
            const label = provider === '' ? model : `${provider}/${model}`;
            if (seen.has(label))
                continue;
            seen.add(label);
            out.push(label.slice(0, 120));
            if (out.length >= 64)
                return out;
        }
    }
    return out;
}
export function snapshotBusyRoutes(state) {
    const infos = [...state.active.values()].sort((left, right) => left.startedAtMs - right.startedAtMs);
    const out = [];
    const seen = new Set();
    for (const info of infos) {
        for (const label of info.routes ?? []) {
            if (typeof label !== 'string')
                continue;
            const trimmed = label.trim().slice(0, 120);
            if (trimmed === '' || seen.has(trimmed))
                continue;
            seen.add(trimmed);
            out.push(trimmed);
            if (out.length >= 64)
                return out;
        }
    }
    return out;
}
function describeHolder(info, now) {
    return `run ${info.runId} (running ${formatElapsed(now - info.startedAtMs)})`;
}
export function workflowLabel(config) {
    return config.toolName;
}
export function writesPathsForPhase(tasks, phase) {
    if (tasks === null)
        return [];
    const match = /(?:任务|Task)\s*(\d+)/.exec(phase);
    if (match === null)
        return [];
    const paths = tasks[Number(match[1]) - 1]?.writesPaths;
    return Array.isArray(paths) ? paths.filter((entry) => typeof entry === 'string') : [];
}
function unloadNoticeText(record, interrupted) {
    const runs = interrupted === 1 ? '1 workflow run' : `${interrupted} workflow runs`;
    const cause = record.signals.length > 0
        ? `Cause: the process is shutting down (${record.signals.join(', ')}), so this is not a deadline, not a manual stop and not a plugin setting.`
        : 'Cause: the plugin was unloaded inside a running process (a settings toggle, a reload or an upgrade);'
            + ' the host does not disclose which, and the disposal call path is recorded in this session for whoever asks.';
    const drained = record.drain === undefined
        ? ''
        : ` Before cancelling, it waited ${formatElapsed(record.drain.waitedMs)} for ${record.drain.openAtStart} `
            + `${countOf(record.drain.openAtStart, 'subagent call')} in flight (${record.drain.openAtEnd} ${record.drain.openAtEnd === 1 ? 'was' : 'were'} still open when the window closed`
            + (record.drain.runsSettled === 0 ? '' : `, and ${countOf(record.drain.runsSettled, 'run')} finished inside it`)
            + ').';
    return [
        `[dsh-workflow] The plugin was unloaded while this session had ${runs} in flight, so that work was cancelled.`,
        cause,
        drained,
        'This notice is written once, at unload time. Messages sent until the plugin is enabled again are answered',
        'directly and are no longer forced through the mandatory workflow.',
    ].filter(line => line !== '').join(' ');
}
function defaultDrainSleep(ms) {
    return new Promise(resolve => {
        const timer = setTimeout(resolve, ms);
        timer.unref?.();
    });
}
function drainMs(value, fallback, min) {
    const parsed = typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : fallback;
    return Math.max(min, parsed);
}
function drainPolicyOf(overrides) {
    return {
        maxMs: drainMs(overrides?.maxMs, FIXED_UNLOAD_DRAIN_MS, 0),
        quietMs: drainMs(overrides?.quietMs, FIXED_UNLOAD_DRAIN_QUIET_MS, 0),
        stepMs: drainMs(overrides?.stepMs, FIXED_UNLOAD_DRAIN_STEP_MS, 25),
    };
}
async function drainInFlightChildren(state, runsAtStart, policy, probe, sleep, logger) {
    const idle = { engaged: false, waitedMs: 0, openAtStart: 0, openAtEnd: 0, runsSettled: 0, deadlineHit: false };
    if (policy.maxMs <= 0)
        return idle;
    let openAtStart = 0;
    try {
        openAtStart = probe(state);
    }
    catch {
        return idle;
    }
    if (openAtStart <= 0)
        return idle;
    const startedAt = Date.now();
    const maxSteps = Math.max(1, Math.ceil(policy.maxMs / policy.stepMs));
    const quietSteps = Math.max(1, Math.ceil(policy.quietMs / policy.stepMs));
    logger.info?.(`dsh-workflow: unloading with ${openAtStart} subagent call(s) in flight; ` +
        `waiting up to ${formatElapsed(policy.maxMs)} for them to settle before cancelling`);
    let open = openAtStart;
    let quiet = 0;
    let steps = 0;
    while (steps < maxSteps) {
        try {
            await sleep(policy.stepMs);
        }
        catch {
            break;
        }
        steps += 1;
        try {
            open = probe(state);
        }
        catch {
            break;
        }
        if (open > 0) {
            quiet = 0;
            continue;
        }
        if (state.runs.size === 0)
            break;
        quiet += 1;
        if (quiet >= quietSteps)
            break;
    }
    return {
        engaged: true,
        waitedMs: Math.max(0, Date.now() - startedAt),
        openAtStart,
        openAtEnd: open,
        runsSettled: Math.max(0, runsAtStart - state.runs.size),
        deadlineHit: open > 0,
    };
}
export async function disposeActiveState(state, context = {}) {
    const logger = context.logger ?? { warn: () => { } };
    const now = Date.now();
    state.disposed = true;
    state.unloadedAt = now;
    const runs = [...state.runs];
    const entries = runs
        .map(run => ({ run, info: state.active.get(run) }))
        .filter((entry) => entry.info !== undefined);
    const infos = entries.map(entry => entry.info);
    const record = {
        v: 1,
        at: new Date(now).toISOString(),
        uptimeMs: Math.max(0, now - state.createdAt),
        signals: [...state.signals ?? []],
        trigger: classifyDisposeTrigger(context.callSite ?? '', state.signals ?? []),
        callSite: callSiteFrames(context.callSite),
        activeRuns: runs.length,
        pending: state.pending,
        runs: infos
            .map((info) => ({
            runId: info.runId,
            ...info.sessionId === UNKNOWN_SESSION ? {} : { sessionId: info.sessionId },
            startedAtMs: info.startedAtMs,
            elapsedMs: Math.max(0, now - info.startedAtMs),
        }))
            .sort((left, right) => left.startedAtMs - right.startedAtMs)
            .slice(0, 32),
        notices: 0,
    };
    const drain = record.signals.length > 0
        ? { engaged: false, waitedMs: 0, openAtStart: 0, openAtEnd: 0, runsSettled: 0, deadlineHit: false }
        : await drainInFlightChildren(state, runs.length, drainPolicyOf(context.drain), context.openChildren ?? openRunGuardianChildren, context.sleep ?? defaultDrainSleep, logger);
    if (drain.engaged) {
        record.drain = {
            waitedMs: drain.waitedMs,
            openAtStart: drain.openAtStart,
            openAtEnd: drain.openAtEnd,
            runsSettled: drain.runsSettled,
            deadlineHit: drain.deadlineHit,
        };
    }
    const remaining = [...state.runs];
    const liveRuns = new Set(remaining);
    const bySession = new Map();
    for (const entry of entries) {
        const bucket = bySession.get(entry.info.sessionId)
            ?? { ...entry.info.session === undefined ? {} : { session: entry.info.session }, interrupted: 0 };
        if (liveRuns.has(entry.run))
            bucket.interrupted += 1;
        bySession.set(entry.info.sessionId, bucket);
    }
    if (bySession.size === 0) {
        logger.info?.(`dsh-workflow: disposed with no active run (trigger=${record.trigger}, uptime=${formatElapsed(record.uptimeMs)})`);
    }
    else {
        const interrupted = remaining.length;
        logger.warn(`dsh-workflow: disposing with ${record.activeRuns} active and ${record.pending} starting run(s) ` +
            `(trigger=${record.trigger}, uptime=${formatElapsed(record.uptimeMs)}, sessions=${bySession.size})` +
            (drain.engaged
                ? `; waited ${formatElapsed(drain.waitedMs)} for ${drain.openAtStart} in-flight subagent call(s) `
                    + `(${drain.openAtEnd} still open, ${drain.runsSettled} run(s) settled inside the window)`
                : '') +
            (interrupted === 0
                ? '; nothing is left to cancel'
                : '; the remaining runs are cancelled and each affected session receives one interruption notice'));
        let notices = 0;
        for (const [sessionId, entry] of bySession) {
            const scoped = {
                ...record,
                runs: record.runs.filter(run => run.sessionId === sessionId),
                notices: 0,
            };
            if (entry.interrupted === 0) {
                recordDispose(entry.session, scoped, logger);
                continue;
            }
            const wrote = appendUnloadNotice(entry.session, unloadNoticeText(scoped, entry.interrupted), logger);
            if (wrote)
                notices += 1;
            recordDispose(entry.session, { ...scoped, notices: wrote ? 1 : 0 }, logger);
        }
        record.notices = notices;
    }
    try {
        const described = await unloadCheckpointRecorders(state, 'the plugin was unloaded while the run was in flight', logger);
        if (described > 0) {
            logger.info?.(`dsh-workflow: wrote ${described} unload checkpoint(s) before cancelling ${runs.length} run(s)`);
        }
    }
    catch (error) {
        logger.warn(`checkpoint unload hook failed: ${redactError(error)}`);
    }
    state.controller.abort('dsh-workflow plugin unloaded');
    state.background.shutdown();
    state.runs.clear();
    state.active.clear();
    state.starting.clear();
    await Promise.allSettled(remaining.map(async (run) => {
        try {
            run.cancel('dsh-workflow plugin unloaded');
        }
        catch (error) {
            logger.warn(`run cancel failed during unload: ${redactError(error)}`);
        }
        await run.dispose();
    }));
    try {
        const guardians = unloadRunGuardians(state);
        if (guardians > 0) {
            logger.info?.(`dsh-workflow: disposed ${guardians} workflow guardian(s) during unload`);
        }
    }
    catch (error) {
        logger.warn(`guardian unload failed: ${redactError(error)}`);
    }
    return record;
}
export function anySignal(signals) {
    const anyFn = AbortSignal.any;
    if (typeof anyFn === 'function')
        return { signal: anyFn(signals), dispose: () => { } };
    const controller = new AbortController();
    const abort = () => controller.abort();
    const bound = [];
    for (const signal of signals) {
        if (signal.aborted) {
            abort();
            break;
        }
        signal.addEventListener('abort', abort, { once: true });
        bound.push(signal);
    }
    return {
        signal: controller.signal,
        dispose: () => {
            for (const signal of bound)
                signal.removeEventListener('abort', abort);
        },
    };
}
function sessionOfAgent(agent) {
    try {
        return agent.session;
    }
    catch {
        return undefined;
    }
}
export function progressNamingLanguage(ctx) {
    try {
        const get = ctx.get;
        if (typeof get !== 'function')
            return getSyncedWebUiLanguage() ?? 'zh';
        const settings = get.call(ctx, 'settings');
        if (settings === undefined || typeof settings.describe !== 'function')
            return getSyncedWebUiLanguage() ?? 'zh';
        const fromSettings = namingLanguageFromSettings(settings.describe({ redactSecrets: true }));
        return getSyncedWebUiLanguage() ?? fromSettings;
    }
    catch {
        return getSyncedWebUiLanguage() ?? 'zh';
    }
}
export function parsePlanAnnounce(line) {
    if (!line.startsWith(PLAN_ANNOUNCE_MARKER))
        return undefined;
    const payload = line.slice(PLAN_ANNOUNCE_MARKER.length).trim();
    if (payload === '')
        return undefined;
    let parsed;
    try {
        parsed = JSON.parse(payload);
    }
    catch {
        return undefined;
    }
    if (!Array.isArray(parsed))
        return undefined;
    const tasks = [];
    for (const entry of parsed) {
        if (entry === null || typeof entry !== 'object')
            return undefined;
        const { id, phase } = entry;
        if (typeof id !== 'string' || typeof phase !== 'string')
            return undefined;
        tasks.push({ id, phase });
    }
    return boundPlanAnnounceTasks(tasks);
}
function repairStoppedShape(value) {
    if (typeof value !== 'object' || value === null)
        return { value, notStarted: [] };
    const root = value;
    if (!Array.isArray(root.tasks))
        return { value, notStarted: [] };
    const notStarted = [];
    const tasks = root.tasks.map(item => {
        if (typeof item !== 'object' || item === null)
            return item;
        const attempts = item.attempts;
        if (Array.isArray(attempts) && attempts.length > 0)
            return item;
        const id = String(item.id ?? '');
        if (id !== '')
            notStarted.push(id);
        return {
            ...item,
            attempts: [{
                    attempt: 1,
                    execution: null,
                    verification: null,
                    passed: false,
                    error: 'not started: the run was stopped before this task began',
                }],
        };
    });
    const incomplete = Array.isArray(root.incomplete) ? [...root.incomplete] : [];
    for (const item of tasks) {
        if (typeof item !== 'object' || item === null)
            continue;
        const reportTask = item;
        if (reportTask.status !== 'failed' && reportTask.status !== 'blocked')
            continue;
        const id = String(reportTask.id ?? '');
        if (id === '')
            continue;
        const listed = incomplete.some(entry => {
            if (typeof entry !== 'object' || entry === null)
                return false;
            const row = entry;
            return String(row.taskId ?? '') === id && typeof row.reason === 'string' && row.reason !== '';
        });
        if (listed)
            continue;
        const error = typeof reportTask.error === 'string' && reportTask.error !== '' ? reportTask.error : '';
        incomplete.push({
            taskId: id,
            reason: error === '' ? 'the run was stopped before this task produced a result' : error,
            category: 'cancelled',
        });
    }
    return { value: { ...value, tasks, incomplete }, notStarted };
}
export function keepCancelledWork(value, objective, config, phase, message) {
    if (value === undefined || value === null)
        return undefined;
    let kept;
    let notStarted = [];
    try {
        const repaired = repairStoppedShape(value);
        notStarted = repaired.notStarted;
        kept = assertWorkflowReport(repaired.value, objective, config);
    }
    catch {
        return undefined;
    }
    const tasks = kept.tasks.map(reportTask => {
        if (reportTask.status === 'verified')
            return reportTask;
        if (reportTask.status === 'blocked') {
            return reportTask.error === undefined || reportTask.error === ''
                ? { ...reportTask, error: 'blocked: an upstream task did not verify, so this task did not run' }
                : reportTask;
        }
        const started = !notStarted.includes(reportTask.id);
        const reason = started
            ? 'interrupted: the run was stopped before this task produced a verified result'
            : 'not started: the run was stopped before this task began';
        const existing = reportTask.error ?? '';
        return {
            ...reportTask,
            status: 'failed',
            attempts: reportTask.attempts,
            error: existing === '' ? reason : `${existing} (${reason})`,
        };
    });
    const unfinished = tasks.filter(reportTask => reportTask.status !== 'verified');
    const listed = new Set(kept.incomplete.map(item => item.taskId));
    const incomplete = [
        ...kept.incomplete,
        ...unfinished.filter(reportTask => !listed.has(reportTask.id)).map(reportTask => ({
            taskId: reportTask.id,
            reason: reportTask.error === undefined || reportTask.error === '' ? 'the run was stopped before this task finished' : reportTask.error,
            category: 'cancelled',
        })),
    ];
    return redactDeep({
        ...kept,
        status: tasks.some(reportTask => reportTask.status === 'verified') ? 'partial' : 'failed',
        tasks,
        incomplete: incomplete.length > 0
            ? incomplete
            : [{ taskId: 'workflow', reason: message, category: 'cancelled' }],
        errors: [...kept.errors, { phase, message, category: 'cancelled' }],
    });
}
export function assertRunCapacity(state, config, agent) {
    const sessionId = sessionIdOf(agent);
    const sessionActive = activeCountOfSession(state, sessionId);
    if (sessionActive >= FIXED_MAX_ACTIVE_RUNS) {
        const now = Date.now();
        const holders = runsOfSession(state, sessionId).map(info => describeHolder(info, now));
        throw new Error(workflowLabel(config) + ' already has ' + sessionActive + ' active run(s) in this session; ' +
            'maxActiveRuns is ' + FIXED_MAX_ACTIVE_RUNS + ' per session' +
            (holders.length === 0 ? '' : ' (holding: ' + holders.slice(0, 3).join(', ') + ')'));
    }
    const totalActive = state.runs.size + state.pending;
    if (totalActive >= FIXED_MAX_ACTIVE_RUNS_TOTAL) {
        const now = Date.now();
        const holders = [];
        const seen = new Set();
        for (const info of [...state.active.values()].sort((left, right) => left.startedAtMs - right.startedAtMs)) {
            if (seen.has(info.sessionId))
                continue;
            seen.add(info.sessionId);
            const count = runsOfSession(state, info.sessionId).length;
            holders.push('session ' + info.sessionId + ' (' + count + ' run(s), oldest ' + formatElapsed(now - info.startedAtMs) + ')');
        }
        throw new Error(workflowLabel(config) + ' already has ' + totalActive + ' active run(s) across ' +
            (seen.size || 'several') + ' session(s); ' +
            'maxActiveRunsTotal is ' + FIXED_MAX_ACTIVE_RUNS_TOTAL +
            (holders.length === 0 ? '' : ' (holding: ' + holders.slice(0, 3).join(', ') + ')'));
    }
}
export const DEFAULT_CANCEL_SETTLE_MS = 15_000;
export async function runWorkflow(options) {
    const { ctx, config, state, logger, agent, objective } = options;
    if (state.disposed)
        throw new Error(`${workflowLabel(config)} is unavailable: plugin has been unloaded`);
    const callerTasks = options.callerTasks;
    const mode = options.failureMode ?? 'throw';
    const busyHint = snapshotBusyRoutes(state);
    const sessionId = sessionIdOf(agent);
    assertRunCapacity(state, config, agent);
    const callerSeed = options.carryover !== undefined && options.carryover.trim() !== '' ? options.carryover : undefined;
    const resumed = callerSeed !== undefined || sessionIdOf(agent) === 'unknown-session' || options.resumeLister === 'skip'
        ? undefined
        : await findResumableCheckpoint({
            logger,
            sessionId: sessionIdOf(agent),
            ...options.resumeLister === undefined ? {} : { lister: options.resumeLister },
        });
    const carryover = resumeCarryover(options.carryover, resumed);
    if (resumed !== undefined && carryover !== options.carryover) {
        logger.info?.(`dsh-workflow resume: continuing ${resumed.decision.runId} ` +
            `(${resumed.decision.unfinished.length} unfinished task(s): ${resumed.decision.unfinished.join(', ')})`);
    }
    const inheritance = inheritanceForSession(sessionOfAgent(agent));
    const steeringSession = options.steering !== undefined && config.replan
        ? options.steering.sessionId.trim()
        : '';
    const steeringToken = steeringSession === '' ? undefined : mintSteeringToken();
    const namingLanguage = progressNamingLanguage(ctx);
    const request = buildWorkflowRequest(objective, callerTasks, config, namingLanguage, carryover, busyHint, inheritance, steeringToken, options.captainBrief, workflowEngineMaxTotalAgents(ctx), subagentPoolCapacity(ctx, agent));
    const timeoutController = new AbortController();
    let timedOut = false;
    const deadlineMs = config.timeoutMs;
    const deadlineArmed = deadlineMs > 0;
    let hitDeadline;
    const deadline = new Promise(resolve => { hitDeadline = () => resolve('deadline'); });
    const cancelDeadline = deadlineArmed
        ? armRunDeadline(deadlineMs, () => {
            timedOut = true;
            timeoutController.abort();
            hitDeadline?.();
        })
        : undefined;
    const combined = anySignal([state.controller.signal, timeoutController.signal, ...options.signals ?? []]);
    const signal = combined.signal;
    let removeCallerAbort;
    const callerCancelled = new Promise(resolve => {
        const onAbort = () => {
            if (!timedOut)
                resolve('cancelled');
        };
        if (signal.aborted)
            onAbort();
        else {
            signal.addEventListener('abort', onAbort, { once: true });
            removeCallerAbort = () => signal.removeEventListener('abort', onAbort);
        }
    });
    const categoryFor = (cause) => {
        if (cause === 'timeout' || cause === 'engine-error')
            return 'infrastructure';
        if (cause === 'cancelled' || cause === 'unloaded')
            return 'cancelled';
        return 'configuration';
    };
    const stopCauseOf = (cause) => cause === 'unloaded' ? 'unloaded'
        : cause === 'cancelled' ? 'caller'
            : cause === 'timeout' ? 'deadline'
                : cause === 'engine-error' ? 'engine'
                    : undefined;
    let lastReport;
    let lastCause;
    let guardSettlement;
    let inFlightNow = () => 0;
    const deliver = (report) => {
        const guard = guardOf(report);
        const inFlight = inFlightNow();
        return deliverReport(report, {
            diagnostics: FIXED_SHOW_DIAGNOSTICS,
            lang: namingLanguage,
            ...guard === undefined ? {} : { guard },
            ...inFlight === 0 ? {} : { inFlight },
        });
    };
    const settle = (report, cause) => {
        const stop = stopCauseOf(cause);
        const guard = guardSettlement?.();
        const guardianFindings = guard?.detail ?? [];
        return {
            ...report,
            ...stop === undefined ? {} : { stop: { cause: stop } },
            ...guard === undefined ? {} : { guard: { findings: guard.findings, terminated: guard.terminated } },
            ...guardianFindings.length === 0 ? {} : { guardian: { findings: guardianFindings } },
        };
    };
    const asReport = (phase, message, cause) => {
        const report = settle(redactDeep(failureReport(objective, config, phase, message, categoryFor(cause))), cause);
        lastReport = report;
        lastCause = cause;
        return { report, ok: false, cause, delivery: deliver(report) };
    };
    const timeout = (message) => asReport('Timeout', message, 'timeout');
    const failure = (phase, message, cause) => {
        if (mode === 'throw')
            throw new Error(`${workflowLabel(config)} ${cause}: ${message}`);
        return asReport(phase, message, cause);
    };
    if (signal.aborted) {
        return failure(state.disposed ? 'Unloaded' : 'Cancelled', state.disposed
            ? `${workflowLabel(config)} was cancelled before it started because the plugin was unloaded; no agent was launched`
            : `${workflowLabel(config)} was cancelled before it started, so no agent was launched`, state.disposed ? 'unloaded' : 'cancelled');
    }
    state.pending += 1;
    state.starting.set(sessionId, (state.starting.get(sessionId) ?? 0) + 1);
    let run;
    let cancelOnAbort;
    let removeStartupAbort;
    let settledStop;
    let reportStatus;
    const progressSession = FIXED_SHOW_PROGRESS ? sessionOfAgent(agent) : undefined;
    const progress = FIXED_SHOW_PROGRESS
        ? createWorkflowProgressRecorder(progressSession, logger)
        : undefined;
    const recordGuardianProgress = (type, data) => {
        if (progressSession === undefined || run === undefined)
            return;
        try {
            appendPluginRecord(progressSession, type, { runId: String(run.id), ...data });
        }
        catch (error) {
            logger.warn(`progress record dropped after ${type} append failed: ${redactError(error)}`);
        }
    };
    const stopProgressListeners = [];
    const childOutcomes = childOutcomeLog(ctx);
    const childOutcomeMark = childOutcomes.mark();
    const archiver = createMemoryArchiver({
        ctx,
        logger,
        ...sessionId === undefined ? {} : { sessionId },
        childCause: childId => childOutcomeCause(childOutcomes, childId),
    });
    const checkpoints = createCheckpointRecorder({
        eventSource: ctx,
        logger,
        state,
        objective,
        ...sessionId === undefined ? {} : { sessionId },
        limits: {
            maxConcurrency: config.maxConcurrency,
            maxRetries: config.maxRetries,
            maxTasks: config.maxTasks,
            timeoutMs: deadlineMs,
        },
        ...carryover === undefined || carryover.trim() === '' ? {} : { minContextDigest: carryover },
    });
    inFlightNow = () => checkpoints.stats.inFlight;
    const guardian = createRunGuardian({
        runId: '',
        childBudgetMs: guardianChildBudgetMs(deadlineMs, config.childTimeoutMs),
        logger,
        state,
        onFinding: finding => recordGuardianProgress(PROGRESS_GUARDIAN_FINDING, {
            seq: finding.seq,
            label: finding.label,
            signal: finding.signal,
            action: finding.action,
            reason: finding.reason,
            atMs: finding.atMs,
        }),
        writesPathsForPhase: (phase) => writesPathsForPhase(request.args.tasks, phase),
        fileHeartbeat: (writesPaths) => {
            if (writesPaths.length === 0)
                return undefined;
            const root = process.cwd();
            let freshest;
            for (const declared of writesPaths) {
                if (typeof declared !== 'string' || declared.trim() === '')
                    continue;
                const absolute = declared.startsWith('/') ? declared : join(root, declared);
                let mtimeMs;
                try {
                    const stat = statSync(absolute, { throwIfNoEntry: false });
                    if (stat === undefined)
                        continue;
                    mtimeMs = stat.mtimeMs;
                }
                catch {
                    continue;
                }
                if (mtimeMs === undefined || !Number.isFinite(mtimeMs))
                    continue;
                if (freshest === undefined || mtimeMs > freshest.atMs)
                    freshest = { path: declared, atMs: mtimeMs };
            }
            return freshest;
        },
        rescue: (childId, guidance) => {
            try {
                const subagents = ctx.subagents;
                if (subagents === undefined || subagents === null)
                    return;
                if (typeof subagents.sendMessage === 'function') {
                    const content = [{ type: 'text', text: 'Guardian recovery notice (your task is still running; do not abandon or restart active work): ' + guidance }];
                    const delivered = subagents.sendMessage(agent, childId, content, { signal: combined.signal });
                    if (delivered !== undefined && typeof delivered.catch === 'function') {
                        delivered.catch((error) => {
                            logger.warn(`workflow guardian rescue message not admitted for ${childId}: ${redactError(error)}`);
                        });
                    }
                }
            }
            catch (error) {
                logger.warn(`workflow guardian rescue executor failed for ${childId}: ${redactError(error)}`);
                throw error;
            }
        },
        sessionHeartbeat: (childId) => {
            try {
                const sessions = ctx.sessions
                    ?? ctx.get?.('sessions');
                const get = sessions?.get;
                if (typeof get !== 'function')
                    return undefined;
                const child = get.call(sessions, childId);
                if (child === undefined || child === null)
                    return undefined;
                const projections = ctx.sessionProjections;
                const stateOf = projections?.stateOf;
                if (typeof stateOf !== 'function')
                    return undefined;
                const timing = stateOf.call(projections, child, 'subagentTiming');
                const through = timing?.active?.through;
                return typeof through === 'number' && Number.isFinite(through) && through > 0
                    ? { atMs: through }
                    : undefined;
            }
            catch {
                return undefined;
            }
        },
    });
    let guardianSettlement;
    const listen = (register) => {
        try {
            const off = register();
            if (typeof off === 'function')
                stopProgressListeners.push(off);
        }
        catch (error) {
            logger.warn(`engine event subscription is unavailable: ${redactError(error)}`);
        }
    };
    if (typeof ctx.on === 'function') {
        if (progress !== undefined) {
            listen(() => ctx.on('workflow/agent-start', (info, member) => { progress.agentStart(String(info.id), member); }));
            listen(() => ctx.on('workflow/agent-end', (info, member) => { progress.agentEnd(String(info.id), member); }));
        }
        listen(() => ctx.on('workflow/agent-start', (info, member) => { archiver.agentStart(String(info.id), memberFromStart(member)); }));
        listen(() => ctx.on('workflow/agent-end', (info, member) => { archiver.agentEnd(String(info.id), memberFromEnd(member)); }));
        listen(() => ctx.on('workflow/agent-start', (info, member) => { guardian.agentStart(info, member); }));
        listen(() => ctx.on('workflow/agent-end', (info, member) => { guardian.agentEnd(info, member); }));
        listen(() => ctx.on('workflow/end', (info) => { guardian.runEnd(info); }));
        listen(() => ctx.on('workflow/phase', (info) => { guardian.runHeartbeat(info); }));
        listen(() => ctx.on('workflow/log', (info, message) => {
            guardian.runHeartbeat(info);
            if (typeof message !== 'string')
                return;
            if (message.includes('guardian rescue'))
                guardian.noteRescue(info, message);
            if (progress === undefined || !message.startsWith(PLAN_ANNOUNCE_MARKER))
                return;
            const announced = parsePlanAnnounce(message);
            if (announced !== undefined)
                progress.planAnnounce(String(info.id), announced);
        }));
    }
    const steering = steeringToken === undefined ? undefined : openSteering(steeringSession, steeringToken);
    try {
        try {
            const start = {
                script: request.script,
                meta: request.meta,
                args: request.args,
                parent: agent,
                signal,
                maxTotalAgents: request.maxTotalAgents,
            };
            const startingPromise = Promise.resolve().then(() => teamWorkflowEngine(ctx, logger).start(start));
            const startupCancelled = new Promise(resolve => {
                const onAbort = () => {
                    if (!timedOut)
                        resolve('cancelled');
                };
                if (signal.aborted)
                    onAbort();
                else {
                    signal.addEventListener('abort', onAbort, { once: true });
                    removeStartupAbort = () => signal.removeEventListener('abort', onAbort);
                }
            });
            const startup = deadlineArmed
                ? await Promise.race([
                    startingPromise.then(value => ({ kind: 'started', run: value }), error => ({ kind: 'error', error })),
                    deadline.then(() => ({ kind: 'deadline' })),
                    startupCancelled.then(() => ({ kind: 'cancelled' })),
                ])
                : await Promise.race([
                    startingPromise.then(value => ({ kind: 'started', run: value }), error => ({ kind: 'error', error })),
                    startupCancelled.then(() => ({ kind: 'cancelled' })),
                ]);
            if (startup.kind === 'deadline' || (startup.kind === 'cancelled' && timedOut)) {
                const reason = 'workflow deadline exceeded after ' + deadlineMs + ' ms during startup';
                void startingPromise.then(async (lateRun) => {
                    try {
                        await lateRun.cancel(reason);
                    }
                    catch (error) {
                        logger.warn('late workflow startup cancellation failed: ' + redactError(error));
                    }
                    try {
                        await lateRun.dispose();
                    }
                    catch (error) {
                        logger.warn('late workflow startup dispose failed: ' + redactError(error));
                    }
                }, () => { });
                return timeout('workflow exceeded the ' + deadlineMs + ' ms deadline during startup');
            }
            if (startup.kind === 'cancelled') {
                const reason = state.disposed
                    ? workflowLabel(config) + ' was unloaded during workflow startup'
                    : workflowLabel(config) + ' was cancelled by its caller during workflow startup';
                settledStop = 'cancelled';
                void startingPromise.then(async (lateRun) => {
                    try {
                        await lateRun.cancel(reason);
                    }
                    catch (error) {
                        logger.warn('late cancelled workflow startup cancellation failed: ' + redactError(error));
                    }
                    try {
                        await lateRun.dispose();
                    }
                    catch (error) {
                        logger.warn('late cancelled workflow startup dispose failed: ' + redactError(error));
                    }
                }, () => { });
                return failure(state.disposed ? 'Unloaded' : 'Cancelled', reason, state.disposed ? 'unloaded' : 'cancelled');
            }
            if (startup.kind === 'error') {
                if (timedOut)
                    return timeout('workflow exceeded the ' + deadlineMs + ' ms deadline during startup');
                if (signal.aborted) {
                    const reason = state.disposed
                        ? workflowLabel(config) + ' was unloaded during workflow startup'
                        : workflowLabel(config) + ' was cancelled by its caller during workflow startup';
                    settledStop = 'cancelled';
                    return failure(state.disposed ? 'Unloaded' : 'Cancelled', reason, state.disposed ? 'unloaded' : 'cancelled');
                }
                throw startup.error;
            }
            run = startup.run;
            progress?.runStart(run);
            const callerPlan = request.args.tasks;
            if (Array.isArray(callerPlan) && callerPlan.length > 0) {
                progress?.planAnnounce(run.id, callerPlan.map((task, index) => ({
                    id: task.id,
                    phase: taskGroupTitle(index + 1, task.title, namingLanguage),
                })));
            }
            recordGuardianProgress(PROGRESS_GUARDIAN_START, {
                armed: guardian.stats.armed,
                budgetMs: guardian.stats.budgetMs,
            });
            archiver.adopt(String(run.id), String(run.meta.name));
            checkpoints.adopt(run);
            guardian.adopt(run);
            guardSettlement = () => {
                const findings = guardian.findings;
                return {
                    findings: findings.length,
                    terminated: guardian.cancelled ? 1 : 0,
                    detail: guardianReportFindings(findings),
                };
            };
            if (state.disposed) {
                run.cancel('dsh-workflow plugin unloaded');
                settledStop = 'cancelled';
                return failure('Unloaded', `${workflowLabel(config)} was cancelled because the plugin was unloaded while the run was starting; the engine produced no report for it, and resending the same request continues from here`, 'unloaded');
            }
            state.runs.add(run);
            const owner = sessionOfAgent(agent);
            state.active.set(run, {
                runId: run.id,
                sessionId,
                ...owner === undefined ? {} : { session: owner },
                startedAtMs: Date.now(),
                routes: configRouteLabels(config),
            });
            const active = run;
            cancelOnAbort = () => {
                const reason = state.disposed
                    ? 'dsh-workflow plugin unloaded'
                    : timedOut
                        ? `workflow deadline exceeded after ${deadlineMs} ms`
                        : 'workflow cancelled by its caller';
                void active.cancel(reason);
            };
            signal.addEventListener('abort', cancelOnAbort, { once: true });
            if (signal.aborted)
                cancelOnAbort();
            if (timedOut) {
                run.cancel('workflow deadline exceeded during startup');
                settledStop = 'cancelled';
                return timeout(`workflow exceeded the ${deadlineMs} ms deadline and was cancelled`);
            }
        }
        finally {
            state.pending -= 1;
            const startingHere = (state.starting.get(sessionId) ?? 1) - 1;
            if (startingHere <= 0)
                state.starting.delete(sessionId);
            else
                state.starting.set(sessionId, startingHere);
        }
        const activeRun = run;
        const cancelSettleMs = options.cancelSettleMs ?? DEFAULT_CANCEL_SETTLE_MS;
        let raced;
        if (deadlineArmed) {
            raced = await Promise.race([activeRun.result, deadline]);
        }
        else {
            const aborted = await Promise.race([
                activeRun.result.then(() => false),
                callerCancelled.then(() => true),
            ]);
            if (!aborted) {
                raced = await activeRun.result;
            }
            else {
                let settleTimer;
                try {
                    const settled = await Promise.race([
                        activeRun.result.then(value => ({ kind: 'settled', value })),
                        new Promise(resolve => {
                            settleTimer = setTimeout(() => resolve({ kind: 'window' }), cancelSettleMs);
                        }),
                    ]);
                    if (settled.kind === 'settled') {
                        raced = settled.value;
                    }
                    else {
                        const phase = state.unloadedAt !== undefined ? 'Unloaded' : 'Cancelled';
                        const cause = state.unloadedAt !== undefined ? 'unloaded' : 'cancelled';
                        const message = state.unloadedAt !== undefined
                            ? `${workflowLabel(config)} was unloaded while the run was in flight and the engine did not settle within ${cancelSettleMs} ms; finished tasks could not be kept because the engine produced no result, and resending the same request continues from here`
                            : `${workflowLabel(config)} was cancelled by its caller and the engine did not settle within ${cancelSettleMs} ms; no engine report will arrive, so this report is the authoritative result, and resending the same request continues from here`;
                        settledStop = 'cancelled';
                        return asReport(phase, message, cause);
                    }
                }
                finally {
                    if (settleTimer !== undefined)
                        clearTimeout(settleTimer);
                }
            }
        }
        if (raced === 'deadline') {
            void activeRun.cancel(`workflow deadline exceeded after ${deadlineMs} ms`);
            settledStop = 'cancelled';
            return timeout(`workflow exceeded the ${deadlineMs} ms deadline and was cancelled; the engine had not settled, so this report is the authoritative result`);
        }
        const result = raced;
        settledStop = result.stopReason;
        if (timedOut) {
            return timeout(`workflow exceeded the ${deadlineMs} ms deadline and was cancelled`);
        }
        if (result.stopReason === 'completed') {
            try {
                const validated = assertWorkflowReport(result.value, objective, config);
                const repaired = reclassifyNullCollapses(validated, childOutcomes.since(childOutcomeMark));
                if (repaired > 0)
                    logger.warn(`null-collapse repair: ${repaired} report row(s) rewritten with the child's real failure cause`);
                const report = settle(redactDeep(validated));
                reportStatus = report.status;
                const finalDraft = shippedSummaryDraft(report.synthesis.review);
                if (run !== undefined && finalDraft !== undefined)
                    progress?.summaryFinal(run.id, finalDraft);
                const rejected = finalDraft === undefined ? summaryGateOutcome(report.synthesis.review) : undefined;
                if (run !== undefined && rejected !== undefined && rejected.kind === 'rejected') {
                    progress?.summaryRejected(run.id, { drafts: rejected.drafts, stage: rejected.stage, reason: rejected.reason });
                }
                if (FIXED_RECORD_RUNS) {
                    recordRouting(sessionOfAgent(agent), {
                        objective,
                        routing: report.routing,
                        synthesis: report.synthesis.mode,
                        routes: report.routes,
                    }, logger, FIXED_RECORD_LIMIT);
                }
                lastReport = report;
                lastCause = undefined;
                return { report, ok: true, delivery: deliver(report) };
            }
            catch (error) {
                const detail = redactError(error);
                logger.warn(`report validation failed: ${detail}`);
                return failure('Report validation', detail, 'report-invalid');
            }
        }
        if (result.stopReason === 'cancelled') {
            const phase = state.unloadedAt !== undefined ? 'Unloaded' : 'Cancelled';
            const message = state.unloadedAt !== undefined
                ? `${workflowLabel(config)} was cancelled because the plugin was unloaded (or upgraded) while the run was in flight ` +
                    `(not a deadline and not a manual stop); work already finished is kept, unfinished items are marked, and resending the same request continues from here`
                : `${workflowLabel(config)} was cancelled by its caller before the whole run finished; finished tasks are kept, unfinished ones are marked, and resending the same request continues from here`;
            const cause = state.unloadedAt !== undefined ? 'unloaded' : 'cancelled';
            const kept = keepCancelledWork(result.value, objective, config, phase, message);
            if (kept !== undefined) {
                reclassifyNullCollapses(kept, childOutcomes.since(childOutcomeMark));
                const report = settle(kept, cause);
                const keptDraft = shippedSummaryDraft(report.synthesis.review);
                if (run !== undefined && keptDraft !== undefined)
                    progress?.summaryFinal(run.id, keptDraft);
                const keptRejected = keptDraft === undefined ? summaryGateOutcome(report.synthesis.review) : undefined;
                if (run !== undefined && keptRejected !== undefined && keptRejected.kind === 'rejected') {
                    progress?.summaryRejected(run.id, { drafts: keptRejected.drafts, stage: keptRejected.stage, reason: keptRejected.reason });
                }
                lastReport = report;
                lastCause = cause;
                return { report, ok: false, cause, delivery: deliver(report) };
            }
            return failure(phase, message, cause);
        }
        const detail = redactSecrets(String(result.error ?? 'unknown workflow failure'));
        return failure('Engine error', detail, 'engine-error');
    }
    finally {
        if (steering !== undefined) {
            const unmerged = steering.queue.size;
            closeSteering(steering.token);
            if (unmerged > 0) {
                logger.warn(`steering: ${unmerged} demand(s) were queued after this run's last wave boundary and could not be merged into it`);
            }
        }
        cancelDeadline?.();
        if (cancelOnAbort !== undefined)
            signal.removeEventListener('abort', cancelOnAbort);
        try {
            guardianSettlement = guardian.finish(settledStop);
        }
        catch (error) {
            logger.warn(`workflow guardian finalisation failed: ${redactError(error)}`);
            guardian.dispose();
        }
        recordGuardianProgress(PROGRESS_GUARDIAN_END, {
            cancelled: guardianSettlement?.cancelled ?? guardian.cancelled,
            findingCount: guardianSettlement?.findings.length ?? guardian.findings.length,
        });
        if (run !== undefined)
            progress?.runEnd(run.id, progressStopReason(settledStop ?? 'error', reportStatus));
        progress?.dispose();
        if (run !== undefined) {
            archiver.round({
                runId: String(run.id),
                runName: String(run.meta.name),
                ...sessionId === undefined ? {} : { sessionId },
                objective,
                ...lastReport === undefined ? {} : { status: lastReport.status },
                ...lastCause === undefined ? {} : { cause: lastCause },
                summary: roundArchiveSummary(lastReport, lastCause),
                evidence: roundArchiveEvidence(lastReport),
            });
        }
        archiver.dispose();
        try {
            await checkpoints.finish({
                ...lastReport === undefined ? {} : { report: lastReport },
                ...settledStop === undefined ? {} : { stopReason: settledStop },
                ...lastCause === undefined ? {} : { cause: lastCause },
                ...state.unloadedAt === undefined ? {} : { unloaded: true },
            });
        }
        catch (error) {
            logger.warn(`checkpoint finalisation failed: ${redactError(error)}`);
            checkpoints.dispose();
        }
        for (const off of stopProgressListeners ?? [])
            off();
        removeStartupAbort?.();
        removeCallerAbort?.();
        combined.dispose();
        if (run !== undefined) {
            state.runs.delete(run);
            state.active.delete(run);
            try {
                await run.dispose();
            }
            catch (error) {
                logger.warn(`run disposal failed: ${redactError(error)}`);
            }
        }
    }
}
//# sourceMappingURL=run.js.map