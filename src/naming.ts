import type { RoleName } from './types.js'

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
export type NamingLanguage = 'zh' | 'en'

/** How planner-generated task titles choose their language. */
export type TaskTitleLanguageMode = 'follow' | 'input' | 'zh' | 'en'

let syncedWebUiLanguage: NamingLanguage | undefined

/** Store the active browser locale reported by the authenticated WebUI client. */
export function setSyncedWebUiLanguage(value: unknown): NamingLanguage {
  const tag = typeof value === 'string' ? value.trim().toLowerCase() : ''
  syncedWebUiLanguage = tag === 'zh' || tag.startsWith('zh-') || tag.startsWith('zh_') ? 'zh' : 'en'
  return syncedWebUiLanguage
}

/** Most recently reported browser locale, or DSH's English fallback. */
export function getSyncedWebUiLanguage(): NamingLanguage | undefined {
  return syncedWebUiLanguage
}

/** Detect the dominant Chinese or English script in the user's objective. */
export function detectTaskTitleLanguage(value: unknown): NamingLanguage {
  if (typeof value !== 'string' || value.trim() === '') return 'zh'
  const han = (value.match(/\p{Script=Han}/gu) ?? []).length
  const latin = (value.match(/[A-Za-z]/g) ?? []).length
  if (han === 0 && latin === 0) return 'zh'
  // English words contain several Latin letters; scale them down against Han characters.
  return han >= latin / 2.5 ? 'zh' : 'en'
}

/** Resolve one run's naming language without changing its execution language. */
export function resolveTaskTitleLanguage(
  mode: TaskTitleLanguageMode,
  objective: unknown,
  webUiLanguage: NamingLanguage | undefined = getSyncedWebUiLanguage(),
): NamingLanguage {
  if (mode === 'zh' || mode === 'en') return mode
  if (mode === 'input') return detectTaskTitleLanguage(objective)
  return webUiLanguage ?? 'en'
}

/** Lifecycle of one child call, as the panel may word it. */
export type CallState = 'running' | 'ended' | 'failed' | 'cancelled' | 'interrupted'

/** Status of the whole run node (the stock dictionary's closed key set). */
export type RunState = 'running' | 'completed' | 'failed' | 'cancelled' | 'interrupted'

/** Shipped languages, in the order the settings page lists them. */
export const NAMING_LANGUAGES: readonly NamingLanguage[] = ['zh', 'en']

/**
 * Code points a task title may occupy inside a group header.
 *
 * 24 CJK characters fill the 42%-width `runTitle`/`phaseTitle` row on a 1280px
 * window; longer titles are ellipsised in the header and remain complete in the
 * report (`plan.tasks[].title`).
 */
export const TASK_TITLE_DISPLAY_LIMIT = 24

/** Ellipsis appended to a truncated title (one code point, not three dots). */
export const TITLE_ELLIPSIS = '…'

interface NamingCopy {
  /** Workflow name shown where the run itself is named. */
  readonly workflow: string
  /** Role display names, keyed by the internal role name. */
  readonly roles: Record<RoleName, string>
  /** Group header template; `{index}` is the 1-based plan position. */
  readonly taskGroup: string
  /** Attempt suffix template, appended from attempt 2 on. */
  readonly attempt: string
  /** Numbered title of one planning call; `{n}` is the 1-based call of the leg. */
  readonly plannerCall: string
  /** Numbered title of one summary draft; `{n}` is the 1-based draft number. */
  readonly synthesisDraft: string
  /** Phase narration titles used by the guest script's `phase()` calls. */
  readonly phases: Record<'plan' | 'execute' | 'verify' | 'synthesize' | 'answer', string>
  /** Task-count suffix of the run title; `{n}` is the known task total. */
  readonly tasks: string
  /**
   * What one finished *child call* is called.
   *
   * A row describes a call, never a task: `agent-end: completed` means the subagent
   * stopped working, so a row may say `检查调用已结束` and must never say `检查通过`
   * (Issue #22, P1-1 semantic red line). The subject is per role because "执行代理
   * 已结束" and "检查调用已结束" are the two sentences a reader needs to tell a
   * worker apart from a verifier at a glance.
   */
  readonly callSubjects: Record<RoleName, string>
  /** Call lifecycle words appended to {@link callSubjects}. */
  readonly callStates: Record<CallState, string>
  /** Task verdicts; only a task-level result may produce one of these. */
  readonly taskVerdicts: Record<'verified' | 'failed', string>
  /** Run-node status words, mirroring the stock dictionary's key set. */
  readonly runStates: Record<RunState, string>
  /** Group header for a member that declared no phase. */
  readonly unphased: string
}

