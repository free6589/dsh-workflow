
import type { NormalizedTask, TaskStatus } from './types.js'

export const REPLAN_LIMITS = {
  maxEdits: 16,
  maxDecisions: 12,
  decisionChars: 240,
  maxIntents: 8,
  intentChars: 2000,
  maxBoundaries: 4,
} as const

export interface ReplanEdit {
  action: 'add' | 'update' | 'remove'
  id?: string
  task?: Partial<NormalizedTask> & { id?: string }
}

export interface ReplanRequest {
  version: number
  edits: ReplanEdit[]
  order?: string[][]
  reason?: string
  intentIds?: string[]
}

export interface ReplanState {
  version: number
  settled: Record<string, TaskStatus>
  inFlight?: string[]
  waves: NormalizedTask[][]
  wavesUsed?: number
  maxTasks: number
  waveLimit: number
}

export interface ReplanDecision {
  version: number
  wave: number
  decision: 'applied' | 'rejected' | 'none'
  reason: string
  addedTaskIds: string[]
  updatedTaskIds: string[]
  removedTaskIds: string[]
  reordered: boolean
}

export type ReplanOutcome =
  | {
    ok: true
    version: number
    waves: NormalizedTask[][]
    addedTaskIds: string[]
    updatedTaskIds: string[]
    removedTaskIds: string[]
    reordered: boolean
    decisions: string[]
  }
  | {
    ok: false
    version: number
    reason: string
  }

type MergeFn = (state: ReplanState, request: ReplanRequest) => ReplanOutcome

