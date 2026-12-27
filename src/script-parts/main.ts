import { TASK_LIMITS } from '../input.js'
import { HARD_LIMITS, FIXED_HUMAN_SUMMARY, FIXED_SHOW_DIAGNOSTICS, FIXED_SWITCH_ON, FIXED_SWITCH_ON_WITHOUT_RATE_LIMIT } from '../config.js'
import { CARRYOVER_LIMITS, INHERITANCE_LIMITS } from '../carryover.js'
import { GUARDIAN_MAX_WAITS } from '../timeout.js'
import { shardCountFor } from '../shards.js'
import { REPLAN_LIMITS } from '../replan.js'
import { STEERING_TOOL_NAME } from '../steering.js'
import { CAPTAIN_MEMORY_LIMITS } from '../captain-memory.js'
import { phaseLabel, resolveTaskTitleLanguage, runTitle } from '../naming.js'
import type { NamingLanguage } from '../naming.js'
import type { FailureClass, ModelRoute, NormalizedTask, ResolvedConfig, RoleName, SynthesisPolicy, VerificationLevel } from '../types.js'
import { SUMMARY_MAX_ATTEMPTS, PLANNER_LEG_CALLS } from './params.js'
import { guestParams } from './params.js'
import { guestRouting } from './routing.js'
import { guestPlanNorm } from './plan-norm.js'
import { guestPrompts } from './prompts.js'
import { guestSchemas } from './schemas.js'
import { guestSynthesize } from './synthesize.js'
import { guestWaves } from './waves.js'
import { guestReplan } from './replan.js'

