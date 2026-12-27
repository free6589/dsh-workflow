export function guestWaves() {
    return String.raw `async function mapLimitIsolated(tasks, limit, fn) {
  const results = new Array(tasks.length);
  const pending = [];
  for (let i = 0; i < tasks.length; i++) pending.push(i);
  const inFlight = new Map();
  const errors = new Map();
  const waiters = [];
  let finished = 0;
  function notify() {
    while (waiters.length > 0) waiters.pop()();
  }
  function conflictsWithRunning(paths) {
    const keys = Array.from(inFlight.values());
    for (let i = 0; i < keys.length; i++) {
      if (writesConflict(paths, keys[i])) return true;
    }
    return false;
  }
  function startSome() {
    let progress = true;
    while (progress) {
      progress = false;
      for (let p = 0; p < pending.length && inFlight.size < limit; p++) {
        const index = pending[p];
        const task = tasks[index];
        const paths = task.writesPaths === null || task.writesPaths === undefined ? undefined : task.writesPaths;
        if (conflictsWithRunning(paths)) continue;
        pending.splice(p, 1);
        inFlight.set(index, paths);
        progress = true;
        Promise.resolve()
          .then(function () { return fn(task, index); })
          .then(function (value) { results[index] = value; }, function (error) { errors.set(index, error); })
          .then(function () {
            inFlight.delete(index);
            finished += 1;
            startSome();
            notify();
          });
        p -= 1;
      }
    }
    if (inFlight.size === 0 && pending.length > 0 && finished < tasks.length) {
      const index = pending.shift();
      const task = tasks[index];
      inFlight.set(index, undefined);
      Promise.resolve()
        .then(function () { return fn(task, index); })
        .then(function (value) { results[index] = value; }, function (error) { errors.set(index, error); })
        .then(function () {
          inFlight.delete(index);
          finished += 1;
          startSome();
          notify();
        });
    }
  }
  startSome();
  while (finished < tasks.length) {
    await new Promise(function (resolve) { waiters.push(resolve); });
  }
  for (let i = 0; i < results.length; i++) {
    if (errors.has(i)) throw errors.get(i);
  }
  return results;
}


function blockedResult(task, upstreamIds) {
  const reason = 'blocked: upstream task ' + upstreamIds.join(', ') + ' did not verify, so this task did not run (no attempt taken, no retry spent)';
  return {
    task: task,
    status: 'blocked',
    attempts: [{ attempt: 1, execution: null, verification: null, passed: false, error: reason }],
    error: reason
  };
}

function captainStopResult(task, failedIds) {
  const reason = 'stopped: the captain ended this plan after task ' + failedIds.join(', ') + ' did not verify, so this task did not run (no attempt taken, no retry spent)';
  return {
    task: task,
    status: 'blocked',
    attempts: [{ attempt: 1, execution: null, verification: null, passed: false, error: reason }],
    error: reason
  };
}

function upstreamSourcesOf(task, settled) {
  const deps = task.dependsOn || [];
  const out = [];
  for (let d = 0; d < deps.length; d++) {
    const result = settled[deps[d]];
    if (!result || result.status !== 'verified') continue;
    const attempts = Array.isArray(result.attempts) ? result.attempts : [];
    let execution = null;
    for (let i = attempts.length - 1; i >= 0; i--) {
      if (attempts[i] && attempts[i].execution) { execution = attempts[i].execution; break; }
    }
    out.push({
      id: deps[d],
      summary: execution ? execution.summary : '',
      deliverables: execution ? execution.deliverables : [],
      evidence: execution ? execution.evidence : [],
      filesChanged: execution ? execution.filesChanged : [],
      testsRun: execution ? execution.testsRun : []
    });
  }
  return out;
}

function contractFailure(task, upstreamIds) {
  const reason = 'failed: upstream task ' + upstreamIds.join(', ') + ' verified without an evidence summary (no deliverable, evidence item, changed file or passing command), so this task has nothing to build on and was not started';
  return {
    task: task,
    status: 'failed',
    attempts: [{
      attempt: 1,
      execution: null,
      verification: null,
      passed: false,
      failure: { class: 'unknown', reason: routeReason(reason), category: 'unknown' },
      error: reason
    }],
    error: reason,
    failure: { class: 'unknown', reason: routeReason(reason), category: 'unknown' }
  };
}


`;
}
//# sourceMappingURL=waves.js.map