export const COMMAND_TIMEOUT_SECONDS = 120;
export const DEFAULT_CHILD_TIMEOUT_MS = 7_200_000;
export const CHILD_TIMEOUT_MAX_MS = 7_200_000;
export function timeoutTierAt(elapsedMs, budget) {
    if (!Number.isFinite(elapsedMs) || elapsedMs < 0)
        return undefined;
    if (elapsedMs >= budget.commandMs) {
        return elapsedMs >= budget.taskMs ? 'task' : 'command';
    }
    if (elapsedMs >= budget.taskMs)
        return 'task';
    if (budget.runMs !== undefined && elapsedMs >= budget.runMs)
        return 'run';
    return undefined;
}
export function resolveChildTimeoutMs(value) {
    const parsed = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
    if (typeof parsed !== 'number' || !Number.isFinite(parsed) || parsed <= 0)
        return DEFAULT_CHILD_TIMEOUT_MS;
    return Math.min(CHILD_TIMEOUT_MAX_MS, Math.max(1_000, Math.floor(parsed)));
}
export function childTimeoutReason(role, childTimeoutMs) {
    return `${role} call exceeded the ${budgetLabel(childTimeoutMs)} child budget and was settled as a timeout; retry with a smaller step`;
}
export function budgetLabel(ms) {
    const safe = Number.isFinite(ms) && ms > 0 ? ms : 0;
    if (safe < 60_000)
        return `${Math.max(1, Math.round(safe / 1_000))}-second`;
    return `${Math.round(safe / 60_000)}-minute`;
}
export const GUARDIAN_WAIT_MS = 300_000;
export const GUARDIAN_MAX_WAITS = 2;
export const GUARDIAN_ADJUDICATION_MS = 60_000;
export function parseGuardianVerdict(value) {
    const direct = exactVerdict(value);
    if (direct !== undefined)
        return direct;
    if (typeof value !== 'string')
        return undefined;
    return verdictInJson(value) ?? leadingVerdict(value);
}
function exactVerdict(value) {
    const field = typeof value === 'object' && value !== null ? value.verdict : undefined;
    const reply = typeof field === 'string'
        ? field
        : typeof value === 'string'
            ? value
            : typeof value === 'object' && value !== null && typeof value.reply === 'string'
                ? value.reply
                : '';
    const word = reply.trim().toLowerCase();
    return word === 'wait' || word === 'kill' || word === 'rescue' ? word : undefined;
}
function verdictInJson(text) {
    const fenced = /^\s*```[a-z]*\s*\n([\s\S]*?)\n?\s*```\s*$/iu.exec(text);
    const body = (fenced === null ? text : fenced[1] ?? '').trim();
    if (!body.startsWith('{'))
        return undefined;
    try {
        return exactVerdict(JSON.parse(body));
    }
    catch {
        return undefined;
    }
}
function leadingVerdict(text) {
    const match = /^\s*(wait|kill|rescue)\b/iu.exec(text);
    return match === null ? undefined : match[1].toLowerCase();
}
export function guardianWaitMs(deadlineRemainingMs) {
    if (deadlineRemainingMs === Number.POSITIVE_INFINITY)
        return GUARDIAN_WAIT_MS;
    if (!Number.isFinite(deadlineRemainingMs) || deadlineRemainingMs <= 0)
        return 0;
    return Math.min(GUARDIAN_WAIT_MS, Math.floor(deadlineRemainingMs));
}
export function guardianDecision(verdict, waitsUsed, deadlineRemainingMs) {
    if (verdict !== 'wait' && verdict !== 'rescue')
        return 'kill';
    if (!Number.isFinite(waitsUsed) || waitsUsed < 0 || waitsUsed >= GUARDIAN_MAX_WAITS)
        return 'kill';
    return guardianWaitMs(deadlineRemainingMs) > 0 ? 'wait' : 'kill';
}
//# sourceMappingURL=timeout.js.map