export function guestMain(): string {
  return String.raw`async function runWave(tasks, positions, limit, upstreamById) {
  const entries = [];
  for (let i = 0; i < tasks.length; i++) {
    entries.push({
      task: tasks[i],
      index: typeof positions[tasks[i].id] === 'number' ? positions[tasks[i].id] : i,
      writesPaths: tasks[i].writesPaths,
      upstream: upstreamById && typeof upstreamById[tasks[i].id] === 'string' ? upstreamById[tasks[i].id] : '',
      slot: i
    });
  }
  const states = entries.map(createTaskState);
  const results = new Array(entries.length);
  let active = states;
  const isolated = hasDeclaredPaths(tasks);
  for (let attempt = 1; attempt <= maxRetries + 1 && active.length > 0; attempt++) {
    for (let i = 0; i < active.length; i++) beginTaskAttempt(active[i], attempt);
    if (isolated) await mapLimitIsolated(active, limit, runTaskWorkerSafely);
    else await mapLimit(active, limit, runTaskWorkerSafely);
    await mapLimit(active, limit, runTaskVerifierSafely);
    await mapLimit(active, limit, runTaskSupervisorSafely);
    const retry = [];
    for (let i = 0; i < active.length; i++) {
      const state = active[i];
      const result = finishTaskAttempt(state);
      if (result) results[state.slot] = result;
      else retry.push(state);
    }
    active = retry;
  }
  return results;
}

function planWaveTasks(planTasks, waves) {
  if (!Array.isArray(waves) || waves.length === 0) return [planTasks.slice()];
  const byId = {};
  for (let i = 0; i < planTasks.length; i++) byId[planTasks[i].id] = planTasks[i];
  const out = [];
  for (let w = 0; w < waves.length; w++) {
    const list = [];
    const ids = Array.isArray(waves[w]) ? waves[w] : [];
    for (let i = 0; i < ids.length; i++) {
      const task = byId[ids[i]];
      if (task) list.push(task);
    }
    if (list.length > 0) out.push(list);
  }
  return out.length === 0 ? [planTasks.slice()] : out;
}

async function runWaves(waves, positions, limit, stopOnFailure) {
  const settled = {};
  let current = waves;
  let version = 1;
  const replans = [];
  let nextDecisionVersion = version + 1;
  let decisionCount = 0;
  let nextPosition = 0;
  for (const known in positions) {
    if (typeof positions[known] === 'number' && positions[known] + 1 > nextPosition) nextPosition = positions[known] + 1;
  }
  for (let w = 0; w < current.length; w++) {
    const wave = current[w];
    const runnable = [];
    const upstreamById = {};
    for (let i = 0; i < wave.length; i++) {
      const task = wave[i];
      const deps = task.dependsOn || [];
      const unverified = [];
      for (let d = 0; d < deps.length; d++) {
        const upstream = settled[deps[d]];
        if (!upstream || upstream.status !== 'verified') unverified.push(deps[d]);
      }
      if (unverified.length > 0) {
        settled[task.id] = blockedResult(task, unverified);
        log('task ' + task.id + ' blocked by ' + unverified.join(', '));
        continue;
      }
      const digest = upstreamDigest(upstreamSourcesOf(task, settled), deps, UPSTREAM_LIMITS);
      if (digest.missing.length > 0) {
        settled[task.id] = contractFailure(task, digest.missing);
        log('task ' + task.id + ' failed: no upstream evidence from ' + digest.missing.join(', '));
        continue;
      }
      upstreamById[task.id] = digest.text;
      runnable.push(task);
    }
    if (runnable.length > 0) {
      const waveResults = await runWave(runnable, positions, limit, upstreamById);
      for (let i = 0; i < waveResults.length; i++) {
        const result = waveResults[i];
        if (result && result.task) settled[result.task.id] = result;
      }
    }
    if (stopOnFailure) {
      const failedIds = [];
      for (let i = 0; i < wave.length; i++) {
        const row = settled[wave[i].id];
        if (row && row.status !== 'verified') failedIds.push(wave[i].id);
      }
      if (failedIds.length > 0 && w + 1 < current.length) {
        for (let r = w + 1; r < current.length; r++) {
          for (let t = 0; t < current[r].length; t++) {
            settled[current[r][t].id] = captainStopResult(current[r][t], failedIds);
          }
        }
        log('captain stop after wave ' + (w + 1) + ': ' + failedIds.join(', ') + ' did not verify; ' + (current.length - w - 1) + ' wave(s) not dispatched');
        break;
      }
    }
    if (w + 1 < current.length && replanChannel !== null) {
      const remaining = current.slice(w + 1);
      const outcome = await requestReplan(w, remaining, settled, version);
      if (outcome !== null) {
        if (outcome.ok) {
          current = current.slice(0, w + 1).concat(outcome.waves);
          version = outcome.version;
          nextDecisionVersion = Math.max(nextDecisionVersion, version + 1);
          for (let a = 0; a < outcome.addedTaskIds.length; a++) {
            const id = outcome.addedTaskIds[a];
            if (typeof positions[id] !== 'number') {
              positions[id] = nextPosition;
              nextPosition += 1;
            }
          }
          replans.push({
            version: version,
            wave: w + 1,
            decision: 'applied',
            reason: outcome.decisions.join('; '),
            addedTaskIds: outcome.addedTaskIds,
            updatedTaskIds: outcome.updatedTaskIds,
            removedTaskIds: outcome.removedTaskIds,
            reordered: outcome.reordered
          });
          log('replan v' + version + ' applied at wave ' + (w + 1) + ' boundary: ' + outcome.decisions.join('; '));
        } else {
          decisionCount += 1;
          const decisionVersion = nextDecisionVersion;
          nextDecisionVersion += 1;
          const decided = outcome.none ? 'no plan change' : 'rejected: ' + outcome.reason;
          replans.push({
            version: decisionVersion,
            wave: w + 1,
            decision: outcome.none ? 'none' : 'rejected',
            reason: ('attempt ' + decisionCount + ' at plan v' + version + ': '
              + (outcome.reason || (outcome.none ? 'no plan change' : 'refused'))).slice(0, 240),
            addedTaskIds: [],
            updatedTaskIds: [],
            removedTaskIds: [],
            reordered: false
          });
          log('replan at wave ' + (w + 1) + ' boundary: ' + decided);
        }
      }
    }
  }
  const ordered = [];
  for (let w = 0; w < current.length; w++) {
    for (let t = 0; t < current[w].length; t++) {
      const result = settled[current[w][t].id];
      if (result) ordered.push(result);
    }
  }
  return { results: ordered, waves: current, version: version, replans: replans };
}

function createTaskState(entry) {
  const task = entry.task;
  const index = typeof entry.index === 'number' && entry.index >= 0 ? entry.index : 0;
  return {
    task: task,
    taskPosition: index + 1,
    upstreamText: entry.upstream,
    writesPaths: entry.writesPaths,
    slot: entry.slot,
    attempts: [],
    maxAttempts: maxRetries + 1,
    attempt: 0,
    lastError: '',
    lastFailure: null,
    previous: null
  };
}

function beginTaskAttempt(state, attempt) {
  state.attempt = attempt;
  state.execution = null;
  state.verification = null;
  state.executionError = '';
  state.verifyError = '';
  state.attemptRoute = '';
  state.attemptFailure = null;
  state.workerResubmitted = false;
  state.judgeRetried = false;
}

async function runTaskWorker(state) {
  const task = state.task;
  const attempt = state.attempt;
  const taskPosition = state.taskPosition;
  try {
    const worker = await callRole('worker', workerPrompt(task, attempt, state.previous, state.upstreamText), {
      schema: EXECUTION_SCHEMA,
      label: memberLabel('worker', attempt),
      phase: taskGroupTitle(taskPosition, task.title),
      attempt: attempt,
      writesPaths: task.writesPaths,
      taskId: task.id
    });
    if (worker.ok) {
      state.attemptRoute = worker.label;
      state.execution = normalizeExecution(worker.value);
      if (!state.execution) {
        state.executionError = 'worker returned no valid structured result';
        state.attemptFailure = { role: 'worker', class: 'format-error', reason: state.executionError, switchModel: false, setup: false, category: 'infrastructure' };
      }
    } else {
      state.attemptFailure = worker.failure;
      state.executionError = 'worker failed on every route: [' + worker.failure.class + '] ' + worker.failure.reason;
    }
  } catch (error) {
    state.executionError = 'worker failed: ' + safeError(error);
    state.attemptFailure = classifyCallFailure('worker', error);
  }
  if (!state.execution && state.attemptFailure && state.attemptFailure.class === 'format-error' && !state.attemptFailure.setup) {
    try {
      const resubmit = await callRole('worker', resubmitPrompt(task, attempt, state.previous, state.upstreamText), {
        schema: EXECUTION_SCHEMA,
        label: memberLabel('worker', attempt),
        phase: taskGroupTitle(taskPosition, task.title),
        attempt: attempt,
        writesPaths: task.writesPaths,
        taskId: task.id
      });
      if (resubmit.ok) {
        const resubmittedExecution = normalizeExecution(resubmit.value);
        if (resubmittedExecution) {
          state.execution = resubmittedExecution;
          state.workerResubmitted = true;
          if (state.attemptRoute === '') state.attemptRoute = resubmit.label;
          state.attemptFailure = null;
          state.executionError = '';
          log('task ' + task.id + ' attempt ' + attempt + ' resubmitted structured result');
        }
      }
    } catch (error) {
    }
  }
}
async function runTaskVerifier(state) {
  const task = state.task;
  const attempt = state.attempt;
  const taskPosition = state.taskPosition;
  const execution = state.execution;
  if (!execution) {
    state.verifyError = 'verification skipped: no execution result';
    return;
  }
  try {
    const verifier = await callRole('verifier', verifierPrompt(task, execution, attempt), {
      schema: VERIFICATION_SCHEMA,
      label: memberLabel('verifier', attempt),
      phase: taskGroupTitle(taskPosition, task.title),
      attempt: attempt,
      writesPaths: task.writesPaths,
      taskId: task.id
    });
    if (verifier.ok) {
      if (state.attemptRoute === '') state.attemptRoute = verifier.label;
      state.verification = normalizeVerification(verifier.value);
      if (!state.verification) {
        state.verifyError = 'verifier returned no valid structured result';
        state.attemptFailure = { role: 'verifier', class: 'format-error', reason: state.verifyError, switchModel: false, setup: false, category: 'infrastructure' };
      } else {
        const failed = verificationFailure(task, execution, state.verification, 'verifier');
        if (failed) {
          state.verifyError = failed.reason;
          state.attemptFailure = failed;
        }
      }
    } else {
      state.attemptFailure = verifier.failure;
      state.verifyError = 'verifier failed on every route: [' + verifier.failure.class + '] ' + verifier.failure.reason;
    }
  } catch (error) {
    state.verifyError = 'verifier failed: ' + safeError(error);
    state.attemptFailure = classifyCallFailure('verifier', error);
  }
  if (!state.verification && judgeLegTransportDeath(state.attemptFailure, 'verifier')) {
    state.judgeRetried = true;
    log('task ' + task.id + ' attempt ' + attempt + ' verifier re-fired after ' + judgeLegDeathWord(state.attemptFailure));
    try {
      const refire = await callRole('verifier', verifierResubmitPrompt(task, execution, attempt, true), {
        schema: VERIFICATION_SCHEMA,
        label: memberLabel('verifier', attempt),
        phase: taskGroupTitle(taskPosition, task.title),
        attempt: attempt,
        writesPaths: task.writesPaths,
        taskId: task.id
      });
      if (refire.ok) {
        const refiredVerification = normalizeVerification(refire.value);
        if (refiredVerification) {
          state.verification = refiredVerification;
          if (state.attemptRoute === '') state.attemptRoute = refire.label;
          state.attemptFailure = null;
          state.verifyError = '';
          const failed = verificationFailure(task, execution, state.verification, 'verifier');
          if (failed) {
            state.verifyError = failed.reason;
            state.attemptFailure = failed;
          }
        } else {
          state.verifyError = 'verifier returned no valid structured result';
          state.attemptFailure = { role: 'verifier', class: 'format-error', reason: state.verifyError, switchModel: false, setup: false, category: 'infrastructure' };
        }
      }
    } catch (error) {
    }
  }
  if (!state.verification && state.attemptFailure && state.attemptFailure.role === 'verifier' && state.attemptFailure.class === 'format-error' && !state.attemptFailure.setup) {
    try {
      const resubmit = await callRole('verifier', verifierResubmitPrompt(task, execution, attempt), {
        schema: VERIFICATION_SCHEMA,
        label: memberLabel('verifier', attempt),
        phase: taskGroupTitle(taskPosition, task.title),
        attempt: attempt,
        writesPaths: task.writesPaths,
        taskId: task.id
      });
      if (resubmit.ok) {
        const resubmittedVerification = normalizeVerification(resubmit.value);
        if (resubmittedVerification) {
          state.verification = resubmittedVerification;
          if (state.attemptRoute === '') state.attemptRoute = resubmit.label;
          state.attemptFailure = null;
          state.verifyError = '';
          log('task ' + task.id + ' attempt ' + attempt + ' verifier resubmitted structured result');
          const failed = verificationFailure(task, execution, state.verification, 'verifier');
          if (failed) {
            state.verifyError = failed.reason;
            state.attemptFailure = failed;
          }
        }
      }
    } catch (error) {
    }
  }
}
async function runTaskSupervisor(state) {
  const task = state.task;
  const attempt = state.attempt;
  const taskPosition = state.taskPosition;
  const execution = state.execution;
  const verification = state.verification;
  if (!execution || !verification || state.verifyError !== '' || roleRoutes.supervisor.length === 0) return;
  try {
    const supervision = await callRole('supervisor', supervisorPrompt(task, execution, verification, attempt), {
      schema: VERIFICATION_SCHEMA,
      label: memberLabel('supervisor'),
      phase: taskGroupTitle(taskPosition, task.title),
      attempt: attempt,
      writesPaths: task.writesPaths,
      taskId: task.id
    });
    if (supervision.ok) {
      const supervised = normalizeVerification(supervision.value);
      if (!supervised) {
        state.verifyError = 'supervisor returned no valid structured result';
        state.attemptFailure = { role: 'supervisor', class: 'format-error', reason: state.verifyError, switchModel: false, setup: false, category: 'infrastructure' };
      } else {
        const failed = verificationFailure(task, execution, supervised, 'supervisor');
        if (failed) {
          state.verifyError = failed.reason;
          state.attemptFailure = failed;
        }
      }
    } else {
      state.attemptFailure = supervision.failure;
      state.verifyError = 'supervisor failed on every route: [' + supervision.failure.class + '] ' + supervision.failure.reason;
    }
  } catch (error) {
    state.verifyError = 'supervisor failed: ' + safeError(error);
    state.attemptFailure = classifyCallFailure('supervisor', error);
  }
  if (judgeLegTransportDeath(state.attemptFailure, 'supervisor')) {
    state.judgeRetried = true;
    log('task ' + task.id + ' attempt ' + attempt + ' supervisor re-fired after ' + judgeLegDeathWord(state.attemptFailure));
    try {
      const refire = await callRole('supervisor', supervisorResubmitPrompt(task, execution, verification, attempt, true), {
        schema: VERIFICATION_SCHEMA,
        label: memberLabel('supervisor'),
        phase: taskGroupTitle(taskPosition, task.title),
        attempt: attempt,
        writesPaths: task.writesPaths,
        taskId: task.id
      });
      if (refire.ok) {
        const refiredSupervision = normalizeVerification(refire.value);
        if (refiredSupervision) {
          if (state.attemptRoute === '') state.attemptRoute = refire.label;
          state.attemptFailure = null;
          state.verifyError = '';
          const failed = verificationFailure(task, execution, refiredSupervision, 'supervisor');
          if (failed) {
            state.verifyError = failed.reason;
            state.attemptFailure = failed;
          }
        } else {
          state.verifyError = 'supervisor returned no valid structured result';
          state.attemptFailure = { role: 'supervisor', class: 'format-error', reason: state.verifyError, switchModel: false, setup: false, category: 'infrastructure' };
        }
      }
    } catch (error) {
    }
  }
  if (state.attemptFailure && state.attemptFailure.role === 'supervisor' && state.attemptFailure.class === 'format-error' && !state.attemptFailure.setup) {
    try {
      const resubmit = await callRole('supervisor', supervisorResubmitPrompt(task, execution, verification, attempt), {
        schema: VERIFICATION_SCHEMA,
        label: memberLabel('supervisor'),
        phase: taskGroupTitle(taskPosition, task.title),
        attempt: attempt,
        writesPaths: task.writesPaths,
        taskId: task.id
      });
      if (resubmit.ok) {
        const resubmitted = normalizeVerification(resubmit.value);
        if (resubmitted) {
          if (state.attemptRoute === '') state.attemptRoute = resubmit.label;
          state.attemptFailure = null;
          state.verifyError = '';
          log('task ' + task.id + ' attempt ' + attempt + ' supervisor resubmitted structured result');
          const failed = verificationFailure(task, execution, resubmitted, 'supervisor');
          if (failed) {
            state.verifyError = failed.reason;
            state.attemptFailure = failed;
          }
        }
      }
    } catch (error) {
    }
  }
}

async function runTaskWorkerSafely(state) {
  try {
    await runTaskWorker(state);
  } catch (error) {
    state.executionError = 'worker failed: ' + safeError(error);
    state.attemptFailure = classifyCallFailure('worker', error);
  }
}

async function runTaskVerifierSafely(state) {
  try {
    await runTaskVerifier(state);
  } catch (error) {
    state.verifyError = 'verifier failed: ' + safeError(error);
    state.attemptFailure = classifyCallFailure('verifier', error);
  }
}

async function runTaskSupervisorSafely(state) {
  try {
    await runTaskSupervisor(state);
  } catch (error) {
    state.verifyError = 'supervisor failed: ' + safeError(error);
    state.attemptFailure = classifyCallFailure('supervisor', error);
  }
}

function finishTaskAttempt(state) {
  const task = state.task;
  const attempt = state.attempt;
  const passed = Boolean(state.verification) && state.verifyError === '';
  const attemptRecord = {
    attempt: attempt,
    execution: state.execution,
    verification: state.verification,
    passed: passed
  };
  if (state.attemptRoute !== '') attemptRecord.route = state.attemptRoute;
  if (state.workerResubmitted) attemptRecord.resubmitted = true;
  if (state.judgeRetried) attemptRecord.judgeRetried = true;
  if (state.attemptFailure) {
    attemptRecord.failure = { class: state.attemptFailure.class, reason: routeReason(state.attemptFailure.reason), category: state.attemptFailure.category };
    state.lastFailure = attemptRecord.failure;
  }
  attemptRecord.error = state.executionError || state.verifyError || '';
  state.attempts.push(attemptRecord);
  if (passed) {
    log('task ' + task.id + ' verified on attempt ' + attempt);
    return { task: task, status: 'verified', attempts: state.attempts, error: '' };
  }
  state.lastError = redactPromptText(state.executionError || state.verifyError || 'verification failed');
  state.previous = { execution: state.execution, verification: state.verification, error: state.lastError };
  if (state.attemptFailure && state.attemptFailure.setup) {
    log('task ' + task.id + ' stopped after a setup fault: ' + state.attemptFailure.class);
    return { task: task, status: 'failed', attempts: state.attempts, error: state.lastError, failure: state.lastFailure };
  }
  if (attempt < state.maxAttempts) {
    log('task ' + task.id + ' attempt ' + attempt + ' failed; retrying');
    return null;
  }
  return { task: task, status: 'failed', attempts: state.attempts, error: state.lastError, failure: state.lastFailure };
}

phase(phaseLabel('plan'));
let plan = null;
let planFailure = null;
let planError = '';
if (suppliedTasks && suppliedTasks.length > 0) {
  plan = normalizePlan({ tasks: suppliedTasks }, 'caller');
  if (!plan) planError = 'caller tasks were invalid after host validation' + (planRejection === '' ? '' : ': ' + planRejection);
} else {
  const plannerCall = function (prompt, avoid) {
    return callRole('planner', prompt, {
      schema: PLAN_SCHEMA,
      label: plannerCallLabel(1),
      phase: phaseLabel('plan'),
      attempt: 0,
      avoid: avoid
    });
  };
  const plannerSpent = [];
  const askPlanner = async function (prompt, avoid) {
    let planned = null;
    try {
      planned = await plannerCall(prompt, avoid);
    } catch (error) {
      planFailure = classifyCallFailure('planner', error);
      planError = 'planner failed: ' + errorMessage(error);
      return '';
    }
    if (Array.isArray(planned.spent)) {
      for (let i = 0; i < planned.spent.length; i++) {
        if (plannerSpent.indexOf(planned.spent[i]) === -1) plannerSpent.push(planned.spent[i]);
      }
    }
    if (!planned.ok) {
      planFailure = planned.failure;
      planError = 'planner failed on every route: [' + planned.failure.class + '/' + planned.failure.category + '] ' + planned.failure.reason;
      return planned.failure.class === 'format-error' && planned.failure.setup !== true ? 'the last planner call returned no structured result' : '';
    }
    const normalized = normalizePlan(planned.value, 'planner');
    if (normalized) {
      plan = normalized;
      planFailure = null;
      planError = '';
      return '';
    }
    planFailure = null;
    planError = 'planner returned no valid plan' + (planRejection === '' ? '' : ': ' + planRejection);
    return planRejection === '' ? 'the plan did not pass the shape gate' : planRejection;
  };
  let planFormGap = await askPlanner(planPrompt(''), null);
  if (!plan && planFormGap !== '') {
    log('planner returned no usable plan (' + planFormGap + '); resubmitting in the same call');
    planFormGap = await askPlanner(planPrompt(planFormGap), null);
    if (plan) log('planner resubmitted a valid plan in the same call');
  }
  const planDeath = planFailure ? routeHealthFamily(planFailure) : '';
  if (!plan && planDeath !== '') {
    const chainLabels = roleChainLabels('planner');
    const remaining = [];
    for (let i = 0; i < chainLabels.length; i++) {
      if (plannerSpent.indexOf(chainLabels[i]) === -1) remaining.push(chainLabels[i]);
    }
    const switchable = planFailure.switchModel === true || planDeath === 'timeout';
    if (remaining.length > 0 && switchable) {
      log('planner died in transport (' + planDeath + '); re-firing the plan on a route this call has not paid');
      await askPlanner(planPrompt(''), plannerSpent.slice());
      if (plan) log('planner recovered on another route in the same call');
    } else if (remaining.length === 0 && switchable && planDeath !== 'timeout') {
      log('planner died in transport (' + planDeath + '); re-firing the plan once on the same route');
      await askPlanner(planPrompt(''), null);
      if (plan) log('planner recovered on the same route in the same call');
    }
  } else if (!plan && refusalDeath(planFailure)) {
    const repeatAvoid = plannerSpent.length > 1 ? plannerSpent.slice(0, plannerSpent.length - 1) : null;
    log('planner call was refused (' + planFailure.class + '); re-firing the plan once on the same route');
    await askPlanner(planPrompt(''), repeatAvoid);
    if (plan) log('planner recovered on the same route in the same call');
  }
}
if (!plan) {
  plan = fallbackPlan(planError || 'planner returned no valid plan');
  if (planFailure) plan.failure = { class: planFailure.class, reason: routeReason(planFailure.reason), category: planFailure.category };
}
if (!(suppliedTasks && suppliedTasks.length > 0) && plan.tasks.length > 0) {
  const announcedTasks = [];
  for (let i = 0; i < plan.tasks.length; i++) {
    announcedTasks.push({ id: plan.tasks[i].id, phase: taskGroupTitle(i + 1, plan.tasks[i].title) });
  }
  log('__plan_announce__' + JSON.stringify(announcedTasks));
}

phase(phaseLabel('execute'));
let results;
try {
  const positions = {};
  for (let i = 0; i < plan.tasks.length; i++) positions[plan.tasks[i].id] = i;
  const waveTasks = planWaveTasks(plan.tasks, plan.waves);
  const executed = await runWaves(waveTasks, positions, effectiveMaxConcurrency, plan.onFailure === 'stop');
  results = executed.results;
  plan.version = executed.version;
  plan.replans = executed.replans;
  const finalTasks = [];
  const finalWaves = [];
  for (let w = 0; w < executed.waves.length; w++) {
    const ids = [];
    for (let t = 0; t < executed.waves[w].length; t++) {
      finalTasks.push(executed.waves[w][t]);
      ids.push(executed.waves[w][t].id);
    }
    finalWaves.push(ids);
  }
  plan.tasks = finalTasks;
  plan.waves = finalWaves;
} catch (error) {
  const failure = classifyCallFailure('worker', error);
  results = plan.tasks.map(function (task) {
    const text = redactPromptText('task runner crashed: [' + failure.class + '/' + failure.category + '] ' + failure.reason);
    return {
      task: task,
      status: 'failed',
      attempts: [{ attempt: 1, execution: null, verification: null, passed: false, failure: { class: failure.class, reason: failure.reason, category: failure.category }, error: text }],
      error: text,
      failure: failure
    };
  });
}

phase(phaseLabel('synthesize'));
const confirmed = [];
const incomplete = [];
const errors = [];
const uncertainties = [];
for (let i = 0; i < results.length; i++) {
  const result = results[i];
  const task = result.task;
  if (result.status === 'verified' && result.attempts.length > 0) {
    const last = result.attempts[result.attempts.length - 1];
    if (last && last.verification) {
      let structural = 0;
      for (let c = 0; c < task.acceptanceCriteria.length; c++) {
        const criterion = task.acceptanceCriteria[c];
        const matches = matchesCriterion(last.verification, criterion);
        if (matches.length === 1 && matches[0].met && matches[0].evidence) {
          if (matches[0].evidence.indexOf('[structural] ') === 0) structural += 1;
          confirmed.push({ taskId: task.id, criterion: criterion, evidence: matches[0].evidence });
        }
      }
      if (structural > 0) {
        uncertainties.push({ taskId: task.id, text: 'structural tier: ' + structural + ' criterion/criteria accepted on a passing command each rather than per-criterion evidence' });
      }
      if (last.verification.confidence === 'low') {
        uncertainties.push({ taskId: task.id, text: 'verifier reported low confidence' });
      }
      for (let u = 0; u < last.verification.issues.length; u++) {
        uncertainties.push({ taskId: task.id, text: 'verifier note: ' + last.verification.issues[u] });
      }
      if (last.execution && last.execution.uncertainties) {
        for (let u = 0; u < last.execution.uncertainties.length; u++) {
          uncertainties.push({ taskId: task.id, text: last.execution.uncertainties[u] });
        }
      }
    }
  } else if (result.status === 'blocked') {
    const blockedReason = result.error || 'blocked by an upstream task that did not verify';
    incomplete.push({ taskId: task.id, reason: blockedReason });
    errors.push({ phase: 'Blocked', message: task.id + ': ' + blockedReason });
  } else {
    const taskCategory = result.failure ? result.failure.category : 'unknown';
    incomplete.push({ taskId: task.id, reason: result.error || result.task.expectedOutput, category: taskCategory });
    errors.push({ phase: 'Execute', message: task.id + ': ' + (result.error || 'task failed'), category: taskCategory });
    for (let a = 0; a < result.attempts.length; a++) {
      const attempt = result.attempts[a];
      if (attempt.error) {
        errors.push({
          phase: 'Attempt ' + attempt.attempt,
          message: task.id + ': ' + attempt.error,
          category: attempt.failure ? attempt.failure.category : 'unknown'
        });
      }
      if (attempt.execution && attempt.execution.uncertainties) {
        for (let u = 0; u < attempt.execution.uncertainties.length; u++) {
          uncertainties.push({ taskId: task.id, text: attempt.execution.uncertainties[u] });
        }
      }
    }
  }
}
if (plan.error) errors.push({ phase: 'Plan', message: plan.error, category: plan.failure ? plan.failure.category : 'unknown' });
const verifiedCount = results.filter(function (item) { return item.status === 'verified'; }).length;
const planningFallback = plan.source === 'fallback';
let status = 'failed';
if (verifiedCount === results.length && results.length > 0 && !planningFallback) status = 'completed';
else if (verifiedCount > 0) status = 'partial';

let synthesisError = '';
let synthesisSummary = '';
let synthesisSource = '';
let synthesisReview = '';
if (synthesisPolicy === 'layered' && humanSummary) {
  const digest = layeredDigest(status, verifiedCount, results.length, confirmed, incomplete, uncertainties, results, plan.error || '');
  const counts = layeredTestCounts(results);
  const layeredData = {
    status: status,
    verified: verifiedCount,
    total: results.length,
    confirmed: confirmed,
    incomplete: incomplete,
    uncertainties: uncertainties,
    counts: counts,
    planError: plan.error || ''
  };
  const fallback = layeredFallbackSummary(layeredData);
  const facts = {
    status: status,
    verifiedPasses: counts.checked.passed,
    openItems: incomplete.length + uncertainties.length,
    sources: polishVerbatimSources(confirmed, results)
  };
  const corpus = layeredCitationCorpus(digest, results);
  const coverage = summaryCoverage(layeredData, counts, true);
  const fallbackCoverage = summaryCoverage(layeredData, counts, false);
  let draft = '';
  let drafts = 0;
  let review = null;
  if (polishAttempted) {
    const first = await requestSummaryDraft(layeredPolishPrompt(digest, undefined, 1), 0);
    draft = first.text;
    if (draft === '') synthesisError = first.error + '; the deterministic summary is used';
  }
  while (draft !== '') {
    drafts += 1;
    const composed = withReportNotes(draft, layeredData);
    review = reviewSummaryDraft(composed, draft, facts, corpus, coverage, results, planningFallback);
    if (review.ok) {
      synthesisSummary = composed;
      synthesisSource = 'polish';
      synthesisReview = 'check=pass verify=pass drafts=' + drafts;
      log('gw-summary-final ' + drafts);
      break;
    }
    if (drafts >= SUMMARY_MAX_ATTEMPTS) break;
    const rewrite = await requestSummaryDraft(
      layeredPolishPrompt(digest, { draft: draft, stage: review.stage, reason: review.reason }, drafts + 1),
      drafts
    );
    if (rewrite.text === '') {
      synthesisError = rewrite.error + '; the deterministic summary is used';
      break;
    }
    draft = rewrite.text;
  }
  if (synthesisSummary === '' && review !== null) {
    const gateReason = summaryReviewReason(review.reason);
    synthesisReview = 'check=' + (review.stage === 'check' ? 'fail' : 'pass') +
      ' verify=' + (review.stage === 'verify' ? 'fail' : 'pass') + ' drafts=' + drafts +
      (gateReason === '' ? '' : ' reason=' + gateReason);
    synthesisError = 'polish rejected by the summary gate after ' + drafts + ' draft(s) (' +
      review.stage + (review.stage === 'check' ? ' guardrail' : ' verification') + ': ' + review.reason +
      '); the deterministic summary is used';
  }
  if (synthesisSummary === '') {
    const fallbackReview = reviewSummaryDraft(fallback, '', facts, corpus, fallbackCoverage, results, planningFallback);
    if (fallbackReview.ok) {
      synthesisSummary = fallback;
      synthesisSource = 'fallback';
    } else {
      synthesisError = (synthesisError === '' ? '' : synthesisError + ' ') +
        'the deterministic summary failed the summary gate (' + fallbackReview.stage + ': ' +
        fallbackReview.reason + '); no narrative is shipped';
    }
  }
} else if (synthesisMode === 'model') {
  const counts = layeredTestCounts(results);
  const gateData = {
    status: status,
    verified: verifiedCount,
    total: results.length,
    confirmed: confirmed,
    incomplete: incomplete,
    uncertainties: uncertainties,
    counts: counts,
    planError: plan.error || ''
  };
  const facts = {
    status: status,
    verifiedPasses: counts.checked.passed,
    openItems: incomplete.length + uncertainties.length,
    sources: polishVerbatimSources(confirmed, results)
  };
  const corpus = layeredCitationCorpus('', results);
  const coverage = summaryCoverage(gateData, counts, false, true);
  let draft = '';
  let drafts = 0;
  let review = null;
  const first = await requestSummaryDraft(
    synthesizerPrompt(status, verifiedCount, results.length, confirmed, incomplete, uncertainties, undefined, 1),
    0
  );
  draft = first.text;
  if (draft === '') synthesisError = first.error;
  while (draft !== '') {
    drafts += 1;
    review = reviewSummaryDraft(draft, draft, facts, corpus, coverage, results, planningFallback);
    if (review.ok) {
      synthesisSummary = draft;
      synthesisSource = 'model';
      synthesisReview = 'check=pass verify=pass drafts=' + drafts;
      log('gw-summary-final ' + drafts);
      break;
    }
    if (drafts >= SUMMARY_MAX_ATTEMPTS) break;
    const rewrite = await requestSummaryDraft(
      synthesizerPrompt(status, verifiedCount, results.length, confirmed, incomplete, uncertainties, {
        draft: draft,
        stage: review.stage,
        reason: review.reason
      }, drafts + 1),
      drafts
    );
    if (rewrite.text === '') {
      synthesisError = rewrite.error;
      break;
    }
    draft = rewrite.text;
  }
  if (synthesisSummary === '' && review !== null) {
    const gateReason = summaryReviewReason(review.reason);
    synthesisReview = 'check=' + (review.stage === 'check' ? 'fail' : 'pass') +
      ' verify=' + (review.stage === 'verify' ? 'fail' : 'pass') + ' drafts=' + drafts +
      (gateReason === '' ? '' : ' reason=' + gateReason);
    synthesisError = 'polish rejected by the summary gate after ' + drafts + ' draft(s) (' +
      review.stage + (review.stage === 'check' ? ' guardrail' : ' verification') + ': ' + review.reason +
      '); no narrative is shipped';
  }
}

if (showDiagnostics && synthesisSummary !== '' && synthesisSource !== '') {
  synthesisSummary = withProvenance(synthesisSummary, provenanceLine(synthesisSource, synthesisError));
}

const synthesisReport = { mode: synthesisMode };
if (synthesisSummary !== '') synthesisReport.summary = synthesisSummary;
if (synthesisError !== '') synthesisReport.error = synthesisError;
if (synthesisReview !== '') synthesisReport.review = synthesisReview;

const deadRouteReport = [];
for (let i = 0; i < deadRouteOrder.length; i++) {
  const label = deadRouteOrder[i];
  const row = deadRoutes[label];
  if (row) deadRouteReport.push({ route: label, class: row.family, streak: row.streak });
}

const report = {
  schemaVersion: 'dsh-workflow/v1',
  status: status,
  objective: objective,
  plan: {
    source: plan.source,
    tasks: plan.tasks,
    waves: Array.isArray(plan.waves) && plan.waves.length > 0 ? plan.waves : [plan.tasks.map(function (task) { return task.id; })],
    version: typeof plan.version === 'number' ? plan.version : 1,
    replans: Array.isArray(plan.replans) ? plan.replans : [],
    error: plan.error || '',
    failure: plan.failure || null
  },
  tasks: results.map(function (result) {
    return {
      id: result.task.id,
      title: result.task.title,
      objective: result.task.objective,
      expectedOutput: result.task.expectedOutput,
      acceptanceCriteria: result.task.acceptanceCriteria,
      context: result.task.context,
      constraints: result.task.constraints,
      writesPaths: result.task.writesPaths,
      ...result.task.originGoalId === undefined ? {} : { originGoalId: result.task.originGoalId },
      status: result.status,
      attempts: result.attempts,
      error: result.error || ''
    };
  }),
  confirmed: confirmed,
  incomplete: incomplete,
  errors: errors,
  uncertainties: uncertainties,
  routes: routeTrail,
  ...(deadRouteReport.length === 0 ? {} : { deadRoutes: deadRouteReport }),
  routing: {
    planner: roleChainLabels('planner'),
    worker: roleChainLabels('worker'),
    verifier: roleChainLabels('verifier'),
    supervisor: roleChainLabels('supervisor'),
    synthesizer: roleChainLabels('synthesizer')
  },
  synthesis: synthesisReport,
  limits: {
    maxConcurrency: maxConcurrency,
    maxRetries: maxRetries,
    maxTasks: maxTasks,
    maxTotalAgents: Number(args && args.maxTotalAgents) || 0,
    ...(poolCapacity === Infinity
      ? {}
      : { poolCapacity: poolCapacity, effectiveConcurrency: effectiveMaxConcurrency }),
    timeoutMs: Number(args && args.timeoutMs) || 0,
    childTimeoutMs: Number(args && args.childTimeoutMs) || 0
  }
};
return report;
`;
}

