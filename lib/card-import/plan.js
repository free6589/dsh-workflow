import { criterionKey, TASK_LIMITS } from '../input.js';
import { CRITERIA_OMITTED_MARKER } from '../card-export/cards.js';
import { WRITE_PATH_LIMITS } from '../paths.js';
export const AGGREGATE_BUDGET = TASK_LIMITS.aggregateChars;
export const DEFAULT_CARD_RUN_LIMIT = 5;
const TASK_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const BULLET = /^(?:[-*•]|\d+[.)、])\s+/;
const CRITERIA_HEADER = /(?:必须逐条满足|must be satisfied with evidence|satisfied with evidence|acceptance criteria|验收标准|验收条件)[^:：]*[:：]\s*$/i;
const OBJECTIVE_LINE = /^objective:\s*(.*)$/i;
const EXPECTED_LINE = /^expected output:\s*(.*)$/i;
const WHY_BACK_LINE = /^why it is back:/i;
const CONSTRAINTS_HEADER = /^constraints:\s*$/i;
const WRITES_LINE = /^write only these paths:\s*(.*)$/i;
const NO_WRITES_LINE = /^the plan declared no write paths/i;
const NOT_A_CRITERION = /^no criterion|^treat the whole objective|^every criterion/i;
function clipLine(value, max) {
    const flat = value.replace(/\s+/g, ' ').trim();
    if (flat.length <= max)
        return flat;
    const cut = flat.slice(0, max - 1);
    const at = cut.lastIndexOf(' ');
    return (at > max / 2 ? cut.slice(0, at) : cut).trimEnd() + '\u2026';
}
function clipBlock(value, max) {
    const trimmed = value.trim();
    return trimmed.length <= max ? trimmed : trimmed.slice(0, max - 1).trimEnd() + '\u2026';
}
function bulletText(line) {
    return line.replace(BULLET, '').trim();
}
function linesOf(value) {
    return value.split('\n').map(line => line.trim());
}
function normalizeCriteria(items, notes) {
    const seen = new Set();
    const kept = [];
    let clipped = 0;
    for (const item of items) {
        const text = clipLine(item, TASK_LIMITS.criteriaChars);
        if (text === '')
            continue;
        if (text.length < item.replace(/\s+/g, ' ').trim().length)
            clipped++;
        const key = criterionKey(text);
        if (key === '' || seen.has(key))
            continue;
        seen.add(key);
        kept.push(text);
    }
    if (clipped > 0)
        notes.push('clipped ' + String(clipped) + ' acceptance criterion item(s) to ' + String(TASK_LIMITS.criteriaChars) + ' characters');
    if (kept.length > TASK_LIMITS.criteriaItems) {
        notes.push('kept the first ' + String(TASK_LIMITS.criteriaItems) + ' of ' + String(kept.length) + ' acceptance criteria');
        return kept.slice(0, TASK_LIMITS.criteriaItems);
    }
    return kept;
}
export function criteriaOmittedCount(text) {
    if (typeof text !== 'string')
        return undefined;
    const match = new RegExp('(\\d+) more ' + CRITERIA_OMITTED_MARKER).exec(text);
    if (match === null)
        return undefined;
    const count = Number(match[1]);
    return Number.isFinite(count) && count > 0 ? count : undefined;
}
export function saysCriteriaWereOmitted(next) {
    return typeof next === 'string' && next.includes(CRITERIA_OMITTED_MARKER);
}
export function criteriaFromNext(next) {
    if (typeof next !== 'string' || next.trim() === '')
        return [];
    const lines = linesOf(next).filter(line => line !== '');
    const bullets = lines.filter(line => BULLET.test(line)).map(bulletText).filter(text => text !== '');
    if (bullets.length > 0)
        return bullets;
    return lines.filter(line => !NOT_A_CRITERION.test(line));
}
export function criteriaFromPrompt(prompt) {
    if (prompt.trim() === '')
        return [];
    const lines = linesOf(prompt);
    const start = lines.findIndex(line => CRITERIA_HEADER.test(line) && !BULLET.test(line));
    if (start === -1)
        return [];
    const items = [];
    for (const line of lines.slice(start + 1)) {
        if (line === '') {
            if (items.length > 0)
                break;
            continue;
        }
        if (!BULLET.test(line))
            break;
        const text = bulletText(line);
        if (text !== '')
            items.push(text);
    }
    return items;
}
const LABELLED_FIELD = /^(?:objective|expected output|why it is back|card title|card goal|card progress|acceptance criteria read from|from task-board card|constraints|already verified|write only these paths|the plan declared no write paths)(?:\b|:)/i;
function firstUnlabelledParagraph(value) {
    for (const block of value.split(/\n\s*\n/)) {
        const paragraph = firstParagraph(block);
        if (paragraph === '')
            continue;
        const opening = linesOf(block).find(line => line !== '') ?? '';
        if (LABELLED_FIELD.test(opening) || BULLET.test(opening) || CRITERIA_HEADER.test(opening))
            continue;
        return paragraph;
    }
    return '';
}
function firstParagraph(value) {
    const kept = [];
    for (const line of linesOf(value)) {
        if (line === '') {
            if (kept.length > 0)
                break;
            continue;
        }
        kept.push(line);
    }
    return kept.join(' ');
}
function labelled(block, label) {
    for (const line of linesOf(block)) {
        const match = label.exec(line);
        if (match !== null)
            return (match[1] ?? '').trim();
    }
    return '';
}
function objectiveOf(card) {
    const description = card.description.trim();
    if (description !== '') {
        const lines = linesOf(description);
        const cut = lines.findIndex(line => WHY_BACK_LINE.test(line));
        const head = (cut === -1 ? lines : lines.slice(0, cut)).join('\n').trim();
        if (head !== '' && !LABELLED_FIELD.test(lines[0] ?? ''))
            return head;
    }
    const stated = labelled(card.prompt, OBJECTIVE_LINE);
    if (stated !== '')
        return stated;
    return firstUnlabelledParagraph(card.prompt);
}
function expectedOutputOf(card) {
    const stated = labelled(card.prompt, EXPECTED_LINE);
    if (stated !== '')
        return stated;
    const opening = firstParagraph(card.prompt);
    if (opening !== '')
        return opening;
    return firstParagraph(card.description);
}
function constraintsOf(prompt) {
    const lines = linesOf(prompt);
    const start = lines.findIndex(line => CONSTRAINTS_HEADER.test(line));
    if (start === -1)
        return [];
    const items = [];
    for (const line of lines.slice(start + 1)) {
        if (line === '') {
            if (items.length > 0)
                break;
            continue;
        }
        if (!BULLET.test(line))
            break;
        const text = bulletText(line);
        if (text !== '')
            items.push(clipLine(text, TASK_LIMITS.constraintChars));
        if (items.length >= TASK_LIMITS.constraintItems)
            break;
    }
    return items;
}
function writesPathsOf(prompt, notes) {
    if (linesOf(prompt).some(line => NO_WRITES_LINE.test(line)))
        return undefined;
    const stated = labelled(prompt, WRITES_LINE);
    if (stated === '')
        return undefined;
    const paths = stated.split(',').map(path => path.trim()).filter(path => path !== '');
    if (paths.length === 0)
        return undefined;
    if (paths.length > WRITE_PATH_LIMITS.items || paths.some(path => path.length > WRITE_PATH_LIMITS.chars)) {
        notes.push('its declared write scope was too large to read back, so the run treats the write set as unknown');
        return undefined;
    }
    return paths;
}
function contextOf(card, criteriaFrom, whyBack) {
    const lines = [];
    lines.push('From task-board card ' + card.id + ' (status ' + card.status + ').');
    if (card.title !== '')
        lines.push('Card title: ' + card.title);
    if (whyBack !== '')
        lines.push('Why the card is back: ' + whyBack);
    const goal = typeof card.freeze?.goal === 'string' ? card.freeze.goal.trim() : '';
    if (goal !== '')
        lines.push('Card goal: ' + goal);
    const progress = typeof card.freeze?.progress === 'string' ? card.freeze.progress.trim() : '';
    if (progress !== '')
        lines.push('Card progress: ' + progress);
    lines.push('Acceptance criteria read from the card\u2019s ' + criteriaFrom + '.');
    return clipBlock(lines.join('\n'), TASK_LIMITS.taskTextChars);
}
function whyBackOf(card) {
    for (const line of linesOf(card.description)) {
        if (WHY_BACK_LINE.test(line))
            return line.replace(WHY_BACK_LINE, '').trim();
    }
    return '';
}
function planOne(card) {
    const notes = [];
    const objective = objectiveOf(card);
    if (objective === '') {
        return { cardId: card.id, title: card.title, why: 'the card states no objective in its description or prompt' };
    }
    const fromNext = criteriaFromNext(card.freeze?.next);
    const nextCut = saysCriteriaWereOmitted(card.freeze?.next);
    const fromPrompt = fromNext.length > 0 && !nextCut ? [] : criteriaFromPrompt(card.prompt);
    const raw = nextCut
        ? Array.from(new Set([...fromNext, ...fromPrompt]))
        : fromNext.length > 0 ? fromNext : fromPrompt;
    if (nextCut && fromPrompt.length > 0) {
        notes.push('its summary listed only part of the acceptance set, so the criteria were read from the card\u2019s prompt as well');
    }
    const omitted = criteriaOmittedCount(card.prompt) ?? criteriaOmittedCount(card.freeze?.next);
    if (omitted !== undefined) {
        notes.push('this card could not carry the whole acceptance set: ' + String(omitted)
            + ' more criteria are only in the run report, so passing here does not cover them');
    }
    if (raw.length === 0) {
        return {
            cardId: card.id,
            title: card.title,
            why: 'no parseable acceptance criteria: freeze.next carries none and the prompt has no criteria section',
        };
    }
    const criteria = normalizeCriteria(raw, notes);
    if (criteria.length === 0) {
        return { cardId: card.id, title: card.title, why: 'every acceptance criterion the card carries is blank after trimming' };
    }
    const criteriaFrom = fromNext.length > 0 ? 'freeze.next' : 'prompt';
    const title = clipLine(card.title === '' ? card.id : card.title, TASK_LIMITS.titleChars);
    const expected = expectedOutputOf(card);
    if (expected === '') {
        return { cardId: card.id, title: card.title, why: 'the card states no expected output in its prompt or description' };
    }
    const clippedObjective = clipBlock(objective, TASK_LIMITS.taskTextChars);
    if (clippedObjective.length < objective.length)
        notes.push('its objective was clipped to ' + String(TASK_LIMITS.taskTextChars) + ' characters');
    const constraints = constraintsOf(card.prompt);
    const writesPaths = writesPathsOf(card.prompt, notes);
    return {
        cardId: card.id,
        title,
        criteriaFrom,
        notes,
        task: {
            id: TASK_ID.test(card.id) ? card.id : 'card-' + String(Math.abs(hashOf(card.id))),
            title,
            objective: clippedObjective,
            expectedOutput: clipBlock(expected, TASK_LIMITS.taskTextChars),
            acceptanceCriteria: criteria,
            context: contextOf(card, criteriaFrom, whyBackOf(card)),
            ...constraints.length === 0 ? {} : { constraints },
            ...writesPaths === undefined || writesPaths.length === 0 ? {} : { writesPaths },
        },
    };
}
function hashOf(value) {
    let hash = 0;
    for (const char of value)
        hash = (hash * 31 + (char.codePointAt(0) ?? 0)) | 0;
    return hash;
}
export function planCardRun(cards) {
    const plan = { cards: [], skipped: [] };
    const taken = new Set();
    for (const card of cards) {
        const planned = planOne(card);
        if (!('task' in planned)) {
            plan.skipped.push(planned);
            continue;
        }
        if (taken.has(planned.task.id)) {
            plan.skipped.push({ cardId: card.id, title: card.title, why: 'another card already took the task id ' + String(planned.task.id) });
            continue;
        }
        const projected = JSON.stringify([...plan.cards.map(entry => entry.task), planned.task]).length;
        if (projected > AGGREGATE_BUDGET) {
            plan.skipped.push({
                cardId: card.id,
                title: card.title,
                why: 'adding this card would exceed the ' + String(AGGREGATE_BUDGET) + '-character budget for one run',
            });
            continue;
        }
        taken.add(planned.task.id);
        plan.cards.push(planned);
    }
    return plan;
}
//# sourceMappingURL=plan.js.map