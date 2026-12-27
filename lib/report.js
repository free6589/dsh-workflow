import { HARD_LIMITS } from './config.js';
import { GUARDIAN_LIMITS } from './guardian.js';
import { criterionKey, TASK_LIMITS } from './input.js';
import { REPLAN_LIMITS } from './replan.js';
import { renderHandoffSection } from './handoff/render.js';
import { maxTotalAgentsFor, routeBudgetFor } from './script.js';
import { countOf } from './plural.js';
import { shardCountFor, splitObjective } from './shards.js';
import { planWaveReason, WAVE_LIMIT } from './waves.js';
import { renderAuditTrail } from './report-audit.js';
import { REPORT_COPY } from './report-copy.js';
const STATUSES = ['completed', 'partial', 'failed'];
const TASK_STATUSES = ['verified', 'failed', 'blocked'];
const MAX_RENDER_CHARS = 8_000;
function record(value, path) {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        throw new Error(`workflow result ${path} must be an object`);
    }
    return value;
}
function array(value, path) {
    if (!Array.isArray(value))
        throw new Error(`workflow result ${path} must be an array`);
    return value;
}
function string(value, path) {
    if (typeof value !== 'string')
        throw new Error(`workflow result ${path} must be a string`);
    return value;
}
function optionalString(value, path) {
    return value === undefined || value === null ? undefined : string(value, path);
}
function originGoalIdField(value, path) {
    const originGoalId = optionalString(value, path);
    return originGoalId === undefined ? {} : { originGoalId };
}
function number(value, path) {
    if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isInteger(value)) {
        throw new Error(`workflow result ${path} must be an integer`);
    }
    return value;
}
function sameStrings(left, right) {
    return left.length === right.length && left.every((value, index) => value === right[index]);
}
const EXECUTION_STATUSES = ['completed', 'partial', 'failed'];
const COMMAND_STATUSES = ['passed', 'failed', 'not_run'];
const VERDICTS = ['pass', 'fail'];
const CONFIDENCES = ['high', 'medium', 'low'];
function boolean(value, path) {
    if (typeof value !== 'boolean')
        throw new Error(`workflow result ${path} must be a boolean`);
    return value;
}
function enumeration(value, allowed, path) {
    const text = string(value, path);
    if (!allowed.includes(text)) {
        throw new Error(`workflow result ${path} must be one of ${allowed.join('/')} (got "${text}")`);
    }
    return text;
}
function stringList(value, path) {
    return array(value, path).map((item, index) => string(item, `${path}[${index}]`));
}
function commandRuns(value, path) {
    return array(value, path).map((item, index) => {
        const entry = record(item, `${path}[${index}]`);
        return {
            command: string(entry.command, `${path}[${index}].command`),
            status: enumeration(entry.status, COMMAND_STATUSES, `${path}[${index}].status`),
            detail: string(entry.detail, `${path}[${index}].detail`),
        };
    });
}
function executionResult(value, path) {
    const root = record(value, path);
    return {
        summary: string(root.summary, `${path}.summary`),
        status: enumeration(root.status, EXECUTION_STATUSES, `${path}.status`),
        deliverables: array(root.deliverables, `${path}.deliverables`).map((item, index) => {
            const entry = record(item, `${path}.deliverables[${index}]`);
            return {
                description: string(entry.description, `${path}.deliverables[${index}].description`),
                locator: string(entry.locator, `${path}.deliverables[${index}].locator`),
            };
        }),
        evidence: array(root.evidence, `${path}.evidence`).map((item, index) => {
            const entry = record(item, `${path}.evidence[${index}]`);
            return {
                claim: string(entry.claim, `${path}.evidence[${index}].claim`),
                source: string(entry.source, `${path}.evidence[${index}].source`),
            };
        }),
        testsRun: commandRuns(root.testsRun, `${path}.testsRun`),
        filesChanged: stringList(root.filesChanged, `${path}.filesChanged`),
        uncertainties: stringList(root.uncertainties, `${path}.uncertainties`),
    };
}
function writesPaths(value, path) {
    if (value === undefined || value === null)
        return null;
    return array(value, path).map((item, index) => string(item, `${path}[${index}]`));
}
function sameOptionalStrings(left, right) {
    if (left === null || right === null)
        return left === right;
    return sameStrings(left, right);
}
function verificationResult(value, path) {
    const root = record(value, path);
    return {
        verdict: enumeration(root.verdict, VERDICTS, `${path}.verdict`),
        criteria: array(root.criteria, `${path}.criteria`).map((item, index) => {
            const entry = record(item, `${path}.criteria[${index}]`);
            return {
                criterion: string(entry.criterion, `${path}.criteria[${index}].criterion`),
                met: boolean(entry.met, `${path}.criteria[${index}].met`),
                evidence: string(entry.evidence, `${path}.criteria[${index}].evidence`),
            };
        }),
        checkedEvidence: array(root.checkedEvidence, `${path}.checkedEvidence`).map((item, index) => {
            const entry = record(item, `${path}.checkedEvidence[${index}]`);
            return {
                kind: string(entry.kind, `${path}.checkedEvidence[${index}].kind`),
                locator: string(entry.locator, `${path}.checkedEvidence[${index}].locator`),
                finding: string(entry.finding, `${path}.checkedEvidence[${index}].finding`),
            };
        }),
        commandsRun: commandRuns(root.commandsRun, `${path}.commandsRun`),
        issues: stringList(root.issues, `${path}.issues`),
        confidence: enumeration(root.confidence, CONFIDENCES, `${path}.confidence`),
    };
}
const ROLE_NAMES = ['planner', 'worker', 'verifier', 'supervisor', 'synthesizer'];
const FAILURE_CLASSES = [
    'rate-limit',
    'server-error',
    'connection',
    'timeout',
    'model-unavailable',
    'format-error',
    'task-failed',
    'verification-failed',
    'agent-start-failed',
    'budget-exhausted',
    'cancelled',
    'unknown',
];
const FAILURE_CATEGORIES = ['infrastructure', 'quality', 'configuration', 'cancelled', 'unknown'];
const STOP_CAUSES = ['unloaded', 'caller', 'deadline', 'engine'];
const GUARDIAN_SIGNALS = ['timeout', 'heartbeat-loss'];
const GUARDIAN_ACTIONS = ['observe', 'rescue'];
function failureCategory(value, path) {
    if (value === undefined || value === null)
        return undefined;
    return enumeration(value, FAILURE_CATEGORIES, `${path}.category`);
}
function attemptFailure(value, path) {
    const entry = record(value, path);
    const category = failureCategory(entry.category, path);
    return {
        class: enumeration(entry.class, FAILURE_CLASSES, `${path}.class`),
        reason: string(entry.reason ?? '', `${path}.reason`),
        ...category === undefined ? {} : { category },
    };
}
function routeTrail(value, path, max) {
    return array(value, path).slice(0, max).map((item, index) => {
        const entry = record(item, `${path}[${index}]`);
        const outcome = string(entry.outcome, `${path}[${index}].outcome`);
        if (outcome !== 'ok' && outcome !== 'failed') {
            throw new Error(`workflow result ${path}[${index}].outcome must be "ok" or "failed"`);
        }
        return {
            role: enumeration(entry.role, ROLE_NAMES, `${path}[${index}].role`),
            chainIndex: number(entry.chainIndex, `${path}[${index}].chainIndex`),
            route: string(entry.route, `${path}[${index}].route`),
            attempt: number(entry.attempt, `${path}[${index}].attempt`),
            ...entry.taskId === undefined ? {} : { taskId: string(entry.taskId, `${path}[${index}].taskId`) },
            outcome,
            ...entry.failureClass === undefined ? {} : { failureClass: enumeration(entry.failureClass, FAILURE_CLASSES, `${path}[${index}].failureClass`) },
            ...entry.reason === undefined ? {} : { reason: string(entry.reason, `${path}[${index}].reason`) },
            ...entry.skippedBusy === undefined ? {} : { skippedBusy: stringList(entry.skippedBusy, `${path}[${index}].skippedBusy`) },
            ...entry.queuedMs === undefined ? {} : { queuedMs: number(entry.queuedMs, `${path}[${index}].queuedMs`) },
        };
    });
}
function deadRouteTrail(value, path, max) {
    return array(value, path).slice(0, max).map((item, index) => {
        const entry = record(item, `${path}[${index}]`);
        const streak = number(entry.streak, `${path}[${index}].streak`);
        if (streak < HARD_LIMITS.deadRoute.threshold) {
            throw new Error(`workflow result ${path}[${index}].streak must be at least ${HARD_LIMITS.deadRoute.threshold} (a route is dead only at the threshold)`);
        }
        return {
            route: string(entry.route, `${path}[${index}].route`),
            class: enumeration(entry.class, FAILURE_CLASSES, `${path}[${index}].class`),
            streak,
        };
    });
}
function guardianFindingRows(value, path, max) {
    return array(value, path).slice(0, max).map((item, index) => {
        const entry = record(item, `${path}[${index}]`);
        return {
            seq: number(entry.seq, `${path}[${index}].seq`),
            label: string(entry.label, `${path}[${index}].label`),
            signal: enumeration(entry.signal, GUARDIAN_SIGNALS, `${path}[${index}].signal`),
            action: enumeration(entry.action, GUARDIAN_ACTIONS, `${path}[${index}].action`),
            reason: string(entry.reason, `${path}[${index}].reason`),
            atMs: number(entry.atMs, `${path}[${index}].atMs`),
        };
    });
}
function routeLabels(value, path) {
    const root = record(value, path);
    const out = {};
    for (const role of ROLE_NAMES) {
        out[role] = stringList(root[role] ?? [], `${path}.${role}`);
    }
    return out;
}
const CHANGE_CLAIM = /(?:\b(?:file|files?|path|directory|write|writes?|create|edit|modify|delete|rename|move|test|tests?|command|run|running|execute|executing|build|lint|install|compile|deploy|patch|refactor|implement|fix|add|remove|update|change|save|generate)\b|文件|目录|写入|创建|修改|删除|重命名|移动|测试|命令|运行|执行|构建|编译|安装|部署|实现|修复|新增|删除|更新)/i;
const QUESTION_INTENT = /(?:\?|？|^\s*(?:what|why|how|who|when|where|which|is|are|was|were|can|could|does|do|did|should|would|explain|describe|tell me|summarize|define|compare|请|告诉我|列举|比较)|(?:是什么|是多少|为什么|如何|怎么|是否|介绍|解释|说明))/i;
function claimsChange(task, rootObjective) {
    if (task.writesPaths !== null && task.writesPaths.length > 0)
        return true;
    return CHANGE_CLAIM.test([rootObjective, task.objective, task.expectedOutput, ...task.acceptanceCriteria].join('\n'));
}
function hasSubstantiveArtifact(execution) {
    return execution.deliverables.some(item => item.description.trim() !== '' && item.locator.trim() !== '')
        || execution.evidence.some(item => item.claim.trim() !== '' && item.source.trim() !== '')
        || execution.testsRun.some(item => item.status === 'passed' && item.command.trim() !== '')
        || execution.filesChanged.some(item => item.trim() !== '');
}
export function assertWorkflowReport(value, objective, config) {
    const root = record(value, 'root');
    if (root.schemaVersion !== 'dsh-workflow/v1') {
        throw new Error('workflow result has an unsupported schemaVersion');
    }
    const status = string(root.status, 'status');
    if (!STATUSES.includes(status)) {
        throw new Error(`workflow result has invalid status "${status}"`);
    }
    if (string(root.objective, 'objective') !== objective) {
        throw new Error('workflow result objective does not match the request objective');
    }
    const plan = record(root.plan, 'plan');
    const source = string(plan.source, 'plan.source');
    if (!['caller', 'planner', 'fallback', 'unavailable'].includes(source)) {
        throw new Error(`workflow result has invalid plan.source "${source}"`);
    }
    const planFailure = plan.failure === undefined || plan.failure === null
        ? undefined
        : attemptFailure(plan.failure, 'plan.failure');
    const planTasks = array(plan.tasks, 'plan.tasks').map((item, index) => {
        const task = record(item, `plan.tasks[${index}]`);
        return {
            id: string(task.id, `plan.tasks[${index}].id`),
            title: string(task.title, `plan.tasks[${index}].title`),
            objective: string(task.objective, `plan.tasks[${index}].objective`),
            expectedOutput: string(task.expectedOutput, `plan.tasks[${index}].expectedOutput`),
            acceptanceCriteria: array(task.acceptanceCriteria, `plan.tasks[${index}].acceptanceCriteria`)
                .map((criterion, c) => string(criterion, `plan.tasks[${index}].acceptanceCriteria[${c}]`)),
            context: string(task.context, `plan.tasks[${index}].context`),
            constraints: array(task.constraints, `plan.tasks[${index}].constraints`)
                .map((constraint, c) => string(constraint, `plan.tasks[${index}].constraints[${c}]`)),
            writesPaths: writesPaths(task.writesPaths, `plan.tasks[${index}].writesPaths`),
            ...originGoalIdField(task.originGoalId, `plan.tasks[${index}].originGoalId`),
        };
    });
    const planWaves = plan.waves === undefined
        ? undefined
        : array(plan.waves, 'plan.waves').map((item, index) => array(item, `plan.waves[${index}]`).map((id, position) => string(id, `plan.waves[${index}][${position}]`)));
    if (planWaves !== undefined) {
        if (planWaves.length === 0) {
            throw new Error('workflow result plan.waves must declare at least one wave');
        }
        if (planWaves.length > WAVE_LIMIT) {
            throw new Error(`workflow result plan.waves declares ${planWaves.length} waves, over the limit of ${WAVE_LIMIT}`);
        }
        const flattened = planWaves.flat();
        if (flattened.length !== planTasks.length) {
            throw new Error('workflow result plan.waves does not cover every plan task exactly once');
        }
        for (let index = 0; index < flattened.length; index++) {
            if (flattened[index] !== planTasks[index].id) {
                throw new Error(`workflow result plan.waves disagrees with plan.tasks at index ${index}`);
            }
        }
    }
    const planVersion = plan.version === undefined ? 1 : number(plan.version, 'plan.version');
    if (!Number.isInteger(planVersion) || planVersion < 1) {
        throw new Error(`workflow result plan.version must be a positive integer, got ${planVersion}`);
    }
    const planReplans = plan.replans === undefined
        ? []
        : array(plan.replans, 'plan.replans').map((item, index) => {
            const row = record(item, `plan.replans[${index}]`);
            const version = number(row.version, `plan.replans[${index}].version`);
            const wave = number(row.wave, `plan.replans[${index}].wave`);
            const decision = string(row.decision, `plan.replans[${index}].decision`);
            if (!Number.isInteger(version) || version < 2) {
                throw new Error(`workflow result plan.replans[${index}].version must be an integer above 1`);
            }
            if (!Number.isInteger(wave) || wave < 1) {
                throw new Error(`workflow result plan.replans[${index}].wave must be a positive integer`);
            }
            if (decision !== 'applied' && decision !== 'rejected' && decision !== 'none') {
                throw new Error(`workflow result plan.replans[${index}].decision is not applied, rejected or none`);
            }
            const idList = (value, field) => array(value, field).map((id, position) => string(id, `${field}[${position}]`));
            const reason = string(row.reason ?? '', `plan.replans[${index}].reason`);
            if (reason.length > REPLAN_LIMITS.decisionChars) {
                throw new Error(`workflow result plan.replans[${index}].reason is over the ${REPLAN_LIMITS.decisionChars}-character bound`);
            }
            const addedTaskIds = idList(row.addedTaskIds ?? [], `plan.replans[${index}].addedTaskIds`);
            const updatedTaskIds = idList(row.updatedTaskIds ?? [], `plan.replans[${index}].updatedTaskIds`);
            const removedTaskIds = idList(row.removedTaskIds ?? [], `plan.replans[${index}].removedTaskIds`);
            if (addedTaskIds.length + updatedTaskIds.length + removedTaskIds.length > REPLAN_LIMITS.maxEdits) {
                throw new Error(`workflow result plan.replans[${index}] names more edits than the ${REPLAN_LIMITS.maxEdits} limit`);
            }
            return {
                version,
                wave,
                decision: decision,
                reason,
                addedTaskIds,
                updatedTaskIds,
                removedTaskIds,
                reordered: row.reordered === true,
            };
        });
    if (planReplans.length > REPLAN_LIMITS.maxBoundaries) {
        throw new Error(`workflow result plan.replans has ${planReplans.length} rows; the boundary limit is ${REPLAN_LIMITS.maxBoundaries}`);
    }
    const applied = planReplans.filter(row => row.decision === 'applied');
    if (planVersion > 1) {
        if (applied.length === 0) {
            throw new Error('workflow result plan.version claims a replan but plan.replans records no applied merge');
        }
        if (applied[applied.length - 1].version !== planVersion) {
            throw new Error(`workflow result plan.version ${planVersion} disagrees with the last applied merge (version ${applied[applied.length - 1].version})`);
        }
        for (let index = 1; index < applied.length; index++) {
            if (applied[index].version <= applied[index - 1].version) {
                throw new Error('workflow result plan.replans applied versions must strictly increase');
            }
        }
    }
    const tasks = array(root.tasks, 'tasks').map((item, index) => {
        const task = record(item, `tasks[${index}]`);
        const taskStatus = string(task.status, `tasks[${index}].status`);
        if (!TASK_STATUSES.includes(taskStatus)) {
            throw new Error(`workflow result has invalid tasks[${index}].status "${taskStatus}"`);
        }
        return {
            id: string(task.id, `tasks[${index}].id`),
            title: string(task.title, `tasks[${index}].title`),
            objective: string(task.objective, `tasks[${index}].objective`),
            expectedOutput: string(task.expectedOutput, `tasks[${index}].expectedOutput`),
            acceptanceCriteria: array(task.acceptanceCriteria, `tasks[${index}].acceptanceCriteria`)
                .map((criterion, c) => string(criterion, `tasks[${index}].acceptanceCriteria[${c}]`)),
            context: string(task.context, `tasks[${index}].context`),
            constraints: array(task.constraints, `tasks[${index}].constraints`)
                .map((constraint, c) => string(constraint, `tasks[${index}].constraints[${c}]`)),
            writesPaths: writesPaths(task.writesPaths, `tasks[${index}].writesPaths`),
            ...originGoalIdField(task.originGoalId, `tasks[${index}].originGoalId`),
            status: taskStatus,
            attempts: array(task.attempts, `tasks[${index}].attempts`).map((attempt, a) => {
                const entry = record(attempt, `tasks[${index}].attempts[${a}]`);
                return {
                    attempt: number(entry.attempt, `tasks[${index}].attempts[${a}].attempt`),
                    execution: entry.execution === null ? null : executionResult(entry.execution, `tasks[${index}].attempts[${a}].execution`),
                    verification: entry.verification === null ? null : verificationResult(entry.verification, `tasks[${index}].attempts[${a}].verification`),
                    passed: entry.passed === true,
                    ...entry.route === undefined ? {} : { route: string(entry.route, `tasks[${index}].attempts[${a}].route`) },
                    ...entry.resubmitted === true ? { resubmitted: true } : {},
                    ...entry.judgeRetried === true ? { judgeRetried: true } : {},
                    ...entry.failure === undefined || entry.failure === null
                        ? {}
                        : { failure: attemptFailure(entry.failure, `tasks[${index}].attempts[${a}].failure`) },
                    error: string(entry.error ?? '', `tasks[${index}].attempts[${a}].error`),
                };
            }),
            error: string(task.error ?? '', `tasks[${index}].error`),
        };
    });
    if (planTasks.length !== tasks.length) {
        throw new Error('workflow result plan.tasks and tasks length mismatch');
    }
    for (let index = 0; index < planTasks.length; index++) {
        const planTask = planTasks[index];
        const task = tasks[index];
        if (planTask.id !== task.id) {
            throw new Error(`workflow result task id mismatch at index ${index}`);
        }
        if (planTask.title !== task.title
            || planTask.objective !== task.objective
            || planTask.expectedOutput !== task.expectedOutput
            || planTask.context !== task.context
            || !sameStrings(planTask.acceptanceCriteria, task.acceptanceCriteria)
            || !sameStrings(planTask.constraints, task.constraints)
            || !sameOptionalStrings(planTask.writesPaths, task.writesPaths)
            || planTask.originGoalId !== task.originGoalId) {
            throw new Error(`workflow result plan.tasks and tasks disagree at index ${index}`);
        }
    }
    const limits = record(root.limits, 'limits');
    const maxConcurrency = number(limits.maxConcurrency, 'limits.maxConcurrency');
    const maxRetries = number(limits.maxRetries, 'limits.maxRetries');
    const maxTasks = number(limits.maxTasks, 'limits.maxTasks');
    const maxTotalAgents = number(limits.maxTotalAgents, 'limits.maxTotalAgents');
    const timeoutMs = limits.timeoutMs === undefined ? undefined : number(limits.timeoutMs, 'limits.timeoutMs');
    if (timeoutMs !== undefined && timeoutMs !== 0 && timeoutMs !== config.timeoutMs) {
        throw new Error(`workflow result ran under a ${timeoutMs} ms deadline but the plugin enforces ${config.timeoutMs} ms`);
    }
    const childTimeoutMs = limits.childTimeoutMs === undefined ? undefined : number(limits.childTimeoutMs, 'limits.childTimeoutMs');
    if (childTimeoutMs !== undefined && childTimeoutMs !== config.childTimeoutMs
        && !(childTimeoutMs === 0 && config.childTimeoutMs === 600_000)) {
        throw new Error(`workflow result ran under a ${childTimeoutMs} ms child budget but the plugin enforces ${config.childTimeoutMs} ms`);
    }
    if (maxConcurrency !== config.maxConcurrency || maxRetries !== config.maxRetries || maxTasks !== config.maxTasks) {
        throw new Error('workflow result limits do not match the configured limits');
    }
    const poolCapacity = limits.poolCapacity === undefined
        ? undefined
        : number(limits.poolCapacity, 'limits.poolCapacity');
    if (poolCapacity !== undefined && (!Number.isSafeInteger(poolCapacity) || poolCapacity < 1)) {
        throw new Error(`workflow result limits.poolCapacity ${poolCapacity} is not a positive integer`);
    }
    const effectiveConcurrency = limits.effectiveConcurrency === undefined
        ? undefined
        : number(limits.effectiveConcurrency, 'limits.effectiveConcurrency');
    if (effectiveConcurrency !== undefined) {
        const ceiling = poolCapacity === undefined ? maxConcurrency : Math.min(maxConcurrency, poolCapacity);
        if (!Number.isSafeInteger(effectiveConcurrency) || effectiveConcurrency < 1 || effectiveConcurrency > ceiling) {
            throw new Error(`workflow result limits.effectiveConcurrency ${effectiveConcurrency} is outside the 1-${ceiling} range this configuration allows`);
        }
    }
    const fallbackTaskCap = Math.max(maxTasks, shardCountFor(objective, TASK_LIMITS.taskTextChars));
    const taskCap = source === 'fallback' ? fallbackTaskCap : maxTasks;
    if (tasks.length > taskCap) {
        throw new Error(`workflow result has ${tasks.length} tasks but maxTasks is ${maxTasks}`);
    }
    if (source === 'fallback') {
        for (let index = 0; index < planTasks.length; index++) {
            const planTask = planTasks[index];
            for (const field of ['objective', 'expectedOutput', 'context']) {
                if (planTask[field].length > TASK_LIMITS.taskTextChars) {
                    throw new Error(`workflow result fallback plan.tasks[${index}].${field} is ${planTask[field].length} characters, over the ${TASK_LIMITS.taskTextChars}-character per-task limit`);
                }
            }
        }
        const expectedSegments = splitObjective(objective, TASK_LIMITS.taskTextChars);
        if (planTasks.length !== expectedSegments.length) {
            throw new Error(`workflow result fallback plan has ${planTasks.length} tasks but the objective splits into ${expectedSegments.length}`);
        }
        for (let index = 0; index < expectedSegments.length; index++) {
            if (planTasks[index].objective !== expectedSegments[index]) {
                throw new Error(`workflow result fallback plan.tasks[${index}].objective is not segment ${index + 1} of the request objective`);
            }
        }
    }
    if (tasks.length > 0) {
        const budget = routeBudgetFor(config);
        const minimumAgents = maxTotalAgentsFor(tasks.length, maxRetries, budget);
        const maximumAgents = maxTotalAgentsFor(fallbackTaskCap, maxRetries, budget, REPLAN_LIMITS.maxBoundaries);
        if (maxTotalAgents < minimumAgents || maxTotalAgents > maximumAgents) {
            throw new Error(`workflow result limits.maxTotalAgents ${maxTotalAgents} is outside the allowed range ${minimumAgents}-${maximumAgents}`);
        }
    }
    const taskIds = new Set();
    for (const task of tasks) {
        if (taskIds.has(task.id)) {
            throw new Error(`workflow result has duplicate task id "${task.id}"`);
        }
        taskIds.add(task.id);
        if (task.acceptanceCriteria.length === 0) {
            throw new Error(`workflow result task ${task.id} has no acceptance criteria`);
        }
    }
    for (const task of tasks) {
        if (task.attempts.length === 0) {
            throw new Error(`workflow result task ${task.id} has no attempts`);
        }
        if (task.attempts.length > maxRetries + 1) {
            throw new Error(`workflow result task ${task.id} exceeds the configured retry limit`);
        }
        for (let index = 0; index < task.attempts.length; index++) {
            if (task.attempts[index].attempt !== index + 1) {
                throw new Error(`workflow result task ${task.id} has non-sequential attempts`);
            }
            if (task.attempts[index].passed && (task.attempts[index].execution === null || task.attempts[index].verification === null)) {
                throw new Error(`workflow result task ${task.id} has a passed attempt without execution and verification`);
            }
            const attempt = task.attempts[index];
            if (attempt.passed) {
                if (attempt.execution.status !== 'completed') {
                    throw new Error(`workflow result task ${task.id} has a passed attempt whose executor reported ${attempt.execution.status}`);
                }
                if (attempt.verification.verdict !== 'pass') {
                    throw new Error(`workflow result task ${task.id} has a passed attempt whose verifier verdict is ${attempt.verification.verdict}`);
                }
                if (attempt.verification.checkedEvidence.length === 0) {
                    throw new Error(`workflow result task ${task.id} has a passed attempt whose verifier returned no checked evidence`);
                }
                if (!attempt.verification.checkedEvidence.every(item => item.kind.trim() !== '' && item.locator.trim() !== '' && item.finding.trim() !== '')) {
                    throw new Error(`workflow result task ${task.id} has a passed attempt whose checked evidence entries must have non-empty kind, locator and finding`);
                }
                if (attempt.verification.criteria.length !== task.acceptanceCriteria.length) {
                    throw new Error(`workflow result task ${task.id} has a passed attempt whose verifier criteria count does not match the task acceptance criteria`);
                }
                for (const criterion of task.acceptanceCriteria) {
                    const matches = attempt.verification.criteria.filter(item => criterionKey(item.criterion) === criterionKey(criterion));
                    if (matches.length !== 1 || !matches[0].met || matches[0].evidence.trim() === '') {
                        throw new Error(`workflow result task ${task.id} has a passed attempt whose criterion "${criterion}" is not met exactly once with evidence`);
                    }
                }
            }
        }
        const passedAttempts = task.attempts.filter(attempt => attempt.passed);
        if (task.status === 'verified') {
            if (passedAttempts.length !== 1 || !task.attempts[task.attempts.length - 1].passed) {
                throw new Error(`workflow result task ${task.id} is verified without exactly one final passed attempt`);
            }
            const lastExecution = task.attempts[task.attempts.length - 1].execution;
            if (!hasSubstantiveArtifact(lastExecution)) {
                const emptyExecution = lastExecution.deliverables.length === 0
                    && lastExecution.evidence.length === 0
                    && lastExecution.testsRun.length === 0
                    && lastExecution.filesChanged.length === 0;
                const answerOnly = emptyExecution
                    && !claimsChange(task, objective)
                    && QUESTION_INTENT.test(objective)
                    && lastExecution.summary.trim() !== '';
                if (!answerOnly) {
                    throw new Error(`workflow result task ${task.id} is verified without any execution artifact`);
                }
            }
        }
        else if (passedAttempts.length > 0) {
            throw new Error(`workflow result task ${task.id} is failed but has a passed attempt`);
        }
    }
    const confirmed = array(root.confirmed, 'confirmed').map((item, index) => {
        const entry = record(item, `confirmed[${index}]`);
        return {
            taskId: string(entry.taskId, `confirmed[${index}].taskId`),
            criterion: string(entry.criterion, `confirmed[${index}].criterion`),
            evidence: string(entry.evidence, `confirmed[${index}].evidence`),
        };
    });
    const incomplete = array(root.incomplete, 'incomplete').map((item, index) => {
        const entry = record(item, `incomplete[${index}]`);
        const category = failureCategory(entry.category, `incomplete[${index}]`);
        return {
            taskId: string(entry.taskId, `incomplete[${index}].taskId`),
            reason: string(entry.reason, `incomplete[${index}].reason`),
            ...category === undefined ? {} : { category },
        };
    });
    const errors = array(root.errors, 'errors').map((item, index) => {
        const entry = record(item, `errors[${index}]`);
        const category = failureCategory(entry.category, `errors[${index}]`);
        return {
            phase: string(entry.phase, `errors[${index}].phase`),
            message: string(entry.message, `errors[${index}].message`),
            ...category === undefined ? {} : { category },
        };
    });
    const uncertainties = array(root.uncertainties, 'uncertainties').map((item, index) => {
        const entry = record(item, `uncertainties[${index}]`);
        return {
            taskId: string(entry.taskId, `uncertainties[${index}].taskId`),
            text: string(entry.text, `uncertainties[${index}].text`),
        };
    });
    const verifiedCount = tasks.filter(task => task.status === 'verified').length;
    const planError = string(plan.error ?? '', 'plan.error');
    if (source === 'unavailable' && tasks.length > 0) {
        throw new Error('workflow result unavailable plan must not contain tasks');
    }
    if (status === 'completed') {
        if (source === 'fallback' || source === 'unavailable') {
            throw new Error('workflow result cannot be completed from a fallback or unavailable plan');
        }
        if (tasks.length === 0 || verifiedCount !== tasks.length) {
            throw new Error('workflow result completed requires every task to be verified');
        }
        if (incomplete.length > 0 || errors.length > 0 || planError !== '') {
            throw new Error('workflow result completed cannot contain incomplete work or errors');
        }
        const verifiedTasks = tasks.filter(task => task.status === 'verified');
        for (const task of verifiedTasks) {
            for (const criterion of task.acceptanceCriteria) {
                const matches = confirmed.filter(item => item.taskId === task.id && item.criterion === criterion);
                if (matches.length !== 1 || matches[0].evidence.trim() === '') {
                    throw new Error(`workflow result completed lacks confirmed evidence for task ${task.id} criterion`);
                }
            }
        }
        if (confirmed.some(item => !verifiedTasks.some(task => task.id === item.taskId))) {
            throw new Error('workflow result confirmed evidence references a task that is not verified');
        }
    }
    else if (status === 'partial') {
        if (tasks.length === 0 || verifiedCount === 0) {
            throw new Error('workflow result partial requires at least one verified task');
        }
        if (source === 'fallback') {
            if (planError.trim() === '') {
                throw new Error('workflow result fallback partial requires the planning error');
            }
        }
        else if (verifiedCount === tasks.length) {
            throw new Error('workflow result partial requires both verified and failed tasks');
        }
    }
    else if (verifiedCount > 0) {
        throw new Error('workflow result failed cannot contain a verified task');
    }
    for (const item of confirmed) {
        const task = tasks.find(candidate => candidate.id === item.taskId);
        if (task === undefined) {
            throw new Error(`workflow result confirmed evidence references unknown task ${item.taskId}`);
        }
        if (task.status !== 'verified') {
            throw new Error(`workflow result confirmed evidence references ${task.status} task ${item.taskId}`);
        }
        const lastVerification = task.attempts[task.attempts.length - 1].verification;
        const supported = lastVerification !== null && lastVerification.criteria.some(criterion => criterion.met
            && criterion.evidence === item.evidence
            && criterionKey(criterion.criterion) === criterionKey(item.criterion));
        if (!supported) {
            throw new Error(`workflow result confirmed evidence for task ${item.taskId} is not supported by that task's last attempt verification`);
        }
    }
    if (status !== 'completed') {
        for (const task of tasks) {
            if (task.status !== 'failed' && task.status !== 'blocked')
                continue;
            const entries = incomplete.filter(item => item.taskId === task.id);
            if (entries.length !== 1 || entries[0].reason.trim() === '') {
                throw new Error(`workflow result task ${task.id} ${task.status === 'blocked' ? 'is blocked but is not reported exactly once in incomplete with a non-empty reason' : 'failed but is not reported exactly once in incomplete with a non-empty reason'}`);
            }
        }
    }
    const routes = root.routes === undefined ? [] : routeTrail(root.routes, 'routes', 256);
    for (const entry of routes) {
        if (entry.chainIndex < 0 || entry.chainIndex >= config.roles[entry.role].length + 1) {
            throw new Error(`workflow result routes entry for ${entry.role} has out-of-range chainIndex ${entry.chainIndex}`);
        }
    }
    const routing = root.routing === undefined
        ? { planner: [], worker: [], verifier: [], supervisor: [], synthesizer: [] }
        : routeLabels(root.routing, 'routing');
    const deadRoutes = root.deadRoutes === undefined
        ? []
        : deadRouteTrail(root.deadRoutes, 'deadRoutes', HARD_LIMITS.deadRoute.routes);
    const stopRoot = root.stop === undefined ? undefined : record(root.stop, 'stop');
    const stopCause = stopRoot === undefined ? undefined : enumeration(stopRoot.cause, STOP_CAUSES, 'stop.cause');
    const guardRoot = root.guard === undefined ? undefined : record(root.guard, 'guard');
    const guardFindings = guardRoot === undefined ? undefined : number(guardRoot.findings, 'guard.findings');
    if (guardFindings !== undefined && guardFindings < 0) {
        throw new Error('workflow result guard.findings must not be negative');
    }
    const guardTerminated = guardRoot === undefined ? undefined : number(guardRoot.terminated, 'guard.terminated');
    if (guardTerminated !== undefined && guardTerminated < 0) {
        throw new Error('workflow result guard.terminated must not be negative');
    }
    const guardianRoot = root.guardian === undefined ? undefined : record(root.guardian, 'guardian');
    const guardianFindings = guardianRoot === undefined
        ? undefined
        : guardianFindingRows(guardianRoot.findings, 'guardian.findings', GUARDIAN_LIMITS.maxFindings);
    if (guardianFindings !== undefined && guardFindings !== undefined && guardianFindings.length > guardFindings) {
        throw new Error('workflow result guardian.findings carries more rows than guard.findings counts');
    }
    const synthesisRoot = root.synthesis === undefined ? {} : record(root.synthesis, 'synthesis');
    const fallbackMode = config.synthesis === 'model' ? 'model' : 'deterministic';
    const synthesisMode = string(synthesisRoot.mode ?? fallbackMode, 'synthesis.mode');
    if (synthesisMode !== 'deterministic' && synthesisMode !== 'model') {
        throw new Error(`workflow result synthesis.mode must be "deterministic" or "model", got "${synthesisMode}"`);
    }
    return {
        schemaVersion: 'dsh-workflow/v1',
        status: status,
        routes,
        ...deadRoutes.length === 0 ? {} : { deadRoutes },
        routing,
        synthesis: {
            mode: synthesisMode,
            ...synthesisRoot.error === undefined ? {} : { error: string(synthesisRoot.error, 'synthesis.error') },
            ...synthesisRoot.summary === undefined ? {} : { summary: string(synthesisRoot.summary, 'synthesis.summary') },
            ...synthesisRoot.review === undefined ? {} : { review: string(synthesisRoot.review, 'synthesis.review') },
        },
        objective: string(root.objective, 'objective'),
        plan: {
            source: source,
            tasks: planTasks,
            ...planWaves === undefined ? {} : { waves: planWaves },
            ...planVersion === 1 ? {} : { version: planVersion },
            ...planReplans.length === 0 ? {} : { replans: planReplans },
            error: planError,
            ...planFailure === undefined ? {} : { failure: planFailure },
        },
        tasks: tasks,
        confirmed,
        incomplete,
        errors,
        uncertainties,
        limits: {
            maxConcurrency,
            maxRetries,
            maxTasks,
            maxTotalAgents: number(limits.maxTotalAgents, 'limits.maxTotalAgents'),
            ...poolCapacity === undefined ? {} : { poolCapacity },
            ...effectiveConcurrency === undefined ? {} : { effectiveConcurrency },
            ...timeoutMs === undefined || timeoutMs === 0 ? {} : { timeoutMs },
            ...childTimeoutMs === undefined ? {} : { childTimeoutMs },
        },
        ...stopCause === undefined ? {} : { stop: { cause: stopCause } },
        ...guardFindings === undefined || guardTerminated === undefined
            ? {}
            : { guard: { findings: guardFindings, terminated: guardTerminated } },
        ...guardianFindings === undefined || guardianFindings.length === 0
            ? {}
            : { guardian: { findings: guardianFindings } },
    };
}
function chainLabelsFor(chain) {
    return chain.map(route => route.provider === '' ? route.model : `${route.provider}/${route.model}`);
}
export function failureReport(objective, config, phase, message, category = 'infrastructure') {
    return {
        schemaVersion: 'dsh-workflow/v1',
        status: 'failed',
        objective,
        plan: { source: 'unavailable', tasks: [], error: message },
        tasks: [],
        confirmed: [],
        incomplete: [{ taskId: 'workflow', reason: message, category }],
        errors: [{ phase, message, category }],
        uncertainties: [],
        routes: [],
        routing: {
            planner: chainLabelsFor(config.roles.planner),
            worker: chainLabelsFor(config.roles.worker),
            verifier: chainLabelsFor(config.roles.verifier),
            supervisor: chainLabelsFor(config.roles.supervisor),
            synthesizer: chainLabelsFor(config.roles.synthesizer),
        },
        synthesis: { mode: config.synthesis === 'model' ? 'model' : 'deterministic' },
        limits: {
            maxConcurrency: config.maxConcurrency,
            maxRetries: config.maxRetries,
            maxTasks: config.maxTasks,
            maxTotalAgents: maxTotalAgentsFor(0, config.maxRetries),
            ...config.timeoutMs === 0 ? {} : { timeoutMs: config.timeoutMs },
            childTimeoutMs: config.childTimeoutMs,
        },
    };
}
function categoryOfTask(task) {
    for (let index = task.attempts.length - 1; index >= 0; index--) {
        const failure = task.attempts[index]?.failure;
        if (failure?.category !== undefined)
            return failure.category;
    }
    return undefined;
}
export function failureSummary(report) {
    const counts = new Map();
    const add = (category) => {
        if (category === undefined)
            return;
        counts.set(category, (counts.get(category) ?? 0) + 1);
    };
    for (const task of report.tasks) {
        const classified = task.attempts.filter(attempt => attempt.failure?.category !== undefined);
        if (classified.length === 0) {
            add(report.incomplete.find(item => item.taskId === task.id)?.category);
            continue;
        }
        if (task.status === 'verified')
            continue;
        for (const attempt of classified)
            add(attempt.failure?.category);
    }
    if (counts.size === 0) {
        for (const entry of report.errors)
            add(entry.category);
    }
    const order = ['infrastructure', 'quality', 'configuration', 'cancelled', 'unknown'];
    return order.filter(category => counts.has(category)).map(category => ({ category, count: counts.get(category) ?? 0 }));
}
export function stopTally(report) {
    const done = report.tasks.filter(task => task.status === 'verified').length;
    return { done, left: report.tasks.length - done, total: report.tasks.length };
}
export function stopNarration(report, lang, inFlight) {
    const cause = report.stop?.cause;
    if (cause === undefined)
        return undefined;
    const { done, left, total } = stopTally(report);
    const zh = lang === 'zh';
    const why = zh
        ? {
            unloaded: '这次是插件在运行中被卸载（或升级）才停的，不是超时，也不是你手动停的。',
            caller: '这次是你自己停的，不算失败。',
            deadline: '这次是到了时限被自动叫停的，不是你的操作。',
            engine: '这次是内部执行引擎出错停下的，不是你的操作。',
        }[cause]
        : {
            unloaded: 'This run was stopped because the plugin was unloaded (or upgraded) while it was running — not a timeout, and not a manual stop.',
            caller: 'You stopped this run on purpose, so it is not a failure.',
            deadline: 'This run was stopped automatically when its time limit ran out, not by anything you did.',
            engine: 'This run stopped because the execution engine failed underneath it, not because of anything you did.',
        }[cause];
    const outcome = zh
        ? total === 0
            ? '这次还没跑出任何一项任务的结果。'
            : left === 0
                ? `已经做完 ${done} 项，没有剩下的。`
                : done === 0
                    ? `一项都还没做完，${left} 项没动。`
                    : `已经做完 ${done} 项，还剩 ${left} 项没做完。`
        : total === 0
            ? 'No task had produced a result yet.'
            : left === 0
                ? `All ${pluralItems(done)} ${done === 1 ? 'was' : 'were'} finished, with nothing left over.`
                : done === 0
                    ? `None of the ${pluralItems(left)} ${left === 1 ? 'was' : 'were'} finished.`
                    : `${pluralItems(done)} ${done === 1 ? 'was' : 'were'} finished and ${left} ${left === 1 ? 'is' : 'are'} still unfinished.`;
    const running = inFlight === undefined || inFlight <= 0 ? '' : zh
        ? `；停下时还有 ${inFlight} 个子代理在跑，它们也记进了恢复点`
        : `; the ${inFlight} child ${inFlight === 1 ? 'call' : 'calls'} still running ${inFlight === 1 ? 'was' : 'were'} written to the checkpoint too`;
    const resume = zh
        ? `原样再发一次就接着跑，已经做好的不会重做${running}。`
        : `Sending the same request again picks up from here; work already finished is not redone${running}.`;
    const joiner = zh ? '' : ' ';
    return `${why}${joiner}${outcome}${joiner}${resume}`;
}
function pluralItems(count) {
    return `${count} ${count === 1 ? 'item' : 'items'}`;
}
export function guardOf(report) {
    if (report.guard === undefined)
        return undefined;
    return { findings: report.guard.findings, terminated: report.guard.terminated, by: report.stop?.cause ?? 'none' };
}
export function guardLine(guard, lang) {
    const zh = lang === 'zh';
    const ended = zh
        ? {
            unloaded: '本轮由插件卸载取消',
            caller: '本轮由你取消',
            deadline: '本轮由时限取消',
            engine: '本轮由内部错误取消',
            none: '本轮无人取消（正常跑完）',
        }[guard.by]
        : {
            unloaded: 'cancelled by the plugin unload',
            caller: 'cancelled by the caller',
            deadline: 'cancelled by the deadline',
            engine: 'cancelled by an engine error',
            none: 'nobody cancelled this round (it finished on its own)',
        }[guard.by];
    const killed = guard.terminated;
    if (zh) {
        return `守卫：${guard.findings} 条发现，${killed === 0 ? '未终止任何子代理' : `终止了 ${killed} 个子代理`}；${ended}。`;
    }
    return `Guard: ${countOf(guard.findings, 'finding')}, ${killed === 0 ? 'no subagent was terminated' : `${countOf(killed, 'subagent')} terminated`}; ${ended}.`;
}
export function shippedSummaryDraft(review) {
    if (typeof review !== 'string')
        return undefined;
    const match = /(?:^|\s)check=pass\s+verify=pass\s+drafts=(\d+)/.exec(review);
    if (match === null)
        return undefined;
    const draft = Number(match[1]);
    return Number.isInteger(draft) && draft >= 1 ? draft : undefined;
}
const SUMMARY_GATE_REJECTED = /(?:^|\s)check=(pass|fail)\s+verify=(pass|fail)\s+drafts=(\d+)\s+reason=(.*)$/;
export function summaryGateOutcome(review) {
    if (typeof review !== 'string')
        return undefined;
    const shipped = shippedSummaryDraft(review);
    if (shipped !== undefined)
        return { kind: 'shipped', draft: shipped };
    const match = SUMMARY_GATE_REJECTED.exec(review);
    if (match === null)
        return undefined;
    const check = match[1];
    const verify = match[2];
    if (check === verify)
        return undefined;
    const drafts = Number(match[3]);
    if (!Number.isInteger(drafts) || drafts < 1)
        return undefined;
    const reason = match[4].replace(/\s+/g, ' ').trim();
    if (reason === '')
        return undefined;
    return { kind: 'rejected', drafts, stage: check === 'fail' ? 'check' : 'verify', reason };
}
export function renderReport(report, opts) {
    const lang = opts?.lang ?? 'en';
    const copy = REPORT_COPY[lang];
    const verified = report.tasks.filter(task => task.status === 'verified').length;
    const lines = [
        copy.header(report.status),
        copy.objective(oneLine(report.objective, 300)),
        copy.plan(report.plan.source, report.tasks.length, verified),
    ];
    const waveCount = report.plan.waves === undefined ? undefined : report.plan.waves.length;
    const waveReason = planWaveReason(report.plan.tasks, waveCount, lang, report.plan.source);
    if (waveReason !== undefined)
        lines.push(copy.waveReason(waveReason));
    const failures = failureSummary(report);
    if (failures.length > 0) {
        lines.push(copy.failures(failures.map(entry => copy.failureEntry(entry.count, entry.category)).join(lang === 'zh' ? '、' : ', ')));
    }
    if (report.plan.failure !== undefined && report.plan.failure !== null && report.plan.failure.category !== undefined) {
        lines.push(copy.planFailure(report.plan.failure.class, report.plan.failure.category));
    }
    const waveOfTask = new Map();
    if (report.plan.waves !== undefined && report.plan.waves.length > 1) {
        report.plan.waves.forEach((ids, wave) => { for (const id of ids)
            waveOfTask.set(id, wave); });
    }
    let renderedWave = -1;
    for (const task of report.tasks) {
        const attempts = task.attempts.length;
        const wave = waveOfTask.get(task.id);
        if (wave !== undefined && wave !== renderedWave) {
            renderedWave = wave;
            lines.push(copy.wave(wave + 1, report.plan.waves.length));
        }
        lines.push(copy.taskRow(task.id, task.status, attempts, oneLine(task.title, 160)));
        if (task.status === 'failed' || task.status === 'blocked') {
            const category = categoryOfTask(task);
            const recorded = (task.error ?? '').trim();
            const listed = report.incomplete.find(item => item.taskId === task.id)?.reason.trim() ?? '';
            const reason = recorded === '' ? listed : recorded;
            lines.push(copy.incompleteRow(category, reason === '' ? copy.failureReasonMissing : oneLine(reason, 500)));
        }
    }
    if (report.confirmed.length > 0) {
        lines.push(copy.confirmedHeading);
        for (const item of report.confirmed.slice(0, 12)) {
            lines.push(copy.confirmedRow(item.taskId, oneLine(item.criterion, 200), oneLine(item.evidence, 400)));
        }
        if (report.confirmed.length > 12) {
            lines.push(copy.moreRows(report.confirmed.length - 12));
        }
    }
    if (report.incomplete.length > 0) {
        lines.push(copy.incompleteHeading);
        for (const item of report.incomplete.slice(0, 12)) {
            lines.push(copy.incompleteItem(item.taskId, item.category, oneLine(item.reason, 500)));
        }
        if (report.incomplete.length > 12) {
            lines.push(copy.moreRows(report.incomplete.length - 12));
        }
    }
    if (report.synthesis.summary !== undefined) {
        lines.push(copy.finalAnswerHeading);
        const summary = oneLine(report.synthesis.summary, 2_000);
        lines.push(summary === '' ? copy.summaryEmpty : summary);
    }
    if (report.synthesis.review !== undefined) {
        const outcome = summaryGateOutcome(report.synthesis.review);
        const suffix = outcome === undefined
            ? ''
            : outcome.kind === 'shipped'
                ? copy.summaryShipped(outcome.draft)
                : copy.summaryRejected(outcome.drafts, outcome.stage, oneLine(outcome.reason, 160));
        lines.push(copy.summaryReview(oneLine(report.synthesis.review, 240), suffix));
    }
    if (report.synthesis.error !== undefined) {
        lines.push(copy.synthesisUnavailable(oneLine(report.synthesis.error, 300)));
    }
    if (opts?.handoff !== undefined) {
        lines.push(renderHandoffSection(opts.handoff, 'zh'));
    }
    if (opts?.handoffEn !== undefined) {
        lines.push(renderHandoffSection(opts.handoffEn, 'en'));
    }
    if (opts?.showDiagnostics === true) {
        const configured = ['planner', 'worker', 'verifier', 'supervisor', 'synthesizer']
            .map(role => [role, report.routing[role]]);
        lines.push(copy.modelRoutes(configured.map(([role, chain]) => `${role}=${chain.length === 0 ? copy.inherit : chain.join(' → ')}`).join('; ')));
        if (report.limits.timeoutMs !== undefined) {
            lines.push(copy.deadline(report.limits.timeoutMs));
        }
        if (report.limits.childTimeoutMs !== undefined) {
            lines.push(copy.childBudget(report.limits.childTimeoutMs));
        }
        const routeFailures = report.routes.filter(entry => entry.outcome === 'failed');
        if (routeFailures.length > 0) {
            lines.push(copy.routeSwitchesHeading);
            for (const entry of routeFailures.slice(0, 12)) {
                lines.push(copy.routeSwitchRow(entry.role, entry.attempt, entry.route, entry.failureClass ?? 'unknown', oneLine(entry.reason ?? '', 200)));
            }
        }
        if (report.deadRoutes !== undefined && report.deadRoutes.length > 0) {
            lines.push(copy.deadRoutesHeading);
            for (const entry of report.deadRoutes) {
                lines.push(copy.deadRouteRow(entry.route, entry.class, entry.streak));
            }
        }
        const overflows = report.routes.filter(entry => entry.skippedBusy !== undefined && entry.skippedBusy.length > 0);
        const hintOverflows = overflows.filter(entry => entry.skippedBusy.some(label => label.includes('(cross-run hint)')));
        const localOverflows = overflows.filter(entry => !entry.skippedBusy.some(label => label.includes('(cross-run hint)')));
        if (localOverflows.length > 0) {
            lines.push(copy.overflowLocalHeading);
            for (const entry of localOverflows.slice(0, 12)) {
                const skipped = entry.skippedBusy.join(', ');
                const waited = entry.queuedMs !== undefined && entry.queuedMs > 0 ? ` (waited ${entry.queuedMs} ms)` : '';
                lines.push(copy.overflowRow(entry.role, entry.attempt, entry.route, 'full', skipped, waited));
            }
        }
        if (hintOverflows.length > 0) {
            lines.push(copy.overflowHintHeading);
            for (const entry of hintOverflows.slice(0, 12)) {
                const skipped = entry.skippedBusy.join(', ');
                const waited = entry.queuedMs !== undefined && entry.queuedMs > 0 ? ` (waited ${entry.queuedMs} ms)` : '';
                lines.push(copy.overflowRow(entry.role, entry.attempt, entry.route, 'busy', skipped, waited));
            }
        }
        if (report.errors.length > 0) {
            lines.push(copy.errorsHeading);
            for (const item of report.errors.slice(0, 12)) {
                lines.push(copy.errorRow(item.phase, item.category, oneLine(item.message, 500)));
            }
        }
    }
    if (report.uncertainties.length > 0) {
        lines.push(copy.uncertaintiesHeading);
        for (const item of report.uncertainties.slice(0, 12)) {
            lines.push(copy.uncertaintyRow(item.taskId, oneLine(item.text, 400)));
        }
    }
    const narration = stopNarration(report, lang, opts?.inFlight);
    if (narration !== undefined)
        lines.push(copy.stop(narration));
    const guard = opts?.guard ?? guardOf(report);
    if (guard !== undefined)
        lines.push(guardLine(guard, lang));
    const text = lines.join('\n');
    const view = text.length <= MAX_RENDER_CHARS
        ? text
        : `${text.slice(0, MAX_RENDER_CHARS)}\n${copy.truncated}`;
    return opts?.auditTrail === true ? `${view}\n\n${renderAuditTrail(report, lang)}` : view;
}
function oneLine(value, max) {
    const compact = value.replace(/\s+/g, ' ').trim();
    return compact.length <= max ? compact : `${compact.slice(0, max - 1)}…`;
}
//# sourceMappingURL=report.js.map