export function assembleWorkflowScript(): string {
  return guestParams() + guestRouting() + guestPlanNorm() + guestPrompts() + guestSchemas() + guestSynthesize() + guestWaves() + guestReplan() + guestMain()
}

export interface WorkflowRequestPayload {
  script: string
  meta: {
    name: string
    description: string
    phases: { title: string; detail: string }[]
  }
  args: {
    objective: string
    tasks: NormalizedTask[] | null
    maxConcurrency: number
    maxRetries: number
    maxTasks: number
    verificationLevel: VerificationLevel
    maxTotalAgents: number
    poolCapacity?: number
    childTimeoutMs: number
    timeoutMs: number
    roles: Record<RoleName, ModelRoute[]>
    guardianModel?: ModelRoute
    synthesis: SynthesisPolicy
    switchOn: FailureClass[]
    naming: { language: NamingLanguage; taskTitleLanguage: NamingLanguage }
    carryover?: string
    inheritance?: string
    busyRoutes?: string[]
    humanSummary?: boolean
    showDiagnostics?: boolean
  }
  maxTotalAgents: number
}

export interface RouteBudget {
  planner: number
  worker: number
  verifier: number
  supervisor: number
  synthesizer: number
  guardian?: boolean
}

export function routeBudgetFor(config: ResolvedConfig): RouteBudget {
  const chain = config.roles.synthesizer.length
  const policy = String(config.synthesis)
  const drafts = Math.max(1, SUMMARY_MAX_ATTEMPTS)
  const synthesizer = policy === 'model'
    ? drafts * Math.max(1, chain)
    : policy === 'layered' && chain > 0 ? drafts * Math.max(1, chain) : 0
  return {
    planner: Math.max(1, config.roles.planner.length),
    worker: Math.max(1, config.roles.worker.length),
    verifier: Math.max(1, config.roles.verifier.length),
    supervisor: config.roles.supervisor.length,
    synthesizer,
    guardian: config.guardianModel !== undefined,
  }
}

