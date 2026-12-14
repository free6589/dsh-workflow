/**
 * A count and its noun, in the singular when the count is one.
 *
 * `(s)` is a log-file habit that leaks into sentences the operator reads: "Plan: caller; 1
 * task(s)", "Guard: 1 finding(s)", "+1 more item(s) in this round". Chinese has no plural
 * form, so a caller passes the same word twice and nothing changes.
 *
 * @param count - the number to print.
 * @param one - the singular noun (and its qualifiers, e.g. `item` or `earlier round`).
 * @param many - the plural form; defaults to `one` + `s`.
 * @returns `1 item` / `2 items`.
 */
export function countOf(count, one, many = `${one}s`) {
    return `${count} ${count === 1 ? one : many}`;
}
//# sourceMappingURL=plural.js.map