import { createHash, randomBytes } from 'node:crypto';
import { mkdir, open, readFile, rename, rm, stat } from 'node:fs/promises';
import { hostname } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { assertTaskRecord, TASKBOARD_LIMITS, TASKBOARD_LOCK, TASKBOARD_LOCK_FILE, TASKBOARD_SCHEMA, TASKBOARD_STORE_FILE, } from './types.js';
export { TASKBOARD_LIMITS, TASKBOARD_LOCK, TASKBOARD_LOCK_FILE, TASKBOARD_SCHEMA, TASKBOARD_STORE_FILE } from './types.js';
export { assertTaskRecord } from './types.js';
export class TaskboardError extends Error {
    code;
    expectedVersion;
    actualVersion;
    unmet;
    cycle;
    constructor(code, message, extra) {
        super(message);
        this.name = 'TaskboardError';
        this.code = code;
        this.expectedVersion = extra?.expectedVersion;
        this.actualVersion = extra?.actualVersion;
        this.unmet = extra?.unmet;
        this.cycle = extra?.cycle;
    }
}
function canonicalJson(value) {
    if (value === null || value === undefined)
        return 'null';
    if (typeof value !== 'object')
        return JSON.stringify(value) ?? 'null';
    if (Array.isArray(value))
        return `[${value.map(canonicalJson).join(',')}]`;
    const entries = Object.entries(value)
        .filter(([, entry]) => entry !== undefined)
        .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
    return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`).join(',')}}`;
}
function checksumOf(task) {
    return createHash('sha256').update(canonicalJson(task), 'utf8').digest('hex');
}
function checkId(id) {
    if (id === '' || id.length > TASKBOARD_LIMITS.idChars) {
        throw new TaskboardError('invalid-input', `task id must be 1..${TASKBOARD_LIMITS.idChars} characters`);
    }
}
function checkTitle(title) {
    if (title === '' || title.length > TASKBOARD_LIMITS.titleChars) {
        throw new TaskboardError('invalid-input', `task title must be 1..${TASKBOARD_LIMITS.titleChars} characters`);
    }
}
function checkOwner(owner) {
    if (owner === '' || owner.length > TASKBOARD_LIMITS.ownerChars) {
        throw new TaskboardError('invalid-input', `task owner must be 1..${TASKBOARD_LIMITS.ownerChars} characters`);
    }
}
function checkDetail(detail) {
    if (detail.length > TASKBOARD_LIMITS.detailChars) {
        throw new TaskboardError('invalid-input', `task detail must be at most ${TASKBOARD_LIMITS.detailChars} characters`);
    }
}
function checkBlockedBy(blockedBy) {
    if (blockedBy.length > TASKBOARD_LIMITS.blockedByItems) {
        throw new TaskboardError('invalid-input', `task blocked_by must hold at most ${TASKBOARD_LIMITS.blockedByItems} ids`);
    }
    const seen = new Set();
    const out = [];
    for (const entry of blockedBy) {
        checkId(entry);
        if (!seen.has(entry)) {
            seen.add(entry);
            out.push(entry);
        }
    }
    return out;
}
function nowIso() {
    return new Date().toISOString();
}
function clone(task) {
    return { ...task, blocked_by: [...task.blocked_by] };
}
function parseLine(line, lineNo) {
    let parsed;
    try {
        parsed = JSON.parse(line);
    }
    catch {
        throw new TaskboardError('integrity', `store.jsonl line ${lineNo} is not valid JSON`);
    }
    if (typeof parsed !== 'object' || parsed === null) {
        throw new TaskboardError('integrity', `store.jsonl line ${lineNo} is not an object`);
    }
    const envelope = parsed;
    if (envelope['schema'] !== TASKBOARD_SCHEMA) {
        throw new TaskboardError('integrity', `store.jsonl line ${lineNo} carries an unknown schema`);
    }
    if (typeof envelope['checksum'] !== 'string') {
        throw new TaskboardError('integrity', `store.jsonl line ${lineNo} carries no checksum`);
    }
    const task = assertTaskRecord(envelope['task']);
    if (checksumOf(task) !== envelope['checksum']) {
        throw new TaskboardError('integrity', `store.jsonl line ${lineNo} fails its checksum (task ${task.id})`);
    }
    return task;
}
export class TaskBoard {
    dir;
    file;
    lockFile;
    lockTimeoutMs;
    lockStaleMs;
    tasks = new Map();
    constructor(dir, options) {
        this.dir = dir;
        this.file = join(dir, TASKBOARD_STORE_FILE);
        this.lockFile = join(dir, TASKBOARD_LOCK_FILE);
        this.lockTimeoutMs = checkLockMs('lockTimeoutMs', options.lockTimeoutMs, TASKBOARD_LOCK.defaultTimeoutMs);
        this.lockStaleMs = checkLockMs('lockStaleMs', options.lockStaleMs, TASKBOARD_LOCK.defaultStaleMs);
    }
    static async open(dir, options = {}) {
        const board = new TaskBoard(dir, options);
        await board.load();
        return board;
    }
    get directory() {
        return this.dir;
    }
    get size() {
        return this.tasks.size;
    }
    async reload() {
        await this.load();
    }
    get(id) {
        const task = this.tasks.get(id);
        if (task === undefined)
            throw new TaskboardError('not-found', `unknown task: ${id}`);
        return clone(task);
    }
    has(id) {
        return this.tasks.has(id);
    }
    list() {
        return [...this.tasks.values()].sort((left, right) => (left.id < right.id ? -1 : 1)).map(clone);
    }
    arrival() {
        return [...this.tasks.values()]
            .sort((left, right) => {
            const delta = (left.seq ?? Number.MAX_SAFE_INTEGER) - (right.seq ?? Number.MAX_SAFE_INTEGER);
            if (delta !== 0)
                return delta;
            return left.id < right.id ? -1 : 1;
        })
            .map(clone);
    }
    async create(input) {
        checkId(input.id);
        checkTitle(input.title);
        const blockedBy = checkBlockedBy(input.blocked_by ?? []);
        if (blockedBy.includes(input.id)) {
            throw new TaskboardError('invalid-input', `task ${input.id} cannot depend on itself`);
        }
        return this.withLock(async () => {
            await this.load();
            if (this.tasks.has(input.id)) {
                throw new TaskboardError('duplicate-id', `task id already exists: ${input.id}`);
            }
            if (this.tasks.size + 1 > TASKBOARD_LIMITS.maxTasks) {
                throw new TaskboardError('too-large', `board holds at most ${TASKBOARD_LIMITS.maxTasks} tasks`);
            }
            this.requireAcyclic(input.id, blockedBy);
            const stamped = nowIso();
            const task = {
                id: input.id,
                title: input.title,
                status: 'pending',
                owner: null,
                blocked_by: blockedBy,
                version: 1,
                seq: this.nextSeq(),
                createdAt: stamped,
                updatedAt: stamped,
                detail: null,
            };
            this.tasks.set(task.id, task);
            try {
                await this.persist();
            }
            catch (error) {
                this.tasks.delete(task.id);
                throw error;
            }
            return clone(task);
        });
    }
    async claim(id, owner, expectedVersion) {
        checkOwner(owner);
        return this.mutate(id, expectedVersion, (task) => {
            if (task.status !== 'pending') {
                throw new TaskboardError('invalid-transition', `task ${id} cannot be claimed from status ${task.status}`);
            }
            this.requireDependencies(task);
            return { ...task, status: 'in_progress', owner };
        });
    }
    async complete(id, expectedVersion) {
        return this.mutate(id, expectedVersion, (task) => {
            if (task.status !== 'in_progress') {
                throw new TaskboardError('invalid-transition', `task ${id} cannot complete from status ${task.status}`);
            }
            return { ...task, status: 'completed' };
        });
    }
    async fail(id, options) {
        if (options?.detail !== undefined)
            checkDetail(options.detail);
        return this.mutate(id, options?.expectedVersion, (task) => {
            if (task.status !== 'in_progress') {
                throw new TaskboardError('invalid-transition', `task ${id} cannot fail from status ${task.status}`);
            }
            return { ...task, status: 'failed', detail: options?.detail ?? task.detail };
        });
    }
    async blockTask(id, options) {
        if (options?.detail !== undefined)
            checkDetail(options.detail);
        return this.mutate(id, options?.expectedVersion, (task) => {
            if (task.status !== 'in_progress') {
                throw new TaskboardError('invalid-transition', `task ${id} cannot block from status ${task.status}`);
            }
            return { ...task, status: 'blocked', detail: options?.detail ?? task.detail };
        });
    }
    async requeue(id, expectedVersion) {
        return this.mutate(id, expectedVersion, (task) => {
            if (task.status === 'completed') {
                throw new TaskboardError('immutable', `task ${id} is completed and cannot change`);
            }
            if (task.status !== 'blocked' && task.status !== 'failed') {
                throw new TaskboardError('invalid-transition', `task ${id} cannot be requeued from status ${task.status}`);
            }
            return { ...task, status: 'pending', owner: null };
        });
    }
    async assign(id, owner, expectedVersion) {
        checkOwner(owner);
        return this.mutate(id, expectedVersion, (task) => {
            if (task.status === 'completed') {
                throw new TaskboardError('immutable', `task ${id} is completed and cannot change`);
            }
            if (task.status !== 'pending') {
                throw new TaskboardError('invalid-transition', `task ${id} cannot be assigned from status ${task.status}`);
            }
            this.requireDependencies(task);
            return { ...task, owner };
        });
    }
    async setDependencies(id, blockedBy, expectedVersion) {
        const next = checkBlockedBy(blockedBy);
        if (next.includes(id)) {
            throw new TaskboardError('invalid-input', `task ${id} cannot depend on itself`);
        }
        return this.mutate(id, expectedVersion, (task) => {
            if (task.status === 'completed') {
                throw new TaskboardError('immutable', `task ${id} is completed and cannot change`);
            }
            this.requireAcyclic(id, next);
            return { ...task, blocked_by: next };
        });
    }
    requireAcyclic(id, blockedBy) {
        const reachedFrom = new Map();
        const pending = [];
        for (const dep of blockedBy) {
            if (reachedFrom.has(dep))
                continue;
            reachedFrom.set(dep, undefined);
            pending.push(dep);
        }
        let cursor = pending.pop();
        while (cursor !== undefined) {
            if (cursor === id) {
                const cycle = [id];
                let step = reachedFrom.get(id);
                while (step !== undefined) {
                    cycle.push(step);
                    step = reachedFrom.get(step);
                }
                cycle.push(id);
                throw new TaskboardError('dependency-cycle', `task ${id} would close a dependency cycle: ${cycle.join(' -> ')}`, { cycle });
            }
            const row = this.tasks.get(cursor);
            if (row !== undefined) {
                for (const dep of row.blocked_by) {
                    if (reachedFrom.has(dep))
                        continue;
                    reachedFrom.set(dep, cursor);
                    pending.push(dep);
                }
            }
            cursor = pending.pop();
        }
    }
    requireDependencies(task) {
        const unmet = task.blocked_by.filter((dep) => {
            const predecessor = this.tasks.get(dep);
            return predecessor === undefined || predecessor.status !== 'completed';
        });
        if (unmet.length > 0) {
            throw new TaskboardError('dependency-blocked', `task ${task.id} waits on unfinished predecessors: ${unmet.join(', ')}`, { unmet });
        }
    }
    async mutate(id, expectedVersion, next) {
        return this.withLock(async () => {
            await this.load();
            const current = this.tasks.get(id);
            if (current === undefined)
                throw new TaskboardError('not-found', `unknown task: ${id}`);
            if (current.status === 'completed') {
                throw new TaskboardError('immutable', `task ${id} is completed and cannot change`);
            }
            if (expectedVersion !== undefined && current.version !== expectedVersion) {
                throw new TaskboardError('version-conflict', `task ${id} changed underneath you: expected version ${expectedVersion}, stored version ${current.version}`, { expectedVersion, actualVersion: current.version });
            }
            const updated = { ...next(current), version: current.version + 1, updatedAt: nowIso() };
            this.tasks.set(id, updated);
            try {
                await this.persist();
            }
            catch (error) {
                this.tasks.set(id, current);
                throw error;
            }
            return clone(updated);
        });
    }
    async withLock(work) {
        await mkdir(this.dir, { recursive: true });
        const owner = await lockOwnerRecord();
        const deadline = Date.now() + this.lockTimeoutMs;
        for (;;) {
            if (await this.takeLock(owner) === 'held') {
                if (await this.clearAbandonedLock())
                    continue;
                if (Date.now() >= deadline) {
                    throw new TaskboardError('io', `taskboard is held by another writer for longer than ${this.lockTimeoutMs} ms: ${this.lockFile}`);
                }
                await sleep(TASKBOARD_LOCK.retryMs);
                continue;
            }
            try {
                return await work();
            }
            finally {
                await this.releaseLock(owner);
            }
        }
    }
    async takeLock(owner) {
        let handle;
        try {
            handle = await open(this.lockFile, 'wx');
        }
        catch (error) {
            if (error?.code === 'EEXIST')
                return 'held';
            throw new TaskboardError('io', `taskboard lock failed: ${describe(error)}`);
        }
        let failure;
        try {
            await handle.writeFile(`${JSON.stringify(owner)}\n`, 'utf8');
        }
        catch (error) {
            failure = error;
        }
        try {
            await handle.close();
        }
        catch (error) {
            failure ??= error;
        }
        if (failure === undefined)
            return 'acquired';
        await this.releaseLock(owner);
        throw new TaskboardError('io', `taskboard lock failed: ${describe(failure)}`);
    }
    async releaseLock(owner) {
        for (let attempt = 0;; attempt += 1) {
            let text;
            try {
                text = await readFile(this.lockFile, 'utf8');
            }
            catch (error) {
                if (error?.code === 'ENOENT')
                    return;
                text = '';
            }
            const current = parseLockRecord(text);
            if (current !== undefined && !sameLockRecord(current, owner)) {
                warnLock('release-skipped', `taskboard lock ${this.lockFile} belongs to another writer now (pid ${current.pid}); this release leaves it alone`);
                return;
            }
            if (current === undefined && text.trim() !== '') {
                warnLock('release-skipped', `taskboard lock ${this.lockFile} does not hold a record this release wrote; leaving it for the age rule`);
                return;
            }
            try {
                await rm(this.lockFile, { force: true });
                return;
            }
            catch (error) {
                if (attempt >= TASKBOARD_LOCK.releaseAttempts) {
                    warnLock('release-failed', `taskboard lock ${this.lockFile} could not be removed after ${TASKBOARD_LOCK.releaseAttempts + 1} attempts (${describe(error)}); the next writer reclaims it once it is older than ${this.lockStaleMs} ms`);
                    return;
                }
                await sleep(TASKBOARD_LOCK.retryMs);
            }
        }
    }
    async clearAbandonedLock() {
        let seen;
        try {
            seen = await this.snapshotLock();
        }
        catch (error) {
            if (error?.code === 'ENOENT')
                return true;
            if (error instanceof TaskboardError)
                throw error;
            throw new TaskboardError('io', `taskboard lock check failed: ${describe(error)}`);
        }
        const record = parseLockRecord(seen.text);
        const age = Date.now() - seen.mtimeMs;
        const aged = age >= this.lockStaleMs;
        if (record === undefined) {
            if (!aged)
                return false;
            warnLock('legacy-lock', `taskboard lock ${this.lockFile} carries no owner identity; reclaiming it after ${Math.round(age)} ms (stale window ${this.lockStaleMs} ms). A bare-PID lock cannot be told apart from its reuse by another process`);
            return this.reapLock(undefined, seen);
        }
        const state = await lockOwnerState(record);
        if (state === 'live')
            return false;
        if (state === 'unknown') {
            if (!aged)
                return false;
            warnLock('unverified-lock', `taskboard lock ${this.lockFile} cannot be checked from this host; reclaiming it after ${Math.round(age)} ms (stale window ${this.lockStaleMs} ms)`);
            return this.reapLock(record, seen);
        }
        return this.reapLock(record, seen);
    }
    async reapLock(record, seen) {
        let current;
        try {
            current = await this.snapshotLock();
        }
        catch (error) {
            if (error?.code === 'ENOENT')
                return true;
            throw new TaskboardError('io', `taskboard lock check failed: ${describe(error)}`);
        }
        if (current.ino !== seen.ino || current.dev !== seen.dev)
            return false;
        const reparsed = parseLockRecord(current.text);
        const same = record === undefined
            ? current.text === seen.text
            : reparsed !== undefined && sameLockRecord(reparsed, record);
        if (!same)
            return false;
        await rm(this.lockFile, { force: true });
        return true;
    }
    async snapshotLock() {
        const info = await stat(this.lockFile);
        const text = await readFile(this.lockFile, 'utf8');
        return { text, ino: info.ino, dev: info.dev, mtimeMs: info.mtimeMs };
    }
    async load() {
        let info;
        try {
            info = await stat(this.file);
        }
        catch (error) {
            if (error?.code === 'ENOENT') {
                this.tasks.clear();
                return;
            }
            throw new TaskboardError('io', `taskboard stat failed: ${describe(error)}`);
        }
        if (!info.isFile())
            throw new TaskboardError('io', `taskboard path is not a regular file: ${this.file}`);
        if (info.size > TASKBOARD_LIMITS.maxBytes) {
            throw new TaskboardError('too-large', `taskboard store is ${info.size} bytes, above the ${TASKBOARD_LIMITS.maxBytes} bound`);
        }
        let text;
        try {
            text = await readFile(this.file, 'utf8');
        }
        catch (error) {
            throw new TaskboardError('io', `taskboard read failed: ${describe(error)}`);
        }
        const next = new Map();
        const lines = text.split('\n');
        lines.forEach((line, index) => {
            if (line.trim() === '')
                return;
            const task = parseLine(line, index + 1);
            if (next.has(task.id))
                throw new TaskboardError('integrity', `store.jsonl holds task ${task.id} twice`);
            next.set(task.id, task);
        });
        if (next.size > TASKBOARD_LIMITS.maxTasks) {
            throw new TaskboardError('too-large', `taskboard store holds more than ${TASKBOARD_LIMITS.maxTasks} tasks`);
        }
        this.tasks.clear();
        for (const [id, task] of next)
            this.tasks.set(id, task);
        this.stampLegacyArrival();
    }
    stampLegacyArrival() {
        if (![...this.tasks.values()].some((task) => task.seq === undefined))
            return;
        let index = 0;
        for (const [id, task] of this.tasks) {
            index += 1;
            this.tasks.set(id, { ...task, seq: task.seq ?? index });
        }
    }
    nextSeq() {
        let highest = 0;
        for (const task of this.tasks.values()) {
            if (task.seq !== undefined && task.seq > highest)
                highest = task.seq;
        }
        return highest + 1;
    }
    async persist() {
        const rows = [...this.tasks.values()]
            .sort((left, right) => (left.id < right.id ? -1 : 1))
            .map((task) => ({ schema: TASKBOARD_SCHEMA, checksum: checksumOf(task), task }));
        const file = rows.length === 0 ? '' : `${rows.map((row) => JSON.stringify(row)).join('\n')}\n`;
        const fileBytes = Buffer.byteLength(file, 'utf8');
        if (fileBytes > TASKBOARD_LIMITS.maxBytes) {
            throw new TaskboardError('too-large', `taskboard store would be ${fileBytes} bytes, above the ${TASKBOARD_LIMITS.maxBytes} bound`);
        }
        const dir = dirname(this.file);
        const tmp = join(dir, `.${basename(this.file)}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`);
        try {
            await mkdir(dir, { recursive: true });
            const handle = await open(tmp, 'w');
            try {
                await handle.writeFile(file, 'utf8');
                await handle.sync();
            }
            finally {
                await handle.close();
            }
        }
        catch (error) {
            await rm(tmp, { force: true }).catch(() => undefined);
            throw new TaskboardError('io', `taskboard temporary write failed: ${describe(error)}`);
        }
        try {
            await rename(tmp, this.file);
        }
        catch (error) {
            await rm(tmp, { force: true }).catch(() => undefined);
            throw new TaskboardError('io', `taskboard rename failed: ${describe(error)}`);
        }
        try {
            const dirHandle = await open(dir, 'r');
            try {
                await dirHandle.sync();
            }
            finally {
                await dirHandle.close();
            }
        }
        catch {
        }
    }
}
export async function openTaskboard(dir, options = {}) {
    return TaskBoard.open(dir, options);
}
function checkLockMs(name, value, fallback) {
    if (value === undefined)
        return fallback;
    if (!Number.isFinite(value) || value < 0) {
        throw new TaskboardError('invalid-input', `${name} must be a non-negative number of milliseconds`);
    }
    return value;
}
const SELF_STARTED_AT = Date.now() - Math.round(process.uptime() * 1000);
const SELF_START_TOLERANCE_MS = 2_000;
const SELF_HOST = hostname();
async function lockOwnerRecord() {
    const identity = await procIdentity(process.pid);
    return {
        pid: process.pid,
        nonce: randomBytes(9).toString('hex'),
        startedAt: SELF_STARTED_AT,
        host: SELF_HOST,
        ...(identity === undefined || identity === 'gone'
            ? {}
            : { bootId: identity.bootId, startTicks: identity.startTicks }),
    };
}
function parseLockRecord(text) {
    const trimmed = text.trim();
    if (!trimmed.startsWith('{'))
        return undefined;
    let candidate;
    try {
        candidate = JSON.parse(trimmed);
    }
    catch {
        return undefined;
    }
    if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate))
        return undefined;
    const value = candidate;
    const pid = value['pid'];
    const nonce = value['nonce'];
    const startedAt = value['startedAt'];
    const host = value['host'];
    if (typeof pid !== 'number' || !Number.isSafeInteger(pid) || pid <= 0)
        return undefined;
    if (typeof nonce !== 'string' || nonce === '')
        return undefined;
    if (typeof startedAt !== 'number' || !Number.isFinite(startedAt) || startedAt <= 0)
        return undefined;
    if (typeof host !== 'string' || host === '')
        return undefined;
    const bootId = typeof value['bootId'] === 'string' ? value['bootId'] : undefined;
    const startTicks = typeof value['startTicks'] === 'string' ? value['startTicks'] : undefined;
    return {
        pid,
        nonce,
        startedAt,
        host,
        ...(bootId === undefined ? {} : { bootId }),
        ...(startTicks === undefined ? {} : { startTicks }),
    };
}
function sameLockRecord(left, right) {
    return (left.pid === right.pid &&
        left.nonce === right.nonce &&
        left.startedAt === right.startedAt &&
        left.host === right.host &&
        left.bootId === right.bootId &&
        left.startTicks === right.startTicks);
}
async function lockOwnerState(record) {
    if (record.host !== SELF_HOST)
        return 'unknown';
    if (record.pid === process.pid) {
        return Math.abs(record.startedAt - SELF_STARTED_AT) <= SELF_START_TOLERANCE_MS ? 'live' : 'dead';
    }
    if (record.bootId !== undefined && record.startTicks !== undefined) {
        const current = await procIdentity(record.pid);
        if (current === 'gone')
            return 'dead';
        if (current !== undefined) {
            return current.bootId === record.bootId && current.startTicks === record.startTicks ? 'live' : 'dead';
        }
    }
    try {
        process.kill(record.pid, 0);
        return 'live';
    }
    catch (error) {
        const code = error?.code;
        if (code === 'ESRCH')
            return 'dead';
        return code === 'EPERM' ? 'live' : 'unknown';
    }
}
async function procIdentity(pid) {
    if (process.platform !== 'linux')
        return undefined;
    let statText;
    try {
        statText = await readFile(`/proc/${pid}/stat`, 'utf8');
    }
    catch (error) {
        return error?.code === 'ENOENT' ? 'gone' : undefined;
    }
    const close = statText.lastIndexOf(')');
    if (close < 0)
        return undefined;
    const fields = statText.slice(close + 1).trim().split(/\s+/);
    const startTicks = fields[19];
    if (startTicks === undefined || !/^\d+$/.test(startTicks))
        return undefined;
    let bootId;
    try {
        bootId = (await readFile('/proc/sys/kernel/random/boot_id', 'utf8')).trim();
    }
    catch {
        return undefined;
    }
    if (bootId === '')
        return undefined;
    return { bootId, startTicks };
}
function warnLock(code, message) {
    process.emitWarning(message, { type: 'TaskboardLockWarning', code });
}
function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
function describe(error) {
    return error instanceof Error ? error.message : String(error);
}
//# sourceMappingURL=store.js.map