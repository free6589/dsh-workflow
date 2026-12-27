export function guestPlanNorm() {
    return String.raw `function traceRoute(role, chainIndex, route, attempt, outcome, failure, extra, taskId) {
  if (routeTrail.length >= ROUTE_LIMITS.trail) return;
  const entry = { role: role, chainIndex: chainIndex, route: routeLabel(route), attempt: attempt, outcome: outcome };
  if (typeof taskId === 'string' && taskId !== '') entry.taskId = taskId;
  if (failure) {
    entry.failureClass = failure.class;
    entry.reason = failure.reason;
  }
  if (extra) {
    if (extra.skippedBusy && extra.skippedBusy.length > 0) entry.skippedBusy = extra.skippedBusy.slice();
    if (typeof extra.queuedMs === 'number') entry.queuedMs = extra.queuedMs;
  }
  routeTrail.push(entry);
}

async function callRole(role, prompt, options) {
  const chain = roleRoutes[role];
  const total = Math.max(1, chain.length);
  const attempt = options.attempt || 0;
  const taskId = typeof options.taskId === 'string' ? options.taskId : '';
  let lastFailure = null;
  const tried = {};
  let triedCount = 0;
  const avoid = (function () {
    const out = {};
    const list = Array.isArray(options.avoid) ? options.avoid : null;
    if (list === null) return out;
    for (let i = 0; i < list.length; i++) {
      if (typeof list[i] === 'string' && list[i] !== '') out[list[i]] = true;
    }
    return out;
  })();
  function labelAt(index) {
    return routeLabel(index < chain.length ? chain[index] : null);
  }
  function spentLabels() {
    const out = [];
    for (let i = 0; i < total; i++) if (tried[i]) out.push(labelAt(i));
    return out;
  }
  const skipped = [];
  const skippedSet = {};
  let queuedMs = 0;
  let waited = false;
  function markSkipped(route) {
    const label = routeLabel(route);
    if (!skippedSet[label]) { skippedSet[label] = true; skipped.push(label); }
  }
  function overflowExtra() {
    const extra = {};
    if (skipped.length > 0) extra.skippedBusy = skipped.slice();
    if (waited) extra.queuedMs = queuedMs;
    return extra;
  }
  function preferredIndices() {
    const plain = [];
    const busy = [];
    const dead = [];
    for (let i = 0; i < total; i++) {
      if (tried[i]) continue;
      const candidate = i < chain.length ? chain[i] : null;
      if (isDeadRoute(candidate)) dead.push(i);
      else if (candidate && hintBusyLabel(routeLabel(candidate))) busy.push(i);
      else plain.push(i);
    }
    return plain.concat(busy, dead);
  }
  for (const avoided in avoid) {
    for (let i = 0; i < total; i++) {
      if (tried[i] || labelAt(i) !== avoided) continue;
      tried[i] = true;
      triedCount += 1;
    }
  }
  while (triedCount < total) {
    let index = -1;
    const order = preferredIndices();
    for (let k = 0; k < order.length; k++) {
      const i = order[k];
      const candidate = i < chain.length ? chain[i] : null;
      const inFlight = candidate ? (routeInFlight[routeLabel(candidate)] || 0) : 0;
      if (inFlight < routeCapOf(candidate)) { index = i; break; }
      markSkipped(candidate);
    }
    if (index !== -1) {
      const winner = index < chain.length ? chain[index] : null;
      if (winner && !hintBusyLabel(routeLabel(winner))) {
        for (let i = 0; i < index; i++) {
          if (tried[i]) continue;
          const other = i < chain.length ? chain[i] : null;
          if (!other || !hintBusyLabel(routeLabel(other))) continue;
          const inFlight = routeInFlight[routeLabel(other)] || 0;
          if (inFlight < routeCapOf(other)) {
            const label = routeLabel(other) + ' (cross-run hint)';
            if (!skippedSet[label]) { skippedSet[label] = true; skipped.push(label); }
          }
        }
      }
    }
    if (index === -1) {
      const waitStart = nowMs();
      await new Promise(function (resolve) { routeWaiters.push(resolve); });
      queuedMs += Math.max(0, nowMs() - waitStart);
      waited = true;
      continue;
    }
    tried[index] = true;
    triedCount += 1;
    const route = index < chain.length ? chain[index] : null;
    const key = routeLabel(route);
    const capped = route !== null && isFinite(Number(route.maxInFlight));
    if (capped) routeInFlight[key] = (routeInFlight[key] || 0) + 1;
    const call = { label: options.label, phase: options.phase, schema: options.schema };
    if (route) {
      if (route.provider) call.provider = route.provider;
      call.model = route.model;
    }
    let value = null;
    let thrown = null;
    try {
      value = await raceChildCall(agent(prompt, call), { role: role, label: options.label, writesPaths: options.writesPaths });
    } catch (error) {
      thrown = error;
    }
    if (capped) {
      routeInFlight[key] = Math.max(0, (routeInFlight[key] || 0) - 1);
      notifyRouteWaiters();
    }
    if (thrown !== null) {
      const failure = isChildTimeout(thrown) ? childTimeoutFailure(role) : classifyCallFailure(role, thrown);
      traceRoute(role, index, route, attempt, 'failed', failure, overflowExtra(), taskId);
      noteRouteFailure(route, failure);
      lastFailure = failure;
      if (!failure.switchModel) break;
      continue;
    }
    if (value === null || value === undefined) {
      const failure = { role: role, class: 'format-error', reason: role + ' returned no valid structured result (structured output missing or unparsable)', switchModel: true, routeHealth: '', setup: false, category: 'infrastructure' };
      traceRoute(role, index, route, attempt, 'failed', failure, overflowExtra(), taskId);
      noteRouteFailure(route, failure);
      lastFailure = failure;
      continue;
    }
    traceRoute(role, index, route, attempt, 'ok', null, overflowExtra(), taskId);
    noteRouteSuccess(route);
    return { ok: true, value: value, route: route, label: routeLabel(route), failure: null, spent: spentLabels() };
  }
  return {
    ok: false,
    value: null,
    route: null,
    label: 'exhausted',
    spent: spentLabels(),
    failure: lastFailure || { role: role, class: 'unknown', reason: 'no route produced a result', switchModel: false, setup: false, category: 'unknown' }
  };
}

function boundedText(value, max) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length <= max ? trimmed : null;
}

function noteCause(field, cause) {
  if (field !== undefined) taskRejection = field + ' ' + cause;
}

function boundedTextList(value, maxItems, maxChars, field) {
  if (!Array.isArray(value)) {
    noteCause(field, 'is not a list');
    return null;
  }
  if (value.length > maxItems) {
    noteCause(field, 'has more than ' + maxItems + ' items');
    return null;
  }
  const out = [];
  for (let i = 0; i < value.length; i++) {
    if (typeof value[i] !== 'string') {
      noteCause(field, 'item ' + (i + 1) + ' is not a string');
      return null;
    }
    const item = value[i].trim();
    if (item.length > maxChars) {
      noteCause(field, 'item ' + (i + 1) + ' is longer than ' + maxChars + ' characters');
      return null;
    }
    if (item) out.push(item);
  }
  return out;
}

function normalizeWritePath(raw) {
  if (typeof raw !== 'string') return null;
  const text = raw.trim().replace(/\\/g, '/');
  if (text === '') return null;
  const absolute = text.charAt(0) === '/';
  const parts = [];
  const segments = text.split('/');
  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i];
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      if (parts.length > 0) parts.pop();
      continue;
    }
    parts.push(segment.toLowerCase());
  }
  if (parts.length === 0) return absolute ? '/' : '.';
  return (absolute ? '/' : '') + parts.join('/');
}

function writePathOverlap(left, right) {
  if (left === right) return true;
  if (left === '/' || left === '.' || right === '/' || right === '.') return true;
  const leftBase = left.charAt(left.length - 1) === '/' ? left : left + '/';
  const rightBase = right.charAt(right.length - 1) === '/' ? right : right + '/';
  return leftBase.indexOf(rightBase) === 0 || rightBase.indexOf(leftBase) === 0;
}

function writesConflict(left, right) {
  if (left === undefined || right === undefined) return true;
  if (left.length === 0 || right.length === 0) return false;
  for (let i = 0; i < left.length; i++) {
    for (let j = 0; j < right.length; j++) {
      if (writePathOverlap(left[i], right[j])) return true;
    }
  }
  return false;
}

function normalizeWritesPaths(value) {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) return undefined;
  if (value.length > TASK_LIMITS.writePathItems) return undefined;
  const out = [];
  for (let i = 0; i < value.length; i++) {
    if (typeof value[i] !== 'string') return undefined;
    if (value[i].trim().length > TASK_LIMITS.writePathChars) return undefined;
    const normalized = normalizeWritePath(value[i]);
    if (normalized === null) continue;
    if (out.indexOf(normalized) === -1) out.push(normalized);
  }
  return out;
}

function hasDeclaredPaths(tasks) {
  for (let i = 0; i < tasks.length; i++) {
    if (tasks[i].writesPaths !== null) return true;
  }
  return false;
}

function normalizeDependsOn(value, field) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    noteCause(field, 'is not a list');
    return null;
  }
  if (value.length > DEPENDS_ON_LIMIT) {
    noteCause(field, 'has more than ' + DEPENDS_ON_LIMIT + ' entries');
    return null;
  }
  const out = [];
  const seen = {};
  for (let i = 0; i < value.length; i++) {
    if (typeof value[i] !== 'string') {
      noteCause(field, 'item ' + (i + 1) + ' is not a string');
      return null;
    }
    const id = value[i].trim();
    if (id === '') {
      noteCause(field, 'item ' + (i + 1) + ' is empty');
      return null;
    }
    if (id.length > 64) {
      noteCause(field, 'item ' + (i + 1) + ' is longer than 64 characters');
      return null;
    }
    if (seen[id]) continue;
    seen[id] = true;
    out.push(id);
  }
  return out;
}

let taskRejection = '';

function rejectTask(cause) {
  taskRejection = cause;
  return null;
}

function taskText(value, max, field, required) {
  if (typeof value !== 'string') return rejectTask(field + (required ? ' is missing or not a string' : ' is not a string'));
  const trimmed = value.trim();
  if (trimmed.length > max) return rejectTask(field + ' is longer than ' + max + ' characters');
  if (required && trimmed === '') return rejectTask(field + ' is empty');
  return trimmed;
}

function taskRejectionText() {
  return taskRejection === '' ? 'the task shape was not recognized' : taskRejection;
}

function normalizeTask(value, index) {
  taskRejection = '';
  if (!value || typeof value !== 'object' || Array.isArray(value)) return rejectTask('not an object');
  const title = taskText(value.title, TASK_LIMITS.titleChars, 'title', true);
  if (title === null) return null;
  const taskObjective = taskText(value.objective, TASK_LIMITS.taskTextChars, 'objective', true);
  if (taskObjective === null) return null;
  const expectedOutput = taskText(value.expectedOutput, TASK_LIMITS.taskTextChars, 'expectedOutput', true);
  if (expectedOutput === null) return null;
  const context = value.context === undefined ? '' : taskText(value.context, TASK_LIMITS.taskTextChars, 'context', false);
  if (context === null) return null;
  const acceptanceCriteria = boundedTextList(value.acceptanceCriteria, TASK_LIMITS.criteriaItems, TASK_LIMITS.criteriaChars, 'acceptanceCriteria');
  if (acceptanceCriteria === null) return null;
  if (acceptanceCriteria.length === 0) return rejectTask('acceptanceCriteria is empty');
  const constraints = value.constraints === undefined
    ? []
    : boundedTextList(value.constraints, TASK_LIMITS.constraintItems, TASK_LIMITS.constraintChars, 'constraints');
  if (constraints === null) return null;
  if (new Set(acceptanceCriteria).size !== acceptanceCriteria.length) return rejectTask('acceptanceCriteria repeats an entry');
  const writesPaths = normalizeWritesPaths(value.writesPaths);
  const criterionKeys = acceptanceCriteria.map(criterionKey);
  if (new Set(criterionKeys).size !== criterionKeys.length) return rejectTask('acceptanceCriteria repeats an entry after normalization');
  let id = value.id === undefined ? '' : taskText(value.id, 64, 'id', false);
  if (id === null) return null;
  if (!id) id = 'task-' + (index + 1);
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id)) return rejectTask('id has invalid characters');
  const originGoalId = value.originGoalId === undefined ? undefined : taskText(value.originGoalId, 64, 'originGoalId', false);
  if (originGoalId === null) return null;
  const dependsOn = normalizeDependsOn(value.dependsOn, 'dependsOn');
  if (dependsOn === null) return null;
  return {
    id: id,
    title: title,
    objective: taskObjective,
    expectedOutput: expectedOutput,
    acceptanceCriteria: acceptanceCriteria,
    context: context,
    constraints: constraints,
    writesPaths: writesPaths === undefined ? null : writesPaths,
    ...dependsOn.length === 0 ? {} : { dependsOn: dependsOn },
    ...originGoalId === undefined ? {} : { originGoalId: originGoalId }
  };
}

let planRejection = '';

function dependencyCycle(tasks) {
  const byId = {};
  for (let i = 0; i < tasks.length; i++) byId[tasks[i].id] = tasks[i];
  const state = {};
  const stack = [];
  function visit(id) {
    const task = byId[id];
    if (!task) return '';
    if (state[id] === 1) return stack.slice(stack.indexOf(id)).concat([id]).join(' -> ');
    if (state[id] === 2) return '';
    state[id] = 1;
    stack.push(id);
    const deps = task.dependsOn || [];
    for (let i = 0; i < deps.length; i++) {
      const cycle = visit(deps[i]);
      if (cycle !== '') return cycle;
    }
    stack.pop();
    state[id] = 2;
    return '';
  }
  for (let i = 0; i < tasks.length; i++) {
    const cycle = visit(tasks[i].id);
    if (cycle !== '') return cycle;
  }
  return '';
}

function validateDependencyRefs(tasks) {
  const byId = {};
  for (let i = 0; i < tasks.length; i++) byId[tasks[i].id] = tasks[i];
  for (let i = 0; i < tasks.length; i++) {
    const task = tasks[i];
    const deps = task.dependsOn || [];
    for (let d = 0; d < deps.length; d++) {
      if (deps[d] === task.id) return 'task ' + task.id + ' depends on itself';
      if (!byId[deps[d]]) return 'task ' + task.id + ' depends on unknown task ' + deps[d];
    }
  }
  const cycle = dependencyCycle(tasks);
  return cycle === '' ? '' : 'dependency cycle: ' + cycle;
}

function validateWaveOrder(tasks) {
  const byId = {};
  for (let i = 0; i < tasks.length; i++) byId[tasks[i].id] = tasks[i];
  for (let i = 0; i < tasks.length; i++) {
    const task = tasks[i];
    const own = typeof task.wave === 'number' ? task.wave : 0;
    const deps = task.dependsOn || [];
    for (let d = 0; d < deps.length; d++) {
      const dep = byId[deps[d]];
      const other = typeof dep.wave === 'number' ? dep.wave : 0;
      if (other >= own) {
        return 'task ' + task.id + ' (wave ' + (own + 1) + ') depends on ' + dep.id + ' in wave ' + (other + 1) + '; a dependency must point to an earlier wave';
      }
    }
  }
  return '';
}

function levelWaves(tasks) {
  const byId = {};
  for (let i = 0; i < tasks.length; i++) byId[tasks[i].id] = tasks[i];
  const level = {};
  function levelOf(id, seen) {
    if (typeof level[id] === 'number') return level[id];
    if (seen[id]) return 0;
    seen[id] = true;
    const task = byId[id];
    let deepest = 0;
    const deps = task && task.dependsOn ? task.dependsOn : [];
    for (let d = 0; d < deps.length; d++) deepest = Math.max(deepest, levelOf(deps[d], seen) + 1);
    level[id] = deepest;
    return deepest;
  }
  for (let i = 0; i < tasks.length; i++) tasks[i].wave = levelOf(tasks[i].id, {});
  return tasks;
}

function wavesOf(tasks) {
  const out = [];
  for (let i = 0; i < tasks.length; i++) {
    const wave = typeof tasks[i].wave === 'number' ? tasks[i].wave : 0;
    while (out.length <= wave) out.push([]);
    out[wave].push(tasks[i].id);
  }
  return out;
}

function normalizePlan(raw, source) {
  planRejection = '';
  taskRejection = '';
  if (!raw || typeof raw !== 'object') {
    planRejection = 'plan is not an object';
    return null;
  }
  const onFailure = raw.onFailure === 'stop' ? 'stop' : 'continue';
  const rawWaves = Array.isArray(raw.waves) ? raw.waves : null;
  const rawTasks = Array.isArray(raw.tasks) ? raw.tasks : null;
  if (rawWaves !== null) {
    if (rawWaves.length === 0 || rawWaves.length > WAVE_LIMIT) {
      planRejection = 'plan declares ' + rawWaves.length + ' waves; the limit is ' + WAVE_LIMIT;
      return null;
    }
    const tasks = [];
    const ids = new Set();
    for (let w = 0; w < rawWaves.length; w++) {
      const group = rawWaves[w];
      if (!Array.isArray(group) || group.length === 0) {
        planRejection = 'wave ' + (w + 1) + ' is not a non-empty task list';
        return null;
      }
      for (let i = 0; i < group.length; i++) {
        if (tasks.length >= maxTasks) {
          planRejection = 'plan declares more than ' + maxTasks + ' tasks';
          return null;
        }
        const task = normalizeTask(group[i], tasks.length);
        if (!task) {
          planRejection = 'wave ' + (w + 1) + ' task ' + (i + 1) + ': ' + taskRejectionText();
          return null;
        }
        if (ids.has(task.id)) {
          planRejection = 'duplicate task id ' + task.id;
          return null;
        }
        ids.add(task.id);
        task.wave = w;
        tasks.push(task);
      }
    }
    const refProblem = validateDependencyRefs(tasks);
    if (refProblem !== '') { planRejection = refProblem; return null; }
    const orderProblem = validateWaveOrder(tasks);
    if (orderProblem !== '') { planRejection = orderProblem; return null; }
    if (JSON.stringify(tasks).length > TASK_LIMITS.aggregateChars) {
      planRejection = 'plan is over the aggregate size limit';
      return null;
    }
    return { source: source, tasks: tasks, waves: wavesOf(tasks), onFailure: onFailure };
  }
  if (!rawTasks || rawTasks.length === 0 || rawTasks.length > maxTasks) {
    planRejection = 'plan must declare 1-' + maxTasks + ' tasks';
    return null;
  }
  const tasks = [];
  const ids = new Set();
  for (let i = 0; i < rawTasks.length; i++) {
    const task = normalizeTask(rawTasks[i], i);
    if (!task) {
      planRejection = 'task ' + (i + 1) + ': ' + taskRejectionText();
      return null;
    }
    if (ids.has(task.id)) {
      planRejection = 'duplicate task id ' + task.id;
      return null;
    }
    ids.add(task.id);
    tasks.push(task);
  }
  const refProblem = validateDependencyRefs(tasks);
  if (refProblem !== '') { planRejection = refProblem; return null; }
  levelWaves(tasks);
  tasks.sort(function (left, right) { return (left.wave || 0) - (right.wave || 0); });
  const orderProblem = validateWaveOrder(tasks);
  if (orderProblem !== '') { planRejection = orderProblem; return null; }
  const waveCount = wavesOf(tasks).length;
  if (waveCount > WAVE_LIMIT) {
    planRejection = 'plan needs ' + waveCount + ' dependency levels; the limit is ' + WAVE_LIMIT;
    return null;
  }
  if (JSON.stringify(tasks).length > TASK_LIMITS.aggregateChars) {
    planRejection = 'plan is over the aggregate size limit';
    return null;
  }
  return { source: source, tasks: tasks, waves: wavesOf(tasks), onFailure: onFailure };
}

function fallbackGoalId(value) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return 'goal-' + (hash >>> 0).toString(36) + '-' + value.length;
}

`;
}
//# sourceMappingURL=plan-norm.js.map