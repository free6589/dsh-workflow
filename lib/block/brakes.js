import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { BLOCK_LEDGER_VERSION, blockLedgerDir, canonicalJson, readBlockRows } from './index.js';
import { redactError } from '../redact.js';
export const HEARTBEATS_FILE = 'heartbeats.jsonl';
export const HEARTBEAT_OBSERVATION_LIMIT = 200;
export function heartbeatsFile(options = {}) {
    return join(blockLedgerDir(options), HEARTBEATS_FILE);
}
export function readHeartbeatObservations(options = {}) {
    let text;
    try {
        text = readFileSync(heartbeatsFile(options), 'utf8');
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
            if (parsed.v !== 1 || parsed.kind !== 'heartbeat')
                continue;
            if (typeof parsed.sessionId !== 'string' || !Array.isArray(parsed.blockIds))
                continue;
            if (typeof parsed.at !== 'string')
                continue;
            out.push({
                v: 1,
                kind: 'heartbeat',
                sessionId: parsed.sessionId,
                blockIds: parsed.blockIds.filter((id) => typeof id === 'string'),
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
    const file = heartbeatsFile(options);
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
export async function openBlockIds(sessionId, options) {
    const rows = await readBlockRows(options);
    const newest = new Map();
    for (const row of rows) {
        if (row.sessionId !== sessionId)
            continue;
        const seen = newest.get(row.id);
        if (seen === undefined || row.version > seen.version)
            newest.set(row.id, row);
    }
    const open = [];
    for (const [id, row] of newest) {
        if (row.blocks.some(block => block.status === 'open'))
            open.push(id);
    }
    return open.sort();
}
function carriesHeartbeat(messages) {
    return messages.some(message => {
        const source = message?.source;
        return source?.kind === 'schedule';
    });
}
function sessionIdOf(payload) {
    const id = payload.agent?.session?.id;
    const text = id === undefined ? '' : String(id);
    return text === '' ? 'unknown-agent' : text;
}
export function installHeartbeatBrakes(input) {
    const { ctx, logger, enabled } = input;
    if (enabled !== true)
        return () => { };
    const on = ctx.on;
    if (typeof on !== 'function')
        return () => { };
    const options = input.options?.dir === undefined ? {} : { dir: input.options.dir };
    const now = input.options?.now ?? (() => Date.now());
    const limit = input.options?.limit ?? HEARTBEAT_OBSERVATION_LIMIT;
    let warnedFull = false;
    const observe = async (payload) => {
        const messages = Array.isArray(payload.messages) ? payload.messages : [];
        if (!carriesHeartbeat(messages))
            return;
        const sessionId = sessionIdOf(payload);
        const open = await openBlockIds(sessionId, options);
        if (open.length === 0)
            return;
        if (readHeartbeatObservations(options).length >= limit) {
            if (!warnedFull) {
                warnedFull = true;
                logger.warn(`block intake: heartbeat observations reached the ${limit}-line cap; no more are recorded`);
            }
            return;
        }
        appendObservation({ v: BLOCK_LEDGER_VERSION, kind: 'heartbeat', sessionId, blockIds: open, at: new Date(now()).toISOString() }, options);
    };
    const handler = async (payload, next) => {
        const decision = await next();
        try {
            await observe(payload);
        }
        catch (error) {
            logger.warn(`block intake: could not record the heartbeat observation: ${redactError(error)}`);
        }
        return decision;
    };
    const dispose = on('agent/pre-step', handler);
    return typeof dispose === 'function' ? dispose : () => { };
}
//# sourceMappingURL=brakes.js.map