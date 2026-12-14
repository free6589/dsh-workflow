import type { RoleName } from './types.js';
/**
 * User-visible naming for the workflow progress panel (Issue #22, Phase 2).
 *
 * The stock Web GUI renders a workflow run as `workflow-run` node whose groups are
 * the *exact* `phase` string of each member and whose rows are the member `label`
 * (`@deepseek-ai/dsh-client-ui-workflow-run/lib/client.js:591-640` folds,
 * `WorkflowRunPanel` renders `readablePhase`/`readableMember` verbatim). Nothing in
 * that component maps an internal id to a display name, so every user-visible
 * string must already be final when the plugin records it. This module is that
 * single source of truth, and it exists twice by construction:
 *
 * - the host functions below build `meta.name`, `meta.phases` and the run title;
 * - {@link namingSource} emits the *same* table and the *same* two formatters as
 *   script-realm JS, because the guest script (src/script.ts) is the only place
 *   that knows the per-task index and the current attempt when it calls `agent()`.
 *
 * `test/naming.spec.ts` evaluates the emitted guest source and asserts it agrees
 * with the host functions for a matrix of inputs, so the two copies cannot drift.
 *
 * Rules encoded here (Issue #22, P1-1 / P1-3):
 *
 * - A task group is `任务 1 · <标题>`; the index is the plan position, so it is
 *   stable for the run and unique even when two tasks share a title (the stock
 *   fold keys a group by the whole phase string, so identical titles never merge).
 * - A member is `执行` / `检查` / `规划助手` / `汇总助手`, with `（尝试 2）` appended
 *   from the second attempt on. A leg the run walks more than once carries its
 *   number in the row instead of a bare role word: `规划（第1次）` at the start and
 *   `规划（第2次）` at the first wave boundary, `汇总·第1稿` / `汇总·第2稿` for the
 *   summary gate's drafts. Provider-fallback suffixes (`-r1`), internal task ids
 *   and run ids never appear: the fallback route stays in the report's `routes`
 *   trail, and the internal task id stays in the report's task rows.
 * - Titles longer than {@link TASK_TITLE_DISPLAY_LIMIT} code points are truncated
 *   for the group header; the complete title is still in the report.
 */
/** Languages this plugin ships copy for (the DSH client ships the same two ids). */
export type NamingLanguage = 'zh' | 'en';
/** How planner-generated task titles choose their language. */
export type TaskTitleLanguageMode = 'follow' | 'input' | 'zh' | 'en';
/** Store the active browser locale reported by the authenticated WebUI client. */
export declare function setSyncedWebUiLanguage(value: unknown): NamingLanguage;
/** Most recently reported browser locale, or DSH's English fallback. */
export declare function getSyncedWebUiLanguage(): NamingLanguage | undefined;
/** Detect the dominant Chinese or English script in the user's objective. */
export declare function detectTaskTitleLanguage(value: unknown): NamingLanguage;
/** Resolve one run's naming language without changing its execution language. */
export declare function resolveTaskTitleLanguage(mode: TaskTitleLanguageMode, objective: unknown, webUiLanguage?: NamingLanguage | undefined): NamingLanguage;
/** Lifecycle of one child call, as the panel may word it. */
export type CallState = 'running' | 'ended' | 'failed' | 'cancelled' | 'interrupted';
/** Status of the whole run node (the stock dictionary's closed key set). */
export type RunState = 'running' | 'completed' | 'failed' | 'cancelled' | 'interrupted';
/** Shipped languages, in the order the settings page lists them. */
export declare const NAMING_LANGUAGES: readonly NamingLanguage[];
/**
 * Code points a task title may occupy inside a group header.
 *
 * 24 CJK characters fill the 42%-width `runTitle`/`phaseTitle` row on a 1280px
 * window; longer titles are ellipsised in the header and remain complete in the
 * report (`plan.tasks[].title`).
 */
export declare const TASK_TITLE_DISPLAY_LIMIT = 24;
/** Ellipsis appended to a truncated title (one code point, not three dots). */
export declare const TITLE_ELLIPSIS = "\u2026";
interface NamingCopy {
    /** Workflow name shown where the run itself is named. */
    readonly workflow: string;
    /** Role display names, keyed by the internal role name. */
    readonly roles: Record<RoleName, string>;
    /** Group header template; `{index}` is the 1-based plan position. */
    readonly taskGroup: string;
    /** Attempt suffix template, appended from attempt 2 on. */
    readonly attempt: string;
    /** Numbered title of one planning call; `{n}` is the 1-based call of the leg. */
    readonly plannerCall: string;
    /** Numbered title of one summary draft; `{n}` is the 1-based draft number. */
    readonly synthesisDraft: string;
    /** Phase narration titles used by the guest script's `phase()` calls. */
    readonly phases: Record<'plan' | 'execute' | 'verify' | 'synthesize' | 'answer', string>;
    /** Task-count suffix of the run title; `{n}` is the known task total. */
    readonly tasks: string;
    /**
     * What one finished *child call* is called.
     *
     * A row describes a call, never a task: `agent-end: completed` means the subagent
     * stopped working, so a row may say `检查调用已结束` and must never say `检查通过`
     * (Issue #22, P1-1 semantic red line). The subject is per role because "执行代理
     * 已结束" and "检查调用已结束" are the two sentences a reader needs to tell a
     * worker apart from a verifier at a glance.
     */
    readonly callSubjects: Record<RoleName, string>;
    /** Call lifecycle words appended to {@link callSubjects}. */
    readonly callStates: Record<CallState, string>;
    /** Task verdicts; only a task-level result may produce one of these. */
    readonly taskVerdicts: Record<'verified' | 'failed', string>;
    /** Run-node status words, mirroring the stock dictionary's key set. */
    readonly runStates: Record<RunState, string>;
    /** Group header for a member that declared no phase. */
    readonly unphased: string;
}
/**
 * The two shipped dictionaries.
 *
 * Chinese is the key-set source of truth (the repo's other dictionaries follow the
 * same rule), and `en` carries the same keys with natural English copy — no
 * Chinese appears in the English table.
 */