/**
 * The two shipped dictionaries.
 *
 * Chinese is the key-set source of truth (the repo's other dictionaries follow the
 * same rule), and `en` carries the same keys with natural English copy — no
 * Chinese appears in the English table.
 */
export const NAMING_COPY: Record<NamingLanguage, NamingCopy> = {
  zh: {
    workflow: '任务团队',
    roles: { planner: '规划助手', worker: '执行', verifier: '检查', supervisor: '复核', synthesizer: '汇总助手' },
    taskGroup: '任务 {index} · {title}',
    attempt: '{role}（尝试 {n}）',
    plannerCall: '规划（第{n}次）',
    synthesisDraft: '汇总·第{n}稿',
    phases: { plan: '规划', execute: '执行', verify: '检查', synthesize: '汇总', answer: '回答' },
    tasks: '{n} 个任务',
    callSubjects: {
      planner: '规划助手调用',
      worker: '执行代理',
      verifier: '检查调用',
      supervisor: '复核调用',
      synthesizer: '汇总调用',
    },
    callStates: {
      running: '进行中',
      ended: '已结束',
      failed: '失败',
      cancelled: '已取消',
      interrupted: '已中断',
    },
    taskVerdicts: { verified: '任务通过', failed: '任务未通过' },
    runStates: {
      running: '运行中',
      completed: '已完成',
      failed: '失败',
      cancelled: '已取消',
      interrupted: '已中断',
    },
    unphased: '未分阶段',
  },
  en: {
    workflow: 'Task team',
    roles: { planner: 'Planner', worker: 'Execute', verifier: 'Check', supervisor: 'Reviewer', synthesizer: 'Summarizer' },
    taskGroup: 'Task {index} · {title}',
    attempt: '{role} (attempt {n})',
    plannerCall: 'Plan (call {n})',
    synthesisDraft: 'Summarize · draft {n}',
    phases: { plan: 'Plan', execute: 'Execute', verify: 'Verify', synthesize: 'Synthesize', answer: 'Answer' },
    tasks: '{n} tasks',
    callSubjects: {
      planner: 'Planner call',
      worker: 'Execute agent',
      verifier: 'Check call',
      supervisor: 'Reviewer call',
      synthesizer: 'Summarizer call',
    },
    callStates: {
      running: 'running',
      ended: 'ended',
      failed: 'failed',
      cancelled: 'cancelled',
      interrupted: 'interrupted',
    },
    taskVerdicts: { verified: 'Task verified', failed: 'Task not verified' },
    runStates: {
      running: 'Running',
      completed: 'Completed',
      failed: 'Failed',
      cancelled: 'Cancelled',
      interrupted: 'Interrupted',
    },
    unphased: 'Unphased',
  },
}

/** Replace every `{key}` placeholder in one template. */
function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{([a-zA-Z]+)\}/g, (match, key: string) => {
    const value = values[key]
    return value === undefined ? match : value
  })
}

/**
 * Resolve the copy language from an untrusted value.
 *
 * Only `en` (or an `en-*` tag) selects English; anything else — an absent
 * preference, `zh`, a malformed tag — stays Chinese, which is the shipped default.
 * @param value - candidate language tag.
 * @returns the language to render.
 */
