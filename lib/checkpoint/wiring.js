import { readdirSync, readFileSync, statSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { homedir } from 'node:os';
import { phaseLabel, parseMemberLabel } from '../naming.js';
import { redactError, redactSecrets } from '../redact.js';
import { assertCheckpoint, CHECKPOINT_LIMITS, ENGINE_HOOK_LIMITS, limitContractViolations, verifyCheckpointIntegrity } from './schema.js';
import { checkpointFileName, pruneCheckpoints, readCheckpoint, writeCheckpoint } from './writer.js';
export const CHECKPOINT_WIRING_LIMITS = {
    intervalMs: { min: 1_000, max: 300_000, default: 30_000 },
    maxConsecutiveFailures: 3,
    rememberedRuns: 4,
    observedCalls: 512,
    unloadWriteTimeoutMs: 3_000,
    staleAfterMs: { min: 1_000, max: 86_400_000, default: 120_000 },
    resumeAgeMs: { min: 3_600_000, max: 2_592_000_000, default: 604_800_000 },
    statusScan: 24,
};
export const HOST_ROLES = ['planner', 'worker', 'verifier', 'supervisor', 'synthesizer'];
export function isHostRole(value) {
    return typeof value === 'string' && HOST_ROLES.includes(value);
}
export function checkpointDir(options = {}) {
    if (options.dir !== undefined && options.dir.trim() !== '')
        return options.dir;
    const override = process.env.DSH_WORKFLOW_CHECKPOINT_DIR;
    if (override !== undefined && override.trim() !== '')
        return override;
    const home = process.env.DSH_HOME;
    const base = home !== undefined && home.trim() !== '' ? home : join(homedir(), '.dsh');
    return join(base, 'checkpoints', 'dsh-workflow');
}
export function checkpointFile(runId, options = {}) {
    return join(checkpointDir(options), checkpointFileName(runId));
}
const prunedDirectories = new Set();
const PRUNED_DIRECTORY_MEMORY = 8;
export function readLatestCheckpointSync(options = {}) {
    if (options.runId !== undefined) {
        const path = checkpointFile(options.runId, options);
        try {
            const parsed = JSON.parse(readFileSync(path, 'utf8'));
            const checkpoint = assertCheckpoint(parsed);
            if (!verifyCheckpointIntegrity(checkpoint).ok)
                return undefined;
            if (checkpoint.run.runId !== options.runId)
                return undefined;
            if (options.sessionId !== undefined && checkpoint.run.sessionId !== options.sessionId)
                return undefined;
            return { path, checkpoint };
        }
        catch {
            return undefined;
        }
    }
    let names;
    try {
        names = readdirSync(checkpointDir(options)).filter(name => name.endsWith('.json'));
    }
    catch {
        return undefined;
    }
    const ranked = [];
    for (const name of names) {
        try {
            const info = statSync(join(checkpointDir(options), name));
            if (info.isFile())
                ranked.push({ name, mtimeMs: info.mtimeMs });
        }
        catch {
        }
    }
    ranked.sort((left, right) => right.mtimeMs - left.mtimeMs || (left.name < right.name ? -1 : left.name > right.name ? 1 : 0));
    const candidates = options.runId === undefined
        ? ranked.slice(0, CHECKPOINT_WIRING_LIMITS.statusScan)
        : ranked;
    for (const candidate of candidates) {
        const path = join(checkpointDir(options), candidate.name);
        try {
            const parsed = JSON.parse(readFileSync(path, 'utf8'));
            const checkpoint = assertCheckpoint(parsed);
            if (!verifyCheckpointIntegrity(checkpoint).ok)
                continue;
            if (options.sessionId !== undefined && checkpoint.run.sessionId !== options.sessionId)
                continue;
            if (options.runId !== undefined && checkpoint.run.runId !== options.runId)
                continue;
            return { path, checkpoint };
        }
        catch {
        }
    }
    return undefined;
}
const PHASE_KINDS = ['plan', 'execute', 'verify', 'synthesize', 'answer'];
export function phaseFromTitle(title) {
    if (typeof title !== 'string')
        return undefined;
    const trimmed = title.trim();
    if (trimmed === '')
        return undefined;
    const lower = trimmed.toLowerCase();
    for (const kind of PHASE_KINDS) {
        if (lower === kind)
            return kind;
        if (trimmed === phaseLabel(kind, 'zh') || trimmed === phaseLabel(kind, 'en'))
            return kind;
    }
    return undefined;
}
export const RESUME_DECISION_WIRING = {
    wired: true,
    entry: 'src/run.ts:runWorkflow',
    note: 'runWorkflow scans the checkpoint directory at startup and carries a resume seed as carry-over context',
};
export function resumeDecision(checkpoint, options = {}) {
    const now = options.now ?? Date.now();
    const staleAfterMs = boundedStaleness(options.staleAfterMs ?? CHECKPOINT_WIRING_LIMITS.staleAfterMs.default);
    const runId = checkpoint.run.runId;
    const unfinished = checkpoint.tasks.filter(task => task.status !== 'verified').map(task => task.id);
    const seed = checkpoint.minContext.digest;
    if (checkpoint.run.status === 'completed') {
        return {
            action: 'none',
            reason: 'the run already completed, so re-driving it would redo verified work',
            runId,
            unfinished: [],
            seed,
        };
    }
    if (checkpoint.run.status === 'running') {
        const aheadMs = checkpoint.time.updatedAtMs - now;
        const ageMs = aheadMs > 0 ? 0 : now - checkpoint.time.updatedAtMs;
        if (ageMs < staleAfterMs) {
            return {
                action: 'wait',
                reason: aheadMs > 0
                    ? `the checkpoint is stamped ${aheadMs} ms in the future, so this clock cannot tell whether the run that wrote it is still alive (treated as live)`
                    : `the checkpoint was written ${ageMs} ms ago (below ${staleAfterMs} ms), so the process that owns the run may still be alive`,
                runId,
                unfinished,
                seed,
            };
        }
    }
    if (isCallerCancellation(checkpoint.run.cause)) {
        return {
            action: 'none',
            reason: `the caller cancelled this run, so re-driving it would restart work a person chose to stop; ${unfinished.length} task(s) were left unfinished`,
            runId,
            unfinished,
            seed,
        };
    }
    if (unfinished.length === 0) {
        if (checkpoint.tasks.length === 0) {
            return {
                action: 'none',
                reason: 'the checkpoint carries no task rows (it was taken before the run produced a report), so a new run has nothing named to re-drive',
                runId,
                unfinished,
                seed,
            };
        }
        return {
            action: 'none',
            reason: `status ${checkpoint.run.status} with every task verified, so there is nothing a new run could add`,
            runId,
            unfinished,
            seed,
        };
    }
    return {
        action: 'resume',
        reason: `${unfinished.length} task(s) were not verified when the checkpoint was taken (status ${checkpoint.run.status}); a new run can re-drive them from the recorded context`,
        runId,
        unfinished,
        seed,
    };
}
function isCallerCancellation(cause) {
    return cause !== undefined && cause.trim() === 'cancelled';
}
function boundedStaleness(value) {
    if (!Number.isFinite(value))
        return CHECKPOINT_WIRING_LIMITS.staleAfterMs.default;
    return Math.min(CHECKPOINT_WIRING_LIMITS.staleAfterMs.max, Math.max(CHECKPOINT_WIRING_LIMITS.staleAfterMs.min, Math.trunc(value)));
}
function boundedResumeAge(value) {
    if (!Number.isFinite(value))
        return CHECKPOINT_WIRING_LIMITS.resumeAgeMs.default;
    return Math.min(CHECKPOINT_WIRING_LIMITS.resumeAgeMs.max, Math.max(CHECKPOINT_WIRING_LIMITS.resumeAgeMs.min, Math.trunc(value)));
}
export const RESUME_SCAN_TIMEOUT_MS = 2_000;
const realLister = {
    listCheckpointFiles: async (dir) => readdir(dir),
    checkpointMtimeMs: async (path) => {
        try {
            const info = await stat(path);
            if (!info.isFile())
                return undefined;
            return info.mtimeMs;
        }
        catch {
            return undefined;
        }
    },
};
export async function findResumableCheckpoint(options = {}) {
    const scanTimeoutMs = options.scanTimeoutMs;
    if (scanTimeoutMs !== undefined && !(scanTimeoutMs > 0))
        return undefined;
    const budgetMs = scanTimeoutMs === undefined || !Number.isFinite(scanTimeoutMs)
        ? RESUME_SCAN_TIMEOUT_MS
        : scanTimeoutMs;
    return await scanWithBudget(options, budgetMs);
}
async function scanWithBudget(options, budgetMs) {
    let timer;
    const budget = new Promise(resolve => {
        timer = setTimeout(() => resolve('budget'), budgetMs);
        const unref = timer.unref;
        if (typeof unref === 'function')
            unref.call(timer);
    });
    try {
        return await Promise.race([scanDirectory(options), budget.then(() => undefined)]);
    }
    finally {
        if (timer !== undefined)
            clearTimeout(timer);
    }
}
async function scanDirectory(options) {
    const dir = checkpointDir(options);
    const lister = options.lister ?? realLister;
    let names;
    try {
        names = await lister.listCheckpointFiles(dir);
    }
    catch {
        return undefined;
    }
    const files = names
        .filter(name => name.startsWith('checkpoint-') && name.endsWith('.json'))
        .map(name => join(dir, name));
    const withTime = [];
    for (const path of files) {
        const mtimeMs = await lister.checkpointMtimeMs(path);
        if (mtimeMs === undefined)
            continue;
        withTime.push({ path, mtimeMs });
    }
    withTime.sort((left, right) => right.mtimeMs - left.mtimeMs || (left.path < right.path ? -1 : left.path > right.path ? 1 : 0));
    const logger = options.logger;
    const sessionId = options.sessionId;
    const resumeAgeMs = boundedResumeAge(options.maxResumeAgeMs ?? CHECKPOINT_WIRING_LIMITS.resumeAgeMs.default);
    const now = options.now ?? Date.now();
    let windowNoted = false;
    for (const candidate of withTime) {
        if (now - candidate.mtimeMs > resumeAgeMs) {
            if (!windowNoted) {
                windowNoted = true;
                logger?.info?.(`checkpoint ${basename(candidate.path)} is older than the ${resumeAgeMs} ms resume window and was not replayed`);
            }
            continue;
        }
        let checkpoint;
        try {
            checkpoint = await readCheckpoint(candidate.path);
        }
        catch (error) {
            logger?.warn?.(`checkpoint ${basename(candidate.path)} unreadable, skipped: ${redactError(error)}`);
            continue;
        }
        if (sessionId !== undefined) {
            if (checkpoint.run.sessionId !== sessionId)
                continue;
        }
        const decision = resumeDecision(checkpoint, options);
        if (decision.action !== 'resume') {
            return undefined;
        }
        logger?.info?.(`resuming from ${basename(candidate.path)} (${decision.unfinished.length} unfinished task(s)): ${decision.reason}`);
        return { path: candidate.path, checkpoint, decision };
    }
    return undefined;
}
export function resumeCarryover(callerCarryover, resumed) {
    if (callerCarryover !== undefined && callerCarryover.trim() !== '')
        return callerCarryover;
    if (resumed === undefined)
        return undefined;
    const seed = resumed.decision.seed.trim();
    if (seed === '')
        return undefined;
    return [
        resumed.decision.reason,
        `unfinished: ${resumed.decision.unfinished.join(', ')}`,
        `context: ${seed}`,
    ].join('\n');
}
export function createCheckpointRecorder(options) {
    const clock = options.now ?? (() => Date.now());
    const schedule = options.schedule ?? ((fn, ms) => setInterval(fn, ms));
    const cancelSchedule = options.cancelSchedule ?? ((handle) => { clearInterval(handle); });
    const logger = options.logger ?? { warn: () => { } };
    const directoryOptions = options.directory === undefined ? {} : { dir: options.directory };
    const limits = {
        ...options.limits?.maxConcurrency === undefined ? {} : { maxConcurrency: nonNegative(options.limits.maxConcurrency) },
        ...options.limits?.maxRetries === undefined ? {} : { maxRetries: nonNegative(options.limits.maxRetries) },
        ...options.limits?.maxTasks === undefined ? {} : { maxTasks: Math.max(1, nonNegative(options.limits.maxTasks)) },
        ...options.limits?.timeoutMs === undefined ? {} : { timeoutMs: nonNegative(options.limits.timeoutMs) },
    };
    const intervalMs = boundedInterval(options.intervalMs ?? CHECKPOINT_WIRING_LIMITS.intervalMs.default);
    const recordableTimeoutMs = limits.timeoutMs !== undefined
        && limits.timeoutMs >= 1
        && limits.timeoutMs <= CHECKPOINT_LIMITS.msCeiling
        ? limits.timeoutMs
        : undefined;
    const recordedLimits = {
        ...limits,
        ...recordableTimeoutMs === undefined ? {} : { timeoutMs: recordableTimeoutMs },
    };
    if (recordableTimeoutMs === undefined)
        delete recordedLimits.timeoutMs;
    const wiring = {
        startedAtMs: options.startedAtMs ?? clock(),
        intervalMs,
        disposed: false,
        writes: 0,
        failures: 0,
        writesStopped: false,
        limitContractWarned: false,
        listeners: [],
        stages: new Map(),
        agents: new Map(),
        children: new Map(),
        live: new Map(),
    };
    const warnLimitContract = (runId) => {
        if (wiring.limitContractWarned)
            return;
        wiring.limitContractWarned = true;
        const violations = limitContractViolations({
            maxConcurrency: limits.maxConcurrency ?? ENGINE_HOOK_LIMITS.maxConcurrency.default,
            maxRetries: limits.maxRetries ?? ENGINE_HOOK_LIMITS.maxRetries.default,
        });
        if (violations.length === 0)
            return;
        logger.warn(`checkpoint limits for run ${runId} are outside the documented engine-hook contract ` +
            `(AGENTS.md, D-003): ${violations.join('; ')}`);
    };
    const deadlineAtMs = () => {
        if (recordableTimeoutMs === undefined)
            return undefined;
        return wiring.startedAtMs + recordableTimeoutMs;
    };
    const runIdOf = (info) => {
        if (typeof info !== 'object' || info === null)
            return '';
        const raw = info.id;
        if (typeof raw === 'string')
            return raw.trim();
        if (typeof raw === 'number' && Number.isFinite(raw))
            return String(raw);
        return '';
    };
    const runNameOf = (run) => {
        const raw = run?.meta?.name;
        if (typeof raw !== 'string')
            return undefined;
        const trimmed = redactSecrets(raw.trim()).slice(0, CHECKPOINT_LIMITS.titleChars).trim();
        return trimmed === '' ? undefined : trimmed;
    };
    const stagesOf = (runId) => {
        const existing = wiring.stages.get(runId);
        if (existing !== undefined)
            return existing;
        if (wiring.stages.size >= CHECKPOINT_WIRING_LIMITS.rememberedRuns) {
            const oldest = wiring.stages.keys().next();
            if (!oldest.done)
                wiring.stages.delete(oldest.value);
        }
        const created = [];
        wiring.stages.set(runId, created);
        return created;
    };
    const agentsOf = (runId) => {
        const existing = wiring.agents.get(runId);
        if (existing !== undefined)
            return existing;
        const created = { started: 0, failed: 0, cancelled: 0 };
        if (wiring.agents.size >= CHECKPOINT_WIRING_LIMITS.rememberedRuns) {
            const oldest = wiring.agents.keys().next();
            if (!oldest.done)
                wiring.agents.delete(oldest.value);
        }
        wiring.agents.set(runId, created);
        return created;
    };
    const childrenOf = (runId) => {
        const existing = wiring.children.get(runId);
        if (existing !== undefined)
            return existing;
        const created = [];
        if (wiring.children.size >= CHECKPOINT_WIRING_LIMITS.rememberedRuns) {
            const oldest = wiring.children.keys().next();
            if (!oldest.done)
                wiring.children.delete(oldest.value);
        }
        wiring.children.set(runId, created);
        return created;
    };
    const closeOpenStage = (runId, status, at, error) => {
        const rows = wiring.stages.get(runId);
        if (rows === undefined || rows.length === 0)
            return;
        const last = rows[rows.length - 1];
        if (last === undefined || last.endedAtMs !== undefined)
            return;
        last.endedAtMs = at;
        last.status = status;
        if (error !== undefined)
            last.error = error;
    };
    const notePhase = (info, title) => {
        const runId = runIdOf(info);
        if (runId === '')
            return;
        if (wiring.runId !== undefined && runId !== wiring.runId)
            return;
        const phase = phaseFromTitle(title);
        if (phase === undefined)
            return;
        const rows = stagesOf(runId);
        if (rows.some(row => row.phase === phase))
            return;
        const at = clock();
        closeOpenStage(runId, 'completed', at);
        if (rows.length >= CHECKPOINT_LIMITS.maxStages)
            return;
        rows.push({ phase, status: 'running', startedAtMs: at });
    };
    const noteAgent = (info, settled, payload) => {
        const runId = runIdOf(info);
        if (runId === '')
            return;
        if (wiring.runId !== undefined && runId !== wiring.runId)
            return;
        const counters = agentsOf(runId);
        const member = agentPayloadOf(payload);
        const outcome = member['outcome'];
        const seq = payloadSeq(member);
        const at = clock();
        if (settled) {
            if (outcome === 'failed')
                counters.failed += 1;
            else if (outcome === 'cancelled')
                counters.cancelled += 1;
            if (seq !== undefined)
                wiring.live.delete(seq);
        }
        else {
            counters.started += 1;
            if (seq !== undefined && counters.started <= CHECKPOINT_LIMITS.maxAgents) {
                const phase = payloadText(member, 'phase') ?? '';
                const label = payloadText(member, 'label') ?? '';
                const childId = payloadText(member, 'childId');
                wiring.live.set(seq, {
                    seq,
                    ...childId === undefined ? {} : { childId },
                    lastStep: phase !== '' ? phase : label !== '' ? label : 'child call in flight',
                    startedAtMs: at,
                });
            }
        }
        const rows = childrenOf(runId);
        const known = seq === undefined ? undefined : rows.find(row => row.seq === seq);
        if (known !== undefined) {
            if (!settled)
                return;
            known.status = statusFromOutcome(outcome);
            known.endedAtMs = at;
            return;
        }
        if (rows.length >= CHECKPOINT_WIRING_LIMITS.observedCalls)
            return;
        rows.push(observedCallOf(seq ?? rows.length + 1, member, settled, at));
    };
    const noteEnd = (info, result) => {
        const runId = runIdOf(info);
        if (runId === '')
            return;
        if (wiring.runId !== undefined && runId !== wiring.runId)
            return;
        const stopReason = typeof result === 'object' && result !== null ? result.stopReason : undefined;
        const error = typeof result === 'object' && result !== null ? result.error : undefined;
        if (stopReason === 'cancelled' && wiring.cancelReason === undefined) {
            wiring.cancelReason = 'the engine reported the run cancelled';
        }
        const status = stopReason === 'completed' ? 'completed' : stopReason === 'cancelled' ? 'cancelled' : 'failed';
        closeOpenStage(runId, status, clock(), typeof error === 'string' && error !== '' ? error : undefined);
    };
    const subscribe = () => {
        const source = options.eventSource;
        const on = source === undefined ? undefined : source.on;
        if (typeof on !== 'function')
            return;
        const bind = (name, listener) => {
            try {
                const off = on.call(source, name, listener);
                if (typeof off === 'function')
                    wiring.listeners.push(off);
            }
            catch (error) {
                logger.warn(`checkpoint wiring could not subscribe to ${name}: ${redactError(error)}`);
            }
        };
        bind('workflow/phase', (info, title) => { notePhase(info, title); });
        bind('workflow/agent-start', (info, member) => { noteAgent(info, false, member); });
        bind('workflow/agent-end', (info, member) => { noteAgent(info, true, member); });
        bind('workflow/end', (info, result) => { noteEnd(info, result); });
    };
    const settledStatus = () => {
        if (wiring.report !== undefined)
            return reportStatus(wiring.report.status);
        if (wiring.stopReason === 'cancelled')
            return 'cancelled';
        if (wiring.stopReason !== undefined)
            return 'failed';
        return undefined;
    };
    const statusNow = (at) => {
        const settled = settledStatus();
        if (settled !== undefined)
            return settled;
        if (wiring.unloadedReason !== undefined)
            return 'cancelled';
        const deadline = deadlineAtMs();
        if (deadline !== undefined && at >= deadline)
            return 'failed';
        return 'running';
    };
    const watchdogNow = (at) => {
        const deadline = deadlineAtMs();
        const deadlineHit = wiring.deadlineReason !== undefined || (deadline !== undefined && at >= deadline);
        const settled = settledStatus();
        const unloadedUnsettled = wiring.unloadedReason !== undefined && settled === undefined;
        const cancelReason = unloadedUnsettled
            ? wiring.unloadedReason
            : settled === undefined
                ? wiring.cancelReason ?? wiring.deadlineReason
                : settled === 'cancelled' ? wiring.cancelReason ?? wiring.unloadedReason ?? wiring.deadlineReason : undefined;
        return {
            deadlineHit,
            cancelled: unloadedUnsettled || wiring.cancelReason !== undefined || settled === 'cancelled',
            ...recordableTimeoutMs === undefined ? {} : { deadlineMs: recordableTimeoutMs },
            ...cancelReason === undefined ? {} : { cancelReason },
        };
    };
    const liveInFlight = () => {
        const rows = [...wiring.live.values()]
            .sort((left, right) => left.seq - right.seq)
            .slice(0, CHECKPOINT_LIMITS.maxAgents)
            .map(row => ({
            seq: row.seq,
            ...row.childId === undefined ? {} : { childId: row.childId },
            lastStep: row.lastStep,
            startedAtMs: row.startedAtMs,
        }));
        return rows.length === 0 ? { inFlight: [] } : { inFlight: rows };
    };
    const snapshot = () => {
        const runId = wiring.runId;
        if (runId === undefined)
            return undefined;
        const at = clock();
        const report = wiring.report;
        const stages = (wiring.stages.get(runId) ?? []).map(row => ({ ...row }));
        const deadline = deadlineAtMs();
        const git = options.git?.();
        const input = {
            run: {
                runId,
                objective: options.objective,
                status: statusNow(at),
                ...options.sessionId === undefined ? {} : { sessionId: options.sessionId },
                ...wiring.runName === undefined ? {} : { name: wiring.runName },
                ...wiring.cause === undefined && wiring.unloadedReason === undefined
                    ? {}
                    : { cause: wiring.unloadedReason ?? wiring.cause ?? '' },
            },
            plan: report === undefined
                ? { source: 'unavailable', tasks: [] }
                : planFromReport(report),
            stages,
            agents: report === undefined
                ? agentsFromObserved(wiring.children.get(runId) ?? [])
                : agentsFromReport(report),
            ...liveInFlight(),
            time: {
                startedAtMs: wiring.startedAtMs,
                updatedAtMs: at,
                ...at - wiring.startedAtMs >= 0 && at - wiring.startedAtMs <= CHECKPOINT_LIMITS.msCeiling
                    ? { durationMs: at - wiring.startedAtMs }
                    : {},
                ...deadline === undefined ? {} : { deadlineAtMs: deadline },
            },
            limits: recordedLimits,
            watchdog: watchdogNow(at),
            ...git === undefined ? {} : { git },
        };
        if (report !== undefined) {
            input.tasks = tasksFromReport(report);
            input.evidence = evidenceFromReport(report);
        }
        else {
            const observed = tasksFromObserved(wiring.children.get(runId) ?? []);
            if (observed.length > 0)
                input.tasks = observed;
        }
        if (options.minContextDigest !== undefined && options.minContextDigest.trim() !== '') {
            input.minContext = { objective: options.objective, digest: options.minContextDigest };
        }
        return input;
    };
    const writeOnce = async (terminal) => {
        const runId = wiring.runId;
        const input = snapshot();
        if (runId === undefined || input === undefined) {
            return { ok: false, reason: 'not-adopted', detail: 'no engine run has been adopted, so there is nothing to describe', terminal };
        }
        const file = checkpointFile(runId, directoryOptions);
        try {
            const result = await writeCheckpoint(file, input);
            wiring.writes += 1;
            wiring.failures = 0;
            wiring.lastPath = result.path;
            return { ok: true, path: result.path, bytes: result.bytes, checksum: result.checksum, terminal };
        }
        catch (error) {
            wiring.failures += 1;
            const detail = redactError(error);
            const reason = typeof error.reason === 'string' ? String(error.reason) : 'io';
            logger.warn(`checkpoint write failed for run ${runId} (${reason}): ${detail}`);
            return { ok: false, reason, detail, terminal };
        }
    };
    const write = async (terminal) => {
        const running = wiring.inFlight;
        if (running !== undefined) {
            if (!terminal)
                return running;
            await running.catch(() => undefined);
            if (wiring.inFlight !== undefined) {
                await wiring.inFlight.catch(() => undefined);
            }
        }
        const started = writeOnce(terminal);
        const guarded = started.finally(() => {
            if (wiring.inFlight === guarded)
                delete wiring.inFlight;
        });
        wiring.inFlight = guarded;
        return guarded;
    };
    const armTimer = () => {
        if (wiring.disposed || wiring.timer !== undefined)
            return;
        try {
            const handle = schedule(() => { void tick(); }, wiring.intervalMs);
            const unref = handle?.unref;
            if (typeof unref === 'function')
                unref.call(handle);
            wiring.timer = handle;
        }
        catch (error) {
            logger.warn(`checkpoint timer could not start: ${redactError(error)}`);
        }
    };
    const disarmTimer = () => {
        if (wiring.timer === undefined)
            return;
        const handle = wiring.timer;
        wiring.timer = undefined;
        try {
            cancelSchedule(handle);
        }
        catch (error) {
            logger.warn(`checkpoint timer could not be cleared: ${redactError(error)}`);
        }
    };
    const release = () => {
        if (wiring.disposed)
            return;
        wiring.disposed = true;
        disarmTimer();
        for (const off of wiring.listeners) {
            try {
                off();
            }
            catch {
            }
        }
        wiring.listeners = [];
        wiring.live.clear();
        if (options.state !== undefined)
            unregisterCheckpointRecorder(options.state, recorder);
    };
    const tick = async () => {
        if (wiring.disposed || wiring.unloadedReason !== undefined)
            return undefined;
        if (wiring.runId === undefined)
            return undefined;
        if (wiring.failures >= CHECKPOINT_WIRING_LIMITS.maxConsecutiveFailures) {
            if (!wiring.writesStopped) {
                wiring.writesStopped = true;
                logger.warn(`checkpoint writes for run ${wiring.runId} stopped after ${wiring.failures} consecutive failures; ` +
                    'the run continues without further checkpoints');
            }
            return undefined;
        }
        return write(false);
    };
    const pruneInBackground = () => {
        if (options.prune === false)
            return;
        let dir;
        try {
            dir = checkpointDir(directoryOptions);
        }
        catch (error) {
            logger.warn(`checkpoint prune skipped: ${redactError(error)}`);
            return;
        }
        if (prunedDirectories.has(dir))
            return;
        if (prunedDirectories.size >= PRUNED_DIRECTORY_MEMORY)
            prunedDirectories.clear();
        prunedDirectories.add(dir);
        const resumeWindowMs = boundedResumeAge(options.maxResumeAgeMs ?? CHECKPOINT_WIRING_LIMITS.resumeAgeMs.default);
        void pruneCheckpoints({ dir, resumeAgeMs: resumeWindowMs }).then((result) => {
            if (result.error !== undefined) {
                logger.warn(`checkpoint prune of ${result.dir} failed: ${result.error}`);
                return;
            }
            if (result.removed.length > 0) {
                logger.info?.(`checkpoint prune removed ${result.removed.length} expired file(s) from ${result.dir}`);
            }
            for (const failure of result.failed) {
                logger.warn(`checkpoint prune could not remove ${basename(failure.path)}: ${failure.reason}`);
            }
        }).catch((error) => {
            logger.warn(`checkpoint prune failed: ${redactError(error)}`);
        });
    };
    const adopt = (run) => {
        if (wiring.disposed)
            return;
        const id = typeof run?.id === 'string' || typeof run?.id === 'number' ? String(run.id).trim() : '';
        if (id === '') {
            disarmTimer();
            return;
        }
        if (wiring.runId !== undefined && wiring.runId !== id)
            return;
        wiring.runId = id;
        const runName = runNameOf(run);
        if (runName !== undefined)
            wiring.runName = runName;
        warnLimitContract(id);
        if (options.state !== undefined)
            registerCheckpointRecorder(options.state, recorder);
        armTimer();
        pruneInBackground();
    };
    const finish = async (outcome = {}) => {
        if (wiring.disposed)
            return undefined;
        if (outcome.report !== undefined)
            wiring.report = outcome.report;
        if (outcome.stopReason !== undefined)
            wiring.stopReason = outcome.stopReason;
        if (outcome.cause !== undefined)
            wiring.cause = outcome.cause;
        if (outcome.unloaded === true && wiring.unloadedReason === undefined) {
            wiring.unloadedReason = outcome.cause ?? 'the plugin was unloaded while the run was in flight';
            wiring.unloadedAtMs = clock();
        }
        disarmTimer();
        if (wiring.runId === undefined) {
            release();
            return undefined;
        }
        const written = await write(true);
        release();
        return written;
    };
    const unload = async (reason) => {
        if (wiring.disposed)
            return undefined;
        if (wiring.unloadedReason === undefined) {
            wiring.unloadedReason = reason === '' ? 'the plugin was unloaded while the run was in flight' : reason;
            wiring.unloadedAtMs = clock();
        }
        disarmTimer();
        if (wiring.runId === undefined) {
            release();
            return undefined;
        }
        const written = await writeWithin(write(true), CHECKPOINT_WIRING_LIMITS.unloadWriteTimeoutMs, logger);
        release();
        return written;
    };
    const recorder = {
        adopt,
        noteDeadline: (reason) => {
            if (wiring.deadlineReason !== undefined)
                return;
            wiring.deadlineReason = reason === undefined || reason === '' ? 'the run passed its own deadline' : reason;
        },
        noteCancel: (reason) => {
            if (wiring.cancelReason !== undefined)
                return;
            wiring.cancelReason = reason === '' ? 'the run was cancelled by its caller' : reason;
        },
        finish,
        unload,
        tick,
        snapshot,
        dispose: release,
        get stats() {
            const counters = wiring.runId === undefined ? undefined : wiring.agents.get(wiring.runId);
            return {
                ...wiring.runId === undefined ? {} : { runId: wiring.runId },
                ...wiring.runName === undefined ? {} : { runName: wiring.runName },
                disposed: wiring.disposed,
                unloaded: wiring.unloadedReason !== undefined,
                writes: wiring.writes,
                failures: wiring.failures,
                ...wiring.lastPath === undefined ? {} : { lastPath: wiring.lastPath },
                timerArmed: wiring.timer !== undefined,
                listeners: wiring.listeners.length,
                writesStopped: wiring.writesStopped,
                inFlight: wiring.live.size,
                agents: counters === undefined ? { started: 0, failed: 0, cancelled: 0 } : { ...counters },
            };
        },
    };
    subscribe();
    return recorder;
}
const UNLOAD_REGISTRY = new WeakMap();
export function registerCheckpointRecorder(state, recorder) {
    const existing = UNLOAD_REGISTRY.get(state);
    if (existing === undefined) {
        UNLOAD_REGISTRY.set(state, new Set([recorder]));
        return;
    }
    existing.add(recorder);
}
export function unregisterCheckpointRecorder(state, recorder) {
    const existing = UNLOAD_REGISTRY.get(state);
    if (existing === undefined)
        return;
    existing.delete(recorder);
    if (existing.size === 0)
        UNLOAD_REGISTRY.delete(state);
}
export function registeredCheckpointRecorders(state) {
    return UNLOAD_REGISTRY.get(state)?.size ?? 0;
}
export async function unloadCheckpointRecorders(state, cause, logger) {
    const registered = UNLOAD_REGISTRY.get(state);
    if (registered === undefined || registered.size === 0)
        return 0;
    const recorders = [...registered];
    UNLOAD_REGISTRY.delete(state);
    let written = 0;
    for (const recorder of recorders) {
        try {
            const outcome = await recorder.unload(cause);
            if (outcome !== undefined && outcome.ok)
                written += 1;
        }
        catch (error) {
            logger?.warn(`checkpoint unload failed: ${redactError(error)}`);
        }
    }
    return written;
}
function reportStatus(status) {
    return status === 'completed' || status === 'partial' || status === 'failed' ? status : 'failed';
}
function planFromReport(report) {
    const source = report.plan?.source;
    const normalized = source === 'caller' || source === 'planner' || source === 'fallback' ? source : 'unavailable';
    return {
        source: normalized,
        tasks: report.tasks.slice(0, CHECKPOINT_LIMITS.maxTasks).map(task => ({
            id: task.id,
            title: task.title,
            writesPaths: task.writesPaths,
        })),
    };
}
function tasksFromReport(report) {
    return report.tasks.slice(0, CHECKPOINT_LIMITS.maxTasks).map(task => {
        const status = task.status === 'verified' ? 'verified' : 'failed';
        return {
            id: task.id,
            title: task.title,
            status,
            attempts: Array.isArray(task.attempts) ? task.attempts.length : 0,
            ...task.error === undefined || task.error === '' ? {} : { error: task.error },
        };
    });
}
function agentsFromReport(report) {
    const rows = [];
    for (const entry of report.routes.slice(0, CHECKPOINT_LIMITS.maxAgents)) {
        if (!isHostRole(entry.role))
            continue;
        rows.push({
            role: entry.role,
            outcome: entry.outcome === 'ok' ? 'ok' : 'failed',
            ...entry.attempt === undefined ? {} : { attempt: entry.attempt },
            ...entry.route === undefined || entry.route === '' ? {} : { route: entry.route },
            ...entry.failureClass === undefined ? {} : { failureClass: entry.failureClass },
            ...entry.reason === undefined || entry.reason === '' ? {} : { reason: entry.reason },
        });
    }
    return rows;
}
function evidenceFromReport(report) {
    return report.confirmed.slice(0, CHECKPOINT_LIMITS.maxEvidence).map(row => ({
        taskId: row.taskId,
        criterion: row.criterion,
        claim: row.evidence,
    }));
}
function agentPayloadOf(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : {};
}
function payloadText(payload, key) {
    const raw = payload[key];
    if (typeof raw !== 'string')
        return undefined;
    const trimmed = raw.trim();
    return trimmed === '' ? undefined : trimmed;
}
function payloadSeq(payload) {
    const raw = payload['seq'];
    const value = typeof raw === 'string' ? Number(raw) : raw;
    return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined;
}
function statusFromOutcome(outcome) {
    if (outcome === 'failed')
        return 'failed';
    if (outcome === 'cancelled')
        return 'cancelled';
    return 'running';
}
function observedCallTitle(payload, seq) {
    const phase = payloadText(payload, 'phase');
    if (phase !== undefined && phaseFromTitle(phase) === undefined)
        return phase;
    return payloadText(payload, 'label') ?? phase ?? `agent ${seq}`;
}
function observedCallRole(payload) {
    return parseMemberLabel(payloadText(payload, 'label'))
        ?? parseMemberLabel(payloadText(payload, 'label'), 'en');
}
function observedCallOf(seq, payload, settled, at) {
    const role = observedCallRole(payload);
    const attempt = role === undefined ? undefined : Math.min(CHECKPOINT_LIMITS.attemptsCeiling, Math.max(1, role.attempt));
    return {
        seq,
        id: payloadText(payload, 'childId') ?? `agent-${seq}`,
        title: observedCallTitle(payload, seq),
        ...role === undefined ? {} : { role: role.role },
        ...attempt === undefined ? {} : { attempt },
        status: settled ? statusFromOutcome(payload['outcome']) : 'running',
        ...settled ? { endedAtMs: at } : { startedAtMs: at },
    };
}
function tasksFromObserved(calls) {
    return calls.slice(0, CHECKPOINT_LIMITS.maxTasks).map(call => ({
        id: call.id,
        title: call.title,
        status: call.status,
        attempts: call.attempt ?? 1,
    }));
}
function agentsFromObserved(calls) {
    const rows = [];
    for (const call of calls) {
        if (call.endedAtMs === undefined)
            continue;
        if (call.role === undefined || !isHostRole(call.role))
            continue;
        const startedAtMs = call.startedAtMs;
        rows.push({
            role: call.role,
            outcome: call.status === 'failed' || call.status === 'cancelled' ? 'failed' : 'ok',
            ...call.attempt === undefined ? {} : { attempt: call.attempt },
            ...startedAtMs === undefined ? {} : { startedAtMs },
            ...startedAtMs === undefined ? {} : { durationMs: Math.max(0, call.endedAtMs - startedAtMs) },
        });
        if (rows.length >= CHECKPOINT_LIMITS.maxAgents)
            break;
    }
    return rows;
}
function nonNegative(value) {
    return Number.isFinite(value) && value > 0 ? Math.trunc(value) : 0;
}
function boundedInterval(value) {
    if (!Number.isFinite(value))
        return CHECKPOINT_WIRING_LIMITS.intervalMs.default;
    const truncated = Math.trunc(value);
    return Math.min(CHECKPOINT_WIRING_LIMITS.intervalMs.max, Math.max(CHECKPOINT_WIRING_LIMITS.intervalMs.min, truncated));
}
async function writeWithin(work, timeoutMs, logger) {
    let timer;
    const timeout = new Promise(resolve => {
        timer = setTimeout(() => resolve('timeout'), timeoutMs);
        const unref = timer.unref;
        if (typeof unref === 'function')
            unref.call(timer);
    });
    try {
        const raced = await Promise.race([work, timeout]);
        if (raced === 'timeout') {
            logger.warn(`checkpoint unload write exceeded ${timeoutMs} ms and was abandoned`);
            return { ok: false, reason: 'timeout', detail: `write exceeded ${timeoutMs} ms`, terminal: true };
        }
        return raced;
    }
    finally {
        if (timer !== undefined)
            clearTimeout(timer);
    }
}
//# sourceMappingURL=wiring.js.map