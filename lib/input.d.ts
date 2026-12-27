import type { NormalizedTask, TaskInput } from './types.js';
export declare class WorkflowInputError extends Error {
    constructor(message: string);
}
export declare const TASK_LIMITS: {
    readonly objectiveChars: 32000;
    readonly titleChars: 160;
    readonly taskTextChars: 4000;
    readonly criteriaItems: 20;
    readonly criteriaChars: 1000;
    readonly constraintItems: 20;
    readonly constraintChars: 1000;
    readonly aggregateChars: 48000;
};
export declare function criterionKey(value: string): string;
export declare function normalizeCallerTasks(tasks: readonly TaskInput[] | undefined, maxTasks: number): NormalizedTask[] | undefined;
//# sourceMappingURL=input.d.ts.map