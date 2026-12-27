import { REPLAN_LIMITS } from './replan.js';
export const STEERING_TOOL_NAME = 'workflow_replan_intents';
export const STEERING_LIMITS = {
    maxQueued: REPLAN_LIMITS.maxIntents,
    intentChars: REPLAN_LIMITS.intentChars,
};
export class SteeringQueue {
    token;
    pending = [];
    droppedCount = 0;
    sequence = 0;
    constructor(token) {
        this.token = token;
    }
    get size() {
        return this.pending.length;
    }
    get dropped() {
        return this.droppedCount;
    }
    push(text, nowMs = Date.now()) {
        const trimmed = text.trim();
        if (trimmed === '')
            return false;
        if (this.pending.length >= STEERING_LIMITS.maxQueued) {
            this.pending.shift();
            this.droppedCount += 1;
        }
        this.sequence += 1;
        this.pending.push({
            id: this.token + '-' + this.sequence,
            text: trimmed.slice(0, STEERING_LIMITS.intentChars),
            atMs: nowMs,
        });
        return true;
    }
    take() {
        const intents = this.pending.splice(0, this.pending.length);
        return { intents, dropped: this.droppedCount };
    }
}
const queues = new Map();
const bySession = new Map();
let tokenCounter = 0;
export function mintSteeringToken() {
    tokenCounter += 1;
    return `steer-${Date.now().toString(36)}-${tokenCounter}`;
}
export function openSteering(sessionId, token = mintSteeringToken()) {
    const queue = new SteeringQueue(token);
    queues.set(token, queue);
    bySession.set(sessionId, queue);
    return { token, queue };
}
export function closeSteering(token) {
    queues.delete(token);
    for (const [sessionId, queue] of bySession) {
        if (queue.token === token)
            bySession.delete(sessionId);
    }
}
export function closeAllSteering() {
    queues.clear();
    bySession.clear();
}
export function steeringForSession(sessionId) {
    return bySession.get(sessionId);
}
export function pullSteering(token) {
    if (typeof token !== 'string' || token === '')
        return { intents: [], dropped: 0 };
    const queue = queues.get(token);
    if (queue === undefined)
        return { intents: [], dropped: 0 };
    return queue.take();
}
//# sourceMappingURL=steering.js.map