export declare const NAMING_COPY: Record<NamingLanguage, NamingCopy>;
/**
 * Resolve the copy language from an untrusted value.
 *
 * Only `en` (or an `en-*` tag) selects English; anything else — an absent
 * preference, `zh`, a malformed tag — stays Chinese, which is the shipped default.
 * @param value - candidate language tag.
 * @returns the language to render.
 */
export declare function resolveNamingLanguage(value: unknown): NamingLanguage;
/**
 * Resolve the copy language from the Host's settings projection.
 *
 * The DSH locale plugin owns the settings namespace `locale` and stores the
 * selection in its `preference` field (`@deepseek-ai/dsh-client-locale/lib/index.js:4-14`).
 * If no locale is available (headless/test context before the browser sync), preserve
 * the historical Simplified Chinese fallback; the WebUI sends its actual active locale
 * over the authenticated sync route when the browser is present.
 * @param descriptors - `ctx.settings.describe()` output, or nothing.
 * @returns the language to render.
 */
export declare function namingLanguageFromSettings(descriptors: readonly {
    ns?: unknown;
    value?: unknown;
}[] | undefined): NamingLanguage;
/**
 * Truncate a task title for a group header.
 *
 * Counted in code points, so an emoji or a CJK character costs one unit and a
 * surrogate pair is never split. The result always ends with
 * {@link TITLE_ELLIPSIS} when it was cut, so a reader can tell a short title from
 * a truncated one; the untouched title stays available in the report.
 * @param title - the task title as planned.
 * @param limit - maximum code points before truncation.
 * @returns the display title.
 */
export declare function truncateTaskTitle(title: unknown, limit?: number): string;
/**
 * Build the group header for one task.
 *
 * The 1-based index is part of the header, which is what makes the sequence
 * stable and unique: two tasks whose titles are identical still get two distinct
 * headers, and the stock fold (which keys a group by the exact phase string)
 * therefore renders two groups instead of merging them.
 * @param index - 1-based plan position.
 * @param title - the task title as planned.
 * @param language - copy language.
 * @returns the phase string recorded for every member of that task.
 */
export declare function taskGroupTitle(index: number, title: unknown, language?: NamingLanguage): string;
/**
 * The complete task title, whitespace-collapsed and trimmed.
 *
 * Separate from {@link truncateTaskTitle} on purpose: the group header shows the whole
 * title (Q10(b)), while {@link runTitle} still bounds the run's own name.
 * @param title - the task title as planned.
 * @returns the title to render.
 */
export declare function displayTitle(title: unknown): string;
/**
 * Build the member label for one role call.
 *
 * `attempt` counts from 1, and only a repeated attempt is called out: the first
 * attempt of a worker reads `执行`, its retry reads `执行（尝试 2）`. Planner and
 * synthesizer run once per run, so they never carry an attempt suffix.
 * @param role - internal role name.
 * @param attempt - 1-based attempt number, or 0 for a single call.
 * @param language - copy language.
 * @returns the member label recorded for that child call.
 */
export declare function memberLabel(role: RoleName, attempt?: number, language?: NamingLanguage): string;
/**
 * The suffix the draft a run actually ships carries.
 *
 * The marker is only ever added to the row of the draft that **passed** the summary
 * gate; a draft the gate rejected, and a run that fell back to the deterministic
 * narrative, never carry it. So the suffix states a fact the gate decided — not
 * "the last draft written", which can be a rejected one.
 */
export declare const SYNTHESIS_FINAL_MARK: Record<NamingLanguage, string>;
/**
 * Build the row title for one planning call.
 *
 * A run walks the planning leg more than once — the opening split, then one call
 * at each wave boundary that may fold a new demand into the remaining waves — so
 * the row carries which call it was. `1` is the opening plan; a boundary call is
 * numbered after it. The same string is the child prompt's first line, because the
 * panel derives a child's durable label from that line (`src/team-engine.ts`), and
 * the two must never disagree.
 * @param call - 1-based call number of the planning leg.
 * @param language - copy language.
 * @returns the member label recorded for that child call.
 */
