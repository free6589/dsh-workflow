import { redactionRulesSource, SUMMARY_MAX_ATTEMPTS } from './params.js';
export function guestRouting() {
    return String.raw `const hasHostTimer = typeof setTimeout === 'function' && typeof clearTimeout === 'function';
const sleepCell = (function () {
  try {
    if (typeof SharedArrayBuffer !== 'function') return null;
    if (typeof Atomics !== 'object' || Atomics === null) return null;
    if (typeof Atomics.waitAsync !== 'function') return null;
    return new Int32Array(new SharedArrayBuffer(4));
  } catch (error) {
    return null;
  }
})();
const canRaceCalls = hasHostTimer || sleepCell !== null;

function afterDelay(ms, done) {
  const delay = Math.max(1, Math.floor(ms));
  if (hasHostTimer) {
    const handle = setTimeout(done, delay);
    if (handle && typeof handle.unref === 'function') handle.unref();
    return function () { clearTimeout(handle); };
  }
  if (sleepCell !== null) {
    let cancelled = false;
    const ticket = Atomics.waitAsync(sleepCell, 0, 0, delay);
    const fired = ticket && ticket.async ? ticket.value : Promise.resolve(ticket ? ticket.value : 'timed-out');
    const run = function () { if (!cancelled) done(); };
    fired.then(run, run);
    return function () { cancelled = true; };
  }
  return function () {};
}

function noTimerBudgetMs() {
  const remaining = runDeadlineMs > 0 ? runStartedAtMs + runDeadlineMs - nowMs() : Infinity;
  if (!(remaining > 0)) return 0;
  const grant = Math.min(childTimeoutMs, remaining);
  return grant >= 1000 ? grant : 0;
}

function watchNoTimer(promise, budgetMs) {
  const deadline = nowMs() + budgetMs;
  return new Promise(function (resolve) {
    let settled = false;
    const finish = function (won) { if (!settled) { settled = true; resolve(won); } };
    promise.then(function () { finish(true); }, function () { finish(true); });
    (function step() {
      if (settled) return;
      if (!(nowMs() < deadline)) { finish(false); return; }
      Promise.resolve().then(step);
    })();
  });
}

function raceChildCall(promise, guard) {
  if (!canRaceCalls) {
    if (!(nowMs() > 0)) return promise;
    const fallbackMs = noTimerBudgetMs();
    if (!(fallbackMs > 0)) return promise;
    return new Promise(function (resolve, reject) {
      promise.then(resolve, reject);
      watchNoTimer(promise, fallbackMs).then(function (answered) {
        if (!answered) reject(new Error('CHILD_TIMEOUT: ' + childTimeoutMs + ' ms'));
      });
    });
  }
  return new Promise(function (resolve, reject) {
    let settled = false;
    let waits = 0;
    let cancelWait = function () {};
    const deadlineAt = runDeadlineMs > 0 ? runStartedAtMs + runDeadlineMs : Infinity;
    const failTimeout = function () {
      settled = true;
      reject(new Error('CHILD_TIMEOUT: ' + childTimeoutMs + ' ms'));
    };
    const arm = function (ms) {
      cancelWait = afterDelay(ms, function () {
        if (settled) return;
        const remaining = deadlineAt - nowMs();
        if (!guard || !guardianRoute || waits >= GUARDIAN_MAX_WAITS || !(remaining > 0)) { failTimeout(); return; }
        adjudicateStall(guard, waits, remaining, function (verdict, reason, guidance) {
          if (settled) return;
          if (verdict === 'rescue') {
            const line = 'guardian rescue seq=' + String(guard.seq) + ' label=' + String(guard.label).slice(0, 120)
              + ' guidance=' + String(guidance === undefined || guidance === null || guidance === '' ? reason : guidance).slice(0, 200);
            log(line);
          }
          const extend = guardianWaitMs(verdict === 'rescue' ? 'wait' : verdict, waits, remaining);
          if ((verdict !== 'wait' && verdict !== 'rescue') || !(extend >= 1000)) {
            failTimeout();
            return;
          }
          waits += 1;
          log('guardian wait ' + waits + '/' + GUARDIAN_MAX_WAITS + ': ' + String(reason === undefined || reason === null ? 'stalled call' : reason).slice(0, 160));
          arm(extend);
        });
      });
    };
    arm(childTimeoutMs);
    promise.then(function (value) {
      if (settled) return;
      settled = true;
      cancelWait();
      resolve(value);
    }, function (error) {
      if (settled) return;
      settled = true;
      cancelWait();
      reject(error);
    });
  });
}

function adjudicateStall(guard, waits, remainingMs, done) {
  let finished = false;
  let cancelClock = function () {};
  const finish = function (verdict, reason, guidance) {
    if (finished) return;
    finished = true;
    cancelClock();
    done(verdict, reason, guidance);
  };
  const minutes = function (ms) { return Math.max(1, Math.round(ms / 60000)); };
  const declaredPaths = Array.isArray(guard.writesPaths) && guard.writesPaths.length > 0
    ? guard.writesPaths.filter(function (p) { return typeof p === 'string'; }).slice(0, 16).join(', ')
    : '';
  const prompt = [
    'Guardian · stall adjudication',
    'You are the guardian model inside a verified workflow run. One child agent has stopped making observable progress and its wait budget expired. Judge from the evidence below whether the child is still working or wedged; you cannot see the child, so reason from what the run reports.',
    'EVIDENCE:',
    '- role: ' + String(guard.role),
    '- child label: ' + String(guard.label).slice(0, 120),
    '- wait budget already exceeded: ' + minutes(childTimeoutMs) + ' minutes',
    '- waits granted so far: ' + waits + ' of ' + GUARDIAN_MAX_WAITS,
    '- time left before the run deadline: ' + (remainingMs === Infinity ? 'unlimited' : minutes(remainingMs) + ' minutes'),
    '- task-declared write paths: ' + (declaredPaths === '' ? '(none declared)' : declaredPaths),
    '',
    'RULES:',
    '- Answer wait only when a child of this role plausibly still runs long work (a large build, a broad test sweep, a long edit) and the deadline has room for one more five-minute slice.',
    '- A child whose task declared write paths and whose run keeps narrating phase/log lines is more likely alive; a child with declared paths but a silent run is more suspect.',
    '- Answer rescue when the child looks interrupted-recoverable: stuck waiting on input or approval, or drifted off the task but still responsive. Give a guidance line that tells it exactly what to do next.',
    '- Answer kill when the child gives no reason to expect progress, or the deadline cannot afford the slice.',
    '- Answer with JSON exactly: {"verdict":"wait"} or {"verdict":"kill","reason":"<=200 chars"} or {"verdict":"rescue","reason":"<=200 chars","guidance":"<=200 chars, imperative, what the child should do next"}',
    'Do not include credentials, tokens, passwords, or private keys.'
  ].join('\n');
  const call = { label: 'guardian adjudication', phase: 'Guardian' };
  if (guardianRoute.provider) call.provider = guardianRoute.provider;
  call.model = guardianRoute.model;
  call.schema = {
    type: 'object',
    required: ['verdict'],
    properties: {
      verdict: { type: 'string', enum: ['wait', 'kill', 'rescue'] },
      reason: { type: 'string' },
      guidance: { type: 'string' }
    }
  };
  cancelClock = afterDelay(GUARDIAN_ADJUDICATION_MS, function () { finish('kill', 'adjudication timed out'); });
  let pending;
  try {
    pending = agent(prompt, call);
  } catch (error) {
    finish('kill', 'adjudication could not start');
    return;
  }
  pending.then(function (value) {
    const verdict = parseGuardianVerdict(value);
    if (verdict === undefined) { finish('kill', 'adjudication gave no readable verdict'); return; }
    const reason = value && typeof value === 'object' && typeof value.reason === 'string' ? value.reason : '';
    const guidance = value && typeof value === 'object' && typeof value.guidance === 'string' ? value.guidance : '';
    finish(verdict, reason, guidance);
  }, function () {
    finish('kill', 'adjudication failed');
  });
}

function parseGuardianVerdict(value) {
  const exact = function (input) {
    let word = '';
    if (typeof input === 'string') {
      word = input;
    } else if (input && typeof input === 'object') {
      if (typeof input.verdict === 'string') word = input.verdict;
      else if (typeof input.reply === 'string') word = input.reply;
    }
    word = String(word).trim().toLowerCase();
    return word === 'wait' || word === 'kill' || word === 'rescue' ? word : null;
  };
  const direct = exact(value);
  if (direct !== null) return direct;
  if (typeof value !== 'string') return null;
  const fence = String.fromCharCode(96, 96, 96);
  const fenced = String(value).split('\n')
    .filter(function (line) { return line.trim().indexOf(fence) !== 0; })
    .join('\n').trim();
  if (fenced.charAt(0) === '{') {
    let parsed = null;
    try { parsed = JSON.parse(fenced); } catch (error) { parsed = null; }
    if (parsed !== null) {
      const fromJson = exact(parsed);
      if (fromJson !== null) return fromJson;
    }
  }
  const leading = /^\s*(wait|kill|rescue)(?![a-z])/i.exec(String(value));
  return leading === null ? null : leading[1].toLowerCase();
}

function guardianWaitMs(verdict, waits, remainingMs) {
  if (verdict !== 'wait' || waits >= GUARDIAN_MAX_WAITS) return 0;
  if (remainingMs === Infinity) return GUARDIAN_WAIT_MS;
  if (!(typeof remainingMs === 'number') || !isFinite(remainingMs) || remainingMs <= 0) return 0;
  return Math.min(GUARDIAN_WAIT_MS, Math.floor(remainingMs));
}

function isChildTimeout(error) {
  return Boolean(error && typeof error === 'object' && typeof error.message === 'string' && error.message.indexOf('CHILD_TIMEOUT:') === 0);
}

function budgetLabel(ms) {
  const safe = typeof ms === 'number' && isFinite(ms) && ms > 0 ? ms : 0;
  if (safe < 60000) return Math.max(1, Math.round(safe / 1000)) + '-second';
  return Math.round(safe / 60000) + '-minute';
}

function childTimeoutFailure(role) {
  const label = budgetLabel(childTimeoutMs);
  return {
    role: role,
    class: 'timeout',
    reason: routeReason(role + ' call exceeded the ' + label + ' child budget and was settled as a timeout; retry with a smaller step'),
    switchModel: false,
    routeHealth: 'timeout',
    setup: false,
    category: 'infrastructure'
  };
}

const CHILD_DEATH_MARKER = 'CHILD_DEATH:';

const CHILD_DEATH_FAMILIES = { timeout: 1, connection: 1, 'server-error': 1, 'rate-limit': 1, 'model-unavailable': 1 };

function childDeathCause(error) {
  const message = safeError(error);
  const at = message.indexOf(CHILD_DEATH_MARKER);
  if (at === -1) return null;
  const rest = message.slice(at + CHILD_DEATH_MARKER.length);
  const cut = rest.indexOf(':');
  const named = (cut === -1 ? rest : rest.slice(0, cut)).trim();
  if (CHILD_DEATH_FAMILIES[named] !== 1) return null;
  return { class: named, cause: cut === -1 ? '' : rest.slice(cut + 1).trim() };
}
const suppliedTasks = args && Array.isArray(args.tasks) ? args.tasks : null;
const switchOn = args && Array.isArray(args.switchOn) ? args.switchOn : [];

const CARRYOVER_MAX_CHARS = 12000;
const carryoverText = (function (value) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (trimmed === '') return '';
  if (trimmed.length <= CARRYOVER_MAX_CHARS) return trimmed;
  let cut = CARRYOVER_MAX_CHARS - 1;
  const code = trimmed.charCodeAt(cut - 1);
  if (code >= 0xd800 && code <= 0xdbff) cut -= 1;
  return trimmed.slice(0, cut) + '…';
})(args && args.carryover);

const INHERITANCE_MAX_CHARS = 8000;
const INHERITANCE_PREFIX = 'INHERITED WORK FROM EARLIER ROUNDS';
const inheritanceText = (function (value) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (trimmed === '') return '';
  if (trimmed.length <= INHERITANCE_MAX_CHARS) return trimmed;
  let cut = INHERITANCE_MAX_CHARS - 1;
  const code = trimmed.charCodeAt(cut - 1);
  if (code >= 0xd800 && code <= 0xdbff) cut -= 1;
  return trimmed.slice(0, cut) + '…';
})(args && args.inheritance);

const CAPTAIN_BRIEF_MAX_CHARS = 2400;
const captainText = (function (value) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (trimmed === '') return '';
  if (trimmed.length <= CAPTAIN_BRIEF_MAX_CHARS) return trimmed;
  let cut = CAPTAIN_BRIEF_MAX_CHARS - 1;
  const code = trimmed.charCodeAt(cut - 1);
  if (code >= 0xd800 && code <= 0xdbff) cut -= 1;
  return trimmed.slice(0, cut) + '…';
})(args && args.captain);

const ROLE_NAMES = ['planner', 'worker', 'verifier', 'supervisor', 'synthesizer'];
const ROUTE_LIMITS = { chainLength: 50, textChars: 120, trail: 256, reasonChars: 200, routeInFlightMax: 64 };

function text(value, max) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  return typeof max === 'number' ? trimmed.slice(0, max) : trimmed;
}

function textList(value, maxItems, maxChars) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (let i = 0; i < value.length && out.length < maxItems; i++) {
    const item = text(value[i], maxChars);
    if (item) out.push(item);
  }
  return out;
}

function objectList(value, mapper, maxItems) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (let i = 0; i < value.length && out.length < maxItems; i++) {
    const mapped = mapper(value[i]);
    if (mapped) out.push(mapped);
  }
  return out;
}

function errorMessage(error) {
  if (error && typeof error === 'object') {
    if (typeof error.message === 'string' && error.message) return error.message;
    if (typeof error.stack === 'string' && error.stack) return error.stack;
  }
  try { return String(error); } catch (_) { return 'unknown error'; }
}

function redactPromptText(value) {
  if (typeof value !== 'string') return value;
  return value
${redactionRulesSource()};
}

function redactPromptValue(value, depth) {
  if (depth > 20) return '[REDACTED: nesting too deep]';
  if (typeof value === 'string') return redactPromptText(value);
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(function (item) { return redactPromptValue(item, depth + 1); });
  const out = {};
  for (const key of Object.keys(value)) out[redactPromptText(key)] = redactPromptValue(value[key], depth + 1);
  return out;
}

function safePromptJson(value) {
  return JSON.stringify(redactPromptValue(value, 0));
}

function safeError(error) {
  return redactPromptText(errorMessage(error));
}

const TASK_LIMITS = {
  objectiveChars: 32000,
  titleChars: 160,
  taskTextChars: 4000,
  criteriaItems: 20,
  criteriaChars: 1000,
  constraintItems: 20,
  constraintChars: 1000,
  writePathItems: 16,
  writePathChars: 300,
  aggregateChars: 48000
};

const WAVE_LIMIT = 8;
const DEPENDS_ON_LIMIT = 16;

function normalizeChain(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  const seen = {};
  for (let index = 0; index < value.length && out.length < ROUTE_LIMITS.chainLength; index++) {
    const entry = value[index];
    if (!entry || typeof entry !== 'object') continue;
    const model = text(entry.model, ROUTE_LIMITS.textChars);
    const provider = text(entry.provider, ROUTE_LIMITS.textChars);
    if (model === '') continue;
    const key = provider + '/' + model;
    if (seen[key]) continue;
    seen[key] = true;
    const route = provider === '' ? { model: model } : { provider: provider, model: model };
    const rawCap = entry.maxInFlight;
    const capIsNumber = typeof rawCap === 'number';
    const capIsText = typeof rawCap === 'string' && rawCap.trim() !== '';
    if (capIsNumber || capIsText) {
      const cap = Number(rawCap);
      if (isFinite(cap)) route.maxInFlight = Math.max(1, Math.min(ROUTE_LIMITS.routeInFlightMax, Math.floor(cap)));
    }
    out.push(route);
  }
  return out;
}

const roleRoutes = (function () {
  const source = args && args.roles && typeof args.roles === 'object' ? args.roles : {};
  const out = {};
  for (let index = 0; index < ROLE_NAMES.length; index++) {
    const role = ROLE_NAMES[index];
    out[role] = normalizeChain(source[role]);
  }
  return out;
})();

const ROUTE_HINT_LIMITS = { busy: 64, labelChars: 120 };
const hintBusyRoutes = (function () {
  const out = {};
  const list = args && Array.isArray(args.busyRoutes) ? args.busyRoutes : [];
  let kept = 0;
  for (let i = 0; i < list.length && kept < ROUTE_HINT_LIMITS.busy; i++) {
    if (typeof list[i] !== 'string') continue;
    const label = list[i].trim().slice(0, ROUTE_HINT_LIMITS.labelChars);
    if (label === '' || out[label]) continue;
    out[label] = true;
    kept += 1;
  }
  return out;
})();

function hintBusyLabel(label) {
  return hintBusyRoutes[label] === true;
}

const synthesisPolicy = args && typeof args.synthesis === 'string' ? args.synthesis : 'deterministic';
const humanSummary = !(args && args.humanSummary === false);
const showDiagnostics = Boolean(args && args.showDiagnostics === true);
const polishAttempted = humanSummary && (synthesisPolicy === 'model' || synthesisPolicy === 'layered') && roleRoutes.synthesizer.length > 0;
const synthesisMode = polishAttempted ? 'model' : 'deterministic';

const SYNTHESIS_DIGEST_CHARS = 6000;
const SYNTHESIS_SUMMARY_CHARS = 2000;
const SYNTHESIS_NARRATIVE_CHARS = 700;
const SYNTHESIS_NARRATIVE_WORDS = 300;
const SUMMARY_MAX_ATTEMPTS = ${SUMMARY_MAX_ATTEMPTS};
const SUMMARY_REVIEW_REASON_CHARS = 300;

const ROUTE_FAILURE_CLASSES = {
  'rate-limit': 1,
  'server-error': 1,
  connection: 1,
  timeout: 1,
  'model-unavailable': 1,
  'format-error': 1,
  'agent-start-failed': 1
};

function routeLabel(route) {
  if (!route) return 'inherit';
  return (route.provider ? route.provider + '/' : '') + route.model;
}

function roleChainLabels(role) {
  const chain = roleRoutes[role];
  const out = [];
  for (let index = 0; index < chain.length; index++) out.push(routeLabel(chain[index]));
  return out;
}

function classifyFailureText(value) {
  const message = String(value || '');
  if (/rate.?limit|too many requests|\b429\b|quota exceeded|resource[_ ]exhausted/i.test(message)) return 'rate-limit';
  if (/\b5\d{2}\b|internal server error|bad gateway|service unavailable|gateway time|overloaded/i.test(message)) return 'server-error';
  if (/ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|socket hang up|network error|fetch failed|connection (reset|refused|closed|dropped)/i.test(message)) return 'connection';
  if (/timed? ?out|timeout|deadline exceeded|aborted/i.test(message)) return 'timeout';
  if (/model .*(not found|not available|does not exist|is unavailable)|unknown model|no adapter|NO_ADAPTER|unsupported model|model_not_found/i.test(message)) return 'model-unavailable';
  if (/\b40[13]\b|unauthorized|forbidden|invalid api key|invalid_api_key|permission denied/i.test(message)) return 'model-unavailable';
  if (/structured[_ ]output|schema (violation|mismatch|mismatched)|invalid (json|output|response)|could not parse|format error|expected ','|expected '}'|expected ':'|expected double-quoted property name|unexpected (end of json|token)/i.test(message)) return 'format-error';
  return 'unknown';
}

function failureCode(error) {
  try {
    if (error && typeof error === 'object' && typeof error.code === 'string') return error.code;
  } catch (_) {  }
  return '';
}

function routeReason(value) {
  return redactPromptText(String(value || '')).slice(0, ROUTE_LIMITS.reasonChars);
}

function failureCategory(failureClass, code) {
  if (failureClass === 'task-failed' || failureClass === 'verification-failed') return 'quality';
  if (failureClass === 'budget-exhausted') return 'configuration';
  if (failureClass === 'agent-start-failed') return 'configuration';
  if (code === 'AGENT_RESULT' || code === 'AGENT_START') return 'infrastructure';
  if (failureClass === 'unknown') return 'unknown';
  return 'infrastructure';
}

function classifyCallFailure(role, error) {
  const code = failureCode(error);
  const message = safeError(error);
  const death = childDeathCause(error);
  if (death !== null) {
    const advances = switchOn.length === 0 ? true : switchOn.indexOf(death.class) !== -1;
    return {
      role: role,
      class: death.class,
      reason: routeReason(role + ' call produced no result: ' + (death.cause === '' ? 'the child run ended abnormally' : death.cause)),
      switchModel: advances,
      routeHealth: routeHealthFamilyOf(death.class, advances),
      setup: false,
      category: 'infrastructure'
    };
  }
  if (code === 'AGENT_CAP') {
    return { role: role, class: 'budget-exhausted', reason: routeReason(message), switchModel: false, routeHealth: '', setup: true, category: 'configuration' };
  }
  if (code === 'UNSUPPORTED_OPTION' || code === 'INVALID_ARGUMENT' || code === 'UNSUPPORTED_SCHEMA' || code === 'SCRIPT_PARSE' || code === 'ITEM_CAP') {
    return { role: role, class: 'unknown', reason: routeReason(message), switchModel: false, routeHealth: '', setup: true, category: 'configuration' };
  }
  if (code === 'AGENT_START') {
    return {
      role: role,
      class: 'agent-start-failed',
      reason: routeReason(message),
      switchModel: switchOn.length === 0 ? true : switchOn.indexOf('agent-start-failed') !== -1,
      routeHealth: '',
      setup: false,
      category: 'infrastructure'
    };
  }
  const failureClass = classifyFailureText(message);
  const advances = switchOn.length === 0 ? true : switchOn.indexOf(failureClass) !== -1;
  return {
    role: role,
    class: failureClass,
    reason: routeReason(message),
    switchModel: advances,
    routeHealth: routeHealthFamilyOf(failureClass, advances),
    setup: false,
    category: failureCategory(failureClass, code)
  };
}

const routeTrail = [];

const ROUTE_HEALTH_LIMITS = { streak: 2, routes: 16 };
const ROUTE_HEALTH_FAMILIES = { timeout: 1, connection: 1, 'server-error': 1, 'rate-limit': 1 };
const routeHealth = {};
const deadRouteOrder = [];
const deadRoutes = {};

function routeHealthFamilyOf(failureClass, switchModel) {
  if (ROUTE_HEALTH_FAMILIES[failureClass] !== 1) return '';
  if (failureClass === 'rate-limit' && switchModel !== true) return '';
  return failureClass;
}

function routeHealthFamily(failure) {
  try {
    if (!failure) return '';
    const declared = failure.routeHealth;
    return ROUTE_HEALTH_FAMILIES[declared] === 1 ? declared : '';
  } catch (_) { return ''; }
}

function refusalDeath(failure) {
  try {
    if (!failure) return false;
    if (failure.setup === true) return false;
    return failure.class === 'model-unavailable';
  } catch (_) { return false; }
}

function judgeLegTransportDeath(failure, role) {
  if (!failure || failure.role !== role) return false;
  if (failure.class === 'format-error' || failure.class === 'verification-failed') return false;
  if (failure.setup === true) return false;
  return routeHealthFamily(failure) !== '' || refusalDeath(failure);
}

function judgeLegDeathWord(failure) {
  return routeHealthFamily(failure) !== '' ? 'a transport death' : 'a refusal';
}

function forgetDeadRoute(label) {
  if (!deadRoutes[label]) return;
  delete deadRoutes[label];
  const at = deadRouteOrder.indexOf(label);
  if (at !== -1) deadRouteOrder.splice(at, 1);
}

function noteRouteFailure(route, failure) {
  try {
    const label = routeLabel(route);
    if (label === 'inherit') return;
    const family = routeHealthFamily(failure);
    if (family === '') return;
    const prior = routeHealth[label];
    const streak = (prior ? prior.streak : 0) + 1;
    routeHealth[label] = { family: family, streak: streak };
    if (streak < ROUTE_HEALTH_LIMITS.streak) {
      forgetDeadRoute(label);
      return;
    }
    if (!deadRoutes[label]) deadRouteOrder.push(label);
    deadRoutes[label] = { family: family, streak: streak };
    while (deadRouteOrder.length > ROUTE_HEALTH_LIMITS.routes) {
      const oldest = deadRouteOrder.shift();
      if (oldest) delete deadRoutes[oldest];
    }
  } catch (_) {  }
}

function noteRouteSuccess(route) {
  try {
    const label = routeLabel(route);
    if (label === 'inherit') return;
    delete routeHealth[label];
    forgetDeadRoute(label);
  } catch (_) {  }
}

function isDeadRoute(route) {
  try {
    const label = routeLabel(route);
    return label !== 'inherit' && deadRoutes[label] !== undefined;
  } catch (_) { return false; }
}

const routeInFlight = {};
const routeWaiters = [];

function routeCapOf(route) {
  if (!route) return Infinity;
  const cap = Number(route.maxInFlight);
  if (!isFinite(cap)) return Infinity;
  return Math.max(1, Math.min(ROUTE_LIMITS.routeInFlightMax, Math.floor(cap)));
}

function notifyRouteWaiters() {
  while (routeWaiters.length > 0) {
    const wake = routeWaiters.shift();
    try { wake(); } catch (_) {  }
  }
}

function nowMs() {
  try { return Date.now(); } catch (_) { return 0; }
}

`;
}
//# sourceMappingURL=routing.js.map