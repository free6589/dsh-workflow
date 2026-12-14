/**
 * Taking runnable work off the task board back into one verified run.
 *
 * `./select.ts` reads a board snapshot and keeps the cards that can run now; `./plan.ts`
 * reads the card's own text and turns it into a task. Neither touches the board or starts
 * anything: the launch stays in `src/index.ts`, on the same admission path the workflow
 * tool uses, so a card run and a tool run are the same kind of run.
 */
export { selectCards } from './select.js';
export type { BoardCard, SelectOptions, SelectSkip, Selection } from './select.js';
export { AGGREGATE_BUDGET, DEFAULT_CARD_RUN_LIMIT, criteriaFromNext, criteriaFromPrompt, planCardRun } from './plan.js';
export type { CardRunPlan, CardSkip, PlannedCard } from './plan.js';
//# sourceMappingURL=index.d.ts.map