/**
 * "Did the user actually say yes?"
 *
 * This is a narrow question with a narrow answer. The intake desk must not read
 * a nod into "再等等", a question, or an empty message: a wrong `true` here
 * starts work the user did not approve, and a wrong `false` only costs one more
 * message. So the rule is exact-match against a short list of explicit
 * approvals, after normalizing only what cannot change the meaning:
 *
 * - NFKC (so full-width letters read as letters), lower-cased;
 * - punctuation and the ideographic space become spaces, runs collapse, edges trim
 *   (`确认！`, `好的，开工`, `OK.` all reduce cleanly);
 * - a spacing-insensitive second pass, so `好的，开工` and `好的开工` agree;
 * - one leading 「我」 is dropped, because 「我确认」 is the same nod with a
 *   subject on it — while 「我不确认」 stays a refusal, since the negation is
 *   what is left after the 「我」 comes off.
 *
 * Nothing else is forgiven. A hedge, a question, a negation, a "why", or a
 * trailing 「吧」 makes it not an approval: 「没问题吧？」 is a question, and
 * 「为什么不能开工」 contains 「开工」 but is not a yes. The caller is expected to
 * combine this with the recorded quote (`startBlock`'s fourth check), not to
 * use it as the only gate.
 */
/** The whole approval vocabulary. Anything else is not a nod. */
const APPROVAL_ANSWERS = new Set([
    // Chinese
    '确认',
    '确认开工',
    '可以',
    '开工',
    '同意',
    '好的开工',
    '没问题',
    // English
    'yes',
    'ok',
    'approve',
    'go ahead',
    'confirmed',
    'proceed',
]);
/**
 * ASCII punctuation, the CJK punctuation blocks, and general punctuation. These
 * carry no meaning for this question, so they become separators.
 */
const PUNCTUATION = /[!-/:-@[-`{-~\u2000-\u206f\u3000-\u303f\uff01-\uff0f\uff1a-\uff20\uff3b-\uff40\uff5b-\uff65]/g;
/**
 * Whether a message is an explicit yes.
 * @param text - the user's message, verbatim.
 * @returns True only for a clear approval; a refusal, a hedge, a question, or
 *   an empty message is false.
 */
export function isApproveAnswer(text) {
    if (typeof text !== 'string')
        return false;
    // A question is not a nod, and stripping punctuation is exactly what would erase the
    // question mark: 「确认？」 reduces to 「确认」 and would read as a yes. Asked before the
    // strip, it reads as what it is.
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
/**
 * Whether the message actually says the quoted words, rather than merely containing them.
 *
 * `carriesQuote` answers "does this text appear", which is the right question for
 * pointing at what a user wrote and the wrong one for reading a nod: 「先别确认」,
 * 「不确认」 and 「我不会确认」 all contain the characters of 「确认」, and so does the
 * question 「你确认过了吗？」. Reading any of those as approval starts work the user
 * refused — the one failure this module's own doc calls out as the one to avoid.
 *
 * So the quote has to be the message's own assertion: no negation in the clause that
 * leads into it, and no question after it. A hedge that survives both is still an
 * approval word, which is the trade this desk already makes — but a negation or a
 * question is a refusal, and neither is forgiven.
 */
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
    // Punctuation between the quote and the question mark means the question is about
    // something else: 「确认。还要我做别的吗？」 is an approval with a question after it.
    const rest = flat.slice(end);
    const stop = rest.search(/[。！!；;，,、]/u);
    const tail = stop === -1 ? rest : rest.slice(0, stop);
    return !/[?？]/u.test(tail);
}
/** Clause separators: what ends one statement and starts the next. */
const CLAUSE_BREAK = /[。！？!?；;，,、：:…\n]/u;
/** A negation anywhere in the clause that leads into the quote. */
const NEGATION_IN_CLAUSE = /(?:不|别|没|勿|甭|未|非|否|no|not|never|cancel|stop|don'?t)/iu;
/** The text between the last clause break and the quote. */
function clauseBefore(flat, at) {
    const head = flat.slice(Math.max(0, at - 40), at);
    const breaks = [...head.matchAll(new RegExp(CLAUSE_BREAK.source, 'gu'))];
    const last = breaks.length === 0 ? undefined : breaks[breaks.length - 1];
    const cut = last === undefined || last.index === undefined ? 0 : last.index + last[0].length;
    return head.slice(cut);
}
//# sourceMappingURL=approval.js.map