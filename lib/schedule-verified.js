import { isDelegatedSession, languageOf } from './force-team.js';
import { redactError } from './redact.js';
function messageText(message) {
    const content = message.content;
    if (!Array.isArray(content))
        return '';
    const parts = [];
    for (const part of content) {
        const block = part;
        if (block?.type === 'text' && typeof block.text === 'string')
            parts.push(block.text);
    }
    return parts.join('\n').trim();
}
function instructionEn(toolName) {
    return [
        'Scheduled delivery: this turn was started by the scheduler, not typed by a person, so nobody is watching it finish.',
        `Run what it asks for as a verified workflow: call ${toolName} with the delivery's own text as the objective, and give every outcome it must reach a testable acceptance check.`,
        "Answer with that run's report, not with a summary of your own.",
        'Every acceptance criterion needs its own result and non-empty evidence; a pass with no evidence is not a pass, and a check nobody ran is not evidence.',
        'If no run can be started, say so and name the reason instead of answering from memory.',
    ].join(' ');
}
function instructionZh(toolName) {
    return [
        '定时投递：这一轮由调度器发起，不是人打的字，没人在旁边等结果。',
        `把它要做的事当成一次带验证的工作流来跑：调用 ${toolName}，以这次投递的原文作为目标，每条要达成的结果都配一条可检验的验收条件。`,
        '用这次运行的报告作答，不要拿你自己写的摘要顶替。',
        '每条验收都要有自己的结果和非空证据；没有证据的「通过」不算通过，没人跑过的检查不算证据。',
        '起不了这次运行，就直接说清楚原因，不要凭记忆作答。',
    ].join(' ');
}
export function scheduleVerifiedInstruction(lang, toolName) {
    return lang === 'en' ? instructionEn(toolName) : instructionZh(toolName);
}
export function isScheduleDelivery(message) {
    if (message === null || message === undefined)
        return false;
    const source = message.source;
    return source?.kind === 'schedule';
}
export function withScheduleVerifiedInstruction(message, lang, toolName) {
    return {
        ...message,
        content: [...message.content, { type: 'text', text: scheduleVerifiedInstruction(lang, toolName) }],
    };
}
export function installScheduleVerified(input) {
    const { ctx, logger, enabled } = input;
    if (enabled !== true)
        return () => { };
    if (typeof ctx.on !== 'function')
        return () => { };
    const host = ctx;
    const scope = () => {
        if (input.readConfig === undefined)
            return input.config;
        try {
            return input.readConfig();
        }
        catch {
            return input.config;
        }
    };
    const schedulePresent = () => {
        if (input.scheduleAvailable === undefined)
            return true;
        try {
            return input.scheduleAvailable();
        }
        catch (error) {
            logger.warn(`schedule-verified: could not tell whether this Host composes Schedule, appending nothing: ${redactError(error)}`);
            return false;
        }
    };
    const handle = async (payload, next) => {
        const decision = await next();
        if (decision === null || decision === undefined || decision.kind !== 'enter')
            return decision;
        const live = scope();
        if (live.scheduleVerifiedWork !== true)
            return decision;
        if (!schedulePresent())
            return decision;
        if (isDelegatedSession(payload.agent?.session))
            return decision;
        const messages = Array.isArray(decision.messages) ? decision.messages : [];
        const deliveries = messages.filter(message => isScheduleDelivery(message));
        if (deliveries.length === 0)
            return decision;
        const rewritten = messages.map((message) => {
            if (!deliveries.includes(message))
                return message;
            return withScheduleVerifiedInstruction(message, languageOf(messageText(message)), live.toolName);
        });
        return { ...decision, messages: rewritten };
    };
    const dispose = host.on('agent/pre-step', handle);
    return typeof dispose === 'function' ? dispose : () => { };
}
//# sourceMappingURL=schedule-verified.js.map