export function maxTotalAgentsFor(
  tasks: number,
  retries: number,
  budget?: RouteBudget,
  replans = 0,
  engineMaxTotalAgents: number = HARD_LIMITS.maxTotalAgents,
): number {
  const planner = budget?.planner ?? 1
  const worker = budget?.worker ?? 1
  const verifier = budget?.verifier ?? 1
  const supervisor = budget?.supervisor ?? 1
  const synthesizer = budget?.synthesizer ?? 0
  const waitFactor = budget?.guardian === true ? 1 + GUARDIAN_MAX_WAITS : 1
  const attemptBlock = 2 * worker + 3 * (verifier + supervisor)
  const planLeg = PLANNER_LEG_CALLS * planner
  const boundaryCalls = 2
  const estimate = planLeg * waitFactor + synthesizer * waitFactor
    + Math.max(0, Math.min(REPLAN_LIMITS.maxBoundaries, Math.trunc(replans))) * boundaryCalls * planner * waitFactor
    + tasks * (retries + 1) * attemptBlock * waitFactor + 2
  const cap = Number.isSafeInteger(engineMaxTotalAgents) && engineMaxTotalAgents > 0
    ? engineMaxTotalAgents
    : HARD_LIMITS.maxTotalAgents
  return Math.min(estimate, cap)
}

