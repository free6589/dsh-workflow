const APPROVAL_ANSWERS = new Set([
    '确认',
    '确认开工',
    '可以',
    '开工',
    '同意',
    '好的开工',
    '没问题',
    'yes',
    'ok',
    'approve',
    'go ahead',
    'confirmed',
    'proceed',
]);
const PUNCTUATION = /[!-/:-@[-`{-~\u2000-\u206f\u3000-\u303f\uff01-\uff0f\uff1a-\uff20\uff3b-\uff40\uff5b-\uff65]/g;
export function isApproveAnswer(text) {
    if (typeof text !== 'string')
        return false;
    if (/[?？]/u.test(text))
        return false;
    const spaced = text
        .normalize('NFKC')
        .toLowerCase()
        .replace(PUNCTUATION, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    if (spaced === '')
        return false;
    if (APPROVAL_ANSWERS.has(spaced))
        return true;
    const compact = spaced.replace(/\s+/g, '');
    if (APPROVAL_ANSWERS.has(compact))
        return true;
    const withoutSubject = compact.startsWith('我') ? compact.slice(1) : compact;
    return withoutSubject !== compact && APPROVAL_ANSWERS.has(withoutSubject);
}
export function quoteIsAssertion(message, quote) {
    const needle = quote.replace(/\s+/gu, '');
    if (needle === '')
        return false;
    const flat = message.replace(/\s+/gu, '');
    const at = flat.indexOf(needle);
    if (at === -1)
        return false;
    const end = at + needle.length;
    const clause = clauseBefore(flat, at);
    if (NEGATION_IN_CLAUSE.test(clause))
        return false;
    const rest = flat.slice(end);
    const stop = rest.search(/[。！!；;，,、]/u);
    const tail = stop === -1 ? rest : rest.slice(0, stop);
    return !/[?？]/u.test(tail);
}
const CLAUSE_BREAK = /[。！？!?；;，,、：:…\n]/u;
const NEGATION_IN_CLAUSE = /(?:不|别|没|勿|甭|未|非|否|no|not|never|cancel|stop|don'?t)/iu;
function clauseBefore(flat, at) {
    const head = flat.slice(Math.max(0, at - 40), at);
    const breaks = [...head.matchAll(new RegExp(CLAUSE_BREAK.source, 'gu'))];
    const last = breaks.length === 0 ? undefined : breaks[breaks.length - 1];
    const cut = last === undefined || last.index === undefined ? 0 : last.index + last[0].length;
    return head.slice(cut);
}
//# sourceMappingURL=approval.js.map