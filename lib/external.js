import { appendPluginRecord } from '@deepseek-ai/dsh-session-store';
import { PROGRESS_AGENT_END, PROGRESS_AGENT_IMAGE, PROGRESS_AGENT_START, PROGRESS_AGENT_TITLE, PROGRESS_IMAGE_LIMIT, PROGRESS_IMAGE_MEDIA_TYPES, PROGRESS_RUN_END, PROGRESS_RUN_START, PROGRESS_VIOLATION, hasPendingEngineSpawn, isOwnedChild, normalizeProgressRecord, onPendingEngineSpawnReleased, } from './records.js';
import { readModeRecord } from './mode.js';
import { redactError, redactSecrets } from './redact.js';
export const EXTERNAL_RUN_PREFIX = 'external:';
export const EXTERNAL_SEQ_BASE = 1_000_000;
export const EXTERNAL_CHILD_LIMIT = 32;
export const EXTERNAL_SESSION_LIMIT = 64;
const EXTERNAL_OPEN_RUN_LIMIT = 8;
const EXTERNAL_PENDING_CHILD_LIMIT = EXTERNAL_CHILD_LIMIT;
const EXTERNAL_PENDING_EVENT_LIMIT = 32;
const TRANSLATED_EVENTS = new Set([
    'subagent/catalog',
    'turn/start',
    'turn/end',
    'tool/result',
    'assistant/message',
    'user/message',
]);
export function externalParentOf(header) {
    if (header === undefined || header === null)
        return undefined;
    if (header.origin !== 'subagent')
        return undefined;
    const parent = header.parentSession;
    return typeof parent === 'string' && parent.trim() !== '' ? parent : undefined;
}
export function externalRunId(childId) {
    return `${EXTERNAL_RUN_PREFIX}${childId}`;
}
export function isExternalRunId(runId) {
    return runId.startsWith(EXTERNAL_RUN_PREFIX);
}
export function nextExternalSeq(highestSeq) {
    const highest = Number.isFinite(highestSeq) ? Math.trunc(highestSeq) : 0;
    return Math.max(EXTERNAL_SEQ_BASE, highest + 1);
}
function asRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
        ? value
        : undefined;
}
function positive(value) {
    const numeric = Number(value);
    return Number.isSafeInteger(numeric) && numeric > 0 ? numeric : undefined;
}
export function externalImageRefOf(value) {
    const record = asRecord(value);
    if (record === undefined)
        return undefined;
    const id = record['attachmentId'] ?? record['attachment_id'];
    const mediaType = record['mediaType'] ?? record['media_type'];
    const attachmentId = typeof id === 'string' ? id.trim() : '';
    if (attachmentId === '')
        return undefined;
    if (typeof mediaType !== 'string' || !PROGRESS_IMAGE_MEDIA_TYPES.includes(mediaType))
        return undefined;
    const bytes = positive(record['bytes']);
    const width = positive(record['width']);
    const height = positive(record['height']);
    if (bytes === undefined || width === undefined || height === undefined)
        return undefined;
    const rawName = record['name'];
    const name = typeof rawName === 'string' ? rawName.replace(/\s+/g, ' ').trim() : '';
    return {
        attachmentId,
        mediaType,
        bytes,
        width,
        height,
        ...name === '' ? {} : { name: name.slice(0, 120) },
    };
}
function contentOf(payload) {
    const message = asRecord(payload['message']);
    const content = message === undefined ? payload['content'] : message['content'];
    return Array.isArray(content) ? content : undefined;
}
export const EXTERNAL_TASK_TITLE_CHARS = 96;
const EXTERNAL_TASK_PREFIX_MARKERS = [
    'agent lead sent a message:',
];
const EXTERNAL_TASK_SUFFIX_MARKERS = [
    'your final answer is delivered automatically',
];
function isTaskEnvelopeLine(line) {
    const lowered = line.toLowerCase();
    for (const marker of EXTERNAL_TASK_PREFIX_MARKERS) {
        if (lowered === marker || lowered.startsWith(marker))
            return true;
    }
    for (const marker of EXTERNAL_TASK_SUFFIX_MARKERS) {
        if (lowered === marker || lowered.startsWith(marker))
            return true;
    }
    return false;
}
export function externalTaskTitleOf(data) {
    const payload = asRecord(data);
    if (payload === undefined)
        return undefined;
    const content = contentOf(payload);
    if (content === undefined)
        return undefined;
    for (const block of content) {
        const record = asRecord(block);
        if (record === undefined || record['type'] !== 'text' || typeof record['text'] !== 'string')
            continue;
        let inFence = false;
        for (const rawLine of record['text'].split(/\r?\n/)) {
            const line = rawLine.trim();
            if (line.startsWith('```')) {
                inFence = !inFence;
                continue;
            }
            if (inFence || line === '' || isTaskEnvelopeLine(line))
                continue;
            const candidate = line
                .replace(/^#{1,6}\s+/, '')
                .replace(/^(?:[-*+]\s+|\d+[.)]\s+)/, '')
                .replace(/^>\s?/, '')
                .trim();
            const safe = redactSecrets(candidate).replace(/\s+/g, ' ').trim();
            if (safe === '' || isTaskEnvelopeLine(safe))
                continue;
            return Array.from(safe).slice(0, EXTERNAL_TASK_TITLE_CHARS).join('');
        }
    }
    return undefined;
}
export function externalCatalogTitleOf(data) {
    const payload = asRecord(data);
    if (payload === undefined)
        return undefined;
    const raw = payload['label'];
    const label = typeof raw === 'string' ? redactSecrets(raw).replace(/\s+/g, ' ').trim() : '';
    if (label === '')
        return undefined;
    return Array.from(label).slice(0, EXTERNAL_TASK_TITLE_CHARS).join('');
}
export function externalImagesOf(data) {
    const payload = asRecord(data);
    if (payload === undefined)
        return [];
    const out = [];
    const push = (value) => {
        if (out.length >= PROGRESS_IMAGE_LIMIT)
            return;
        const ref = externalImageRefOf(value);
        if (ref === undefined)
            return;
        if (out.some((known) => known.attachmentId === ref.attachmentId))
            return;
        out.push(ref);
    };
    const meta = asRecord(payload['meta']);
    const metaImages = meta === undefined ? undefined : meta['images'];
    if (Array.isArray(metaImages)) {
        for (const value of metaImages)
            push(value);
    }
    const content = contentOf(payload);
    if (content !== undefined) {
        for (const block of content) {
            const record = asRecord(block);
            if (record === undefined || record['type'] !== 'image')
                continue;
            push(record['attachment']);
        }
    }
    return out;
}
export function externalTurnOutcome(data) {
    const payload = asRecord(data);
    const reason = payload === undefined ? undefined : asRecord(payload['reason']);
    const kind = reason === undefined ? undefined : reason['kind'];
    if (kind === 'completed')
        return 'completed';
    if (kind === 'aborted')
        return 'cancelled';
    if (kind === 'blocked' || kind === 'error' || kind === 'interrupted' || kind === 'max-tokens')
        return 'failed';
    return undefined;
}
export function externalStopReason(outcome) {
    if (outcome === 'completed')
        return 'completed';
    return outcome === 'cancelled' ? 'cancelled' : 'error';
}
function childCanBeRetired(child) {
    return child.closed || (child.settled && !child.synthetic);
}
export function installExternalBridge(input) {
    const host = input.ctx;
    if (host === undefined || host === null || typeof host.on !== 'function')
        return () => { };
    const children = new Map();
    const runs = new Map();
    const retiredChildren = new Set();
    const retiredChildOrder = [];
    const pendingChildren = new Map();
    const pendingChildOrder = [];
    const claimed = new Set();
    const claimedOrder = [];
    const warned = new Set();
    const isClaimed = (childId) => isOwnedChild(childId) || claimed.has(childId);
    const sessionOf = (id) => {
        if (typeof host.get !== 'function')
            return undefined;
        let store;
        try {
            const found = host.get('sessions');
            store = typeof found === 'object' && found !== null ? found : undefined;
        }
        catch {
            return undefined;
        }
        if (store === undefined || typeof store.get !== 'function')
            return undefined;
        try {
            const session = store.get(id);
            return typeof session === 'object' && session !== null ? session : undefined;
        }
        catch {
            return undefined;
        }
    };
    const append = (target, type, data) => {
        try {
            appendPluginRecord(target, type, data);
            return true;
        }
        catch (error) {
            input.logger.warn(`foreign-child progress record dropped after ${type} append failed: ${redactError(error)}`);
            return false;
        }
    };
    const warnOnce = (childId, message) => {
        if (warned.has(childId))
            return;
        warned.add(childId);
        input.logger.warn(message);
    };
    const rememberRetiredChild = (childId) => {
        if (retiredChildren.has(childId))
            return;
        retiredChildren.add(childId);
        retiredChildOrder.push(childId);
        while (retiredChildOrder.length > EXTERNAL_CHILD_LIMIT * 8) {
            const oldest = retiredChildOrder.shift();
            if (oldest !== undefined)
                retiredChildren.delete(oldest);
        }
    };
    const reserveChildSlot = (childId) => {
        if (children.has(childId))
            return true;
        if (retiredChildren.has(childId))
            return false;
        if (children.size < EXTERNAL_CHILD_LIMIT)
            return true;
        for (const [oldestId, oldest] of children) {
            if (!childCanBeRetired(oldest))
                continue;
            children.delete(oldestId);
            rememberRetiredChild(oldestId);
            return true;
        }
        return false;
    };
    const bufferPendingEvent = (childId, parentId, event) => {
        const existing = pendingChildren.get(childId);
        const eventType = typeof event.type === 'string' ? event.type : '';
        const isLifecycle = eventType === 'turn/start' || eventType === 'turn/end';
        const images = externalImagesOf(event.data);
        const title = eventType === 'user/message' ? externalTaskTitleOf(event.data) : undefined;
        if (!isLifecycle && images.length === 0 && title === undefined)
            return;
        if (existing === undefined) {
            if (pendingChildren.size >= EXTERNAL_PENDING_CHILD_LIMIT) {
                warnOnce('external-pending-capacity', `foreign-child spawn-race buffer reached its ${EXTERNAL_PENDING_CHILD_LIMIT}-child limit; dropping another race-window row`);
                return;
            }
            const fresh = { parentId, events: [] };
            pendingChildren.set(childId, fresh);
            pendingChildOrder.push(childId);
        }
        const target = pendingChildren.get(childId);
        if (target === undefined)
            return;
        if (title !== undefined && target.title === undefined)
            target.title = title;
        if (target.events.length >= EXTERNAL_PENDING_EVENT_LIMIT)
            return;
        if (isLifecycle) {
            target.events.push(event);
        }
        else if (images.length > 0) {
            target.events.push({
                type: event.type,
                data: { content: images.map((image) => ({ type: 'image', attachment: image })) },
            });
        }
    };
    const forgetPendingChild = (childId) => {
        if (!pendingChildren.has(childId))
            return;
        pendingChildren.delete(childId);
        const at = pendingChildOrder.indexOf(childId);
        if (at !== -1)
            pendingChildOrder.splice(at, 1);
    };
    const runsOf = (sessionId) => {
        const known = runs.get(sessionId);
        if (known !== undefined) {
            runs.delete(sessionId);
            runs.set(sessionId, known);
            return known;
        }
        const fresh = { open: [], seqHigh: 0 };
        while (runs.size >= EXTERNAL_SESSION_LIMIT) {
            let idleId;
            for (const [knownId, state] of runs) {
                if (state.open.length === 0) {
                    idleId = knownId;
                    break;
                }
            }
            if (idleId === undefined)
                break;
            runs.delete(idleId);
        }
        runs.set(sessionId, fresh);
        return fresh;
    };
    const noteProgressRecord = (sessionId, type, data) => {
        const state = runsOf(sessionId);
        if (type === PROGRESS_RUN_START) {
            const runId = typeof data['runId'] === 'string' ? data['runId'] : '';
            if (runId === '')
                return;
            if (!state.open.includes(runId)) {
                state.open.push(runId);
                while (state.open.length > EXTERNAL_OPEN_RUN_LIMIT)
                    state.open.shift();
            }
            return;
        }
        if (type === PROGRESS_RUN_END) {
            const runId = typeof data['runId'] === 'string' ? data['runId'] : '';
            const at = state.open.indexOf(runId);
            if (at !== -1)
                state.open.splice(at, 1);
            return;
        }
        if (type !== PROGRESS_AGENT_START)
            return;
        const seq = Number(data['seq']);
        if (Number.isFinite(seq))
            state.seqHigh = Math.max(state.seqHigh, Math.trunc(seq));
        const childId = typeof data['childId'] === 'string' ? data['childId'] : '';
        if (childId === '' || claimed.has(childId))
            return;
        claimed.add(childId);
        claimedOrder.push(childId);
        while (claimedOrder.length > EXTERNAL_CHILD_LIMIT * 8) {
            const dropped = claimedOrder.shift();
            if (dropped !== undefined)
                claimed.delete(dropped);
        }
    };
    const joinableRunOf = (state) => {
        for (let index = state.open.length - 1; index >= 0; index -= 1) {
            const runId = state.open[index];
            if (runId !== undefined && !isExternalRunId(runId))
                return runId;
        }
        return undefined;
    };
    const recordViolation = (parent, runId, childId, label) => {
        let on = false;
        try {
            on = readModeRecord(parent)?.enabled === true;
        }
        catch (error) {
            warnOnce(childId, "house-rule check failed for session " + String(parent.id) + ": " + redactError(error));
            return;
        }
        if (!on)
            return;
        append(parent, PROGRESS_VIOLATION, { runId, childId, label });
    };
    const openChild = (childId, parentId) => {
        if (!reserveChildSlot(childId)) {
            warnOnce('external-child-capacity', `foreign-child tracking reached its ${EXTERNAL_CHILD_LIMIT}-child active limit; waiting for a tracked child to settle before admitting another`);
            return undefined;
        }
        const parent = sessionOf(parentId);
        if (parent === undefined)
            return undefined;
        const state = runsOf(parentId);
        const joined = joinableRunOf(state);
        const label = input.label();
        const runId = joined ?? externalRunId(childId);
        if (joined === undefined) {
            if (!append(parent, PROGRESS_RUN_START, { runId, name: label }))
                return undefined;
            state.open.push(runId);
        }
        const seq = nextExternalSeq(state.seqHigh);
        if (!append(parent, PROGRESS_AGENT_START, { runId, seq, label, phase: label, childId }))
            return undefined;
        state.seqHigh = seq;
        if (joined === undefined)
            recordViolation(parent, runId, childId, label);
        const child = {
            parentId,
            runId,
            seq,
            synthetic: joined === undefined,
            settled: false,
            images: new Set(),
            closed: false,
        };
        children.set(childId, child);
        const early = pendingChildren.get(childId);
        if (early?.title !== undefined)
            recordTaskTitle(child, early.title);
        return child;
    };
    const takeImages = (child, event) => {
        if (child.images.size >= PROGRESS_IMAGE_LIMIT)
            return;
        const fresh = [];
        for (const image of externalImagesOf(event.data)) {
            if (child.images.has(image.attachmentId))
                continue;
            if (child.images.size + fresh.length >= PROGRESS_IMAGE_LIMIT)
                break;
            fresh.push(image);
        }
        if (fresh.length === 0)
            return;
        const parent = sessionOf(child.parentId);
        if (parent === undefined)
            return;
        if (!append(parent, PROGRESS_AGENT_IMAGE, { runId: child.runId, seq: child.seq, images: fresh }))
            return;
        for (const image of fresh)
            child.images.add(image.attachmentId);
    };
    const recordTaskTitle = (child, title, defer = false) => {
        if (child.title !== undefined || child.titlePending === true)
            return;
        const safeTitle = redactSecrets(title).replace(/\s+/g, ' ').trim();
        if (safeTitle === '')
            return;
        const parent = sessionOf(child.parentId);
        if (parent === undefined)
            return;
        const write = () => {
            if (!append(parent, PROGRESS_AGENT_TITLE, {
                runId: child.runId,
                seq: child.seq,
                title: Array.from(safeTitle).slice(0, EXTERNAL_TASK_TITLE_CHARS).join(''),
            })) {
                child.titlePending = false;
                return;
            }
            child.title = safeTitle;
            child.titlePending = false;
        };
        if (!defer) {
            write();
            return;
        }
        child.titlePending = true;
        try {
            queueMicrotask(write);
        }
        catch {
            setTimeout(write, 0);
        }
    };
    const translateForeignEvent = (childId, parentId, type, data, bufferIfPending) => {
        let child = children.get(childId);
        if (child === undefined) {
            if (isClaimed(childId) || retiredChildren.has(childId)) {
                forgetPendingChild(childId);
                return;
            }
            if (bufferIfPending && hasPendingEngineSpawn(parentId)) {
                bufferPendingEvent(childId, parentId, { type, data });
                return;
            }
            child = openChild(childId, parentId);
            if (child === undefined)
                return;
        }
        if (type === 'user/message') {
            const title = externalTaskTitleOf(data);
            if (title !== undefined)
                recordTaskTitle(child, title);
        }
        if (child.closed)
            return;
        if (type === 'turn/end') {
            settle(child, { type, data });
            return;
        }
        takeImages(child, { type, data });
    };
    const replayPendingChildren = (parentId) => {
        const ready = pendingChildOrder
            .filter((childId) => pendingChildren.get(childId)?.parentId === parentId);
        for (const childId of ready) {
            const pending = pendingChildren.get(childId);
            forgetPendingChild(childId);
            if (pending === undefined || isClaimed(childId) || retiredChildren.has(childId))
                continue;
            try {
                for (const event of pending.events) {
                    const type = typeof event.type === 'string' ? event.type : '';
                    if (type === '')
                        continue;
                    translateForeignEvent(childId, parentId, type, asRecord(event.data), false);
                }
            }
            catch (error) {
                warnOnce(childId, `foreign-child buffered replay failed for session "${childId}": ${redactError(error)}`);
            }
            if (pending.title !== undefined) {
                const child = children.get(childId) ?? openChild(childId, parentId);
                if (child !== undefined)
                    recordTaskTitle(child, pending.title);
            }
        }
    };
    const closeRun = (child, stopReason) => {
        const parent = sessionOf(child.parentId);
        if (parent === undefined)
            return;
        if (!append(parent, PROGRESS_RUN_END, { runId: child.runId, stopReason }))
            return;
        const state = runsOf(child.parentId);
        const at = state.open.indexOf(child.runId);
        if (at !== -1)
            state.open.splice(at, 1);
        child.closed = true;
    };
    const settle = (child, event) => {
        if (child.settled)
            return;
        const outcome = externalTurnOutcome(event.data);
        if (outcome === undefined)
            return;
        const parent = sessionOf(child.parentId);
        if (parent === undefined)
            return;
        if (!append(parent, PROGRESS_AGENT_END, { runId: child.runId, seq: child.seq, outcome }))
            return;
        child.settled = true;
        if (child.synthetic)
            closeRun(child, externalStopReason(outcome));
    };
    const observe = (session, event) => {
        const payload = asRecord(event);
        if (payload === undefined)
            return;
        const type = typeof payload['type'] === 'string' ? payload['type'] : '';
        if (type === '')
            return;
        const data = asRecord(payload['data']);
        const sessionId = typeof session?.id === 'string' ? session.id : '';
        if (sessionId === '')
            return;
        const normalized = normalizeProgressRecord(type);
        if (normalized.startsWith('plugin:dsh-workflow/progress/')) {
            if (data !== undefined)
                noteProgressRecord(sessionId, normalized, data);
            return;
        }
        if (!TRANSLATED_EVENTS.has(type))
            return;
        if (type === 'subagent/catalog') {
            const catalogChild = typeof data?.['childId'] === 'string' ? data['childId'] : '';
            if (catalogChild === '' || retiredChildren.has(catalogChild))
                return;
            const catalog = externalCatalogTitleOf(data);
            if (catalog === undefined)
                return;
            const tracked = children.get(catalogChild);
            if (tracked !== undefined) {
                recordTaskTitle(tracked, catalog, true);
                return;
            }
            const buffered = pendingChildren.get(catalogChild);
            if (buffered !== undefined) {
                if (buffered.title === undefined)
                    buffered.title = catalog;
                return;
            }
            const parentHeaderId = sessionId;
            const fresh = { parentId: parentHeaderId, events: [], title: catalog };
            if (pendingChildren.size >= EXTERNAL_PENDING_CHILD_LIMIT)
                return;
            pendingChildren.set(catalogChild, fresh);
            pendingChildOrder.push(catalogChild);
            return;
        }
        const header = session.header;
        const parentId = externalParentOf(header);
        if (parentId === undefined)
            return;
        if (retiredChildren.has(sessionId))
            return;
        if (isClaimed(sessionId) && !children.has(sessionId))
            return;
        try {
            translateForeignEvent(sessionId, parentId, type, data, true);
        }
        catch (error) {
            warnOnce(sessionId, `foreign-child translation failed for session "${sessionId}": ${redactError(error)}`);
        }
    };
    const disposed = (session) => {
        const childId = typeof session?.id === 'string' ? session.id : '';
        if (childId === '')
            return;
        forgetPendingChild(childId);
        const child = children.get(childId);
        if (child === undefined) {
            rememberRetiredChild(childId);
            return;
        }
        children.delete(childId);
        rememberRetiredChild(childId);
        if (child.closed)
            return;
        if (!child.settled) {
            const parent = sessionOf(child.parentId);
            if (parent !== undefined)
                append(parent, PROGRESS_AGENT_END, { runId: child.runId, seq: child.seq, outcome: 'failed' });
            child.settled = true;
        }
        if (child.synthetic)
            closeRun(child, 'error');
    };
    const stops = [];
    stops.push(onPendingEngineSpawnReleased((parentId) => replayPendingChildren(parentId)));
    const stopEvent = host.on('session/event', (session, event) => { observe(session, event); });
    if (typeof stopEvent === 'function')
        stops.push(stopEvent);
    const stopDisposed = host.on('session/disposed', (session) => { disposed(session); });
    if (typeof stopDisposed === 'function')
        stops.push(stopDisposed);
    return () => {
        for (const stop of stops) {
            try {
                stop();
            }
            catch {
            }
        }
        children.clear();
        pendingChildren.clear();
        pendingChildOrder.length = 0;
        runs.clear();
        retiredChildren.clear();
        retiredChildOrder.length = 0;
        claimed.clear();
        claimedOrder.length = 0;
        warned.clear();
    };
}
//# sourceMappingURL=external.js.map