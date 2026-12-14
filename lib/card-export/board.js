/** The board's service name (`@linxin666/dsh-client-ui-task-board` provides it). */
export const TASK_BOARD_SERVICE = 'taskBoard';
/**
 * Resolve the board, or nothing.
 *
 * A context that cannot look services up (a bare test context) and a profile without the
 * board both answer `undefined`; the caller degrades to drafts.
 * @param ctx - plugin context.
 * @returns the board face, or undefined when it is not there.
 */
export function boardOf(ctx) {
    try {
        const get = ctx.get;
        if (typeof get !== 'function')
            return undefined;
        const board = get.call(ctx, TASK_BOARD_SERVICE);
        if (board === undefined || board === null)
            return undefined;
        return typeof board.apply === 'function' ? board : undefined;
    }
    catch {
        return undefined;
    }
}
/** The board's words for a taken card id. One classification; nothing else is parsed out of a refusal. */
const ALREADY = /already\s+exists|duplicate/i;
function messageOf(error) {
    if (error instanceof Error)
        return error.message;
    return typeof error === 'string' ? error : String(error);
}
/**
 * The card ids the board already holds, when it can be asked.
 *
 * `apply` replays a repeated `requestId` and answers normally, so a second export of the
 * same run gets no error and would otherwise be counted as a fresh create. Reading the
 * board's own task list is what keeps that receipt truthful. A face without `snapshot`, a
 * board that throws, and a shape this plugin does not recognise all answer `undefined`,
 * which puts `createCards` back on "apply it and see".
 */
function idsOn(board) {
    const snapshot = board.snapshot;
    if (typeof snapshot !== 'function')
        return undefined;
    try {
        const value = snapshot.call(board);
        if (value === null || typeof value !== 'object')
            return undefined;
        const tasks = value.tasks;
        if (!Array.isArray(tasks))
            return undefined;
        const ids = new Set();
        for (const task of tasks) {
            if (task === null || typeof task !== 'object')
                continue;
            const id = task.id;
            if (typeof id === 'string')
                ids.add(id);
        }
        return ids;
    }
    catch {
        return undefined;
    }
}
/**
 * Create every card, one `apply` each.
 *
 * A card the board already holds is reported as such without a second `apply`, so the
 * receipt says what happened rather than what was attempted. One refusal does not stop
 * the rest: a board that rejects one task's card has said nothing about the others, and a
 * half-delivered export is worth more than none.
 * @param board - the resolved board face.
 * @param cards - cards from `buildHandoffCards`.
 * @param initiator - the conversation the cards belong to, when the run had one.
 * @returns what was created, what was already there, and what was refused.
 */
export async function createCards(board, cards, initiator) {
    const delivery = { created: [], already: [], refused: [] };
    const present = idsOn(board);
    for (const card of cards) {
        if (present !== undefined && present.has(card.cardId)) {
            delivery.already.push(card.cardId);
            continue;
        }
        try {
            await board.apply(card.requestId, { kind: 'create', id: card.cardId, input: card.input }, initiator);
            delivery.created.push(card.cardId);
        }
        catch (error) {
            const message = messageOf(error);
            if (ALREADY.test(message))
                delivery.already.push(card.cardId);
            else
                delivery.refused.push({ cardId: card.cardId, message });
        }
    }
    return delivery;
}
//# sourceMappingURL=board.js.map