const MERGE_SOURCE = String.raw`
function mergeReplan(state, request) {
  var MAX_EDITS = 16;
  var MAX_DECISIONS = 12;
  var DECISION_CHARS = 240;
  function refuse(reason) {
    var text = String(reason).slice(0, DECISION_CHARS);
    return { ok: false, version: Math.max(1, Math.floor(Number(state && state.version) || 1)), reason: text };
  }
  if (!state || typeof state !== 'object') return refuse('replan needs the plan state it is merging into');
  if (!request || typeof request !== 'object') return refuse('replan needs a request (version and edits)');
  var current = Math.max(1, Math.floor(Number(state.version) || 1));
  var version = Math.floor(Number(request.version) || 0);
  if (version !== current + 1) {
    return refuse('replan version ' + version + ' does not follow plan version ' + current + '; a merge is only valid for the next version');
  }
  var edits = Array.isArray(request.edits) ? request.edits : [];
  if (edits.length === 0) return refuse('replan carried no task edits');
  if (edits.length > MAX_EDITS) return refuse('replan carried ' + edits.length + ' edits; the limit is ' + MAX_EDITS);
  var settled = state.settled && typeof state.settled === 'object' ? state.settled : {};
  var inFlight = Array.isArray(state.inFlight) ? state.inFlight : [];
  var running = {};
  for (var f = 0; f < inFlight.length; f++) running[String(inFlight[f])] = true;
  var sourceWaves = Array.isArray(state.waves) ? state.waves : [];
  var waveLimit = Math.max(1, Math.floor(Number(state.waveLimit) || 1));
  var maxTasks = Math.max(1, Math.floor(Number(state.maxTasks) || 1));
  var wavesUsed = Math.max(0, Math.floor(Number(state.wavesUsed) || 0));
  var waves = [];
  var byId = {};
  var waveOf = {};
  for (var w = 0; w < sourceWaves.length; w++) {
    var list = [];
    var source = Array.isArray(sourceWaves[w]) ? sourceWaves[w] : [];
    for (var i = 0; i < source.length; i++) {
      var task = source[i];
      if (!task || typeof task !== 'object') continue;
      var id = String(task.id);
      var copy = {};
      for (var key in task) {
        if (!Object.prototype.hasOwnProperty.call(task, key)) continue;
        copy[key] = task[key];
      }
      list.push(copy);
      byId[id] = copy;
      waveOf[id] = w;
    }
    waves.push(list);
  }
  function failOn(id, action) {
    if (Object.prototype.hasOwnProperty.call(settled, id)) {
      return refuse('cannot ' + action + ' task ' + id + ': it already settled as ' + String(settled[id]) + ' (settled work is preserved, never re-run)');
    }
    if (running[id]) {
      return refuse('cannot ' + action + ' task ' + id + ': it is running; in-flight work continues until it settles');
    }
    return null;
  }
  var added = [];
  var updated = [];
  var removed = [];
  var removedIds = {};
  var BODY_FIELDS = ['id', 'title', 'objective', 'expectedOutput', 'acceptanceCriteria', 'context', 'constraints', 'writesPaths', 'dependsOn'];
  function editBody(edit, keepId) {
    if (edit.task && typeof edit.task === 'object' && !Array.isArray(edit.task)) return edit.task;
    var body = {};
    var found = false;
    for (var bf = 0; bf < BODY_FIELDS.length; bf++) {
      var field = BODY_FIELDS[bf];
      if (field === 'id' && keepId !== true) continue;
      if (!Object.prototype.hasOwnProperty.call(edit, field)) continue;
      body[field] = edit[field];
      found = true;
    }
    return found ? body : null;
  }
  function removeById(id) {
    for (var w2 = 0; w2 < waves.length; w2++) {
      for (var i2 = 0; i2 < waves[w2].length; i2++) {
        if (String(waves[w2][i2].id) === id) {
          waves[w2].splice(i2, 1);
          delete byId[id];
          delete waveOf[id];
          return true;
        }
      }
    }
    return false;
  }
  for (var e = 0; e < edits.length; e++) {
    var edit = edits[e];
    if (!edit || typeof edit !== 'object') return refuse('edit ' + (e + 1) + ' is not an object');
    var action = String(edit.action || '');
    var id = edit.id === undefined || edit.id === null ? '' : String(edit.id);
    if (action === 'add') {
      var raw = editBody(edit, true);
      if (!raw || typeof raw.id !== 'string' || raw.id === '') {
        return refuse('edit ' + (e + 1) + ' adds a task without an explicit id');
      }
      var newId = raw.id;
      if (Object.prototype.hasOwnProperty.call(settled, newId) || running[newId] || byId[newId]) {
        return refuse('cannot add task ' + newId + ': the id is already used by this run');
      }
      var newTask = {};
      for (var nk in raw) {
        if (!Object.prototype.hasOwnProperty.call(raw, nk)) continue;
        newTask[nk] = raw[nk];
      }
      added.push(newTask);
      byId[newId] = newTask;
      continue;
    }
    if (action !== 'update' && action !== 'remove') {
      return refuse('edit ' + (e + 1) + ' has unknown action "' + action + '"');
    }
    if (id === '') return refuse('edit ' + (e + 1) + ' (' + action + ') names no task id');
    var blocked = failOn(id, action);
    if (blocked) return blocked;
    if (action === 'remove') {
      if (!removeById(id)) return refuse('cannot remove task ' + id + ': no unstarted task has that id');
      removed.push(id);
      removedIds[id] = true;
      continue;
    }
    var target = byId[id];
    if (!target) return refuse('cannot update task ' + id + ': no unstarted task has that id');
    var fields = editBody(edit, false);
    if (!fields) return refuse('update of task ' + id + ' carries no fields');
    var changed = false;
    for (var field in fields) {
      if (!Object.prototype.hasOwnProperty.call(fields, field)) continue;
      if (field === 'id') return refuse('update of task ' + id + ' may not change its id');
      target[field] = fields[field];
      changed = true;
    }
    if (!changed) return refuse('update of task ' + id + ' carries no fields');
    updated.push(id);
  }
  var total = 0;
  for (var sid in settled) {
    if (Object.prototype.hasOwnProperty.call(settled, sid)) total += 1;
  }
  var before = [];
  for (var bw = 0; bw < waves.length; bw++) {
    for (var bi = 0; bi < waves[bw].length; bi++) before.push(String(waves[bw][bi].id));
  }
  var reordered = false;
  if (request.order !== undefined && request.order !== null) {
    var order = request.order;
    if (!Array.isArray(order) || order.length === 0) return refuse('replan order must be a non-empty list of waves');
    var ordered = [];
    var seen = {};
    for (var ow = 0; ow < order.length; ow++) {
      if (!Array.isArray(order[ow])) return refuse('replan order wave ' + (ow + 1) + ' is not a list of task ids');
      var orderedWave = [];
      for (var oi = 0; oi < order[ow].length; oi++) {
        var orderedId = String(order[ow][oi]);
        if (seen[orderedId]) return refuse('replan order lists task ' + orderedId + ' more than once');
        if (!byId[orderedId]) return refuse('replan order names task ' + orderedId + ', which is not an unstarted task');
        seen[orderedId] = true;
        orderedWave.push(byId[orderedId]);
        ordered.push(orderedId);
      }
      if (orderedWave.length > 0) waves.push(orderedWave);
    }
    var expected = [];
    for (var bid = 0; bid < before.length; bid++) expected.push(before[bid]);
    for (var aid = 0; aid < added.length; aid++) expected.push(String(added[aid].id));
    if (ordered.length !== expected.length) {
      return refuse('replan order covers ' + ordered.length + ' task(s) but the plan would have ' + expected.length);
    }
    var same = true;
    for (var c = 0; c < expected.length; c++) {
      if (expected[c] !== ordered[c]) { same = false; break; }
    }
    reordered = !same;
    waves = [];
    for (var rw = 0; rw < order.length; rw++) {
      var rebuilt = [];
      for (var ri = 0; ri < order[rw].length; ri++) {
        if (String(order[rw][ri]) !== '') rebuilt.push(byId[String(order[rw][ri])]);
      }
      if (rebuilt.length > 0) waves.push(rebuilt);
    }
    if (!same) {
      var flat = [];
      for (var fw = 0; fw < waves.length; fw++) {
        for (var fi = 0; fi < waves[fw].length; fi++) flat.push(String(waves[fw][fi].id));
      }
      for (var fc = 0; fc < flat.length; fc++) {
        if (flat[fc] !== ordered[fc]) return refuse('replan order could not be applied as written');
      }
    }
  } else if (added.length > 0) {
    waves.push(added);
  }
  var compact = [];
  for (var dw = 0; dw < waves.length; dw++) {
    if (waves[dw].length === 0) continue;
    compact.push(waves[dw]);
  }
  waves = compact;
  byId = {};
  waveOf = {};
  for (var vw = 0; vw < waves.length; vw++) {
    for (var vi = 0; vi < waves[vw].length; vi++) {
      var vt = waves[vw][vi];
      var vid = String(vt.id);
      if (byId[vid]) return refuse('replan would create two tasks with id ' + vid);
      byId[vid] = vt;
      waveOf[vid] = vw;
      vt.wave = vw;
      total += 1;
      if (!String(vt.title || '') || !String(vt.objective || '') || !String(vt.expectedOutput || '')) {
        return refuse('task ' + vid + ' is missing a title, objective or expected output');
      }
      if (!Array.isArray(vt.acceptanceCriteria) || vt.acceptanceCriteria.length === 0) {
        return refuse('task ' + vid + ' has no acceptance criteria');
      }
    }
  }
  if (total > maxTasks) return refuse('replan would make ' + total + ' tasks; maxTasks is ' + maxTasks);
  if (wavesUsed + waves.length > waveLimit) {
    return refuse('replan would make ' + (wavesUsed + waves.length) + ' waves; the limit is ' + waveLimit);
  }
  for (var cw = 0; cw < waves.length; cw++) {
    for (var ci = 0; ci < waves[cw].length; ci++) {
      var ct = waves[cw][ci];
      var deps = Array.isArray(ct.dependsOn) ? ct.dependsOn : [];
      for (var d = 0; d < deps.length; d++) {
        var dep = String(deps[d]);
        if (dep === String(ct.id)) return refuse('task ' + ct.id + ' depends on itself');
        if (Object.prototype.hasOwnProperty.call(settled, dep)) continue;
        if (!byId[dep]) return refuse('task ' + ct.id + ' depends on unknown task ' + dep);
        if (waveOf[dep] >= cw) {
          return refuse('task ' + ct.id + ' (wave ' + (cw + 1) + ') depends on ' + dep + ' in wave ' + (waveOf[dep] + 1) + '; a dependency must point to an earlier wave');
        }
      }
    }
  }
  var finalIds = [];
  for (var lw = 0; lw < waves.length; lw++) {
    for (var li = 0; li < waves[lw].length; li++) finalIds.push(String(waves[lw][li].id));
  }
  var removedFinal = [];
  for (var rf = 0; rf < removed.length; rf++) removedFinal.push(removed[rf]);
  var decisions = [];
  var parts = [];
  if (added.length > 0) parts.push('added ' + added.length);
  if (updated.length > 0) parts.push('updated ' + updated.length);
  if (removedFinal.length > 0) parts.push('removed ' + removedFinal.length);
  if (reordered) parts.push('re-ordered');
  decisions.push(('version ' + version + ': ' + (parts.length === 0 ? 'no change' : parts.join(', '))).slice(0, DECISION_CHARS));
  if (decisions.length > MAX_DECISIONS) decisions = decisions.slice(0, MAX_DECISIONS);
  return {
    ok: true,
    version: version,
    waves: waves,
    addedTaskIds: (function () { var ids = []; for (var a = 0; a < added.length; a++) ids.push(String(added[a].id)); return ids; })(),
    updatedTaskIds: updated,
    removedTaskIds: removedFinal,
    reordered: reordered,
    decisions: decisions
  };
}
`

export function replanMergeSource(): string {
  return MERGE_SOURCE
}

export const mergeReplan: MergeFn = new Function(`${MERGE_SOURCE}\nreturn mergeReplan;`)() as MergeFn