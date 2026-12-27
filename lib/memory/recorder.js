import { redactError } from '../redact.js';
import { appendArchiveEntry, appendSupersedeEntry, readArchive, supersessionMap } from './archive.js';
import { appendCaptainExperience } from '../captain-memory.js';
const ARCHIVE_LIMITS_READ = 40;
const PENDING_RUN_LIMIT = 8;
const PENDING_EVENT_LIMIT = 32;
const MEMBER_LIMIT = 64;
function sessionStoreOf(ctx) {
    if (ctx === undefined)
        return undefined;
    try {
        const read = ctx.get;
        if (typeof read !== 'function')
            return undefined;
        const store = read.call(ctx, 'sessions');
        if (store !== undefined && store !== null)
            return store;
    }
    catch {
    }
    try {
        return ctx.sessions ?? undefined;
    }
    catch {
        return undefined;
    }
}
function sessionOfChild(ctx, childId) {
    if (ctx === undefined || childId === undefined || childId === '')
        return undefined;
    try {
        const store = sessionStoreOf(ctx);
        if (store === undefined || typeof store.get !== 'function')
            return undefined;
        return store.get(childId) ?? undefined;
    }
    catch {
        return undefined;
    }
}
export function childResultText(ctx, childId) {
    return childFinding(ctx, childId).text;
}
const FINDING_CHARS = 2_000;
const FINDING_EVIDENCE = 8;
function oneLine(value, limit = FINDING_CHARS) {
    if (typeof value !== 'string')
        return undefined;
    const flat = value.replace(/\s+/g, ' ').trim();
    if (flat === '')
        return undefined;
    return flat.length <= limit ? flat : `${flat.slice(0, limit)}…`;
}
function locatorsOf(submission) {
    const out = [];
    const push = (value) => {
        const text = oneLine(value, 300);
        if (text !== undefined && !out.includes(text) && out.length < FINDING_EVIDENCE)
            out.push(text);
    };
    const arrays = [
        ['evidence', 'source'],
        ['checkedEvidence', 'locator'],
        ['deliverables', 'locator'],
    ];
    for (const [field, key] of arrays) {
        const list = submission[field];
        if (!Array.isArray(list))
            continue;
        for (const item of list) {
            const record = item;
            if (record === null || typeof record !== 'object')
                continue;
            push(record[key]);
        }
    }
    return out;
}
export function childFinding(ctx, childId, captured) {
    const empty = { evidence: [] };
    if (captured === undefined && (ctx === undefined || childId === undefined || childId === ''))
        return empty;
    let events;
    try {
        let session = captured;
        if (session === undefined) {
            const store = sessionStoreOf(ctx);
            if (store === undefined || typeof store.get !== 'function')
                return empty;
            session = store.get(childId);
        }
        if (session === undefined || session === null)
            return empty;
        const read = session.ownEvents;
        events = typeof read === 'function' ? read.call(session) : [];
    }
    catch {
        return empty;
    }
    const finding = { evidence: [] };
    try {
        for (const event of events) {
            const record = event;
            if (record.type !== 'assistant/message')
                continue;
            const content = record.data?.message?.content;
            if (!Array.isArray(content))
                continue;
            const parts = [];
            for (const part of content) {
                const piece = part;
                if (piece.type === 'text' && typeof piece.text === 'string' && piece.text.trim() !== '') {
                    parts.push(piece.text);
                    continue;
                }
                if (piece.type !== 'tool-call' || typeof piece.arguments !== 'string')
                    continue;
                let parsed;
                try {
                    parsed = JSON.parse(piece.arguments);
                }
                catch {
                    continue;
                }
                if (parsed === null || typeof parsed !== 'object')
                    continue;
                const submission = parsed;
                const summary = oneLine(submission.summary);
                const verdict = oneLine(submission.verdict, 40);
                const criteria = Array.isArray(submission.criteria) ? submission.criteria.length : undefined;
                const tasks = Array.isArray(submission.tasks) ? submission.tasks : undefined;
                const composed = summary ?? (verdict === undefined
                    ? tasks === undefined
                        ? undefined
                        : `plan: ${tasks.length} task(s)`
                    : `verdict ${verdict}${criteria === undefined ? '' : ` · ${criteria} criterion/criteria checked`}`);
                if (composed === undefined)
                    continue;
                finding.submitted = composed;
                const locators = locatorsOf(submission);
                if (locators.length > 0)
                    finding.evidence = locators;
            }
            if (parts.length > 0)
                finding.text = parts.join('\n');
        }
    }
    catch {
        return finding;
    }
    return finding;
}
function missingReason(session, childId, cause) {
    const gap = childId === undefined
        ? 'the engine reported no child session id'
        : session === undefined
            ? 'its child session was not reachable from this context'
            : 'its transcript carried neither assistant text nor a structured submission';
    return cause === undefined ? gap : `${gap}; ${cause}`;
}
export function createMemoryArchiver(options) {
    const owned = new Map();
    const members = new Map();
    const pending = new Map();
    const roundsWritten = new Set();
    let disposed = false;
    const now = options.now ?? (() => Date.now());
    const archiveOptions = () => ({
        ...options.dir === undefined ? {} : { dir: options.dir },
        logger: options.logger,
        now,
    });
    const memberStore = (runId) => {
        const existing = members.get(runId);
        if (existing !== undefined)
            return existing;
        const fresh = new Map();
        if (members.size >= PENDING_RUN_LIMIT) {
            const oldest = members.keys().next();
            if (!oldest.done)
                members.delete(oldest.value);
        }
        members.set(runId, fresh);
        return fresh;
    };
    const recordStart = (runId, member) => {
        const store = memberStore(runId);
        if (store.size >= MEMBER_LIMIT)
            return;
        const captured = sessionOfChild(options.ctx, member.childId);
        store.set(member.seq, {
            member,
            ...captured === undefined ? {} : { session: captured },
        });
    };
    const recordEnd = (runId, member) => {
        try {
            recordEndUnsafe(runId, member);
        }
        catch (error) {
            options.logger.warn(`memory archive skipped an agent settlement: ${redactError(error)}`);
        }
    };
    const recordEndUnsafe = (runId, member) => {
        const known = members.get(runId)?.get(member.seq);
        const label = owned.get(runId)?.runName;
        const childId = known?.member.childId;
        const finding = childFinding(options.ctx, childId, known?.session);
        let cause;
        try {
            cause = childId === undefined ? undefined : options.childCause?.(childId);
        }
        catch {
            cause = undefined;
        }
        const summary = finding.submitted ?? finding.text;
        const atMs = now();
        appendArchiveEntry({
            v: 1,
            id: `run:${runId}:agent:${member.seq}`,
            kind: 'agent',
            at: new Date(atMs).toISOString(),
            atMs,
            runId,
            ...options.sessionId === undefined ? {} : { sessionId: options.sessionId },
            seq: member.seq,
            status: member.outcome,
            ...known?.member.phase === undefined ? {} : { phase: known.member.phase },
            label: known?.member.label ?? (label === undefined ? `agent ${member.seq}` : `${label} · agent ${member.seq}`),
            ...summary === undefined
                ? { summary: `child ${member.seq} settled as ${member.outcome}; ${missingReason(known?.session, childId, cause)}` }
                : { summary },
            ...finding.evidence.length === 0 ? {} : { evidence: finding.evidence },
        }, archiveOptions());
    };
    const deliver = (runId, event) => {
        if (event.type === 'start')
            recordStart(runId, event.member);
        else
            recordEnd(runId, event.member);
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
    const supersedeEarlierRound = (input) => {
        if (input.status !== 'completed' && input.status !== 'partial')
            return;
        try {
            const options = archiveOptions();
            const entries = readArchive({ ...options, limit: ARCHIVE_LIMITS_READ });
            const corrections = supersessionMap(entries);
            const candidate = entries
                .filter(entry => entry.kind === 'round'
                && entry.runId !== undefined
                && entry.runId !== input.runId
                && entry.atMs <= now()
                && (entry.status === 'cancelled' || entry.status === 'failed')
                && !corrections.has(entry.id)
                && (input.sessionId === undefined || entry.sessionId === undefined || entry.sessionId === input.sessionId))
                .sort((left, right) => right.atMs - left.atMs)[0];
            if (candidate === undefined)
                return;
            appendSupersedeEntry({
                supersedes: candidate.id,
                supersededBy: `run:${input.runId}`,
                ...input.sessionId === undefined ? {} : { sessionId: input.sessionId },
                ...input.objective === undefined ? {} : { objective: input.objective },
                reason: `a later round ended ${input.status}`,
            }, options);
        }
        catch (error) {
            options.logger.warn(`archive supersession not written: ${redactError(error)}`);
        }
    };
    return {
        adopt(runId, runName) {
            if (disposed)
                return;
            owned.set(runId, runName === undefined ? {} : { runName });
            const buffered = pending.get(runId);
            if (buffered === undefined)
                return;
            pending.delete(runId);
            for (const event of buffered)
                deliver(runId, event);
        },
        agentStart(runId, member) {
            if (disposed)
                return;
            if (!owned.has(runId)) {
                buffer(runId, { type: 'start', member });
                return;
            }
            recordStart(runId, member);
        },
        agentEnd(runId, member) {
            if (disposed)
                return;
            if (!owned.has(runId)) {
                buffer(runId, { type: 'end', member });
                return;
            }
            recordEnd(runId, member);
        },
        round(input) {
            if (disposed)
                return false;
            if (roundsWritten.has(input.runId))
                return false;
            roundsWritten.add(input.runId);
            const atMs = now();
            const written = appendArchiveEntry({
                v: 1,
                id: `run:${input.runId}`,
                kind: 'round',
                at: new Date(atMs).toISOString(),
                atMs,
                runId: input.runId,
                ...input.sessionId === undefined ? {} : { sessionId: input.sessionId },
                ...input.turn === undefined ? {} : { turn: input.turn },
                ...input.status === undefined ? {} : { status: input.status },
                ...input.runName === undefined ? {} : { label: input.runName },
                objective: input.objective,
                summary: input.cause === undefined ? input.summary : `${input.summary} (cause: ${input.cause})`,
                ...input.evidence === undefined ? {} : { evidence: input.evidence },
            }, archiveOptions()).written;
            if (written) {
                supersedeEarlierRound(input);
                appendCaptainExperience({
                    runId: input.runId,
                    ...input.status === undefined ? {} : { status: input.status },
                    objective: input.objective,
                    summary: input.summary,
                    ...input.evidence === undefined ? {} : { evidence: input.evidence },
                }, archiveOptions());
            }
            return written;
        },
        dispose() {
            disposed = true;
            pending.clear();
            members.clear();
            owned.clear();
            roundsWritten.clear();
        },
    };
}
export function memberFromStart(info) {
    return {
        seq: info.seq,
        label: info.label,
        ...info.phase === undefined ? {} : { phase: info.phase },
        ...info.childId === undefined ? {} : { childId: String(info.childId) },
    };
}
export function memberFromEnd(info) {
    return { seq: info.seq, outcome: info.outcome };
}
const EXCERPT_CHARS = 900;
function excerpt(text, limit = EXCERPT_CHARS) {
    const flat = text.replace(/\s+/g, ' ').trim();
    return flat.length <= limit ? flat : `${flat.slice(0, limit)}…`;
}
export function roundArchiveSummary(report, cause) {
    if (report === undefined) {
        return cause === undefined
            ? 'round settled without a report; no finding was archived for it'
            : `round produced no report: ${cause}`;
    }
    const verified = report.tasks.filter(task => task.status === 'verified').length;
    const parts = [
        `status ${report.status}`,
        `verified ${verified}/${report.tasks.length} task(s)`,
        `confirmed ${report.confirmed.length} criterion/criteria`,
    ];
    if (report.synthesis.summary !== undefined && report.synthesis.summary.trim() !== '') {
        parts.push(`answer: ${excerpt(report.synthesis.summary)}`);
    }
    for (const task of report.tasks) {
        const reason = task.error ?? report.incomplete.find(item => item.taskId === task.id)?.reason;
        parts.push(`task ${task.id} ${task.status}: ${excerpt(task.title, 160)}${reason === undefined ? '' : ` — ${excerpt(reason, 240)}`}`);
    }
    for (const uncertainty of report.uncertainties.slice(0, 4)) {
        parts.push(`uncertain: ${excerpt(uncertainty.text, 240)}`);
    }
    for (const error of report.errors.slice(0, 4)) {
        parts.push(`error ${error.phase}: ${excerpt(error.message, 240)}`);
    }
    if (cause !== undefined)
        parts.push(`cause: ${cause}`);
    return parts.join(' · ');
}
export function roundArchiveEvidence(report) {
    if (report === undefined)
        return [];
    return report.confirmed.map(item => `[${item.taskId}] ${item.criterion}: ${item.evidence}`);
}
//# sourceMappingURL=recorder.js.map