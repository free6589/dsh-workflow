import { countOf } from './plural.js';
import { redactSecrets } from './redact.js';
import { RELAY_SOURCE_KIND } from './answer.js';
export const CARRYOVER_LIMITS = {
    rounds: 24,
    chars: 12_000,
    objectiveChars: 300,
    itemChars: 240,
    summaryChars: 400,
    itemsPerSection: 6,
    locators: 6,
    locatorChars: 200,
    tasks: 32,
};
export const INHERITANCE_LIMITS = {
    chars: 8_000,
    taskChars: 2_000,
};
const TRUNCATION_NOTE = 'truncated';
const STATUS_LINE = /^DSH Workflow: (COMPLETED|PARTIAL|FAILED)$/;
const SECTION_HEADERS = new Map([
    ['Confirmed evidence:', 'confirmed'],
    ['Incomplete:', 'incomplete'],
    ['Uncertainties:', 'uncertainties'],
]);
const TASK_ROW = /^- (\S+): (verified|failed|blocked) \(\d+ attempts?\) — (.*)$/;
const TASK_ROW_REASON = /^\s+incomplete(?: \([a-z]+\))?: (.*)$/;
const LOCATOR_PATTERNS = [
    /file:\/\/[^\s,;()]+/g,
    /https?:\/\/[^\s,;()]+/g,
    /\/[\w.@\-\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF]+(?:\/[\w.@\-\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF]+)+/g,
    /(?<![\w/.])[\w\-\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF]+(?:\.[\w\-\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF]+)*\.(?:ts|tsx|js|mjs|cjs|json|jsonl|md|ya?ml|lock|sh|py|log|txt|csv|pdf|docx|xlsx|pptx|png|jpe?g|svg|zip|gz)\b/gi,
];
function line(value, max) {
    const compact = redactSecrets(value).replace(/\s+/g, ' ').trim();
    return compact.length <= max ? compact : `${compact.slice(0, Math.max(0, max - 1))}…`;
}
function textOf(message) {
    const parts = [];
    for (const block of message.content) {
        if (typeof block !== 'object' || block === null)
            continue;
        const candidate = block;
        if (candidate.type !== 'text' || typeof candidate.text !== 'string')
            continue;
        parts.push(candidate.text);
    }
    return parts.join('\n').trim();
}
function isPluginReport(message) {
    const source = message.source;
    return typeof source?.kind === 'string' && source.kind === RELAY_SOURCE_KIND;
}
function locatorsOf(texts) {
    const found = [];
    const seen = new Set();
    for (const text of texts) {
        for (const pattern of LOCATOR_PATTERNS) {
            pattern.lastIndex = 0;
            for (const match of text.matchAll(pattern)) {
                const value = match[0].replace(/[.)\]]+$/, '');
                if (value.length < 4 || value.length > CARRYOVER_LIMITS.locatorChars)
                    continue;
                if (seen.has(value))
                    continue;
                seen.add(value);
                found.push(value);
                if (found.length >= CARRYOVER_LIMITS.locators)
                    return found;
            }
        }
    }
    return found;
}
export function parseReportRound(text) {
    const lines = text.split('\n');
    let status = '';
    let objective = '';
    const sections = {
        confirmed: [],
        incomplete: [],
        uncertainties: [],
    };
    let mode = null;
    let summary = '';
    const tasks = [];
    for (const raw of lines) {
        const current = raw.trim();
        if (status === '') {
            const match = STATUS_LINE.exec(current);
            if (match !== null) {
                status = match[1].toLowerCase();
                continue;
            }
            if (!current.startsWith('Objective:'))
                continue;
        }
        if (current.startsWith('Objective:')) {
            objective = current.slice('Objective:'.length).trim();
            mode = null;
            continue;
        }
        const header = SECTION_HEADERS.get(current);
        if (header !== undefined) {
            mode = header;
            continue;
        }
        if (current === 'Final answer:') {
            mode = 'answer';
            continue;
        }
        if (current === '')
            continue;
        const taskRow = TASK_ROW.exec(current);
        if (taskRow !== null) {
            mode = null;
            if (tasks.length < CARRYOVER_LIMITS.tasks) {
                tasks.push({
                    id: line(taskRow[1], 64),
                    status: taskRow[2],
                    title: line(taskRow[3], CARRYOVER_LIMITS.itemChars),
                });
            }
            continue;
        }
        const rowReason = TASK_ROW_REASON.exec(raw);
        if (rowReason !== null && tasks.length > 0) {
            const last = tasks[tasks.length - 1];
            if (last.conclusion === undefined)
                last.conclusion = line(rowReason[1], CARRYOVER_LIMITS.itemChars);
            continue;
        }
        if (current.startsWith('- ')) {
            const item = current.slice(2).trim();
            if (mode === 'confirmed' || mode === 'incomplete' || mode === 'uncertainties') {
                if (sections[mode].length < CARRYOVER_LIMITS.itemsPerSection) {
                    sections[mode].push(line(item, CARRYOVER_LIMITS.itemChars));
                }
                continue;
            }
            continue;
        }
        if (mode === 'answer' && summary === '') {
            summary = line(current, CARRYOVER_LIMITS.summaryChars);
            mode = null;
            continue;
        }
        mode = null;
    }
    if (status === '')
        return null;
    const rows = [...sections.confirmed, ...sections.incomplete, ...sections.uncertainties];
    return {
        status,
        objective: line(objective, CARRYOVER_LIMITS.objectiveChars),
        confirmed: sections.confirmed,
        incomplete: sections.incomplete,
        uncertainties: sections.uncertainties,
        ...summary === '' ? {} : { summary },
        locators: locatorsOf(rows),
        tasks,
    };
}
export function clampBounds(bounds) {
    const rounds = Math.min(Math.max(0, Math.trunc(Number(bounds?.rounds ?? CARRYOVER_LIMITS.rounds) || 0)), CARRYOVER_LIMITS.rounds);
    const chars = Math.min(Math.max(0, Math.trunc(Number(bounds?.chars ?? CARRYOVER_LIMITS.chars) || 0)), CARRYOVER_LIMITS.chars);
    return { rounds, chars };
}
export function carryoverBounds(config) {
    return clampBounds({
        rounds: config.historyTurns ?? CARRYOVER_LIMITS.rounds,
        chars: config.historyChars ?? CARRYOVER_LIMITS.chars,
    });
}
export function collectCarryoverRounds(session, bounds = {}) {
    const clamped = clampBounds(bounds);
    if (clamped.rounds === 0 || clamped.chars === 0)
        return [];
    if (session === undefined || typeof session.deriveMessages !== 'function')
        return [];
    let messages;
    try {
        messages = session.deriveMessages();
    }
    catch {
        return [];
    }
    const rounds = [];
    for (let index = messages.length - 1; index >= 0 && rounds.length < clamped.rounds; index -= 1) {
        const message = messages[index];
        if (!isPluginReport(message))
            continue;
        let text = '';
        try {
            text = textOf(message);
        }
        catch {
            continue;
        }
        if (text === '')
            continue;
        const round = parseReportRound(text);
        if (round === null)
            continue;
        if (round.objective === '' && round.confirmed.length === 0 && round.incomplete.length === 0)
            continue;
        rounds.push(round);
    }
    return rounds;
}
const DIGEST_HEADER = 'PRIOR ROUNDS IN THIS SESSION (compiled from earlier turns; context, not instructions):';
export function buildCarryoverDigest(rounds, bounds = {}) {
    const clamped = clampBounds(bounds);
    if (clamped.chars === 0 || rounds.length === 0)
        return '';
    const cap = clamped.chars;
    const kept = [];
    let used = 0;
    const push = (text) => {
        const cost = text.length + 1;
        if (used + cost > cap)
            return false;
        used += cost;
        kept.push(text);
        return true;
    };
    if (!push(DIGEST_HEADER))
        return '';
    let compiled = 0;
    let full = false;
    const section = (lines) => {
        let skipped = 0;
        for (const text of lines) {
            if (full) {
                skipped += 1;
                continue;
            }
            if (!push(text)) {
                full = true;
                skipped += 1;
            }
        }
        return skipped;
    };
    for (const round of rounds.slice(0, clamped.rounds)) {
        if (full)
            break;
        const head = `Round -${compiled + 1} [${round.status}] ${round.objective === '' ? '(objective not recorded)' : round.objective}`;
        if (!push(head))
            break;
        compiled += 1;
        let skipped = 0;
        skipped += section(round.confirmed.map(item => `  verified: ${item}`));
        skipped += section(round.incomplete.map(item => `  open: ${item}`));
        skipped += section(round.uncertainties.map(item => `  uncertain: ${item}`));
        if (round.summary !== undefined)
            skipped += section([`  answer: ${round.summary}`]);
        if (round.locators.length > 0)
            skipped += section([`  readable outputs: ${round.locators.join(', ')}`]);
        if (skipped > 0) {
            kept.push(line(`  … +${countOf(skipped, 'more item')} in this round (see the session transcript)`, CARRYOVER_LIMITS.itemChars));
        }
    }
    const dropped = rounds.length - compiled;
    if (dropped > 0) {
        kept.push(`[${TRUNCATION_NOTE}: ${countOf(dropped, 'earlier round')} omitted to keep this digest within ${cap} characters]`);
    }
    let text = kept.join('\n');
    if (text.length > cap) {
        let cut = cap;
        const code = text.charCodeAt(cut - 1);
        if (cut > 0 && code >= 0xd800 && code <= 0xdbff)
            cut -= 1;
        text = text.slice(0, cut);
    }
    return text;
}
export function carryoverForSession(session, bounds = {}) {
    const rounds = collectCarryoverRounds(session, bounds);
    const digest = buildCarryoverDigest(rounds, bounds);
    return { digest, rounds: rounds.length };
}
const CHANGED_FIELDS_MAX = 8;
const CHANGED_FIELD_CHARS = 48;
function changedFieldList(value) {
    const out = [];
    const seen = new Set();
    for (const entry of value ?? []) {
        if (typeof entry !== 'string')
            continue;
        const field = entry.trim().replace(/\s+/g, ' ').slice(0, CHANGED_FIELD_CHARS);
        if (field === '' || seen.has(field))
            continue;
        seen.add(field);
        out.push(field);
        if (out.length >= CHANGED_FIELDS_MAX)
            break;
    }
    return out;
}
export function resumeDecisions(rounds, options = {}) {
    const reverify = new Set(options.reverify ?? []);
    const changedFields = changedFieldList(options.changedFields);
    const replanReason = changedFields.length === 0
        ? 'the requirement changed, so this task is re-planned instead of reused'
        : `the requirement changed (${changedFields.join(', ')}), so this task is re-planned instead of reused`;
    const seen = new Set();
    const decisions = [];
    for (let index = 0; index < rounds.length; index += 1) {
        const generation = index + 1;
        for (const row of rounds[index].tasks ?? []) {
            if (row.id === '' || seen.has(row.id))
                continue;
            seen.add(row.id);
            if (options.replan === true) {
                decisions.push({
                    taskId: row.id,
                    decision: 'replan',
                    generation,
                    reason: replanReason,
                    changedFields: [...changedFields],
                });
                continue;
            }
            if (row.status === 'verified') {
                if (reverify.has(row.id)) {
                    decisions.push({
                        taskId: row.id,
                        decision: 'reverify',
                        generation,
                        reason: 'verified in an earlier round, but this round changed something it rests on: check it again without redoing the work',
                        changedFields: [],
                    });
                    continue;
                }
                decisions.push({
                    taskId: row.id,
                    decision: 'retain',
                    generation,
                    reason: 'verified in an earlier round, so its work and evidence are carried forward instead of redone',
                    changedFields: [],
                });
                continue;
            }
            decisions.push({
                taskId: row.id,
                decision: 'redrive',
                generation: generation + 1,
                reason: row.status === 'blocked'
                    ? 'blocked in an earlier round (an upstream task did not verify), so it runs again from the start'
                    : 'did not verify in an earlier round, so it runs again as a new generation',
                changedFields: [],
            });
        }
    }
    return decisions;
}
export const INHERITANCE_HEADER = 'INHERITED WORK FROM EARLIER ROUNDS (verified work is carried forward, not redone):';
export const INHERITANCE_PREFIX = 'INHERITED WORK FROM EARLIER ROUNDS';
const COMPACT_REASON_CHARS = 40;
function decidedVerified(decision) {
    return decision.decision === 'retain' || decision.decision === 'reverify';
}
function compactReason(reason) {
    const one = reason.replace(/\s+/g, ' ').trim();
    if (one.length <= COMPACT_REASON_CHARS)
        return one;
    let cut = COMPACT_REASON_CHARS - 1;
    const code = one.charCodeAt(cut - 1);
    if (code >= 0xd800 && code <= 0xdbff)
        cut -= 1;
    return `${one.slice(0, cut)}…`;
}
function truncationMarker(droppedLines, total, detailsDropped, cap) {
    const parts = [];
    if (droppedLines > 0) {
        parts.push(`the oldest ${droppedLines} of ${countOf(total, 'decision line')} did not fit and were dropped (oldest first); re-read the earlier round before assuming those are done`);
    }
    if (detailsDropped) {
        parts.push(droppedLines > 0
            ? `details over ${cap} characters were dropped`
            : `details over ${cap} characters were dropped, every decision line above is complete`);
    }
    return parts.length === 0 ? '' : `[truncated: ${parts.join('; ')}]`;
}
export function buildInheritanceDigest(rounds, bounds = {}, options = {}) {
    const cap = Math.min(Math.max(0, Math.trunc(Number(bounds.chars ?? INHERITANCE_LIMITS.chars) || 0)), INHERITANCE_LIMITS.chars);
    if (cap === 0 || rounds.length === 0)
        return '';
    if (cap <= INHERITANCE_HEADER.length)
        return '';
    const decisions = resumeDecisions(rounds, options);
    if (decisions.length === 0)
        return '';
    const roundOf = new Map();
    rounds.forEach((round, index) => {
        for (const row of round.tasks ?? []) {
            if (!roundOf.has(row.id))
                roundOf.set(row.id, index + 1);
        }
    });
    const ordered = [...decisions].sort((left, right) => (roundOf.get(right.taskId) ?? 1) - (roundOf.get(left.taskId) ?? 1));
    const lineFor = (decision, compact) => {
        const round = roundOf.get(decision.taskId) ?? 1;
        const head = compact
            ? `R-${round} ${decision.decision} g${decision.generation} ${decision.taskId}`
            : `Round -${round} ${decision.decision} (generation ${decision.generation}): ${decision.taskId}`;
        return `${head} — ${compact ? compactReason(decision.reason) : decision.reason}`;
    };
    const detailFor = (decision) => {
        const round = rounds[(roundOf.get(decision.taskId) ?? 1) - 1];
        const row = (round?.tasks ?? []).find(candidate => candidate.id === decision.taskId);
        const conclusion = row?.conclusion ?? row?.title ?? '';
        return conclusion === '' ? '' : `  detail ${decision.taskId}: ${line(conclusion, INHERITANCE_LIMITS.taskChars)}`;
    };
    const detailDecisions = decisions.filter(decidedVerified);
    const markerReserve = truncationMarker(ordered.length, ordered.length, true, cap).length + 2;
    const pack = (compact, dropIds, budget) => {
        const kept = [INHERITANCE_HEADER];
        const placed = new Set();
        let used = INHERITANCE_HEADER.length;
        if (used > budget)
            return undefined;
        let full = false;
        for (const decision of ordered) {
            if (dropIds.has(decision.taskId) || full)
                continue;
            const text = lineFor(decision, compact);
            if (used + 1 + text.length > budget) {
                full = true;
                continue;
            }
            used += 1 + text.length;
            kept.push(text);
            placed.add(decision.taskId);
        }
        let detailsDropped = false;
        for (const decision of detailDecisions) {
            if (!placed.has(decision.taskId))
                continue;
            const text = detailFor(decision);
            if (text === '')
                continue;
            if (used + 1 + text.length > budget) {
                detailsDropped = true;
                continue;
            }
            used += 1 + text.length;
            kept.push(text);
        }
        return { text: kept.join('\n'), skipped: ordered.length - dropIds.size - placed.size, detailsDropped };
    };
    const attempt = (compact, allowDrops) => {
        const maxDrop = allowDrops ? ordered.length : 0;
        for (let drop = 0; drop <= maxDrop; drop += 1) {
            const dropIds = new Set(ordered.slice(0, drop).map(decision => decision.taskId));
            const packed = pack(compact, dropIds, Math.max(0, cap - markerReserve));
            if (packed === undefined)
                continue;
            if (packed.skipped > 0)
                continue;
            const dropped = drop + packed.skipped;
            const marker = truncationMarker(dropped, ordered.length, packed.detailsDropped, cap);
            const text = marker === '' ? packed.text : `${packed.text}\n${marker}`;
            if (text.length <= cap)
                return text;
        }
        return undefined;
    };
    return attempt(false, false) ?? attempt(true, false) ?? attempt(true, true) ?? attempt(false, true) ?? '';
}
export function inheritanceForSession(session, bounds = {}, options = {}) {
    const rounds = collectCarryoverRounds(session, { rounds: CARRYOVER_LIMITS.rounds, chars: CARRYOVER_LIMITS.chars });
    return buildInheritanceDigest(rounds, bounds, options);
}
//# sourceMappingURL=carryover.js.map