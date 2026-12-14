/**
 * Task-board snapshot → the cards one run should take.
 *
 * The board is another plugin's service, so the snapshot is read structurally and every
 * field is checked before it is used: an unknown shape answers `unreadable` instead of
 * throwing, because a missing board must not take the caller's turn down with it.
 *
 * Selection has one job: keep the cards that can be run now, in a stable order, and say
 * why each card that could have been run was not. It decides nothing about what a card
 * means — `./plan.ts` reads the card's own text for that.
 */
/** The slice of one board task this module reads. Anything else on the record is ignored. */
export interface BoardCard {
    id: string;
    title: string;
    description: string;
    prompt: string;
    status: string;
    tags?: {
        name?: unknown;
    }[];
    freeze?: {
        goal?: unknown;
        progress?: unknown;
        next?: unknown;
    };
    archivedAt?: unknown;
    hidden?: unknown;
}
/** What the caller asked to take. Every field is optional; no field means "every `todo` card". */
export interface SelectOptions {
    /** Exact card ids, in the order the run should take them. Overrides the board-order scan. */
    cardIds?: readonly string[];
    /** Only cards carrying this tag name (trimmed, exact). */
    tag?: string;
    /** Only cards whose id starts with this prefix. */
    idPrefix?: string;
    /**
     * Upper bound on cards. A value below 1, or one that is not finite, means no bound:
     * the caller's own cap is applied by the run's configuration, never guessed here.
     */
    limit?: number;
}
/** A card this call did not run, with the reason stated in the board's own terms. */
export interface SelectSkip {
    cardId: string;
    title: string;
    why: string;
}
/** What one selection found. */
export interface Selection {
    /** Cards to run, in the order the run should take them. */
    cards: BoardCard[];
    /**
     * Cards the call left out, each with a reason.
     *
     * A board scan considers every card on the board, so a card on another column, an
     * archived or hidden one, one a filter did not match and one over the cap are all named
     * here: nothing is dropped without a line. A named-id call considers only the ids it was
     * given — a card it did not name is not a skip, it is simply not part of the question.
     */
    skipped: SelectSkip[];
    /** Why the snapshot could not be read at all, when it could not. */
    unreadable?: string;
}
/**
 * Select the cards one run should take.
 * @param snapshot - the board's `snapshot()` value.
 * @param opts - ids, tag, prefix and cap; empty means every `todo` card, in board order.
 * @returns the cards in run order, and one line per card left out and why.
 */
export declare function selectCards(snapshot: unknown, opts?: SelectOptions): Selection;
//# sourceMappingURL=select.d.ts.map