export function resolveNamingLanguage(value: unknown): NamingLanguage {
  if (typeof value !== 'string') return 'zh'
  const lowered = value.trim().toLowerCase()
  if (lowered === 'en' || lowered.startsWith('en-') || lowered.startsWith('en_')) return 'en'
  return 'zh'
}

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
export function namingLanguageFromSettings(
  descriptors: readonly { ns?: unknown, value?: unknown }[] | undefined,
): NamingLanguage {
  if (descriptors === undefined) return 'zh'
  for (const descriptor of descriptors) {
    if (descriptor.ns !== 'locale') continue
    const value = descriptor.value
    if (typeof value !== 'object' || value === null) return 'zh'
    const preference = (value as { preference?: unknown }).preference
    if (typeof preference !== 'string' || preference.trim() === '') return 'zh'
    const tag = preference.trim().toLowerCase()
    return tag === 'zh' || tag.startsWith('zh-') || tag.startsWith('zh_') ? 'zh' : 'en'
  }
  return 'zh'
}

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
export function truncateTaskTitle(title: unknown, limit: number = TASK_TITLE_DISPLAY_LIMIT): string {
  const text = typeof title === 'string' ? title.trim() : ''
  const characters = Array.from(text)
  const bounded = Math.max(1, Math.trunc(Number.isFinite(limit) ? limit : TASK_TITLE_DISPLAY_LIMIT))
  if (characters.length <= bounded) return characters.join('')
  return characters.slice(0, bounded).join('') + TITLE_ELLIPSIS
}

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
export function taskGroupTitle(index: number, title: unknown, language: NamingLanguage = 'zh'): string {
  const copy = NAMING_COPY[language]
  const position = Number.isFinite(index) && index > 0 ? Math.trunc(index) : 1
  // Q10(b): the group header is not truncated any more. The task name is the one
  // thing a reader needs in full, and the panel wraps it instead of cutting it; the
  // run title keeps its own 80-character bound (`runTitle`), which is where a length
  // limit still belongs.
  return fill(copy.taskGroup, { index: String(position), title: displayTitle(title) })
}

/**
 * The complete task title, whitespace-collapsed and trimmed.
 *
 * Separate from {@link truncateTaskTitle} on purpose: the group header shows the whole
 * title (Q10(b)), while {@link runTitle} still bounds the run's own name.
 * @param title - the task title as planned.
 * @returns the title to render.
 */
export function displayTitle(title: unknown): string {
  const text = typeof title === 'string' ? title.trim() : ''
  return text.replace(/\s+/g, ' ')
}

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
export function memberLabel(role: RoleName, attempt: number = 0, language: NamingLanguage = 'zh'): string {
  const copy = NAMING_COPY[language]
  const base = copy.roles[role] ?? role
  const count = Number.isFinite(attempt) ? Math.trunc(attempt) : 0
  if (count <= 1) return base
  if (role === 'planner' || role === 'synthesizer') return base
  return fill(copy.attempt, { role: base, n: String(count) })
}

/**
 * The suffix the draft a run actually ships carries.
 *
 * The marker is only ever added to the row of the draft that **passed** the summary
 * gate; a draft the gate rejected, and a run that fell back to the deterministic
 * narrative, never carry it. So the suffix states a fact the gate decided — not
 * "the last draft written", which can be a rejected one.
 */
export const SYNTHESIS_FINAL_MARK: Record<NamingLanguage, string> = { zh: '（定稿）', en: ' (final)' }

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
export function plannerCallLabel(call: number, language: NamingLanguage = 'zh'): string {
  const copy = NAMING_COPY[language]
  const position = Number.isFinite(call) && call > 1 ? Math.trunc(call) : 1
  return fill(copy.plannerCall, { n: String(position) })
}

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
export function synthesisDraftLabel(draft: number, language: NamingLanguage = 'zh', final = false): string {
  const copy = NAMING_COPY[language]
  const position = Number.isFinite(draft) && draft > 1 ? Math.trunc(draft) : 1
  return fill(copy.synthesisDraft, { n: String(position) }) + (final ? SYNTHESIS_FINAL_MARK[language] : '')
}