function boundedInheritance(value: string | undefined): string {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim()
  const cap = INHERITANCE_LIMITS.chars
  return trimmed.length <= cap ? trimmed : trimmed.slice(0, cap)
}

function boundedCaptain(value: string | undefined): string {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim()
  if (trimmed === '') return ''
  const cap = CAPTAIN_MEMORY_LIMITS.briefChars
  return trimmed.length <= cap ? trimmed : `${trimmed.slice(0, cap - 1)}…`
}

function boundedCarryover(value: string | undefined): string {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim()
  if (trimmed === '') return ''
  if (trimmed.length <= CARRYOVER_LIMITS.chars) return trimmed
  let cut = CARRYOVER_LIMITS.chars - 1
  const code = trimmed.charCodeAt(cut - 1)
  if (code >= 0xd800 && code <= 0xdbff) cut -= 1
  return `${trimmed.slice(0, cut)}…`
}

function boundedBusyRoutes(value: string[] | undefined): string[] {
  if (!Array.isArray(value)) return []
  const out: string[] = []
  const seen = new Set<string>()
  for (const item of value) {
    if (typeof item !== 'string') continue
    const label = item.trim().slice(0, 120)
    if (label === '' || seen.has(label)) continue
    seen.add(label)
    out.push(label)
    if (out.length >= 64) break
  }
  return out
}

