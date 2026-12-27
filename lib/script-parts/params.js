import { namingSource } from '../naming.js';
import { REDACTION_RULES } from '../redact.js';
export function redactionRulesSource() {
    return REDACTION_RULES
        .map(rule => `    .replace(/${rule.pattern.source}/${rule.pattern.flags}, ${JSON.stringify(rule.replacement)})`)
        .join('\n');
}
export const SUMMARY_MAX_ATTEMPTS = 3;
export const PLANNER_LEG_CALLS = 3;
export function guestParams() {
    return String.raw `
'use strict';

${namingSource()};

const rawObjective = String(args && args.objective ? args.objective : '');
const objective = rawObjective.trim() === '' ? '' : rawObjective;
const argNumber = function (value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = Number(value);
  return isFinite(parsed) ? parsed : fallback;
};
const maxConcurrency = Math.max(1, Math.min(100, argNumber(args ? args.maxConcurrency : undefined, 10)));
const poolCapacity = (function (value) {
  if (typeof value !== 'number' || !isFinite(value) || value < 1) return Infinity;
  return Math.floor(value);
})(args ? args.poolCapacity : undefined);
const effectiveMaxConcurrency = Math.min(maxConcurrency, poolCapacity);
const maxRetries = Math.max(0, Math.min(3, argNumber(args ? args.maxRetries : undefined, 1)));
const maxTasks = Math.max(1, Math.min(100, argNumber(args ? args.maxTasks : undefined, 10)));
const verificationLevel = (function (value) {
  return value === 'structural' ? 'structural' : 'evidence';
})(args ? args.verificationLevel : undefined);
const childTimeoutMs = (function (value) {
  const parsed = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof parsed !== 'number' || !isFinite(parsed) || parsed <= 0) return 7200000;
  return Math.min(7200000, Math.max(1000, Math.floor(parsed)));
})(args ? args.childTimeoutMs : undefined);

const replanChannel = (function (value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  if (value.enabled !== true) return null;
  const token = typeof value.token === 'string' ? value.token.trim() : '';
  if (token === '' || token.length > 120) return null;
  const tool = typeof value.tool === 'string' && value.tool.trim() !== ''
    ? value.tool.trim().slice(0, 60)
    : 'workflow_replan_intents';
  return { token: token, tool: tool };
})(args ? args.replan : undefined);
const REPLAN_MAX_BOUNDARIES = 4;
const REPLAN_MAX_EDITS = 16;

const GUARDIAN_WAIT_MS = 300000;
const GUARDIAN_MAX_WAITS = 2;
const GUARDIAN_ADJUDICATION_MS = 60000;
const runStartedAtMs = nowMs();
const runDeadlineMs = (function (value) {
  const parsed = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof parsed !== 'number' || !isFinite(parsed) || parsed <= 0) return 0;
  return Math.floor(parsed);
})(args ? args.timeoutMs : undefined);
const guardianRoute = (function (value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const model = typeof value.model === 'string' ? value.model.trim() : '';
  if (model === '' || model.length > 120) return null;
  const provider = typeof value.provider === 'string' ? value.provider.trim() : '';
  if (provider !== '' && provider.length > 120) return null;
  return provider === '' ? { model: model } : { provider: provider, model: model };
})(args ? args.guardianModel : undefined);

`;
}
//# sourceMappingURL=params.js.map