export declare function plannerCallLabel(call: number, language?: NamingLanguage): string;
/**
 * Build the row title for one summary draft.
 *
 * The summary gate writes at most `SUMMARY_MAX_ATTEMPTS` drafts (a first draft and
 * bounded rewrites), and each draft may need its own same-call resubmit — which is
 * the *same* draft, so it keeps the same number. Without the number every draft
 * read `汇总助手` and a reader could not tell draft 1 from draft 2.
 * @param draft - 1-based draft number.
 * @param language - copy language.
 * @param final - whether this is the draft the run ships (the one that passed the
 *   gate). See {@link SYNTHESIS_FINAL_MARK}.
 * @returns the member label recorded for that child call.
 */
export declare function synthesisDraftLabel(draft: number, language?: NamingLanguage, final?: boolean): string;
/**
 * Read one role back out of a user-visible member label.
 *
 * This is the plugin's own inverse of {@link memberLabel}: tests use it to decide
 * which role a fake child is answering, exactly as the real panel lets a user tell
 * them apart. It matches on the rendered name, so a label that lost its role word
 * is reported as unknown instead of being guessed at.
 * @param label - user-visible label.
 * @param language - copy language the label was written in.
 * @returns the role and attempt, or undefined when the label is not ours.
 */
export declare function parseMemberLabel(label: unknown, language?: NamingLanguage): {
    role: RoleName;
    attempt: number;
} | undefined;
/**
 * The workflow's own display name (the run container).
 * @param language - copy language.
 * @returns the name for that language.
 */
export declare function workflowDisplayName(language?: NamingLanguage): string;
/**
 * Name one run as the panel will show it.
 *
 * The task count is appended only when it is known *before* the script runs: the
 * stock panel has no way to retract a number, so a guessed count would be a lie
 * for the whole run. That is the whole of P1-4's "activity counter" rule — the
 * count is a fact the Host holds, never an estimate.
 * @param language - copy language.
 * @param taskCount - caller-supplied task total, or undefined when unknown.
 * @returns the run title.
 */
export declare function runTitle(language: NamingLanguage, taskCount: number | undefined): string;
/**
 * Phase narration title for the guest script's `phase()` calls.
 * @param kind - which phase.
 * @param language - copy language.
 * @returns the title.
 */
export declare function phaseLabel(kind: 'plan' | 'execute' | 'verify' | 'synthesize' | 'answer', language?: NamingLanguage): string;
/**
 * Word one child **call** by its lifecycle state.
 *
 * This is the copy the panel uses for a row, and it is deliberately about the call:
 * `agent-end: completed` yields `执行代理已结束` / `检查调用已结束`, never `执行完成` or
 * `检查通过`. A row that reads as a passed task would be the P1-1 semantic error
 * this function exists to rule out.
 * @param role - internal role name.
 * @param state - lifecycle state of that call.
 * @param language - copy language.
 * @returns the row wording.
 */
export declare function callStateText(role: RoleName, state: CallState, language?: NamingLanguage): string;
/**
 * Word one *task-level* verdict.
 *
 * Only a report task row can supply `verified` / `failed`, so this is the only place
 * a pass word exists: there is no input that would let a call produce it.
 * @param status - the task's status in the report.
 * @param language - copy language.
 * @returns the verdict wording.
 */
export declare function taskVerdictText(status: 'verified' | 'failed', language?: NamingLanguage): string;
/**
 * Word the run node's status.
 *
 * The key set is the stock dictionary's, so a projection of the recorded events and
 * the stock component cannot disagree about which statuses exist.
 * @param state - run status.
 * @param language - copy language.
 * @returns the status wording.
 */
export declare function runStateText(state: RunState, language?: NamingLanguage): string;
/**
 * Header word for members that declared no phase.
 * @param language - copy language.
 * @returns the header.
 */
export declare function unphasedLabel(language?: NamingLanguage): string;
/**
 * The row label of a subagent this plugin did not open.
 *
 * The foreign-child bridge (`src/external.ts`) writes a member row for a child another
 * entrance opened — the `subagent` tool, an agent team, a skill's headless run — and that
 * row is opened before the child's task text is known, so it starts as the plain word for
 * what it is. The row's own `agent-title` record names the work later; this label is what
 * the card header keeps. Deliberately not part of {@link NAMING_COPY}: the guest script
 * never writes it, so it must not enter the generated script realm.
 * @param language - copy language.
 * @returns that row's label, which is also its card header.
 */
export declare function externalSubagentLabel(language?: NamingLanguage): string;
/**
 * Render the naming table and its two formatters as script-realm JS source.
 *
 * The guest script cannot import host code, so this is generated from the single
 * table above — the same pattern `redactionRulesSource()` uses for redaction
 * rules. The emitted helpers must stay byte-for-byte equivalent to
 * {@link truncateTaskTitle}, {@link taskGroupTitle}, {@link memberLabel},
 * {@link plannerCallLabel} and {@link synthesisDraftLabel};
 * `test/naming.spec.ts` evaluates the source and compares the output.
 * @returns the source to interpolate into `WORKFLOW_SCRIPT`.
 */
export declare function namingSource(): string;
export {};
//# sourceMappingURL=naming.d.ts.map