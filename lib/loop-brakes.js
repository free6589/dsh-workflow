import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { appendPluginRecord, pluginRecordOf } from '@deepseek-ai/dsh-session-store';
import { deleteSessionHeartbeats, loopPolicyFromConfig } from './loop.js';
import { redactError } from './redact.js';
export const LOOP_STOP_MARKER = join('.rsi', 'STOP');
export const LOOP_STOP_ENV = 'DSH_WORKFLOW_STOP_FILE';
export const MAX_LOOP_ROUNDS_PER_DAY = 24;
export const LOOP_TOKEN_ALLOWANCE_PER_ROUND = 200_000;
export const MAX_LOOP_TOKENS = 2_000_000;
export function evaluateLoopBrakes(facts) {
    if (facts.stopFile) {
        const at = facts.stopFileAt;
        return {
            kind: 'stop',
            code: 'loop/stop-file',
            detail: at === undefined
                ? `the operator stop marker exists (${loopStopFile()})`
                : `the operator stop marker exists (${at})`,
        };
    }
    if (facts.disposed) {
        return { kind: 'stop', code: 'loop/disposed', detail: 'the plugin was unloaded, so its loop has no owner' };
    }
    const failStreak = positive(facts.failStreak);
    if (failStreak !== undefined && facts.consecutiveFailures >= failStreak) {
        return {
            kind: 'stop',
            code: 'loop/fail-streak',
            detail: `${facts.consecutiveFailures} consecutive rounds produced no output (limit ${failStreak})`,
        };
    }
    const dailyCap = positive(facts.dailyCap);
    if (dailyCap !== undefined && facts.roundsToday >= dailyCap) {
        return {
            kind: 'stop',
            code: 'loop/daily-cap',
            detail: `${facts.roundsToday} rounds already ran today (limit ${dailyCap})`,
        };
    }
    const tokenCap = positive(facts.tokenCap);
    if (tokenCap !== undefined && facts.tokensSpent >= tokenCap) {
        return {
            kind: 'stop',
            code: 'loop/token-cap',
            detail: `${facts.tokensSpent} reserved tokens spent (budget ${tokenCap})`,
        };
    }
    const timeCapMs = positive(facts.timeCapMs);
    if (timeCapMs !== undefined && facts.elapsedMs >= timeCapMs) {
        return {
            kind: 'stop',
            code: 'loop/time-cap',
            detail: `${facts.elapsedMs} ms elapsed (envelope ${timeCapMs} ms)`,
        };
    }
    return { kind: 'continue' };
}
export function dailyRoundCap(intervalMinutes) {
    const interval = positive(intervalMinutes) ?? 1;
    return Math.min(MAX_LOOP_ROUNDS_PER_DAY, Math.max(1, Math.floor((24 * 60) / interval)));
}
export function loopTimeCapMs(rounds, intervalMinutes) {
    const bound = positive(rounds) ?? 1;
    const interval = positive(intervalMinutes) ?? 1;
    return bound * interval * 60_000;
}
export function loopStopFile(root = process.cwd(), env = process.env) {
    const override = env[LOOP_STOP_ENV];
    if (typeof override === 'string' && override.trim() !== '')
        return override.trim();
    return join(root, LOOP_STOP_MARKER);
}
export function loopStopFiles(sessionCwd, root = process.cwd(), env = process.env) {
    const override = env[LOOP_STOP_ENV];
    if (typeof override === 'string' && override.trim() !== '')
        return [override.trim()];
    const out = [];
    for (const dir of [sessionCwd, root]) {
        if (typeof dir !== 'string' || dir.trim() === '')
            continue;
        const path = join(dir, LOOP_STOP_MARKER);
        if (!out.includes(path))
            out.push(path);
    }
    return out;
}
export const LOOP_ROUND_RECORD = 'plugin:dsh-workflow/loop-round';
export function readLoopRounds(session) {
    if (session === undefined || typeof session.ownEvents !== 'function')
        return [];
    const rounds = [];
    for (const event of session.ownEvents()) {
        const record = pluginRecordOf(event);
        if (record === undefined || record.type !== LOOP_ROUND_RECORD)
            continue;
        const data = record.data;
        if (isLoopRoundRecord(data))
            rounds.push(data);
    }
    return rounds;
}
export function appendLoopRound(session, record, logger) {
    if (session === undefined || typeof session.append !== 'function')
        return;
    try {
        appendPluginRecord(session, LOOP_ROUND_RECORD, record);
    }
    catch (error) {
        logger.warn(`loop round record not persisted (${record.sessionId} round ${record.round}): ${redactError(error)}`);
    }
}
export function loopBrakeFacts(input, observed) {
    const rounds = readLoopRounds(input.session);
    const today = localDay(observed.now);
    const todayRounds = rounds.filter(round => round.day === today);
    const last = rounds[rounds.length - 1];
    const assistantNow = assistantCountOf(input.session);
    const previousFailed = last !== undefined && assistantNow <= last.assistantCount;
    const consecutiveFailures = last === undefined ? 0 : previousFailed ? last.failureStreak + 1 : 0;
    const first = todayRounds[0];
    return {
        stopFile: observed.stopFile,
        ...observed.stopFileAt === undefined ? {} : { stopFileAt: observed.stopFileAt },
        disposed: observed.disposed,
        consecutiveFailures,
        failStreak: input.policy.failStreak,
        roundsToday: todayRounds.length,
        dailyCap: dailyRoundCap(input.policy.intervalMinutes),
        tokensSpent: rounds.length * LOOP_TOKEN_ALLOWANCE_PER_ROUND,
        tokenCap: MAX_LOOP_TOKENS,
        elapsedMs: first === undefined ? 0 : Math.max(0, observed.now - first.at),
        timeCapMs: loopTimeCapMs(input.policy.rounds, input.policy.intervalMinutes),
    };
}
function stopFileOf(session, root, env) {
    const cwd = session?.header?.cwd;
    return loopStopFiles(typeof cwd === 'string' && cwd.trim() !== '' ? cwd : undefined, root, env);
}
export function createLoopBrakes(options) {
    const now = options.now ?? Date.now;
    const disposed = options.disposed ?? (() => false);
    const stopMarker = (session) => options.stopFile !== undefined
        ? readStopMarker(options.stopFile())
        : readStopMarker(stopFileOf(session, options.root, options.env));
    const assess = (input) => {
        const at = input.now ?? now();
        const policy = loopPolicyFromConfig(input.config.timeoutMs, input.config.loopIntervalMin, input.config.loopMaxRounds, input.config.loopFailStreak);
        const stopFileAt = stopMarker(input.session);
        const facts = loopBrakeFacts({ ...input, policy }, {
            stopFile: stopFileAt !== undefined,
            ...stopFileAt === undefined ? {} : { stopFileAt },
            disposed: disposed(),
            now: at,
        });
        return { facts, at, rounds: readLoopRounds(input.session), policy };
    };
    return {
        review: (input) => evaluateLoopBrakes(assess(input).facts),
        admit: (input) => {
            const { facts, at, rounds } = assess(input);
            appendLoopRound(input.session, {
                v: 1,
                sessionId: input.sessionId,
                round: rounds.length + 1,
                day: localDay(at),
                at,
                tokens: LOOP_TOKEN_ALLOWANCE_PER_ROUND,
                assistantCount: assistantCountOf(input.session),
                failureStreak: facts.consecutiveFailures,
            }, options.logger);
        },
        stop: async ({ sessionId, code, detail }) => {
            const service = options.schedule?.();
            options.logger.warn(`loop stopped for session ${sessionId}: ${code} — ${detail}`);
            if (service === undefined)
                return;
            try {
                const deleted = await deleteSessionHeartbeats(service, sessionId, options.logger);
                if (deleted > 0)
                    options.logger.info?.(`loop stop deleted ${deleted} heartbeat${deleted === 1 ? '' : 's'} for session ${sessionId}`);
            }
            catch (error) {
                options.logger.warn(`loop stop for session ${sessionId} could not delete its heartbeat: ${redactError(error)}`);
            }
        },
    };
}
function readStopMarker(paths) {
    const list = typeof paths === 'string' ? [paths] : paths;
    for (const path of list) {
        try {
            if (existsSync(path))
                return path;
        }
        catch {
        }
    }
    return undefined;
}
function assistantCountOf(session) {
    if (session === undefined || typeof session.deriveMessages !== 'function')
        return 0;
    try {
        return session.deriveMessages().filter(message => message.role === 'assistant').length;
    }
    catch {
        return 0;
    }
}
function localDay(at) {
    const date = new Date(at);
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${date.getFullYear()}-${month}-${day}`;
}
function positive(value) {
    return Number.isFinite(value) && value > 0 ? value : undefined;
}
function isLoopRoundRecord(value) {
    if (typeof value !== 'object' || value === null)
        return false;
    const record = value;
    return record.v === 1
        && typeof record.sessionId === 'string'
        && typeof record.round === 'number'
        && typeof record.day === 'string'
        && typeof record.at === 'number'
        && typeof record.tokens === 'number'
        && typeof record.assistantCount === 'number'
        && typeof record.failureStreak === 'number';
}
//# sourceMappingURL=loop-brakes.js.map