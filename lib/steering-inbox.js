import { steeringForSession } from './steering.js';
export const STEERING_INBOX_EVENT = 'agent/inbox/inserted';
export const STEERING_INBOX_SEEN = 64;
function textOf(content) {
    if (!Array.isArray(content))
        return '';
    const parts = [];
    for (const block of content) {
        if (block === null || typeof block !== 'object')
            continue;
        const candidate = block;
        if (candidate.type !== 'text' || typeof candidate.text !== 'string')
            continue;
        parts.push(candidate.text);
    }
    return parts.join('\n').trim();
}
function isHumanPrompt(message) {
    if (message === undefined)
        return false;
    if (message.role !== 'user')
        return false;
    const kind = message.source?.kind;
    return kind === 'user';
}
export function installSteeringInbox(input) {
    const { ctx, logger } = input;
    const now = input.now ?? (() => Date.now());
    const host = ctx;
    if (typeof host.on !== 'function')
        return () => { };
    const seen = new Set();
    const seenOrder = [];
    const remember = (id) => {
        seen.add(id);
        seenOrder.push(id);
        while (seenOrder.length > STEERING_INBOX_SEEN) {
            const dropped = seenOrder.shift();
            if (dropped !== undefined)
                seen.delete(dropped);
        }
    };
    const handle = (payload) => {
        try {
            if (!isHumanPrompt(payload?.message))
                return;
            const sessionId = payload.agent?.session?.id;
            if (typeof sessionId !== 'string' || sessionId === '')
                return;
            const queue = steeringForSession(sessionId);
            if (queue === undefined)
                return;
            const id = payload.message?.id;
            if (typeof id === 'string' && id !== '') {
                if (seen.has(id))
                    return;
                remember(id);
            }
            const text = textOf(payload.message?.content);
            if (text === '')
                return;
            if (!queue.push(text, now()))
                return;
            logger.info?.(`steering: a message in this session joined the running workflow's queue (${queue.size} pending)`);
        }
        catch (error) {
            logger.warn(`steering: could not queue a message for the running workflow: ${String(error)}`);
        }
    };
    const dispose = host.on(STEERING_INBOX_EVENT, handle);
    return typeof dispose === 'function' ? dispose : () => { };
}
//# sourceMappingURL=steering-inbox.js.map