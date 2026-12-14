/**
 * The read-only unified progress view.
 *
 * `./gather.ts` is the whole module: it joins this plugin's background runs with the
 * board's card snapshot, and renders the short text form. Nothing here starts a run,
 * moves a card or creates one — the view only reads what the two owners already hold.
 */
export { OVERVIEW_COLUMNS, gatherOverview, readBoard, renderOverview } from './gather.js';
export type { BoardRead, Overview, OverviewBoard, OverviewCard, OverviewColumn, OverviewRun } from './gather.js';
//# sourceMappingURL=index.d.ts.map