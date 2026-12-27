import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { blockLedgerDir, canonicalJson } from './block/index.js';
import { isLoopHeartbeat } from './loop.js';
import { redactError } from './redact.js';
export const HEARTBEATS_LISTEN_FILE = 'heartbeats-listen.jsonl';
export const HEARTBEAT_LISTEN_LIMIT = 200;
export function heartbeatsListenFile(options = {}) {
    return join(blockLedgerDir(options), HEARTBEATS_LISTEN_FILE);
}
function outcomeOf(value) {
    return value === 'observed' || value === 'continued' || value === 'stopped' ? value : undefined;
}
export function readHeartbeatListenObservations(options = {}) {
    let text;
    try {
        text = readFileSync(heartbeatsListenFile(options), 'utf8');
    }
    catch {
        return [];
    }
    const out = [];
    for (const line of text.split('\n')) {
        if (line.trim() === '')
            continue;
        try {
            const parsed = JSON.parse(line);
            if (parsed.v !== 1 || parsed.kind !== 'heartbeat-listen')
                continue;
            if (typeof parsed.sessionId !== 'string' || typeof parsed.at !== 'string')
                continue;
            const outcome = outcomeOf(parsed.outcome);
            if (outcome === undefined)
                continue;
            out.push({
                v: 1,
                kind: 'heartbeat-listen',
                sessionId: parsed.sessionId,
                outcome,
                ...typeof parsed.code === 'string' ? { code: parsed.code } : {},
                at: parsed.at,
            });
        }
        catch {
            continue;
        }
    }
    return out;
}
function appendObservation(observation, options) {
    const file = heartbeatsListenFile(options);
    mkdirSync(dirname(file), { recursive: true });
    const existing = (() => {
        try {
            return readFileSync(file, 'utf8');
        }
        catch {
            return '';
        }
    })();
    const line = canonicalJson(observation);
    const body = existing === '' || existing.endsWith('\n') ? `${existing}${line}\n` : `${existing}\n${line}\n`;
    writeFileSync(file, body, 'utf8');
}
function messageText(message) {
    const content = message.content;
    if (!Array.isArray(content))
        return '';
    const parts = [];
    for (const part of content) {
        const block = part;
        if (block?.type === 'text' && typeof block.text === 'string')
            parts.push(block.text);
    }
    return parts.join('\n').trim();
}
export function isHeartbeatMessage(message) {
    if (message === null || message === undefined)
        return false;
    const source = message.source;
    if (source?.kind !== 'schedule')
        return false;
    return isLoopHeartbeat(messageText(message));
}
function sessionIdOf(payload) {
    const id = payload.agent?.session?.id;
    const text = id === undefined ? '' : String(id);
    return text === '' ? 'unknown-agent' : text;
}
function heartbeatOf(payload) {
    const messages = payload.messages;
    if (!Array.isArray(messages))
        return undefined;
    return messages.find(message => isHeartbeatMessage(message));
}
export function reviewHeartbeat(input) {
    const session = input.payload.agent?.session;
    const header = session?.header;
    if (header?.origin === 'subagent' || (header?.delegationDepth ?? 0) > 0)
        return { kind: 'pass', reason: 'subagent' };
    const agentId = sessionIdOf(input.payload);
    const loop = input.loop;
    if (loop === undefined)
        return { kind: 'pass', reason: 'loop-continuation' };
    const round = { sessionId: agentId, session, config: input.config() };
    const verdict = loop.review(round);
    if (verdict.kind === 'stop')
        return { kind: 'stop', agentId, code: verdict.code, detail: verdict.detail };
    loop.admit(round);
    return { kind: 'pass', reason: 'loop-continuation' };
}
export function installHeartbeatListen(input) {
    const { ctx, logger, enabled } = input;
    if (enabled !== true)
        return () => { };
    if (typeof ctx.on !== 'function')
        return () => { };
    const host = ctx;
    const options = input.options?.dir === undefined ? {} : { dir: input.options.dir };
    const now = input.options?.now ?? (() => Date.now());
    const limit = input.options?.limit ?? HEARTBEAT_LISTEN_LIMIT;
    let warnedFull = false;
    const scope = () => {
        if (input.readConfig === undefined)
            return input.config;
        try {
            return input.readConfig();
        }
        catch {
            return input.config;
        }
    };
    const record = (sessionId, outcome, code) => {
        if (readHeartbeatListenObservations(options).length >= limit) {
            if (!warnedFull) {
                warnedFull = true;
                logger.warn(`heartbeat listener: observations reached the ${limit}-line cap; no more are recorded`);
            }
            return;
        }
        appendObservation({
            v: 1,
            kind: 'heartbeat-listen',
            sessionId,
            outcome,
            ...code === undefined ? {} : { code },
            at: new Date(now()).toISOString(),
        }, options);
    };
    const tryRecord = (sessionId, outcome, code) => {
        try {
            record(sessionId, outcome, code);
        }
        catch (error) {
            logger.warn(`heartbeat listener: could not record the observation: ${redactError(error)}`);
        }
    };
    const isBeat = (payload) => {
        try {
            return heartbeatOf(payload) !== undefined;
        }
        catch (error) {
            logger.warn(`heartbeat listener: could not tell whether this batch is a heartbeat: ${redactError(error)}`);
            return false;
        }
    };
    const handle = async (payload, next) => {
        if (!isBeat(payload))
            return next();
        let review;
        try {
            review = reviewHeartbeat({ loop: input.loop, payload, config: scope });
        }
        catch (error) {
            logger.warn(`heartbeat listener: the brake review failed, continuing the turn: ${redactError(error)}`);
            return next();
        }
        const sessionId = sessionIdOf(payload);
        if (review.kind === 'stop') {
            tryRecord(sessionId, 'stopped', review.code);
            try {
                await input.loop?.stop({ sessionId, code: review.code, detail: review.detail });
            }
            catch (error) {
                logger.warn(`heartbeat listener: could not delete the stopped loop's schedule: ${redactError(error)}`);
            }
            return { kind: 'reject' };
        }
        tryRecord(sessionId, 'continued');
        return next();
    };
    const dispose = host.on('agent/pre-step', handle);
    return typeof dispose === 'function' ? dispose : () => { };
}
//# sourceMappingURL=heartbeat-listen.js.map