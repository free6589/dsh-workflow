import { normalizeWritesPaths, WRITE_PATH_LIMITS } from './paths.js';
export class WorkflowInputError extends Error {
    constructor(message) {
        super(message);
        this.name = 'WorkflowInputError';
    }
}
export const TASK_LIMITS = {
    objectiveChars: 32_000,
    titleChars: 160,
    taskTextChars: 4_000,
    criteriaItems: 20,
    criteriaChars: 1_000,
    constraintItems: 20,
    constraintChars: 1_000,
    aggregateChars: 48_000,
};
const TASK_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
export function criterionKey(value) {
    return value
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase()
        .replace(/[.\u3002\uFF0E,\uFF0C;\uFF1B:\uFF1A!\uFF01?\uFF1F]+$/, '')
        .trim();
}
function requiredText(value, field, maxChars) {
    if (typeof value !== 'string' || value.trim() === '') {
        throw new WorkflowInputError(`${field} must be a non-empty string`);
    }
    const trimmed = value.trim();
    if (trimmed.length > maxChars) {
        throw new WorkflowInputError(`${field} must be at most ${maxChars} characters`);
    }
    return trimmed;
}
function stringField(value, field, maxChars) {
    if (typeof value !== 'string') {
        throw new WorkflowInputError(`${field} must be a string`);
    }
    const trimmed = value.trim();
    if (trimmed.length > maxChars) {
        throw new WorkflowInputError(`${field} must be at most ${maxChars} characters`);
    }
    return trimmed;
}
function stringList(value, field, maxItems, maxChars) {
    if (!Array.isArray(value) || value.some(item => typeof item !== 'string')) {
        throw new WorkflowInputError(`${field} must be an array of strings`);
    }
    if (value.length > maxItems) {
        throw new WorkflowInputError(`${field} must contain at most ${maxItems} items`);
    }
    return value.map((item, index) => {
        const trimmed = item.trim();
        if (trimmed.length > maxChars) {
            throw new WorkflowInputError(`${field}[${index}] must be at most ${maxChars} characters`);
        }
        return trimmed;
    }).filter(Boolean);
}
export function normalizeCallerTasks(tasks, maxTasks) {
    if (tasks === undefined)
        return undefined;
    if (!Array.isArray(tasks) || tasks.length === 0) {
        throw new WorkflowInputError('tasks must be a non-empty array when supplied');
    }
    if (tasks.length > maxTasks) {
        throw new WorkflowInputError(`tasks contains ${tasks.length} entries but maxTasks is ${maxTasks}`);
    }
    const ids = new Set();
    const normalized = tasks.map((task, index) => {
        if (typeof task !== 'object' || task === null) {
            throw new WorkflowInputError(`tasks[${index}] must be an object`);
        }
        if ('dependsOn' in task) {
            throw new WorkflowInputError(`tasks[${index}].dependsOn is not supported; MVP tasks must be independent`);
        }
        const id = task.id === undefined
            ? `task-${index + 1}`
            : requiredText(task.id, `tasks[${index}].id`, 64);
        if (!TASK_ID.test(id)) {
            throw new WorkflowInputError(`tasks[${index}].id must match ${TASK_ID.source}`);
        }
        if (ids.has(id))
            throw new WorkflowInputError(`duplicate task id "${id}"`);
        ids.add(id);
        const criteria = stringList(task.acceptanceCriteria, `tasks[${index}].acceptanceCriteria`, TASK_LIMITS.criteriaItems, TASK_LIMITS.criteriaChars);
        if (criteria.length === 0) {
            throw new WorkflowInputError(`tasks[${index}].acceptanceCriteria must contain at least one non-empty item`);
        }
        if (new Set(criteria).size !== criteria.length) {
            throw new WorkflowInputError(`tasks[${index}].acceptanceCriteria must not contain duplicates`);
        }
        const criterionKeys = criteria.map(criterionKey);
        if (new Set(criterionKeys).size !== criterionKeys.length) {
            throw new WorkflowInputError(`tasks[${index}].acceptanceCriteria must stay distinct after normalization (whitespace, case, and trailing punctuation are ignored when matching a verifier result)`);
        }
        const constraints = task.constraints === undefined
            ? []
            : stringList(task.constraints, `tasks[${index}].constraints`, TASK_LIMITS.constraintItems, TASK_LIMITS.constraintChars);
        const writesPaths = normalizeWritesPaths(task.writesPaths);
        if (task.writesPaths !== undefined && writesPaths === undefined) {
            throw new WorkflowInputError(`tasks[${index}].writesPaths must be an array of at most ${WRITE_PATH_LIMITS.items} path strings`);
        }
        return {
            id,
            title: requiredText(task.title, `tasks[${index}].title`, TASK_LIMITS.titleChars),
            objective: requiredText(task.objective, `tasks[${index}].objective`, TASK_LIMITS.taskTextChars),
            expectedOutput: requiredText(task.expectedOutput, `tasks[${index}].expectedOutput`, TASK_LIMITS.taskTextChars),
            acceptanceCriteria: criteria,
            context: task.context === undefined ? '' : stringField(task.context, `tasks[${index}].context`, TASK_LIMITS.taskTextChars),
            constraints,
            writesPaths: writesPaths === undefined ? null : writesPaths,
        };
    });
    if (JSON.stringify(normalized).length > TASK_LIMITS.aggregateChars) {
        throw new WorkflowInputError(`tasks exceed the aggregate ${TASK_LIMITS.aggregateChars}-character budget`);
    }
    return normalized;
}
//# sourceMappingURL=input.js.map