export function buildWorkflowRequest(
  objective: string,
  tasks: NormalizedTask[] | undefined,
  config: ResolvedConfig,
  namingLanguage: NamingLanguage = 'zh',
  carryover?: string,
  busyRoutes?: string[],
  inheritance?: string,
  replanToken?: string,
  captainBrief?: string,
  engineMaxTotalAgents: number = HARD_LIMITS.maxTotalAgents,
  poolCapacity?: number,
): WorkflowRequestPayload {
  const fallbackShards = Math.max(1, shardCountFor(objective, TASK_LIMITS.taskTextChars))
  const taskCount = tasks === undefined || tasks.length === 0 ? Math.max(config.maxTasks, fallbackShards) : tasks.length
  const replanChannel = typeof replanToken === 'string' && replanToken.trim() !== '' ? replanToken.trim().slice(0, 120) : ''
  const budgetTasks = replanChannel === '' ? taskCount : Math.max(taskCount, config.maxTasks)
  const maxTotalAgents = maxTotalAgentsFor(
    budgetTasks,
    config.maxRetries,
    routeBudgetFor(config),
    replanChannel === '' ? 0 : REPLAN_LIMITS.maxBoundaries,
    engineMaxTotalAgents,
  )
  const carryoverValue = boundedCarryover(carryover)
  const busyValue = boundedBusyRoutes(busyRoutes)
  return {
    script: assembleWorkflowScript(),
    meta: {
      name: runTitle(namingLanguage, tasks === undefined || tasks.length === 0 ? undefined : tasks.length),
      description: 'Plan, execute, independently verify, retry, and synthesize a complex objective with bounded concurrency.',
      phases: [
        { title: phaseLabel('plan', namingLanguage), detail: 'Decompose the objective into independent tasks.' },
        { title: phaseLabel('execute', namingLanguage), detail: 'Run tasks with a bounded worker pool.' },
        { title: phaseLabel('verify', namingLanguage), detail: 'Check evidence for every acceptance criterion.' },
        { title: phaseLabel('synthesize', namingLanguage), detail: 'Aggregate verified, incomplete, and uncertain results.' },
      ],
    },
    args: {
      objective,
      tasks: tasks === undefined || tasks.length === 0 ? null : tasks,
      maxConcurrency: config.maxConcurrency,
      ...poolCapacity === undefined || !Number.isSafeInteger(poolCapacity) || poolCapacity <= 0
        ? {}
        : { poolCapacity },
      maxRetries: config.maxRetries,
      maxTasks: config.maxTasks,
      verificationLevel: config.verificationLevel,
      maxTotalAgents,
      childTimeoutMs: config.childTimeoutMs,
      timeoutMs: config.timeoutMs,
      roles: config.roles,
      ...config.guardianModel === undefined ? {} : { guardianModel: config.guardianModel },
      synthesis: config.synthesis,
      switchOn: config.switchOnRateLimit ? [...FIXED_SWITCH_ON] : [...FIXED_SWITCH_ON_WITHOUT_RATE_LIMIT],
      naming: {
        language: namingLanguage,
        taskTitleLanguage: resolveTaskTitleLanguage(config.taskTitleLanguage ?? 'follow', objective, namingLanguage),
      },
      ...carryoverValue === '' ? {} : { carryover: carryoverValue },
      ...busyValue.length === 0 ? {} : { busyRoutes: busyValue },
      ...boundedInheritance(inheritance) === '' ? {} : { inheritance: boundedInheritance(inheritance) },
      ...replanChannel === '' ? {} : { replan: { enabled: true, token: replanChannel, tool: STEERING_TOOL_NAME } },
      ...boundedCaptain(captainBrief) === '' ? {} : { captain: boundedCaptain(captainBrief) },
      humanSummary: FIXED_HUMAN_SUMMARY,
      showDiagnostics: FIXED_SHOW_DIAGNOSTICS,
    },
    maxTotalAgents,
  }
}