/**
 * A numbered name as a matcher: `{n}` becomes the captured number, and one trailing
 * bracketed word is allowed and ignored.
 *
 * The trailing group is the seam for the undecided final-draft marker: once it
 * exists, `汇总·第2稿（定稿）` must still parse to the same role and draft, so the
 * parser accepts it before the wording is even chosen.
 * @param template - a copy template carrying `{n}`.
 * @returns the anchored matcher.
 */
function numberedNamePattern(template: string): RegExp {
  const NUM = '\u0000'
  const escaped = template
    .replace(/\{n\}/g, NUM)
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .split(NUM)
    .join('(\\d+)')
  return new RegExp('^' + escaped + '(?:\\s*[（(][^（()）]*[)）])?$')
}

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
export function parseMemberLabel(
  label: unknown,
  language: NamingLanguage = 'zh',
): { role: RoleName, attempt: number } | undefined {
  if (typeof label !== 'string') return undefined
  const copy = NAMING_COPY[language]
  const roles: RoleName[] = ['planner', 'worker', 'verifier', 'supervisor', 'synthesizer']
  // The two legs a run walks more than once name their call instead of their role,
  // so `规划（第2次）` and `汇总·第2稿` are read here rather than by the attempt
  // suffix below. The bare names stay first, because every history row and every
  // single-call leg still reads `规划助手` / `汇总助手`.
  const numbered: Partial<Record<RoleName, readonly RegExp[]>> = {
    planner: [numberedNamePattern(copy.plannerCall)],
    synthesizer: [numberedNamePattern(copy.synthesisDraft)],
  }
  for (const role of roles) {
    const base = copy.roles[role]
    if (label === base) return { role, attempt: 1 }
    const patterns = numbered[role]
    if (patterns !== undefined && patterns.some(pattern => pattern.test(label))) return { role, attempt: 1 }
    if (!label.startsWith(base)) continue
    const rest = label.slice(base.length)
    // Build the attempt pattern from the *copy*, not from a hand-written regex: the
    // number is a placeholder so it survives the escaping pass below.
    const DIGITS = '\u0000'
    // `rest` is what follows the role word, so the attempt template contributes
    // only its own suffix (`（尝试 2）`), not the role it also carries.
    const escaped = fill(copy.attempt.replace('{role}', ''), { role: base, n: DIGITS })
      .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      .split(DIGITS)
      .join('(\\d+)')
    if (!new RegExp('^' + escaped + '$').test(rest)) continue
    const digits = rest.match(/\d+/)
    return { role, attempt: digits === null ? 1 : Number(digits[0]) }
  }
  return undefined
}

/**
 * The workflow's own display name (the run container).
 * @param language - copy language.
 * @returns the name for that language.
 */
export function workflowDisplayName(language: NamingLanguage = 'zh'): string {
  return NAMING_COPY[language].workflow
}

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
export function runTitle(language: NamingLanguage, taskCount: number | undefined): string {
  const name = workflowDisplayName(language)
  if (taskCount === undefined || !Number.isFinite(taskCount)) return name
  const count = Math.trunc(taskCount)
  if (count <= 0) return name
  return `${name} · ${fill(NAMING_COPY[language].tasks, { n: String(count) })}`.slice(0, 80)
}

/**
 * Phase narration title for the guest script's `phase()` calls.
 * @param kind - which phase.
 * @param language - copy language.
 * @returns the title.
 */
export function phaseLabel(
  kind: 'plan' | 'execute' | 'verify' | 'synthesize' | 'answer',
  language: NamingLanguage = 'zh',
): string {
  return NAMING_COPY[language].phases[kind]
}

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
export function callStateText(role: RoleName, state: CallState, language: NamingLanguage = 'zh'): string {
  const copy = NAMING_COPY[language]
  const subject = copy.callSubjects[role] ?? role
  const word = copy.callStates[state] ?? copy.callStates.running
  return language === 'en' ? `${subject} ${word}` : `${subject}${word}`
}

/**
 * Word one *task-level* verdict.
 *
 * Only a report task row can supply `verified` / `failed`, so this is the only place
 * a pass word exists: there is no input that would let a call produce it.
 * @param status - the task's status in the report.
 * @param language - copy language.
 * @returns the verdict wording.
 */
