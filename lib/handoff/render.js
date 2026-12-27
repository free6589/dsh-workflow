export const HANDOFF_HEADINGS = {
    zh: ['结论', '证据指针', '未决问题', '下一步'],
    en: ['Conclusion', 'Evidence', 'Open questions', 'Next steps'],
};
export const UNVERIFIED_EVIDENCE_MARKER = 'unverified evidence pointer:';
const EVIDENCE_ITEM_CHARS = 400;
function oneLine(value, max) {
    const compact = value.replace(/\s+/g, ' ').trim();
    return compact.length <= max ? compact : `${compact.slice(0, max - 1)}…`;
}
function formatPointer(pointer) {
    const targets = [];
    if (pointer.path !== undefined)
        targets.push(pointer.path);
    if (pointer.command !== undefined)
        targets.push(`$ ${pointer.command}`);
    if (pointer.checkpoint !== undefined)
        targets.push(`checkpoint ${pointer.checkpoint}`);
    const parts = [targets.length === 0 ? '—' : targets.join(' ')];
    const checkBits = [];
    if (pointer.checksum !== undefined)
        checkBits.push(`checksum ${pointer.checksum}`);
    if (pointer.line !== undefined)
        checkBits.push(`line ${pointer.line}`);
    if (checkBits.length > 0)
        parts.push(checkBits.join(', '));
    return parts.join(' — ');
}
function formatUnverified(pointer, lang) {
    const note = pointer.unverified;
    if (note === undefined)
        return '';
    const reason = lang === 'zh' ? note.reason.zh : note.reason.en;
    const wrapped = lang === 'zh' ? `（${reason}）` : ` (${reason})`;
    return `${UNVERIFIED_EVIDENCE_MARKER} ${note.raw}${wrapped}`;
}
export function renderHandoff(contract, lang = 'zh') {
    const [conclusionLabel, evidenceLabel, openLabel, nextLabel] = HANDOFF_HEADINGS[lang] ?? HANDOFF_HEADINGS.zh;
    const sep = lang === 'zh' ? '：' : ': ';
    const joiner = lang === 'zh' ? '；' : '; ';
    const verified = [];
    const unverified = [];
    for (const pointer of contract.evidence) {
        if (pointer.unverified === undefined)
            verified.push(formatPointer(pointer));
        else
            unverified.push(formatUnverified(pointer, lang));
    }
    const evidenceText = [...verified, ...unverified]
        .filter(item => item !== '')
        .map(item => oneLine(item, EVIDENCE_ITEM_CHARS))
        .join(joiner);
    return [
        `${conclusionLabel}${sep}${oneLine(contract.conclusion, 600)}`,
        `${evidenceLabel}${sep}${evidenceText === '' ? '—' : evidenceText}`,
        `${openLabel}${sep}${contract.openQuestions.map(item => oneLine(item, 300)).join(joiner)}`,
        `${nextLabel}${sep}${contract.nextSteps.map(item => oneLine(item, 300)).join(joiner)}`,
    ].join('\n');
}
export function renderHandoffSection(contract, lang = 'zh') {
    const header = lang === 'zh' ? '交接契约：' : 'Handoff:';
    return `${header}\n${renderHandoff(contract, lang)}`;
}
//# sourceMappingURL=render.js.map