import { appendPluginRecord } from '@deepseek-ai/dsh-session-store';
import { redactError, redactSecrets } from './redact.js';
import { boundContextSummary, createAssistantMessage, createUserMessage } from '@deepseek-ai/dsh-llm';
export const TERMINAL_RECORD = 'plugin:dsh-workflow/terminal';
export const ROUTING_RECORD = 'plugin:dsh-workflow/routing';
export const DISPOSE_RECORD = 'plugin:dsh-workflow/dispose';
const CALL_SITE_FRAMES = 12;
export function classifyDisposeTrigger(stack, signals = []) {
    if (signals.length > 0)
        return 'shutdown';
    const text = stack.toLowerCase();
    if (text.includes('plugin-manager') || text.includes('plugin_manager') || text.includes('pluginmanager'))
        return 'management';
    if (text.includes('cordis-plugin-loader') || text.includes('updatePlugin') || text.includes('plugin-loader'))
        return 'management';
    if (text.includes('sigterm') || text.includes('sigint') || text.includes('process.exit') || text.includes('beforeexit'))
        return 'shutdown';
    if (text.includes('vitest') || text.includes('node:internal/test') || text.includes('fakecontext'))
        return 'test';
    return 'unknown';
}
export function installShutdownProbe(state) {
    const process_ = globalThis.process;
    if (process_?.once === undefined)
        return () => { };
    const record = (signal) => () => {
        const signals = state.signals ?? (state.signals = []);
        if (!signals.includes(signal))
            signals.push(signal);
    };
    const signals = ['SIGTERM', 'SIGINT', 'SIGHUP'];
    const listeners = signals.map(signal => [signal, record(signal)]);
    for (const [signal, listener] of listeners)
        process_.once(signal, listener);
    return () => {
        for (const [signal, listener] of listeners)
            process_.off?.(signal, listener);
    };
}
export function callSiteFrames(stack, limit = CALL_SITE_FRAMES) {
    if (typeof stack !== 'string')
        return [];
    return stack
        .split('\n')
        .map(line => line.trim())
        .filter(line => line.startsWith('at '))
        .slice(0, limit)
        .map(line => ledgerText(line, 160));
}
const ROUTING_RECORD_LIMIT = 64;
const ROLES = ['planner', 'worker', 'verifier', 'supervisor', 'synthesizer'];
function counter(value, fallback) {
    const numeric = typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : fallback;
    return numeric < 0 ? fallback : numeric;
}
function ledgerText(value, max) {
    return redactSecrets(value).replace(/\s+/g, ' ').trim().slice(0, max);
}
export function recordRouting(session, entry, logger, limit = ROUTING_RECORD_LIMIT) {
    if (session === undefined)
        return;
    const cap = Math.max(0, Math.min(limit, ROUTING_RECORD_LIMIT));
    if (cap === 0)
        return;
    const safeRoute = (route) => ({
        role: ROLES.includes(route.role) ? route.role : 'worker',
        chainIndex: counter(route.chainIndex, 0),
        route: typeof route.route === 'string' ? route.route.slice(0, 160) : 'inherit',
        attempt: Math.max(1, counter(route.attempt, 1)),
        outcome: route.outcome === 'ok' ? 'ok' : 'failed',
        ...typeof route.failureClass === 'string' ? { failureClass: route.failureClass.slice(0, 60) } : {},
        ...typeof route.reason === 'string' ? { reason: ledgerText(route.reason, 200) } : {},
        ...Array.isArray(route.skippedBusy) && route.skippedBusy.length > 0
            ? { skippedBusy: route.skippedBusy.filter(item => typeof item === 'string').map(item => item.slice(0, 160)).slice(0, 16) }
            : {},
        ...typeof route.queuedMs === 'number' && Number.isFinite(route.queuedMs) ? { queuedMs: Math.max(0, Math.trunc(route.queuedMs)) } : {},
    });
    const switches = entry.routes
        .map(safeRoute)
        .filter(route => route.outcome === 'failed' || route.chainIndex > 0 || (route.skippedBusy !== undefined && route.skippedBusy.length > 0) || route.queuedMs !== undefined)
        .slice(0, cap);
    if (switches.length === 0)
        return;
    const routing = { planner: [], worker: [], verifier: [], supervisor: [], synthesizer: [] };
    for (const role of ROLES) {
        const chain = entry.routing?.[role];
        routing[role] = Array.isArray(chain) ? chain.filter(item => typeof item === 'string').map(item => item.slice(0, 160)) : [];
    }
    const payload = {
        v: 1,
        objective: ledgerText(typeof entry.objective === 'string' ? entry.objective : '', 400),
        routing,
        synthesis: entry.synthesis === 'model' ? 'model' : 'deterministic',
        switches,
    };
    try {
        appendPluginRecord(session, ROUTING_RECORD, payload);
    }
    catch (error) {
        logger?.warn(`could not record the routing ledger: ${redactError(error)}`);
    }
}
export const PROGRESS_RUN_START = 'plugin:dsh-workflow/progress/run-start';
export const PROGRESS_AGENT_START = 'plugin:dsh-workflow/progress/agent-start';
export const PROGRESS_AGENT_END = 'plugin:dsh-workflow/progress/agent-end';
export const PROGRESS_RUN_END = 'plugin:dsh-workflow/progress/run-end';
export const PROGRESS_PLAN_ANNOUNCE = 'plugin:dsh-workflow/progress/plan-announce';
export const PLAN_ANNOUNCE_TASKS_LIMIT = 100;
export const PLAN_ANNOUNCE_PHASE_CHARS = 200;
export const PLAN_ANNOUNCE_MARKER = '__plan_announce__';
export const PROGRESS_SUMMARY_FINAL = 'plugin:dsh-workflow/progress/summary-final';
export const PROGRESS_SUMMARY_REJECTED = 'plugin:dsh-workflow/progress/summary-rejected';
export const PROGRESS_GUARDIAN_START = 'plugin:dsh-workflow/progress/guardian-start';
export const PROGRESS_GUARDIAN_FINDING = 'plugin:dsh-workflow/progress/guardian-finding';
export const PROGRESS_GUARDIAN_END = 'plugin:dsh-workflow/progress/guardian-end';
export const PROGRESS_VIOLATION = 'plugin:dsh-workflow/progress/violation';
export const PROGRESS_AGENT_IMAGE = 'plugin:dsh-workflow/progress/agent-image';
export const PROGRESS_AGENT_TITLE = 'plugin:dsh-workflow/progress/agent-title';
export const PROGRESS_TASK_TITLE_CHARS = 96;
export const PROGRESS_IMAGE_LIMIT = 6;
export const PROGRESS_IMAGE_MEDIA_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
export function boundPlanAnnounceTasks(tasks) {
    const out = [];
    for (const task of tasks) {
        if (out.length >= PLAN_ANNOUNCE_TASKS_LIMIT)
            break;
        if (task === null || typeof task !== 'object')
            continue;
        const id = typeof task.id === 'string' ? task.id.trim() : '';
        if (id === '')
            continue;
        const phase = typeof task.phase === 'string' ? task.phase.replace(/\s+/g, ' ').trim() : '';
        if (phase === '')
            continue;
        const characters = Array.from(phase);
        out.push({
            id,
            phase: characters.length <= PLAN_ANNOUNCE_PHASE_CHARS
                ? phase
                : characters.slice(0, PLAN_ANNOUNCE_PHASE_CHARS).join(''),
        });
    }
    return out;
}
const PROGRESS_RECORD_RENAMES = {
    'tool-workflow/run-start': PROGRESS_RUN_START,
    'tool-workflow/agent-start': PROGRESS_AGENT_START,
    'tool-workflow/agent-end': PROGRESS_AGENT_END,
    'tool-workflow/run-end': PROGRESS_RUN_END,
    'tool-workflow/summary-final': PROGRESS_SUMMARY_FINAL,
    'tool-workflow/summary-rejected': PROGRESS_SUMMARY_REJECTED,
    'tool-workflow/guardian-start': PROGRESS_GUARDIAN_START,
    'tool-workflow/guardian-finding': PROGRESS_GUARDIAN_FINDING,
    'tool-workflow/guardian-end': PROGRESS_GUARDIAN_END,
};
export function normalizeProgressRecord(type) {
    return PROGRESS_RECORD_RENAMES[type] ?? type;
}
export const PROGRESS_SUMMARY_REJECTED_REASON_CHARS = 300;
export function progressStopReason(engineStop, reportStatus) {
    if (engineStop !== 'completed')
        return engineStop;
    return reportStatus === 'completed' ? 'completed' : 'error';
}
const PENDING_RUN_LIMIT = 8;
const PENDING_EVENT_LIMIT = 64;
const OWNED_CHILD_LIMIT = 256;
const ownedChildren = new Set();
const ownedChildOrder = [];
export function rememberOwnedChild(childId) {
    if (typeof childId !== 'string' || childId === '' || ownedChildren.has(childId))
        return;
    ownedChildren.add(childId);
    ownedChildOrder.push(childId);
    while (ownedChildOrder.length > OWNED_CHILD_LIMIT) {
        const dropped = ownedChildOrder.shift();
        if (dropped !== undefined)
            ownedChildren.delete(dropped);
    }
}
export function isOwnedChild(childId) {
    return ownedChildren.has(childId);
}
const pendingSpawns = new Map();
const pendingSpawnReleaseListeners = new Set();
export function onPendingEngineSpawnReleased(listener) {
    pendingSpawnReleaseListeners.add(listener);
    return () => {
        pendingSpawnReleaseListeners.delete(listener);
    };
}
export function rememberPendingEngineSpawn(parentId) {
    if (typeof parentId !== 'string' || parentId === '')
        return;
    pendingSpawns.set(parentId, (pendingSpawns.get(parentId) ?? 0) + 1);
}
export function releasePendingEngineSpawn(parentId) {
    if (typeof parentId !== 'string' || parentId === '')
        return;
    const count = pendingSpawns.get(parentId) ?? 0;
    if (count <= 0)
        return;
    if (count > 1) {
        pendingSpawns.set(parentId, count - 1);
        return;
    }
    pendingSpawns.delete(parentId);
    for (const listener of Array.from(pendingSpawnReleaseListeners)) {
        try {
            listener(parentId);
        }
        catch {
        }
    }
}
export function hasPendingEngineSpawn(parentId) {
    return typeof parentId === 'string' && pendingSpawns.has(parentId);
}
export function createWorkflowProgressRecorder(session, logger) {
    const owned = new Map();
    const pending = new Map();
    let disposed = false;
    const append = (target, type, data) => {
        try {
            appendPluginRecord(target, type, data);
            return true;
        }
        catch (error) {
            logger.warn(`progress record dropped after ${type} append failed: ${redactError(error)}`);
            return false;
        }
    };
    const adopt = () => {
        if (session === undefined || typeof session.append !== 'function')
            return undefined;
        return session;
    };
    const deliver = (target, runId, event) => {
        if (event.type === PROGRESS_AGENT_START) {
            const { seq, label, phase, childId } = event.member;
            const delivered = append(target, PROGRESS_AGENT_START, {
                runId,
                seq,
                label,
                ...phase === undefined ? {} : { phase },
                childId,
            });
            if (delivered)
                rememberOwnedChild(childId);
            return delivered;
        }
        return append(target, PROGRESS_AGENT_END, { runId, seq: event.member.seq, outcome: event.member.outcome });
    };
    const buffer = (runId, event) => {
        const current = pending.get(runId);
        if (current === undefined) {
            if (pending.size >= PENDING_RUN_LIMIT) {
                const oldest = pending.keys().next();
                if (!oldest.done)
                    pending.delete(oldest.value);
            }
            pending.set(runId, [event]);
            return;
        }
        if (current.length < PENDING_EVENT_LIMIT)
            current.push(event);
    };
    return {
        runStart(run) {
            if (disposed)
                return;
            const target = adopt();
            if (target === undefined)
                return;
            if (!append(target, PROGRESS_RUN_START, { runId: run.id, name: run.meta.name }))
                return;
            owned.set(run.id, target);
            const buffered = pending.get(run.id);
            if (buffered !== undefined) {
                pending.delete(run.id);
                for (const event of buffered) {
                    if (!deliver(target, run.id, event)) {
                        owned.delete(run.id);
                        return;
                    }
                }
            }
        },
        agentStart(runId, member) {
            if (disposed)
                return;
            const target = owned.get(runId);
            if (target === undefined) {
                buffer(runId, { type: PROGRESS_AGENT_START, member });
                return;
            }
            if (!deliver(target, runId, { type: PROGRESS_AGENT_START, member }))
                owned.delete(runId);
        },
        agentEnd(runId, member) {
            if (disposed)
                return;
            const target = owned.get(runId);
            if (target === undefined) {
                buffer(runId, { type: PROGRESS_AGENT_END, member });
                return;
            }
            if (!deliver(target, runId, { type: PROGRESS_AGENT_END, member }))
                owned.delete(runId);
        },
        planAnnounce(runId, tasks) {
            if (disposed)
                return;
            const target = owned.get(runId);
            if (target === undefined)
                return;
            const bounded = boundPlanAnnounceTasks(Array.isArray(tasks) ? tasks : []);
            if (bounded.length === 0)
                return;
            if (!append(target, PROGRESS_PLAN_ANNOUNCE, { runId, tasks: bounded }))
                owned.delete(runId);
        },
        runEnd(runId, stopReason) {
            if (disposed)
                return;
            const target = owned.get(runId);
            if (target === undefined)
                return;
            append(target, PROGRESS_RUN_END, { runId, stopReason });
            owned.delete(runId);
        },
        summaryFinal(runId, draft) {
            if (disposed)
                return;
            const target = owned.get(runId);
            if (target === undefined)
                return;
            const position = Number.isFinite(draft) ? Math.trunc(draft) : 0;
            if (position < 1)
                return;
            if (!append(target, PROGRESS_SUMMARY_FINAL, { runId, draft: position }))
                owned.delete(runId);
        },
        summaryRejected(runId, rejected) {
            if (disposed)
                return;
            const target = owned.get(runId);
            if (target === undefined)
                return;
            const drafts = Number.isFinite(rejected.drafts) ? Math.trunc(rejected.drafts) : 0;
            if (drafts < 1)
                return;
            if (rejected.stage !== 'check' && rejected.stage !== 'verify')
                return;
            const reason = typeof rejected.reason === 'string' ? rejected.reason.trim() : '';
            if (reason === '')
                return;
            const bounded = reason.length <= PROGRESS_SUMMARY_REJECTED_REASON_CHARS
                ? reason
                : reason.slice(0, PROGRESS_SUMMARY_REJECTED_REASON_CHARS);
            if (!append(target, PROGRESS_SUMMARY_REJECTED, { runId, drafts, stage: rejected.stage, reason: bounded }))
                owned.delete(runId);
        },
        dispose() {
            disposed = true;
            owned.clear();
            pending.clear();
        },
    };
}
export function recordDispose(session, record, logger) {
    if (session === undefined || typeof session.append !== 'function')
        return false;
    try {
        appendPluginRecord(session, DISPOSE_RECORD, record);
        return true;
    }
    catch (error) {
        logger.warn(`dispose record not persisted: ${redactError(error)}`);
        return false;
    }
}
export function openStepOf(session) {
    try {
        const events = session.ownEvents?.() ?? [];
        let open;
        for (const event of events) {
            const type = event.type;
            const data = event.data;
            if (type === 'step/start' && typeof data?.turn === 'number' && typeof data?.step === 'number') {
                open = { turn: data.turn, step: data.step };
            }
            else if (type === 'step/end' || type === 'turn/end') {
                open = undefined;
            }
        }
        return open;
    }
    catch {
        return undefined;
    }
}
export function appendAssistantInStep(session, text, source, logger, label) {
    if (session === undefined || typeof session.append !== 'function')
        return false;
    const step = openStepOf(session);
    if (step === undefined) {
        logger.info?.(`${label} skipped: no open step to attach an assistant row to`);
        return false;
    }
    try {
        session.append('assistant/message', {
            turn: step.turn,
            step: step.step,
            message: createAssistantMessage({
                content: [{ type: 'text', text }],
                source,
            }),
            stream: [],
        }, { surfaceOp: 'append' });
        return true;
    }
    catch (error) {
        logger.warn(`${label} not written: ${redactError(error)}`);
        return false;
    }
}
export function recordTerminal(session, text, logger) {
    if (session === undefined || typeof session.append !== 'function')
        return false;
    try {
        appendPluginRecord(session, TERMINAL_RECORD, { v: 1, text: ledgerText(text, 4000) });
        return true;
    }
    catch (error) {
        logger.warn(`terminal record not persisted: ${redactError(error)}`);
        return false;
    }
}
export function appendUnloadNotice(session, text, logger) {
    const written = appendAssistantInStep(session, text, { provider: 'dsh-workflow', model: 'workflow-notice' }, logger, 'unload notice');
    return written || recordTerminal(session, text, logger);
}
export const SETTLED_RECORD = 'plugin:dsh-workflow/run-settled';
export const SETTLED_NOTICE_OBJECTIVE_CHARS = 120;
function noticeText(value, max) {
    return redactSecrets(value).replace(/\s+/g, ' ').trim().slice(0, max);
}
export function settledNoticeText(view, elapsed, statusToolName) {
    const objective = noticeText(view.objective, SETTLED_NOTICE_OBJECTIVE_CHARS);
    const head = `Workflow run ${view.runId} settled (${view.status}, ${elapsed})${objective === '' ? '' : `: "${objective}"`}.`;
    if (view.cancelled === true) {
        return `${head} The plugin was unloaded while it ran, so its state is gone.`;
    }
    if (view.report === undefined) {
        const cause = noticeText(view.error ?? '', 200);
        return `${head} No report was produced${cause === '' ? '' : ` (${cause})`}; `
            + `read what the plugin kept with ${statusToolName} using run_id=${view.runId}.`;
    }
    return `${head} Read the report with ${statusToolName} using run_id=${view.runId}.`;
}
export function settledRecordOf(view, notice) {
    const status = view.status === 'running' ? undefined : view.status;
    if (status === undefined)
        return undefined;
    const tasks = view.report === undefined
        ? undefined
        : {
            total: view.report.tasks.length,
            verified: view.report.tasks.filter(task => task.status === 'verified').length,
        };
    return {
        v: 1,
        runId: view.runId,
        ...view.sessionId === undefined ? {} : { sessionId: view.sessionId },
        status,
        startedAt: view.startedAt,
        elapsedMs: Math.max(0, Math.trunc(view.elapsedMs)),
        objective: ledgerText(view.objective, 400),
        report: view.report !== undefined,
        ...tasks === undefined ? {} : { tasks },
        ...view.error === undefined ? {} : { error: ledgerText(view.error, 400) },
        ...view.cancelled === true ? { cancelled: true } : {},
        notice,
    };
}
function composeSettledNotice(input) {
    try {
        return createUserMessage({
            content: [{ type: 'text', text: settledNoticeText(input.view, input.elapsed, input.statusToolName) }],
            source: {
                kind: 'dsh-workflow',
                form: 'notice',
                summary: boundContextSummary(`workflow run ${input.view.runId} settled: ${input.view.status}`),
            },
        });
    }
    catch (error) {
        input.logger.warn(`settlement notice not composed: ${redactError(error)}`);
        return undefined;
    }
}
function deliverSettledNotice(input) {
    const agent = input.agent;
    if (agent === undefined)
        return 'none';
    const message = composeSettledNotice(input);
    if (message === undefined)
        return 'none';
    try {
        if (agent.status === 'idle' && typeof agent.followup === 'function') {
            agent.followup(message);
            return 'wake';
        }
        if (typeof agent.inject === 'function') {
            agent.inject(message);
            return 'step';
        }
    }
    catch (error) {
        input.logger.warn(`settlement notice not delivered: ${redactError(error)}`);
        return 'none';
    }
    return 'none';
}
export function announceSettledRun(input) {
    if (input.view.status === 'running')
        return 'none';
    const notice = input.alreadyWatched ? 'none' : deliverSettledNotice(input);
    const record = settledRecordOf(input.view, notice);
    if (record === undefined)
        return notice;
    const session = input.session;
    if (session === undefined || typeof session.append !== 'function')
        return notice;
    try {
        appendPluginRecord(session, SETTLED_RECORD, record);
    }
    catch (error) {
        input.logger.warn(`settlement record not persisted: ${redactError(error)}`);
    }
    return notice;
}
//# sourceMappingURL=records.js.map