export function taskVerdictText(status: 'verified' | 'failed', language: NamingLanguage = 'zh'): string {
  return NAMING_COPY[language].taskVerdicts[status]
}

/**
 * Word the run node's status.
 *
 * The key set is the stock dictionary's, so a projection of the recorded events and
 * the stock component cannot disagree about which statuses exist.
 * @param state - run status.
 * @param language - copy language.
 * @returns the status wording.
 */
export function runStateText(state: RunState, language: NamingLanguage = 'zh'): string {
  return NAMING_COPY[language].runStates[state]
}

/**
 * Header word for members that declared no phase.
 * @param language - copy language.
 * @returns the header.
 */
export function unphasedLabel(language: NamingLanguage = 'zh'): string {
  return NAMING_COPY[language].unphased
}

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
export function externalSubagentLabel(language: NamingLanguage = 'zh'): string {
  return language === 'en' ? 'Subagent' : '子代理'
}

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
export function namingSource(): string {
  return `const NAMING_COPY = ${JSON.stringify(NAMING_COPY)};
const NAMING_LANGUAGE = (function (value) {
  const tag = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (tag === 'en' || tag.indexOf('en-') === 0 || tag.indexOf('en_') === 0) return 'en';
  return 'zh';
})(args && args.naming ? args.naming.language : '');
const NAMING = NAMING_COPY[NAMING_LANGUAGE];
const NAMING_TITLE_LANGUAGE = (function (value, fallback) {
  const tag = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (tag === 'en' || tag.indexOf('en-') === 0 || tag.indexOf('en_') === 0) return 'en';
  if (tag === 'zh' || tag.indexOf('zh-') === 0 || tag.indexOf('zh_') === 0) return 'zh';
  return fallback;
})(args && args.naming ? args.naming.taskTitleLanguage : '', NAMING_LANGUAGE);
const NAMING_TITLE_LIMIT = ${TASK_TITLE_DISPLAY_LIMIT};
const NAMING_ELLIPSIS = ${JSON.stringify(TITLE_ELLIPSIS)};
const NAMING_FINAL_MARK = ${JSON.stringify(SYNTHESIS_FINAL_MARK)};

function namingFill(template, values) {
  return template.replace(/\\{([a-zA-Z]+)\\}/g, function (match, key) {
    return values[key] === undefined ? match : values[key];
  });
}

function namingTruncate(title) {
  const text = typeof title === 'string' ? title.trim() : '';
  const characters = Array.from(text);
  if (characters.length <= NAMING_TITLE_LIMIT) return characters.join('');
  return characters.slice(0, NAMING_TITLE_LIMIT).join('') + NAMING_ELLIPSIS;
}

function displayTitle(title) {
  const text = typeof title === 'string' ? title.trim() : '';
  return text.replace(/\\s+/g, ' ');
}

function taskGroupTitle(index, title) {
  const position = index > 0 ? Math.trunc(index) : 1;
  return namingFill(NAMING.taskGroup, { index: String(position), title: displayTitle(title) });
}

function memberLabel(role, attempt) {
  const base = NAMING.roles[role] || role;
  const count = typeof attempt === 'number' && isFinite(attempt) ? Math.trunc(attempt) : 0;
  if (count <= 1) return base;
  if (role === 'planner' || role === 'synthesizer') return base;
  return namingFill(NAMING.attempt, { role: base, n: String(count) });
}

function plannerCallLabel(call) {
  const position = typeof call === 'number' && isFinite(call) && call > 1 ? Math.trunc(call) : 1;
  return namingFill(NAMING.plannerCall, { n: String(position) });
}

function synthesisDraftLabel(draft, final) {
  const position = typeof draft === 'number' && isFinite(draft) && draft > 1 ? Math.trunc(draft) : 1;
  return namingFill(NAMING.synthesisDraft, { n: String(position) })
    + (final === true ? NAMING_FINAL_MARK[NAMING_LANGUAGE] : '');
}

function phaseLabel(kind) {
  return NAMING.phases[kind] || NAMING.phases.execute;
}`
}
