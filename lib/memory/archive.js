import { closeSync, mkdirSync, openSync, readSync, statSync, writeSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { redactError, redactSecrets } from '../redact.js';
export const ARCHIVE_LIMITS = {
    objectiveChars: 300,
    summaryChars: 4_000,
    evidenceChars: 400,
    evidenceItems: 8,
    idChars: 200,
    readLimit: 50,
    scanBytes: 4 * 1024 * 1024,
};
export function archiveDir(options = {}) {
    if (options.dir !== undefined && options.dir.trim() !== '')
        return options.dir;
    const override = process.env.DSH_WORKFLOW_MEMORY_DIR;
    if (override !== undefined && override.trim() !== '')
        return override;
    const home = process.env.DSH_HOME;
    const base = home !== undefined && home.trim() !== '' ? home : join(homedir(), '.dsh');
    return join(base, 'memory', 'dsh-workflow');
}
export function archiveFile(options = {}) {
    return join(archiveDir(options), 'archive.jsonl');
}
function clampText(value, limit) {
    if (value === undefined)
        return undefined;
    const redacted = redactSecrets(value);
    if (redacted.length <= limit)
        return redacted;
    return `${redacted.slice(0, limit)}…[truncated ${redacted.length - limit} chars]`;
}
export function sanitizeEntry(input) {
    const id = clampText(typeof input.id === 'string' ? input.id.trim() : undefined, ARCHIVE_LIMITS.idChars);
    if (id === undefined || id === '')
        return undefined;
    const summary = clampText(input.summary, ARCHIVE_LIMITS.summaryChars);
    if (summary === undefined || summary.trim() === '')
        return undefined;
    const atMs = Number.isFinite(input.atMs) && input.atMs > 0 ? Math.floor(input.atMs) : Date.now();
    const at = clampText(typeof input.at === 'string' && input.at !== '' ? input.at : new Date(atMs).toISOString(), 40);
    const kind = input.kind === 'round' || input.kind === 'agent' || input.kind === 'note' ? input.kind : 'note';
    const objective = clampText(input.objective, ARCHIVE_LIMITS.objectiveChars);
    const label = clampText(input.label, ARCHIVE_LIMITS.objectiveChars);
    const phase = clampText(input.phase, ARCHIVE_LIMITS.objectiveChars);
    const status = clampText(input.status, 40);
    const evidence = input.evidence === undefined
        ? undefined
        : input.evidence
            .filter(item => typeof item === 'string' && item.trim() !== '')
            .slice(0, ARCHIVE_LIMITS.evidenceItems)
            .map(item => clampText(item, ARCHIVE_LIMITS.evidenceChars) ?? '')
            .filter(item => item !== '');
    return {
        v: 1,
        id,
        kind,
        at: at ?? new Date(atMs).toISOString(),
        atMs,
        summary,
        ...input.sessionId === undefined ? {} : { sessionId: clampText(input.sessionId, ARCHIVE_LIMITS.idChars) },
        ...input.runId === undefined ? {} : { runId: clampText(input.runId, ARCHIVE_LIMITS.idChars) },
        ...input.turn === undefined ? {} : { turn: input.turn },
        ...input.seq === undefined ? {} : { seq: input.seq },
        ...phase === undefined ? {} : { phase },
        ...label === undefined ? {} : { label },
        ...status === undefined ? {} : { status },
        ...objective === undefined ? {} : { objective },
        ...evidence === undefined || evidence.length === 0 ? {} : { evidence },
        ...input.supersedes === undefined ? {} : { supersedes: clampText(input.supersedes, ARCHIVE_LIMITS.idChars) },
        ...input.supersededBy === undefined ? {} : { supersededBy: clampText(input.supersededBy, ARCHIVE_LIMITS.idChars) },
    };
}
function tailLines(file) {
    try {
        const size = statSync(file).size;
        if (size === 0)
            return [];
        const start = Math.max(0, size - ARCHIVE_LIMITS.scanBytes);
        const length = size - start;
        const buffer = Buffer.alloc(length);
        const fd = openSync(file, 'r');
        try {
            readSync(fd, buffer, 0, length, start);
        }
        finally {
            closeSync(fd);
        }
        const text = buffer.toString('utf8');
        const lines = text.split('\n');
        if (start > 0)
            lines.shift();
        return lines;
    }
    catch {
        return [];
    }
}
function parseLine(line) {
    const trimmed = line.trim();
    if (trimmed === '')
        return undefined;
    try {
        const value = JSON.parse(trimmed);
        if (value === null || typeof value !== 'object')
            return undefined;
        if (value.v !== 1)
            return undefined;
        if (typeof value.id !== 'string' || typeof value.summary !== 'string')
            return undefined;
        if (typeof value.kind !== 'string' || typeof value.at !== 'string')
            return undefined;
        if (typeof value.atMs !== 'number')
            return undefined;
        return sanitizeEntry(value);
    }
    catch {
        return undefined;
    }
}
export function appendSupersedeEntry(input, options = {}) {
    const oldId = typeof input.supersedes === 'string' ? input.supersedes.trim() : '';
    const newId = typeof input.supersededBy === 'string' ? input.supersededBy.trim() : '';
    if (oldId === '' || newId === '' || oldId === newId) {
        return { written: false, id: '', reason: 'invalid' };
    }
    const now = options.now ?? (() => Date.now());
    const atMs = now();
    const reason = typeof input.reason === 'string' && input.reason.trim() !== '' ? input.reason.trim() : 'a later round carried this work through';
    return appendArchiveEntry({
        v: 1,
        id: `supersede:${oldId}:${newId}`,
        kind: 'note',
        at: new Date(atMs).toISOString(),
        atMs,
        ...input.sessionId === undefined ? {} : { sessionId: input.sessionId },
        ...input.objective === undefined ? {} : { objective: input.objective },
        supersedes: oldId,
        supersededBy: newId,
        summary: `superseded: ${oldId} was carried through by ${newId} (${reason})`,
        status: 'superseded',
    }, options);
}
export function supersessionMap(entries) {
    const map = new Map();
    const corrections = entries
        .filter(entry => typeof entry.supersedes === 'string' && entry.supersedes !== '' && typeof entry.supersededBy === 'string' && entry.supersededBy !== '')
        .sort((left, right) => left.atMs - right.atMs);
    for (const entry of corrections) {
        map.set(entry.supersedes, { by: entry.supersededBy, at: entry.at });
    }
    return map;
}
export function archivedIds(options = {}) {
    const ids = new Set();
    for (const line of tailLines(archiveFile(options))) {
        const entry = parseLine(line);
        if (entry !== undefined)
            ids.add(entry.id);
    }
    return ids;
}
export function appendArchiveEntry(input, options = {}) {
    const file = archiveFile(options);
    const entry = sanitizeEntry(input);
    if (entry === undefined) {
        options.logger?.warn('memory archive skipped an entry with no id or no summary');
        return { written: false, id: typeof input.id === 'string' ? input.id : '', reason: 'invalid', path: file };
    }
    if (archivedIds(options).has(entry.id)) {
        return { written: false, id: entry.id, reason: 'duplicate', path: file };
    }
    try {
        mkdirSync(archiveDir(options), { recursive: true });
        const fd = openSync(file, 'a', 0o600);
        try {
            writeSync(fd, `${JSON.stringify(entry)}\n`);
        }
        finally {
            closeSync(fd);
        }
        return { written: true, id: entry.id, path: file };
    }
    catch (error) {
        const detail = redactError(error);
        options.logger?.warn(`memory archive write failed: ${detail}`);
        return { written: false, id: entry.id, reason: 'write-failed', detail, path: file };
    }
}
export function readArchive(options = {}) {
    const limit = options.limit !== undefined && options.limit > 0 ? Math.floor(options.limit) : ARCHIVE_LIMITS.readLimit;
    const kinds = options.kinds === undefined ? undefined : new Set(options.kinds);
    const seen = new Set();
    const entries = [];
    for (const line of tailLines(archiveFile(options))) {
        const entry = parseLine(line);
        if (entry === undefined)
            continue;
        if (seen.has(entry.id))
            continue;
        seen.add(entry.id);
        if (kinds !== undefined && !kinds.has(entry.kind))
            continue;
        if (options.sinceMs !== undefined && entry.atMs < options.sinceMs)
            continue;
        entries.push(entry);
    }
    entries.sort((left, right) => right.atMs - left.atMs);
    return entries.slice(0, limit);
}
export function formatArchiveEntry(entry) {
    const head = [
        `[${entry.at}]`,
        entry.kind,
        entry.status ?? '',
        entry.label === undefined ? '' : `· ${entry.label}`,
        entry.id,
    ].filter(part => part !== '').join(' ');
    const lines = [head];
    if (entry.phase !== undefined)
        lines.push(`  phase: ${entry.phase}`);
    if (entry.objective !== undefined)
        lines.push(`  objective: ${entry.objective}`);
    lines.push(`  summary: ${entry.summary.replace(/\s*\n\s*/g, ' ⏎ ')}`);
    if (entry.evidence !== undefined)
        lines.push(`  evidence: ${entry.evidence.join(' | ')}`);
    if (entry.supersedes !== undefined) {
        lines.push(`  supersedes: ${entry.supersedes}${entry.supersededBy === undefined ? '' : ` → replaced by ${entry.supersededBy}`}`);
    }
    return lines.join('\n');
}
export function recentArchiveDigest(options = {}) {
    const entries = readArchive(options);
    if (entries.length === 0) {
        return `memory archive: no entries in ${archiveFile(options)}`;
    }
    const corrections = supersessionMap(entries);
    return [
        `memory archive: ${entries.length} entr${entries.length === 1 ? 'y' : 'ies'} from ${archiveFile(options)} (newest first)`,
        ...entries.map(entry => {
            const formatted = formatArchiveEntry(entry);
            const corrected = entry.kind === 'round' && entry.id !== undefined ? corrections.get(entry.id) : undefined;
            return corrected === undefined ? formatted : `${formatted}\n  superseded by: ${corrected.by} (${corrected.at})`;
        }),
    ].join('\n');
}
//# sourceMappingURL=archive.js.map