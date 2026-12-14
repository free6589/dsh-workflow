/**
 * Handing a settled run's unfinished work back to the task board.
 *
 * `./cards.ts` turns a report into cards without touching anything; `./board.ts` is the
 * only module that speaks to the board. Keeping them apart is what lets the projection be
 * tested with no board, and the board be tested with no report.
 */
export { buildHandoffCards, CRITERIA_OMITTED_MARKER, DEFAULT_MAX_CARDS, FREEZE_MAX, HARD_MAX_CARDS } from './cards.js';
export type { HandoffCard, HandoffCardInput, HandoffOptions, HandoffPlan, HandoffSkip } from './cards.js';
export { boardOf, createCards, TASK_BOARD_SERVICE } from './board.js';
export type { HandoffDelivery, TaskBoardFace } from './board.js';
//# sourceMappingURL=index.d.ts.map