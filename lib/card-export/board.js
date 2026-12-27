export const TASK_BOARD_SERVICE = 'taskBoard';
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
const ALREADY = /already\s+exists|duplicate/i;
function messageOf(error) {
    if (error instanceof Error)
        return error.message;
    return typeof error === 'string' ? error : String(error);
}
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