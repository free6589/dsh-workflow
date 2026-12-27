import { guardLine, guardOf, stopNarration } from '../report.js';
export const DEFAULT_DIAGNOSTICS = false;
const LEDGER_RULE = '---';
const MAX_HUMAN_CHARS = 2_400;
const MAX_ANSWER_LEAD_CHARS = { zh: 700, en: 1_400 };
const MAX_DELIVERABLES = 6;
const MAX_DELIVERABLE_CHARS = 120;
const MAX_LEDGER_CHARS = 8_000;
const LEDGER_LABELS = [
    'DSH Workflow:',
    'Objective:',
    'Plan:',
    'Failures:',
    'Plan failure:',
    'Confirmed evidence:',
    'Incomplete:',
    'Final answer:',
    'Model routes:',
    'Deadline:',
    'Child budget:',
    'Route switches:',
    'Route overflows',
    'Dead routes',
    'skipped full',
    'skipped busy',
    'cross-run hint',
    'Errors:',
    'Synthesis:',
    'Synthesis mode:',
    'Uncertainties:',
    '核验通过',
    '进度节点在旁',
];
const MIDLINE_LABELS = [
    'Route overflows',
    'Dead routes',
    'skipped full',
    'skipped busy',
    'cross-run hint',
    'per run (enforced by the plugin)',
    '核验通过',
    '进度节点在旁',
    'Model routes',
    'Deadline',
    'Child budget',
];
const ID_TOKENS = ['runId', 'taskId', 'childId', 'chainIndex'];
const ANCHORED_KEYS = ['attempt:'];
export function diagnosticsEnabled(value) {
    if (value === undefined)
        return DEFAULT_DIAGNOSTICS;
    if (typeof value === 'boolean')
        return value;
    try {
        return value.get() === true;
    }
    catch {
        return DEFAULT_DIAGNOSTICS;
    }
}
function cutCodeUnits(text, max) {
    if (max <= 0)
        return '';
    if (text.length <= max)
        return text;
    const last = text.charCodeAt(max - 1);
    const end = last >= 0xD800 && last <= 0xDBFF ? max - 1 : max;
    return text.slice(0, end);
}
function oneLine(text, max) {
    const flat = text.replace(/\s+/g, ' ').trim();
    return flat.length <= max ? flat : `${cutCodeUnits(flat, Math.max(0, max - 1))}…`;
}
const SENTENCE_ENDS = '。！？!?';
const CLAUSE_ENDS = '；;，、：,';
function lastSentenceCut(text, room) {
    let best = -1;
    for (let index = 0; index < room; index += 1) {
        const char = text[index];
        if (SENTENCE_ENDS.includes(char)) {
            best = index + 1;
            continue;
        }
        if (char !== '.')
            continue;
        const next = text[index + 1];
        if (next === undefined || next === ' ' || next === '\n' || next === '\t')
            best = index + 1;
    }
    return best;
}
function lastClauseCut(text, room) {
    for (let index = room - 1; index >= 0; index -= 1) {
        if (CLAUSE_ENDS.includes(text[index]))
            return index + 1;
    }
    return -1;
}
function lastWordCut(text, room) {
    const match = /\s+\S*$/.exec(text.slice(0, room));
    return match === null ? -1 : match.index;
}
function boundaryPrefix(text, room) {
    if (room <= 0)
        return '';
    if (text.length <= room)
        return text;
    for (const find of [lastSentenceCut, lastClauseCut, lastWordCut]) {
        const cut = find(text, room);
        if (cut > 0 && cut * 4 >= room)
            return text.slice(0, cut).trimEnd();
    }
    return cutCodeUnits(text, room);
}
function sentenceLine(text, max) {
    const flat = text.replace(/\s+/g, ' ').trim();
    if (flat.length <= max)
        return flat;
    const room = Math.max(1, max - 1);
    for (const find of [lastSentenceCut, lastClauseCut, lastWordCut]) {
        const cut = find(flat, room);
        if (cut > 0 && cut * 4 >= room)
            return `${flat.slice(0, cut).trimEnd()}…`;
    }
    return `${cutCodeUnits(flat, room)}…`;
}
function literal(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
const ANCHORED_LABEL = new RegExp(`^\\s*(?:${[...LEDGER_LABELS, ...ANCHORED_KEYS].map(literal).join('|')})`);
const MIDLINE_TERM = new RegExp(`(?:^|[^\\w])(?:${MIDLINE_LABELS.map(literal).join('|')})(?![\\w])`);
const ID_TERM = new RegExp(`(?:^|[^\\w])(?:${ID_TOKENS.map(literal).join('|')})(?![\\w])`);
function tainted(line) {
    return ANCHORED_LABEL.test(line) || MIDLINE_TERM.test(line) || ID_TERM.test(line);
}
function scrub(text) {
    const kept = [];
    for (const raw of text.split('\n')) {
        const line = raw.trimEnd();
        if (tainted(line))
            continue;
        kept.push(line);
    }
    return kept.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
const MACHINE_DETAIL = [
    [/```[\s\S]*?```/g, ' '],
    [/`[^`\n]*`/g, ' '],
    [/<{2,}[^\n>]{0,120}>{2,}/g, ' '],
    [/\bfile:\/\/\S+/g, ' '],
    [/\bhttps?:\/\/\S+/g, ' '],
    [/\b[A-Za-z]:\\[^\s"'`]+/g, ' '],
    [/(?:^|[\s(（"'=])(?:~|\.{1,2})?\/[\w.@%+\-\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF]+(?:\/[\w.@%+\-\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF]+)+/g, ' '],
    [/(?:^|(?<=[^\w\-\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF.]))[\w\-\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF]+(?:\.[\w\-\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF]+)*\.(?:ts|tsx|js|mjs|cjs|json|jsonl|md|ya?ml|lock|sh|py|log|txt|csv|pdf|docx|xlsx|pptx|png|jpe?g|svg|zip|gz)(?![\w\-\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF])/gi, ' '],
    [/\b(?:sha-?(?:1|256|512)|md5|sha1sum|sha256sum|sha512sum|md5sum)\b/gi, ' '],
    [/\b[0-9a-f]{8,64}\b/gi, ' '],
    [/\b[\w.-]+\s+-{1,2}[A-Za-z][\w-]*(?:\s+\S+)*/g, ' '],
    [/\b(?:npm|pnpm|npx|yarn|vitest|jest|tsc|oxlint|eslint|curl|wget|docker|kubectl|python3?|pip3?|cargo|mvn|gradle|git|stat|sed|awk|grep|rg|xargs|xxd|hexdump|chmod|chown|base64|jq|systemctl|unzip)\s+[^，。；\n]{0,120}/gi, ' '],
    [/(?:站号|站点|编号)\s*[:：#]?\s*[A-Za-z0-9][A-Za-z0-9-]*/g, ' '],
    [/\bStation\s+(?:No\.?\s*#?|#)\s*[A-Za-z0-9][A-Za-z0-9-]*/gi, ' '],
    [/\b-?\d{1,3}\.\d{3,}\s*[,，;；\s]\s*-?\d{1,3}\.\d{3,}/g, ' '],
    [/\b(?:lat(?:itude)?|lon(?:gitude)?)\s*[:：=]?\s*-?\d+(?:\.\d+)?/gi, ' '],
    [/(?:经度|纬度|经纬度)\s*[:：=]?\s*-?\d+(?:\.\d+)?/g, ' '],
    [/\bUTM\b[^\n，。；;]{0,40}/gi, ' '],
    [/(?:坐标|coordinates?)\s*[:：=]?\s*[^\n，。；;]{1,40}/gi, ' '],
    [/[^，。；;\n]*→[^，。；;\n]*/g, ' '],
    [/\b(?:planner|worker|verifier|supervisor|synthesizer)\s*=\s*[^\s，。；;\n]+/gi, ' '],
    [/\b(?:provider|model|route)\s*[:：=]\s*\S+/gi, ' '],
    [/(?<![[])\b(?=[\w.-]*[A-Za-z])[\w.-]+\/[\w.:-]+(?![\]])/g, ' '],
    [/\b(?:verdict|code|class|failureClass|next_round|blocked_streak|round|streak|seq|childId|taskId|runId)\s*=\s*[^\s，。；;]+/g, ' '],
    [/\b\d[\d,]*\s*ms\s+per\s+run\b/gi, ' '],
    [/\d+\s*项任务(?:全部)?核验通过/g, ' '],
    [/全部\s*\d*\s*项任务核验通过/g, ' '],
    [/任务全部核验通过/g, ' '],
    [/\bverified\s+of\s+\d+\b/gi, ' '],
    [/\b\d+\s+of\s+\d+\s+tasks?\s+(?:passed\s+verification|verified)\b/gi, ' '],
    [/\ball\s+\d+\s+tasks?\s+(?:passed\s+verification|verified)\b/gi, ' '],
];
const KEEP_TOKEN = '⟦KEEP';
const KEEP_TOKEN_END = '⟧';
function stripMachineDetail(line, keep = []) {
    let out = line;
    const saved = [];
    for (const path of keep) {
        if (path === '' || !out.includes(path))
            continue;
        const token = `${KEEP_TOKEN}${saved.length}${KEEP_TOKEN_END}`;
        out = out.split(path).join(token);
        saved.push([token, path]);
    }
    for (const [pattern, replacement] of MACHINE_DETAIL) {
        pattern.lastIndex = 0;
        out = out.replace(pattern, replacement);
    }
    out = out
        .replace(/（\s*）|\(\s*\)/g, '')
        .replace(/([（(【[])\s+/g, '$1')
        .replace(/\s+([）)】\]])/g, '$1')
        .replace(/\s+/g, ' ')
        .replace(/([，,、；;：:])\s*(?=[，,、；;：:。.])/g, '')
        .replace(/^[\s，,、；;：:。.…]+/, '')
        .replace(/[\s，,、；;]+$/, '')
        .trim();
    for (const [token, path] of saved)
        out = out.split(token).join(path);
    return out;
}
function deliverablesOf(report) {
    const out = [];
    for (const task of report.tasks) {
        if (task.status !== 'verified')
            continue;
        const last = task.attempts[task.attempts.length - 1];
        for (const row of last?.execution?.deliverables ?? []) {
            const locator = (row?.locator ?? '').trim();
            if (locator === '' || out.includes(locator))
                continue;
            out.push(locator);
            if (out.length >= MAX_DELIVERABLES)
                return out;
        }
    }
    return out;
}
function composeBlock(lines, keep = []) {
    const kept = [];
    for (const item of lines) {
        for (const raw of item.text.split('\n')) {
            const line = raw.trimEnd();
            if (item.guard && tainted(line))
                continue;
            const clean = stripMachineDetail(line, keep);
            if (clean === '' && line.trim() !== '')
                continue;
            kept.push(clean);
        }
    }
    return kept.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
function stripIds(text, report) {
    const ids = [...report.tasks.map(task => task.id), 'workflow'].filter(id => id !== '');
    let out = text;
    for (const id of ids) {
        const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        // eslint-disable-next-line no-div-regex
        const left = id.length === 1 ? String.raw `(?:^|(?<=[^\w\u4E00-\u9FFF]))` : String.raw `(^|[\s　：,，、（(\[])`;
        const keep = id.length === 1 ? '' : '$1';
        out = out.replace(new RegExp(`${left}(?:${escaped})[:：][\\s　]*`, 'gu'), keep);
        out = out.replace(new RegExp(`[（(]${escaped}[)）]`, 'gu'), '');
    }
    return out.replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}
function titleOf(report, taskId, index) {
    const task = report.tasks.find(entry => entry.id === taskId);
    const title = (task?.title ?? '').trim();
    return title !== '' ? oneLine(title, 60) : `第 ${index + 1} 项任务`;
}
export function statusTail(report, verified, total, lang) {
    const zh = lang === 'zh';
    if (report.status === 'completed') {
        return zh
            ? '以上是结论；明细已记入台账。'
            : 'That is the conclusion; details are in the ledger.';
    }
    if (report.status === 'partial') {
        if (total > 0 && verified === total) {
            return zh
                ? `以上是结论（${total} 项全可用，但计划是降级后跑完的）；明细已记入台账。`
                : `That is the conclusion (all ${total} usable, but the plan ran degraded); details are in the ledger.`;
        }
        const unfinished = total - verified;
        return zh
            ? `以上是结论（${total} 项里 ${verified} 项可用，${unfinished} 项没做成）；明细已记入台账。`
            : `That is the conclusion (${verified} of ${total} usable, ${unfinished} not done); details are in the ledger.`;
    }
    return zh
        ? '这次没做成，没有可交付的结论；明细已记入台账。'
        : 'This run did not finish, so there is no conclusion; details are in the ledger.';
}
function matchesLang(half, lang) {
    const cjk = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;
    return lang === 'zh' ? cjk.test(half) : !cjk.test(half);
}
function splitSentences(text) {
    const out = [];
    let current = '';
    for (const ch of text) {
        current += ch;
        if ('。！？.!?'.includes(ch)) {
            if (current.trim() !== '')
                out.push(current.trim());
            current = '';
        }
    }
    if (current.trim() !== '')
        out.push(current.trim());
    return out;
}
const LEAD_HEADING = /^\s*(?:结果|结论|答案|Result|Answer)\s*[:：]\s*/i;
function dedupePieces(pieces, lang) {
    const kept = [];
    let index = 0;
    while (index < pieces.length) {
        const half = pieces[index];
        const next = pieces[index + 1];
        if (next !== undefined && matchesLang(half, lang) !== matchesLang(next, lang)) {
            const preferred = matchesLang(half, lang) ? half : next;
            if (!kept.includes(preferred))
                kept.push(preferred);
            index += 2;
            continue;
        }
        if (!kept.includes(half))
            kept.push(half);
        index += 1;
    }
    return kept;
}
export function dedupeBilingual(text, lang) {
    return dedupePieces(splitSentences(text), lang).join(' ');
}
function boundParagraph(text, cap) {
    const flat = text.replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n').trim();
    if (flat.length <= cap)
        return flat;
    const room = Math.max(1, cap - 1);
    for (const find of [lastSentenceCut, lastClauseCut, lastWordCut]) {
        const cut = find(flat, room);
        if (cut > 0 && cut * 3 >= room)
            return `${flat.slice(0, cut).trimEnd()}…`;
    }
    return `${cutCodeUnits(flat, room)}…`;
}
export function answerLead(report, lang) {
    const summary = report.synthesis.summary ?? '';
    const keep = deliverablesOf(report);
    const pieces = [];
    for (const raw of summary.split('\n')) {
        const line = raw.trim();
        if (line === '')
            continue;
        const stripped = stripMachineDetail(line, keep);
        if (stripped === '')
            continue;
        const scrubbed = scrub(stripped);
        if (scrubbed === '' || tainted(scrubbed))
            continue;
        const clean = stripIds(scrubbed, report);
        if (clean !== '' && !tainted(clean))
            pieces.push(clean);
    }
    const lead = boundParagraph(dedupePieces(pieces, lang).join('\n'), MAX_ANSWER_LEAD_CHARS[lang])
        .replace(LEAD_HEADING, '');
    if (lead !== '')
        return lead;
    const first = report.confirmed[0];
    if (first !== undefined) {
        const head = lang === 'zh' ? '有一项已得出可用结论。' : 'One item passed verification.';
        const open = report.uncertainties.length > 0
            ? (lang === 'zh' ? '还有未确认的细节，见下文。' : 'Open details are listed below.')
            : '';
        return sentenceLine(`${head}${open}`, 400);
    }
    if (report.uncertainties.length > 0) {
        return lang === 'zh'
            ? '答案里还有没确认的细节，见下文。'
            : 'The answer still has unconfirmed details, listed below.';
    }
    return '';
}
function nextStep(report, lang) {
    const category = report.errors[0]?.category
        ?? report.incomplete[0]?.category
        ?? report.plan.failure?.category
        ?? 'unknown';
    const zh = {
        infrastructure: '这次卡在外部服务或时限上，不是你的问题；过一会儿把同样的活再发一次通常能过。',
        quality: '方向对了但没达到验收标准；把验收标准说细一点再发一次，我会重跑一遍。',
        configuration: '这是配置层面的问题，不会自己好；先把配置（并发、超时或模型链）调好再重试。',
        cancelled: '这次是被主动停下的，不算失败；要接着做得重新发一次。',
        unknown: '把没做成的部分单独再发一次，我会针对它重跑。',
    };
    const en = {
        infrastructure: 'This was an external service or deadline problem, not your request; sending the same work again later usually goes through.',
        quality: 'The direction was right but the acceptance checks were not met; restate them more precisely and I will run it again.',
        configuration: 'This is a configuration problem that will not fix itself; adjust the caps, deadline or model chain first.',
        cancelled: 'This was stopped on purpose, not a failure; send it again to continue.',
        unknown: 'Send the unfinished part as its own request and I will run just that.',
    };
    return (lang === 'zh' ? zh : en)[category] ?? (lang === 'zh' ? zh.unknown : en.unknown);
}
function composeHumanParts(report, lang, opts = {}) {
    const zh = lang === 'zh';
    const verifiedTasks = report.tasks.filter(task => task.status === 'verified');
    const verified = verifiedTasks.length;
    const total = report.tasks.length;
    const lines = [];
    const push = (text, guard = true) => { lines.push({ text, guard }); };
    const lead = answerLead(report, lang);
    if (lead !== '') {
        push(zh ? `答案：${lead}` : `Answer: ${lead}`);
    }
    else if (report.status === 'failed') {
        push(zh ? '答案：这次没能给出可用结论。' : 'Answer: no usable conclusion this time.');
    }
    const cause = report.stop?.cause;
    const narration = cause === 'unloaded' || cause === 'caller' ? stopNarration(report, lang, opts.inFlight) : undefined;
    const advice = report.status === 'completed'
        ? (zh ? '结果可以直接用；哪一项对不上，就把那一项单独再发一次，我会重跑。' : 'The result is usable as it stands; if one item does not match what you expected, send that item again and I will rerun it.')
        : narration ?? nextStep(report, lang);
    push((zh ? '下一步：' : 'Next: ') + advice);
    const appliedReplans = (report.plan.replans ?? []).filter(row => row.decision === 'applied');
    if (appliedReplans.length > 0) {
        const version = report.plan.version ?? appliedReplans[appliedReplans.length - 1].version;
        const added = appliedReplans.reduce((sum, row) => sum + row.addedTaskIds.length, 0);
        push(zh
            ? `过程：计划已更新到第 ${version} 版（并入 ${appliedReplans.length} 次新要求，新增 ${added} 个任务），已经完成的部分没有重跑。`
            : `Process: the plan reached version ${version} (${appliedReplans.length} new demand(s) merged, ${added} task(s) added); work already finished was not rerun.`);
    }
    const doneTitles = verifiedTasks
        .slice(0, 4)
        .map(task => titleOf(report, task.id, report.tasks.indexOf(task)))
        .filter(title => title !== '');
    const deliverables = deliverablesOf(report);
    if (doneTitles.length > 0) {
        const rest = verifiedTasks.length > doneTitles.length ? (zh ? ' 等' : ' and more') : '';
        push(zh ? `做成了：${doneTitles.join('、')}${rest}。` : `Achieved: ${doneTitles.join(', ')}${rest}.`);
    }
    if (deliverables.length > 0) {
        const paths = deliverables.map(path => oneLine(path, MAX_DELIVERABLE_CHARS));
        push(zh ? `交付物：${paths.join('；')}` : `Deliverable: ${paths.join('; ')}`);
    }
    const undone = report.tasks.filter(task => task.status !== 'verified');
    if (undone.length > 0) {
        push(zh ? '没做成的：' : 'Not done:');
        undone.slice(0, 5).forEach((task) => {
            const item = report.incomplete.find(entry => entry.taskId === task.id);
            const reason = sentenceLine(stripMachineDetail(item?.reason ?? task.error ?? ''), 240);
            const name = titleOf(report, task.id, report.tasks.indexOf(task));
            push(reason === '' ? `- ${name}` : `- ${name}${zh ? '：' : ': '}${reason}`, false);
        });
        if (undone.length > 5)
            push(zh ? `- 另有 ${undone.length - 5} 项没做成` : `- ${undone.length - 5} more did not finish`);
    }
    if (report.status === 'failed' && undone.length === 0 && report.errors.length > 0) {
        const reason = sentenceLine(stripMachineDetail(report.errors[0].message), 300);
        if (reason !== '')
            push(zh ? `原因：${reason}` : `Reason: ${reason}`, false);
    }
    const caveats = report.uncertainties.slice(0, 4);
    if (caveats.length > 0) {
        push(zh ? '需要你知道的：' : 'Worth knowing:');
        for (const item of caveats) {
            push(`- ${sentenceLine(scrub(item.text), 240)}`);
        }
    }
    const verdict = statusTail(report, verified, total, lang);
    const settled = opts.guard ?? guardOf(report);
    const guard = settled === undefined ? '' : `\n${guardLine(settled, lang)}`;
    const tail = `${verdict}${guard}`;
    push(tail);
    return { block: stripIds(composeBlock(lines, deliverables), report), tail };
}
function clampHumanBlock(block, tail, cap) {
    if (block.length <= cap)
        return block;
    const keepTail = `…\n${tail}`;
    if (keepTail.length >= cap)
        return `${cutCodeUnits(tail, cap - 1)}…`;
    const head = block.split('\n')[0] ?? '';
    const room = cap - keepTail.length;
    const headKeep = cutCodeUnits(head, room);
    const rest = room - headKeep.length;
    if (rest <= 0)
        return `${headKeep}${keepTail}`;
    const window = block.slice(head.length, head.length + rest);
    const brk = window.lastIndexOf('\n');
    const middle = brk >= 0 ? window.slice(0, brk + 1) : boundaryPrefix(window, rest);
    return `${headKeep}${middle}${keepTail}`;
}
export function pairCaps(firstLen, secondLen, budget) {
    const room = Math.max(0, budget);
    let first = Math.min(firstLen, Math.floor(room / 2));
    let second = Math.min(secondLen, room - first);
    const slack = room - first - second;
    const toFirst = Math.min(slack, firstLen - first);
    first += toFirst;
    second += Math.min(slack - toFirst, secondLen - second);
    return [first, second];
}
export function humanConclusion(report, opts = {}) {
    const lang = opts.lang ?? 'zh';
    const first = composeHumanParts(report, lang, opts);
    const firstBlock = clampHumanBlock(first.block, first.tail, MAX_HUMAN_CHARS);
    if (opts.bilingual !== true)
        return firstBlock;
    const second = composeHumanParts(report, lang === 'zh' ? 'en' : 'zh', opts);
    const secondBlock = clampHumanBlock(second.block, second.tail, MAX_HUMAN_CHARS);
    if (secondBlock === '')
        return firstBlock;
    const separator = '\n\n';
    const budget = MAX_HUMAN_CHARS * 2 - separator.length;
    const [firstCap, secondCap] = pairCaps(firstBlock.length, secondBlock.length, budget);
    const left = clampHumanBlock(firstBlock, first.tail, firstCap);
    const right = clampHumanBlock(secondBlock, second.tail, secondCap);
    return `${left}${separator}${right}`;
}
const ROUTE_ROLES = ['planner', 'worker', 'verifier', 'supervisor', 'synthesizer'];
function gotType(value) {
    if (value === null)
        return 'null';
    if (Array.isArray(value))
        return 'array';
    return typeof value;
}
function routeChains(routing) {
    if (typeof routing !== 'object' || routing === null || Array.isArray(routing)) {
        throw new Error(`delivery: roles must be a record of per-role chains, got ${gotType(routing)}`);
    }
    const map = routing;
    return ROUTE_ROLES.map((role) => {
        const path = `roles.${role}`;
        const chain = map[role];
        if (chain === undefined || chain === null)
            return [role, []];
        if (!Array.isArray(chain)) {
            throw new Error(`delivery: ${path} must be an array of "provider/model" strings, got ${gotType(chain)}`);
        }
        return [role, chain.map((entry, index) => {
                if (typeof entry !== 'string') {
                    throw new Error(`delivery: ${path}[${index}] must be a "provider/model" string, got ${gotType(entry)}`);
                }
                return entry;
            })];
    });
}
function failureCounts(report) {
    const counts = new Map();
    const add = (category) => {
        if (category === undefined)
            return;
        counts.set(category, (counts.get(category) ?? 0) + 1);
    };
    for (const task of report.tasks) {
        const classified = task.attempts.filter(attempt => attempt.failure?.category !== undefined);
        if (classified.length === 0) {
            add(report.incomplete.find(item => item.taskId === task.id)?.category);
            continue;
        }
        if (task.status === 'verified')
            continue;
        for (const attempt of classified)
            add(attempt.failure?.category);
    }
    if (counts.size === 0)
        for (const entry of report.errors)
            add(entry.category);
    const order = ['infrastructure', 'quality', 'configuration', 'cancelled', 'unknown'];
    return order.filter(category => counts.has(category)).map(category => ({ category, count: counts.get(category) ?? 0 }));
}
const LEDGER_TRUNCATED_MARKER = '[output truncated; see the canonical structured result for full details]';
export function machineLedger(report, opts = {}) {
    const verified = report.tasks.filter(task => task.status === 'verified').length;
    const lines = [
        `DSH Workflow: ${report.status.toUpperCase()}`,
        `Objective: ${oneLine(report.objective, 300)}`,
        `Plan: ${report.plan.source}; ${report.tasks.length} task(s); ${verified} verified`,
    ];
    const failures = failureCounts(report);
    if (failures.length > 0) {
        lines.push(`Failures: ${failures.map(entry => `${entry.count} ${entry.category}`).join(', ')}`);
    }
    if (report.plan.failure !== undefined && report.plan.failure !== null && report.plan.failure.category !== undefined) {
        lines.push(`Plan failure: ${report.plan.failure.class} (${report.plan.failure.category})`);
    }
    for (const task of report.tasks) {
        const attempts = task.attempts.length;
        lines.push(`- ${task.id}: ${task.status} (${attempts} attempt${attempts === 1 ? '' : 's'}) — ${oneLine(task.title, 160)}`);
        if (task.status === 'failed' || task.status === 'blocked') {
            const category = report.incomplete.find(item => item.taskId === task.id)?.category;
            lines.push(`  incomplete${category === undefined ? '' : ` (${category})`}: ${oneLine(task.error || task.expectedOutput, 500)}`);
        }
    }
    if (report.confirmed.length > 0) {
        lines.push('Confirmed evidence:');
        for (const item of report.confirmed.slice(0, 12)) {
            lines.push(`- ${item.taskId}: ${oneLine(item.criterion, 200)} → ${oneLine(item.evidence, 400)}`);
        }
        if (report.confirmed.length > 12) {
            lines.push(`- … +${report.confirmed.length - 12} more (see the canonical structured result)`);
        }
    }
    if (report.incomplete.length > 0) {
        lines.push('Incomplete:');
        for (const item of report.incomplete.slice(0, 12)) {
            lines.push(`- ${item.taskId}${item.category === undefined ? '' : ` (${item.category})`}: ${oneLine(item.reason, 500)}`);
        }
        if (report.incomplete.length > 12) {
            lines.push(`- … +${report.incomplete.length - 12} more (see the canonical structured result)`);
        }
    }
    if (report.uncertainties.length > 0) {
        lines.push('Uncertainties:');
        for (const item of report.uncertainties.slice(0, 12)) {
            lines.push(`- ${item.taskId}: ${oneLine(item.text, 400)}`);
        }
    }
    if (report.synthesis.summary !== undefined) {
        lines.push('Final answer:');
        lines.push(oneLine(report.synthesis.summary, 2_000));
    }
    if (report.synthesis.error !== undefined) {
        lines.push(`Synthesis: model narrative unavailable (${oneLine(report.synthesis.error, 300)}); the report above is complete`);
    }
    lines.push(`Synthesis mode: ${report.synthesis.mode}`);
    const configured = routeChains(report.routing);
    lines.push(`Model routes: ${configured.map(([role, chain]) => `${role}=${chain.length === 0 ? 'inherit' : chain.join(' → ')}`).join('; ')}`);
    if (report.limits.timeoutMs !== undefined) {
        lines.push(`Deadline: ${report.limits.timeoutMs} ms per run (enforced by the plugin)`);
    }
    if (report.limits.childTimeoutMs !== undefined) {
        lines.push(`Child budget: ${report.limits.childTimeoutMs} ms per call (the run stops waiting on one call after this long)`);
    }
    const routeFailures = report.routes.filter(entry => entry.outcome === 'failed');
    if (routeFailures.length > 0) {
        lines.push('Route switches:');
        for (const entry of routeFailures.slice(0, 12)) {
            lines.push(`- ${entry.role} attempt ${entry.attempt} via ${entry.route}: ${entry.failureClass ?? 'unknown'} — ${oneLine(entry.reason ?? '', 200)}`);
        }
    }
    if (report.deadRoutes !== undefined && report.deadRoutes.length > 0) {
        lines.push('Dead routes (two consecutive transport failures; live routes are tried first):');
        for (const entry of report.deadRoutes) {
            lines.push(`- ${entry.route}: ${entry.class} (${entry.streak} in a row)`);
        }
    }
    const overflows = report.routes.filter(entry => entry.skippedBusy !== undefined && entry.skippedBusy.length > 0);
    const hintOverflows = overflows.filter(entry => entry.skippedBusy.some(label => label.includes('(cross-run hint)')));
    const localOverflows = overflows.filter(entry => !entry.skippedBusy.some(label => label.includes('(cross-run hint)')));
    if (localOverflows.length > 0) {
        lines.push('Route overflows (full lane yielded, not failures):');
        for (const entry of localOverflows.slice(0, 12)) {
            const skipped = entry.skippedBusy.join(', ');
            const waited = entry.queuedMs !== undefined && entry.queuedMs > 0 ? ` (waited ${entry.queuedMs} ms)` : '';
            lines.push(`- ${entry.role} attempt ${entry.attempt} via ${entry.route}: skipped full ${skipped}${waited}`);
        }
    }
    if (hintOverflows.length > 0) {
        lines.push('Route overflows (cross-run hint):');
        for (const entry of hintOverflows.slice(0, 12)) {
            const skipped = entry.skippedBusy.join(', ');
            const waited = entry.queuedMs !== undefined && entry.queuedMs > 0 ? ` (waited ${entry.queuedMs} ms)` : '';
            lines.push(`- ${entry.role} attempt ${entry.attempt} via ${entry.route}: skipped busy ${skipped}${waited}`);
        }
    }
    if (report.errors.length > 0) {
        lines.push('Errors:');
        for (const entry of report.errors.slice(0, 12)) {
            lines.push(`- ${entry.phase}${entry.category === undefined ? '' : ` (${entry.category})`}: ${oneLine(entry.message, 500)}`);
        }
    }
    const trailer = [];
    const narration = stopNarration(report, 'en', opts.inFlight);
    if (narration !== undefined)
        trailer.push(`Stop: ${narration}`);
    const settled = opts.guard ?? guardOf(report);
    if (settled !== undefined)
        trailer.push(guardLine(settled, 'en'));
    const body = lines.join('\n');
    const tail = trailer.length === 0 ? '' : `\n${trailer.join('\n')}`;
    const text = `${body}${tail}`;
    if (text.length <= MAX_LEDGER_CHARS)
        return text;
    const room = MAX_LEDGER_CHARS - LEDGER_TRUNCATED_MARKER.length - 1 - tail.length;
    const window = cutCodeUnits(body, Math.max(0, room));
    const newline = window.lastIndexOf('\n');
    const head = newline < 0 ? window : window.slice(0, newline);
    return `${head}\n${LEDGER_TRUNCATED_MARKER}${tail}`;
}
export const LEDGER_UNAVAILABLE = 'Model routes: unavailable (routing not renderable; see the canonical structured result)';
export function deliverReport(report, opts = {}) {
    const diagnostics = diagnosticsEnabled(opts.diagnostics);
    const human = humanConclusion(report, opts);
    let ledger;
    if (diagnostics) {
        try {
            ledger = machineLedger(report, { ...opts.guard === undefined ? {} : { guard: opts.guard }, ...opts.inFlight === undefined ? {} : { inFlight: opts.inFlight } });
        }
        catch {
            ledger = LEDGER_UNAVAILABLE;
        }
    }
    const text = ledger === undefined ? human : `${human}\n\n${LEDGER_RULE}\n\n${ledger}`;
    return {
        diagnostics,
        human,
        ...ledger === undefined ? {} : { ledger },
        text,
    };
}
export function deliveryHeadline(status) {
    return status === 'completed' ? '做完了' : status === 'partial' ? '做了一部分' : '这次没做成';
}
//# sourceMappingURL=index.js.map