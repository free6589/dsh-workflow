// Browser half of dsh-workflow: the Settings → Plugins → "DSH Workflow" page.
//
// Why this file exists at all (measured, t32): the Host serves this plugin's
// namespace (`settings/describe` → ns "dsh-workflow", autoGenerate: true, 16 volatile
// top-level keys out of 18 accepted — `toolName` and `configVersion` are plain, so the
// runtime projection drops them) but the stock web client renders *no* page for a namespace on its own. Every
// feature ships a client bundle that registers a `plugins.item` tab and is kept alive by
// `configForms.whileServed([ns])`, so without one the plugin is invisible in the GUI
// (this was NR-7). The file is a browser module in the host's `__ModuleLoader__` format:
// plain ESM would load without registering and be rejected.
//
// Copy is single-locale and novice-oriented (v6, 2026-11-01). The language is *not*
// sniffed from `navigator`: every string resolves through the composition's own locale
// plugin (`@deepseek-ai/dsh-client-locale`), the same source that drives
// Settings → General → Language and `<html lang>`. Two mechanisms, both from that
// package: `ctx.locale.register(ns, { zh, en })` publishes this plugin's dictionary, and
// a slot registration carrying `locale: NS` receives the framework's `t` seat, which the
// renderer re-derives whenever the locale revision moves (so a language switch repaints
// the open page, the card title and the one-line summary without a reload). `t` is a
// hard product of that plugin, so it stays out of `inject`: the page must not fail to
// mount in a composition without a locale service. Only one language is ever rendered:
// every visible string goes through `t(key)`, and raw field keys are never shown
// (they survive only as `data-field` DOM attributes for tests).
window.__ModuleLoader__.load({
  id: 'dsh-workflow',
  factory: (require) => {
    const module = { exports: {} }
    const exports = module.exports
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useMemo, useRef, useSyncExternalStore } = React

    const NS = 'dsh-workflow'

    // T5 simplified surface (user mock settings-simple-mock.html): the page shows
    // only the switches the mock carries — total switch, auto/full mode, the five
    // role chains and the two advanced numbers. Everything else stays in the
    // profile patch / schema defaults and is left untouched by save.
    const READ_ONLY = []

    // The default self-iteration template. Kept as a literal because this bundle is
    // hand-written JavaScript with no host import; test/client.spec.ts pins it
    // byte-identical against DEFAULT_ITERATE_TEMPLATE in src/config.ts.
    const DEFAULT_ITERATE_TEMPLATE = [
      "# RSI heartbeat — self-iteration round",
      "",
      "Delivered by an Automation task (source.kind = \"schedule\"), not by the operator.",
      "Nobody answers inside this turn: do not ask, do not wait for approval. Decide,",
      "do one bounded round, record it, end the turn.",
      "",
      "## Pick the topic (two sources, POOL first)",
      "",
      "1. POOL first: read `.rsi/POOL.md` and take the highest-priority item that is not",
      "   DONE. Its anchors are the requirement; do not re-derive what it already names.",
      "2. Only when the POOL has nothing actionable, fall through in this order: open",
      "   TODO and FAIL rows in `.rsi/STATE.md` and `.rsi/LOG.md`, then open GitHub",
      "   issues, then research notes or papers that name a defect in this repository.",
      "",
      "At least one item lands per round. A round that lands nothing is a STOP, not an",
      "empty round: say why and end.",
      "",
      "## Size the change before starting",
      "",
      "- Small fix (one file, no public surface, no behavior change): implement it",
      "  directly. No research round, no new document.",
      "- Big change (new feature, cross-file behavior, public surface, or anything the",
      "  POOL has not approved): first record a RESEARCH entry in",
      "  `docs/knowledge/RESEARCH.md` with measured facts and file anchors, and get the",
      "  item approved in `.rsi/POOL.md`. Without that approval it is not this round's",
      "  work.",
      "- Never cite a paper, benchmark, issue or upstream commit you did not read. No",
      "  invented references, no invented numbers; an unverified claim is HYPOTHESIS.",
      "",
      "## Execute R1–R6",
      "",
      "R1 read AGENTS.md, PROTOCOL, STATE, LOG, HANDOFF and CHANGELOG.",
      "R2 update the pool, then pick exactly one theme by its priority order.",
      "R3 implement only that theme.",
      "R4 self-test: the change fails before and passes after; no test is weakened.",
      "R5 write the round report in `.rsi/ROUND.md` with evidence paths and NOT_RUN items.",
      "R6 do not commit, tag or publish on your own; the operator's release path does.",
      "",
      "## Triple review before calling the round done",
      "",
      "1. Self-review the diff against the round's theme: nothing unrelated, no secret,",
      "   no new runtime dependency without a recorded reason.",
      "2. `npm run ci` green and `npm run verify:lib` byte-identical.",
      "3. A live check on a copied profile (never the operator's profile), transcript",
      "   saved under `.rsi/evidence/round-NNN/` with credentials redacted.",
      "",
      "A review that cannot run is recorded as NOT_RUN with the reason. Never claim a",
      "live result that was not observed.",
      "",
      "## Four brakes (stop, do not negotiate)",
      "",
      "1. `.rsi/STOP` exists: stop, open nothing.",
      "2. The previous round is unclosed, or tracked files are dirty: do not open a new",
      "   round; say what is unclosed in one or two sentences and end the turn.",
      "3. Two consecutive rounds landed nothing: stop and report.",
      "4. The day's round or token budget is spent: stop; the next heartbeat decides again.",
      "",
      "## Forbidden zones",
      "",
      "- No API keys, tokens, cookies, passwords or private keys in source, tests, docs,",
      "  commits, logs or evidence; redact before saving.",
      "- No force-push, no moving or overwriting a published tag, no rewriting shared",
      "  history.",
      "- No changes to the DSH core repository or to another profile: this repository only.",
      "- No weakening of tests, CI or release checks to make a round pass.",
      "- No npm publish, release or repository-visibility change without explicit",
      "  authorization.",
    ].join('\n')

    const FIELDS = [
      // Total switch (mock “总开关”): `off` means normal chat until the session
      // turns workflow mode on; the session toggle overrides this default.
      { key: 'workflowDefault', group: 'mode', kind: 'enum', options: ['off', 'on'], def: 'off' },
      { key: 'taskTitleLanguage', group: 'mode', kind: 'enum', options: ['follow', 'input', 'zh', 'en'], def: 'follow' },
      // The two advanced numbers (mock “高级”): documented engine-hook limits.
      // Bounds mirror HARD_LIMITS.maxConcurrency / maxTasks (100) and
      // DEFAULT_MAX_CONCURRENCY / DEFAULT_MAX_TASKS (10); test/client.spec.ts
      // pins both against `src/config.ts`.
      { key: 'maxConcurrency', group: 'limits', kind: 'number', min: 1, max: 100, def: 10 },
      { key: 'maxTasks', group: 'limits', kind: 'number', min: 1, max: 100, def: 10 },
      // Q8: the guardian model — a single route, not a chain. The def is the
      // empty route the schema defaults to; a blank model saves as "no
      // adjudication" and resolveConfig treats the key as unset, so an
      // untouched page changes nothing about how runs behave.
      { key: 'guardianModel', group: 'roles', kind: 'model', def: { provider: '', model: '' } },
      // Run deadline in milliseconds: 0 = unlimited (no timer is armed).
      // max is Number.MAX_SAFE_INTEGER (no practical cap); the number widget
      // below steps within [min, max] and the schema rejects out-of-range input.
      { key: 'timeoutMs', group: 'limits', kind: 'number', min: 0, max: Number.MAX_SAFE_INTEGER, def: 0 },
      // Per child-call stall budget (minutes on the page, ms stored): the script races
      // every agent() against it and settles a loser as a timeout of that attempt.
      // Default 120 min, ceiling 120 min; floor 1 s keeps the timer a signal.
      { key: 'childTimeoutMs', group: 'limits', kind: 'number', min: 1000, max: 7200000, def: 7200000 },
      // Mid-run replan (L2): a message sent while a run is working is answered at
      // once and folded into the live plan at the next wave boundary. On by default
      // (manual item Sec.2-2: the main session must always be able to talk); the
      // cost is one planner-route call per boundary, at most min(waves, 4) per run,
      // and only when a message arrives mid-run. Same boolean-switch shape as
      // `loopEnabled`.
      { key: 'replan', group: 'loop', kind: 'boolean', def: true },
      // Cross-run write overlap (P1-8): off by default, and off is exact — with the
      // switch unset nothing is recorded or compared. On, a run whose declared write
      // paths overlap a run still in progress is named in its run view and in the
      // plugin log; nothing is blocked or queued, and a run that declares no write
      // paths is never compared. The page only states that; the Host owns the warn.
      { key: 'warnOnCrossRunWriteOverlap', group: 'loop', kind: 'boolean', def: false },
      // Rate-limit switching (Sec.3-2): the one failure class the operator named,
      // as a checkbox. On = the built-in policy (a 429 advances the chain); off =
      // the six other classes still advance and the 429 keeps its route.
      { key: 'switchOnRateLimit', group: 'roles', kind: 'boolean', def: true },
      // Verification tier (P1-7): one rule for every criterion was the problem — a typo
      // fix and a data migration were held to the same standard. `evidence` (the
      // default) is that old rule: every criterion needs its own verifier evidence.
      // `structural` lets one distinct passing command the verifier ran (exit 0) stand
      // in for a narrative it could not inspect, one command per criterion. Neither
      // value turns verification off: verdict, met, evidence and execution checks stay.
      { key: 'verificationLevel', group: 'roles', kind: 'enum', options: ['evidence', 'structural'], def: 'evidence' },
      // Repeat runs (the loop keys): one full run per round, so the round cap and
      // the fail streak are the quota envelope. Bounds mirror HARD_LIMITS
      // (loopMaxRounds 100, loopFailStreak 20, loopIntervalMin 10080 = seven days)
      // and the defaults 10 / 3 / 0; 0 minutes asks for the loop's floor, not
      // "start immediately". test/client.spec.ts pins all three against `src/config.ts`.
      { key: 'loopEnabled', group: 'loop', kind: 'boolean', def: false },
      { key: 'loopMaxRounds', group: 'loop', kind: 'number', min: 1, max: 100, def: 10 },
      { key: 'loopFailStreak', group: 'loop', kind: 'number', min: 1, max: 20, def: 3 },
      { key: 'loopIntervalMin', group: 'loop', kind: 'number', min: 0, max: 10080, def: 0 },
      // Self-iteration heartbeat: the interval mirrors the loop's, and the template
      // is the whole prompt stored in the `RSI heartbeat` Schedule task. The bound
      // mirrors MAX_LOOP_PROMPT_CHARS in src/loop.ts (4000); the default is pinned
      // against DEFAULT_ITERATE_TEMPLATE in src/config.ts by test/client.spec.ts.
      // A whitespace-only template is legal and falls back to the built-in default
      // when the switch arms a heartbeat.
      { key: 'iterateIntervalMin', group: 'iterate', kind: 'number', min: 0, max: 10080, def: 0 },
      { key: 'iterateTemplate', group: 'iterate', kind: 'textarea', max: 4000, def: DEFAULT_ITERATE_TEMPLATE },
    ]

    // T5: the switchable-class picker is gone with `switchOn` (fixed internal
    // policy since T4); chains still switch on the built-in policy.
    // T5: five visible role chains (mock “执行模型”: 拆活/干活/检查/收尾/复核).
    // Every other role surface is unchanged: CHAIN_LIMIT / ROUTE_FIELD_LIMIT /
    // per-route cap bounds still mirror src/config.ts and are pinned by tests.
    const ROLES = ['planner', 'worker', 'verifier', 'supervisor', 'synthesizer']

    const CHAIN_LIMIT = 50
    const ROUTE_FIELD_LIMIT = 120

    /**
     * The keys this build no longer accepts, so the page can name a leftover one (D-155).
     *
     * A duplicate of `REMOVED_CONFIG_KEYS` in `src/config.ts` because this file is a
     * browser bundle: it cannot import the Host's TypeScript, and the JSON payload the
     * host sends carries no such list. `test/client.spec.ts` pins the two lists equal
     * item by item in both directions, so a key removed on one side cannot go unnamed on
     * the other. The behaviour they describe is "ignore and say so": the load log warns
     * once per leftover key and the page repeats it under the form.
     */
    const REMOVED_KEYS = [
      'enforceGate', 'gateRequired', 'gateScope', 'gatePreset', 'answerStrategy',
      'triageAsk', 'triageModel', 'triageClassifier', 'triageFollowupAsFast',
      'instantReceipt', 'humanSummary', 'showDiagnostics', 'historyTurns', 'historyChars',
      'maxQueuedMessages', 'maxRetries', 'maxActiveRuns', 'maxActiveRunsTotal',
      'subagentProvider', 'switchOn', 'recordRuns', 'recordLimit', 'showProgress',
      'mode', 'grokDefault', 'legacyGate',
    ]
    // Per-route in-flight ceiling: blank means unlimited. Mirrors
    // HARD_LIMITS.routeInFlight in src/config.ts; test/client.spec.ts pins the parity.
    const ROUTE_INFLIGHT_MIN = 1
    const ROUTE_INFLIGHT_MAX = 64

    const GROUPS = ['mode', 'roles', 'limits', 'loop', 'iterate']

    /**
     * Upgrade card facts, pinned by `test/update-entry.spec.ts`.
     *
     * The card on the settings page shows the installed plugin version and the
     * newest known release side by side; the upgrade itself reuses the existing
     * plugin-install channel (`dsh plugin add`), never a second installer.
     * `PLUGIN_VERSION` is the shipped version (release task bumps it with
     * package.json); `UPDATE_LATEST` is that same shipped version, frozen into the
     * bundle at build time — it is not fetched and never moves on its own, which is
     * what keeps the page from phoning home. Both must stay plain `X.Y.Z` strings
     * (see `isVersion`).
     */
    const PLUGIN_VERSION = '1.3.28'
    const UPDATE_LATEST = '1.3.28'
    const UPDATE_COMMAND = 'dsh plugin --profile <profile> add github:free6589/dsh-workflow#v' + UPDATE_LATEST
    /**
     * Whether the shipped version is the newest known release.
     *
     * The card used to print two numbers and leave the comparison to the reader —
     * which is the "有什么升级的按钮" complaint in a quieter form (manual item
     * Sec.2-4). The verdict is derived here, next to the two constants it compares,
     * so the page and the tests cannot disagree about it.
     */
    const UPDATE_UP_TO_DATE = PLUGIN_VERSION === UPDATE_LATEST
    // ---------------------------------------------------------------------------
    // Dictionaries. Keys are the contract between this table and every render site;
    // test/client.spec.ts fails the suite when the two locales disagree about a key.
    // Both locales are mandatory: `ctx.locale.register` requires the shipped pair, and
    // the locale plugin's own fallback chain terminates at `en`.
    //
    // Single-locale rule (v6): every visible string comes from exactly one `t(key)`
    // call in the active language. No key is ever rendered raw, no Chinese/English
    // mixing, no parenthesised bilingual text. Every key exists in both dicts with
    // actually different prose (pinned by test/client.spec.ts).
    // ---------------------------------------------------------------------------

    const EN = {
      'card.title': 'DSH Workflow',
      // Left-column entry in the Host's own Settings panel (same page as the card).
      'section.label': 'Workflow',
      'card.summary': 'Defaults for the DSH Workflow: what a session reports before /workflow, five role chains, the limits, and whether it repeats.',

      'page.intro': 'How workflow works for you.',

      // Live one-line status under the intro, derived from the current draft. It
      // states a reporting default, not a routing decision: `workflowDefault` is the
      // value a session with no `/workflow` record reports, and only that session's
      // own record lets the intake accept a block (src/user-source.ts).
      'status.off': 'Off — what a session reports before /workflow',
      'status.off.detail': 'A session that has not run /workflow reports this, and the block intake takes no work there: the model cannot open a reviewed block. Messages themselves never become a workflow.',
      'status.on': 'On — what a session reports before /workflow',
      'status.on.detail': 'A reported default, nothing more: opening a reviewed block still needs the session to run /workflow on itself.',

      'group.mode': 'Session default',
      'group.limits': 'How much effort',
      'group.roles': 'Who does what',
      'group.loop': 'Repeat runs',
      'group.iterate': 'Self-iteration',

      // T5 visible-field labels only (no hints, no Danger, no read-only).
      'field.workflowDefault': 'Default before /workflow',
      'field.taskTitleLanguage': 'Task title language',
      'field.taskTitleLanguage.hint': 'Affects planner-generated task names only. Follow the active WebUI language, detect the language of your request, or pin Chinese/English.',
      'field.maxConcurrency': 'Jobs at once',
      'field.maxTasks': 'Splits per job',
      'field.timeoutMs': 'Run deadline (minutes)',
      'field.timeoutMs.hint': 'Default unlimited (0 = no timer is armed). 0 = no limit; set minutes for a deadline.',
      'field.childTimeoutMs': 'One call at most (minutes)',
      'field.childTimeoutMs.hint': 'Default 120 minutes. One agent() call runs this long before the run stops waiting on it; the Guardian stall budget follows this number too; the run deadline still caps the whole run.',
      // Q8: the guardian judge — a single model, first in the roles group.
      'field.guardianModel': 'Guardian (stall judge)',
      'field.guardianModel.hint': 'Judges a stalled child before it is killed: wait extends by 5 minutes at most twice, never past the run deadline. Empty = off, a timed-out call fails straight to retry.',
      'field.loopEnabled': 'Repeat by default',
      // The value is stored and validated but no automatic driver reads it yet (see the
      // comment at src/index.ts:1047). Saying so is the difference between a switch and a
      // promise: the composer toggle is what opens a loop today.
      'field.loopEnabled.hint': 'Stored as this deployment\'s default and validated on every load, but nothing opens a loop automatically yet: the repeat switch in the composer is what actually starts one. Turn this on to record the intent for the driver, not to start anything.',
      'field.replan': 'Join a running plan (mid-run)',
      'field.replan.hint': 'On by default. A message sent while a run is working is answered at once and joins that run at the next wave boundary; settled work is never redone. Turn it off to give every message its own round.',
      'field.switchOnRateLimit': 'Switch model on 429',
      'field.switchOnRateLimit.hint': 'On by default: a rate-limited (429) route advances to the next model in the chain. Off: only the other failure classes advance, and a 429 keeps the route for the task retry.',
      // Verification tier (P1-7) and the cross-run write overlap switch (P1-8): the two
      // knobs the schema already accepts, in the same words the README table uses.
      'field.verificationLevel': 'How strict checking is',
      'field.verificationLevel.hint': 'Default: every criterion needs its own evidence. The other level lets one command the verifier ran and that exited 0 stand in for a criterion it could not inspect itself — one command per criterion. Neither level turns verification off.',
      'field.warnOnCrossRunWriteOverlap': 'Warn when runs share a folder',
      'field.warnOnCrossRunWriteOverlap.hint': 'Off by default. On, a run whose declared write paths overlap a run still in progress is named in its run view and the plugin log — nothing is blocked or queued, and a run that declares no write paths is never compared.',
      'field.loopMaxRounds': 'Rounds at most',
      'field.loopFailStreak': 'Stop after failed rounds',
      'field.loopIntervalMin': 'Minutes between rounds',
      'field.iterateIntervalMin': 'Minutes between rounds',
      'field.iterateTemplate': 'Heartbeat prompt template',
      'field.iterateTemplate.hint': 'Stored in the profile; the Self-iterate switch arms a heartbeat with this text. Empty falls back to the built-in default. An edit reaches a heartbeat that is already running only when you turn the switch off and on again.',

      'option.workflowDefault.off': 'Off',
      'option.workflowDefault.on': 'On',
      'option.taskTitleLanguage.follow': 'Follow WebUI',
      'option.taskTitleLanguage.input': 'Detect from request',
      'option.taskTitleLanguage.zh': 'Chinese',
      'option.taskTitleLanguage.en': 'English',
      'option.loopEnabled.off': 'Off',
      'option.loopEnabled.on': 'On',
      'option.replan.off': 'Off',
      'option.replan.on': 'On',
      // Two levels of evidence; the select shows these instead of the raw option ids.
      'option.verificationLevel.evidence': 'Every criterion needs evidence',
      'option.verificationLevel.structural': 'A passing command may stand in',

      'role.planner': '1 · Break it down',
      'role.worker': '2 · Do the work',
      'role.verifier': '3 · Check it',
      'role.supervisor': '4 · Review',
      'role.synthesizer': '5 · Wrap it up',

      'roles.count': '{count}/{limit} backups',
      'roles.countOne': '{count}/{limit} backup',
      'roles.add': '+ Add a backup',
      'roles.remove': 'Remove',
      'roles.capPlaceholder': 'Cap…',
      'roles.capLabel': 'per-run cap',
      // Empty chain = inherit: use the model you are talking to.
      'roles.empty': 'Empty = follows this chat, no backup set',
      'roles.providerPlaceholder': 'Pick a channel…',
      'roles.modelPlaceholder': 'Pick a model…',
      'roles.providerLabel': 'Channel',
      'roles.modelLabel': 'Model',
      'roles.manualProvider': 'or type a channel…',
      'roles.manualModel': 'or type a model id…',
      'roles.noModels': 'This channel lists no models',
      'roles.noCatalog': 'No model list from the runtime — type it by hand.',

      'warn.emptyCap.title': 'All caps are blank: nothing will ever yield.',
      'warn.emptyCap.detail': 'This chain has 2+ routes but every cap is blank = unlimited = never yields; only a capped route yields when full inside one workflow run, and counts are never shared across runs. This is a heads-up, not a block: saving still works.',
      'warn.limit.title': 'A saved limit is over the hard maximum.',
      'warn.limit.detail': '{field} is saved as {live}, over the hard maximum {cap}. The plugin runs it clamped to {cap} and said so in its log, so the tool stays usable — save {cap} or lower here and this notice goes away.',
      'warn.removed.title': 'This patch still carries keys this build removed.',
      'warn.removed.detail': '{key} was removed in an earlier release, so any saved value for it is ignored — nothing else in this row changes and the plugin loads normally. The load log names it too. Delete that line from the profile patch when convenient, or leave it: it does nothing either way.',

      'action.save': 'Save',
      'action.saving': 'Saving…',
      'action.discard': 'Discard',
      'unit.jobs': 'jobs',
      'unit.tasks': 'tasks',
      'unit.ms': 'ms · 0 = unlimited',
      // Q9: the deadline is edited in minutes and stored in milliseconds.
      'unit.deadlineMinutes': 'min · 0 = no limit',
      'unit.childMinutes': 'min',
      'unit.rounds': 'rounds',
      'unit.failures': 'in a row',
      // 0 is not "start immediately": it asks for the loop's own floor (the larger of
      // 60 minutes and one worst-case round), so the unit has to say so on the page —
      // the README table says the same thing in the same words.
      'unit.minutes': "min · 0 = the loop's floor",
      // One retry of the mirror read: the only recovery a failed `describe()` has.
      'action.retry': 'Try again',
      'action.decrease': 'Decrease',
      'action.increase': 'Increase',

      'status.saved': 'Saved — takes effect on the next message.',
      'status.refused': 'Not saved. If a row is highlighted, fix it; if nothing is highlighted, the settings changed elsewhere — the values above are the new ones, so check them and save again.',
      'status.readOnly': 'Read-only: the Host refuses writes to this plugin settings, so these values are what runs but cannot be changed from this page.',
      'status.writeFailed': 'Not saved — tap save once more ({message})',
      'status.loading': 'Loading…',
      'status.loadError': 'Could not read the settings from the Host: {message}',
      'status.unavailable': 'The Host does not serve the dsh-workflow settings namespace (is the plugin active?)',
      'status.revision': 'revision {revision}',

      // --- The "进度" conversation tab: one flowchart (flowchart contract §5) ---
      'view.progress': 'Progress',
      // The header: which of the five things the run is.
      'progress.chip.waiting': 'Waiting for you',
      'progress.chip.running': 'Running',
      'progress.chip.done': 'Done',
      'progress.chip.failed': 'Not passed',
      'progress.chip.cancelled': 'Cancelled',
      // The seven leg words, the two badges and the per-task attempt count.
      'progress.flow.start': 'Start',
      'progress.flow.plan': 'Plan',
      'progress.flow.execute': 'Execute',
      'progress.flow.check': 'Check',
      'progress.flow.review': 'Review',
      'progress.flow.summarize': 'Summarize',
      'progress.flow.end': 'End',
      // The acceptance is a place the run reaches, not a leg a call speaks as.
      // (The visit badge retired here: its badge left with the old edition and no code
      // reads it anymore, so keeping it would reserve a sentence the page no longer says.)
      'progress.flow.accept': 'Accept',
      'progress.flow.draft': 'Draft {n}',
      // How many times one task was tried in one leg (contract 追加 8.4).
      'progress.flow.attempt': 'Attempt {n}',
      // The three steps every task card's little bar walks, in the operator's own order,
      // and the three acceptance frames the run is verified against.
      'progress.step.execute': 'Execute',
      'progress.step.check': 'Check',
      'progress.step.review': 'Review',
      'progress.verify.isolated': 'Real-machine check',
      'progress.verify.human': 'User-perspective check',
      'progress.verify.ledger': 'Ledger check',
      // The task panel: the one sentence under the title, the stuck line, the three duration
      // shapes, the two labels the graph itself carries (its reader name, and the name of the
      // control that opens a node's wires), and the sheet a narrow screen draws those calls in.
      'progress.panel.step': 'Step {at} of {total} ({total} levels)',
      'progress.panel.tasks': '{count} tasks in the figure',
      'progress.panel.tasksOne': 'one task in the figure',
      'progress.panel.eta': 'about {time} left',
      'progress.panel.etaBasis': 'from the {n} finished levels actually measured',
      'progress.panel.etaBasisOne': 'from the one finished level actually measured',
      'progress.panel.stuck.failed': 'Stuck at {at}: attempt {n} of {role} did not pass',
      'progress.panel.stuck.blocked': 'Stuck at {at}: this step never reported back',
      'progress.panel.stuck.rejected': 'Stuck at {at}: every draft was rejected ({n})',
      'progress.panel.durationSec': '{s}s',
      'progress.panel.durationMin': '{m}m {s}s',
      'progress.panel.durationHour': '{h}h {m}m',
      'progress.panel.trace': 'Trace its wires',
      'progress.panel.graph': 'Task graph of {run}',
      'progress.panel.viewport': 'Scrollable workflow diagram for {run}',
      'progress.panel.list': 'Calls of {node}',
      // The folded page manual once a node is opened: the question mark that opens it, and
      // what a lit wire, a dimmed wire, the little blocks and the three dots each say.
      'progress.panel.legend.traced': "Lit wire: the traced step's own connections",
      'progress.panel.legend.untraced': 'Dimmed wire: every other connection',
      'progress.panel.legend.rings': 'Bars on a task card: the steps it walked (execute, check, review) — green once finished',
      'progress.panel.legend.checks': 'Three dots: ledger / real-machine / user-perspective checks',
      'progress.panel.legend.pending': 'Dim means nothing was reported, never that it failed',
      'progress.panel.legend.help': 'Legend',
      // What the two rows on a card are called, when a card names them at all.
      'progress.panel.rings': 'Steps this task walked',
      'progress.panel.checks': 'Three checks',
      // The sheet a phone draws an opened list in: what it holds, and the one control that
      // puts it away.
      'progress.panel.calls': 'Calls',
      'progress.panel.collapse': 'Hide',
      // The result pictures a foreign child's row carries (the opened sheet draws them).
      'progress.panel.images': 'Result images',
      'progress.panel.image': 'Result image',
      'progress.panel.imageFailed': 'This image could not be loaded',
      // The state words a node speaks and never prints (`aria-label`).
      'progress.plan.waiting': 'Waiting',
      'progress.plan.running': 'Doing',
      'progress.plan.done': 'Passed',
      'progress.plan.failed': 'Not passed',
      'progress.plan.cancelled': 'Cancelled',
      // The one control a node carries: it opens that node's own calls, never a panel.
      'progress.task.detail': 'Detail',
      'progress.log.done': 'Did it',
      'progress.log.passed': 'Passed',
      'progress.log.reviewed': 'Approved',
      'progress.log.running': 'Checking',
      'progress.log.failed': 'Not passed',
      'progress.log.shipped': 'Shipped',
      'progress.log.cancelled': 'Cancelled',
      // The shipped draft's mark, and the one button the page offers (it fills the box).
      'progress.final.mark': '(final)',
      // The all-rejected summary says its three facts in the summary node's call list:
      // how many drafts went in, which gate the last one stopped at, and its words.
      'progress.final.rejected': 'Every draft was rejected: {n}',
      'progress.final.rejectedStage': 'Held at {stage}',
      'progress.final.rejectedReason': 'Last failure: {reason}',
      'progress.dock.start': 'Start',
      'progress.dock.fill': 'yes',
      'progress.dock.filled': 'Filled the box; press send',
      // What the redesign keeps: the row capsule, the per-task chain, the guardian lane.
      'progress.member.open': 'Open child session',
      'progress.chain.execute': 'Execute',
      'progress.chain.check': 'Verify',
      'progress.chain.review': 'Review',
      'progress.unphased': 'Unphased',
      'progress.empty.title': 'No workflow progress in this session yet',
      'progress.houseRule.violation': 'House rule is on: {count} outside subagent(s) did multi-step work without going through the workflow',
      // The duty roster a conversation with no workflow run draws: one row per foreign
      // child, three words only, and each row opens its pictures and its own session.
      'progress.roster.title': 'Duty roster',
      'progress.roster.doing': 'Working',
      'progress.roster.done': 'Finished',
      'progress.roster.failed': 'Failed',
      'progress.roster.row': 'External subagent',
      'progress.roster.untitled': 'Unnamed task',
      'progress.roster.empty': 'Nobody is on duty right now',
      'progress.guardian.title': 'Guardian monitor',
      'progress.guardian.active': 'Monitoring',
      'progress.guardian.disarmed': 'Connected · timeout guard off',
      'progress.guardian.finished': 'Monitoring complete',
      'progress.guardian.cancelled': 'Guardian cancelled this run',
      'progress.guardian.budget': 'Child liveness budget · {seconds}s',
      'progress.guardian.empty': 'No intervention recorded',
      'progress.guardian.count': '{count} intervention(s)',
      'progress.guardian.rescue': 'Recovery guidance queued',
      'progress.guardian.observe': 'Observed · left running',
      'progress.guardian.cancel': 'Run cancellation requested',
      'status.progressMissing': 'The Progress tab is not mounted: this composition has no uiConversation service, so the track cannot appear.',
      'status.progressFailed': 'The Progress tab could not be registered: {message}. Everything else keeps working.',

      // --- The composer tool-row loop switch ---
      'loop.switch.label': 'Auto-continue',
      'loop.switch.aria': 'Auto-continue this session',
      'loop.switch.off': 'Disabled',
      // The catalog carries the COUNT the rule was written with, not what is left of it,
      // and the plugin cannot subtract without inventing a number. "Left" was a claim
      // that went stale after the first beat; the cap is the fact.
      'loop.switch.on': 'Enabled · every {minutes} min · at most {rounds} rounds',
      'loop.switch.onOne': 'Enabled · every {minutes} min · at most {rounds} round',
      'loop.switch.onUnbounded': 'Enabled · every {minutes} min',
      'loop.switch.promptPending': 'template edited — turn it off and on to apply',
      'loop.switch.reading': 'Checking…',
      'loop.switch.busy': 'Working…',
      'loop.switch.noSession': 'No session to loop',
      'loop.switch.userOnly': 'Only you can enable Auto-continue; the assistant cannot enable it for you.',
      'loop.switch.unavailable': 'This Host has no scheduler, so Auto-continue cannot start here.',
      'loop.switch.failed': 'The Auto-continue service did not answer: {message}',

      // --- The composer tool-row self-iteration switch (a second slot, its own route) ---
      'iterate.switch.label': 'Auto-iterate',
      'iterate.switch.aria': 'Auto-iterate this session',
      'iterate.switch.off': 'Disabled',
      'iterate.switch.on': 'Enabled · every {minutes} min · at most {rounds} rounds',
      'iterate.switch.onOne': 'Enabled · every {minutes} min · at most {rounds} round',
      'iterate.switch.onUnbounded': 'Enabled · every {minutes} min',
      'iterate.switch.promptPending': 'template edited — turn it off and on to apply',
      'iterate.switch.reading': 'Checking…',
      'iterate.switch.busy': 'Working…',
      'iterate.switch.noSession': 'No session to iterate',
      'iterate.switch.userOnly': 'Only you can enable Auto-iterate; the assistant cannot enable it for you.',
      'iterate.switch.unavailable': 'This Host has no scheduler, so Auto-iterate cannot start here.',
      'iterate.switch.failed': 'The Auto-iterate service did not answer: {message}',

      // --- The composer tool-row workflow switch (the `/workflow on|off` toggle, third slot) ---
      // Same record as the slash command (`plugin:dsh-workflow/mode`), so the copy reports
      // what this session decided. A session with no record has decided nothing: the route
      // still folds the deployment `workflowDefault` into its answer, but the block intake does
      // not, so the switch says "not set yet" instead of borrowing that default — the
      // effective value belongs to `/workflow status` and the settings page (D-154).
      'mode.switch.label': 'Enable workflow',
      'mode.switch.aria': 'Enable or disable the workflow for this session',
      'mode.switch.off': 'Disabled',
      'mode.switch.on': 'Enabled',
      'mode.switch.notOn': 'Not set yet — runs follow this deployment\'s default',
      'mode.switch.reading': 'Checking…',
      'mode.switch.busy': 'Working…',
      'mode.switch.noSession': 'No session to switch',
      'mode.switch.failed': 'The workflow mode service did not answer: {message}',
      // The failures a reader can act on get their own sentence: a session that is not
      // running (a finished child, a reopened history session), a Host with no session
      // store, and a request the fence refused for want of a signed-in user. Everything
      // else carries the Host's own message.
      'mode.switch.notLive': 'This session is not live, so workflow cannot be enabled from here.',
      'mode.switch.unavailable': 'This Host offers no session service, so workflow cannot be enabled here.',
      'mode.switch.userOnly': 'The Host refused this request because it carried no signed-in user; only you can enable workflow.',
      'menu.switch.state': '{label} · {state}',
      'menu.switch.unavailable': '{label} · unavailable: {reason}',
      'menu.switch.done': '{label}: {state}',
      'menu.switch.actionFailed': 'Could not change {label}. Reopen the menu and try again.',

      'error.number': '{key} must be a whole number between {min} and {max} — fix the number and save again.',
      'error.badEnum': '{key} has a value the current options do not offer — pick one of the offered options and save again.',
      'error.badBoolean': '{key} is either on or off — flip it and save again.',
      'error.badTemplate': '{key} is over the {limit}-character limit; shorten it and save again.',
      'error.chainTooLong': '{role} can keep at most {limit} backup routes — remove the extras.',
      'error.missingModel': '{role} entry {index} has no model — pick one or remove the row.',
      'error.tooLong': '{role} entry {index}: the channel/model text is over {limit} characters.',
      'error.duplicate': '{role} entry {index} repeats an earlier row — duplicates change nothing.',
      'error.badCap': '{role} entry {index}: the cap must be a whole number between {min} and {max}, or blank for unlimited.',
      'update.title': 'Plugin version',
      'update.body': 'Installed {current}, latest release {target}. Upgrade with: {command}',
      'update.body.latest': 'Installed {current}, latest release {target}. Nothing to upgrade.',
      'update.body.blind': 'Installed {current}. This Host could not read the release list — check again later.',
      'update.copy': 'Copy command',
      'update.current': 'installed',
      'update.state.latest': 'You are on the latest release.',
      'update.state.newer': 'A newer release is available: {target}.',
      'update.terminal': 'This page cannot run system commands — paste the command above into a terminal to finish the upgrade.',
      // The button's own states. The seven lines above are the baseline the page can
      // always show; these are only reachable through an answer from the Host route.
      'update.check': 'Check for a newer release',
      'update.install': 'Install {target}',
      'update.installing': 'Installing…',
      'update.refresh': 'Refresh this page to activate the new build.',
      'update.unavailable': 'This Host cannot run the install for you — use the command above.',
      'update.failed': 'The upgrade did not go through: {message}',
    }

    const ZH = {
      'card.title': 'DSH Workflow',
      'section.label': 'Workflow',
      'card.summary': 'workflow 工作流的默认值：会话还没打 /workflow 时报什么、五条角色链、几个上限，还有要不要自动接着跑。',

      'page.intro': 'workflow 怎么帮你干活，在这里定。',

      // 状态行报的是一个默认值，不是一次路由决定：`workflowDefault` 是还没打过
      // `/workflow` 的会话报出来的值，真正让接单台接活的是那个会话自己的记录。
      'status.off': '关：没打过 /workflow 的会话报这个',
      'status.off.detail': '没打过 /workflow 的会话报的就是这个，接单台在那里不接活：模型开不出可复核的块。消息本身永远不会变成工作流。',
      'status.on': '开：没打过 /workflow 的会话报这个',
      'status.on.detail': '只是报出来的默认值：要在这个会话里开可复核的块，还得这个会话自己打一句 /workflow。',

      'group.mode': '会话默认',
      'group.limits': '下多大力气',
      'group.roles': '谁来干',
      'group.loop': '自动接着干',
      'group.iterate': '自迭代',

      // T5 visible-field labels only (no hints, no Danger, no read-only).
      'field.workflowDefault': '没打 /workflow 时的默认',
      'field.taskTitleLanguage': '任务名称语言',
      'field.taskTitleLanguage.hint': '只影响规划器自动生成的任务名称，不改变任务内容。可跟随 WebUI、按用户输入判断，或固定中文/英文。',
      'field.maxConcurrency': '同时干几件',
      'field.maxTasks': '一次拆几件',
      'field.timeoutMs': '运行死线（分钟）',
      'field.timeoutMs.hint': '默认不限时（0 = 不设 timer）。0 = 不限时；填分钟数即设死线。',
      'field.childTimeoutMs': '单次调用上限（分钟）',
      'field.childTimeoutMs.hint': '默认 120 分钟。一次 agent() 调用最多跑这么久，超时只重试该任务；守卫判停预算同样跟这个数；整轮仍受运行死线约束。',
      // Q8：守卫判停模型——单字段，位于角色链之前。
      'field.guardianModel': '守卫（判停模型）',
      'field.guardianModel.hint': '子代理卡死先取证再判：判 wait 最多延长 5 分钟×2，且不越过运行死线；留空 = 不判停，超时直接按失败重试。',
      'field.loopEnabled': '默认自动续跑',
      'field.loopEnabled.hint': '这个值会被保存、每次加载都会校验，但目前没有任何东西会自动开续跑：真正开始续跑的是输入框里的那个开关。打开它只是把这个意图记下来，不会启动任何东西。',
      'field.replan': '跑中并入活计划',
      'field.replan.hint': '默认打开。跑中发来的消息立刻得到回执，并在下个波边界并入正在跑的计划；已验证的成果不会重做。关掉后，每条消息另起一轮。',
      'field.switchOnRateLimit': '限流（429）时换模型',
      'field.switchOnRateLimit.hint': '默认打开：限流（429）时换到链上的下一个模型。关掉后只有其它失败类别换人，429 留在原路由交给任务重试。',
      // 验证层级（P1-7）与跨运行写入重叠提醒（P1-8）：schema 早就接受的两个开关，
      // 措辞跟 README 的配置表保持一致，不夸大后果。
      'field.verificationLevel': '验收证据要多严',
      'field.verificationLevel.hint': '默认：每条验收标准都要自己的证据。另一档允许用验证者自己跑过、退出码 0 的一条命令，顶替它没法亲自检视的那条标准；一条命令只顶一条。两档都不会关掉验证。',
      'field.warnOnCrossRunWriteOverlap': '两次运行写同一处时提醒',
      'field.warnOnCrossRunWriteOverlap.hint': '默认关闭。打开后，新运行声明的写入路径与还在跑的运行重叠时，会在运行视图和插件日志里点名说一次；不阻塞、不排队，没声明写入路径的运行不参与比对。',
      'field.loopMaxRounds': '最多跑几轮',
      'field.loopFailStreak': '连败几轮就停',
      'field.loopIntervalMin': '两轮之间隔几分钟',
      'field.iterateIntervalMin': '两轮之间隔几分钟',
      'field.iterateTemplate': '心跳提示词模板',
      'field.iterateTemplate.hint': '随档案保存；「自迭代」开关用心跳投递这段文字。留空则回退到内置默认模板。已经跑着的心跳不会自动换成新模板——要把开关关掉再打开一次。',

      'option.workflowDefault.off': '关',
      'option.workflowDefault.on': '开',
      'option.taskTitleLanguage.follow': '跟随 WebUI（默认）',
      'option.taskTitleLanguage.input': '按用户输入判断',
      'option.taskTitleLanguage.zh': '固定中文',
      'option.taskTitleLanguage.en': '固定英文',
      'option.loopEnabled.off': '关',
      'option.loopEnabled.on': '开',
      'option.replan.off': '关',
      'option.replan.on': '开',
      // 两档证据级别；下拉框显示这两句，不显示原始的 evidence / structural。
      'option.verificationLevel.evidence': '每条都要证据',
      'option.verificationLevel.structural': '可用跑过的命令顶替',

      'role.planner': '1 · 拆活',
      'role.worker': '2 · 干活',
      'role.verifier': '3 · 检查',
      'role.supervisor': '4 · 复核',
      'role.synthesizer': '5 · 收尾',

      'roles.count': '{count}/{limit} 条备用',
      'roles.countOne': '{count}/{limit} 条备用',
      'roles.add': '＋ 加备选',
      'roles.remove': '删',
      'roles.capPlaceholder': '上限…',
      'roles.capLabel': '单次上限',
      // 空链 = 继承：用跟你对话的模型，没加备选就是没配。
      'roles.empty': '空着 = 跟这次对话用同一个，没加备选',
      'roles.providerPlaceholder': '选哪家…',
      'roles.modelPlaceholder': '选用哪个…',
      'roles.providerLabel': '通道',
      'roles.modelLabel': '模型',
      'roles.manualProvider': '或手填通道…',
      'roles.manualModel': '或手填模型 id…',
      'roles.noModels': '这家没列出模型',
      'roles.noCatalog': '读不到运行时模型目录，手填即可。',
      'warn.emptyCap.title': '上限全空：永远不会让路。',
      'warn.emptyCap.detail': '这条链有 2 条以上路由但上限全空=不限=不让路；只有填了上限的路由才会在单次 run 内打满时让路，计数跨 run 不共享。只是提醒，不拦保存。',
      'warn.limit.title': '有个已保存的上限超过了硬上限。',
      'warn.limit.detail': '{field} 保存的是 {live}，超过硬上限 {cap}。插件按 {cap} 钳制运行并在日志里说明过，所以工具照常可用——在这里保存 {cap} 或更小，这条提示就会消失。',
      'warn.removed.title': '这份补丁里还留着本版本已经删掉的键。',
      'warn.removed.detail': '{key} 在更早的版本里就删掉了，为它存的值不生效——这一行其余配置照常载入，插件正常工作，载入日志里也会点名说一次。方便时把那一行从档案补丁里删掉即可；留着也行，它什么都不做。',

      'action.save': '保存',
      'action.saving': '正在保存…',
      'action.discard': '放弃修改',
      'unit.jobs': '件',
      'unit.tasks': '件',
      'unit.ms': '毫秒 · 0 = 不限时',
      'unit.deadlineMinutes': '分钟 · 0 = 不限时',
      'unit.childMinutes': '分钟',
      'unit.rounds': '轮',
      'unit.failures': '轮',
      // 0 不是「立刻开始」：它表示用循环自己的下限（60 分钟与一轮最坏耗时取大），
      // 页面上必须写出来；README 表格用的是同一句话。
      'unit.minutes': '分钟 · 0 = 用循环自己的下限',
      // Same key as `en`: re-reading is the only recovery a failed `describe()` has.
      'action.retry': '重试',
      'action.decrease': '减少',
      'action.increase': '增加',

      'status.saved': '已保存，下一条消息生效。',
      'status.refused': '没存上。有标红的就先改；没有标红的，说明设置别处改过了——上面显示的是新值，核对后再存一次。',
      'status.readOnly': '只读：宿主不接受这个插件的写入，下面的值就是正在生效的值，但这一页改不了。',
      'status.writeFailed': '没存上，再点一次保存（{message}）',
      'status.loading': '读取中…',
      'status.loadError': '读不到 Host 的设置：{message}',
      'status.unavailable': 'Host 未提供 dsh-workflow 设置命名空间（插件未激活？）',
      'status.revision': 'revision {revision}',

      // --- 进度 Tab：一张流程图（施工契约 §5）---
      'view.progress': '进度',
      // 头部：这一轮是五种里的哪一种。
      'progress.chip.waiting': '等你点头',
      'progress.chip.running': '进行中',
      'progress.chip.done': '已完成',
      'progress.chip.failed': '未通过',
      'progress.chip.cancelled': '已取消',
      // 七个腿词、两个角标、一个任务在一条腿里试了几遍。
      'progress.flow.start': '起点',
      'progress.flow.plan': '规划',
      'progress.flow.execute': '执行',
      'progress.flow.check': '检查',
      'progress.flow.review': '复核',
      'progress.flow.summarize': '汇总',
      'progress.flow.end': '终点',
      // 验收是这一轮走到的一个地方，不是谁说出来的一条腿。
      // （访问号角标在此退场：它随旧版退场后已无代码读取，留着只会占一个页面不再说的句子。）
      'progress.flow.accept': '验收',
      'progress.flow.draft': '第 {n} 稿',
      // 一个任务在一条腿里试了几遍（契约追加 8.4）。
      'progress.flow.attempt': '第 {n} 遍',
      // 任务卡上那条小方块进度条走的三步（顺序照用户的原话：执行、检查、复核），
      // 以及这一轮被拿来验的五道。
      'progress.step.execute': '执行',
      'progress.step.check': '检查',
      'progress.step.review': '复核',
      'progress.verify.isolated': '真机验',
      'progress.verify.human': '用户视角验',
      'progress.verify.ledger': '账面验',
      // 任务面板：标题下那一句、卡住那一句、三种时长写法、图自己的读屏名与节点控件的名字，
      // 以及窄屏把调用摊开时那张抽屉的两个词。
      'progress.panel.step': '第 {at} 步，共 {total} 步（{total} 层流程）',
      'progress.panel.tasks': '图上 {count} 个任务',
      'progress.panel.tasksOne': '图上 1 个任务',
      'progress.panel.eta': '还剩约 {time}',
      'progress.panel.etaBasis': '按 {n} 个已完成层的实测耗时推算',
      'progress.panel.etaBasisOne': '只按 1 个已完成层的实测耗时推算',
      'progress.panel.stuck.failed': '卡在 {at}：{role} 第 {n} 遍没过',
      'progress.panel.stuck.blocked': '卡在 {at}：这一步没有回报',
      'progress.panel.stuck.rejected': '卡在 {at}：{n} 稿全被退回',
      'progress.panel.durationSec': '{s} 秒',
      'progress.panel.durationMin': '{m} 分 {s} 秒',
      'progress.panel.durationHour': '{h} 小时 {m} 分',
      'progress.panel.trace': '看线',
      'progress.panel.graph': '{run} 的任务图',
      'progress.panel.viewport': '{run} 的可横向滚动工作流图',
      'progress.panel.list': '{node} 的调用',
      // 点开节点后收进问号的说明书：那颗问号，以及亮线、暗线、小方块、三点各说什么。
      'progress.panel.legend.traced': '亮线：点中那一步自己的连线',
      'progress.panel.legend.untraced': '暗线：其余连线',
      'progress.panel.legend.rings': '任务卡上的横格：它真走过的步子（执行、检查、复核），走完一步绿一格',
      'progress.panel.legend.checks': '三点：三验，账面验·真机验·用户视角验',
      'progress.panel.legend.pending': '暗色是没报到，不是没过',
      'progress.panel.legend.help': '说明',
      // 卡上两条小方块行各自叫什么（卡自己不点名，只有读屏与悬停用得上）。
      'progress.panel.rings': '这张卡走过的步子',
      'progress.panel.checks': '三验',
      // 手机上摊开调用用的那张抽屉：里面是什么，以及收起来的那一个控件。
      'progress.panel.calls': '调用',
      'progress.panel.collapse': '收起',
      // 外部子代理那一行带回来的效果图（展开的抽屉里画）。
      'progress.panel.images': '效果图',
      'progress.panel.image': '效果图',
      'progress.panel.imageFailed': '这张图没能加载',
      // 节点只说、不印的状态词（aria-label）。
      'progress.plan.waiting': '等着',
      'progress.plan.running': '在做',
      'progress.plan.done': '过了',
      'progress.plan.failed': '没过',
      'progress.plan.cancelled': '没做',
      // 节点唯一的那颗控件：展开它自己的调用，不是弹出面板。
      'progress.task.detail': '详情',
      'progress.log.done': '做完',
      'progress.log.passed': '过了',
      'progress.log.reviewed': '通过',
      'progress.log.running': '正在看',
      'progress.log.failed': '没过',
      'progress.log.shipped': '交卷',
      'progress.log.cancelled': '取消',
      // 定稿标记，以及页面上唯一那颗按钮（只填框，不代发）。
      'progress.final.mark': '（定稿）',
      // 全被退回时，汇总节点展开后的调用清单里说的三件事：退回了几稿、卡在哪道门、门的原话。
      'progress.final.rejected': '第 {n} 稿全被退回',
      'progress.final.rejectedStage': '卡在{stage}',
      'progress.final.rejectedReason': '最后不过：{reason}',
      'progress.dock.start': '开工',
      'progress.dock.fill': '确认',
      'progress.dock.filled': '已填进输入框，按发送',
      // 本轮保留的：行胶囊、任务内链、Guardian 侧栏。
      'progress.member.open': '打开子会话',
      'progress.chain.execute': '执行',
      'progress.chain.check': '检查',
      'progress.chain.review': '复核',
      'progress.unphased': '未分阶段',
      'progress.empty.title': '这次会话还没有工作流进度',
      'progress.houseRule.violation': '家规开着：{count} 个外部子代理绕开工作流干了活',
      // 没跑工作流的会话画的值班表：每个外部子代理一行，只有三种状态，点开看图和子会话。
      'progress.roster.title': '值班表',
      'progress.roster.doing': '在干',
      'progress.roster.done': '干完',
      'progress.roster.failed': '没过',
      'progress.roster.row': '外部子代理',
      'progress.roster.untitled': '未命名任务',
      'progress.roster.empty': '现在没人值班',
      'progress.guardian.title': 'Guardian 监控',
      'progress.guardian.active': '监控中',
      'progress.guardian.disarmed': '已接入 · 超时监控未启用',
      'progress.guardian.finished': '监控结束',
      'progress.guardian.cancelled': 'Guardian 已取消本轮',
      'progress.guardian.budget': '子任务存活判断预算 · {seconds} 秒',
      'progress.guardian.empty': '暂无处置记录',
      'progress.guardian.count': '{count} 条处置记录',
      'progress.guardian.rescue': '已排队发送恢复指引',
      'progress.guardian.observe': '已记录异常 · 继续运行',
      'progress.guardian.cancel': '已触发整轮取消',
      'status.progressMissing': '进度 Tab 未挂载：当前组合没有 uiConversation 服务，轨道不会出现。',
      'status.progressFailed': '进度 Tab 注册失败：{message}。其余功能不受影响。',

      // --- 输入框下方的自动续跑开关 ---
      'loop.switch.label': '自动续跑',
      'loop.switch.aria': '自动续跑当前会话',
      'loop.switch.off': '已关闭',
      'loop.switch.on': '已启用 · 每 {minutes} 分钟 · 最多 {rounds} 轮',
      'loop.switch.onOne': '已启用 · 每 {minutes} 分钟 · 最多 {rounds} 轮',
      'loop.switch.onUnbounded': '已启用 · 每 {minutes} 分钟',
      'loop.switch.promptPending': '模板已改——关掉再打开才会生效',
      'loop.switch.reading': '读取中…',
      'loop.switch.busy': '处理中…',
      'loop.switch.noSession': '还没有会话可续跑',
      'loop.switch.userOnly': '只能由你自己启用自动续跑，助手不能代开。',
      'loop.switch.unavailable': '这台 Host 没有调度器，无法启用自动续跑。',
      'loop.switch.failed': '自动续跑服务没有回应：{message}',

      // --- The composer tool-row self-iteration switch (a second slot, its own route) ---
      'iterate.switch.label': '自动迭代',
      'iterate.switch.aria': '自动迭代当前会话',
      'iterate.switch.off': '已关闭',
      'iterate.switch.on': '已启用 · 每 {minutes} 分钟 · 最多 {rounds} 轮',
      'iterate.switch.onOne': '已启用 · 每 {minutes} 分钟 · 最多 {rounds} 轮',
      'iterate.switch.onUnbounded': '已启用 · 每 {minutes} 分钟',
      'iterate.switch.promptPending': '模板已改——关掉再打开才会生效',
      'iterate.switch.reading': '查看中…',
      'iterate.switch.busy': '处理中…',
      'iterate.switch.noSession': '没有可迭代的会话',
      'iterate.switch.userOnly': '只能由你自己启用自动迭代，助手不能代开。',
      'iterate.switch.unavailable': '这台 Host 没有调度器，无法启用自动迭代。',
      'iterate.switch.failed': '自动迭代服务没有回应：{message}',

      // --- 对话框底部 workflow 总开关（第三格，与 `/workflow on|off` 同一条记录） ---
      // 文案说这个会话自己定了什么。没有记录的会话什么都没定：路由仍会把部署默认
      // `workflowDefault` 折进它的答复，但接单台不认那个默认，所以开关说「还没设过」，
      // 不借那个默认——有效值归 `/workflow status` 和设置页报（D-154）。
      'mode.switch.label': '启用workflow',
      'mode.switch.aria': '为当前会话启用或关闭工作流',
      'mode.switch.off': '已关闭',
      'mode.switch.on': '已启用',
      'mode.switch.notOn': '尚未设置——运行按这个部署的默认值决定',
      'mode.switch.reading': '读取中…',
      'mode.switch.busy': '处理中…',
      'mode.switch.noSession': '还没有可切换的会话',
      'mode.switch.failed': '工作流开关服务没有回应：{message}',
      // 能让人照着办的失败各自一句话：会话不在运行（跑完的子会话、重新打开的历史会话）、
      // 这台 Host 没有会话服务、请求没带已登录用户被拒。其余失败才带上宿主自己的说明。
      'mode.switch.notLive': '这个会话当前没有运行，无法在这里启用工作流。',
      'mode.switch.unavailable': '这台宿主没有会话服务，无法在这里启用工作流。',
      'mode.switch.userOnly': '服务拒绝了这个请求；启用工作流只能由你本人操作。',
      'menu.switch.state': '{label} · {state}',
      'menu.switch.unavailable': '{label} · 暂不可用：{reason}',
      'menu.switch.done': '{label}：{state}',
      'menu.switch.actionFailed': '无法修改{label}，请重新打开菜单后再试。',

      'error.number': '{key} 得是 {min} 到 {max} 之间的整数，改对数字再保存。',
      'error.badEnum': '{key} 有个现在选项里没有的值，选一个再保存。',
      'error.badBoolean': '{key} 只有开和关两种状态，切换一下再保存。',
      'error.badTemplate': '{key} 超过了 {limit} 字的上限，缩短后再保存。',
      'error.chainTooLong': '{role} 备用链最多 {limit} 条，删掉多余的。',
      'error.missingModel': '{role} 第 {index} 条没有模型，选一个或删掉这一行。',
      'error.tooLong': '{role} 第 {index} 条的通道/模型文字超过 {limit} 字。',
      'error.duplicate': '{role} 第 {index} 条跟前面的重复了，重复不顶用。',
      'error.badCap': '{role} 第 {index} 条的并发上限得是 {min} 到 {max} 之间的整数，留空就是不限。',
      'update.title': '插件版本',
      'update.body': '已装 {current}，最新发布 {target}。升级命令：{command}',
      'update.body.latest': '已装 {current}，最新发布 {target}，无需升级。',
      'update.body.blind': '已装 {current}。宿主这次没读到发布列表，稍后再查一次。',
      'update.copy': '复制命令',
      'update.current': '已装版本',
      'update.state.latest': '已是最新版本。',
      'update.state.newer': '有新版本可装：{target}。',
      'update.terminal': '本页不能替你执行系统命令——把上面的命令贴到终端里跑一次，才算装好。',
      // 按钮自己的几种状态；上面七条是不问任何人也始终能显示的底稿，下面这些只由宿主路由的回答触达。
      'update.check': '检查有没有新版本',
      'update.install': '安装 {target}',
      'update.installing': '正在安装…',
      'update.refresh': '新版本要等这个页面刷新之后才生效。',
      'update.unavailable': '这个宿主装不了——用上面的命令装。',
      'update.failed': '升级没成：{message}',
    }

    /** Shipped locales, in the order the locale plugin registers them. */
    const LOCALES = ['zh', 'en']
    const DICT = { zh: ZH, en: EN }
    /** Terminal fallback of the locale plugin's chains; also this plugin's own. */
    const FALLBACK_LOCALE = 'en'

    /**
     * Resolve one key, mirroring `LocaleRuntime.translate` in `@deepseek-ai/dsh-client-locale`:
     * walk the requested locale then its `en` fallback, interpolate `{name}` params, and
     * return the key itself when no dictionary carries it.
     *
     * This exists for two callers that have no locale face: unit tests, and a composition
     * whose locale plugin is absent (where the page still has to render *something*).
     * @param locale - locale id such as `zh` or `en`.
     * @param key - dictionary key.
     * @param params - optional `{name}` substitutions.
     * @returns the translated string, or `key` when untranslated.
     */
    function translate(locale, key, params) {
      let template
      for (const id of [locale, FALLBACK_LOCALE]) {
        const dict = DICT[id]
        if (dict !== undefined && dict[key] !== undefined) {
          template = dict[key]
          break
        }
      }
      if (template === undefined) return key
      if (params === undefined) return template
      const safeParams = params !== null && typeof params === 'object' ? params : {}
      return template.replace(/\{(\w+)\}/g, (match, name) => (name in safeParams ? String(safeParams[name]) : match))
    }

    /** Bind one locale id into a `t(key, params)` function (the shape of the `t` seat). */
    function translator(locale) {
      return (key, params) => translate(locale, key, params)
    }

    /**
     * What a key renders as when *neither* table carries it.
     *
     * A key id is a piece of code, not copy: `status.running` on screen tells a reader
     * nothing and looks like a broken page. The guard below therefore never returns the
     * key itself — it returns this neutral mark instead, which is visibly "no text here"
     * rather than a leaked identifier. In practice this arm is unreachable: every key the
     * page and the panel derive is present in both shipped dictionaries, and
     * `test/client.spec.ts` asserts that over the derived key set.
     */
    const UNRESOLVED_COPY = '—'

    /**
     * Wrap a framework-seated `t` so a key it cannot resolve never reaches the screen.
     *
     * The locale seat answers with the key itself when its dictionary is missing — which
     * happens when the namespace was never registered, or when the registration went away
     * with the fiber that made it (the `locale` scope, see `teardown`). This bundle's own
     * table is the backstop, so a bare key never becomes page copy and the worst case is
     * English instead of `field.maxConcurrency`.
     * @param seat - the `t` the framework seated, when the composition has a locale face.
     * @param own - this bundle's translator, bound to the active locale.
     * @returns a `t(key, params)` that always answers with copy.
     */
    function guardedTranslator(seat, own) {
      const seated = typeof seat === 'function' ? seat : undefined
      const mine = typeof own === 'function' ? own : undefined
      const usable = (text, key) => typeof text === 'string' && text.length > 0 && text !== key
      return (key, params) => {
        const fromSeat = seated === undefined ? undefined : seated(key, params)
        if (usable(fromSeat, key)) return fromSeat
        const fallback = mine === undefined ? undefined : mine(key, params)
        return usable(fallback, key) ? fallback : UNRESOLVED_COPY
      }
    }

    /**
     * The five semantic states this UI colours, each through a DSH design token.
     *
     * The token is what makes the colour follow the running theme (light/dark, a user
     * theme, a contrast pass) instead of being frozen at one hex value; the hex stays as
     * the token's fallback so a composition that ships no design tokens still renders.
     * The names are the reader-facing states, not the engine's: `doing` is a running call,
     * `done` a completed one, `blocked` a cancelled or interrupted one, and `pending` the
     * idle state — a member that has not started, and the state this panel shows when the
     * engine reports a status outside the five it words.
     */
    const STATUS_COLOR = {
      doing: 'var(--dsw-alias-state-business-primary, #2f6fed)',
      done: 'var(--dsw-alias-state-success-primary, #1a9d5a)',
      failed: 'var(--dsw-alias-state-error-primary, #d33b3b)',
      blocked: 'var(--dsw-alias-state-warn-primary, #b7791f)',
      pending: 'var(--dsw-alias-state-idle-primary, #9aa0a6)',
    }

    /**
     * The active locale id, defaulting to the English fallback.
     * @param locale - the locale service, when the composition has one.
     * @returns the id the page should render in.
     */
    function activeLocale(locale) {
      if (locale === undefined || locale === null || typeof locale.getSnapshot !== 'function') return FALLBACK_LOCALE
      const snapshot = locale.getSnapshot()
      return snapshot === undefined || snapshot.active === undefined ? FALLBACK_LOCALE : snapshot.active
    }

    const emptyRoles = () => ({ planner: [], worker: [], verifier: [], synthesizer: [], supervisor: [] })
    const clone = (value) => {
      // A stored document is JSON-shaped, but a hostile or corrupted mirror
      // value (BigInt, circular, function) would throw out of useState and
      // take the whole page down. Fall back to empty so the page stays up.
      try {
        return JSON.parse(JSON.stringify(value === undefined ? null : value))
      } catch {
        return value === undefined ? null : undefined
      }
    }
    const draftOf = (value) => {
      const out = { roles: emptyRoles() }
      for (const field of FIELDS) {
        const current = value === undefined ? undefined : value[field.key]
        out[field.key] = current === undefined ? clone(field.def) : clone(current)
      }
      if (value !== undefined && value.roles !== undefined && value.roles !== null && typeof value.roles === 'object' && !Array.isArray(value.roles)) out.roles = clone(value.roles)
      for (const role of ROLES) if (!Array.isArray(out.roles[role])) out.roles[role] = []
      return out
    }

    /**
     * Client-side checks the Host would otherwise only report as a refused write.
     *
     * Findings are locale-free data (`{ key, params }`) so the same draft is reported
     * identically in every language and tests assert on structure rather than prose;
     * `formatError` renders one finding through a `t`.
     * @param draft - the editable draft.
     * @returns findings in page order, empty when the draft is acceptable.
     */
    const validate = (draft) => {
      const errors = []
      for (const field of FIELDS) {
        if (field.kind === 'number') {
          const raw = draft[field.key]
          if (!Number.isSafeInteger(raw) || raw < field.min || raw > field.max) {
            errors.push({ key: 'error.number', params: { key: field.key, min: field.min, max: field.max } })
          }
        } else if (field.kind === 'boolean') {
          // A boolean row is a switch: anything else (a `'on'` string from an old
          // hand edit, a missing value) would be refused by the Host schema, so it
          // is refused here first with a row-level reason.
          if (typeof draft[field.key] !== 'boolean') {
            errors.push({ key: 'error.badBoolean', params: { key: field.key } })
          }
        } else if (field.kind === 'enum') {
          // A stored value outside the options (a legacy patch, a hand edit)
          // renders as its own first row so nothing is lost — but it must not
          // save: the Host schema rejects it and refuses the whole document.
          const known = field.options.map((option) => String(option))
          if (!known.includes(String(draft[field.key]))) {
            errors.push({ key: 'error.badEnum', params: { key: field.key } })
          }
        } else if (field.kind === 'textarea') {
          // The template is a free-text prompt, so only the length is checked
          // here (the same bound the Host's own open refuses at). A
          // whitespace-only template is legal: arming a heartbeat with one
          // falls back to the built-in default instead of storing an empty
          // prompt, so an unfinished edit can never break the switch.
          const raw = typeof draft[field.key] === 'string' ? draft[field.key] : ''
          if (raw.length > field.max) {
            errors.push({ key: 'error.badTemplate', params: { key: field.key, limit: field.max } })
          }
        } else if (field.kind === 'model') {
          // Q8: a single-route field. A blank model is the "off" value and is
          // legal (the Host reads it as unset); a filled one must stay inside
          // the same per-field bounds the chain routes obey.
          const route = draft[field.key]
          if (route !== undefined && route !== null && typeof route === 'object' && !Array.isArray(route)) {
            const model = String(route.model || '').trim()
            const provider = String(route.provider || '').trim()
            if (model.length > ROUTE_FIELD_LIMIT || provider.length > ROUTE_FIELD_LIMIT) {
              errors.push({ key: 'error.tooLong', params: { key: field.key, limit: ROUTE_FIELD_LIMIT } })
            }
          }
        }
      }
      // T5: the gate preset no longer exists (fixed internal behavior).
      const safeRoles = draft !== undefined && draft !== null && typeof draft.roles === 'object' && draft.roles !== null && !Array.isArray(draft.roles) ? draft.roles : {}
      for (const role of ROLES) {
        const chain = safeRoles[role] || []
        if (chain.length > CHAIN_LIMIT) errors.push({ key: 'error.chainTooLong', params: { role, limit: CHAIN_LIMIT } })
        const seen = new Set()
        chain.forEach((route, index) => {
          const model = String((route && route.model) || '').trim()
          const provider = String((route && route.provider) || '').trim()
          if (model === '') errors.push({ key: 'error.missingModel', params: { role, index: index + 1 } })
          if (model.length > ROUTE_FIELD_LIMIT || provider.length > ROUTE_FIELD_LIMIT) {
            errors.push({ key: 'error.tooLong', params: { role, index: index + 1, limit: ROUTE_FIELD_LIMIT } })
          }
          // Per-route in-flight ceiling: blank means unlimited. Anything typed
          // must be an integer in range, or the row cannot be saved.
          const capRaw = route === undefined || route === null ? undefined : route.maxInFlight
          if (capRaw !== undefined && capRaw !== null && String(capRaw).trim() !== '') {
            const cap = Number(capRaw)
            if (!Number.isSafeInteger(cap) || cap < ROUTE_INFLIGHT_MIN || cap > ROUTE_INFLIGHT_MAX) {
              errors.push({ key: 'error.badCap', params: { role, index: index + 1, min: ROUTE_INFLIGHT_MIN, max: ROUTE_INFLIGHT_MAX } })
            }
          }
          // Two blank routes are not duplicates: they are two unfinished rows.
          const key = `${provider}::${model}`
          if (model !== '' && seen.has(key)) errors.push({ key: 'error.duplicate', params: { role, index: index + 1 } })
          if (model !== '') seen.add(key)
        })
      }
      // T5: `switchOn` and `synthesis` are fixed internally since T4, so no
      // page-level cross-checks remain: only the two visible numbers, the two
      // enums, and the five chains are validated.
      return errors
    }

    /**
     * T5 removed: the long-chain-plus-retries heads-up died with `maxRetries`
     * (fixed at 1 since T4) and the Dangerous combo it warned about. The stub
     * stays (always false) so the removal site is explicit; the page no longer
     * calls it.
     * @param draft - the editable draft (unused).
     * @returns false, always.
     */
    function comboWarn(draft) {
      return false
    }

    /**
     * Heads-up (not a block) when a chain has 2+ finished routes but every cap
     * is blank: blank = unlimited = never yields, so no overflow can ever
     * happen on that chain. Only finished rows (non-blank model) count — two
     * blank unfinished rows are already `error.missingModel`, not this warning.
     * A capped route yields only when full inside one workflow run; counts are
     * never shared across runs. Rendered above the save button like `comboWarn`;
     * saving still works.
     * @param draft - the editable draft.
     * @returns true when the warning should show.
     */
    function emptyCapWarn(draft) {
      const safeRoles = draft !== undefined && draft !== null && typeof draft.roles === 'object' && draft.roles !== null && !Array.isArray(draft.roles) ? draft.roles : {}
      return ROLES.some((role) => {
        const finished = (safeRoles[role] || [])
          .filter((route) => String((route && route.model) || '').trim() !== '')
        if (finished.length < 2) return false
        return finished.every((route) => {
          const capRaw = route === undefined || route === null ? undefined : route.maxInFlight
          return capRaw === undefined || capRaw === null || String(capRaw).trim() === ''
        })
      })
    }

    /**
     * Heads-up (not a block) for a live document that already stores a number above
     * its hard maximum (B07, B02): `maxConcurrency` 8 or `maxRetries` 5 from a profile
     * patch written before v0.9.0 restored the 100 / 3 envelope, or any other limit in
     * the Host's clamp list.
     *
     * The Host repairs that at load — it clamps to the cap, warns once and activates
     * the row instead of refusing it — so the tool is usable but the stored number
     * still disagrees with what runs. This banner is the page half of that pair: it
     * names the stored value and the cap, and it reads the *stored* document rather
     * than the draft, because the draft is already what the reader is editing. Saving
     * a legal number re-publishes the document and the notice disappears on its own.
     *
     * It must read `entry.user`, not `entry.value` (B01). `describe()` publishes the
     * *effective* value — already through the schema clamp — so a banner that compared
     * `value` against the cap could never fire: it was dead code that made the whole
     * pair look like a page feature nobody could ever see. `user` is the document as
     * stored, which is exactly the number that disagrees. A namespace with no user
     * layer, and a bare document (a test fixture, a caller passing a value), fall back
     * to `value`, so the banner degrades to reporting the effective document instead of
     * disappearing.
     *
     * Only a numeric value above the maximum counts: a string, or a value below the
     * minimum, is a different defect and is already `error.number` (red, blocks Save).
     * @param entry - the namespace entry as the mirror publishes it (`{ value, user }`),
     *   or a plain settings document.
     * @returns one `{ key, live, cap }` finding per overrun, in field order.
     */
    function limitOverrunWarn(entry) {
      const findings = []
      if (entry === undefined || entry === null) return findings
      const projected = entry.value === undefined || entry.value === null ? entry : entry.value
      const stored = entry.user === undefined || entry.user === null ? projected : entry.user
      if (stored === undefined || stored === null) return findings
      for (const field of FIELDS) {
        if (field.kind !== 'number' || field.max === undefined) continue
        const live = stored[field.key]
        if (typeof live !== 'number' || !Number.isFinite(live) || live <= field.max) continue
        findings.push({ key: field.key, live, cap: field.max })
      }
      return findings
    }

    /** Exact Host route that publishes the removed keys this load still carries (D-155). */
    const CONFIG_NOTICES_ROUTE_PATH = '/dsh-workflow/config-notices'

    /**
     * The removed keys the Host says this load is still carrying, as the page last read them.
     *
     * Why a route instead of the settings document (D-155): `settings/describe` publishes
     * `user` **projected through the namespace's schema** (`projectForm` walks the
     * schema's `dict`), and a removed key is by definition not in that schema — so an
     * `entry.user` scan can never see one. The plugin still sees the leftover in the raw
     * config, so it publishes the list over its own read-only route, the same mechanism
     * the workflow switch above uses. Reading the route is idempotent, which is what lets
     * the load log keep its own one-line-per-key announcement untouched.
     *
     * Deliberately a plain store rather than page state: the settings page mounts, the
     * settings *card* mounts, and a language switch re-renders — one read serves all
     * three, and a page that never mounts costs no request.
     */
    function createNoticesStore() {
      /** @type {string[]} */
      let value = []
      const listeners = new Set()
      return {
        /** @param {string[]} next */
        set(next) {
          const same = next.length === value.length && next.every((key, index) => key === value[index])
          value = next
          if (same) return
          for (const listener of listeners) listener()
        },
        /** @param {() => void} listener */
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        getSnapshot: () => value,
      }
    }

    const configNotices = createNoticesStore()

    /**
     * Read the notice route's answer into the keys this build knows are removed.
     *
     * The answer is `{ ok: true, notices: [{ key, message }] }`. Only the keys are taken:
     * the sentence is composed on this side from the page's own dictionary, so a language
     * switch re-renders the notice instead of stranding the other language's copy. A key
     * this build does not list as removed is dropped — the route is the Host's answer, but
     * the page still decides what it is willing to name.
     * @param payload - the parsed body, if any.
     * @returns the removed keys to name, in the order the route listed them.
     */
    function parseConfigNotices(payload) {
      if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) return []
      if (payload.ok !== true || !Array.isArray(payload.notices)) return []
      const keys = []
      for (const notice of payload.notices) {
        const key = notice !== null && typeof notice === 'object' ? notice.key : undefined
        if (typeof key !== 'string' || !REMOVED_KEYS.includes(key) || keys.includes(key)) continue
        keys.push(key)
      }
      return keys
    }

    /**
     * Read the notice route once and publish what it says.
     *
     * Never throws and never surfaces a failure: a Host without the route (an older
     * composition, no `webServer`), a closed socket, a body that is not JSON — all of
     * them mean "no notice to show", not an error on a page whose job is editing
     * settings. The empty list is therefore also the failure answer.
     * @param fetchImpl - fetch to use; defaults to the page's own. Tests pass a fake.
     * @returns the keys that were published.
     */
    async function refreshConfigNotices(fetchImpl) {
      const answered = await getRoute(CONFIG_NOTICES_ROUTE_PATH, {}, fetchImpl)
      const keys = answered.failure === undefined && answered.status === 200 ? parseConfigNotices(answered.payload) : []
      configNotices.set(keys)
      return keys
    }

    /** Settings keys that have a row label, so a finding may name them in words. */
    const FIELD_KEYS = new Set(FIELDS.map((field) => field.key))

    /**
     * The name of one settings field, translated when it is a real field.
     *
     * A finding carries the field *key* (`historyTurns`), which is an identifier, not
     * copy: rendered raw it put an English camel-case key inside a Chinese sentence. The
     * label the row itself shows is the same fact in words, so it is reused here.
     * @param t - translator bound to this plugin's namespace.
     * @param key - the field key from a finding.
     * @returns the row label, or the key when it is not this page's field.
     */
    function fieldLabel(t, key) {
      return FIELD_KEYS.has(key) ? t(`field.${key}`) : key
    }

    /**
     * Render one validation finding in the active language.
     *
     * `role` params carry role ids, not prose: the role name is looked up here so a single
     * dictionary entry serves all four chains in both languages. `key` params carry a
     * settings key and go through {@link fieldLabel} for the same reason.
     * @param error - a finding from `validate`.
     * @param t - translator bound to this plugin's namespace.
     * @returns the message the user sees.
     */
    function formatError(error, t) {
      const source = error === undefined || error.params === undefined ? {} : error.params
      const params = { ...source }
      if (typeof params.role === 'string') params.role = t(`role.${params.role}`)
      if (typeof params.key === 'string') params.key = fieldLabel(t, params.key)
      return t(error.key, params)
    }

    /** Stable React key for one finding (the same text may repeat across rows). */
    const errorId = (error) => `${error.key}:${JSON.stringify(error.params || {})}`

    const opsFor = (draft, value) => {
      const ops = []
      for (const field of FIELDS) {
        const before = value === undefined ? undefined : value[field.key]
        if (JSON.stringify(before) === JSON.stringify(draft[field.key])) continue
        ops.push({ op: 'set', path: [field.key], value: draft[field.key] })
      }
      for (const role of ROLES) {
        const before = value && value.roles && typeof value.roles === 'object' && !Array.isArray(value.roles) ? value.roles[role] : undefined
        const after = draft !== undefined && draft !== null && typeof draft.roles === 'object' && draft.roles !== null && !Array.isArray(draft.roles) && Array.isArray(draft.roles[role]) ? draft.roles[role] : []
        if (JSON.stringify(before || []) === JSON.stringify(after)) continue
        ops.push({ op: 'set', path: ['roles', role], value: after })
      }
      return ops
    }

    const HAIRLINE = 'var(--dsw-alias-border-l2, rgba(128,128,128,0.14))'
    const styles = {
      page: { display: 'flex', flexDirection: 'column', gap: '24px', padding: '4px 2px 32px', fontSize: '13px', lineHeight: 1.55 },
      section: { display: 'flex', flexDirection: 'column', gap: '10px' },
      card: { display: 'flex', flexDirection: 'column', gap: '0', border: '1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.22))', borderRadius: '12px', padding: '18px 20px 10px', background: 'var(--dsw-alias-bg-l1, rgba(128,128,128,0.03))' },
      heading: { fontSize: '15px', fontWeight: 650, margin: '0 0 4px', letterSpacing: '-0.01em' },
      title: { fontSize: '17px', fontWeight: 650, margin: '0 0 6px', letterSpacing: '-0.01em' },
      sub: { fontSize: '12px', fontWeight: 600, margin: 0 },
      row: { display: 'grid', gridTemplateColumns: 'minmax(200px, 260px) minmax(0, 1fr)', gap: '16px', alignItems: 'start', padding: '12px 0' },
      label: { display: 'flex', flexDirection: 'column', gap: '3px', paddingTop: '6px' },
      labelTitle: { fontSize: '13px', fontWeight: 600 },
      hint: { opacity: 0.75, fontSize: '12px', lineHeight: 1.6 },
      /** A whole-page state (reading / failed / not served): a column, never a squeezed line. */
      state: { display: 'flex', flexDirection: 'column', gap: '10px', alignItems: 'flex-start', padding: '4px 2px' },
      control: { minWidth: 0, paddingTop: '6px' },
      input: { width: '100%', minWidth: 0, boxSizing: 'border-box', height: '32px', padding: '0 10px', borderRadius: '8px', border: '1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.4))', background: 'transparent', color: 'inherit', font: 'inherit', fontSize: '13px' },
      narrow: { maxWidth: '220px' },
      statusOn: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', rowGap: '4px', border: `1px solid ${STATUS_COLOR.done}`, background: 'var(--dsw-alias-state-success-tertiary, rgba(26,157,90,0.10))', borderRadius: '10px', padding: '10px 14px', fontSize: '13px' },
      statusOff: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', rowGap: '4px', border: `1px solid var(--dsw-alias-border-l2, var(--dsw-alias-border-l2, rgba(128,128,128,0.28)))`, background: 'var(--dsw-alias-fill-l2, var(--dsw-alias-fill-l2, rgba(128,128,128,0.08)))', borderRadius: '10px', padding: '10px 14px', fontSize: '13px' },
      statusDot: { display: 'inline-block', width: '8px', height: '8px', borderRadius: '50%', marginRight: '8px', flex: 'none' },
      /**
       * A heads-up box. Both colours are tokens: the previous pair was a literal
       * `#f5c542` on `var(--dsw-alias-label-inverse, #fff)7e6`, which reads as a bright light-mode block in a dark
       * composition and ignores a contrast pass. The `currentColor`/translucent fallbacks
       * keep the box visible on a theme that does not define the warn tokens.
       */
      warn: { border: '1px solid var(--dsw-alias-state-warn-primary, currentColor)', background: 'var(--dsw-alias-state-warn-tertiary, rgba(183,121,31,0.12))', borderRadius: '10px', padding: '9px 13px', fontSize: '12px', lineHeight: 1.6 },
      /** The same box when it wraps a whole section (a refused write): same tokens, roomier. */
      danger: { display: 'flex', flexDirection: 'column', gap: '0', border: '1px solid var(--dsw-alias-state-warn-primary, currentColor)', background: 'var(--dsw-alias-state-warn-tertiary, rgba(183,121,31,0.12))', borderRadius: '12px', padding: '16px 20px 8px' },
      chain: { display: 'flex', flexDirection: 'column', gap: '8px', borderLeft: '2px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.25))', paddingLeft: '12px', maxHeight: '340px', overflowY: 'auto', paddingRight: '4px', paddingTop: '2px', paddingBottom: '2px' },
      roleCard: { display: 'flex', flexDirection: 'column', gap: '10px', background: 'var(--dsw-alias-bg-l1, rgba(128,128,128,0.05))', border: '1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.16))', borderRadius: '10px', padding: '12px 14px' },
      roleHead: { display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' },
      roleIndex: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '22px', height: '22px', borderRadius: '50%', background: 'var(--dsw-alias-fill-l2, rgba(59,110,246,0.12))', color: 'var(--dsw-alias-link, #3b6ef6)', fontSize: '12px', fontWeight: 700, flex: 'none' },
      route: { display: 'flex', gap: '8px', alignItems: 'center' },
      switch: { position: 'relative', width: '38px', height: '21px', borderRadius: '999px', border: 0, cursor: 'pointer', flex: 'none', background: 'var(--dsw-alias-state-idle-primary, #d1d5db)', display: 'inline-flex', alignItems: 'center', justifyContent: 'flex-start', padding: '2px' },
      switchOn: { position: 'relative', width: '38px', height: '21px', borderRadius: '999px', border: 0, cursor: 'pointer', flex: 'none', background: 'var(--dsw-alias-state-success-primary, #2f9e44)', display: 'inline-flex', alignItems: 'center', justifyContent: 'flex-end', padding: '2px' },
      /** The moving part. Without it the pill reads as a flat block, not a switch. */
      switchThumb: { width: '17px', height: '17px', borderRadius: '50%', background: 'var(--dsw-alias-label-inverse, var(--dsw-alias-label-inverse, #fff))', boxShadow: '0 1px 2px rgba(0,0,0,0.3)', transition: 'transform 120ms ease' },
      button: { minHeight: '32px', padding: '5px 12px', borderRadius: '8px', border: '1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.45))', background: 'transparent', color: 'inherit', cursor: 'pointer', font: 'inherit' },
      primary: { minHeight: '32px', padding: '5px 18px', borderRadius: '8px', border: '1px solid transparent', background: 'var(--dsw-alias-link, #3b6ef6)', color: 'var(--dsw-alias-label-inverse, #fff)', cursor: 'pointer', font: 'inherit', fontWeight: 600 },
      footer: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', position: 'sticky', bottom: 0, padding: '12px 0', marginTop: '4px', borderTop: `1px solid ${HAIRLINE}`, background: 'var(--dsh-settings-footer-bg, var(--dsw-alias-fill-l2, rgba(128,128,128,0.12)))', backdropFilter: 'blur(8px)' },
      step: { minWidth: '32px', minHeight: '32px', padding: '0 8px', borderRadius: '8px', border: '1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.45))', background: 'transparent', color: 'inherit', cursor: 'pointer', font: 'inherit', fontSize: '15px', lineHeight: 1 },
      groupTitle: { fontSize: '15px', fontWeight: 650, margin: '0 0 4px', letterSpacing: '-0.01em' },
      error: { color: STATUS_COLOR.failed },
      errorBox: { background: 'color-mix(in srgb, var(--dsw-alias-state-error-primary, #d33b3b) 7%, transparent)', border: '1px solid var(--dsw-alias-state-error-primary, rgba(229,72,77,0.35))', borderRadius: '10px', padding: '10px 14px' },
      empty: { display: 'block', border: '1px dashed var(--dsw-alias-border-l2, rgba(128,128,128,0.4))', borderRadius: '8px', padding: '10px 12px', background: 'transparent' },
      ok: { color: STATUS_COLOR.done },
      mono: { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: '12px' },
      /**
       * One switch's cell in the composer tool row. Ambient, not a card: it must not
       * compete with the model selector it sits beside, so it is one muted line on the
       * theme's own surface tokens rather than a panel with a border of its own.
       */
      loopDock: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', padding: '2px 2px', fontSize: '12px', lineHeight: 1.5, color: 'var(--dsw-alias-label-secondary, inherit)' },
      loopLabel: { fontWeight: 600 },
      /**
       * The workflow switch's lamp. Filled when the session runs workflow work, a hollow
       * ring when it does not — the non-textual half of "off", so a grey pill is never
       * the only signal that the switch is off. Both are component-local inline styles:
       * no page-level rule and nothing that touches a neighbour in the row.
       */
      dockDot: { display: 'inline-block', width: '8px', height: '8px', borderRadius: '50%', flex: 'none', background: STATUS_COLOR.done },
      dockDotOff: { display: 'inline-block', width: '8px', height: '8px', borderRadius: '50%', flex: 'none', boxSizing: 'border-box', border: '2px solid var(--dsw-alias-border-l2, var(--dsw-alias-border-l2, rgba(128,128,128,0.7)))', background: 'transparent' },
    }

    // One injected rule set for what inline styles cannot express: hairline
    // dividers between stacked rows (`.gw-row + .gw-row`), the disclosure
    // marker for the collapsed group, its inner indent, and the one thing no
    // inline style can be: a width-dependent rule.
    //
    // A field row is a two-column grid whose label column has a 200px minimum, so
    // below ~430px the pair cannot fit and the row used to push the card wider than
    // the panel — the page scrolled sideways instead of stacking. `!important` is
    // required here and nowhere else: the row's own layout is an inline style, which
    // only an `!important` rule in a stylesheet can override.
    function PageStyle() {
      return h('style', null, [
        '.gw-row + .gw-row { border-top: 1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.14)); }',
        '.gw-adv > summary { list-style: none; }',
        '.gw-adv > summary::-webkit-details-marker { display: none; }',
        '.gw-adv > summary::before { content: "▸"; display: inline-block; width: 1.2em; color: var(--dsw-alias-label-secondary, rgba(128,128,128,0.9)); }',
        '.gw-adv[open] > summary::before { content: "▾"; }',
        '.gw-adv-body { padding-left: 2px; }',
        'input[data-field]:hover, select[data-field]:hover, textarea[data-field]:hover, input[data-route-provider]:hover, select[data-route-provider]:hover, input[data-route-model]:hover, input[data-route-cap]:hover, select[data-route-model]:hover { border-color: var(--dsw-alias-link, rgba(59,110,246,0.55)); }',
        'input[data-field]:focus-visible, select[data-field]:focus-visible, textarea[data-field]:focus-visible, input[data-route-provider]:focus-visible, select[data-route-provider]:focus-visible, input[data-route-model]:focus-visible, input[data-route-cap]:focus-visible, select[data-route-model]:focus-visible { outline: 2px solid var(--dsw-alias-link, rgba(59,110,246,0.35)); outline-offset: 2px; border-color: var(--dsw-alias-link, #3b6ef6); }',
        'button[data-action]:hover:not(:disabled), button[data-add-route]:hover:not(:disabled), button[data-remove-route]:hover:not(:disabled) { border-color: var(--dsw-alias-link, rgba(59,110,246,0.6)); }',
        'button[data-action]:focus-visible, button[data-add-route]:focus-visible, button[data-remove-route]:focus-visible, button[data-step]:focus-visible, summary:focus-visible { outline: 2px solid var(--dsw-alias-link, rgba(59,110,246,0.5)); outline-offset: 2px; }',
        'button:disabled, input:disabled, select:disabled, textarea:disabled { opacity: 0.55; cursor: not-allowed; }',
        'input[data-field]:disabled, select[data-field]:disabled, textarea[data-field]:disabled, input[data-route-provider]:disabled, select[data-route-provider]:disabled, input[data-route-model]:disabled, input[data-route-cap]:disabled, select[data-route-model]:disabled { background: var(--dsw-alias-fill-l2, rgba(128,128,128,0.08)); }',
        '@media (max-width: 560px) { .gw-row { grid-template-columns: minmax(0, 1fr) !important; gap: 4px !important; } }',
        // The route chain is an inner scroll box; on a narrow window its own left rule
        // and padding are what push the card out, so they shrink first.
        '@media (max-width: 560px) { .gw-chain { padding-left: 8px !important; } }',
'@media (max-width: 560px) { .gw-route-row { flex-wrap: wrap; gap: 6px; }',
'  .gw-route-row > .gw-route-provider-wrap, .gw-route-row > .gw-route-model-wrap { flex: 1 1 calc(50% - 22px) !important; }',
'  .gw-route-row > .gw-route-cap-wrap { flex: 0 0 64px !important; margin-left: 24px; }',
'  .gw-route-row > button[data-remove-route] { margin-left: auto; }',
'}',
      ].join('\n'))
    }

    /**
     * Locate this plugin's settings namespace in the Host mirror.
     *
     * The namespace name is the Loader row id: `dsh-workflow` in the shipped
     * composition, but *whatever the profile patch calls the row*. A renamed row
     * moves the namespace, and a page bound to the literal string would silently
     * vanish (t34 residual risk). Identification is therefore layered like the
     * Host's own: the shipped id first, then the projected value — `roles` is
     * volatile and specific enough to be this plugin (T5: `switchOn` is gone,
     * fixed internally since T4).
     * @param view - the mirror's namespace view, when the Host published one.
     * @param defaultNs - the shipped namespace id.
     * @returns the namespace to bind to and how it was found.
     */
    // Rename-safe: the shipped id wins; a renamed row is recognized by all
    // its volatile keys, not by one (T5: `roles` alone under-determines —
    // the Host serves volatile `roles` for other plugins too).
    function resolveNamespace(view, defaultNs) {
      const namespaces = view === undefined || view.namespaces === undefined ? [] : view.namespaces
      const byId = namespaces.find((item) => item.ns === defaultNs)
      if (byId !== undefined) return { ns: defaultNs, how: 'id' }
      // T5: the page only owns the FIELDS scalars plus `roles` chains, so the
      // renamed-row signature is all of them — `roles` must carry the five T5
      // chains, and every visible scalar must be present.
      const byValue = namespaces.find((item) => {
        const value = item.value !== undefined && item.value !== null ? item.value : {}
        if (value.roles === undefined || value.roles === null || typeof value.roles !== 'object') return false
        if (!ROLES.every((role) => Array.isArray(value.roles[role]))) return false
        return FIELDS.every((field) => field.key in value)
      })
      if (byValue !== undefined) return { ns: byValue.ns, how: 'value' }
      return { ns: defaultNs, how: view === undefined ? 'default' : 'missing' }
    }

    /**
     * Resolve this plugin's namespace out of the settings mirror, as four states.
     *
     * The mirror (`@deepseek-ai/dsh-client-ui-settings`' `SettingsDescribeMirror`) reports
     * `{ status: 'idle'|'loading'|'ready', view, error }`, and a failed `describe()` leaves
     * `status: 'idle'` (or `'ready'` with the last good view) together with `error`. Reading
     * only the status therefore turns a Host that is *broken* into a page that says "loading"
     * forever, which is what this function used to do. The four states the page renders:
     * `loading` — no answer yet; `error` — the last answer was a failure and nothing usable
     * is held; `unavailable` — a good answer that does not carry this namespace; `ready`.
     * @param face - the settings mirror.
     * @param defaultNs - the shipped namespace id.
     * @returns the state, the namespace entry (when there is one) and how it was found.
     */
    function useNamespace(face, defaultNs) {
      const snapshot = useSyncExternalStore(
        (listener) => face.subscribe(listener),
        () => face.getSnapshot(),
        () => face.getSnapshot(),
      )
      const view = snapshot.view
      const resolved = resolveNamespace(view, defaultNs)
      const entry = view === undefined ? undefined : view.namespaces.find((candidate) => candidate.ns === resolved.ns)
      const failure = snapshot.error === undefined || snapshot.error === null ? undefined : String(snapshot.error)
      let status = 'ready'
      if (entry === undefined) {
        if (failure !== undefined) status = 'error'
        else status = snapshot.status === 'ready' ? 'unavailable' : 'loading'
      }
      return {
        status,
        entry,
        error: failure,
        ns: resolved.ns,
        how: resolved.how,
        // The Host declares read-only at the view level; a namespace entry carries no such
        // flag. Reading `entry.writable` (as the page did) therefore never fired, and a
        // read-only Host left every control live and refused each save instead.
        writable: view === undefined || view.writable !== false,
      }
    }

    /**
     * Read the runtime's model catalog from the settings mirror: provider ids to
     * their declared model ids. Mirrors the host-side reader in `src/settings.ts`
     * (`llm.listConfigurableProviders` + `settings.describe`), but against the
     * browser face shape (`{ namespaces: [{ ns, value }] }`).
     *
     * Returns undefined when the runtime exposes nothing usable; every dropdown
     * caller falls back to a free-text input in that case.
     * @param face - the settings mirror.
     * @returns provider ids and their model lists, or undefined.
     */
    function readCatalog(face) {
      try {
        if (face === undefined || face === null || typeof face.getSnapshot !== 'function') return undefined
        const snapshot = face.getSnapshot()
        const namespaces = snapshot === undefined || snapshot.view === undefined || snapshot.view.namespaces === undefined
          ? []
          : snapshot.view.namespaces
        // Provider sections live under their own namespaces (e.g. `llm-p1` with
        // `value.providers.p1.models`); collect every `models` list found there.
        const catalog = {}
        let found = false
        for (const item of namespaces) {
          const value = item === undefined || item.value === undefined || item.value === null ? {} : item.value
          const providers = value.providers
          if (providers === undefined || providers === null || typeof providers !== 'object') continue
          for (const [provider, entry] of Object.entries(providers)) {
            if (entry === undefined || entry === null || typeof entry !== 'object') continue
            const models = entry.models
            if (!Array.isArray(models)) continue
            const ids = []
            for (const model of models) {
              if (typeof model === 'string' && model !== '') ids.push(model)
              else if (model !== null && typeof model === 'object' && typeof model.id === 'string' && model.id !== '') ids.push(model.id)
            }
            if (ids.length > 0) { catalog[provider] = ids; found = true }
          }
        }
        return found ? catalog : undefined
      } catch {
        return undefined
      }
    }

    /**
     * One form row: label on the left, control on the right.
     * T5 carries no usage hints (the mock has none): title only.
     * The raw field key is never rendered; it survives only as `data-field`.
     */
    function FieldRow(props) {
      const { fieldKey, title, control } = props
      const controlId = 'gw-field-' + fieldKey
      return h('div', { style: styles.row, className: 'gw-row', 'data-field': fieldKey },
        h('label', { style: styles.label, htmlFor: controlId },
          h('span', { style: styles.labelTitle }, title)),
        h('div', { style: styles.control }, control))
    }

    function Toggle(props) {
      const { on, disabled, onFlip, label, id, ariaLabel } = props
      return h('span', { style: { display: 'inline-flex', gap: '8px', alignItems: 'center' } },
        h('button', {
          type: 'button', id, role: 'switch', 'aria-label': ariaLabel, 'aria-checked': on === true,
          style: on === true ? styles.switchOn : styles.switch, disabled,
          onClick: () => onFlip(!on),
        },
        // The thumb is what makes the state visible at a glance; the pill alone is a block.
        h('span', { 'data-switch-thumb': true, 'aria-hidden': 'true', style: styles.switchThumb })),
        h('span', null, label))
    }

    function EnumField(props) {
      const { field, value, disabled, onChange, t, id, ariaLabel } = props
      const optionKey = (option) => `option.${field.key}.${option}`
      const known = new Set(field.options.map((option) => String(option)))
      const current = String(value)
      // An out-of-range stored value (a legacy patch, a hand edit) must stay
      // selectable: a bare <select> would render blank and drop the value on
      // the next save. Show it as its own first row so nothing is lost.
      const rows = known.has(current) ? field.options : [current, ...field.options]
      return h('select', {
        style: { ...styles.input, ...styles.narrow, width: 'auto' }, value: current, disabled,
        id: id || ('gw-field-' + field.key), 'aria-label': ariaLabel || t(['field', field.key].join('.')),
        onChange: (event) => onChange(field.key, event.target.value),
        'data-field': field.key,
      }, rows.map((option) => {
        const label = translate(undefined, optionKey(option)) === optionKey(option)
          ? option
          : t(optionKey(option))
        return h('option', { key: option, value: option }, label)
      }))
    }

    /**
     * One route row: provider dropdown + model dropdown, with free-text fallback.
     *
     * The catalog comes from the runtime's settings mirror (provider sections
     * declare their models); when the runtime exposes nothing, both controls
     * degrade to text inputs so the page never depends on a hard-coded list.
     */
    function RouteRow(props) {
      const { role, index, route, identity, disabled, onUpdate, onRemove, catalog, t, invalid } = props
      const provider = String((route && route.provider) || '')
      const model = String((route && route.model) || '')
      const capRaw = route === undefined || route === null ? undefined : route.maxInFlight
      const capText = capRaw === undefined || capRaw === null ? '' : String(capRaw)
      const providers = catalog !== undefined && catalog !== null && typeof catalog === 'object' ? Object.keys(catalog) : []
      const models = provider !== '' && catalog !== undefined && catalog[provider] !== undefined ? catalog[provider] : []
      const knownProvider = provider === '' || providers.includes(provider)
      const knownModel = model === '' || models.includes(model)
      const missingModel = model.trim() === ''
      const badCap = capRaw !== undefined && capRaw !== null && String(capRaw).trim() !== '' &&
        (!Number.isSafeInteger(Number(capRaw)) || Number(capRaw) < ROUTE_INFLIGHT_MIN || Number(capRaw) > ROUTE_INFLIGHT_MAX)
      const rowInvalid = invalid === true || missingModel || badCap
      const badStyle = rowInvalid ? { borderColor: STATUS_COLOR.failed } : null
      const providerControl = providers.length === 0 || !knownProvider
        ? h('input', {
          type: 'text', placeholder: t('roles.manualProvider'), value: provider, disabled,
          style: badStyle === null ? styles.input : { ...styles.input, ...badStyle }, 'data-route-provider': `${role}-${index}`,
          id: 'gw-route-' + identity + '-provider',
          'aria-label': t(['role', role].join('.')) + ' · ' + (index + 1) + ' · ' + t('roles.providerLabel'),
          onChange: (event) => onUpdate({ provider: event.target.value }),
        })
        : h('select', {
          style: badStyle === null ? styles.input : { ...styles.input, ...badStyle }, value: provider, disabled,
          'data-route-provider': `${role}-${index}`,
          id: 'gw-route-' + identity + '-provider',
          'aria-label': t(['role', role].join('.')) + ' · ' + (index + 1) + ' · ' + t('roles.providerLabel'),
          onChange: (event) => onUpdate({ provider: event.target.value, model: '' }),
        },
        h('option', { key: '', value: '' }, t('roles.providerPlaceholder')),
        providers.map((name) => h('option', { key: name, value: name }, name)))
      const modelControl = models.length === 0 || !knownModel
        ? h('input', {
          type: 'text', placeholder: t('roles.modelPlaceholder'), value: model, disabled,
          style: badStyle === null ? styles.input : { ...styles.input, ...badStyle }, 'data-route-model': `${role}-${index}`,
          id: 'gw-route-' + identity + '-model',
          'aria-label': t(['role', role].join('.')) + ' · ' + (index + 1) + ' · ' + t('roles.modelLabel'),
          'aria-invalid': missingModel || invalid === true,
          onChange: (event) => onUpdate({ model: event.target.value }),
        })
        : h('select', {
          style: badStyle === null ? styles.input : { ...styles.input, ...badStyle }, value: model, disabled,
          'data-route-model': `${role}-${index}`,
          id: 'gw-route-' + identity + '-model',
          'aria-label': t(['role', role].join('.')) + ' · ' + (index + 1) + ' · ' + t('roles.modelLabel'),
          'aria-invalid': missingModel || invalid === true,
          onChange: (event) => onUpdate({ model: event.target.value }),
        },
        h('option', { key: '', value: '' }, t('roles.modelPlaceholder')),
        models.map((name) => h('option', { key: name, value: name }, name)))
      return h('div', { key: identity, style: styles.route, 'data-route-id': identity, className: 'gw-route-row' },
        h('span', { style: { ...styles.hint, minWidth: '18px', textAlign: 'center' } }, `${index + 1}`),
        h('span', { className: 'gw-route-provider-wrap', style: { flex: '1 1 0', minWidth: 0 } }, providerControl),
        h('span', { className: 'gw-route-model-wrap', style: { flex: '1 1 0', minWidth: 0 } }, modelControl),
        h('span', { className: 'gw-route-cap-wrap', style: { flex: '0 0 64px', minWidth: 0 }, title: t('roles.capLabel') },
          h('input', {
            type: 'number', placeholder: t('roles.capPlaceholder'), value: capText, disabled,
            style: badCap ? { ...styles.input, textAlign: 'center', borderColor: STATUS_COLOR.failed } : { ...styles.input, textAlign: 'center' }, min: ROUTE_INFLIGHT_MIN, max: ROUTE_INFLIGHT_MAX, step: 1,
            'data-route-cap': `${role}-${index}`,
            id: 'gw-route-' + identity + '-cap',
            'aria-label': t(['role', role].join('.')) + ' · ' + (index + 1) + ' · ' + t('roles.capLabel'),
            'aria-invalid': badCap || invalid === true,
            onChange: (event) => onUpdate({ maxInFlight: event.target.value === '' ? undefined : Number(event.target.value) }),
          })),
        h('button', {
          type: 'button', style: { ...styles.button, flex: 'none' }, disabled,
          onClick: onRemove,
          'data-remove-route': `${role}-${index}`,
          'aria-label': t('roles.remove') + ' · ' + t(['role', role].join('.')) + ' · ' + (index + 1),
        }, t('roles.remove')))
    }

    const ROLE_ORDER = { planner: 1, worker: 2, verifier: 3, supervisor: 4, synthesizer: 5 }
    // Keep React route identity outside persisted configuration; edited rows inherit it.
    const ROUTE_IDENTITIES = new WeakMap()
    let ROUTE_ID_SEQUENCE = 0
    function routeIdentity(role, route) {
      if (route === null || typeof route !== 'object') return role + '-route-' + (++ROUTE_ID_SEQUENCE)
      let identity = ROUTE_IDENTITIES.get(route)
      if (identity === undefined) {
        identity = role + '-route-' + (++ROUTE_ID_SEQUENCE)
        ROUTE_IDENTITIES.set(route, identity)
      }
      return identity
    }

    /**
     * The guardian model row (Q8): one route, not a chain, first in the roles
     * group. Its failure modes differ from a chain on purpose — the adjudicator
     * has no fallback, so the row is a single provider/model pair and a blank
     * model reads as "off" (adjudication disabled, timeouts fail straight to
     * the task's bounded retry).
     *
     * `data-field` mirrors the FieldRow contract: this is a declared field whose
     * control is not a FieldRow, and the page-wide "every declared field has a
     * row" guard in test/client.spec.ts reads that attribute to see it.
     */
    function GuardianModelRow(props) {
      const { route, disabled, catalog, t, onChangeRoute } = props
      const provider = String((route && route.provider) || '')
      const model = String((route && route.model) || '')
      const providers = catalog !== undefined && catalog !== null && typeof catalog === 'object' ? Object.keys(catalog) : []
      const models = provider !== '' && catalog !== undefined && catalog[provider] !== undefined ? catalog[provider] : []
      const knownProvider = provider === '' || providers.includes(provider)
      const knownModel = model === '' || models.includes(model)
      const providerControl = providers.length === 0 || !knownProvider
        ? h('input', {
          type: 'text', placeholder: t('roles.manualProvider'), value: provider, disabled,
          style: styles.input, 'data-route-provider': 'guardianModel',
          'aria-label': t('field.guardianModel') + ' · ' + t('roles.providerLabel'),
          onChange: (event) => onChangeRoute({ provider: event.target.value, model }),
        })
        : h('select', {
          style: styles.input, value: provider, disabled, 'data-route-provider': 'guardianModel',
          'aria-label': t('field.guardianModel') + ' · ' + t('roles.providerLabel'),
          onChange: (event) => onChangeRoute({ provider: event.target.value, model: '' }),
        },
        h('option', { key: '', value: '' }, t('roles.providerPlaceholder')),
        providers.map((name) => h('option', { key: name, value: name }, name)))
      const modelControl = models.length === 0 || !knownModel
        ? h('input', {
          type: 'text', placeholder: t('roles.modelPlaceholder'), value: model, disabled,
          style: styles.input, 'data-route-model': 'guardianModel',
          'aria-label': t('field.guardianModel') + ' · ' + t('roles.modelLabel'),
          onChange: (event) => onChangeRoute({ provider, model: event.target.value }),
        })
        : h('select', {
          style: styles.input, value: model, disabled, 'data-route-model': 'guardianModel',
          'aria-label': t('field.guardianModel') + ' · ' + t('roles.modelLabel'),
          onChange: (event) => onChangeRoute({ provider, model: event.target.value }),
        },
        h('option', { key: '', value: '' }, t('roles.modelPlaceholder')),
        models.map((name) => h('option', { key: name, value: name }, name)))
      return h('div', { style: styles.roleCard, 'data-gw-guardian': true, 'data-field': 'guardianModel' },
        h('div', { style: styles.roleHead },
          h('span', { style: styles.roleIndex }, '·'),
          h('strong', null, t('field.guardianModel'))),
        h('p', { style: styles.hint, 'data-gw-guardian-hint': true }, t('field.guardianModel.hint')),
        h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
          h('span', { style: { flex: '1 1 0', minWidth: 0 } }, providerControl),
          h('span', { style: { flex: '1 1 0', minWidth: 0 } }, modelControl)))
    }

    function RoleChain(props) {
      const { role, chain, disabled, onChange, catalog, t, badRows } = props
      const update = (index, patch) => {
        const next = chain.map((route, position) => {
          if (position !== index) return route
          const updated = { ...route, ...patch }
          ROUTE_IDENTITIES.set(updated, routeIdentity(role, route))
          return updated
        })
        onChange(next)
      }
      return h('div', { style: styles.roleCard },
        h('div', { style: styles.roleHead },
          h('span', { style: styles.roleIndex }, String(ROLE_ORDER[role] || '·')),
          h('strong', null, t(`role.${role}`))),
        h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
          h('span', { style: styles.hint }, t(chain.length === 1 ? 'roles.countOne' : 'roles.count', { count: chain.length, limit: CHAIN_LIMIT })),
          h('button', {
            type: 'button', style: styles.button, disabled: disabled || chain.length >= CHAIN_LIMIT,
            onClick: () => onChange([...chain, { provider: '', model: '' }]),
            'data-add-route': role,
            'aria-label': t('roles.add') + ' · ' + t(['role', role].join('.')),
          }, t('roles.add'))),
        h('div', { style: styles.chain, className: 'gw-chain' },
          chain.length === 0
            ? h('span', { style: { ...styles.hint, ...styles.empty } }, t('roles.empty'))
            : chain.map((route, index) => {
              const identity = routeIdentity(role, route)
              return h(RouteRow, {
                key: identity, identity, role, index, route, disabled, catalog, t,
                invalid: badRows !== undefined && badRows.has(`${role}-${index}`),
                onUpdate: (patch) => update(index, patch),
                onRemove: () => onChange(chain.filter((_route, position) => position !== index)),
              })
            })))
    }

    /**
     * The version/upgrade card: installed version, newest release, and the one button
     * that can actually move it.
     *
     * The static `PLUGIN_VERSION` / `UPDATE_LATEST` pair plus the copyable command stay the
     * honest baseline: they are what this page knows without asking anyone, they are what a
     * reader gets in a composition with no update route at all, and they never go away.
     * Once the Host has answered, its `update.command` replaces the frozen baseline in all
     * three places the command appears (the body sentence, the command line, the copy
     * button) — a static line pointing at `#v0.13.31` next to "0.13.32 is available" would
     * install the older release, which is the mistake this button exists to end.
     * The button adds a Host answer on top — `src/update-surface.ts` is the only place a
     * browser click can reach an install, because `dsh plugin add` is a system command this
     * page cannot run.
     *
     * Four phases, each rendered as `data-gw-update-phase`:
     *
     * - `check` — the resting state. The primary button reads the route
     *   (`data-action="update-check"`); once the answer says a strictly newer release is
     *   available *and* this Host can install, the same button becomes
     *   `data-action="update-install"` and names the target. A Host that answers
     *   `canInstall: false` keeps the copy line and says so instead of offering a button.
     * - `installing` — one POST in flight; the primary button is disabled, and the copy
     *   line stays visible because that is the fallback if the click never finishes.
     * - `latest` — nothing newer, or an install whose read-back equals the target. The
     *   card shows the read-back version and says that a page refresh is what activates the
     *   build. It never reloads or navigates: that is the reader's decision.
     * - `failed` — the failure sentence with the code as an attribute, and the read again.
     *
     * Nothing runs on mount: no GET, no POST on first paint. A failed install is retried
     * from a fresh read, never by re-posting the same request blindly.
     * @param props - `{ t }`, the guarded translator, plus an optional `updateFetch` (tests
     *   pass a fake; production uses the page's own fetch).
     */
    function UpdateCard(props) {
      const { t } = props
      const fetchImpl = typeof props.updateFetch === 'function'
        ? props.updateFetch
        : (typeof fetch === 'function' ? fetch.bind(undefined) : undefined)
      const [copied, setCopied] = useState(false)
      /**
       * The card's one state cell.
       *
       * `status` (the last Host answer) survives a failure on purpose: the numbers on
       * screen should not vanish because a later call went wrong. `checking` is a read in
       * flight inside the `check` phase; `installed` is what an install read back and
       * `restored` is the version a rollback put back.
       */
      const [state, setState] = useState(() => ({
        phase: 'check',
        status: undefined,
        checking: false,
        installed: undefined,
        restored: undefined,
        code: undefined,
        error: undefined,
        command: undefined,
      }))
      const known = state.status
      /**
       * The one command line the card prints, copies and interpolates.
       *
       * Two answers can name it. A status answer (`update.command`) names the release it
       * just reported. A refused install can name one too: the Host answers the line that
       * is still valid after the click failed — the newest release it could confirm, or
       * the tag that was asked for when it could not read the list at all. That failure
       * answer wins because it is the newer fact; a failure that names nothing keeps the
       * line already on screen. With no answer at all — first paint, a dead socket — the
       * static baseline is still byte for byte what is shown.
       */
      const command = state.command !== undefined && state.command !== ''
        ? state.command
        : (known !== undefined && typeof known.command === 'string' && known.command !== ''
          ? known.command
          : UPDATE_COMMAND)
      const copy = () => {
        try {
          const done = () => setCopied(true)
          if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            Promise.resolve(navigator.clipboard.writeText(command)).then(done, done)
          } else {
            done()
          }
        } catch {
          setCopied(true)
        }
      }
      // What is on disk, in the order the page can know it: an install's read-back, the
      // version a rollback restored, the Host's own reading, and only then the version this
      // build shipped as. The body sentence and the verdict both follow it, so the card
      // cannot say "installed 0.13.31, latest 0.13.32" next to "you are on the latest".
      const readback = state.installed !== undefined
        ? state.installed.to
        : (state.restored !== undefined && state.restored !== null
          ? state.restored
          : (known !== undefined && known.current !== null ? known.current : PLUGIN_VERSION))
      const target = known !== undefined && known.latest !== null ? known.latest : UPDATE_LATEST
      const newer = isNewerVersion(target, readback)
      const canInstall = known !== undefined && known.canInstall === true && newer
      // A status that could not name a release leaves nothing to install: no command, no
      // "finish the upgrade", no copy button. The body already says the list was unread.
      const blind = known !== undefined && known.latest === null
      /** The Host named a release: the only state in which "nothing newer" is a verdict. */
      const answered = known !== undefined && known.latest !== null
      /** No command belongs on the card: nothing was read, or nothing newer exists. */
      const nothingToDo = blind || (answered && !newer)

      /** Paint one status answer, or the reason there is none. */
      const applyStatus = (result) => {
        if (result.ok !== true) {
          setState((live) => ({ ...live, phase: 'failed', checking: false, code: result.code, error: result.error }))
          return
        }
        const update = result.update
        const latest = update.latest !== null ? update.latest : UPDATE_LATEST
        const installedNow = update.current !== null ? update.current : PLUGIN_VERSION
        setState({
          // "Nothing newer" is the Host's verdict and is shown as such; a newer release
          // this Host cannot install stays in `check`, where the note explains why.
          // "No tags read" is not "you are on the latest": the phase must not claim a
          // verdict the Host did not give. Only a named release can be compared.
          phase: update.latest === null || isNewerVersion(latest, installedNow) ? 'check' : 'latest',
          status: update,
          checking: false,
          installed: undefined,
          restored: undefined,
          code: undefined,
          error: undefined,
          // A fresh status names the line for its own release; an older failure's line
          // must not outrank it.
          command: undefined,
        })
      }

      /** Read the route and repaint. The only thing that ever calls {@link checkUpdate}. */
      const runCheck = () => {
        setState((live) => ({
          ...live,
          phase: 'check',
          checking: true,
          code: undefined,
          error: undefined,
          // The answer on its way decides the line; a refused install's line is not the
          // last word once a fresh read is in flight.
          command: undefined,
        }))
        void checkUpdate(fetchImpl).then(applyStatus)
      }

      /** One install, pinned to the release on screen. */
      const install = () => {
        // One POST per click: a second press while the first is in flight is a no-op, not
        // a second install, even in a carrier that still delivers the event.
        if (state.phase !== 'check' || !canInstall) return
        const wanted = target
        setState((live) => ({ ...live, phase: 'installing', checking: false, code: undefined, error: undefined }))
        void installUpdate(`v${wanted}`, fetchImpl).then((result) => {
          if (result.ok !== true) {
            setState((live) => ({
              ...live,
              phase: 'failed',
              code: result.code,
              error: result.error,
              restored: result.restored,
              // The refusal's own line outranks the one the last status printed; a
              // refusal that names none keeps the line already on screen.
              command: typeof result.command === 'string' && result.command !== ''
                ? result.command
                : live.command,
            }))
            return
          }
          setState((live) => ({
            ...live,
            // `latest` is a claim about the disk, so it is only made when the read-back
            // equals the tag that was asked for. Any other number stays in `check` with
            // that number on screen, and the next press reads the Host again.
            phase: result.installed.to === wanted ? 'latest' : 'check',
            installed: result.installed,
            code: undefined,
            error: undefined,
            command: undefined,
          }))
        })
      }

      const primary = state.phase === 'installing'
        ? h('button', {
          type: 'button', style: styles.primary, disabled: true, onClick: install,
          'data-action': 'update-install', 'data-gw-update-busy': true,
        }, t('update.installing'))
        : state.phase === 'latest'
          // Still a check button: the answer "nothing newer" is a moment in time, and a
          // release published after it can only be noticed by asking again. Disabling it
          // left a reload as the only way to learn about a new release.
          ? h('button', {
            type: 'button', style: styles.button, disabled: state.checking === true, onClick: runCheck,
            'data-action': 'update-check',
          }, t('update.check'))
          : state.phase === 'check' && canInstall
            ? h('button', {
              type: 'button', style: styles.primary, disabled: state.checking === true, onClick: install,
              'data-action': 'update-install',
            }, t('update.install', { target }))
            // `check` before anything was asked, and `failed` on the way back in: both read
            // the route, and neither installs anything.
            : h('button', {
              type: 'button', style: styles.button, disabled: state.checking === true, onClick: runCheck,
              'data-action': 'update-check',
            }, t('update.check'))

      return h('div', {
        style: styles.card,
        'data-gw-update': `${PLUGIN_VERSION}:${UPDATE_LATEST}`,
        'data-gw-update-phase': state.phase,
        'data-gw-update-can-install': canInstall ? 'yes' : 'no',
      },
        h('h3', { style: styles.groupTitle }, t('update.title')),
        // `latest: null` means the Host could not read the list, not that this build is
        // the newest: the body must not name a release the Host never named.
        h('p', { style: styles.hint },
          blind
            ? t('update.body.blind', { current: readback })
            // A Host that answered "nothing newer" must not then hand the reader
            // `… #v<their own version>` and tell them to "upgrade with" it: a command that
            // reinstalls what is already there, printed above the verdict saying there is
            // nothing to upgrade. Before any answer the card keeps the static line, because
            // the constant pair is this build's own opinion, not a release it found.
            : answered && !newer
              ? t('update.body.latest', { current: readback, target })
              : t('update.body', { current: readback, target, command })),
        nothingToDo
          ? null
          : h('p', { style: styles.mono, 'data-gw-update-command': true }, command),
        // The verdict needs an answer behind it. Before the first status `newer` is
        // computed from this build's own constants, so printing "you are on the latest
        // release" would be the page deciding a question it never asked; an answer that
        // could not name a release (`latest === null`) is not an "up to date" either.
        // `failed` stays silent for the reason it always did: a claim printed next to
        // "we could not ask" is a contradiction the reader cannot resolve.
        state.phase === 'failed' || known === undefined || known.latest === null
          ? null
          : h('p',
            { style: styles.hint, 'data-gw-update-state': newer ? 'newer' : 'latest' },
            newer ? t('update.state.newer', { target }) : t('update.state.latest')),
        // Degraded mode: a newer release exists but this Host cannot install it (no plugin
        // manager, or it cannot read the installed row). The reason rides along as an
        // attribute so the sentence stays one sentence.
        known !== undefined && known.canInstall !== true && newer
          ? h('p',
            {
              style: styles.warn,
              'data-gw-update-unavailable': true,
              'data-gw-update-reason': known.reason === undefined ? 'update/unavailable' : known.reason,
            },
            t('update.unavailable'))
          : null,
        // The note is about a build that just landed on disk: only the install read-back
        // sets `installed`. A status answer saying "you are on the latest" installed
        // nothing, so telling the reader to refresh would contradict the line above it.
        state.phase === 'latest' && state.installed !== undefined
          ? h('p', { style: styles.hint, 'data-gw-update-refresh': true }, t('update.refresh'))
          : null,
        state.phase === 'failed'
          ? h('p',
            {
              style: styles.error,
              'data-gw-update-error': state.error === undefined ? '' : String(state.error),
              'data-gw-update-error-code': state.code === undefined ? 'update/response' : String(state.code),
            },
            t('update.failed', { message: state.error === undefined ? '?' : String(state.error) }))
          : null,
        // Everything that hands the reader a command to run — the line, the "paste it into
        // a terminal" note and the copy button — follows the line's own condition: with
        // nothing to upgrade, each of them offered a command that reinstalls this version.
        nothingToDo
          ? null
          : h('p', { style: styles.hint, 'data-gw-update-terminal': true }, t('update.terminal')),
        h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
          h('span', { style: styles.hint, 'data-gw-update-current': readback }, `${t('update.current')}: ${readback}`),
          primary,
          nothingToDo
            ? null
            : h('button', { type: 'button', style: styles.button, onClick: copy, 'data-action': 'update-copy' }, t('update.copy'))))
    }

    /**
     * The live one-line status under the intro, derived from the current draft:
     * the value a session with no `/workflow` record reports. It is a default, not a
     * router — admitting a reviewed block stays the session's own record's job.
     * It follows the draft in real time and is never saved.
     */
    function StatusLine(props) {
      const { draft, t } = props
      const on = draft.workflowDefault === 'on'
      const key = on ? 'status.on' : 'status.off'
      const detailKey = `${key}.detail`
      const dot = on ? STATUS_COLOR.done : STATUS_COLOR.pending
      return h('div', {
        style: on ? styles.statusOn : styles.statusOff,
        role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true',
        'data-settings-status': true,
      },
        h('span', { style: { ...styles.statusDot, background: dot } }),
        h('strong', null, t(key)),
        h('span', { style: { marginLeft: '8px', opacity: 0.75, fontSize: '12px' } }, t(detailKey)))
    }

    function WorkflowPage(props) {
      // `t` is the framework's locale seat when the registration declared `locale: NS`
      // (it re-derives on every locale revision), and the bundle's own translator when the
      // composition has no locale plugin. Either way the guard below refuses to render a
      // key: a seat whose dictionary is not registered answers with the key itself, and
      // `field.maxConcurrency` is not something this page may show a reader.
      const t = guardedTranslator(props.t, typeof props.translateOwn === 'function' ? props.translateOwn : translator(FALLBACK_LOCALE))
      // The plugin manager renders this same registration twice: once as the card's
      // one-line description (`view: 'summary'`) and once as the detail page.
      if (props.view === 'summary') {
        return t('card.summary')
      }
      const namespace = useNamespace(props.face, props.defaultNs === undefined ? NS : props.defaultNs)
      // Whether the "进度" tab is mounted is a page-visible fact, not a console detail:
      // the tab needs `uiConversation`/`sessions`, and in a composition without them the
      // reader sees no third tab and no reason for its absence — so the reason is here.
      // The store is read through the same snapshot mechanism the form uses, so the note
      // appears the moment the tab's services resolve (or fail).
      const progressStore = props.progressStatus === undefined ? PROGRESS_STATUS_UNKNOWN : props.progressStatus
      const progressState = useSyncExternalStore(progressStore.subscribe, progressStore.getSnapshot)
      const progressNote = progressState === 'unknown' || progressState === 'mounted'
        ? null
        : h('p', {
          style: styles.warn, 'data-progress-note': progressState,
          role: progressState === 'failed' ? 'alert' : 'status',
          'aria-live': progressState === 'failed' ? 'assertive' : 'polite',
          'aria-atomic': 'true',
        },
          progressState === 'failed'
            ? t('status.progressFailed', { message: String(progressStore.getMessage === undefined ? '' : progressStore.getMessage() || '') })
            : t('status.progressMissing'))
      const form = props.getForm(namespace.ns)
      const entry = namespace.entry
      const value = entry === undefined ? undefined : entry.value
      const [draft, setDraft] = useState(() => draftOf(value))
      const [saving, setSaving] = useState(false)
      const [message, setMessage] = useState(undefined)
      const [retrying, setRetrying] = useState(false)
      // Re-seed the draft whenever the Host publishes a different document revision.
      const revision = entry === undefined ? undefined : entry.revision
      const stamp = `${String(revision)}:${namespace.status}`
      useEffect(() => { setDraft(draftOf(value)) }, [stamp])
      const errors = useMemo(() => validate(draft), [draft])
      // Row-level error marks: `missingModel`/`tooLong`/`duplicate`/`badCap`
      // carry `{ role, index }` (1-based) — the chain marks exactly those rows
      // red so the reader sees which row blocks the save.
      const badRows = useMemo(() => {
        const marks = new Set()
        for (const error of errors) {
          const params = error === undefined || error.params === undefined ? {} : error.params
          if (typeof params.role === 'string' && Number.isSafeInteger(params.index)) {
            marks.add(`${params.role}-${Number(params.index) - 1}`)
          }
        }
        return marks
      }, [errors])
      const ops = useMemo(() => opsFor(draft, value), [draft, value])
      const warnEmptyCap = useMemo(() => emptyCapWarn(draft), [draft])
      // Keyed on the live document, not the draft: an overrun is a fact about what is
      // stored, and it stops being one when the save lands (the revision bumps and the
      // draft is re-seeded from the new value). The entry is passed whole so the banner
      // can read the stored `user` layer instead of the clamped `value` (B01).
      const warnLimits = useMemo(() => limitOverrunWarn(entry), [entry, value, stamp])
      // "Save {cap} or lower here and this notice goes away" — but the draft already shows
      // the clamped value, so there was nothing to change, `ops` was empty, Save was disabled
      // and the notice could never clear. The write the banner describes is offered as an op
      // whenever an overrun is the only reason left to save.
      const pendingOps = useMemo(() => {
        if (ops.length > 0) return ops
        return warnLimits.map((item) => ({ op: 'set', path: [item.key], value: draft[item.key] }))
      }, [ops, warnLimits, draft])
      // D-155: the removed keys come from the plugin's own read-only route, not from the
      // settings document — the Host projects `user` through the namespace's schema, so a
      // leftover key is never in `entry.user`. Read once per mount, silently: a Host
      // without the route simply has nothing to say, and that is not a page error.
      const warnRemoved = useSyncExternalStore(configNotices.subscribe, configNotices.getSnapshot)
      useEffect(() => { void refreshConfigNotices() }, [])
      const disabled = saving || namespace.status !== 'ready' || entry === undefined || namespace.writable === false
      // Two ways this page can be alive but unusable, both of which used to be silent: the
      // Host publishes no document, or it publishes one it refuses to write. Every control
      // and both buttons are disabled either way, so without a sentence the page is simply
      // dead. `undefined` when there is nothing to say.
      const unusableNote = namespace.writable === false ? t('status.readOnly') : undefined
      const onChange = (key, next) => setDraft((current) => ({ ...current, [key]: next }))
      const setChain = (role, next) => setDraft((current) => ({ ...current, roles: { ...current.roles, [role]: next } }))
      const catalog = useMemo(() => readCatalog(props.face), [props.face, stamp])
      const save = async () => {
        if (errors.length > 0 || pendingOps.length === 0) return
        setSaving(true)
        setMessage(undefined)
        try {
          const accepted = await form.mutate(pendingOps, revision)
          // The message is stored as a key, not as prose, so a language switch mid-session
          // re-renders it in the new language instead of stranding the old one.
          setMessage(accepted === true ? { kind: 'ok', key: 'status.saved' } : { kind: 'error', key: 'status.refused' })
        } catch (error) {
          setMessage({ kind: 'error', key: 'status.writeFailed', params: { message: (error && error.message) || error } })
        } finally {
          setSaving(false)
        }
      }

      /**
       * Ask the Host for the settings document again.
       *
       * `load()` is the mirror's own refresh entry point (`SettingsDescribeMirror.load`,
       * the one `ensure()` calls when it is idle) and is the only documented way for a
       * plugin to retry a failed `describe()`. A composition that does not expose it
       * simply gets no retry button, which is why the button is built from the face
       * rather than assumed to exist.
       */
      const retry = typeof props.face !== 'undefined' && props.face !== null && typeof props.face.load === 'function'
        ? () => {
          setRetrying(true)
          Promise.resolve()
            .then(() => props.face.load())
            .catch(() => undefined)
            .then(() => setRetrying(false))
        }
        : undefined

      // Three states, kept apart on purpose: a page that is still reading, a read that
      // failed (with one way out), and a Host that answers but does not serve this
      // namespace (the plugin is off — retrying cannot help, so no button is offered).
      if (namespace.status === 'loading' || (entry !== undefined && value === undefined)) {
        return h('div', { style: styles.state, 'data-settings-state': 'loading' },
          h('p', { style: styles.hint }, t('status.loading')))
      }
      if (namespace.status === 'error' || namespace.status === 'unavailable') {
        const failed = namespace.status === 'error'
        const reload = failed ? retry : undefined
        return h('div', { style: styles.state, 'data-settings-state': namespace.status },
          h('p', { style: failed ? styles.error : styles.hint },
            failed
              ? t('status.loadError', { message: namespace.error })
              : t('status.unavailable')),
          reload === undefined
            ? null
            : h('button', {
              type: 'button', style: styles.button, 'data-action': 'retry',
              disabled: retrying, onClick: reload,
            }, t('action.retry')))
      }

      // T5: no usage hints anywhere on the page (mock has none).
      const fieldByKey = (key) => FIELDS.find((field) => field.key === key)
      // Number input with a unit suffix (paired `unit.*` dict keys).
      // The FIELDS min/max/def stay untouched.
      // Q9 (v0.13): a field whose stored unit differs from the unit it is edited in.
      // The value stays milliseconds everywhere else (schema, validation, report);
      // only the control converts, so nothing downstream has to know about minutes.
      const NUMBER_SCALES = { timeoutMs: 60000, childTimeoutMs: 60000 }
      const NUMBER_UNITS = {
        maxConcurrency: 'unit.jobs',
        maxTasks: 'unit.tasks',
        timeoutMs: 'unit.deadlineMinutes',
        childTimeoutMs: 'unit.childMinutes',
        loopMaxRounds: 'unit.rounds',
        loopFailStreak: 'unit.failures',
        loopIntervalMin: 'unit.minutes',
        iterateIntervalMin: 'unit.minutes',
      }
      const numberRow = (key) => {
        const field = fieldByKey(key)
        const unitKey = NUMBER_UNITS[key]
        const raw = draft[key]
        const scale = NUMBER_SCALES[key] || 1
        // The control shows `stored / scale`; every write multiplies back, so the
        // stored value never leaves milliseconds.
        const shown = raw === '' || raw === undefined ? '' : String(Number(raw) / scale)
        // Both bounds are whole numbers of the shown unit: a reader never sees a
        // fractional maximum, and the top step still lands inside the stored bound.
        const shownMin = Math.ceil(field.min / scale)
        const shownMax = Math.floor(field.max / scale)
        const step = (delta) => {
          const base = raw === '' || raw === undefined || !Number.isSafeInteger(Number(raw))
            ? field.def / scale
            : Number(raw) / scale
          const next = (base + delta) * scale
          onChange(key, Math.min(field.max, Math.max(field.min, Math.round(next))))
        }
        return h(FieldRow, {
          key, fieldKey: key, title: t(`field.${key}`),
          control: h('span', null,
            h('span', { style: { display: 'inline-flex', gap: '8px', alignItems: 'center' } },
              h('button', {
                type: 'button', style: styles.step, disabled: disabled || raw === '' || Number(raw) / scale <= shownMin,
                onClick: () => step(-1), 'aria-label': t(['field', key].join('.')) + ' · ' + t('action.decrease'), 'data-step': `${key}-down`,
              }, '−'),
              h('input', {
                type: 'number', style: { ...styles.input, ...styles.narrow, textAlign: 'center' }, value: shown, disabled,
                min: shownMin, max: shownMax, step: 1,
                onChange: (event) => onChange(key, event.target.value === '' ? '' : Math.round(Number(event.target.value) * scale)),
                id: 'gw-field-' + key, 'aria-label': t(['field', key].join('.')), 'data-field': key,
              }),
              h('button', {
                type: 'button', style: styles.step, disabled: disabled || raw === '' || Number(raw) / scale >= shownMax,
                onClick: () => step(1), 'aria-label': t(['field', key].join('.')) + ' · ' + t('action.increase'), 'data-step': `${key}-up`,
              }, '＋'),
              unitKey === undefined ? null : h('span', { style: styles.hint }, t(unitKey)))),
        })
      }

      return h('div', { style: styles.page, 'data-page': 'dsh-workflow' },
        h(PageStyle, null),
        h('div', null,
          h('h2', { style: styles.title }, t('card.title')),
          h('p', { style: { ...styles.hint, margin: '0 0 12px', fontSize: '13px' } }, t('page.intro')),
          h(StatusLine, { draft, t }),
          progressNote,
          unusableNote === undefined
            ? null
            : h('p', {
              style: styles.warn, 'data-settings-unusable': true, role: 'status',
              'aria-live': 'polite', 'aria-atomic': 'true',
            }, unusableNote)),
        // --- 1 · 会话默认 (what a session reports before /workflow) ---
        h('div', { style: styles.card },
          h('h3', { style: styles.groupTitle }, t('group.mode')),
          h(FieldRow, {
            key: 'taskTitleLanguage', fieldKey: 'taskTitleLanguage',
            title: t('field.taskTitleLanguage'),
            control: h(EnumField, {
              field: fieldByKey('taskTitleLanguage'), value: draft.taskTitleLanguage, disabled, t,
              onChange, id: 'gw-field-taskTitleLanguage', ariaLabel: t('field.taskTitleLanguage'),
            }),
          }),
          h('p', { style: styles.hint, 'data-gw-task-title-language-hint': true }, t('field.taskTitleLanguage.hint')),
          h(FieldRow, {
            key: 'workflowDefault', fieldKey: 'workflowDefault',
            title: t('field.workflowDefault'),
            control: h(Toggle, {
              on: draft.workflowDefault === 'on', disabled,
              id: 'gw-field-workflowDefault', ariaLabel: t('field.workflowDefault'),
              onFlip: (next) => onChange('workflowDefault', next ? 'on' : 'off'),
              label: t(draft.workflowDefault === 'on' ? 'option.workflowDefault.on' : 'option.workflowDefault.off'),
            }),
          })),
        // --- 2 · 谁来干 (the guardian judge, then the five role chains) ---
        h('div', { style: styles.card },
          h('h3', { style: styles.groupTitle }, t('group.roles')),
          h('div', { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
            // Q8: the guardian judge sits before the role chains it protects.
            h(GuardianModelRow, {
              route: draft.guardianModel,
              disabled, catalog, t,
              onChangeRoute: (next) => onChange('guardianModel', { provider: '', model: '', ...next }),
            }),
            // The 429 switch (Sec.3-2): the last declared field without a control.
            // The state word reuses the page's existing On/Off pair (`option.replan.on`
            // / `option.replan.off`, plain "开/关" in both languages): the page ships
            // one On/Off string per language already, and adding
            // `option.switchOnRateLimit.*` would duplicate two strings per language,
            // which this round forbids (no new copy keys).
            h(FieldRow, {
              key: 'switchOnRateLimit', fieldKey: 'switchOnRateLimit',
              title: t('field.switchOnRateLimit'),
              control: h(Toggle, {
                on: draft.switchOnRateLimit === true, disabled,
              id: 'gw-field-switchOnRateLimit', ariaLabel: t('field.switchOnRateLimit'),
                onFlip: (next) => onChange('switchOnRateLimit', next),
                label: t(draft.switchOnRateLimit === true ? 'option.replan.on' : 'option.replan.off'),
              }),
            }),
            h('p', { style: styles.hint, 'data-gw-ratelimit-hint': true }, t('field.switchOnRateLimit.hint')),
            // Verification tier (P1-7): the standard every acceptance check is held to.
            // It sits above the chains because it changes what the verifier must produce.
            h(FieldRow, {
              key: 'verificationLevel', fieldKey: 'verificationLevel',
              title: t('field.verificationLevel'),
              control: h(EnumField, {
                field: fieldByKey('verificationLevel'), value: draft.verificationLevel, disabled, t,
                onChange, id: 'gw-field-verificationLevel', ariaLabel: t('field.verificationLevel'),
              }),
            }),
            h('p', { style: styles.hint, 'data-gw-verification-hint': true }, t('field.verificationLevel.hint')),
            ROLES.map((role) => h(RoleChain, {
              key: role, role, chain: draft.roles[role] || [], disabled, catalog, t, badRows,
              onChange: (next) => setChain(role, next),
            })))),
        // --- 3 · 下多大力气 (three numbers) ---
        h('div', { style: styles.card },
          h('h3', { style: styles.groupTitle }, t('group.limits')),
          numberRow('maxConcurrency'),
          numberRow('maxTasks'),
          numberRow('timeoutMs'),
          // Q9: the reader reported "there is no deadline setting", because a
          // millisecond number with a terse label reads as an internal knob. The
          // hint says the default and what 0 means, in the same place the control is.
          h('p', { style: styles.hint, 'data-gw-timeout-hint': true }, t('field.timeoutMs.hint')),
          numberRow('childTimeoutMs'),
          h('p', { style: styles.hint, 'data-gw-child-timeout-hint': true }, t('field.childTimeoutMs.hint'))),
        // --- 4 · 自动接着干 (the repeat-run switch and its three bounds) ---
        h('div', { style: styles.card },
          h('h3', { style: styles.groupTitle }, t('group.loop')),
          h(FieldRow, {
            key: 'loopEnabled', fieldKey: 'loopEnabled',
            title: t('field.loopEnabled'),
            control: h(Toggle, {
              on: draft.loopEnabled === true, disabled,
              id: 'gw-field-loopEnabled', ariaLabel: t('field.loopEnabled'),
              onFlip: (next) => onChange('loopEnabled', next),
              label: t(draft.loopEnabled === true ? 'option.loopEnabled.on' : 'option.loopEnabled.off'),
            }),
          }),
          h('p', { style: styles.hint, 'data-gw-loop-default-hint': true }, t('field.loopEnabled.hint')),
          h(FieldRow, {
            key: 'replan', fieldKey: 'replan',
            title: t('field.replan'),
            control: h(Toggle, {
              on: draft.replan === true, disabled,
              id: 'gw-field-replan', ariaLabel: t('field.replan'),
              onFlip: (next) => onChange('replan', next),
              label: t(draft.replan === true ? 'option.replan.on' : 'option.replan.off'),
            }),
          }),
          h('p', { style: styles.hint, 'data-gw-replan-hint': true }, t('field.replan.hint')),
          // Cross-run write overlap (P1-8): a heads-up only. The Host compares declared
          // write paths and names the overlap; it never blocks or queues either run.
          h(FieldRow, {
            key: 'warnOnCrossRunWriteOverlap', fieldKey: 'warnOnCrossRunWriteOverlap',
            title: t('field.warnOnCrossRunWriteOverlap'),
            control: h(Toggle, {
              on: draft.warnOnCrossRunWriteOverlap === true, disabled,
              id: 'gw-field-warnOnCrossRunWriteOverlap', ariaLabel: t('field.warnOnCrossRunWriteOverlap'),
              onFlip: (next) => onChange('warnOnCrossRunWriteOverlap', next),
              // Same On/Off pair as the 429 switch: one string per state, no new copy keys.
              label: t(draft.warnOnCrossRunWriteOverlap === true ? 'option.replan.on' : 'option.replan.off'),
            }),
          }),
          h('p', { style: styles.hint, 'data-gw-overlap-hint': true }, t('field.warnOnCrossRunWriteOverlap.hint')),
          numberRow('loopMaxRounds'),
          numberRow('loopFailStreak'),
          numberRow('loopIntervalMin')),
        // --- 5 · 自迭代 (the self-iteration heartbeat's interval and prompt template) ---
        h('div', { style: styles.card },
          h('h3', { style: styles.groupTitle }, t('group.iterate')),
          numberRow('iterateIntervalMin'),
          h(FieldRow, {
            key: 'iterateTemplate', fieldKey: 'iterateTemplate',
            title: t('field.iterateTemplate'),
            control: h('textarea', {
              style: { ...styles.input, width: '100%', minHeight: '160px', resize: 'vertical', fontFamily: 'inherit', lineHeight: 1.5 },
              id: 'gw-field-iterateTemplate', 'aria-label': t('field.iterateTemplate'),
              value: String(draft.iterateTemplate === undefined || draft.iterateTemplate === null ? '' : draft.iterateTemplate),
              disabled, rows: 8, spellCheck: false,
              onChange: (event) => onChange('iterateTemplate', event.target.value),
              'data-field': 'iterateTemplate',
            }),
          }),
          h('p', { style: styles.hint, 'data-gw-template-hint': true }, t('field.iterateTemplate.hint'))),
        // --- 6 · 插件版本 (read-only upgrade entry: current vs latest, copy the
        // `dsh plugin add` line — never a second installer) ---
        h(UpdateCard, { t }),
        warnEmptyCap
          ? h('div', { style: styles.warn },
            h('strong', null, t('warn.emptyCap.title')),
            h('div', null, t('warn.emptyCap.detail')))
          : null,
        warnLimits.length > 0
          ? h('div', { style: styles.warn, 'data-warn': 'limits' },
            h('strong', null, t('warn.limit.title')),
            warnLimits.map((item) => h('div', { key: item.key, 'data-warn-key': item.key },
              t('warn.limit.detail', { field: t(`field.${item.key}`), live: String(item.live), cap: String(item.cap) }))))
          : null,
        warnRemoved.length > 0
          ? h('div', { style: styles.warn, 'data-warn': 'removed' },
            h('strong', null, t('warn.removed.title')),
            warnRemoved.map((key) => h('div', { key, 'data-warn-key': key },
              t('warn.removed.detail', { key }))))
          : null,
        // One live region for both outcomes: a save that failed and a save that went
        // through are the two things a reader who is not looking at the footer must
        // hear. It is always mounted (empty when there is nothing to say) so that
        // *inserting* text is what announces, not a region appearing with text in it.
        h('div', { role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true', 'data-gw-live': true },
          errors.length > 0
            ? h('div', { style: styles.errorBox },
              h('ul', { style: { ...styles.error, margin: 0, paddingLeft: '18px' } },
                errors.map((error) => h('li', { key: errorId(error) }, formatError(error, t)))))
            : null,
          message !== undefined
            ? h('p', { style: { ...(message.kind === 'error' ? styles.error : styles.ok), margin: 0 } }, t(message.key, message.params))
            : null),
        h('div', { style: styles.footer },
          h('button', {
            type: 'button', style: styles.primary, disabled: disabled || errors.length > 0 || pendingOps.length === 0,
            onClick: save, 'data-action': 'save',
          }, saving ? t('action.saving') : t('action.save')),
          h('button', {
            type: 'button', style: styles.button, disabled: disabled || ops.length === 0,
            onClick: () => { setDraft(draftOf(value)); setMessage(undefined) }, 'data-action': 'discard',
          }, t('action.discard')),
          h('span', { style: { ...styles.hint, marginLeft: 'auto' } }, t('status.revision', { revision: String(revision) }))))
    }
    // ─── Chat task panel: the `workflow-run` node, produced and re-drawn ───────
    //
    // The chat task list is drawn from the stock `workflow-run` chat node: a
    // `ConversationNodeDefinition` folds session events into the node's data, and the
    // `conversation.chat.node` keyed slot renders it. Both halves are replaced here, and
    // for two different reasons.
    //
    // **The producer.** The stock definition (`@deepseek-ai/dsh-client-ui-workflow-run`)
    // matches four hard-coded event types — `tool-workflow/run-start`, `-agent-start`,
    // `-agent-end`, `-run-end` — and nothing else. Since D-180 this plugin writes those
    // facts on the plugin-record channel (`plugin:dsh-workflow/progress/*`) instead,
    // because a log carrying an unknown non-ignorable type is refused by the harness and
    // two real sessions stopped opening. The rename fixed the sessions and emptied the
    // task list: no event matched, no node was built, and the chat showed no run block at
    // all. {@link panelRunDefinition} folds the names this plugin actually writes. It is a
    // separate Definition (its own registry key) because the registry refuses two under
    // one key, but the node it emits is `kind: 'workflow-run'` — the kind the renderer
    // below is registered under, so the two halves meet.
    //
    // Both definitions coexist without drawing a run twice: ours matches the new names
    // only, the stock one the old ones only, and a session carries one spelling or the
    // other. An old session keeps its stock node; a new run gets ours.
    //
    // **The renderer.** The stock renderer makes a member row openable only while the
    // member is *running*: its `navigableMembers()` requires `member.status === 'running'`
    // together with a live child session, so every finished row — the planner row
    // `规划助手已完成`, a task's `执行` / `检查` rows — rendered as inert text and could not
    // be opened at all.
    //
    // The `conversation.chat.node` slot is keyed by `ChatNodeKind`, and its declared
    // contract is "reusing a key replaces that node renderer"
    // (`@deepseek-ai/dsh-client-ui-chat`, `lib/types/client/contract/slots.d.ts`,
    // `'conversation.chat.node'`). The runtime implements that replacement by
    // priority shadowing: a keyed slot throws on the same key *at the same*
    // priority, and "lowest renders" — the first entry of the slot's
    // priority-sorted entries wins the key (`SlotCore.register`'s duplicate
    // check plus `entriesOfSlot`'s per-key dedupe, `dsh-cordis-client-runner` /
    // the served web bundle). The stock renderer registers without a priority
    // (`priority ?? 0`), so this bundle re-registers the `workflow-run` key at
    // `priority: -1`: both registrations succeed, the stock renderer stays
    // live-but-shadowed (and resumes on plugin unload), and no client plugin
    // fails its boot fiber. Measured before the priority was added: the second
    // registrant's whole plugin failed with "web boot: 1 entry did not
    // activate / @deepseek-ai/dsh-client-ui-workflow-run: failed".
    //
    // The re-registered renderer keeps the same projection and the same wording,
    // with one deliberate difference: a member row is a link whenever its child
    // session can be opened — running, completed, failed, cancelled or
    // interrupted — because a finished subtask is exactly the one a reader wants
    // to inspect.
    //
    // Nothing about status is invented here. The rows still come from the stock
    // projection (`node.data`), whose member status is folded from the engine's own
    // `agent-start`/`agent-end` events; only the *decision to open* stopped depending
    // on liveness. A row whose child session cannot be resolved stays inert text rather
    // than opening the wrong session.
    //
    // Costs, stated rather than hidden: the plugin now owns the look of every
    // `workflow-run` node in this composition (including runs that are not its own),
    // and the stock disclosure's focus-deferral is simplified to open/collapse.
    const PANEL_NS = 'dsh-workflow-panel'

    /** Panel copy. Same words the stock dictionary uses, in both shipped languages. */
    const PANEL_DICT = {
      zh: {
        'run.members.one': '{count} 个成员',
        'run.members.other': '{count} 个成员',
        'run.empty': '没有启动成员',
        'phase.unassigned': '未分阶段',
        'phase.empty': '空阶段名',
        'status.running': '运行中',
        'status.completed': '已完成',
        'status.failed': '未通过',
        'status.cancelled': '已取消',
        'status.interrupted': '已中断',
        // A status outside the five above is one this panel does not word: it says so
        // rather than printing the engine's own token in the middle of the sentence.
        'status.unknown': '状态未知',
        'statusCount.running': '运行中 {count}',
        'statusCount.completed': '已完成 {count}',
        'statusCount.failed': '未通过 {count}',
        'statusCount.cancelled': '已取消 {count}',
        'statusCount.interrupted': '已中断 {count}',
        'statusCount.unknown': '状态未知 {count}',
        'member.empty': '空成员名',
        'member.open': '打开 {name}',
      },
      en: {
        'run.members.one': '{count} member',
        'run.members.other': '{count} members',
        'run.empty': 'No members started',
        'phase.unassigned': 'Unassigned',
        'phase.empty': 'Empty phase',
        'status.running': 'Running',
        'status.completed': 'Completed',
        'status.failed': 'Not passed',
        'status.cancelled': 'Cancelled',
        'status.interrupted': 'Interrupted',
        // A status outside the five above is one this panel does not word; it says so
        // instead of printing the engine's own token in the middle of the sentence.
        'status.unknown': 'Unknown',
        'statusCount.running': 'Running {count}',
        'statusCount.completed': 'Completed {count}',
        'statusCount.failed': 'Not passed {count}',
        'statusCount.cancelled': 'Cancelled {count}',
        'statusCount.interrupted': 'Interrupted {count}',
        'statusCount.unknown': 'Unknown {count}',
        'member.empty': 'Empty member name',
        'member.open': 'Open {name}',
      },
    }

    /**
     * Dictionary key per status the stock fold can emit, plus the one it never does.
     *
     * `unknown` is the fallback for a status this bundle does not word — a stock fold
     * that grew a sixth state, or a session written by a newer engine. It resolves to
     * copy (`状态未知` / `Unknown`), never to the engine's own token: a reader gets a
     * sentence, not `queued`.
     */
    const PANEL_STATUS_KEY = {
      running: 'status.running',
      completed: 'status.completed',
      failed: 'status.failed',
      cancelled: 'status.cancelled',
      interrupted: 'status.interrupted',
      unknown: 'status.unknown',
    }

    /** Dictionary key for a status the fold did not word (see {@link PANEL_STATUS_KEY}). */
    const PANEL_UNKNOWN_STATUS = 'unknown'

    /**
     * The wording for one status, including the one no dictionary carries.
     * @param status - the stock fold's member/run status.
     * @param t - translator (the guard already keeps a bare key off the screen).
     * @returns the status word.
     */
    function panelStatusText(status, t) {
      return t(PANEL_STATUS_KEY[status] === undefined ? PANEL_STATUS_KEY[PANEL_UNKNOWN_STATUS] : PANEL_STATUS_KEY[status])
    }

    /**
     * Dot colour per status, through the same design tokens the settings page uses.
     *
     * The stock component colours these five with the primitives `StateDot`
     * (`running → ongoing`, `completed → done`, `failed → error`, `cancelled`/
     * `interrupted → warning`), which is the same five-token palette reached from the
     * other side; an unrecognized status takes the idle token rather than a hard-coded
     * grey, so a theme switch moves it too.
     */
    const PANEL_STATUS_COLOR = {
      running: STATUS_COLOR.doing,
      completed: STATUS_COLOR.done,
      // Amber, not red: the progress page's own rule (§19.2) is that red is not a word
      // this plugin uses for a task that did not pass, and the chat card speaks the same
      // vocabulary as the tab it summarizes.
      failed: STATUS_COLOR.blocked,
      cancelled: STATUS_COLOR.blocked,
      interrupted: STATUS_COLOR.blocked,
    }

    /** The dot colour for one status; an unknown status is the idle/pending state. */
    function panelStatusColor(status) {
      return PANEL_STATUS_COLOR[status] === undefined ? STATUS_COLOR.pending : PANEL_STATUS_COLOR[status]
    }

    /**
     * Translate one panel key, walking the requested locale then `en`.
     * @param locale - locale id such as `zh` or `en`.
     * @param key - dictionary key.
     * @param params - optional `{name}` substitutions.
     * @returns the translated string, or `key` when untranslated.
     */
    function panelTranslate(locale, key, params) {
      let template
      for (const id of [locale, FALLBACK_LOCALE]) {
        const dict = PANEL_DICT[id]
        if (dict !== undefined && dict[key] !== undefined) {
          template = dict[key]
          break
        }
      }
      if (template === undefined) return key
      if (params === undefined) return template
      const safePanelParams = params !== null && typeof params === 'object' ? params : {}
      return template.replace(/\{(\w+)\}/g, (match, name) => (name in safePanelParams ? String(safePanelParams[name]) : match))
    }

    /** Bind one locale id into a `t(key, params)` function for the panel. */
    function panelTranslator(locale) {
      return (key, params) => panelTranslate(locale, key, params)
    }

    /** Whether a status is the run's own kind of bad news (drives the disclosure mode). */
    function panelAbnormal(status) {
      return status === 'failed' || status === 'cancelled' || status === 'interrupted'
    }

    /** Fold one run's statuses into the disclosure mode `abnormal` | `running` | `clean`. */
    function panelRunMode(data) {
      if (panelAbnormal(data.status)) return 'abnormal'
      if (data.status === 'running') return 'running'
      const members = []
      for (const phase of data.phases) for (const member of phase.members) members.push(member.status)
      if (members.some(panelAbnormal)) return 'abnormal'
      return members.includes('running') ? 'running' : 'clean'
    }

    /**
     * The navigation mode one member row may use, or `undefined` when it must stay inert.
     *
     * This is the whole fix in one function: the stock renderer additionally required the
     * member to be `running`, which is why a finished row had no link. What a row really
     * needs in order to be openable is a child session that belongs to *this* run's
     * parent and a known subagent mode to open it with — both of which survive the
     * member's completion. Nothing here reads the member's status.
     * @param child - the child session record from the sessions projection, if any.
     * @param identity - `projectionsBySession[childId].values.subagent`, if projected.
     * @param parentSessionId - the session that owns this workflow run.
     * @returns `'continuable'`, `'one-shot'`, or `undefined` for an inert row.
     */
    function panelMemberMode(child, identity, parentSessionId) {
      if (child === undefined || child === null || typeof child !== 'object') return undefined
      if (typeof parentSessionId === 'string' && child.parentId !== parentSessionId) return undefined
      if (identity === undefined || identity === null || typeof identity !== 'object') return undefined
      const mode = identity.mode
      // `external` children belong to another owner and cannot be opened from here; an
      // unknown mode would open a session the UI cannot resume, so it stays inert too.
      if (mode !== 'continuable' && mode !== 'one-shot') return undefined
      return mode
    }

    /**
     * Encode the openable member rows of one run as a single stable string.
     *
     * The slot's session store hook compares its selector result by identity, so the
     * selector returns a primitive: two renders of the same sessions produce the same
     * string, and a changed string is the only thing that re-renders the panel.
     * @param sessions - `{ byId, projectionsBySession }` from the sessions projection.
     * @param phases - the run's projected phases.
     * @param parentSessionId - the session that owns this workflow run.
     * @returns `childId=mode` entries joined by a separator; `''` when nothing is openable.
     */
    function panelOpenableKey(sessions, phases, parentSessionId) {
      const byId = sessions !== undefined && sessions !== null && sessions.byId !== undefined ? sessions.byId : {}
      const projections = sessions !== undefined && sessions !== null && sessions.projectionsBySession !== undefined
        ? sessions.projectionsBySession
        : {}
      const parts = []
      for (const phase of phases) {
        for (const member of phase.members) {
          const projection = projections[member.childId]
          const identity = projection === undefined || projection === null || projection.values === undefined
            ? undefined
            : projection.values.subagent
          const mode = panelMemberMode(byId[member.childId], identity, parentSessionId)
          if (mode !== undefined) parts.push(`${member.childId}=${mode}`)
        }
      }
      return parts.join('\u0000')
    }

    /** Decode {@link panelOpenableKey} into a `childId -> mode` map. */
    function panelOpenableMap(key) {
      const map = new Map()
      if (typeof key !== 'string' || key === '') return map
      for (const part of key.split('\u0000')) {
        const at = part.lastIndexOf('=')
        if (at > 0) map.set(part.slice(0, at), part.slice(at + 1))
      }
      return map
    }

    /** `已完成 2 · 运行中 1` for one phase header, in the reader's language. */
    function panelPhaseSummary(members, t) {
      const counts = new Map()
      for (const member of members) {
        const status = PANEL_STATUS_KEY[member.status] === undefined ? PANEL_UNKNOWN_STATUS : member.status
        counts.set(status, (counts.get(status) ?? 0) + 1)
      }
      const count = (status) => counts.get(status) ?? 0
      const active = ['running', 'failed', 'cancelled', 'interrupted', PANEL_UNKNOWN_STATUS].filter((status) => count(status) > 0)
      if (active.length === 0) return t('statusCount.completed', { count: count('completed') })
      // Finished members lead whenever there are any. Dropping them left a phase of three
      // reading "Running 1" next to its own "3 members" chip, with two finished members
      // simply missing from the line.
      const ordered = count('completed') > 0 ? ['completed', ...active] : active
      return ordered.map((status) => t(`statusCount.${status}`, { count: count(status) })).join(' · ')
    }

    /** Inline styles for the panel: the stock CSS module is not reachable from here. */
    const panelStyles = {
      root: { width: '100%', minWidth: 0 },
      header: {
        boxSizing: 'border-box', width: '100%', height: '32px', display: 'flex', alignItems: 'center',
        gap: '6px', padding: '0 8px', border: 0, borderRadius: '8px', background: 'transparent',
        color: 'inherit', font: 'inherit', textAlign: 'left', cursor: 'pointer',
      },
      chevron: { width: '16px', flex: 'none', textAlign: 'center', fontSize: '11px', opacity: 0.7 },
      runTitle: { maxWidth: '42%', fontSize: '13px', fontWeight: 510, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
      separator: { width: '2px', height: '2px', borderRadius: '50%', background: 'currentColor', opacity: 0.5, flex: 'none' },
      runSummary: { minWidth: 0, flex: 1, fontSize: '13px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
      statusTail: { height: '20px', flex: 'none', display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', fontWeight: 510 },
      // `min()` is the only width-dependent value available to an inline style: it keeps
      // the stock 16px indent and the stock 132px/64px status columns on a normal window
      // and lets them shrink instead of overflowing one (the stock CSS module does the
      // same at <=560px, which a stylesheet can express and an inline style cannot).
      phaseList: { display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0, padding: '4px 0 0 min(16px, 4vw)' },
      phase: { minWidth: 0 },
      phaseHeader: {
        boxSizing: 'border-box', width: '100%', height: '32px', display: 'flex', alignItems: 'center',
        gap: '6px', padding: 0, border: 0, borderRadius: '8px', background: 'transparent',
        color: 'inherit', font: 'inherit', textAlign: 'left', cursor: 'pointer',
      },
      phaseTitle: { minWidth: 0, maxWidth: '42%', fontSize: '13px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
      phaseCount: { minWidth: 0, flex: 1, fontSize: '13px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
      phaseStatus: { width: 'min(132px, 38vw)', flex: 'none', textAlign: 'right', fontSize: '13px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
      members: { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0, padding: '0 0 0 min(16px, 4vw)' },
      memberRow: {
        width: '100%', minWidth: 0, minHeight: '24px', display: 'flex', alignItems: 'center',
        gap: '12px', padding: 0, border: 0, background: 'transparent', color: 'inherit', font: 'inherit',
        textAlign: 'left', opacity: 0.85,
      },
      memberButton: {
        width: '100%', minWidth: 0, minHeight: '24px', display: 'flex', alignItems: 'center',
        gap: '12px', padding: 0, border: 0, borderRadius: '6px', background: 'transparent',
        color: 'inherit', font: 'inherit', textAlign: 'left', cursor: 'pointer',
      },
      dotSlot: { width: '16px', flex: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' },
      dot: { width: '8px', height: '8px', borderRadius: '50%', display: 'inline-block' },
      memberLabel: { minWidth: 0, flex: 1, fontSize: '14px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
      memberLabelLink: {
        minWidth: 0, flex: 1, fontSize: '14px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
        color: 'var(--dsw-alias-link, #2f6fed)', fontWeight: 500, textDecoration: 'underline', textUnderlineOffset: '3px',
      },
      memberStatus: { width: 'min(64px, 20vw)', flex: 'none', textAlign: 'right', fontSize: '13px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', opacity: 0.85 },
      empty: { fontSize: '13px', opacity: 0.7, padding: 0 },
    }

    /**
     * One member row: a link whenever its child session can be opened, text otherwise.
     *
     * The row prints what the call was *for* when that is known — a foreign child's own task
     * title — and the recorded label otherwise. The label of a bridged row is a placeholder
     * (`外部子代理`), so printing it over a known title would hide the one fact the row can
     * honestly add.
     * @param member - projected member (`seq`, `label`, optional `title`, `childId`, `status`).
     * @param mode - navigation mode from {@link panelOpenableMap}, or `undefined`.
     * @param sessionId - the session that owns this run.
     * @param openSession - the slot's navigation face.
     * @param t - translator.
     * @returns the row element.
     */
    function PanelMemberRow(member, mode, sessionId, openSession, t) {
      const label = member.label === '' || member.label === undefined ? '' : member.label
      const title = member.title === '' || member.title === undefined ? '' : member.title
      const name = title !== '' ? title : (label !== '' ? label : t('member.empty'))
      const statusText = panelStatusText(member.status, t)
      const statusId = 'gw-workflow-member-status-' + String(member.childId || member.seq).replace(/[^A-Za-z0-9_-]/g, '-')
      const content = [
        h('span', { key: 'dot', style: panelStyles.dotSlot },
          h('span', { style: { ...panelStyles.dot, background: panelStatusColor(member.status) } })),
        h('span', {
          key: 'label',
          style: mode === undefined ? panelStyles.memberLabel : panelStyles.memberLabelLink,
          'data-member-label': true,
          title: name,
        }, name),
        h('span', { key: 'status', id: statusId, style: panelStyles.memberStatus, 'data-member-status-text': true, title: statusText }, statusText),
      ]
      if (mode === undefined) {
        return h('div', {
          key: member.seq,
          style: panelStyles.memberRow,
          'data-member-status': member.status,
          'data-member-openable': 'false',
        }, content)
      }
      return h('button', {
        key: member.seq,
        type: 'button',
        style: panelStyles.memberButton,
        'data-member-status': member.status,
        'data-member-openable': 'true',
        'aria-label': t('member.open', { name }),
        'aria-describedby': statusId,
        onClick: () => openSession({ parentSessionId: sessionId, childSessionId: member.childId, mode }),
      }, content)
    }

    /**
     * The chat task list for one workflow run.
     *
     * Same props the stock renderer takes (`node`, `sessionId`, `useSessions`,
     * `openSession`, `t`), so replacing the key needs no change on the Host side.
     * @param props - keyed Chat node props plus the injected `openSession` face.
     * @returns the run's section element.
     */
    function WorkflowRunPanel(props) {
      const data = props.node.data
      // `props.t` is the framework seat for namespace `dsh-workflow-panel`; `panelT` is
      // this bundle's own translator for the same keys, injected by `mountPanel`. The seat
      // wins, and the guard keeps the one failure mode the seat has — answering with the
      // key itself when its dictionary is not registered — off the screen.
      const t = guardedTranslator(props.t, props.panelT)
      // A primitive selector result: the store compares by identity, and a fresh Map on
      // every notification would re-render (and warn) instead of settling.
      const openKey = props.useSessions((sessions) => panelOpenableKey(sessions, data.phases, props.sessionId))
      const navigable = useMemo(() => panelOpenableMap(openKey), [openKey])
      // A run that is still moving is open; a run read back from an old session starts
      // collapsed. Once open it stays open — collapsing a run at the moment it finishes is
      // exactly when the reader wants to click a finished row.
      const [open, setOpen] = useState(() => panelRunMode(data) !== 'clean')
      const [collapsed, setCollapsed] = useState(() => new Set())
      const total = data.phases.reduce((count, phase) => count + phase.members.length, 0)
      const runPanelId = 'gw-workflow-run-' + String(props.node.id ?? props.node.key ?? data.runId ?? props.sessionId ?? 'current').replace(/[^A-Za-z0-9_-]/g, '-')
      const togglePhase = (key) => setCollapsed((current) => {
        const next = new Set(current)
        if (next.has(key)) next.delete(key)
        else next.add(key)
        return next
      })
      const phaseSection = (phase, phaseIndex) => {
        const phasePanelId = runPanelId + '-phase-' + phaseIndex
        const title = phase.phase === null ? t('phase.unassigned') : (phase.phase === '' ? t('phase.empty') : phase.phase)
        const rows = phase.members.map((member) => PanelMemberRow(member, navigable.get(member.childId), props.sessionId, props.openSession, t))
        // A phase header that repeats the card's own title adds nothing over the header it
        // sits under: the foreign-child bridge names a standalone run after its one row's
        // label, so both read `外部子代理`. The rows keep their group name for assistive
        // technology and drop the bar. A run of this plugin's own calls never matches here —
        // its phases are named 规划 / 执行 / 检查 / 汇总 and its card after the workflow.
        if (title === data.name) {
          return h('div', { key: phase.key, style: panelStyles.phase },
            h('div', {
              role: 'group',
              'aria-label': title,
              'data-phase-suppressed': true,
              style: panelStyles.members,
              id: phasePanelId,
            }, rows))
        }
        const phaseOpen = !collapsed.has(phase.key)
        return h('div', { key: phase.key, style: panelStyles.phase },
          h('button', {
            type: 'button',
            style: panelStyles.phaseHeader,
            'data-phase-toggle': true,
            'aria-expanded': phaseOpen,
            'aria-controls': phasePanelId,
            onClick: () => togglePhase(phase.key),
          },
          h('span', { style: panelStyles.chevron }, phaseOpen ? '▾' : '▸'),
          h('span', { style: panelStyles.phaseTitle, 'data-phase-title': true, title }, title),
          h('span', { style: panelStyles.separator }),
          h('span', { style: panelStyles.phaseCount, 'data-phase-count': true,
            title: t(phase.members.length === 1 ? 'run.members.one' : 'run.members.other', { count: phase.members.length }) },
            t(phase.members.length === 1 ? 'run.members.one' : 'run.members.other', { count: phase.members.length })),
          h('span', { style: panelStyles.phaseStatus, 'data-phase-status-text': true, title: panelPhaseSummary(phase.members, t) }, panelPhaseSummary(phase.members, t))),
          h('div', { style: panelStyles.members, id: phasePanelId, hidden: !phaseOpen },
            rows))
      }
      return h('section', {
        style: panelStyles.root,
        'data-workflow-run': true,
        'data-run-status': data.status,
        'data-dsh-workflow-panel': true,
      },
      h('style', { 'data-gw-workflow-panel-focus': true },
        '[data-dsh-workflow-panel] button:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, currentColor); outline-offset: 2px; border-radius: 6px; }'),
      h('button', {
        type: 'button',
        style: panelStyles.header,
        'data-run-toggle': true,
        'aria-expanded': open,
        'aria-controls': runPanelId,
        onClick: () => setOpen(!open),
      },
      h('span', { style: panelStyles.chevron }, open ? '▾' : '▸'),
      h('span', { style: panelStyles.runTitle, 'data-run-title': true, title: data.name }, data.name),
      h('span', { style: panelStyles.separator }),
      h('span', { style: panelStyles.runSummary, 'data-run-summary': true,
        title: t(total === 1 ? 'run.members.one' : 'run.members.other', { count: total }) },
        t(total === 1 ? 'run.members.one' : 'run.members.other', { count: total })),
      h('span', { style: panelStyles.statusTail, 'data-run-status-text': true, title: panelStatusText(data.status, t) },
        h('span', { style: { ...panelStyles.dot, background: panelStatusColor(data.status) } }),
        h('span', { style: { marginLeft: '4px' } },
          panelStatusText(data.status, t)))),
      h('div', { style: panelStyles.phaseList, id: runPanelId, hidden: !open },
        data.phases.length === 0
          ? h('span', { style: panelStyles.empty }, t('run.empty'))
          : data.phases.map(phaseSection)))
    }

    // ─── The chat node's *producer*: our records, folded by a definition we own ──
    //
    // Replacing the renderer is only half of what a task list needs. A Chat node has a
    // producer and a renderer: the producer is the `ConversationNodeDefinition` that folds
    // session events into `node.data`, and the renderer is the keyed entry in
    // `conversation.chat.node` that draws it. The stock producer matches four event types
    // and nothing else (`tool-workflow/run-start`, `-agent-start`, `-agent-end`,
    // `-run-end` — hard-coded in its `workflowRunDefinition.match`). Since D-180 this plugin
    // writes those facts on the plugin-record channel instead
    // (`plugin:dsh-workflow/progress/*`), because a session log carrying an unknown
    // non-ignorable type is refused by the harness and two real sessions stopped opening.
    // The rename fixed the sessions and emptied the task list: nothing matched the new
    // names, so no `workflow-run` node was ever built and the chat showed no run block at
    // all — the renderer below was registered and never called.
    //
    // So this bundle registers its own producer too. It is a separate Definition (its own
    // registry key) because the registry refuses two Definitions under one key, but the
    // node it emits is `kind: 'workflow-run'` — the stock chat-node kind, i.e. the key the
    // renderer is registered under — so the two halves meet. Both Definitions coexist
    // without drawing a run twice: ours matches the new names only, the stock one the old
    // ones only, and a session carries one spelling or the other.
    /** Registry key of the chat Definition this bundle owns (the stock one owns `workflow-run`). */
    const PANEL_RUN_DEFINITION = 'dsh-workflow-run'
    /** Chat node kind drawn by {@link WorkflowRunPanel} — the stock key, deliberately reused. */
    const PANEL_NODE_KIND = 'workflow-run'
    /** The five record types this Definition folds, in the spelling the recorder writes. */
    const PANEL_RUN_START_EVENT = 'plugin:dsh-workflow/progress/run-start'
    const PANEL_AGENT_START_EVENT = 'plugin:dsh-workflow/progress/agent-start'
    const PANEL_AGENT_END_EVENT = 'plugin:dsh-workflow/progress/agent-end'
    const PANEL_RUN_END_EVENT = 'plugin:dsh-workflow/progress/run-end'
    /**
     * The name the foreign-child bridge gives a row after the fact.
     *
     * `agent-start` carries a placeholder label (`外部子代理`), because the task text it will
     * describe is the child's own first message and the bridge may not have seen it yet. The
     * title arrives later, on its own record, keyed by the same `seq`. Without this fold the
     * chat task list could only ever repeat the placeholder, which is what a run whose card
     * header, phase header and row all read `外部子代理` was showing.
     */
    const PANEL_AGENT_TITLE_EVENT = 'plugin:dsh-workflow/progress/agent-title'
    /** Longest title the row prints; the recorder caps its own write here too. */
    const PANEL_TITLE_CHARS = 96

    /**
     * The renderer key of one phase, preserving absent versus empty identity.
     *
     * The rule the stock fold uses (`workflowPhaseKey`): `null` is an omitted field and
     * stays distinct from the empty string, so an unphased call is not merged into a group
     * named `''`.
     * @param phase - exact phase string, or `null` for an omitted field.
     * @returns the stable group key.
     */
    function panelPhaseKey(phase) {
      return phase === null ? 'missing' : `value:${phase.length}:${phase}`
    }

    /**
     * The title one `agent-title` record carries, normalized the way the page normalizes it.
     *
     * The same words are folded twice — by the progress page (`src/client/index.js`, the
     * `agent-title` branch of its record fold) and here — so both must flatten whitespace and
     * cap the length identically, or one screen would truncate where the other does not.
     * @param data - the record payload.
     * @returns the title, or `undefined` when the record carries none.
     */
    function panelAgentTitleOf(data) {
      const raw = typeof data.title === 'string' ? data.title.replace(/\s+/g, ' ').trim() : ''
      if (raw === '') return undefined
      return Array.from(raw).slice(0, PANEL_TITLE_CHARS).join('')
    }

    /** `run-end`'s stop reason as the panel words it (the stock mapping, verbatim). */
    function panelStatusFromStopReason(stopReason) {
      if (stopReason === 'completed') return 'completed'
      if (stopReason === 'cancelled') return 'cancelled'
      if (stopReason === 'error') return 'failed'
      return stopReason
    }

    /** One call's settlement as the panel words it (the stock mapping, verbatim). */
    function panelStatusFromOutcome(outcome) {
      if (outcome === 'completed') return 'completed'
      if (outcome === 'cancelled') return 'cancelled'
      if (outcome === 'failed') return 'failed'
      return outcome
    }

    /**
     * Whether the engine abandoned this run without ever closing it.
     *
     * A foreground run writes its `run-end` before its Tool Step ends and a background run
     * outlives that Step, so an ordinary Step or Turn closure says nothing about liveness.
     * Only a Turn closed by a crash or at a fork boundary proves a run with no `run-end`
     * stopped — the stock rule, kept so an abandoned run reads as interrupted instead of
     * "running" forever.
     * @param location - the start record's resolved location.
     * @returns true when the enclosing turn was interrupted or forked.
     */
    function panelTurnAbandoned(location) {
      if (location === undefined || location === null) return false
      if (location.kind !== 'step' && location.kind !== 'turn') return false
      const turn = location.turn
      if (turn === undefined || turn === null) return false
      const end = turn.end
      if (end === undefined || end === null || end.data === undefined || end.data === null) return false
      const kind = end.data.reason === undefined || end.data.reason === null ? undefined : end.data.reason.kind
      return kind === 'interrupted' || kind === 'forked'
    }

    /**
     * Fold one run's state into the `node.data` the panel renders.
     * @param state - accumulated run state (`name`, `members`, optional `stopReason`).
     * @param location - the start record's resolved location, for the abandoned-run rule.
     * @returns the payload shape the panel takes.
     */
    function panelProjectRun(state, location) {
      const abandoned = state.stopReason === undefined && panelTurnAbandoned(location)
      // A run is over when its end record arrived or the turn was given up on. Until one
      // of those, members without an outcome are genuinely still working.
      const ended = state.ended === true || abandoned
      const runStatus = !ended
        ? 'running'
        : abandoned || state.stopReason === undefined
          ? 'interrupted'
          : panelStatusFromStopReason(state.stopReason)
      // What a member that never reported its own end becomes once the run is over: a run
      // that was cancelled took its children with it, so that word is true of the member
      // too. Every other terminal reason says nothing about a member this record never saw
      // settle, and `unknown` is the word for that.
      const unfinishedMember = runStatus === 'cancelled' || runStatus === 'interrupted'
        ? runStatus
        : PANEL_UNKNOWN_STATUS
      const phases = new Map()
      for (const member of state.members) {
        const phase = member.phase === undefined ? null : member.phase
        const key = panelPhaseKey(phase)
        let group = phases.get(key)
        if (group === undefined) {
          group = { key, phase, members: [] }
          phases.set(key, group)
        }
        group.members.push({
          seq: member.seq,
          label: member.label,
          childId: member.childId,
          // Only a row the bridge named carries a title, so a run of this plugin's own calls
          // projects byte for byte what it projected before titles existed.
          ...member.title === undefined ? {} : { title: member.title },
          status: member.outcome === undefined
            ? (ended ? unfinishedMember : 'running')
            : panelStatusFromOutcome(member.outcome),
        })
      }
      return {
        name: state.name,
        status: runStatus,
        phases: [...phases.values()],
      }
    }

    /**
     * The chat-node producer for this plugin's own progress records.
     *
     * One `run-start` opens the node; `agent-start` adds one member row, `agent-title` names
     * it and `agent-end` settles it, all by `seq`; `run-end` fixes the terminal status. The
     * emitted node carries `kind: 'workflow-run'` so the renderer registered under that key
     * draws it — the fold is the stock one, the event names are ours.
     *
     * A record whose `runId` is not a string is not claimed: without a run id there is no
     * Context to key the node by, and inventing one would open a node per record.
     */
    const panelRunDefinition = {
      kind: PANEL_RUN_DEFINITION,
      target: 'chat',
      match: (event) => {
        const type = event.type
        if (type !== PANEL_RUN_START_EVENT && type !== PANEL_AGENT_START_EVENT
          && type !== PANEL_AGENT_END_EVENT && type !== PANEL_RUN_END_EVENT
          && type !== PANEL_AGENT_TITLE_EVENT) return null
        const data = event.data
        if (data === null || typeof data !== 'object' || typeof data.runId !== 'string') return null
        return { id: data.runId, role: type === PANEL_RUN_START_EVENT ? 'start' : 'update' }
      },
      start: (_context, match) => {
        const data = match.event.data
        const name = data !== null && typeof data === 'object' && typeof data.name === 'string' ? data.name : ''
        return { name, members: [] }
      },
      update: (context, match) => {
        const state = context.state
        const data = match.event.data
        if (state === undefined || data === null || typeof data !== 'object') return state
        const type = match.event.type
        if (type === PANEL_AGENT_START_EVENT) {
          const member = { seq: data.seq, label: data.label, childId: data.childId }
          if (typeof data.phase === 'string') member.phase = data.phase
          return { ...state, members: [...state.members, member] }
        }
        if (type === PANEL_AGENT_END_EVENT) {
          return {
            ...state,
            members: state.members.map((member) => (member.seq === data.seq ? { ...member, outcome: data.outcome } : member)),
          }
        }
        // A title for a `seq` nobody opened names no row: the record is appended after its
        // `agent-start` on the same log, so an unknown one is a replay of work already gone
        // rather than a row this fold could still place.
        if (type === PANEL_AGENT_TITLE_EVENT) {
          const title = panelAgentTitleOf(data)
          if (title === undefined) return state
          if (!state.members.some((member) => member.seq === data.seq)) return state
          return {
            ...state,
            members: state.members.map((member) => (member.seq === data.seq ? { ...member, title } : member)),
          }
        }
        // `ended` is recorded apart from `stopReason` because an end record may carry
        // no reason: without it, "no end record yet" and "ended for no stated reason"
        // were the same value, so that run still read as running.
        if (type === PANEL_RUN_END_EVENT) return { ...state, ended: true, stopReason: data.stopReason }
        return state
      },
      buildViewNode: (context) => {
        const start = context.start
        const state = context.state
        if (start === undefined || state === undefined) return null
        return {
          key: context.key,
          kind: PANEL_NODE_KIND,
          id: context.id,
          target: 'chat',
          anchorSeq: start.event.seq,
          location: start.location,
          visibility: 'visible',
          data: panelProjectRun(state, start.location),
        }
      },
    }

    /**
     * Register {@link panelRunDefinition} on the composition's conversation registry.
     *
     * Wrapped like the tab's own registrations: this is an addition — a composition without
     * `uiConversation`, or a registry that refuses the key, costs the run block in the chat
     * and says so in the console, and never the plugin's fiber. The caller owns the
     * lifetime: the shell mounts the panel again whenever the face arrives or leaves, so
     * the definition is never registered into a scope that is going away.
     * @param conversation - the `uiConversation` face, when the composition has one.
     * @returns a disposer, or `undefined` when no registration was made.
     */
    function registerRunDefinition(conversation) {
      if (conversation === undefined || conversation === null) return undefined
      const events = conversation.events
      if (events === undefined || events === null || typeof events.register !== 'function') return undefined
      try {
        const dispose = events.register(panelRunDefinition)
        return typeof dispose === 'function' ? dispose : undefined
      } catch (error) {
        console.warn(`[dsh-workflow] the workflow-run chat node producer could not be registered (${error && error.message ? error.message : error}); the chat draws no run block for this plugin's runs.`)
        return undefined
      }
    }

    /**
     * Register the panel renderer — and, with a conversation face, the producer.
     *
     * `conversation.chat.node` is keyed by node kind; a reused key replaces that
     * renderer through priority shadowing, so this registration carries
     * `priority: -1` — below the stock renderer's default 0 — and is the whole
     * integration: no Host change, no fork of the stock plugin, and the stock
     * renderer's own registration still succeeds (it stays live but shadowed).
     * The registration carries `locale: PANEL_NS` only when the composition
     * really installs a locale face (an entry naming a namespace without one throws
     * `SlotAssemblyError`); otherwise the renderer reads the injected `panelT` fallback.
     *
     * The producer is optional on top of that: a composition without `uiConversation`
     * still gets the shadow renderer (so a run the stock engine recorded keeps the
     * openable-rows fix), and simply has no plugin-record run block to draw.
     * @param ctx - the browser plugin context.
     * @param workspace - the `uiWorkspace` service (source of `openSession`).
     * @param i18n - live locale binding.
     * @param conversation - the `uiConversation` face, when the composition has one.
     * @returns a disposer, or `undefined` when nothing was registered.
     */
    function mountPanel(ctx, workspace, i18n, conversation) {
      const options = {
        name: 'conversation.chat.node',
        key: PANEL_NODE_KIND,
        priority: -1,
        inject: () => ({
          openSession: (target) => { workspace.openSession(target) },
          panelT: i18n.t,
        }),
      }
      if (i18n.locale !== undefined) options.locale = PANEL_NS
      let stopRenderer
      try {
        stopRenderer = ctx.slots.inject('conversation.chat.node', () => ctx.slots.register(options, WorkflowRunPanel))
      } catch (error) {
        // A composition that keeps the stock renderer must still get its settings page:
        // the panel is a fix for a link, not a precondition for the plugin.
        console.warn(`[dsh-workflow] the workflow-run task panel could not be registered (${error && error.message ? error.message : error}); the stock panel stays in place and finished rows keep their stock behaviour.`)
      }
      const stopProducer = registerRunDefinition(conversation)
      // Nothing landed: say so, rather than hand back a disposer for entries that do not
      // exist.
      if (typeof stopRenderer !== 'function' && typeof stopProducer !== 'function') return undefined
      return () => {
        if (typeof stopProducer === 'function') stopProducer()
        if (typeof stopRenderer === 'function') stopRenderer()
      }
    }

    // ─── Conversation View: the "进度" tab ──────────────────────────────────────
    //
    // A third tab next to the stock chat and trajectory views. It exists because the
    // stock renderer cannot show what this plugin's own recorder measures: it folds the
    // nine `plugin:dsh-workflow/progress/*` records into one run node with rows, and there is no channel
    // for a task-level state (`docs/task-progress-panel.md`, P1-2: BLOCKED upstream).
    //
    // What this tab is, stated so nothing below overclaims:
    //
    // - It reads **only** the records `src/records.ts` writes through its recorder
    //   (`run-start`, `agent-start`, `agent-end`, `summary-final`, `summary-rejected`,
    //   `guardian-start`, `guardian-finding`, `guardian-end`, `run-end`). It writes nothing, sends
    //   nothing, and adds no session event of its own.
    // - It shows a fixed process spine (start → … → end) plus one real node per recorded
    //   `phase`, so every declared row is visible and a run that does not follow the
    //   template still shows what it did.
    // - Its numbers are the settled/declared count and one measured remainder: the mean
    //   span of the levels that already finished, times the levels still ahead, printed
    //   only when at least one level was measured and with its basis in the tooltip
    //   (there is no token count and no invented percentage). A stage the events never
    //   mentioned reads `pending` rather than borrowing a neighbour's state.
    // - The detail popover resolves seven fields through an explicit ladder
    //   (stage-detail event → child coordination block → not reported) and labels the
    //   source of every row. Today's recorder emits no stage-detail event and no child
    //   text is reachable from a view, so the honest answer is the third rung; the ladder
    //   is implemented and tested so a future producer needs no rewrite.
    //
    // Registration is deliberately defensive: the tab is a bonus on top of the settings
    // page and the chat panel, so a composition without `uiConversation`/`sessions`, or a
    // registry that refuses the definition, costs the tab and nothing else — the settings
    // page says so in its status area (`status.progressMissing` / `status.progressFailed`).

    /** Registered conversation target of the progress view; namespaced so a collision throws. */
    const PROGRESS_TARGET = 'dsh-workflow-progress'
    /** Node kind contributed by this bundle; namespaced for the same reason. */
    const PROGRESS_KIND = 'dsh-workflow-progress-run'
    /** View tab id, second on the strip so the 390 px budget keeps it visible. */
    const PROGRESS_VIEW_ID = 'dsh-workflow-progress'
    // Chat is order 0 and the trajectory view order 10; the host folds the
    // strip by width (visibleViewLimit = max(1, floor((rowWidth - 48) / 120))),
    // so 390 keeps two entries and the third rank folds into the overflow menu.
    // Order 5 puts this tab between the two stock views: one click at 390,
    // the default (null → chat) and every other rank untouched.
    // entry-guard: this entry guards only itself. Its rank is exactly 5
    // (see test/progress-entry.spec.ts); the host strip it joins is snapshotted
    // there, so a host-added view turns that spec red instead of folding us silently.
    const PROGRESS_VIEW_ORDER = 5
    /**
     * The ten progress records the tab folds; all others are ignored.
     *
     * The names moved house (from `tool-workflow/*` session events to
     * `plugin:dsh-workflow/progress/*` plugin records — same facts, a channel the
     * harness never rejects); the semantics did not. `summary-final`, `summary-rejected` and
     * `plan-announce` belong on this list and not only in the fold's own special cases: an
     * event type the view definition does not match never reaches the tab, so a claim the
     * recorder wrote would be dropped before any folding could see it.
     */
    const PROGRESS_EVENT_TYPES = [
      'plugin:dsh-workflow/progress/run-start',
      'plugin:dsh-workflow/progress/agent-start',
      'plugin:dsh-workflow/progress/agent-end',
      'plugin:dsh-workflow/progress/summary-final',
      'plugin:dsh-workflow/progress/summary-rejected',
      'plugin:dsh-workflow/progress/plan-announce',
      'plugin:dsh-workflow/progress/guardian-start',
      'plugin:dsh-workflow/progress/guardian-finding',
      'plugin:dsh-workflow/progress/guardian-end',
      // Pictures one member row carries (a foreign child's own result). Routed like every
      // other reading: an event the view never matches never reaches the fold.
      'plugin:dsh-workflow/progress/agent-image',
      'plugin:dsh-workflow/progress/agent-title',
      'plugin:dsh-workflow/progress/violation',
      'plugin:dsh-workflow/progress/run-end',
    ]

    /**
     * The track's fixed spine: the process template of a staged delivery job.
     *
     * It is a template, not a claim: a stage whose token no recorded phase carries stays
     * `pending` and its tooltip says the events did not report it.
     */
    /**
     * The track's spine: this engine's own phases, in the order it runs them.
     *
     * The four work stages are the phase headers `src/naming.ts` emits — `规划` / `执行` /
     * `检查` / `汇总` (`phaseLabel`: plan, execute, verify, synthesize) —
     * plus the plan tasks the engine announces as `任务 n · 标题` (`taskGroupTitle`), which
     * are appended between `执行` and `检查` because that is where the workers run.
     * The final answer is relayed in the turn's own message,
     * never as a workflow child call, so no `回答` event can ever reach this track —
     * the spine does not list a stage no event can fill.
     *
     * A CJK token matches anywhere; a token with Latin letters must sit on word
     * boundaries, or `ui` reads inside `build`, `tag` inside `stage` and `sync` inside
     * `async` — the false hits that made the old spine report stages nobody ran.
     */
    const PROGRESS_STAGES = [
      { key: 'start', tokens: [], edge: true },
      { key: 'plan', tokens: ['规划', 'plan'], edge: false },
      { key: 'execute', tokens: ['执行', 'execute'], edge: false },
      { key: 'verify', tokens: ['检查', '核验', 'verify'], edge: false },
      { key: 'synthesize', tokens: ['汇总', 'synthesize'], edge: false },
      { key: 'end', tokens: [], edge: true },
    ]

    /**
     * The fixed per-task chain, in render order: `执行` → `检查` → `复核`
     * (`worker` → `verifier` → `supervisor`).
     *
     * A task's rows arrive as role calls, so a card can say which gates a task actually
     * reached. The chain is fixed rather than derived from what arrived: a capsule no row
     * reached renders `pending` with a dashed border, because "the verify call never ran"
     * is a fact a reader needs, and a missing capsule would hide it.
     */
    const PROGRESS_CHAIN = [
      { key: 'execute', tokens: ['执行', 'execute', 'worker'] },
      { key: 'check', tokens: ['检查', '核验', 'verify', 'check', 'verifier'] },
      { key: 'review', tokens: ['复核', 'review', 'supervisor', 'reviewer'] },
    ]

    /**
     * The optional detail payload, kept apart from `PROGRESS_EVENT_TYPES`.
     *
     * It never decides a state; it only adds field values to a node. The recorder does
     * not write it today, so a stream without it renders exactly what it rendered before
     * — but when a stream carries one, the values are used instead of being ignored.
     */
    const PROGRESS_DETAIL_EVENT_TYPE = 'tool-workflow/stage-detail'

    /**
     * The optional event that names the summary draft the run shipped.
     *
     * A chat row's label is fixed at `agent-start`, so "this draft is the final one"
     * arrives as its own fact once the gate has passed a draft. Mirror of
     * `PROGRESS_SUMMARY_FINAL_EVENT_TYPE` in `src/progress-tab.ts`; a stream without
     * it renders exactly what it rendered before.
     */
    const PROGRESS_SUMMARY_FINAL_EVENT_TYPE = 'plugin:dsh-workflow/progress/summary-final'
    const PROGRESS_SUMMARY_FINAL_EVENT_TYPE_LEGACY = 'tool-workflow/summary-final'

    /**
     * The optional event that says the gate rejected every draft, and why.
     *
     * The sibling of `summary-final`, never its alternative: a run either handed one
     * draft in or handed none. Mirror of `PROGRESS_SUMMARY_REJECTED_EVENT_TYPE` in
     * `src/progress-tab.ts`; a stream without it renders a rejected run exactly as it
     * rendered before — as a run that handed in nothing.
     */
    const PROGRESS_SUMMARY_REJECTED_EVENT_TYPE = 'plugin:dsh-workflow/progress/summary-rejected'
    const PROGRESS_SUMMARY_REJECTED_EVENT_TYPE_LEGACY = 'tool-workflow/summary-rejected'

    /**
     * The event that announces the run's plan before its first call opens.
     *
     * Mirror of `PROGRESS_PLAN_ANNOUNCE` in `src/records.ts`; a stream without it renders
     * exactly what it rendered before. It belongs on {@link PROGRESS_EVENT_TYPES}: that list
     * is the routing whitelist the view definition's `match` reads, and a record it does not
     * name never reaches the tab, so the fold below would never see the plan at all.
     */
    const PROGRESS_PLAN_ANNOUNCE_EVENT_TYPE = 'plugin:dsh-workflow/progress/plan-announce'

    /**
     * The numbered summary-draft names, this half's copy of `src/naming.ts`
     * (`synthesisDraft` + `SYNTHESIS_FINAL_MARK`), kept word for word.
     *
     * The host serves this file verbatim, so it cannot import the typed table. The mark is
     * pinned by the bilingual table in `test/i18n-parity.spec.ts` and the rendered name by
     * the final card's own assertion — neither compares back to `src/naming.ts`, so a change
     * to the naming table has to be carried across by hand.
     */
    /**
     * The retired `tool-workflow/*` names for the nine facts above. Old sessions
     * still carry them; the fold and the match below accept both spellings and the
     * replay state always writes the new names. Mirror of `normalizeProgressRecord`
     * in `src/records.ts` — the host serves this file verbatim, so it cannot import
     * that function and the table is carried across by hand.
     */
    const PROGRESS_RECORD_RENAMES = {
      'tool-workflow/run-start': 'plugin:dsh-workflow/progress/run-start',
      'tool-workflow/agent-start': 'plugin:dsh-workflow/progress/agent-start',
      'tool-workflow/agent-end': 'plugin:dsh-workflow/progress/agent-end',
      'tool-workflow/run-end': 'plugin:dsh-workflow/progress/run-end',
      'tool-workflow/summary-final': 'plugin:dsh-workflow/progress/summary-final',
      'tool-workflow/summary-rejected': 'plugin:dsh-workflow/progress/summary-rejected',
      'tool-workflow/guardian-start': 'plugin:dsh-workflow/progress/guardian-start',
      'tool-workflow/guardian-finding': 'plugin:dsh-workflow/progress/guardian-finding',
      'tool-workflow/guardian-end': 'plugin:dsh-workflow/progress/guardian-end',
    }
    function normalizeProgressRecordType(type) {
      return Object.prototype.hasOwnProperty.call(PROGRESS_RECORD_RENAMES, type) ? PROGRESS_RECORD_RENAMES[type] : type
    }

    const PROGRESS_SUMMARY_DRAFTS = {
      zh: { draft: '汇总·第{n}稿', final: '（定稿）' },
      en: { draft: 'Summarize · draft {n}', final: ' (final)' },
    }

    /** One numbered draft name, with or without the shipped-draft mark. */
    function progressSummaryDraftName(draft, language, final) {
      const copy = PROGRESS_SUMMARY_DRAFTS[language]
      return copy.draft.replace('{n}', String(draft)) + (final ? copy.final : '')
    }

    /**
     * Mark the row of the summary draft the run shipped, in place.
     *
     * That draft can have two rows — the first call and its same-draft resubmit — and
     * only the later one landed, so only the row with the highest `order` is marked.
     * A duplicate event, an event that arrives before its rows and a stream with no
     * event at all all render what they rendered before.
     */
    function progressMarkFinalDraft(members, draft) {
      for (const language of ['zh', 'en']) {
        const name = progressSummaryDraftName(draft, language, false)
        let landed
        for (const member of members) {
          if (member.label !== name) continue
          if (landed === undefined || member.order > landed.order) landed = member
        }
        if (landed === undefined) continue
        landed.label = progressSummaryDraftName(draft, language, true)
        return
      }
    }

    /** The seven fields an AGENTS.md coordination block reports, in render order. */
    const PROGRESS_DETAIL_FIELDS = ['workCommit', 'changes', 'testsRun', 'results', 'localRuntimeVerified', 'blockers', 'nextAction']

    /**
     * Every spelling of one field, folded to its canonical key.
     *
     * `AGENTS.md` labels the facts `WORK_COMMIT` / `CHANGES` / `TESTS_RUN` /
     * `TEST_RESULTS` / `LOCAL_RUNTIME_VERIFIED` / `BLOCKERS` / `NEXT_ACTION`; a JSON
     * block writes them in camelCase. Both spell the same seven facts, so a reader sees
     * one row per fact.
     */
    const PROGRESS_DETAIL_ALIASES = {
      workcommit: 'workCommit',
      changes: 'changes',
      change: 'changes',
      testsrun: 'testsRun',
      tests: 'testsRun',
      results: 'results',
      result: 'results',
      testresults: 'results',
      localruntimeverified: 'localRuntimeVerified',
      blockers: 'blockers',
      blocker: 'blockers',
      nextaction: 'nextAction',
      next: 'nextAction',
    }

    /** Fold one written field name (`WORK_COMMIT`, `workCommit`, `next_action`) to its key. */
    function progressDetailField(name) {
      if (typeof name !== 'string') return undefined
      return PROGRESS_DETAIL_ALIASES[name.toLowerCase().replace(/[^a-z0-9]/g, '')]
    }

    /**
     * The five words a run is described by, one per chip state (§19.2).
     *
     * The chip reads the run's own facts, never the size of a plan: `waiting` is an open
     * run that declared nothing yet, `running` is an open run that did, and the three
     * closed states are the engine's `stopReason` — `completed` already means "every task
     * was checked", so `done` claims no more than that.
     */
    const PROGRESS_CHIP_KEY = {
      waiting: 'progress.chip.waiting',
      running: 'progress.chip.running',
      done: 'progress.chip.done',
      failed: 'progress.chip.failed',
      cancelled: 'progress.chip.cancelled',
    }

    /**
     * The word under one step of the list, per step state.
     *
     * `blocked` is a step the run ended over without settling: it did not pass, so it
     * borrows `没过` rather than the grey "still waiting" word that would claim the page is
     * still working on it.
     */
    const PROGRESS_PLAN_KEY = {
      pending: 'progress.plan.waiting',
      doing: 'progress.plan.running',
      done: 'progress.plan.done',
      failed: 'progress.plan.failed',
      blocked: 'progress.plan.failed',
      cancelled: 'progress.plan.cancelled',
    }

    /** The word of one history line, when its own state decides it. */
    const PROGRESS_LOG_STATE_KEY = {
      pending: 'progress.log.running',
      doing: 'progress.log.running',
      done: 'progress.log.done',
      failed: 'progress.log.failed',
      blocked: 'progress.log.failed',
      cancelled: 'progress.log.cancelled',
    }

    /**
     * The word of a finished line, when the role that spoke it decides it.
     *
     * A finished `执行` did the work, a finished `检查` passed it and a finished `复核`
     * approved it: three different verbs, so one `done` word would flatten the log into a
     * column of identical sentences.
     */
    const PROGRESS_LOG_ROLE_KEY = {
      execute: 'progress.log.done',
      check: 'progress.log.passed',
      review: 'progress.log.reviewed',
    }

    /** One empty track, shared so a session with no run keeps one snapshot identity. */
    const EMPTY_PROGRESS_SNAPSHOT = { runs: [], activeRun: undefined }

    /** Narrow an unknown value to a plain record. */
    function progressRecord(value) {
      return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : undefined
    }

    /** Normalize one detail value to display text; empty values count as not reported. */
    function progressFieldText(value) {
      if (typeof value === 'string') {
        const trimmed = value.trim()
        return trimmed === '' ? undefined : trimmed
      }
      if (typeof value === 'number' && Number.isFinite(value)) return String(value)
      if (typeof value === 'boolean') return value ? 'true' : 'false'
      if (Array.isArray(value)) {
        const parts = value.map(progressFieldText).filter((part) => part !== undefined)
        return parts.length === 0 ? undefined : parts.join(' · ')
      }
      return undefined
    }

    /** Read the known detail fields out of one record, canonicalizing the names first. */
    function progressPickFields(source) {
      const fields = {}
      for (const name of Object.keys(source)) {
        const key = progressDetailField(name)
        if (key === undefined || fields[key] !== undefined) continue
        const text = progressFieldText(source[name])
        if (text !== undefined) fields[key] = text
      }
      return fields
    }

    /** Pictures one member row keeps: one generation batch, bounded like the host's fold. */
    const PROGRESS_IMAGE_LIMIT = 6

    /** The media types the attachment service admits; a reference naming any other is dropped. */
    const PROGRESS_IMAGE_MEDIA_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']

    /**
     * Read the `images` array of one `agent-image` record (mirror of `readProgressImages`
     * in `src/progress-tab.ts`, which the served bundle cannot import).
     *
     * A restored record is untrusted: a reference short of its six facts, a media type the
     * attachment service never stores, or a duplicate id is dropped rather than drawn as a
     * thumbnail that can only fail to load.
     * @param value - the record's `images` field.
     * @returns the valid references, at most PROGRESS_IMAGE_LIMIT.
     */
    function progressReadImages(value) {
      if (!Array.isArray(value)) return []
      const out = []
      for (const entry of value) {
        if (out.length >= PROGRESS_IMAGE_LIMIT) break
        const record = progressRecord(entry)
        if (record === undefined) continue
        const attachmentId = typeof record.attachmentId === 'string' ? record.attachmentId.trim() : ''
        const mediaType = typeof record.mediaType === 'string' ? record.mediaType : ''
        if (attachmentId === '' || PROGRESS_IMAGE_MEDIA_TYPES.indexOf(mediaType) === -1) continue
        const bytes = Number(record.bytes)
        const width = Number(record.width)
        const height = Number(record.height)
        const isPositive = (numeric) => Number.isSafeInteger(numeric) && numeric > 0
        if (!isPositive(bytes) || !isPositive(width) || !isPositive(height)) continue
        if (out.some((known) => known.attachmentId === attachmentId)) continue
        const rawName = typeof record.name === 'string' ? record.name.replace(/\s+/g, ' ').trim() : ''
        const image = { attachmentId, mediaType, bytes, width, height }
        if (rawName !== '') image.name = rawName.slice(0, 120)
        out.push(image)
      }
      return out
    }

    /** Read the plan one announcement carries, or nothing when it is not a whole plan. */
    function progressReadPlan(value) {
      if (!Array.isArray(value) || value.length === 0) return undefined
      const tasks = []
      for (const entry of value) {
        const task = progressRecord(entry)
        if (task === undefined) return undefined
        const id = typeof task.id === 'string' ? task.id : ''
        const phase = typeof task.phase === 'string' ? task.phase : ''
        // A half-entry would draw a card for a step nobody can name, and keeping the rest
        // would silently shorten the plan the run declared: the whole announcement goes.
        if (id.trim() === '' || phase.trim() === '') return undefined
        tasks.push({ id, phase })
      }
      return tasks
    }

    /**
     * Fold recorded events into runs (mirror of `foldProgressRuns` in `src/progress-tab.ts`).
     *
     * Two passes so the fold is order-insensitive: every `run-start` announces a run
     * first, then every other event is applied. Idempotent per event, and an `agent-end`
     * that arrives before its own `agent-start` still settles that row once the start
     * appears. A settlement for a row nobody declared, or an event for a run nobody
     * announced, is dropped: a row means a child call that started.
     */
    function foldProgressEvents(records) {
      const drafts = new Map()
      let index = 0
      for (const record of records) {
        const seq = typeof record.seq === 'number' && Number.isFinite(record.seq) ? record.seq : index
        index += 1
        if (normalizeProgressRecordType(record.type) !== 'plugin:dsh-workflow/progress/run-start') continue
        const data = progressRecord(record.data) || {}
        const runId = typeof data.runId === 'string' ? data.runId : undefined
        if (runId === undefined || drafts.has(runId)) continue
        drafts.set(runId, {
          runId,
          name: typeof data.name === 'string' ? data.name : '',
          anchorSeq: seq,
          members: [],
          memberBySeq: new Map(),
          settlements: new Map(),
          titles: new Map(),
          details: [],
          plan: undefined,
          violations: undefined,
          violationChildIds: new Set(),
          startedAt: record.time,
        })
      }
      index = 0
      for (const record of records) {
        const seq = typeof record.seq === 'number' && Number.isFinite(record.seq) ? record.seq : index
        index += 1
        const type = normalizeProgressRecordType(record.type)
        const data = progressRecord(record.data) || {}
        const runId = typeof data.runId === 'string' ? data.runId : undefined
        const isDetail = type === PROGRESS_DETAIL_EVENT_TYPE
        const isSummaryFinal = type === PROGRESS_SUMMARY_FINAL_EVENT_TYPE || type === PROGRESS_SUMMARY_FINAL_EVENT_TYPE_LEGACY
        const isSummaryRejected = type === PROGRESS_SUMMARY_REJECTED_EVENT_TYPE || type === PROGRESS_SUMMARY_REJECTED_EVENT_TYPE_LEGACY
        const isPlanAnnounce = type === PROGRESS_PLAN_ANNOUNCE_EVENT_TYPE
        if (runId === undefined || (!isDetail && !isSummaryFinal && !isSummaryRejected && !isPlanAnnounce && PROGRESS_EVENT_TYPES.indexOf(type) === -1)) continue
        const draft = drafts.get(runId)
        if (draft === undefined) continue
        if (seq < draft.anchorSeq) draft.anchorSeq = seq
        if (isDetail) {
          const fields = progressPickFields(data)
          const coordinationText = typeof data.coordination === 'string' ? data.coordination : undefined
          // An empty payload is not a report: it would claim the stage was measured and
          // found blank.
          if (Object.keys(fields).length === 0 && coordinationText === undefined) continue
          draft.details.push({
            phase: typeof data.phase === 'string' ? data.phase : undefined,
            fields,
            coordinationText,
          })
          continue
        }
        if (isSummaryFinal) {
          // First valid claim wins: a duplicate is a no-op, and a later claim cannot
          // move the mark off the draft that actually shipped.
          const draftNumber = Number(data.draft)
          if (!Number.isFinite(draftNumber) || Math.trunc(draftNumber) < 1) continue
          if (draft.summaryFinalDraft === undefined) draft.summaryFinalDraft = Math.trunc(draftNumber)
          continue
        }
        if (isSummaryRejected) {
          // The same duplicate rule as `summary-final`, and the same refusal to read a
          // half-fact: a count below one, a stage that is neither word, or no reason at
          // all is dropped rather than rendered as "rejected, for some reason".
          const rejectedDrafts = Number(data.drafts)
          if (!Number.isFinite(rejectedDrafts) || Math.trunc(rejectedDrafts) < 1) continue
          if (data.stage !== 'check' && data.stage !== 'verify') continue
          const rejectedReason = typeof data.reason === 'string' ? data.reason.trim() : ''
          if (rejectedReason === '') continue
          if (draft.summaryRejected === undefined) {
            draft.summaryRejected = { drafts: Math.trunc(rejectedDrafts), stage: data.stage, reason: rejectedReason }
          }
          continue
        }
        if (isPlanAnnounce) {
          // Last valid declaration wins (the rule `src/records.ts` states for this record):
          // a replanned or extended plan replaces the one it supersedes.
          const plan = progressReadPlan(data.tasks)
          if (plan === undefined) continue
          draft.plan = plan
          continue
        }
        if (type === 'plugin:dsh-workflow/progress/guardian-start') {
          const previous = draft.guardian
          const budget = Number(data.budgetMs)
          draft.guardian = {
            started: true,
            armed: data.armed === true,
            budgetMs: Number.isFinite(budget) && budget > 0 ? Math.trunc(budget) : 0,
            ended: previous === undefined ? false : previous.ended,
            cancelled: previous === undefined ? false : previous.cancelled,
            findings: previous === undefined ? [] : previous.findings,
          }
          continue
        }
        if (type === 'plugin:dsh-workflow/progress/guardian-finding') {
          const memberSeq = Number(data.seq)
          if (!Number.isFinite(memberSeq)) continue
          const guardian = draft.guardian || {
            started: false, armed: false, budgetMs: 0, ended: false, cancelled: false, findings: [],
          }
          guardian.findings.push({
            seq: memberSeq,
            label: typeof data.label === 'string' ? data.label : '',
            signal: data.signal === 'heartbeat-loss' ? 'heartbeat-loss' : 'timeout',
            action: data.action === 'rescue' ? 'rescue' : data.action === 'cancel-run' ? 'cancel-run' : 'observe',
            reason: typeof data.reason === 'string' ? data.reason : '',
            atMs: Number.isFinite(data.atMs) ? data.atMs : undefined,
          })
          draft.guardian = guardian
          continue
        }
        if (type === 'plugin:dsh-workflow/progress/guardian-end') {
          const previous = draft.guardian || {
            started: false, armed: false, budgetMs: 0, ended: false, cancelled: false, findings: [],
          }
          draft.guardian = { ...previous, ended: true, cancelled: data.cancelled === true }
          continue
        }
        if (type === 'plugin:dsh-workflow/progress/agent-title') {
          const memberSeq = Number(data.seq)
          const rawTitle = typeof data.title === 'string' ? data.title.replace(/\s+/g, ' ').trim() : ''
          const title = Array.from(rawTitle).slice(0, 96).join('')
          if (!Number.isFinite(memberSeq) || title === '') continue
          const member = draft.memberBySeq.get(memberSeq)
          if (member !== undefined) {
            if (member.title === undefined) member.title = title
          } else if (!draft.titles.has(memberSeq)) {
            draft.titles.set(memberSeq, title)
          }
          continue
        }
        if (type === 'plugin:dsh-workflow/progress/agent-image') {
          const memberSeq = Number(data.seq)
          if (!Number.isFinite(memberSeq)) continue
          const member = draft.memberBySeq.get(memberSeq)
          if (member === undefined) continue
          const images = progressReadImages(data.images)
          if (images.length === 0) continue
          const existing = member.images === undefined ? [] : member.images
          for (const image of images) {
            if (existing.length >= PROGRESS_IMAGE_LIMIT) break
            if (existing.some((known) => known.attachmentId === image.attachmentId)) continue
            existing.push(image)
          }
          member.images = existing
          continue
        }
        if (type === 'plugin:dsh-workflow/progress/violation'){ 
          const childId = typeof data.childId === 'string' ? data.childId.trim() : ''
          if (childId === '') continue
          const violations = draft.violations || (draft.violations = [])
          // One mark per child: a repeated record is a replay, not a second bypass.
          if (draft.violationChildIds.has(childId)) continue
          draft.violationChildIds.add(childId)
          violations.push({
            childId,
            label: typeof data.label === 'string' ? data.label : '',
            ...typeof record.time === 'number' ?{  atMs: record.time } :{  },
          })
          continue
        }

        if (type === 'plugin:dsh-workflow/progress/agent-start') {
          const memberSeq = Number(data.seq)
          if (!Number.isFinite(memberSeq)) continue
          if (draft.memberBySeq.has(memberSeq)) continue
          const member = {
            seq: memberSeq,
            label: typeof data.label === 'string' ? data.label : '',
            phase: typeof data.phase === 'string' ? data.phase : undefined,
            childId: typeof data.childId === 'string' ? data.childId : '',
            order: draft.members.length,
            ...(draft.titles.has(memberSeq) ? { title: draft.titles.get(memberSeq) } : {}),
            startedAt: record.time,
          }
          draft.members.push(member)
          draft.memberBySeq.set(memberSeq, member)
          continue
        }
        if (type === 'plugin:dsh-workflow/progress/agent-end') {
          const memberSeq = Number(data.seq)
          if (!Number.isFinite(memberSeq)) continue
          // Last settlement wins; repeating one event cannot change it twice.
          draft.settlements.set(memberSeq, typeof data.outcome === 'string' ? data.outcome : 'failed')
          const member = draft.memberBySeq.get(memberSeq)
          if (member !== undefined) member.endedAt = record.time
          continue
        }
        if (type !== 'plugin:dsh-workflow/progress/run-end') continue
        if (draft.stopReason === undefined) {
          draft.stopReason = typeof data.stopReason === 'string' ? data.stopReason : 'error'
          draft.endedAt = record.time
        }
      }
      const runs = []
      for (const draft of drafts.values()) {
        for (const [memberSeq, outcome] of draft.settlements) {
          const member = draft.memberBySeq.get(memberSeq)
          if (member !== undefined && member.outcome === undefined) member.outcome = outcome
        }
        if (draft.summaryFinalDraft !== undefined) progressMarkFinalDraft(draft.members, draft.summaryFinalDraft)
        runs.push({
          runId: draft.runId,
          name: draft.name,
          anchorSeq: draft.anchorSeq,
          members: draft.members,
          details: draft.details,
          ...draft.plan === undefined ? {} : { plan: draft.plan },
          guardian: draft.guardian,
          violations: draft.violations,
          startedAt: draft.startedAt,
          endedAt: draft.endedAt,
          stopReason: draft.stopReason,
          summaryFinalDraft: draft.summaryFinalDraft,
          summaryRejected: draft.summaryRejected,
        })
      }
      return runs.sort((left, right) => left.anchorSeq - right.anchorSeq)
    }

    /**
     * The active run: the newest announced one, preferring a still-open run on a tie.
     * @param runs - folded runs.
     * @returns the run to render, or `undefined` when the session has none.
     */
    function selectActiveRun(runs) {
      let best
      for (const run of runs) {
        if (best === undefined) { best = run; continue }
        if (run.anchorSeq > best.anchorSeq) { best = run; continue }
        if (run.anchorSeq === best.anchorSeq && best.stopReason !== undefined && run.stopReason === undefined) best = run
      }
      return best
    }

    /**
     * The label a retry adds, taken back off: `<role>（尝试 2）` / `<role> (attempt 2)` → `<role>`.
     *
     * `naming.ts` `memberLabel` appends the attempt suffix and nothing else, so dropping a
     * trailing bracketed run that carries a digit folds the attempts of one call onto one
     * lane without re-parsing roles here.
     */
    function progressAttemptBaseLabel(label) {
      const text = typeof label === 'string' ? label.trim() : ''
      const match = /^(.*?)\s*[（(][^（()）]*\d[^（()）]*[)）]$/u.exec(text)
      if (match === null) return text
      return (match[1] || '').trim()
    }

    /**
     * The unit one row belongs to: one task's one role call, across its attempts.
     *
     * Same phase and same role lane is the same unit — that is what a retry keeps
     * (`任务 2 · 标题` + `执行` on every attempt), and two tasks differ by their phase, so
     * one task's completion can never mark another task's failure recovered.
     */
    function progressAttemptUnit(member) {
      const phase = member.phase === undefined ? '' : member.phase
      return `${phase}\u0000${progressAttemptBaseLabel(member.label)}`
    }

    /**
     * The rows whose failure a later attempt of the same unit has already replaced — by
     * completing, or by simply taking the work over.
     *
     * Red means "still broken now", so a failure is current only while nothing later in
     * its own unit exists: a later attempt that settled `completed` replaced it, and —
     * since §11 — a later attempt still in flight has taken the work over, so the
     * aggregate reads `doing` the moment a re-run starts instead of staying yellow until
     * it settles. A completion in another unit does not touch it. The row keeps its own
     * mark either way.
     * @param members - rows aggregated by one node.
     * @returns the `seq` of every recovered failure row.
     */
    function progressRecoveredFailures(members) {
      const recovered = new Set()
      for (const member of members) {
        if (member.outcome !== 'failed') continue
        const unit = progressAttemptUnit(member)
        for (const later of members) {
          if (later.order <= member.order) continue
          if (later.outcome !== 'completed' && later.outcome !== undefined) continue
          if (progressAttemptUnit(later) !== unit) continue
          recovered.add(member.seq)
          break
        }
      }
      return recovered
    }

    /**
     * How many of a node's rows are failing now — recovered history excluded.
     * @param members - rows aggregated by one node.
     * @returns the number of unrecovered failed rows.
     */
    function progressCurrentFailureCount(members) {
      const recovered = progressRecoveredFailures(members)
      let count = 0
      for (const member of members) {
        if (member.outcome === 'failed' && !recovered.has(member.seq)) count += 1
      }
      return count
    }

    /**
     * State of one stage, in the fixed precedence
     * `failed` → `doing` → `done` → `blocked` → `cancelled` → `pending`.
     *
     * `failed` is a *current* failure: a row whose failure a later attempt of the same
     * unit replaced — or is replacing right now, in flight — no longer colours the
     * aggregate, because red has to mean "still broken now". The row keeps its own red
     * mark; only the aggregate clears.
     *
     * `blocked` is derived (a run that ended over a row it never settled, or an outcome
     * that is neither a completion nor a cancellation) and the tooltip names the evidence;
     * `cancelled` is the engine's own word, never derived from an absence.
     */
    function progressNodeState(members, ended, cancelled) {
      const recovered = progressRecoveredFailures(members)
      const current = recovered.size === 0 ? members : members.filter((member) => !recovered.has(member.seq))
      const settled = current.filter((member) => member.outcome !== undefined)
      const unsettled = current.length - settled.length
      if (settled.some((member) => member.outcome === 'failed')) return 'failed'
      if (!ended && unsettled > 0) return 'doing'
      if (settled.length > 0 && settled.length === current.length && settled.every((member) => member.outcome === 'completed')) return 'done'
      // The run was cancelled: it took this card with it, so `blocked` would name a
      // cause that is not the one the record shows.
      if (ended && unsettled > 0) return cancelled === true ? 'cancelled' : 'blocked'
      if (settled.some((member) => member.outcome === 'cancelled')) return 'cancelled'
      if (settled.some((member) => member.outcome !== 'completed' && member.outcome !== 'cancelled')) return 'blocked'
      return 'pending'
    }

    /** Why a `blocked` stage reads blocked, so its tooltip can name the evidence. */
    function progressBlockedReason(members, ended) {
      const unsettled = members.length - members.filter((member) => member.outcome !== undefined).length
      return ended && unsettled > 0 ? 'runEndedUnsettled' : 'outcomeUnsettled'
    }

    /** Rows settled over rows declared; absent when nothing was declared. */
    function progressPercent(members) {
      const declared = members.length
      if (declared === 0) return undefined
      const settled = members.filter((member) => member.outcome !== undefined).length
      return { settled, declared, value: Math.round((settled / declared) * 100) }
    }

    /** Whether one character can continue a Latin word (so a token boundary is not here). */
    function progressWordChar(character) {
      return character !== '' && /[a-z0-9_]/i.test(character)
    }

    /**
     * Whether one phase header carries one stage token.
     *
     * A CJK-only token matches anywhere (`规划` in `任务 1 · 规划`); a token with Latin
     * letters must sit on word boundaries, because a loose test reads `ui` inside
     * `build`, `tag` inside `stage`/`target` and `sync` inside `async`.
     */
    function progressPhaseCarriesToken(haystack, token) {
      const needle = token.toLowerCase()
      if (needle === '') return false
      if (!/[a-z0-9]/i.test(needle)) return haystack.indexOf(needle) !== -1
      let from = 0
      for (;;) {
        const at = haystack.indexOf(needle, from)
        if (at === -1) return false
        const before = at === 0 ? '' : haystack.slice(at - 1, at)
        const after = haystack.slice(at + needle.length, at + needle.length + 1)
        if (!progressWordChar(before) && !progressWordChar(after)) return true
        from = at + 1
      }
    }

    /** The first spine stage whose token the phase header carries.
     *
     * Numbered plan tasks (`任务 7 · 标题`) always win over stage tokens: a title
     * that mentions a stage word (`任务 7 · 合并为干净可并发执行计划`) names a plan
     * task, not the `执行` stage. Without this, the extra task lands as a stage
     * row under `规划`. Mirror of `stageForPhase` in `src/progress-tab.ts`.
     */
    function progressStageForPhase(phase) {
      if (progressTaskNumber(phase) !== undefined) return undefined
      const haystack = phase.toLowerCase()
      for (const stage of PROGRESS_STAGES) {
        if (stage.edge) continue
        for (const token of stage.tokens) {
          if (progressPhaseCarriesToken(haystack, token)) return stage
        }
      }
      return undefined
    }

    /**
     * Role labels that name a work stage when the phase header does not.
     *
     * A recorded `agent-start` carries the plan-task group title (`任务 1 · 标题`) as the
     * phase of the worker and verifier calls that run inside a task, so matching rows by
     * phase alone left `执行` and `检查` empty and "not reported". These words are role
     * names from `naming.ts`, matched only against a row's label: a task titled
     * `check the build` must not become `检查` because of its own title.
     */
    const PROGRESS_STAGE_ROLE_LABELS = {
      plan: ['规划助手', '规划', 'planner'],
      execute: ['执行', 'execute', 'worker'],
      verify: ['检查', '核验', 'verify', 'check', 'verifier'],
      synthesize: ['汇总助手', '汇总', 'summarize', 'synthesizer'],
    }

    /** The first spine stage whose role label names it, if a label names one. */
    function progressStageForRoleLabel(label) {
      const haystack = label.toLowerCase()
      for (const stage of PROGRESS_STAGES) {
        const labels = PROGRESS_STAGE_ROLE_LABELS[stage.key]
        if (labels === undefined) continue
        for (const token of labels) {
          if (progressPhaseCarriesToken(haystack, token)) return stage
        }
      }
      return undefined
    }

    /** The first chain capsule whose role label names it, if a label names one. */
    function progressChainForLabel(label) {
      const haystack = label.toLowerCase()
      for (const slot of PROGRESS_CHAIN) {
        for (const token of slot.tokens) {
          if (progressPhaseCarriesToken(haystack, token)) return slot
        }
      }
      return undefined
    }

    /**
     * The fixed chain of one task card (mirror of `chainOf` in `src/progress-tab.ts`).
     *
     * Three capsules, always all three: an unreached one is part of the answer
     * (`reached: false`, `pending`), never a gap. A row whose label names no capsule stays
     * in the card's `members` and renders after the chain, so no declared row is dropped.
     * @param members - the card's rows, in plan order.
     * @param ended - whether `run-end` was seen, which turns an unsettled capsule into `blocked`.
     * @returns one slot per chain step.
     */
    function progressChainOf(members, ended) {
      const bySlot = new Map()
      for (const member of members) {
        const slot = progressChainForLabel(member.label === undefined ? '' : member.label)
        if (slot === undefined) continue
        const list = bySlot.get(slot.key)
        if (list === undefined) bySlot.set(slot.key, [member])
        else list.push(member)
      }
      return PROGRESS_CHAIN.map((slot) => {
        const rows = bySlot.get(slot.key) === undefined ? [] : bySlot.get(slot.key)
        return {
          key: slot.key,
          members: rows,
          state: rows.length === 0 ? 'pending' : progressNodeState(rows, ended),
          reached: rows.length > 0,
        }
      })
    }

    /**
     * The plan-task position a phase header names (`任务 3 · 标题` → 3, `Task 10 · x` → 10).
     *
     * The number the engine puts in `taskGroupTitle`, read back as a number so `任务 10`
     * sorts after `任务 2` instead of before it.
     * @param phase - the recorded phase header.
     * @returns the position, or undefined when the header names none.
     */
    function progressTaskNumber(phase) {
      if (typeof phase !== 'string') return undefined
      const match = /^\s*(?:任务|task)\s*(\d+)/iu.exec(phase)
      if (match === null) return undefined
      const value = Number(match[1])
      return Number.isInteger(value) && value > 0 ? value : undefined
    }

    /**
     * Whether a recorded phase (or label) names the guardian adjudication call.
     *
     * Anchored on purpose: the guardian card's phase is exactly `Guardian`, while a plan
     * task that merely mentions the guardian in its title (`任务 1 · Guardian 判停`) is
     * still a plan task.
     * @param text - a phase header or a row label.
     * @returns whether this is the guardian card.
     */
    function progressIsGuardianCard(text) {
      if (typeof text !== 'string') return false
      return /^(?:guardian|守卫)/iu.test(text.trim())
    }

    /**
     * Order the task band (mirror of `orderTaskCards` in `src/progress-tab.ts`).
     *
     * 1. numbered cards sort by number, refilling only the slots numbered cards hold;
     * 2. the guardian card sits after the numbered cards;
     * 3. an unnumbered card keeps the position it arrived in.
     * @param cards - the band's cards, in arrival order.
     * @returns the cards in render order.
     */
    function orderProgressTaskCards(cards) {
      const ordered = cards.slice()
      const numbered = ordered
        .map((card, index) => ({ card, index, number: progressTaskNumber(card.phase) }))
        .filter((entry) => entry.number !== undefined)
      numbered.sort((left, right) => left.number - right.number || left.index - right.index)
      numbered.forEach((entry, position) => { ordered[entry.index] = numbered[position].card })
      const guardianAt = ordered.findIndex((card) => progressIsGuardianCard(card.phase))
      const lastNumbered = ordered.reduce((last, card, index) => (progressTaskNumber(card.phase) === undefined ? last : index), -1)
      if (guardianAt !== -1 && lastNumbered !== -1 && guardianAt < lastNumbered) {
        const guardian = ordered.splice(guardianAt, 1)[0]
        if (guardian !== undefined) ordered.splice(lastNumbered, 0, guardian)
      }
      return ordered
    }

    /**
     * Derive the track one run renders (mirror of `deriveTrack` in `src/progress-tab.ts`).
     * @param run - folded run facts, or `undefined`.
     * @param labelFor - copy resolver for the spine's stage labels.
     * @returns the track model, or `undefined` when there is no run.
     */
    function deriveProgressTrack(run, labelFor) {
      if (run === undefined) return undefined
      const ended = run.stopReason !== undefined
      const byStage = new Map()
      const byStagePhases = new Map()
      const evidenceByStage = new Map()
      const extras = []
      const unphased = []
      for (const member of run.members) {
        const phase = member.phase
        if (phase === undefined) { unphased.push(member); continue }
        const stage = progressStageForPhase(phase)
        if (stage === undefined) {
          const existing = extras.find((entry) => entry.phase === phase)
          if (existing === undefined) extras.push({ phase, members: [member] })
          else existing.members.push(member)
          // The row keeps its plan-task node above; this only cross-references it onto
          // the stage whose role ran it, so `执行`/`检查` report what happened.
          const roleStage = progressStageForRoleLabel(member.label === undefined ? '' : member.label)
          if (roleStage !== undefined) {
            const evidence = evidenceByStage.get(roleStage.key)
            if (evidence === undefined) evidenceByStage.set(roleStage.key, [member])
            else evidence.push(member)
          }
          continue
        }
        const list = byStage.get(stage.key)
        if (list === undefined) {
          byStage.set(stage.key, [member])
          byStagePhases.set(stage.key, [phase])
        } else {
          list.push(member)
          const phases = byStagePhases.get(stage.key)
          if (phases.indexOf(phase) === -1) phases.push(phase)
        }
      }
      /** The two ends report the run's own facts, not a member's. */
      const edgeState = (stageKey) => {
        if (stageKey === 'start') return 'done'
        if (!ended) return 'doing'
        if (run.stopReason === 'cancelled') return 'cancelled'
        if (run.stopReason === 'completed') return 'done'
        return 'failed'
      }
      /** Level-1 payloads by the phase they name; a phase-less one is the run's fallback. */
      const detailByPhase = new Map()
      let runDetail
      for (const detail of Array.isArray(run.details) ? run.details : []) {
        if (detail === undefined || detail === null) continue
        if (detail.phase === undefined) { runDetail = detail; continue }
        if (!detailByPhase.has(detail.phase)) detailByPhase.set(detail.phase, detail)
      }
      const detailOf = (phases) => {
        for (const phase of phases) {
          const detail = detailByPhase.get(phase)
          if (detail !== undefined) return detail
        }
        return undefined
      }
      const node = (stage, key, kind, members, phases, label, evidence) => {
        // A stage's own rows are authoritative; its evidence speaks only when it has none.
        const rows = members.length > 0 ? members : (evidence === undefined ? [] : evidence)
        const state = stage !== undefined && stage.edge ? edgeState(stage.key) : progressNodeState(rows, ended)
        const reason = state === 'blocked' ? progressBlockedReason(rows, ended) : undefined
        return {
          key,
          kind,
          label: label !== undefined ? label : (stage === undefined ? key : labelFor(stage.key)),
          state,
          members,
          evidence: evidence === undefined ? [] : evidence,
          phases,
          derived: state === 'blocked',
          reason,
          stageDetail: detailOf(phases),
        }
      }
      /** One task-band card: a plan task, or the guardian call, with its own fixed chain. */
      const cardNode = (card) => {
        const phases = card.phase === '' ? [] : [card.phase]
        const base = node(undefined, `phase:${card.phase}`, 'extra', card.members, phases, card.phase)
        if (progressIsGuardianCard(card.phase)) return { ...base, guardian: true }
        const taskNumber = progressTaskNumber(card.phase)
        return {
          ...base,
          ...taskNumber === undefined ? {} : { taskNumber },
          chain: progressChainOf(card.members, ended),
        }
      }
      const nodes = []
      for (const stage of PROGRESS_STAGES) {
        nodes.push(node(stage, `stage:${stage.key}`, stage.edge ? 'edge' : 'stage', byStage.get(stage.key) || [], byStagePhases.get(stage.key) || [], undefined, evidenceByStage.get(stage.key) || []))
        // Extra phases are real plan tasks (`任务 n · 标题`) announced while the engine
        // executes the plan, so they sit between `执行` and `检查` — the template's work
        // slot. A row that declared no phase still gets a node, so the track and the
        // percentage never count different rows. Numbered tasks sort by number, then the
        // guardian card, then whatever named no number where it arrived.
        // An announced plan goes first: its cards exist before any call does, and each one
        // is filled by the rows that later land under its phase. Two steps under one phase
        // share one card, because a card is keyed by its phase.
        if (stage.key === 'execute') {
          const band = []
          for (const task of Array.isArray(run.plan) ? run.plan : []) {
            if (task === null || typeof task !== 'object' || typeof task.phase !== 'string') continue
            if (band.some((card) => card.phase === task.phase)) continue
            band.push({ phase: task.phase, members: [] })
          }
          for (const extra of extras) {
            const planned = band.find((card) => card.phase === extra.phase)
            if (planned === undefined) band.push(extra)
            else planned.members.push(...extra.members)
          }
          if (unphased.length > 0) band.push({ phase: '', members: unphased })
          for (const card of orderProgressTaskCards(band)) nodes.push(cardNode(card))
        }
      }
      return {
        runId: run.runId,
        name: run.name,
        ended,
        stopReason: run.stopReason,
        nodes,
        percent: progressPercent(run.members),
        stageDetail: runDetail,
      }
    }

    /**
     * The 1-based attempt a label names (`执行（尝试 2）` → 2), and 1 when it names none.
     *
     * Mirror of `attemptNumberOf` in `src/progress-tab.ts`: one trailing bracketed word
     * that carries a number is the attempt suffix `naming.ts` appends, and nothing else.
     */
    function progressAttemptNumber(label) {
      const text = typeof label === 'string' ? label.trim() : ''
      const match = /[（(][^（()）]*?(\d+)[^（()）]*[)）]$/u.exec(text)
      if (match === null) return 1
      const value = Number(match[1])
      return Number.isInteger(value) && value > 0 ? value : 1
    }

    /**
     * A label with its shipped-draft mark taken off.
     *
     * The mark says what the *row* is (the draft the gate shipped), not what role spoke, so
     * it must not end up in the role column beside the `交卷` word that already says it.
     */
    function progressWithoutFinalMark(text) {
      for (const language of ['zh', 'en']) {
        const mark = PROGRESS_SUMMARY_DRAFTS[language].final
        for (const suffix of [mark, mark.trim()]) {
          if (suffix === '' || text.slice(-suffix.length) !== suffix) continue
          return text.slice(0, text.length - suffix.length).trim()
        }
      }
      return text
    }

    /** The role a log line is spoken as: `执行（尝试 2）` → `执行`, `汇总·第2稿（定稿）` → `汇总·第2稿`. */
    function progressStoryRole(member) {
      return progressWithoutFinalMark(progressAttemptBaseLabel(member.label))
    }

    /**
     * The state of one declared call (mirror of `rowState`).
     *
     * A row is the smallest thing the stream settles, so its state is its own outcome and
     * nothing else: an unsettled row is `doing`, and an outcome that is neither a
     * completion, a cancellation nor a failure stays `blocked` rather than being renamed.
     */
    function progressRowState(member, ended) {
      // A run that ended cannot have a call still working: the row's own end was never
      // reported, which is what `blocked` says everywhere else on this page.
      if (member.outcome === undefined) return ended ? 'blocked' : 'doing'
      if (member.outcome === 'completed') return 'done'
      if (member.outcome === 'cancelled') return 'cancelled'
      if (member.outcome === 'failed') return 'failed'
      return 'blocked'
    }

    /**
     * One declared call, as the page's own history line.
     *
     * The history and a task row's opened detail read the same declaration, so both take
     * their line from here: a second mapping would let the detail describe a call
     * differently from the log it expands.
     * @param member - one declared call of the run.
     * @param shipped - the row `summary-final` named, when the stream named one.
     * @returns the story's log row for that call.
     */
    function progressStoryLogRow(member, shipped) {
      return {
        seq: member.seq,
        ...member.startedAt === undefined ? {} : { at: member.startedAt },
        role: progressStoryRole(member),
        title: member.phase === undefined ? '' : member.phase,
        state: progressRowState(member),
        ...member === shipped ? { shipped: true } : {},
      }
    }

    /**
     * The row `summary-final` names, read back off the rows the fold already marked.
     *
     * The fold writes the mark onto the row that landed (the highest `order` of that draft
     * name, in whichever language the label was written), so matching the marked name is
     * the same fact rather than a second guess at it. A stream whose rows were never
     * marked — the bare draft name is all it carries — still names its row here.
     */
    function progressShippedRow(members, draft) {
      const latestNamed = (name) => {
        let named
        for (const member of members) {
          if (member.label !== name) continue
          if (named === undefined || member.order > named.order) named = member
        }
        return named
      }
      for (const language of ['zh', 'en']) {
        const marked = latestNamed(progressSummaryDraftName(draft, language, true))
        if (marked !== undefined) return marked
      }
      for (const language of ['zh', 'en']) {
        const bare = latestNamed(progressSummaryDraftName(draft, language, false))
        if (bare !== undefined) return bare
      }
      return undefined
    }

    /**
     * The five legs a call can speak as, in the order they are tried (contract §3).
     *
     * The table is `FLOW_LEG_TOKENS` in `src/progress-tab.ts`, word for word and in the same
     * order, because the two halves are compared through fixtures and not through an import:
     * `execute` → `check` → `review` keeps `PROGRESS_CHAIN`'s own precedence (a word both
     * `check` and `review` could claim lands on the gate it belongs to), the longer word comes
     * first inside a kind so `规划助手` reads as the planner before `规划` is tried, and the
     * bare `plan` is what an English boundary call is called — matched on a word boundary, so
     * it never reads the `plan` inside `planner`.
     */
    const PROGRESS_FLOW_LEGS = [
      { kind: 'plan', tokens: ['规划助手', '规划', 'planner', 'plan'] },
      { kind: 'execute', tokens: ['执行', 'execute', 'worker'] },
      { kind: 'check', tokens: ['检查', '核验', 'check', 'verifier', 'verify'] },
      { kind: 'review', tokens: ['复核', 'review', 'supervisor', 'reviewer'] },
      { kind: 'summarize', tokens: ['汇总助手', '汇总', 'summarize', 'synthesizer'] },
    ]

    /** The word each leg (and each end) is called by on the page. */
    const PROGRESS_FLOW_WORD_KEY = {
      start: 'progress.flow.start',
      plan: 'progress.flow.plan',
      execute: 'progress.flow.execute',
      check: 'progress.flow.check',
      review: 'progress.flow.review',
      summarize: 'progress.flow.summarize',
      end: 'progress.flow.end',
    }

    /**
     * The leg one call speaks as, read off its own **label**.
     *
     * Never off its phase: a phase names the task the call ran inside, so two different legs
     * of one task share a phase. The label is the role word `naming.ts` writes, and it is the
     * only field that says which leg ran.
     * @param label - the call's recorded label.
     * @returns the leg's kind, or `undefined` when the label names none.
     */
    function progressFlowLegOf(label) {
      if (typeof label !== 'string' || label === '') return undefined
      const haystack = label.toLowerCase()
      for (const leg of PROGRESS_FLOW_LEGS) {
        for (const token of leg.tokens) {
          if (progressPhaseCarriesToken(haystack, token)) return leg.kind
        }
      }
      return undefined
    }

    /**
     * The first whole number a label carries: that visit's own number.
     *
     * `规划（第2次）` → 2, `汇总·第2稿` → 2, `执行（尝试 2）` → 2, `执行` → none. A zero is not a
     * visit, so it reads as none and the node falls back to the visit already open.
     * @param label - the call's recorded label.
     * @returns the number, or `undefined` when the label carries none.
     */
    function progressFlowNumber(label) {
      if (typeof label !== 'string') return undefined
      const match = /\d+/u.exec(label)
      if (match === null) return undefined
      const value = Number(match[0])
      return Number.isInteger(value) && value > 0 ? value : undefined
    }

    /**
     * Derive one run's flowchart (mirror of `deriveProgressFlow` in `src/progress-tab.ts`).
     *
     * The page is a walk: a start, one node per leg in the order the calls were declared, and
     * an end. A leg's calls gather under one node until another leg — or the same leg with a
     * different visit number — takes over, so a retry shows as the second node of its leg
     * instead of folding back into the attempt that failed. The guardian's own call is not a
     * leg of the work (its panel is the whole answer), and a call that names no leg stays
     * inside the node the run has already reached rather than vanishing from the page.
     *
     * `at` is the one node the page highlights: the node holding the open call the page is
     * waiting on, else the end once everything settled, else the first broken node of a run
     * that ended broken. A run with nothing declared highlights its start, because the end is
     * a place it has not reached.
     *
     * The field names are the typed half's, verbatim (§2): the host serves this file, so the
     * two copies cannot import each other and `test/client.spec.ts` compares them through the
     * same fixtures.
     * @param run - folded run facts.
     * @returns the flow model.
     */
    function deriveProgressFlow(run) {
      const ended = run.stopReason !== undefined
      const cancelled = run.stopReason === 'cancelled'
      const state = !ended
        ? (run.members.length === 0 ? 'waiting' : 'running')
        : run.stopReason === 'completed' ? 'done' : run.stopReason === 'cancelled' ? 'cancelled' : 'failed'
      const start = { key: 'flow:start', kind: 'start', ordinal: 0, state: 'done', members: [] }
      const middle = []
      for (const member of [...run.members].sort((left, right) => left.seq - right.seq)) {
        // The guardian's own call has its own panel: it is not a leg of the work.
        if (progressIsGuardianCard(typeof member.label === 'string' ? member.label : '')) continue
        const kind = progressFlowLegOf(member.label)
        if (kind === undefined) {
          // A declared call that names no leg keeps its place: it belongs to the node the run
          // has already reached, and before any leg exists that node is the start.
          const target = middle.length === 0 ? start : middle[middle.length - 1]
          target.members.push(member)
          continue
        }
        const number = progressFlowNumber(member.label)
        const previous = middle.length === 0 ? undefined : middle[middle.length - 1]
        if (previous !== undefined && previous.kind === kind && (number === undefined || number === previous.ordinal)) {
          previous.members.push(member)
          continue
        }
        const ordinal = number === undefined
          ? (previous !== undefined && previous.kind === kind ? previous.ordinal : 1)
          : number
        middle.push({ key: `flow:${middle.length}:${kind}:${ordinal}`, kind, ordinal, members: [member] })
      }
      const endState = run.stopReason === undefined
        ? 'pending'
        : run.stopReason === 'completed' ? 'done' : run.stopReason === 'cancelled' ? 'cancelled' : 'failed'
      const nodes = [start, ...middle, { key: 'flow:end', kind: 'end', ordinal: 0, state: endState, members: [] }]
      // The parent's colour is read off the whole group *before* the split below, so that
      // handing its numbered rows to task cells cannot change what the leg says about
      // itself: one leg, one state, whatever it walked.
      for (const node of middle) node.state = progressNodeState(node.members, ended, cancelled)
      // A work leg's rows name the plan task they ran for (`任务 3 · 标题`): those rows hang
      // under the leg as one cell per task, in task order, and the leg keeps only the rows
      // that name no task. A leg whose rows name none keeps exactly the shape it had — no
      // field, not an empty list — because "no plan tasks here" is said by the absence.
      for (const node of middle) {
        if (node.kind !== 'execute' && node.kind !== 'check' && node.kind !== 'review') continue
        const buckets = new Map()
        const loose = []
        for (const member of node.members) {
          const number = progressTaskNumber(member.phase)
          if (number === undefined) { loose.push(member); continue }
          const rows = buckets.get(number)
          if (rows === undefined) buckets.set(number, [member])
          else rows.push(member)
        }
        if (buckets.size === 0) continue
        node.subs = [...buckets.keys()].sort((left, right) => left - right).map((number) => {
          const rows = [...buckets.get(number)].sort((left, right) => left.seq - right.seq)
          const head = rows[0]
          // The title is the phase the recorder wrote, verbatim: it is a plan task's own
          // name, so nothing here shortens, translates or re-words it. A row that carries no
          // phase falls back to its label, and one that carries neither stays empty.
          const title = typeof head.phase === 'string'
            ? head.phase
            : (typeof head.label === 'string' ? head.label : '')
          return {
            key: `${node.key}:t${number}`,
            taskNumber: number,
            title,
            state: progressNodeState(rows, ended, cancelled),
            members: rows,
          }
        })
        node.members = loose
      }
      // A run whose gate turned every draft back has no `summary-final` row, but the page
      // must still say why. Mirror of `deriveProgressFlow` in `src/progress-tab.ts`: the
      // verdict lands on the summary leg's node — which goes amber by the same `data-state`
      // every other failed node uses — and is read only when that node is opened. A shipped
      // draft wins over a rejected claim: the recorder never writes both, a hand-written
      // stream could, and the page must not deny a draft the run really shipped.
      const rejected = run.summaryFinalDraft === undefined ? run.summaryRejected : undefined
      if (rejected !== undefined) {
        let last = -1
        for (let index = 0; index < nodes.length; index++) if (nodes[index].kind === 'summarize') last = index
        if (last === -1) {
          // A summary that ran inside the parent (`model` strategy) declares no call, so no
          // row named the leg. It still ran, so it gets the node it lacked, with no calls of
          // its own and the verdict on it: `total` gains the step the run really took and
          // `at` stops here, the steps after a failure staying counted and unreached.
          nodes.splice(nodes.length - 1, 0, {
            key: `flow:${middle.length}:summarize:1`,
            kind: 'summarize',
            ordinal: 1,
            state: 'failed',
            members: [],
            rejected,
          })
        } else {
          // The last visit is the one the verdict closed: marking every draft's node would
          // put the reader's place back on the first draft, which is not where the run stopped.
          nodes[last] = { ...nodes[last], state: 'failed', rejected }
        }
      }
      const total = nodes.length
      const open = [...run.members]
        .filter((member) => member.outcome === undefined)
        .sort((left, right) => left.seq - right.seq)[0]
      let at = total
      if (open !== undefined) {
        // The open row is the reader's place, wherever it hangs: on the leg itself, or in
        // one of the task cells under it. The number this yields is unchanged either way.
        const owner = nodes.findIndex((node) => node.members.some((member) => member.seq === open.seq)
          || (node.subs !== undefined && node.subs.some((sub) => sub.members.some((member) => member.seq === open.seq))))
        at = owner === -1 ? total : owner + 1
      } else if (ended) {
        const broken = nodes.findIndex((node) => node.state === 'failed' || node.state === 'blocked')
        at = broken === -1 ? total : broken + 1
      }
      // Nothing declared and nothing ended: the start is where this run is, not the end it
      // has not reached.
      if (middle.length === 0 && !ended) at = 1
      const shipped = run.summaryFinalDraft === undefined ? undefined : progressShippedRow(run.members, run.summaryFinalDraft)
      return {
        state,
        nodes,
        at,
        total,
        remaining: total - at,
        ...run.summaryFinalDraft === undefined || shipped === undefined
          ? {}
          : { final: { draft: run.summaryFinalDraft, seq: shipped.seq } },
      }
    }

    /** The width the panel starts from before it has measured its own column. */
    const PANEL_DEFAULT_WIDTH = 720

    /**
     * The gap between two columns, and between two cards stacked inside one column.
     *
     * The column gap is also where every wire turns: its centre is the one x a fork's or a
     * join's vertical run may occupy, which is what draws the bar over the branches. Every
     * wire changes column by exactly one gap, so no vertical has to cross a card.
     */
    const PANEL_COLUMN_GAP = 48
    const PANEL_SIBLING_GAP = 14
    /** Below this the graph is one column, whatever the labels measure. */
    const PANEL_STACK_WIDTH = 720

    // WHY no JS breakpoint for the opened list any more: both widths share the sheet under
    // the figure, so there is nothing left to pick by width. The stylesheet keeps its own
    // 720 copy for wrapping cards; the list no longer reads it. `matchMedia` is not read
    // anywhere on this page now.

    // A phone's siblings sit closer than two layers do (26 / 30), so one leg's branches read
    // as one branch.

    /**
     * The band under the figure a wire takes when it has to skip a column.
     *
     * A vertical run may only stand in a column gap, and a skipped column offers none — so an
     * edge that jumps a level (a task with nothing recorded under it, say) goes under the
     * whole figure instead of through the cards it passes.
     */
    const PANEL_BYPASS = 10

    /** The width band and the one-row height of each shape the mermaid text can draw. */
    const PANEL_BOX = {
      stadium: { min: 88, max: 120, h: 32 },
      round: { min: 160, max: 240, h: 56 },
      rect: { min: 110, max: 190, h: 30 },
    }

    /**
     * A card that carries a second row is taller than its shape alone says.
     *
     * The second row is one of two things: the three-step bar a task carries (or 验收's three
     * frames), or a capsule's own badge. Either way the height has to be known before the page
     * measured anything, because the wires land on the boxes the defaults stand in for.
     */
    const PANEL_LIGHT_HEIGHT = 56
    const PANEL_BADGE_ROW_HEIGHT = 48

    /**
     * The seven levels the fork is drawn in, left to right: 起点 → 规划 → 任务 → 子任务 →
     * 汇合 → 验收 → 终点.
     *
     * A level is a column of the picture and a step number in the one sentence above it: the
     * headline's `at` is the level the reader stands on, which is why `total` is a constant
     * rather than a count of the calls somebody recorded (contract §26).
     */
    const PANEL_LEVELS = 7

    /**
     * The three steps a task card's little bar walks, in the operator's order.
     *
     * The bar is the task's own work — 执行, 检查, 复核 — and nothing else: 规划, 验收 and 汇总
     * happen once around the tasks and have boxes of their own, so a finished task never
     * leaves a dim step behind it (the operator's 2026-11-29 brief).
     */
    const PANEL_STEP_KEYS = ['execute', 'check', 'review']

    /** The three acceptance frames the acceptance card carries, in reading order. */
    const PANEL_CHECK_KEYS = ['ledger', 'isolated', 'human']

    /**
     * The words that light the two screens no leg word says.
     *
     * 账面验 folds the check leg and the review leg (both read off the leg table) together with
     * any row a run reports as reconciliation; 真机验 and 用户视角验 are reported in the run's
     * own words, on a label or a phase, so those two need a list of their own. A Latin word
     * matches at a word boundary, because the runs write `soak` and `reconciliation` beside the
     * Chinese words; a CJK word matches anywhere, the boundary rule `progressPhaseCarriesToken`
     * already applies.
     */
    const PANEL_CHECK_SCREENS = {
      isolated: ['真机', '隔离', 'soak', 'isolated'],
      human: ['人验', '人工', 'human'],
      ledger: ['对账', '核对', 'reconcil'],
    }

    /** Whether one recorded string carries one of these words. */
    function panelScreenCarries(text, tokens) {
      const haystack = typeof text === 'string' ? text.toLowerCase() : ''
      if (haystack === '') return false
      for (const token of tokens) {
        const needle = token.toLowerCase()
        if (!/[a-z0-9]/i.test(needle)) {
          if (haystack.indexOf(needle) !== -1) return true
          continue
        }
        let from = 0
        for (;;) {
          const at = haystack.indexOf(needle, from)
          if (at === -1) break
          if (!progressWordChar(at === 0 ? '' : haystack.slice(at - 1, at))) return true
          from = at + 1
        }
      }
      return false
    }

    /** The word one call speaks as: its leg's word, or its own label when it names no leg. */
    function panelRowWord(row, say) {
      const leg = progressFlowLegOf(row.label)
      if (leg === undefined) return typeof row.label === 'string' ? row.label : ''
      return say(PROGRESS_FLOW_WORD_KEY[leg])
    }

    /**
     * The lowest `seq` a foreign child's row carries.
     *
     * Mirror of `EXTERNAL_SEQ_BASE` in `src/external.ts`, which the host cannot share with this
     * file (it serves this bundle verbatim): that layer numbers a translated child's row far
     * above the engine's own range, so the number itself marks the row.
     * `test/progress-panel.spec.ts` pins this value against `EXTERNAL_SEQ_BASE`.
     */
    const PROGRESS_EXTERNAL_SEQ_BASE = 1_000_000

    /**
     * Whether one row is a foreign child's call rather than a stage of this run.
     *
     * `src/external.ts` translates another entrance's child (the `subagent` tool, an agent
     * team, a skill's headless run) into this plugin's rows: the row is drawn on this page,
     * but it is not a step the run walked. It may sit in the box its arrival points at, yet it
     * may not colour that box, take the reader's place, or raise a stuck line — a foreign
     * child's failure must not redden a task it merely ran beside (2026-11-29 真机样本).
     * The engine numbers its own calls from 1 inside a run, so no engine row reaches the base.
     * @param row - one row of the picture.
     * @returns true for a foreign child's row.
     */
    function progressRowIsForeign(row) {
      return typeof row.seq === 'number' && row.seq >= PROGRESS_EXTERNAL_SEQ_BASE
    }

    /**
     * The prefix of the standalone run `src/external.ts` opens for a foreign child.
     *
     * Mirror of `EXTERNAL_RUN_PREFIX` in `src/external.ts`, which the host cannot share with
     * this file (it serves this bundle verbatim). A conversation that never ran the workflow
     * has no engine run at all: the only run the page can fold is one this bridge opened, and
     * its id is the one fact that says so. `test/duty-roster.spec.ts` pins the value against
     * the module's own constant.
     */
    const PROGRESS_EXTERNAL_RUN_PREFIX = 'external:'

    /**
     * Whether one run is the standalone run the foreign-child bridge opened.
     *
     * A session with no workflow run holds only foreign children. The page used to draw the
     * plugin's own skeleton over such a run — 起点/规划/汇总/验收/终点, a step sentence, the
     * acceptance frames and a 未通过 verdict — none of which any workflow ever reported
     * (2026-11-29, session 22444718). The id is the honest witness: only the bridge writes an
     * `external:` run, and it writes one exactly when there was no engine run to join.
     * @param run - one folded run.
     * @returns true for a run that holds nothing but foreign children.
     */
    function progressRunIsDutyRoster(run) {
      return run !== undefined && run !== null
        && typeof run.runId === 'string'
        && run.runId.indexOf(PROGRESS_EXTERNAL_RUN_PREFIX) === 0
    }

    /** The three words a duty row may say: 在干 / 干完 / 没过. */
    const PROGRESS_DUTY_STATE_KEY = {
      doing: 'progress.roster.doing',
      done: 'progress.roster.done',
      failed: 'progress.roster.failed',
    }

    /**
     * One foreign child's state, in the roster's three words.
     *
     * A row is settled by its own outcome and nothing else: an open row is 在干, a completed
     * one 干完, and every other ending — failed, cancelled, blocked — is 没过. The roster does
     * not keep the panel's five words because it is not a workflow: there is no acceptance to
     * pass, so there is no 未通过 verdict to print.
     * @param member - one row of a foreign run.
     * @returns `doing`, `done` or `failed`.
     */
    function progressDutyState(member) {
      if (member.outcome === undefined) return 'doing'
      return member.outcome === 'completed' ? 'done' : 'failed'
    }

    /**
     * The duty roster: one row per foreign child, across every standalone run.
     *
     * The page shows one run at a time, but a session with no workflow can hold several
     * foreign runs — the bridge opens one per child — and a roster that showed only the newest
     * would hide the colleagues who already finished. Rows are ordered by the moment each
     * child started, which is the order a shift reads in.
     * @param runs - every folded run of the conversation.
     * @returns one row per foreign child, oldest first.
     */
    function progressDutyRoster(runs) {
      const rows = []
      for (const run of runs) {
        if (!progressRunIsDutyRoster(run)) continue
        for (const member of run.members) {
          rows.push({
            id: run.runId + ':' + member.seq,
            seq: member.seq,
            label: typeof member.label === 'string' && member.label.trim() !== '' ? member.label : '',
            title: typeof member.title === 'string' && member.title.trim() !== '' ? member.title : '',
            childId: typeof member.childId === 'string' ? member.childId : '',
            startedAt: Number.isFinite(member.startedAt) ? member.startedAt : undefined,
            images: Array.isArray(member.images) ? member.images : [],
            state: progressDutyState(member),
          })
        }
      }
      return rows.sort((left, right) => (left.startedAt ?? 0) - (right.startedAt ?? 0) || left.seq - right.seq)
    }

    /**
     * One row's recorded position: when it arrived.
     *
     * `seq` is the settlement key, never a position. A foreign child's row is written with a
     * `seq` above the engine's own range (`EXTERNAL_SEQ_BASE` in `src/external.ts`) so the two
     * writers cannot collide, and reading that number as an order would drop the row after
     * every call of the run. The fold stamps each member's arrival index as `order`; a
     * hand-built row without one falls back to its `seq`, which is monotone for a real stream.
     * @param row - one row of the picture.
     * @returns the position the row arrived at.
     */
    function panelRecordedPosition(row) {
      return Number.isFinite(row.order) ? row.order : row.seq
    }

    /** Recorded order: when each call arrived, which is the one order every box reads. */
    function panelRecordedOrder(left, right) {
      return panelRecordedPosition(left) - panelRecordedPosition(right) || left.seq - right.seq
    }

    /**
     * How long one level really took, or `undefined` when the stream cannot say.
     *
     * `max(endedAt) - min(startedAt)` over the level's own rows, and only for a level whose
     * every box settled: a column still being walked has no duration yet, and measuring only
     * the part that settled would make the estimate short in exactly the case a reader wants
     * it. A level that drew no row has nothing to measure.
     * @param nodes - the picture's nodes.
     * @param level - the column to measure.
     * @returns the span in ms, or `undefined`.
     */
    function progressPanelSpan(nodes, level) {
      const inLevel = nodes.filter((node) => node.level === level)
      if (inLevel.length === 0) return undefined
      const rows = []
      for (const node of inLevel) {
        if (node.state !== 'done') return undefined
        for (const row of node.calls) rows.push(row)
      }
      if (rows.length === 0) return undefined
      let first = Infinity
      let last = -Infinity
      for (const row of rows) {
        if (!Number.isFinite(row.startedAt) || !Number.isFinite(row.endedAt)) return undefined
        first = Math.min(first, row.startedAt)
        last = Math.max(last, row.endedAt)
      }
      return last - first
    }

    /** Round a duration to the precision the page prints it at. */
    function progressPanelRounded(ms) {
      // Seconds under a minute: 10 s there is a fifth of the number and reads as a made-up
      // precision, so that band rounds to 5 s instead.
      const seconds = ms / 1000
      const step = seconds < 60 ? 5 : 10
      return Math.round(seconds / step) * step * 1000
    }

    /**
     * The remaining time, from the levels that were actually measured.
     *
     * The mean of the measured level spans times the levels still ahead. No measured level,
     * or nothing left to walk, means no estimate at all: the page says nothing rather than
     * inventing a number, and the visible sentence never says how the number was obtained —
     * only its tooltip does.
     * Why the tooltip says "levels": `basis` counts measured level spans (one per finished
     * column), not finished calls or tasks, so the copy must name the unit the number rests on.
     * @param nodes - the picture's nodes.
     * @param remaining - how many levels are still ahead of the reader.
     * @returns `{ ms, basis }`, or `undefined` when nothing was measured.
     */
    function progressPanelEta(nodes, remaining) {
      if (!(remaining > 0)) return undefined
      const spans = []
      for (let level = 0; level < PANEL_LEVELS; level += 1) {
        const span = progressPanelSpan(nodes, level)
        if (span !== undefined) spans.push(span)
      }
      if (spans.length === 0) return undefined
      const mean = spans.reduce((sum, span) => sum + span, 0) / spans.length
      const ms = progressPanelRounded(mean * remaining)
      // The rounding step is 5s below a minute, so anything faster than 2.5s per level lands
      // on 0 — and the page then printed "about 0s left" above work that was still running.
      // No estimate is the documented answer when there is no number to give.
      if (!(ms > 0)) return undefined
      return { ms, basis: spans.length }
    }

    /** A duration in one of three shapes: seconds, minutes, hours. */
    function progressPanelDuration(ms, t) {
      const seconds = Math.max(0, Math.round(ms / 1000))
      if (seconds < 60) return t('progress.panel.durationSec', { s: seconds })
      if (seconds < 3600) return t('progress.panel.durationMin', { m: Math.floor(seconds / 60), s: seconds % 60 })
      return t('progress.panel.durationHour', { h: Math.floor(seconds / 3600), m: Math.floor((seconds % 3600) / 60) })
    }

    /**
     * Which try a failed row was, when its label no longer says.
     *
     * `naming.ts` writes the attempt into the label of a *visit* retry (`执行（尝试 2）`), but
     * a retry inside one task keeps the bare role word, so both rows read 1 there. Its place
     * among the rows of the same unit is the honest number in that case: the engine's own
     * order is the count of tries.
     */
    function progressPanelAttempt(members, member) {
      const text = typeof member.label === 'string' ? member.label.trim() : ''
      if (/[（(][^（()）]*?\d+[^（()）]*[)）]$/u.test(text)) return progressAttemptNumber(text)
      const unit = progressAttemptUnit(member)
      let place = 0
      for (const other of [...members].sort((left, right) => left.order - right.order)) {
        if (progressAttemptUnit(other) !== unit) continue
        place += 1
        if (other.seq === member.seq) return place
      }
      return 1
    }

    /**
     * Why the run stopped moving, if it did.
     *
     * A cancelled run is not stuck — the chip already says cancelled — so it yields nothing.
     * Otherwise the first box, in the picture's own order, whose calls still carry an
     * unrecovered failure is where the reader is held; a task card is examined with its own
     * rows and is the more specific answer when it has one. Only when nothing failed does a
     * `blocked` box (a run that ended over a row it never settled) count, and only after that
     * the summary verdict of a gate that turned every draft back.
     * @param run - folded run facts.
     * @param steps - the boxes that hold a whole unit's rows, each with its step number.
     * @returns the stuck verdict, or `undefined` when nothing is stuck.
     */
    function progressPanelStuck(run, steps) {
      if (run.stopReason === 'cancelled') return undefined
      for (const step of steps) {
        // Only this run's own stage calls can hold it: a foreign child's failure is drawn on
        // its row but never accuses the box it landed in.
        const own = step.node.calls.filter((row) => !progressRowIsForeign(row))
        const recovered = progressRecoveredFailures(own)
        const failed = own.find((member) => member.outcome === 'failed' && !recovered.has(member.seq))
        if (failed === undefined) continue
        return {
          nodeId: step.node.id,
          at: step.at,
          kind: 'failed',
          role: progressStoryRole(failed),
          attempt: progressPanelAttempt(step.node.calls, failed),
        }
      }
      for (const step of steps) {
        if (step.node.state !== 'blocked') continue
        return { nodeId: step.node.id, at: step.at, kind: 'blocked' }
      }
      const rejected = steps.find((step) => step.node.rejected !== undefined)
      if (rejected === undefined) return undefined
      return { nodeId: rejected.node.id, at: rejected.at, kind: 'rejected', drafts: rejected.node.rejected.drafts }
    }

    /**
     * The rows the picture owns, in recorded order, with the guardian's own call taken out.
     *
     * The guardian's call is not a leg of the work — it has a panel of its own — and every
     * other row lands in exactly one box's calls, so no declared call can vanish from the
     * figure (contract §26).
     */
    function panelRows(run) {
      const rows = []
      for (const row of run.members) {
        if (progressIsGuardianCard(typeof row.label === 'string' ? row.label : '')) continue
        rows.push(row)
      }
      return rows.sort(panelRecordedOrder)
    }

    /** The one id a task card is drawn with: its plan number, or the one group with none. */
    function panelTaskId(number) {
      return number === undefined ? 'u1' : `t${number}`
    }

    /**
     * The cards a declared plan names, in the order it declared them.
     *
     * A plan task is named the way the recorder names it: the phase the engine announced
     * (`任务 2 · 建表`). Its number comes off that name through the same reader the work rows
     * use (`progressTaskNumber`), so a card and the rows that serve it cannot disagree about
     * which task they are. A string entry *is* the name, an entry may also spell `number` and
     * `title`, and an entry that names nothing declares no card.
     * @param plan - the run's declared plan, when the stream carried one.
     * @returns one `{ number, phase }` per declared card, in declared order.
     */
    function panelPlanCards(plan) {
      if (!Array.isArray(plan)) return []
      const cards = []
      for (const entry of plan) {
        const phase = typeof entry === 'string'
          ? entry
          : entry === null || typeof entry !== 'object'
            ? ''
            : typeof entry.phase === 'string'
              ? entry.phase
              : typeof entry.title === 'string' ? entry.title : ''
        const spelled = entry !== null && typeof entry === 'object' && typeof entry.number === 'number' && Number.isFinite(entry.number)
          ? Math.trunc(entry.number)
          : undefined
        const number = spelled === undefined ? progressTaskNumber(phase) : spelled
        if (number === undefined && phase === '') continue
        cards.push({ number, phase: phase === '' ? undefined : phase })
      }
      return cards
    }

    /**
     * Which box every row belongs to.
     *
     * A row that names a leg belongs to that leg: `执行` / `检查` / `复核` rows are the work
     * and hang under a plan task, `规划` rows are the plan, `汇总` rows are the summary. A row
     * that names no leg keeps its place instead of vanishing — before the first work row it is
     * part of the plan, after the last one it is part of the summary, and between two work
     * rows it belongs to the task of the row in front of it, which is the box the run had
     * reached when it declared the call (the rule `deriveProgressFlow` already applies).
     *
     * Work rows group by the plan task their **phase** names — one group per number, then at
     * most one group for the work that names no number at all. The phase is the grouping fact
     * and never a leg. When the stream declared a plan, the plan is the list of cards: one per
     * declared task, in plan order, and a task the run has not reached yet is a card with no
     * row in it. Work the plan did not name still gets a card of its own, so a declared call
     * never falls out of the picture (contract §26). A run with no plan keeps the work's own
     * groups, which is the same shape it drew before a plan existed.
     * @param rows - the picture's rows, in recorded order.
     * @param declaredPlan - the run's declared plan tasks, when the stream carried one.
     * @returns `{ plan, sum, tasks, planned }`, with `tasks` in drawing order.
     */
    function panelBoxRows(rows, declaredPlan) {
      const work = []
      const plan = []
      const sum = []
      for (const row of rows) {
        const leg = progressFlowLegOf(row.label)
        if (leg === 'execute' || leg === 'check' || leg === 'review') work.push(row)
        else if (leg === 'plan') plan.push(row)
        else if (leg === 'summarize') sum.push(row)
      }
      // The first summary row's place, for the one branch where no work row exists.
      const firstSum = sum.length === 0 ? undefined : panelRecordedPosition(sum[0])
      // The unlabelled rows behind one work row ride in its task. Placement reads recorded
      // **positions**, never `seq`: a foreign child's `seq` sits above the engine's own range,
      // so comparing seqs would drop its row after every call the run made.
      const positionOf = new Map()
      for (let index = 0; index < rows.length; index += 1) positionOf.set(rows[index].seq, index)
      const workAt = work.map((row) => positionOf.get(row.seq))
      const loose = new Map()
      for (let index = 0; index < rows.length; index += 1) {
        const row = rows[index]
        if (progressFlowLegOf(row.label) !== undefined) continue
        let ahead
        let behind
        for (let step = 0; step < work.length; step += 1) {
          if (workAt[step] < index) ahead = work[step]
          else { behind = work[step]; break }
        }
        if (ahead !== undefined && behind !== undefined) {
          const riding = loose.get(ahead.seq)
          if (riding === undefined) loose.set(ahead.seq, [row])
          else riding.push(row)
          continue
        }
        if (behind !== undefined) { plan.push(row); continue }
        if (ahead !== undefined) { sum.push(row); continue }
        // No work row at all: the summary is the only box that can come after anything.
        if (firstSum === undefined || index < firstSum) plan.push(row)
        else sum.push(row)
      }
      const numbered = new Map()
      const unnumbered = []
      for (const row of work) {
        const riding = loose.get(row.seq) === undefined ? [] : loose.get(row.seq)
        const number = progressTaskNumber(row.phase)
        if (number === undefined) { unnumbered.push(row, ...riding); continue }
        const group = numbered.get(number)
        if (group === undefined) numbered.set(number, [row, ...riding])
        else group.push(row, ...riding)
      }
      const declared = panelPlanCards(declaredPlan)
      const cards = []
      const byId = new Map()
      const cardOf = (number, phase) => {
        const id = panelTaskId(number)
        const existing = byId.get(id)
        if (existing !== undefined) return existing
        const card = { id, number, rows: [], ...phase === undefined ? {} : { phase } }
        byId.set(id, card)
        cards.push(card)
        return card
      }
      // The plan is the list of cards: one per declared task, in plan order, reached or not.
      for (const card of declared) cardOf(card.number, card.phase)
      // Work the plan did not name still gets a card, so no declared call is dropped.
      for (const number of [...numbered.keys()].sort((left, right) => left - right)) cardOf(number, undefined)
      for (const [number, own] of numbered) byId.get(panelTaskId(number)).rows.push(...own)
      if (unnumbered.length > 0) cardOf(undefined, undefined).rows.push(...unnumbered)
      const tasks = cards.map((card) => ({
        id: card.id,
        number: card.number,
        rows: card.rows.sort(panelRecordedOrder),
        ...card.phase === undefined ? {} : { phase: card.phase },
      }))
      return { plan: plan.sort(panelRecordedOrder), sum: sum.sort(panelRecordedOrder), tasks, planned: declared.length > 0 }
    }

    /**
     * One task card's own name: the phase the recorder wrote, verbatim.
     *
     * A plan task's title is its own name, so nothing here shortens, translates or re-words
     * it; a group that carries no phase at all falls back to the leg word of its first call.
     */
    function panelTaskLabel(rows, say) {
      for (const row of rows) {
        if (typeof row.phase === 'string' && row.phase.trim() !== '') return row.phase
      }
      return panelRowWord(rows[0], say)
    }

    /**
     * The three steps of one task card's little bar.
     *
     * Each step is folded from the card's own rows by **label only** — a phase never binds a
     * leg — and only the legs the task really walked are counted, so the bar describes the work
     * the card stands for rather than the run around it:
     *
     * - a step with rows keeps that leg's folded state (`done` / `doing` / `failed` …);
     * - a step with no rows yet shows `pending` **while the task can still walk it**, so a card
     *   still in flight shows the path ahead;
     * - once the task settled, a step it never walked is dropped. A task that ended without a
     *   复核 did not leave a hole in its own bar: a finished card reads full, which is the
     *   reading the operator asked for (2026-11-29).
     * @param rows - the task's own calls.
     * @param state - the card's own state, `progressNodeState(rows, ended)`.
     * @param ended - whether the run stopped.
     * @returns the steps the card's bar draws, in the operator's order.
     */
    function panelSteps(rows, state, ended, cancelled) {
      const moving = state === 'pending' || state === 'doing'
      const steps = []
      for (const key of PANEL_STEP_KEYS) {
        const own = rows.filter((row) => progressFlowLegOf(row.label) === key)
        if (own.length === 0) {
          if (moving) steps.push({ key, state: 'pending' })
          continue
        }
        steps.push({ key, state: progressNodeState(own, ended, cancelled) })
      }
      return steps
    }

    /**
     * One light of the three acceptance frames, folded over the rows that report it.
     *
     * Only a recorded row lights a light: the page never ticks a verification the stream did
     * not report, so a screen nobody ran stays dark rather than being assumed passed. The
     * order is the contract's — nothing declared is dark, anything still open is `doing`, a
     * set that settled with no failure still current is `done`, and one such failure is
     * `failed`.
     * @param rows - the rows that report this screen.
     * @returns one of the page's five state words.
     */
    function panelCheckState(rows) {
      if (rows.length === 0) return 'pending'
      if (rows.some((row) => row.outcome === undefined)) return 'doing'
      const recovered = progressRecoveredFailures(rows)
      if (rows.some((row) => row.outcome === 'failed' && !recovered.has(row.seq))) return 'failed'
      return 'done'
    }

    /**
     * The three acceptance frames, read off the run's own rows and nothing else.
     *
     * 账面验（齐不齐）folds the two legs that prove every line is present — the check leg and
     * the review leg — together with any row a run reports as reconciliation. 真机验（装机跑
     * 一遍）is the isolated real-machine screen and 用户视角验（认不认得）the human one; both
     * are reported in the run's own words, on a label or a phase, and carry no leg of their own.
     * @param rows - the picture's rows.
     * @returns the three frames, in reading order (账面 → 真机 → 用户视角).
     */
    function panelChecks(rows) {
      const carrying = (tokens) => rows.filter((row) => panelScreenCarries(row.label, tokens) || panelScreenCarries(row.phase, tokens))
      const reported = {
        ledger: [
          ...rows.filter((row) => progressFlowLegOf(row.label) === 'check'),
          ...rows.filter((row) => progressFlowLegOf(row.label) === 'review'),
          ...carrying(PANEL_CHECK_SCREENS.ledger),
        ],
        isolated: carrying(PANEL_CHECK_SCREENS.isolated),
        human: carrying(PANEL_CHECK_SCREENS.human),
      }
      return PANEL_CHECK_KEYS.map((key) => ({ key, state: panelCheckState(reported[key]) }))
    }

    /**
     * The panel's one model: a left-to-right fork from the start to the end.
     *
     * Seven levels, one per column of the picture — the start, the plan, one card per plan
     * task, one branch per call a task made, the summary, the acceptance and the end — and
     * every box and every wire derived from the run's own recorded rows. Nothing is remembered
     * from an earlier render, so a replanned run draws the tasks it really walked and the
     * picture changes with the events (contract §26).
     *
     * When the run facts carry a plan, the plan's cards are the picture's tasks and the branch
     * column stays empty: 执行/检查/复核 are the card's own little bar instead of hanging
     * under it as nodes of their own.
     *
     * Labels are resolved here, through the reader's own dictionary, because the mermaid text
     * is the structural source of truth and has to carry the words a reader would see.
     * @param run - folded run facts.
     * @param t - translator for the leg words; a task's own title is printed verbatim.
     * @returns the panel model, with `mermaid` filled in from the model it was built from.
     */
    function derivePanelGraph(run, t) {
      const say = typeof t === 'function' ? t : translator(FALLBACK_LOCALE)
      const ended = run.stopReason !== undefined
      const state = !ended
        ? (run.members.length === 0 ? 'waiting' : 'running')
        : run.stopReason === 'completed' ? 'done' : run.stopReason === 'cancelled' ? 'cancelled' : 'failed'
      // The two ends report the run's own fact. While it is still moving they are a place it
      // has not reached, which is what `pending` says.
      const endState = !ended
        ? 'pending'
        : run.stopReason === 'completed' ? 'done' : run.stopReason === 'cancelled' ? 'cancelled' : 'failed'
      const cancelled = run.stopReason === 'cancelled'
      const rows = panelRows(run)
      const boxes = panelBoxRows(rows, run.plan)
      // A shipped draft wins over a rejected claim: the recorder never writes both, a
      // hand-written stream could, and the page must not deny a draft the run really shipped.
      const rejected = run.summaryFinalDraft === undefined ? run.summaryRejected : undefined
      // A box's colour is decided by this run's own calls. A foreign child's row may be drawn
      // in the box its arrival points at, but it never colours it: 汇总 once read red because
      // four `外部子代理` rows sat in it carrying a failure no stage of this run had earned.
      const planOwn = boxes.plan.filter((row) => !progressRowIsForeign(row))
      const planState = planOwn.length > 0
        ? progressNodeState(planOwn, ended, cancelled)
        // The task cards are the recorded evidence that a plan ran, so a plan with no call of
        // its own is not "unreached" once there is work under it.
        : boxes.tasks.length > 0 ? 'done' : 'pending'
      const sumOwn = boxes.sum.filter((row) => !progressRowIsForeign(row))
      const sumState = rejected !== undefined
        ? 'failed'
        : sumOwn.length > 0
          ? progressNodeState(sumOwn, ended)
          : ended ? endState : 'pending'
      const checks = panelChecks(rows)
      // 真机不过不发版: a broken 真机验 holds the acceptance black whatever the run's own end
      // said, because the real-machine install-and-run is the frame a release must not skip.
      const failedFrame = checks.some((check) => check.state === 'failed')
      const openFrame = checks.some((check) => check.state !== 'done')
      // A completed run is not an accepted release while any of the three declared
      // acceptance frames is pending or still running. A failed frame wins immediately.
      const acceptState = failedFrame
        ? 'failed'
        : endState === 'done' && openFrame
          ? checks.some((check) => check.state === 'doing') ? 'doing' : 'pending'
          : endState
      const tasks = boxes.tasks.map((task) => {
        // The card's own stage calls decide it; a foreign row riding it does not.
        const state = progressNodeState(task.rows.filter((row) => !progressRowIsForeign(row)), ended, cancelled)
        return {
          id: task.id,
          kind: 'task',
          level: 2,
          // A card the plan declared carries the plan's own name even when no row reached it;
          // otherwise the phase the recorder wrote on the work is the card's name.
          label: task.phase === undefined ? panelTaskLabel(task.rows, say) : task.phase,
          state,
          current: false,
          calls: task.rows,
          // A card with no call still has something to say once a plan declared it: its bar
          // says which steps are still ahead, so the plan can open it.
          openable: task.rows.length > 0,
          steps: panelSteps(task.rows, state, ended, cancelled),
        }
      })
      // One branch per call a task made, in the task's own order: the k-th call of one leg is
      // the k-th attempt at it, which is what the branch prints past the first.
      //
      // With a plan the card is the whole of what its task did: 执行/检查/复核 are the card's
      // little bar and no level-3 node is drawn, so the column stays empty (the level is still
      // one of `PANEL_LEVELS`) and every card reaches the summary on one join.
      const subs = []
      if (!boxes.planned) {
        for (const task of boxes.tasks) {
          const seen = new Map()
          for (const row of task.rows) {
            const leg = progressFlowLegOf(row.label)
            const attempt = (seen.has(leg) ? seen.get(leg) : 0) + 1
            seen.set(leg, attempt)
            const word = panelRowWord(row, say)
            subs.push({
              id: `${task.id}_s${row.seq}`,
              kind: 'sub',
              level: 3,
              label: attempt > 1 ? `${word} · ${say('progress.flow.attempt', { n: attempt })}` : word,
              state: progressRowState(row, ended),
              current: false,
              calls: [row],
              openable: true,
              subtask: {
                taskId: task.id,
                ...task.number === undefined ? {} : { taskNumber: task.number },
                seq: row.seq,
                leg,
                attempt,
              },
            })
          }
        }
      }
      const nodes = [
        { id: 'start', kind: 'start', level: 0, label: say('progress.flow.start'), state: 'done', current: false, calls: [], openable: false },
        // The plan opens whenever there is something to show: its own calls, and — once a plan
        // declared tasks — every task card's progress, which is what the operator asked the
        // 规划 capsule to answer (2026-11-29).
        { id: 'plan', kind: 'plan', level: 1, label: say('progress.flow.plan'), state: planState, current: false, calls: boxes.plan, openable: boxes.plan.length > 0 || tasks.length > 0 },
        ...tasks,
        ...subs,
        {
          id: 'sum',
          kind: 'summarize',
          level: 4,
          label: say('progress.flow.summarize'),
          state: sumState,
          current: false,
          calls: boxes.sum,
          // A summary with nothing to declare still has something to say when the gate turned
          // every draft back: the verdict rides in the same opened list.
          openable: boxes.sum.length > 0 || rejected !== undefined,
          ...rejected === undefined ? {} : { rejected },
        },
        { id: 'accept', kind: 'accept', level: 5, label: say('progress.flow.accept'), state: acceptState, current: false, calls: [], openable: false, checks },
        { id: 'end', kind: 'end', level: 6, label: say('progress.flow.end'), state: endState, current: false, calls: [], openable: false },
      ]
      // The rows one box owns, by `seq`. A branch is written after its task, so the branch is
      // the answer for a row both of them carry: it is one call and says exactly which one is
      // open where the card could only say "somewhere in here".
      const owners = new Map()
      for (const node of nodes) {
        for (const row of node.calls) owners.set(row.seq, node)
      }
      // The reader's place is a call the run is waiting on. A foreign child's row is not a
      // stage of this run, so it cannot drag the reader into the box it merely landed in; when
      // nothing else is open, it still stands in as the last resort.
      const openLeg = rows.find((row) => row.outcome === undefined && !progressRowIsForeign(row))
      const open = openLeg === undefined ? rows.find((row) => row.outcome === undefined) : openLeg
      let place = open === undefined ? undefined : owners.get(open.seq)
      if (place === undefined && ended) {
        place = nodes.find((node) => node.state === 'failed' || node.state === 'blocked')
      }
      // Nothing declared and nothing ended: the start is where this run is, not the end it has
      // not reached. A run between two calls stands at the end it has not reached either.
      if (place === undefined) place = rows.length === 0 ? nodes[0] : nodes[nodes.length - 1]
      for (const node of nodes) node.current = node.id === place.id
      const edges = [{ from: 'start', to: 'plan', kind: 'chain' }]
      // A run with no task card has nothing between the plan and the summary, and the two
      // places still have to be one picture: a waiting run must not draw as two halves that
      // float apart. With a task card present the fork owns that gap and this edge is not
      // emitted, so the rule "no other edges" still holds.
      if (tasks.length === 0) edges.push({ from: 'plan', to: 'sum', kind: 'chain' })
      for (const task of tasks) edges.push({ from: 'plan', to: task.id, kind: 'fork' })
      for (const task of tasks) {
        const branches = subs.filter((sub) => sub.subtask.taskId === task.id)
        // A task that recorded no call still reaches the summary: its card is the whole of
        // what it walked, and a fork with no branch under it would end in mid-air. With a plan
        // no branch exists at all, so every card takes this one join and nothing else.
        if (branches.length === 0) edges.push({ from: task.id, to: 'sum', kind: 'join' })
        for (const branch of branches) {
          edges.push({ from: task.id, to: branch.id, kind: 'branch' })
          edges.push({ from: branch.id, to: 'sum', kind: 'join' })
        }
      }
      edges.push({ from: 'sum', to: 'accept', kind: 'chain' }, { from: 'accept', to: 'end', kind: 'chain' })
      const at = place.level + 1
      const total = PANEL_LEVELS
      const remaining = total - at
      // The stuck verdict is computed before the estimate now, because the estimate depends
      // on it: a run that already stopped, or one held at a failed attempt, cannot have time
      // left. It used to print "about 2m left" directly above "Stuck at step 3".
      const stuckRaw = progressPanelStuck(run, nodes
        .filter((node) => node.kind !== 'sub')
        .map((node) => ({ node, at: node.level + 1 })))
      const stuck = stuckRaw === undefined ? undefined : { ...stuckRaw, at }
      const eta = ended || stuck !== undefined ? undefined : progressPanelEta(nodes, remaining)
      const shipped = run.summaryFinalDraft === undefined ? undefined : progressShippedRow(run.members, run.summaryFinalDraft)
      const graph = {
        state,
        mermaid: '',
        nodes,
        edges,
        checks,
        headline: { at, total, remaining, taskCount: tasks.length, ...eta === undefined ? {} : { eta } },
        at,
        total,
        remaining,
        taskCount: tasks.length,
        // Carried like the plan: the page draws one line for a bypass the record kept.
        ...run.violations === undefined ? {} :{  violations: run.violations },
        // Carried through: the opened call list marks the row the gate shipped, and it has to
        // mark the row the run named rather than a second guess at it.
        ...shipped === undefined ? {} : { final: { draft: run.summaryFinalDraft, seq: shipped.seq } },
      }
      // WHY 顶上句与卡住句同一口径：顶上句的 at 是读者站位（含分支层），卡住句
      // 若只从任务卡读数，同一屏会出现两个步号。失败态仍从整卡读（要看到被替代的重试），
      // 但报数用读者站位那一层的 at；blocked / rejected 直接用分支优先的站位。
      if (stuck !== undefined) graph.stuck = stuck
      // Filled from the model it was built from, so the text and the picture cannot disagree:
      // the page lays out the parsed text, not this object.
      graph.mermaid = panelMermaid(graph)
      return graph
    }

    /**
     * The one id the text may not spell the way the model does.
     *
     * `end` closes a `subgraph` in mermaid, so a definition line that starts with it is not a
     * node a renderer will read. The end node is therefore written `finish` and read back
     * under the model's own id — the model, the DOM hook and every edge keep saying `end`, and
     * the parser knows no special ids at all: it reads whatever the text says.
     */
    const PANEL_MERMAID_ID = { end: 'finish' }

    /** The id one model node is written as, in the text. */
    function panelMermaidIdFor(id) {
      const named = PANEL_MERMAID_ID[id]
      return named === undefined ? id : named
    }

    /** The model's own id for one id the text carries. */
    function panelModelIdFor(id) {
      for (const model of Object.keys(PANEL_MERMAID_ID)) {
        if (PANEL_MERMAID_ID[model] === id) return model
      }
      return id
    }

    /** An id mermaid accepts: letters, digits and underscores, and nothing else. */
    function panelMermaidId(value) {
      return String(value === undefined || value === null ? '' : value).replace(/[^A-Za-z0-9_]/g, '')
    }

    /** A label as one mermaid line: a quote is escaped, and a line break becomes a space. */
    function panelMermaidLabel(value) {
      return String(value === undefined || value === null ? '' : value).replace(/"/g, '#quot;').replace(/\s*\r?\n\s*/g, ' ')
    }

    /**
     * The kinds the text draws as a stadium: the two ends and the three places the run stands
     * between them. A fork point, a gathering point and the gate a reader has to look at are
     * places, and the shape says so before the words are read.
     */
    const PANEL_MERMAID_STADIUM = new Set(['start', 'plan', 'summarize', 'accept', 'end'])

    /** One node definition, in the shape its kind calls for. */
    function panelMermaidNode(node) {
      const id = panelMermaidId(panelMermaidIdFor(node.id))
      const label = panelMermaidLabel(node.label)
      if (PANEL_MERMAID_STADIUM.has(node.kind)) return `${id}(["${label}"])`
      if (node.kind === 'task') return `${id}("${label}")`
      return `${id}["${label}"]`
    }

    /**
     * The graph as mermaid, which is the structural source of truth for the picture.
     *
     * One node per line, then one edge per line, two-space indented: the page parses this
     * text back and lays the parsed graph out, so the figure a reader sees and the text a
     * reader (or a test) can read cannot drift apart. The fork runs left to right, which is
     * the direction the picture reads in.
     *
     * The lights, the checks and the attempt numbers are decoration and stay out of the text:
     * every box and every wire a reader can see is in it, and nothing else is.
     */
    function panelMermaid(graph) {
      const lines = ['flowchart LR']
      for (const node of graph.nodes) lines.push(`  ${panelMermaidNode(node)}`)
      for (const edge of graph.edges) lines.push(`  ${panelMermaidId(panelMermaidIdFor(edge.from))} --> ${panelMermaidId(panelMermaidIdFor(edge.to))}`)
      return lines.join('\n')
    }

    /** The three shapes this page writes, and what each one means. */
    const PANEL_MERMAID_SHAPES = {
      '([': 'stadium',
      '[': 'rect',
      '(': 'round',
    }

    /**
     * Read the mermaid subset `panelMermaid` writes back into a graph.
     *
     * Only that subset: a `flowchart <dir>` header, `%%` comments, blank lines, the three
     * node shapes and `a --> b` edges. Anything else is ignored rather than guessed at, and
     * an edge naming a node nobody declared is dropped — a route to nowhere is not a step.
     * The header's direction is stored but not obeyed: the panel has one drawing, and it runs
     * left to right whatever the text says. A direction the reader cannot see is exactly the
     * kind of drift this file refuses to have — the text `panelMermaid` writes is `LR`.
     * @param text - the mermaid source.
     * @returns the parsed graph, with `direction` defaulting to `LR`.
     */
    function parsePanelMermaid(text) {
      const parsed = { direction: 'LR', nodes: [], edges: [] }
      const source = String(text === undefined || text === null ? '' : text)
      for (const raw of source.split(/\r?\n/)) {
        const line = raw.trim()
        if (line === '' || line.startsWith('%%')) continue
        const header = /^(?:flowchart|graph)\s+([A-Za-z]+)$/i.exec(line)
        if (header !== null) {
          parsed.direction = header[1]
          continue
        }
        const edge = /^([A-Za-z0-9_]+)\s*-->\s*([A-Za-z0-9_]+)$/.exec(line)
        if (edge !== null) {
          parsed.edges.push({ from: edge[1], to: edge[2] })
          continue
        }
        const node = /^([A-Za-z0-9_]+)\s*(\(\[|\[|\()\s*"([\s\S]*)"\s*(\]\)|\]|\))$/.exec(line)
        if (node === null) continue
        parsed.nodes.push({
          id: node[1],
          label: node[3].replace(/#quot;/g, '"'),
          shape: PANEL_MERMAID_SHAPES[node[2]],
        })
      }
      const declared = new Set(parsed.nodes.map((node) => node.id))
      parsed.edges = parsed.edges.filter((edge) => declared.has(edge.from) && declared.has(edge.to))
      return parsed
    }

    /** A width kept inside the band its shape allows. */
    function panelClampWidth(value, band) {
      return Math.max(band.min, Math.min(band.max, Math.round(value)))
    }

    /**
     * The default box of one node, for the render before anything has been measured.
     *
     * The shape says which of the three cards it is — a capsule (起点, 规划, 汇总, 验收, 终点),
     * a task card, or a sub box — and the width grows with the label inside the band that card
     * allows, so a figure drawn on a host without layout still reads as the fork it is.
     */
    function panelDefaultSize(node) {
      const band = PANEL_BOX[node.shape] === undefined ? PANEL_BOX.rect : PANEL_BOX[node.shape]
      const length = typeof node.label === 'string' ? node.label.length : 0
      const base = node.shape === 'stadium' ? 24 : node.shape === 'round' ? 30 : 24
      const per = node.shape === 'stadium' ? 13 : node.shape === 'round' ? 12 : 11
      return { w: panelClampWidth(base + per * length, band), h: band.h }
    }

    /**
     * One node's box: what the page measured, else the default its shape calls for.
     *
     * `floors` names the cards whose second row is a fact about the model rather than about the
     * text — the ring lights, the checks, a capsule's badge — and gives each the height it
     * needs before the page measured anything: that row is part of the card, not a decoration
     * drawn over it, so the wire has to land on the height a reader will see.
     * @param node - one parsed node.
     * @param sizes - measured boxes by node id.
     * @param floors - the least height of each card that carries a second row, by node id.
     * @returns the box, clamped to the band its shape allows.
     */
    function panelNodeSize(node, sizes, floors) {
      const band = PANEL_BOX[node.shape] === undefined ? PANEL_BOX.rect : PANEL_BOX[node.shape]
      const fallback = panelDefaultSize(node)
      const given = sizes === undefined || sizes === null ? undefined : sizes[node.id]
      const known = given !== undefined && Number.isFinite(given.w) && Number.isFinite(given.h) && given.w > 0 && given.h > 0
      const least = floors !== undefined && floors !== null && floors.has(node.id) ? floors.get(node.id) : fallback.h
      return {
        w: panelClampWidth(known ? given.w : fallback.w, band),
        h: Math.max(known ? Math.round(given.h) : fallback.h, least),
      }
    }

    /**
     * Longest-path columns over the parsed graph: one column per step of the fork.
     *
     * Kahn's order is what makes "longest path" a single pass: every edge into a node is
     * settled before that node is visited. An edge that points backwards — it can only be in
     * a graph somebody typed by hand — is ignored instead of walked, so a cycle costs the
     * layout a misplaced card rather than an endless loop. Nodes keep parse order inside a
     * column, so the branches of one fork read from top to bottom in the order they happened.
     *
     * The text may hold two components: a run that has planned and not yet worked gets no
     * edge from the plan to the summary, because nothing connects them yet. A component is
     * placed to the right of the one before it rather than on top of it, so the summary stands
     * after the part of the run that led to it instead of in the start's own column.
     * @param parsed - the parsed graph.
     * @returns the node ids of each column, left to right.
     */
    function panelLayers(parsed) {
      const parsedAt = new Map(parsed.nodes.map((node, index) => [node.id, index]))
      const next = new Map(parsed.nodes.map((node) => [node.id, []]))
      const both = new Map(parsed.nodes.map((node) => [node.id, []]))
      const incoming = new Map(parsed.nodes.map((node) => [node.id, 0]))
      for (const edge of parsed.edges) {
        next.get(edge.from).push(edge.to)
        both.get(edge.from).push(edge.to)
        both.get(edge.to).push(edge.from)
        incoming.set(edge.to, incoming.get(edge.to) + 1)
      }
      const queue = parsed.nodes.filter((node) => incoming.get(node.id) === 0).map((node) => node.id)
      const visited = []
      while (queue.length > 0) {
        const id = queue.shift()
        visited.push(id)
        for (const target of next.get(id)) {
          incoming.set(target, incoming.get(target) - 1)
          if (incoming.get(target) === 0) queue.push(target)
        }
      }
      // A cycle leaves nodes unqueued; they keep their parse order after the rest instead of
      // disappearing from the figure.
      for (const node of parsed.nodes) if (visited.indexOf(node.id) === -1) visited.push(node.id)
      const rank = new Map(visited.map((id, index) => [id, index]))
      const depth = new Map(parsed.nodes.map((node) => [node.id, 0]))
      for (const id of visited) {
        for (const target of next.get(id)) {
          if (rank.get(target) <= rank.get(id)) continue
          depth.set(target, Math.max(depth.get(target), depth.get(id) + 1))
        }
      }
      const seen = new Set()
      let floor = 0
      for (const node of parsed.nodes) {
        if (seen.has(node.id)) continue
        const component = []
        const stack = [node.id]
        seen.add(node.id)
        while (stack.length > 0) {
          const id = stack.pop()
          component.push(id)
          for (const other of both.get(id)) {
            if (seen.has(other)) continue
            seen.add(other)
            stack.push(other)
          }
        }
        let first = Infinity
        let last = -Infinity
        for (const id of component) {
          first = Math.min(first, depth.get(id))
          last = Math.max(last, depth.get(id))
        }
        const shift = floor - first
        for (const id of component) depth.set(id, depth.get(id) + shift)
        floor = last + shift + 1
      }
      const layers = []
      for (const id of visited) {
        const at = depth.get(id)
        while (layers.length <= at) layers.push([])
        layers[at].push(id)
      }
      for (const layer of layers) layer.sort((left, right) => parsedAt.get(left) - parsedAt.get(right))
      return layers
    }

    /** A coordinate as mermaid and SVG both want it: two decimals, no trailing zeros. */
    function panelNumber(value) {
      return String(Math.round(value * 100) / 100)
    }

    /** The length of one straight run, for the corner radius that joins it to the next. */
    function panelDistance(from, to) {
      return Math.hypot(to[0] - from[0], to[1] - from[1])
    }

    /**
     * A polyline with every right-angle corner rounded.
     *
     * The radius is the same 8 px the row layout uses, capped at half of the shorter of the
     * two runs it joins: a corner between two 4 px runs gets a 2 px radius instead of a
     * bulge that would redraw the whole turn. Repeated points are dropped first, so a
     * straight run stays one `L`.
     */
    function panelPolyline(input) {
      const points = []
      for (const point of input) {
        const last = points[points.length - 1]
        if (last !== undefined
          && Math.round(last[0] * 100) === Math.round(point[0] * 100)
          && Math.round(last[1] * 100) === Math.round(point[1] * 100)) continue
        points.push(point)
      }
      // A vertex that carries straight on is not a vertex: a stem that runs into the next
      // run on the same axis has to stay one `L`, or every straight wire would be printed as
      // two collinear ones.
      for (let index = points.length - 2; index > 0; index -= 1) {
        const before = points[index - 1]
        const at = points[index]
        const after = points[index + 1]
        const cross = (at[0] - before[0]) * (after[1] - at[1]) - (at[1] - before[1]) * (after[0] - at[0])
        if (cross !== 0) continue
        points.splice(index, 1)
      }
      if (points.length === 0) return ''
      const parts = [`M ${panelNumber(points[0][0])} ${panelNumber(points[0][1])}`]
      // Where the pen is, so a corner that starts where the last one ended does not print a
      // zero-length run between them: two corners 10 px apart are two corners, not three.
      let pen = points[0]
      const lineTo = (point) => {
        if (Math.round(pen[0] * 100) === Math.round(point[0] * 100)
          && Math.round(pen[1] * 100) === Math.round(point[1] * 100)) return
        parts.push(`L ${panelNumber(point[0])} ${panelNumber(point[1])}`)
        pen = point
      }
      for (let index = 1; index < points.length; index += 1) {
        const previous = points[index - 1]
        const current = points[index]
        const next = points[index + 1]
        const inLength = panelDistance(previous, current)
        const outLength = next === undefined ? 0 : panelDistance(current, next)
        // Straight on is not a corner: two runs on one axis get one `L`, not a curve between
        // two points that are the same point.
        const cross = (current[0] - previous[0]) * (next === undefined ? 0 : next[1] - current[1])
          - (current[1] - previous[1]) * (next === undefined ? 0 : next[0] - current[0])
        const radius = next === undefined || cross === 0 ? 0 : Math.min(8, inLength / 2, outLength / 2)
        if (!(radius > 0)) {
          lineTo(current)
          continue
        }
        const before = [
          current[0] + ((previous[0] - current[0]) / inLength) * radius,
          current[1] + ((previous[1] - current[1]) / inLength) * radius,
        ]
        const after = [
          current[0] + ((next[0] - current[0]) / outLength) * radius,
          current[1] + ((next[1] - current[1]) / outLength) * radius,
        ]
        lineTo(before)
        parts.push(`Q ${panelNumber(current[0])} ${panelNumber(current[1])} ${panelNumber(after[0])} ${panelNumber(after[1])}`)
        pen = after
      }
      return parts.join(' ')
    }

    /**
     * One wire: out of the source's right edge, into the target's left edge.
     *
     * The run is horizontal, so the shape is always the same — right, across the gap, up or
     * down, in — and the turn happens at the gap's centre. Every wire crossing that gap turns
     * at the same x, which is what draws the bar a fork or a join reads as. Nothing vertical
     * ever stands beside a card, so no wire can cross one.
     *
     * An edge that skips a column has no gap of its own to turn in, so it takes the band under
     * the figure instead: the two turns stay in the gaps on either side of the columns it
     * passes, and the long run is below every card.
     * @param from - the source box.
     * @param to - the target box.
     * @param bypass - the y of the band under the figure.
     * @returns the `d` attribute.
     */
    function panelWirePath(from, to, bypass) {
      const sy = from.y + from.h / 2
      const ty = to.y + to.h / 2
      const sx = from.x + from.w
      const tx = to.x
      const half = PANEL_COLUMN_GAP / 2
      if (to.column === from.column + 1) return panelPolyline([[sx, sy], [sx + half, sy], [sx + half, ty], [tx, ty]])
      return panelPolyline([[sx, sy], [sx + half, sy], [sx + half, bypass], [tx - half, bypass], [tx - half, ty], [tx, ty]])
    }

    /**
     * Lay the parsed graph out: one column per step, left to right, siblings stacked.
     *
     * The fork is the picture, so the direction is fixed: the start is the leftmost column and
     * the end the rightmost, and the columns between them are the plan, the tasks, their
     * subtasks, the summary and the acceptance. A column is as wide as its own widest card and
     * every card in it is drawn at that width, which is what makes the cards of one column
     * share a left edge, a right edge and therefore one bar per fork.
     *
     * A column's cards sit 14 px apart and the column as a whole is centred on the figure's
     * own middle, so a column of nine subtasks and a column holding one capsule share one
     * centre line. Columns sit 48 px apart. The container is never narrower than the space the
     * page gave, and when the flow needs more than that the container is as wide as the flow —
     * the figure around it scrolls, and the page itself never does.
     * @param parsed - the parsed graph.
     * @param sizes - measured boxes by node id; a missing node falls back to its default.
     * @param availableWidth - the column the page has.
     * @param floors - the least height of each card whose second row the model knows about.
     * @returns the container box, every node's box and every edge's path.
     */
    function layoutPanelGraph(parsed, sizes, availableWidth, floors) {
      const width = Number.isFinite(availableWidth) && availableWidth > 0 ? Math.round(availableWidth) : PANEL_DEFAULT_WIDTH
      const sizeOf = new Map(parsed.nodes.map((node) => [node.id, panelNodeSize(node, sizes, floors)]))
      const columns = panelLayers(parsed)
      const columnOf = new Map()
      for (let index = 0; index < columns.length; index += 1) {
        for (const id of columns[index]) columnOf.set(id, index)
      }
      const widths = columns.map((ids) => ids.reduce((widest, id) => Math.max(widest, sizeOf.get(id).w), 0))
      const heights = columns.map((ids) => ids.reduce((sum, id, index) => sum + sizeOf.get(id).h + (index === 0 ? 0 : PANEL_SIBLING_GAP), 0))
      const tallest = heights.reduce((best, height) => Math.max(best, height), 0)
      // A wire that reaches further than the column beside it may not run through the ones it
      // passes, so the figure keeps a band under every card for exactly those.
      const skips = parsed.edges.some((edge) => columnOf.get(edge.to) !== columnOf.get(edge.from) + 1)
      const height = tallest === 0 ? 0 : tallest + (skips ? PANEL_BYPASS + PANEL_SIBLING_GAP : 0)
      const flowWidth = widths.reduce((sum, columnWidth, index) => sum + columnWidth + (index === 0 ? 0 : PANEL_COLUMN_GAP), 0)
      const container = Math.max(width, flowWidth)
      const offset = Math.round((container - flowWidth) / 2)
      const lefts = []
      let cursor = offset
      for (let index = 0; index < columns.length; index += 1) {
        lefts.push(cursor)
        cursor += widths[index] + PANEL_COLUMN_GAP
      }
      const nodes = []
      const boxes = new Map()
      for (let index = 0; index < columns.length; index += 1) {
        // Centred on the figure's middle rather than on the tallest column's top: a capsule
        // alone beside a column of nine subtasks sits on the line the run travels.
        let top = Math.round((tallest - heights[index]) / 2)
        for (const id of columns[index]) {
          const size = sizeOf.get(id)
          const box = { id, x: lefts[index], y: top, w: widths[index], h: size.h, column: index }
          boxes.set(id, box)
          nodes.push(box)
          top += size.h + PANEL_SIBLING_GAP
        }
      }
      const bypass = tallest + PANEL_SIBLING_GAP
      const edges = []
      for (const edge of parsed.edges) {
        const from = boxes.get(edge.from)
        const to = boxes.get(edge.to)
        if (from === undefined || to === undefined) continue
        edges.push({ from: edge.from, to: edge.to, d: panelWirePath(from, to, bypass) })
      }
      return { width: container, height, nodes, edges }
    }

    /**
     * Parse a coordination block out of child-session text.
     *
     * Only an explicit block is accepted: a fenced `dsh-workflow-coordination` block, or a fenced
     * `json` block carrying the coordination object or at least two of the seven fields.
     * Prose is not structured data, and this function never promotes it into evidence.
     */
    /** One `LABEL: value` line of a coordination block (`WORK_COMMIT: abc1234`). */
    const PROGRESS_COORDINATION_LABEL = /^[ \t>*_`-]*([A-Za-z][A-Za-z_ -]*?)[ \t]*[:：][ \t]*(.*?)[ \t]*$/

    /** Read the labelled form of a block, one fact per line. */
    function progressLabelledFields(body) {
      const fields = {}
      for (const line of body.split(/\r?\n/)) {
        const match = PROGRESS_COORDINATION_LABEL.exec(line)
        if (match === null) continue
        const key = progressDetailField(match[1] || '')
        if (key === undefined || fields[key] !== undefined) continue
        const value = (match[2] || '').replace(/^`+|`+$/g, '').trim()
        if (value !== '') fields[key] = value
      }
      return fields
    }

    /** Read the JSON form of a fenced block, when that fence is one. */
    function progressJsonFields(language, body) {
      if (language !== 'dsh-workflow-coordination' && language !== 'json') return undefined
      let parsed
      try {
        parsed = JSON.parse(body)
      } catch {
        return undefined
      }
      const record = progressRecord(parsed)
      if (record === undefined) return undefined
      const nested = progressRecord(record.coordination)
      const fields = progressPickFields(nested === undefined ? record : nested)
      const known = Object.keys(fields).length
      if (known === 0) return undefined
      // A generic `json` fence needs the coordination object or two unmistakable fields;
      // prose in a JSON block is not evidence.
      if (nested === undefined && language !== 'dsh-workflow-coordination' && known < 2) return undefined
      return fields
    }

    /**
     * Parse a coordination block out of stage text.
     *
     * Three shapes are accepted and nothing else: a fenced `json`/`dsh-workflow-coordination`
     * block with the canonical fields (or a `coordination` object); any fenced block whose
     * body is the `LABEL: value` form `AGENTS.md` prescribes, with at least two known
     * labels; and that same labelled block unfenced, because the coordination protocol is
     * posted as the message body itself. Prose that merely mentions a field is never
     * promoted into evidence.
     */
    function parseProgressCoordination(text) {
      if (typeof text !== 'string' || text === '') return undefined
      const fenced = /```([A-Za-z-]*)[^\n]*\n([\s\S]*?)```/g
      let match
      while ((match = fenced.exec(text)) !== null) {
        const language = (match[1] || '').toLowerCase()
        const body = match[2] || ''
        const fromJson = progressJsonFields(language, body)
        if (fromJson !== undefined) return { fields: fromJson, raw: body.trim() }
        const fromLabels = progressLabelledFields(body)
        if (Object.keys(fromLabels).length >= 2) return { fields: fromLabels, raw: body.trim() }
      }
      const unfenced = progressLabelledFields(text)
      if (Object.keys(unfenced).length >= 2) return { fields: unfenced, raw: text.trim() }
      return undefined
    }

    /**
     * Resolve the seven detail fields, strongest source first
     * (`stage-detail` event → coordination block → not reported).
     * @param sources - available sources.
     * @returns one row per field, plus the copyable block when there was one.
     */
    function progressDetailFor(sources) {
      const input = sources === undefined || sources === null ? {} : sources
      const fromEvent = input.stageDetail === undefined ? undefined : progressPickFields(input.stageDetail)
      const block = parseProgressCoordination(input.coordinationText)
      const fields = []
      for (const key of PROGRESS_DETAIL_FIELDS) {
        const eventValue = fromEvent === undefined ? undefined : fromEvent[key]
        if (eventValue !== undefined) { fields.push({ key, value: eventValue, source: 'stage-detail' }); continue }
        const blockValue = block === undefined ? undefined : block.fields[key]
        if (blockValue !== undefined) { fields.push({ key, value: blockValue, source: 'coordination' }); continue }
        fields.push({ key, source: 'not-reported' })
      }
      return { fields, coordinationRaw: block === undefined ? undefined : block.raw }
    }

    /**
     * Where one node's detail values come from.
     *
     * A view cannot read a child session's text, so the ladder is fed from the only
     * channel in the stream: the run's own `stage-detail` payloads, matched to the node by
     * the phase they name, with a phase-less payload as the run-level fallback. A caller
     * that *can* read a child session passes its source in `injected`, which wins for the
     * level it supplies — wiring a stronger source later needs no UI change.
     */
    function progressDetailSources(track, node, injected) {
      const supplied = injected === undefined || injected === null ? {} : injected
      const own = node === undefined || node === null ? undefined : node.stageDetail
      const source = own === undefined ? (track === undefined || track === null ? undefined : track.stageDetail) : own
      const stageDetail = supplied.stageDetail !== undefined ? supplied.stageDetail : (source === undefined ? undefined : source.fields)
      const coordinationText = supplied.coordinationText !== undefined ? supplied.coordinationText : (source === undefined ? undefined : source.coordinationText)
      return {
        ...stageDetail === undefined ? {} : { stageDetail },
        ...coordinationText === undefined ? {} : { coordinationText },
      }
    }

    /**
     * The page's stylesheet, scoped to `.gw-progress`.
     *
     * Every colour is a `--dsw-alias-*` token (mixed with `color-mix()` where a surface is
     * needed) and every family is a `--dsw-font-*` token, so the page follows the theme,
     * the contrast pass and dark mode instead of freezing a shade. The rules that cannot be
     * inline styles live here: the node row, the breathing current node, the measured wire
     * layer, the reduced-motion stop and the narrow layout.
     *
     * One rule per line is deliberate: a rule that spans lines cannot be read by the guard
     * that every selector is scoped to `.gw-progress`, and `@keyframes` bodies stay on their
     * `@` line for the same reason.
     */
    const PROGRESS_CSS = [
      '.gw-progress { position: relative; box-sizing: border-box; display: flex; flex-direction: column; width: 100%; min-width: 0; color: var(--dsw-alias-label-primary); font-family: var(--dsw-font-family-sans, inherit); font-size: 13px; }',
      // ── header: one title row (the run's name and the five-state chip), one sentence ──
      // The row wraps and the sentence takes a full line of its own, so the header is two
      // rows without a wrapper element standing between the two hooks a reader looks for.
      '.gw-progress-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 10px; padding: 12px 4px 9px; border-bottom: 1px solid var(--dsw-alias-border-l2, currentColor); }',
      '.gw-progress-run { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; font-weight: 600; color: var(--dsw-alias-label-secondary, inherit); }',
      '.gw-progress-chip { display: inline-flex; align-items: center; gap: 6px; flex: none; height: 24px; padding: 0 10px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l2, currentColor); background: color-mix(in srgb, var(--dsw-alias-state-idle-primary) 12%, transparent); color: var(--dsw-alias-label-secondary, inherit); font-size: 12px; font-weight: 600; white-space: nowrap; }',
      '.gw-progress-chip-dot { display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }',
      '.gw-progress-chip[data-state="waiting"] { border-color: var(--dsw-alias-state-business-primary); background: var(--dsw-alias-state-business-primary); color: var(--dsw-alias-label-inverse, inherit); }',
      '.gw-progress-chip[data-state="running"] { border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary) 45%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 10%, transparent); color: var(--dsw-alias-state-business-primary); }',
      '.gw-progress-chip[data-state="running"] .gw-progress-chip-dot { animation: gw-progress-pulse 1.7s ease-in-out infinite; }',
      '.gw-progress-chip[data-state="done"] { border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 45%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 10%, transparent); color: var(--dsw-alias-state-success-primary); }',
      '.gw-progress-chip[data-state="failed"], .gw-progress-chip[data-state="cancelled"] { border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 45%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 10%, transparent); color: var(--dsw-alias-state-warn-primary); }',
      // The two sentences stay in the header they always stood in: one full-width row each,
      // under the run's name and the chip. They are meta text, not a block to open, so the
      // page's first screen still says which step the run is on.
      // The one sentence: the same step count the count line used to carry, plus the
      // measured remainder when there is one. It is meta text, so it is 12px.
      '.gw-progress-line { flex: 1 0 100%; min-width: 0; margin: 0; font-size: 12px; color: var(--dsw-alias-label-secondary, inherit); font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }',
      // The second sentence: the same meta line as the step sentence — same size, same
      // colour, same tabular figures — but one count on one line: on a narrow phone a
      // wrapped count reads as two facts, so it holds its line and clips instead.
      '.gw-progress-count { flex: 1 0 100%; min-width: 0; margin: 0; font-size: 12px; color: var(--dsw-alias-label-secondary, inherit); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
      // ── the duty roster: a session with no workflow lists who is on duty ────────
      // The plugin's skeleton is not drawn here at all: no start, plan, summary, acceptance
      // or end, no step sentence, no frames and no verdict. What is real is one row per
      // foreign child, its three-state word, and a click that opens its pictures and its
      // own session (2026-11-29, session 22444718).
      '.gw-progress-roster{ box-sizing: border-box; display: flex; flex-direction: column; gap: 8px; width: 100%; min-width: 0; padding: 12px 4px 4px; }',
      '.gw-progress-roster-head{ display: flex; align-items: center; justify-content: space-between; gap: 6px 10px; padding: 0 0 9px; border-bottom: 1px solid var(--dsw-alias-border-l2, currentColor); }',
      '.gw-progress-roster-title{ min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; font-weight: 600; color: var(--dsw-alias-label-secondary, inherit); }',
      '.gw-progress-roster-empty{ margin: 4px 0; font-size: 12px; color: var(--dsw-alias-label-secondary, inherit); }',
      '.gw-progress-duty{ display: flex; flex-direction: column; gap: 6px; margin: 0; padding: 0; list-style: none; }',
      '.gw-progress-duty-row{ display: flex; flex-direction: column; gap: 4px; min-width: 0; padding: 2px 8px; border: 1px solid var(--dsw-alias-border-l2, currentColor); border-radius: 10px; }',
      '.gw-progress-duty-body{ box-sizing: border-box; display: flex; align-items: center; gap: 8px; width: 100%; min-width: 0; min-height: 42px; padding: 4px 0; border: 0; background: transparent; color: inherit; font: inherit; text-align: left; }',
      '.gw-progress-duty-body[type="button"]{ cursor: pointer; }',
      '.gw-progress-duty-body:focus-visible{ outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 2px; }',
      '.gw-progress-duty-dot{ flex: none; width: 7px; height: 7px; border-radius: 50%; background: var(--dsw-alias-state-idle-primary); }',
      '.gw-progress-duty-copy{ display: flex; flex: 1 1 auto; flex-direction: column; gap: 2px; min-width: 0; }',
      '.gw-progress-duty-label{ display: block; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; font-weight: 600; line-height: 1.35; }',
      '.gw-progress-duty-kind{ overflow: hidden; color: var(--dsw-alias-label-secondary, inherit); font-size: 11px; line-height: 1.2; text-overflow: ellipsis; white-space: nowrap; }',
      '.gw-progress-duty-time{ flex: none; font-size: 11px; color: var(--dsw-alias-label-secondary, inherit); font-variant-numeric: tabular-nums; }',
      '.gw-progress-duty-state{ flex: none; font-size: 12px; font-weight: 600; white-space: nowrap; }',
      '.gw-progress-duty-row[data-state="doing"]{ border-color: var(--dsw-alias-state-business-primary); background-image: linear-gradient(180deg, color-mix(in srgb, var(--dsw-alias-state-business-primary) 12%, transparent), color-mix(in srgb, var(--dsw-alias-state-business-primary) 5%, transparent)); }',
      '.gw-progress-duty-row[data-state="doing"] .gw-progress-duty-dot{ background: var(--dsw-alias-state-business-primary); animation: gw-progress-breathe 1.7s ease-in-out infinite; }',
      '.gw-progress-duty-row[data-state="doing"] .gw-progress-duty-state{ color: var(--dsw-alias-state-business-primary); }',
      '.gw-progress-duty-row[data-state="done"]{ border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 45%, transparent); background-image: linear-gradient(180deg, color-mix(in srgb, var(--dsw-alias-state-success-primary) 12%, transparent), color-mix(in srgb, var(--dsw-alias-state-success-primary) 5%, transparent)); }',
      '.gw-progress-duty-row[data-state="done"] .gw-progress-duty-dot{ background: var(--dsw-alias-state-success-primary); }',
      '.gw-progress-duty-row[data-state="done"] .gw-progress-duty-state{ color: var(--dsw-alias-state-success-primary); }',
      '.gw-progress-duty-row[data-state="failed"]{ border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 50%, transparent); background-image: linear-gradient(180deg, color-mix(in srgb, var(--dsw-alias-state-warn-primary) 12%, transparent), color-mix(in srgb, var(--dsw-alias-state-warn-primary) 5%, transparent)); }',
      '.gw-progress-duty-row[data-state="failed"] .gw-progress-duty-dot{ background: var(--dsw-alias-state-warn-primary); }',
      '.gw-progress-duty-row[data-state="failed"] .gw-progress-duty-state{ color: var(--dsw-alias-state-warn-primary); }',
      '.gw-progress-duty-detail{ display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 0 0 6px; }',
      '.gw-progress-duty-detail .gw-progress-images{ flex: 1 1 100%; margin: 0; }',
      // ── the figure: a scroll box of its own, and the fork drawn inside it ─────────
      // The run is left to right at every width, so the figure scrolls sideways rather than
      // folding into a column: a stacked column would destroy the fork the page is.
      '.gw-progress-figure { box-sizing: border-box; width: 100%; min-width: 0; margin: 14px 0 0; overflow-x: auto; overflow-y: hidden; }',
      '.gw-progress-figure:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, currentColor); outline-offset: 3px; border-radius: 6px; }',
      // The sheet under the figure owns the scrolled space now; the figure keeps no room for a float.
      '.gw-progress-graph { position: relative; box-sizing: border-box; flex: none; margin: 0 auto; }',
      '.gw-progress-wires { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; pointer-events: none; }',
      '.gw-progress-wires > path { fill: none; stroke: var(--dsw-alias-border-l2, currentColor); stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }',
      '.gw-progress-pnodes { position: absolute; inset: 0; margin: 0; padding: 0; list-style: none; }',
      // A node's position and width come from the layout as inline styles; its **height stays
      // auto**, so what the page measures is the box a reader is really looking at.
      '.gw-progress-pnode { position: absolute; box-sizing: border-box; min-width: 0; }',
      // No card is raised: the sheet draws every opened list in the page flow, so no sibling can paint over one.
      // The body is a column of at most two rows: the word, then the row of lights. A card
      // with neither is the same column holding one row, so one box is all three kinds.
      '.gw-progress-pnode-body { box-sizing: border-box; display: flex; flex-direction: column; justify-content: center; align-items: stretch; gap: 4px; width: 100%; min-width: 0; max-width: 100%; min-height: 32px; padding: 4px 8px; border: 1px solid var(--dsw-alias-border-l2, currentColor); border-radius: 10px; background-color: transparent; color: inherit; font: inherit; text-align: left; }',
      '.gw-progress-pnode-main { display: flex; align-items: center; gap: 6px; min-width: 0; }',
      // A node with something to open is a real button; one that is only a mark keeps the
      // same box, so the figure looks the same either way.
      '.gw-progress-pnode-body[type="button"] { cursor: pointer; }',
      '.gw-progress-pnode-body:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 2px; }',
      // A task card carries the word and its three-step bar: two rows, and the second one is
      // the row a reader scans for how far the task has got.
      '.gw-progress-pnode[data-kind="task"] .gw-progress-pnode-body { min-height: 56px; padding: 6px 8px; }',
      // A sub box stands for one recorded call: one row, and the small type of a detail.
      '.gw-progress-pnode[data-kind="sub"] .gw-progress-pnode-body { min-height: 30px; padding: 0 8px; border-radius: 8px; }',
      // The run's five places are capsules, because they are places and not work; 验收 carries
      // the three acceptance frames under its word, so it is two rows tall like a task.
      '.gw-progress-pnode[data-kind="start"] .gw-progress-pnode-body, .gw-progress-pnode[data-kind="plan"] .gw-progress-pnode-body, .gw-progress-pnode[data-kind="summarize"] .gw-progress-pnode-body, .gw-progress-pnode[data-kind="accept"] .gw-progress-pnode-body, .gw-progress-pnode[data-kind="end"] .gw-progress-pnode-body { justify-content: center; border-radius: 999px; }',
      '.gw-progress-pnode[data-kind="accept"] .gw-progress-pnode-body { min-height: 56px; }',
      '.gw-progress-pnode-dot { display: inline-block; flex: none; width: 7px; height: 7px; border-radius: 50%; background: var(--dsw-alias-state-idle-primary); }',
      '.gw-progress-pnode-word { min-width: 0; flex: 1 1 auto; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; white-space: normal; overflow-wrap: anywhere; font-size: 13px; line-height: 1.25; font-weight: 600; }',
      '.gw-progress-pnode[data-kind="task"] .gw-progress-pnode-word { font-size: 12px; }',
      '.gw-progress-pnode[data-kind="sub"] .gw-progress-pnode-word { font-size: 11px; font-weight: 500; }',
      '.gw-progress-pnode[data-kind="start"] .gw-progress-pnode-word, .gw-progress-pnode[data-kind="end"] .gw-progress-pnode-word { flex: 0 1 auto; }',
      '.gw-progress-pnode-badge { flex: none; font-size: 11px; color: var(--dsw-alias-label-secondary, inherit); white-space: nowrap; font-variant-numeric: tabular-nums; }',
      // A capsule's badge sits on a row of its own, centred under the word: the word keeps the
      // whole line, so 汇总 is never cut to make room for a draft number.
      '.gw-progress-pnode-detail { display: flex; justify-content: center; align-items: center; min-width: 0; }',
      // ── the two rows under a word: a task's three-step bar, 验收's three frames ───
      // A block is colour and nothing else: the state is its fill, the word is its tooltip,
      // and the card's own spoken label keeps the sentence a screen reader hears short. The
      // bar takes the whole width, so a finished task reads full rather than half-lit — the
      // operator's fix for a bar that never filled (2026-11-29).
      '.gw-progress-pnode-steps { display: flex; align-items: center; gap: 3px; width: 100%; min-width: 0; }',
      '.gw-progress-block { display: inline-block; flex: 1 1 0; min-width: 0; height: 5px; border-radius: 1px; background: var(--dsw-alias-state-idle-primary); }',
      '.gw-progress-block[data-state="done"] { background: var(--dsw-alias-state-success-primary); }',
      '.gw-progress-block[data-state="doing"] { background: var(--dsw-alias-state-business-primary); animation: gw-progress-breathe 1.7s ease-in-out infinite; }',
      // Not reached is the only block with no fill, exactly like the node's own dot.
      '.gw-progress-block[data-state="pending"] { background: transparent; box-shadow: inset 0 0 0 1px var(--dsw-alias-state-idle-primary); }',
      '.gw-progress-block[data-state="failed"], .gw-progress-block[data-state="blocked"], .gw-progress-block[data-state="cancelled"] { background: var(--dsw-alias-state-warn-primary); }',
      // 验收's three frames stay dots: three screens a run is measured against, not a progression.
      '.gw-progress-pnode-lights { display: flex; align-items: center; gap: 4px; min-width: 0; flex-wrap: wrap; }',
      '.gw-progress-check { display: inline-block; flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--dsw-alias-state-idle-primary); }',
      '.gw-progress-check[data-state="done"] { background: var(--dsw-alias-state-success-primary); }',
      '.gw-progress-check[data-state="doing"] { background: var(--dsw-alias-state-business-primary); animation: gw-progress-breathe 1.7s ease-in-out infinite; }',
      '.gw-progress-check[data-state="pending"] { background: transparent; box-shadow: inset 0 0 0 1px var(--dsw-alias-state-idle-primary); }',
      '.gw-progress-check[data-state="failed"], .gw-progress-check[data-state="blocked"], .gw-progress-check[data-state="cancelled"] { background: var(--dsw-alias-state-warn-primary); }',
      // A passed card is green, from its edge to its dot and its word.
      '.gw-progress-pnode[data-state="done"] .gw-progress-pnode-body { border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 45%, transparent); background-image: linear-gradient(180deg, color-mix(in srgb, var(--dsw-alias-state-success-primary) 12%, transparent), color-mix(in srgb, var(--dsw-alias-state-success-primary) 5%, transparent)); }',
      '.gw-progress-pnode[data-state="done"] .gw-progress-pnode-dot { background: var(--dsw-alias-state-success-primary); }',
      '.gw-progress-pnode[data-state="done"] .gw-progress-pnode-word { color: var(--dsw-alias-state-success-primary); }',
      // The current card is blue, its dot breathing so the page says where it is even
      // before a reader reads a word.
      '.gw-progress-pnode[data-state="doing"] .gw-progress-pnode-body { border-color: var(--dsw-alias-state-business-primary); background-image: linear-gradient(180deg, color-mix(in srgb, var(--dsw-alias-state-business-primary) 12%, transparent), color-mix(in srgb, var(--dsw-alias-state-business-primary) 5%, transparent)); }',
      '.gw-progress-pnode[data-state="doing"] .gw-progress-pnode-dot { background: var(--dsw-alias-state-business-primary); animation: gw-progress-breathe 1.7s ease-in-out infinite; }',
      '.gw-progress-pnode[data-state="doing"] .gw-progress-pnode-word { color: var(--dsw-alias-state-business-primary); }',
      // Not reached yet: a dashed edge and a hollow dot — the only state with no fill, so
      // "nothing has happened here" reads without relying on colour.
      '.gw-progress-pnode[data-state="pending"] .gw-progress-pnode-body { border-style: dashed; background-image: none; }',
      '.gw-progress-pnode[data-state="pending"] .gw-progress-pnode-dot { background: transparent; box-shadow: inset 0 0 0 1px var(--dsw-alias-state-idle-primary); }',
      '.gw-progress-pnode[data-state="pending"] .gw-progress-pnode-word { color: var(--dsw-alias-label-secondary, inherit); }',
      // Failed, blocked and cancelled are amber: three ways of saying the run did not get
      // through, and none of them is an error the page can explain.
      '.gw-progress-pnode[data-state="failed"] .gw-progress-pnode-body, .gw-progress-pnode[data-state="blocked"] .gw-progress-pnode-body, .gw-progress-pnode[data-state="cancelled"] .gw-progress-pnode-body { border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 50%, transparent); background-image: linear-gradient(180deg, color-mix(in srgb, var(--dsw-alias-state-warn-primary) 12%, transparent), color-mix(in srgb, var(--dsw-alias-state-warn-primary) 5%, transparent)); }',
      '.gw-progress-pnode[data-state="failed"] .gw-progress-pnode-dot, .gw-progress-pnode[data-state="blocked"] .gw-progress-pnode-dot, .gw-progress-pnode[data-state="cancelled"] .gw-progress-pnode-dot { background: var(--dsw-alias-state-warn-primary); }',
      '.gw-progress-pnode[data-state="failed"] .gw-progress-pnode-word, .gw-progress-pnode[data-state="blocked"] .gw-progress-pnode-word, .gw-progress-pnode[data-state="cancelled"] .gw-progress-pnode-word { color: var(--dsw-alias-state-warn-primary); }',
      // The reader's place gets the ring, whatever state it is in: a failure still holds the
      // run, and the page has to say where that is.
      '.gw-progress-pnode[data-current="true"] .gw-progress-pnode-body { box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-state-business-primary) 18%, transparent); }',
      // The opened calls are rendered by the sheet under the figure at every width: the
      // node keeps no floating box of its own, so no sibling moves and no card is covered.
      // The inset below keeps the retired floating rule readable for history, not for layout.
      // Retired: the node drew no floating box since the sheet took every opened list (see `.gw-progress-sheet .gw-progress-node-calls`). Kept as a comment so history stays readable.
      // The all-rejected verdict rides in that list as plain rows: the summary node has no
      // shipped row to show, so its opened list is where the three facts are read.
      '.gw-progress-node-rejected { margin: 0; padding: 6px 4px; font-size: 12px; color: var(--dsw-alias-label-secondary, inherit); overflow-wrap: anywhere; }',
      '.gw-progress-node-rejected[data-gw-progress-node-rejected="drafts"] { font-weight: 600; color: var(--dsw-alias-state-warn-primary); }',
      // The slot one call reached: the chain's word, in a capsule of its own.
      '.gw-progress-node-calls [data-gw-progress-task-chain] { flex: none; padding: 1px 6px; border: 1px solid var(--dsw-alias-border-l2, currentColor); border-radius: 999px; color: var(--dsw-alias-label-secondary, inherit); font-size: 11px; white-space: nowrap; }',
      // ── the opened calls: one sheet under the figure, at every width ────────────
      // The floating list used to hang under its card and land on the neighbour (one open
      // list over 2 cards at desktop, four over 9) — so the list is drawn outside the
      // figure, here, in the panel's own column. Its height is capped so the page always
      // keeps the rest in reach, and it is the one box that scrolls: down, never sideways.
      // WHY one box, not one per width: two boxes means two overlap stories to keep at 0;
      // the sheet already proved 0 against every card and the dock.
      // The fallback cap is generous on purpose: the page measures the real gap to the
      // composer's top edge and writes it as an inline height, and this only stands where the
      // page cannot measure (a stub renderer, a host without layout).
      '.gw-progress-sheet { box-sizing: border-box; display: flex; flex: none; flex-direction: column; gap: 6px; min-width: 0; max-height: min(72vh, 560px); overflow-y: auto; margin: 12px 0 0; padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l2, currentColor); border-radius: 12px; background: var(--dsw-alias-bg-elevated, var(--dsw-alias-bg-l1, transparent)); }',
      '.gw-progress-sheet-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }',
      '.gw-progress-sheet-title { min-width: 0; font-size: 11px; font-weight: 600; letter-spacing: .06em; color: var(--dsw-alias-label-secondary, inherit); }',
      // The one control: a capsule the thumb can hit, and it answers Enter and Space because
      // it is a button, not a mark.
      '.gw-progress-sheet-hide { flex: none; display: inline-flex; align-items: center; height: 28px; padding: 0 12px; border: 1px solid var(--dsw-alias-border-l2, currentColor); border-radius: 999px; background: transparent; color: inherit; font: inherit; font-size: 12px; cursor: pointer; }',
      '.gw-progress-sheet-hide:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 2px; }',
      '.gw-progress-sheet-group { display: flex; flex-direction: column; gap: 2px; min-width: 0; }',
      '.gw-progress-sheet-node { margin: 0; font-size: 12px; font-weight: 600; overflow-wrap: anywhere; }',
      // In the sheet the list is a column of rows in the page's flow, not a box of its own:
      // the sheet already carries the border, the fill and the one scroll.
      '.gw-progress-sheet .gw-progress-node-calls { position: static; max-height: none; overflow-y: visible; margin: 0; padding: 0; list-style: none; border: 0; border-radius: 0; background: none; box-shadow: none; }',
      // The result pictures one opened row carries: thumbnails in the sheet's own flow, so
      // a phone wraps them instead of widening the page. The strip is one more cell of the
      // row it belongs to: a full-width line under the row's own cells in both layouts (the
      // row is a flex line above 720 px and a grid below). A pending read is a framed empty
      // box of the same size, so the row never jumps when the picture lands; a refused read
      // keeps the frame with the reason in its tooltip.
      '.gw-progress-log-row > .gw-progress-images{ flex: 1 1 100%; grid-column: 1 / -1; }',
      '.gw-progress-images{ display: flex; flex-wrap: wrap; gap: 8px; margin: 6px 0 0; padding: 0; list-style: none; min-width: 0; }',
      '.gw-progress-image{ flex: none; width: 88px; height: 88px; margin: 0; padding: 0; border: 1px solid var(--dsw-alias-border-l2, currentColor); border-radius: 8px; overflow: hidden; background: color-mix(in srgb, var(--dsw-alias-state-idle-primary) 10%, transparent); }',
      '.gw-progress-image[data-state="pending"]{ opacity: .5; }',
      '.gw-progress-image[data-state="failed"]{ border-style: dashed; }',
      '.gw-progress-image a{ display: block; width: 100%; height: 100%; }',
      '.gw-progress-image img{ display: block; width: 100%; height: 100%; object-fit: cover; }',
      '.gw-progress-image a:focus-visible{ outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: -2px; }',
      // The plan's answer: every task card's bar, one row each. The name takes the line and
      // the state word sits at its end; the bar takes the row under both, exactly as it does
      // on the card, so the two readings cannot drift.
      '.gw-progress-sheet-tasks { display: flex; flex-direction: column; gap: 8px; margin: 2px 0 4px; padding: 0; list-style: none; }',
      '.gw-progress-sheet-task { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 3px 8px; min-width: 0; }',
      '.gw-progress-sheet-task-word { min-width: 0; font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
      '.gw-progress-sheet-task-state { flex: none; font-size: 11px; color: var(--dsw-alias-label-secondary, inherit); white-space: nowrap; }',
      '.gw-progress-sheet-task .gw-progress-pnode-steps { grid-column: 1 / -1; }',
      // ── a click traces the wires ─────────────────────────────────────────────────
      // The clicked node's own lines step forward and every other line steps back: the
      // figure keeps its structure while the branch a reader asked about reads first.
      '.gw-progress-wires > path[data-trace="active"] { stroke: var(--dsw-alias-state-business-primary); stroke-width: 2; }',
      '.gw-progress-wires > path[data-trace="dim"] { opacity: 0.3; }',
      '.gw-progress-pnode[data-trace="active"] .gw-progress-pnode-body { border-color: var(--dsw-alias-state-business-primary); }',
      // ── the page manual: five standing words, folded behind one question mark ─────
      // The manual used to stand under the figure as a paragraph. It is a folded box now, so
      // the first screen is the figure and the "?" is the only mark on the page until a
      // reader opens it; the copy is still plain text in the page flow when it is open.
      '.gw-progress-legend-box { margin: 10px 4px 0; }',
      '.gw-progress-legend-help { display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; padding: 0; border: 1px solid var(--dsw-alias-border-l2, currentColor); border-radius: 50%; background: transparent; color: var(--dsw-alias-label-secondary, inherit); font: inherit; font-size: 12px; font-weight: 600; line-height: 1; cursor: pointer; list-style: none; }',
      '.gw-progress-legend-help::-webkit-details-marker { display: none; }',
      '.gw-progress-legend-help:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 2px; }',
      '.gw-progress-legend { box-sizing: border-box; display: flex; flex-wrap: wrap; gap: 4px 14px; margin: 6px 0 0; padding: 0; list-style: none; font-size: 12px; color: var(--dsw-alias-label-secondary, inherit); }',
      '.gw-progress-legend-item { display: inline-flex; align-items: center; gap: 6px; min-width: 0; overflow-wrap: anywhere; }',
      '.gw-progress-legend-wire { display: inline-block; width: 18px; height: 2px; border-radius: 1px; background: var(--dsw-alias-border-l2, currentColor); }',
      '.gw-progress-legend-wire[data-trace="active"] { background: var(--dsw-alias-state-business-primary); }',
      '.gw-progress-legend-wire[data-trace="dim"] { opacity: 0.4; }',
      '.gw-progress-legend-dot { display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: var(--dsw-alias-state-success-primary); }',
      '.gw-progress-legend-block { display: inline-block; width: 14px; height: 5px; border-radius: 1px; background: var(--dsw-alias-state-success-primary); }',
      '.gw-progress-legend-dot[data-state="pending"] { background: transparent; box-shadow: inset 0 0 0 1px var(--dsw-alias-state-idle-primary, var(--dsw-alias-label-primary, Canvas)); }',
      // ── one call line: clock, gate and word ──────────────────────────────────────
      '.gw-progress-log-row { display: grid; grid-template-columns: 46px minmax(0, 1fr) auto; gap: 8px; align-items: baseline; padding: 8px 6px; border-bottom: 1px solid var(--dsw-alias-border-l2, currentColor); }',
      // A list hangs under one card, so a row is only ever as wide as that card — 110 to 240
      // px. The clock, the gate and the verdict share the first line, and a task's title takes
      // a line of its own. Nothing here may be squeezed: a column cell that runs out of room
      // breaks a CJK word between every two characters, which is how a row used to read.
      '.gw-progress-node-calls .gw-progress-log-row { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 8px; padding: 6px 4px; }',
      // The line box holds the gate capsule and the title; it is flattened so the title can take
      // the row's whole second line while the gate stays beside the clock.
      '.gw-progress-node-calls .gw-progress-log-line { display: contents; }',
      '.gw-progress-node-calls .gw-progress-log-time { flex: none; white-space: nowrap; }',
      '.gw-progress-node-calls .gw-progress-log-role, .gw-progress-node-calls .gw-progress-call-chain { flex: none; white-space: nowrap; }',
      // The verdict sits at the right end of the first line; when that line is too narrow for
      // all four it wraps to the next one whole, which a column cell cannot do.
      '.gw-progress-node-calls .gw-progress-log-word { flex: none; margin-left: auto; white-space: nowrap; }',
      '.gw-progress-node-calls .gw-progress-log-pill { flex: none; }',
      '.gw-progress-node-calls .gw-progress-log-name { order: 1; flex: 1 1 100%; min-width: 0; }',
      '.gw-progress-log-row:last-child { border-bottom: 0; }',
      '.gw-progress-log-time { font-size: 11px; color: var(--dsw-alias-label-secondary, inherit); font-variant-numeric: tabular-nums; }',
      '.gw-progress-log-line { display: flex; align-items: baseline; gap: 6px; min-width: 0; }',
      '.gw-progress-log-role { flex: none; font-size: 13px; font-weight: 600; }',
      '.gw-progress-log-name { min-width: 0; font-size: 13px; color: var(--dsw-alias-label-secondary, inherit); overflow-wrap: anywhere; }',
      '.gw-progress-log-word { flex: none; font-size: 12px; color: var(--dsw-alias-label-secondary, inherit); white-space: nowrap; }',
      '.gw-progress-log-row[data-state="done"] .gw-progress-log-word { color: var(--dsw-alias-state-success-primary); }',
      '.gw-progress-log-row[data-state="doing"] { border-radius: 8px; background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 8%, transparent); }',
      '.gw-progress-log-row[data-state="doing"] .gw-progress-log-word { color: var(--dsw-alias-state-business-primary); font-weight: 600; }',
      '.gw-progress-log-row[data-state="failed"] { border-radius: 8px; background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 10%, transparent); }',
      '.gw-progress-log-row[data-state="blocked"] { border-radius: 8px; background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 10%, transparent); }',
      '.gw-progress-log-row[data-state="failed"] .gw-progress-log-word { color: var(--dsw-alias-state-warn-primary); font-weight: 600; }',
      '.gw-progress-log-row[data-state="blocked"] .gw-progress-log-word { color: var(--dsw-alias-state-warn-primary); font-weight: 600; }',
      '.gw-progress-open { display: inline-flex; align-items: center; height: 22px; margin-left: auto; padding: 0 9px; border: 1px solid var(--dsw-alias-border-l2, currentColor); border-radius: 999px; background: transparent; color: inherit; font: inherit; font-size: 11px; white-space: nowrap; }',
      '.gw-progress-open[type="button"] { cursor: pointer; }',
      '.gw-progress-open[type="button"]:hover { border-color: var(--dsw-alias-state-business-primary); }',
      // ── the stuck line: one sentence, and only while something is stuck ──────────
      '.gw-progress-stuck { margin: 10px 4px 0; font-size: 12px; color: var(--dsw-alias-state-warn-primary); overflow-wrap: anywhere; }',
      '.gw-progress-house-rule{  margin: 10px 4px 0; font-size: 12px; color: var(--dsw-alias-state-warn-primary); overflow-wrap: anywhere; }',
      // ── the foot: the dock's one button, or nothing ──────────────────────────────
      '.gw-progress-foot { display: flex; flex-direction: column; gap: 8px; margin-top: 18px; padding: 0 4px 4px; border-top: 1px solid var(--dsw-alias-border-l2, currentColor); }',
      '.gw-progress-dock { display: flex; flex-direction: column; align-items: stretch; gap: 8px; padding-top: 10px; }',
      '.gw-progress-dock-fill { display: block; width: 100%; height: 40px; border: 0; border-radius: 12px; background: var(--dsw-alias-state-business-primary); color: var(--dsw-alias-label-inverse, inherit); font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; }',
      '.gw-progress-dock-fill:hover { background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 85%, var(--dsw-alias-label-primary, currentColor)); }',
      '.gw-progress-dock-fill:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 3px; }',
      '.gw-progress-filled { margin: 0; text-align: center; font-size: 12px; color: var(--dsw-alias-state-success-primary); }',
      '.gw-progress-empty { padding: 14px 4px; color: var(--dsw-alias-label-secondary, inherit); }',
      // ── the Guardian: one square in the header's top right ──────────────────────
      // The monitor's whole visible surface is this square: right-angled, edge to edge, its
      // face the state colour — green while the monitor is watching. Nothing stands under
      // the figure, nothing opens on a click, and the colour is the square's own background
      // rather than a tint mixed into the page, so a white page stays white and the colour
      // never reaches past the square's four edges.
      '.gw-progress-guardian { flex: none; align-self: center; box-sizing: border-box; width: 14px; height: 14px; margin: 0; padding: 0; border: 0; border-radius: 0; background: var(--dsw-alias-state-idle-primary); }',
      '.gw-progress-guardian[data-state="active"] { background: var(--dsw-alias-state-success-primary); animation: gw-progress-breathe 1.7s ease-in-out infinite; }',
      '.gw-progress-guardian[data-state="finished"] { background: var(--dsw-alias-state-success-primary); }',
      '.gw-progress-guardian[data-state="cancelled"] { background: var(--dsw-alias-state-warn-primary); }',
      // ── motion: two decorations, both stoppable ──────────────────────────────────
      '@keyframes gw-progress-breathe { 0%, 100% { opacity: 1; } 50% { opacity: 0.45; } }',
      '@keyframes gw-progress-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.45; } }',
      // Motion is decoration here: the card's colour and its spoken state word already say
      // "current", so a reader who asked for less motion loses nothing.
      '@media (prefers-reduced-motion: reduce) {',
      '  .gw-progress-pnode[data-state="doing"] .gw-progress-pnode-dot, .gw-progress-block[data-state="doing"], .gw-progress-ring[data-state="doing"], .gw-progress-check[data-state="doing"], .gw-progress-chip[data-state="running"] .gw-progress-chip-dot, .gw-progress-guardian[data-state="active"], .gw-progress-corner-fill[data-state="running"] { animation: none; }',
      '}',
      // Under 720px the figure keeps its direction and every row drops to 34px: the cards
      // wrap their word instead of being cut, because a task name on a phone is worth two
      // lines, and nothing is stacked into a column — that would destroy the fork.
      '@media (max-width: 720px) {',
      '  .gw-progress-pnode[data-kind] .gw-progress-pnode-body { min-height: 34px; padding: 4px 8px; }',
      '  .gw-progress-pnode-word { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; white-space: normal; overflow-wrap: anywhere; }',
      '  .gw-progress-run { white-space: normal; overflow-wrap: anywhere; }',
      '  .gw-progress-count { flex: 1 0 100%; min-width: 0; }',
      '}',
      // Under 480px the dock keeps one full-width button and a call line drops its clock
      // column; the figure still scrolls sideways rather than folding.
      '@media (max-width: 480px) {',
      '  .gw-progress-dock { flex-direction: column; align-items: stretch; }',
      // A list that floats inside a card on a phone has no room for a clock column, so that
      // list drops it. The sheet has the panel's whole width, so it keeps the row it took
      // from the page — clock, verb and tail — on the same two rules it uses everywhere.
      '  .gw-progress-node-calls .gw-progress-log-row { grid-template-columns: minmax(0, 1fr) auto; }',
      '  .gw-progress-node-calls .gw-progress-log-time { display: none; }',
      '  .gw-progress-sheet .gw-progress-log-row { grid-template-columns: 40px minmax(0, 1fr) auto auto; }',
      '  .gw-progress-sheet .gw-progress-log-time { display: inline; }',
      '}',
      // ── visual system: quieter surfaces, clearer hierarchy, less chrome ───────────
      // Preserve the graph and all interaction semantics; refine only the visual language.
      '.gw-progress { gap: 0; line-height: 1.55; letter-spacing: 0; }',
      '.gw-progress-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; padding: 16px 18px 14px; border: 1px solid var(--dsw-alias-border-l2, currentColor); border-radius: 16px; background: linear-gradient(145deg, color-mix(in srgb, var(--dsw-alias-bg-elevated, var(--dsw-alias-bg-l1, transparent)) 94%, var(--dsw-alias-state-business-primary) 6%), var(--dsw-alias-bg-elevated, var(--dsw-alias-bg-l1, transparent))); box-shadow: 0 8px 24px color-mix(in srgb, var(--dsw-alias-label-primary) 5%, transparent); }',
      '.gw-progress-run { color: var(--dsw-alias-label-primary); font-size: 15px; font-weight: 650; letter-spacing: -.015em; line-height: 1.35; }',
      '.gw-progress-chip { height: 26px; padding: 0 11px; border-radius: 999px; font-size: 11px; font-weight: 650; letter-spacing: .01em; }',
      '.gw-progress-chip[data-state="waiting"] { border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary) 36%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 10%, transparent); color: var(--dsw-alias-state-business-primary); }',
      '.gw-progress-chip[data-state="running"] { border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary) 34%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 8%, transparent); }',
      '.gw-progress-chip[data-state="done"] { border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 34%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 8%, transparent); }',
      '.gw-progress-chip[data-state="failed"], .gw-progress-chip[data-state="cancelled"] { border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 34%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 8%, transparent); }',
      '.gw-progress-line { margin-top: 5px; color: var(--dsw-alias-label-primary); font-size: 13px; font-weight: 500; line-height: 1.5; }',
      '.gw-progress-count { color: var(--dsw-alias-label-secondary, inherit); font-size: 11px; letter-spacing: .01em; }',
      '.gw-progress-guardian { width: 10px; height: 10px; margin: 0 4px; border-radius: 50%; box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-state-idle-primary) 12%, transparent); }',
      '.gw-progress-guardian[data-state="active"] { box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-state-success-primary) 14%, transparent); }',
      '.gw-progress-guardian[data-state="finished"] { box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-state-success-primary) 10%, transparent); }',
      '.gw-progress-guardian[data-state="cancelled"] { box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-state-warn-primary) 14%, transparent); }',
      '.gw-progress-roster { gap: 10px; padding: 14px 0 4px; }',
      '.gw-progress-roster-head { padding: 0 2px 10px; border-bottom-color: color-mix(in srgb, var(--dsw-alias-border-l2, currentColor) 75%, transparent); }',
      '.gw-progress-roster-title { color: var(--dsw-alias-label-primary); font-size: 14px; font-weight: 650; }',
      '.gw-progress-duty { gap: 8px; }',
      '.gw-progress-duty-row { gap: 5px; padding: 4px 12px; border-radius: 12px; background: var(--dsw-alias-bg-elevated, var(--dsw-alias-bg-l1, transparent)); }',
      '.gw-progress-duty-body { min-height: 44px; gap: 10px; }',
      '.gw-progress-duty-label { font-size: 13px; font-weight: 600; }',
      '.gw-progress-duty-kind { font-size: 11px; }',
      '.gw-progress-duty-time { font-size: 11px; font-variant-numeric: tabular-nums; }',
      '.gw-progress-duty-state { font-size: 11px; font-weight: 650; }',
      '.gw-progress-duty-row[data-state="doing"] { border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary) 38%, transparent); background-image: linear-gradient(145deg, color-mix(in srgb, var(--dsw-alias-state-business-primary) 8%, transparent), transparent); }',
      '.gw-progress-duty-row[data-state="done"] { border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 28%, transparent); background-image: linear-gradient(145deg, color-mix(in srgb, var(--dsw-alias-state-success-primary) 7%, transparent), transparent); }',
      '.gw-progress-duty-row[data-state="failed"] { border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 32%, transparent); background-image: linear-gradient(145deg, color-mix(in srgb, var(--dsw-alias-state-warn-primary) 7%, transparent), transparent); }',
      '.gw-progress-figure { box-sizing: border-box; width: 100%; min-width: 0; margin: 12px 0 0; padding: 14px 10px; border: 1px solid var(--dsw-alias-border-l2, currentColor); border-radius: 16px; background: color-mix(in srgb, var(--dsw-alias-bg-l1, transparent) 76%, transparent); }',
      '.gw-progress-figure:focus-visible { outline-offset: 4px; border-radius: 16px; }',
      '.gw-progress-wires > path { stroke-width: 1.35; }',
      '.gw-progress-wires > path[data-trace="active"] { stroke-width: 2.2; }',
      '.gw-progress-pnode-body { border-color: color-mix(in srgb, var(--dsw-alias-border-l2, currentColor) 88%, transparent); border-radius: 11px; background-color: var(--dsw-alias-bg-elevated, var(--dsw-alias-bg-l1, transparent)); box-shadow: 0 2px 8px color-mix(in srgb, var(--dsw-alias-label-primary) 4%, transparent); transition: border-color 160ms ease, box-shadow 160ms ease, background-color 160ms ease; }',
      '.gw-progress-pnode[data-kind="task"] .gw-progress-pnode-body { min-height: 62px; padding: 8px 10px; border-radius: 12px; }',
      '.gw-progress-pnode[data-kind="sub"] .gw-progress-pnode-body { min-height: 30px; padding: 1px 9px; border-radius: 9px; box-shadow: none; }',
      '.gw-progress-pnode[data-kind="start"] .gw-progress-pnode-body, .gw-progress-pnode[data-kind="plan"] .gw-progress-pnode-body, .gw-progress-pnode[data-kind="summarize"] .gw-progress-pnode-body, .gw-progress-pnode[data-kind="accept"] .gw-progress-pnode-body, .gw-progress-pnode[data-kind="end"] .gw-progress-pnode-body { background: color-mix(in srgb, var(--dsw-alias-bg-elevated, var(--dsw-alias-bg-l1, transparent)) 92%, var(--dsw-alias-state-idle-primary) 8%); }',
      '.gw-progress-pnode-word { font-size: 12px; font-weight: 650; letter-spacing: -.005em; }',
      '.gw-progress-pnode[data-kind="task"] .gw-progress-pnode-word { font-size: 12px; font-weight: 650; }',
      '.gw-progress-pnode[data-kind="sub"] .gw-progress-pnode-word { font-size: 11px; font-weight: 550; }',
      '.gw-progress-block { height: 4px; border-radius: 2px; }',
      '.gw-progress-pnode-steps { gap: 4px; }',
      '.gw-progress-check { width: 7px; height: 7px; }',
      '.gw-progress-pnode[data-state="done"] .gw-progress-pnode-body { border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 30%, var(--dsw-alias-border-l2, transparent)); background: color-mix(in srgb, var(--dsw-alias-bg-elevated, var(--dsw-alias-bg-l1, transparent)) 93%, var(--dsw-alias-state-success-primary) 7%); background-image: none; }',
      '.gw-progress-pnode[data-state="doing"] .gw-progress-pnode-body { border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary) 55%, var(--dsw-alias-border-l2, transparent)); background: color-mix(in srgb, var(--dsw-alias-bg-elevated, var(--dsw-alias-bg-l1, transparent)) 91%, var(--dsw-alias-state-business-primary) 9%); background-image: none; }',
      '.gw-progress-pnode[data-state="pending"] .gw-progress-pnode-body { border-color: color-mix(in srgb, var(--dsw-alias-border-l2, currentColor) 78%, transparent); background: color-mix(in srgb, var(--dsw-alias-bg-elevated, var(--dsw-alias-bg-l1, transparent)) 96%, var(--dsw-alias-state-idle-primary) 4%); background-image: none; }',
      '.gw-progress-pnode[data-state="failed"] .gw-progress-pnode-body, .gw-progress-pnode[data-state="blocked"] .gw-progress-pnode-body, .gw-progress-pnode[data-state="cancelled"] .gw-progress-pnode-body { border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 42%, var(--dsw-alias-border-l2, transparent)); background: color-mix(in srgb, var(--dsw-alias-bg-elevated, var(--dsw-alias-bg-l1, transparent)) 92%, var(--dsw-alias-state-warn-primary) 8%); background-image: none; }',
      '.gw-progress-pnode[data-current="true"] .gw-progress-pnode-body { box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-state-business-primary) 13%, transparent), 0 3px 10px color-mix(in srgb, var(--dsw-alias-label-primary) 5%, transparent); }',
      '.gw-progress-sheet { gap: 10px; margin: 12px 0 0; padding: 14px 16px; border-radius: 14px; border-color: color-mix(in srgb, var(--dsw-alias-border-l2, currentColor) 86%, transparent); background: var(--dsw-alias-bg-elevated, var(--dsw-alias-bg-l1, transparent)); box-shadow: 0 6px 18px color-mix(in srgb, var(--dsw-alias-label-primary) 4%, transparent); }',
      '.gw-progress-sheet-head { padding-bottom: 4px; }',
      '.gw-progress-sheet-title { color: var(--dsw-alias-label-primary); font-size: 12px; font-weight: 650; letter-spacing: .015em; }',
      '.gw-progress-sheet-hide { height: 30px; padding: 0 11px; border-color: color-mix(in srgb, var(--dsw-alias-border-l2, currentColor) 82%, transparent); font-size: 11px; transition: background-color 140ms ease, border-color 140ms ease; }',
      '.gw-progress-sheet-hide:hover { border-color: var(--dsw-alias-state-business-primary); background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 7%, transparent); }',
      '.gw-progress-sheet-group { gap: 4px; }',
      '.gw-progress-sheet-node { color: var(--dsw-alias-label-primary); font-size: 12px; font-weight: 650; }',
      '.gw-progress-node-calls .gw-progress-log-row { padding: 8px 7px; border-bottom-color: color-mix(in srgb, var(--dsw-alias-border-l2, currentColor) 72%, transparent); }',
      '.gw-progress-log-time { font-size: 10px; }',
      '.gw-progress-log-role { font-size: 12px; font-weight: 650; }',
      '.gw-progress-log-name { font-size: 12px; line-height: 1.5; }',
      '.gw-progress-log-word { font-size: 11px; font-weight: 600; }',
      '.gw-progress-log-row[data-state="doing"] { background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 6%, transparent); }',
      '.gw-progress-log-row[data-state="failed"], .gw-progress-log-row[data-state="blocked"] { background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 7%, transparent); }',
      '.gw-progress-open { height: 24px; padding: 0 10px; border-color: color-mix(in srgb, var(--dsw-alias-border-l2, currentColor) 82%, transparent); font-size: 10px; transition: border-color 140ms ease, background-color 140ms ease; }',
      '.gw-progress-open[type="button"]:hover { background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 7%, transparent); }',
      '.gw-progress-stuck { margin: 12px 2px 0; padding: 10px 12px; border: 1px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary) 28%, transparent); border-radius: 10px; background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 6%, transparent); font-size: 12px; line-height: 1.55; }',
      '.gw-progress-house-rule { margin: 12px 2px 0; padding: 9px 12px; border: 1px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary) 24%, transparent); border-radius: 10px; background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 5%, transparent); line-height: 1.5; }',
      '.gw-progress-foot { gap: 8px; margin-top: 14px; padding: 6px 4px 4px; border-top: 0; }',
      '.gw-progress-dock { padding-top: 0; }',
      '.gw-progress-dock-fill { height: 42px; border-radius: 11px; font-size: 13px; font-weight: 650; letter-spacing: .01em; box-shadow: 0 3px 10px color-mix(in srgb, var(--dsw-alias-state-business-primary) 18%, transparent); transition: filter 140ms ease, transform 140ms ease, box-shadow 140ms ease; }',
      '.gw-progress-dock-fill:hover { filter: brightness(1.04); transform: translateY(-1px); box-shadow: 0 5px 14px color-mix(in srgb, var(--dsw-alias-state-business-primary) 22%, transparent); }',
      '.gw-progress-empty { padding: 20px 18px; border: 1px dashed var(--dsw-alias-border-l2, currentColor); border-radius: 14px; background: var(--dsw-alias-bg-l1, transparent); font-size: 13px; }',
      '.gw-progress-legend-box { margin: 12px 4px 0; }',
      '.gw-progress-legend-help { width: 20px; height: 20px; opacity: .78; }',
      '.gw-progress-legend { gap: 6px 16px; margin-top: 8px; font-size: 11px; }',
      '.gw-progress-image { width: 84px; height: 84px; border-radius: 10px; }',
      '.gw-progress-pnode-body:focus-visible, .gw-progress-sheet-hide:focus-visible, .gw-progress-dock-fill:focus-visible, .gw-progress-open:focus-visible { outline-offset: 3px; }',
      '@media (max-width: 720px) {',
      '  .gw-progress-bar { gap: 8px 10px; padding: 14px 14px 12px; border-radius: 14px; }',
      '  .gw-progress-figure { padding: 10px 8px; border-radius: 14px; }',
      '  .gw-progress-pnode[data-kind="task"] .gw-progress-pnode-body { min-height: 54px; padding: 7px 8px; }',
      '  .gw-progress-sheet { padding: 12px; }',
      '}',
      '@media (max-width: 480px) {',
      '  .gw-progress-bar { padding: 12px; border-radius: 12px; }',
      '  .gw-progress-run { font-size: 14px; }',
      '  .gw-progress-chip { height: 24px; }',
      '  .gw-progress-figure { margin-top: 10px; padding: 8px 6px; }',
      '  .gw-progress-sheet { padding: 10px; border-radius: 12px; }',
      '  .gw-progress-sheet-hide { height: 32px; }',
      '  .gw-progress-dock-fill { min-height: 42px; }',
      '}',
    ].join('\n')

    /** The one word a chain capsule is called by, when that gate was reached. */
    const PROGRESS_CHAIN_LABEL_KEY = {
      execute: 'progress.chain.execute',
      check: 'progress.chain.check',
      review: 'progress.chain.review',
    }

    /**
     * The word of one call line.
     *
     * The state decides first (a failed line says 没过 whatever role spoke it), then the
     * shipped mark, then the role — a finished `执行`, `检查` and `复核` are three different
     * verbs, so one `done` word would flatten the calls into a column of identical sentences.
     */
    function progressLogWord(row, t) {
      if (row.state !== 'done') return t(PROGRESS_LOG_STATE_KEY[row.state] === undefined ? 'progress.log.done' : PROGRESS_LOG_STATE_KEY[row.state])
      if (row.shipped === true) return t('progress.log.shipped')
      const chain = progressChainForLabel(row.role)
      return t(chain === undefined ? 'progress.log.done' : PROGRESS_LOG_ROLE_KEY[chain.key])
    }

    /**
     * The wall clock of one row's start, as a line prints it (`8:02`).
     *
     * Minutes are padded and hours are not: the column reads as a time, not as a table
     * cell, and a two-digit hour still fits the column.
     */
    function progressClockText(at) {
      const date = new Date(at)
      const hours = date.getHours()
      const minutes = date.getMinutes()
      if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return ''
      return `${hours}:${String(minutes).padStart(2, '0')}`
    }

    /**
     * The one control on a row: opens that child session, and only when the shell can.
     *
     * A capsule the shell cannot open is a plain mark rather than a button, so an
     * unopenable row cannot be clicked into the wrong session.
     * @param childId - the child session the row belongs to, when it has one.
     * @param props - translator, the open gate and the open callback.
     * @returns the capsule element.
     */
    function ProgressOpenPill(childId, props) {
      const label = props.t('progress.member.open')
      const known = typeof childId === 'string' && childId !== ''
      const openable = known && props.canOpen(childId)
      return h(openable ? 'button' : 'span', {
        className: 'gw-progress-open',
        type: openable ? 'button' : undefined,
        'data-gw-progress-open': known ? childId : undefined,
        title: label,
        'aria-label': label,
        onClick: openable ? () => props.openChild(childId) : undefined,
      }, label)
    }

    /**
     * One call, as a line under the node it belongs to.
     *
     * The line is the moment, the gate and the result. The gate is drawn as the chain's own
     * capsule when the call's role names one, because that word *is* the role (`memberLabel`
     * writes exactly those), and a role that names no slot keeps its word instead — a line
     * with a clock and a result and nobody's name would say less than the one it replaces.
     * The task name follows the gate: the node above names the leg, never the task, so this
     * is the only place a reader can see which task the call ran for. When the phase and the
     * role are the same word — a run with no plan tasks logs `规划 规划` — the name says
     * nothing and is dropped.
     * @param row - one story log row.
     * @param props - translator, the open gate and the open callback.
     * @param options - `pill` adds the capsule (only when the shell can open that child),
     *   `childId` names the child, `key` the React key.
     * @returns the row element.
     */
    function ProgressLogRow(row, props, options) {
      const t = props.t
      const slot = progressChainForLabel(typeof row.role === 'string' ? row.role : '')
      const line = []
      if (slot === undefined) {
        line.push(h('span', { key: 'role', className: 'gw-progress-log-role', 'data-gw-progress-log-role': true }, row.role))
      } else {
        line.push(h('span', {
          key: 'chain',
          className: 'gw-progress-call-chain',
          'data-gw-progress-task-chain': true,
        }, t(PROGRESS_CHAIN_LABEL_KEY[slot.key])))
      }
      if (row.title !== '' && row.title !== row.role) {
        line.push(h('span', { key: 'name', className: 'gw-progress-log-name', 'data-gw-progress-log-name': true }, row.title))
      }
      const cells = [
        h('span', { key: 'time', className: 'gw-progress-log-time', 'data-gw-progress-log-time': true },
          typeof row.at === 'number' ? progressClockText(row.at) : ''),
        h('span', { key: 'line', className: 'gw-progress-log-line', 'data-gw-progress-log-line': true }, line),
        h('span', { key: 'word', className: 'gw-progress-log-word', 'data-gw-progress-log-word': true }, progressLogWord(row, t)),
      ]
      if (options.pill === true && props.canOpen(options.childId) === true) {
        cells.push(h('span', { key: 'pill', className: 'gw-progress-log-pill' }, ProgressOpenPill(options.childId, props)))
      }
      // The result pictures a foreign child's call produced, drawn under the row that
      // produced them. Only a composition that injected an image reader draws them at
      // all; a host without one, and every row with no pictures, renders as before.
      if (props.imageCache !== undefined && Array.isArray(options.images) && options.images.length > 0) {
        cells.push(h(ProgressImageStrip, { key: 'images', images: options.images, cache: props.imageCache, t }))
      }
      return h('li', {
        key: options.key === undefined ? row.seq : options.key,
        className: 'gw-progress-log-row',
        'data-gw-progress-log-row': row.seq,
        'data-state': row.state,
      }, cells)
    }

    /** What a host without layout measured: no width, and every node at its default size. */
    const EMPTY_PANEL_MEASURE = { width: 0, sizes: {} }

    /** The reader's place before the first click: no node open, no wire traced. */
    const EMPTY_PANEL_OPENED = []

    /**
     * Read the real boxes off the page, once per draw.
     *
     * The space the page gave the figure is read from the graph's **parent**, not from the
     * graph itself: the graph's own width is the layout's output, so measuring it there would
     * only ever confirm the number it was given — and the figure is the box that scrolls when
     * the flow is wider than the column. Node heights come back with it: that is what keeps
     * the wires landing on the boxes a reader sees rather than on the defaults a first paint
     * had to guess.
     * @param graph - the `.gw-progress-graph` element, when the host rendered one.
     * @returns the column width and every node's measured box.
     */
    function measureProgressPanel(graph) {
      if (graph === null || graph === undefined) return EMPTY_PANEL_MEASURE
      if (typeof graph.querySelectorAll !== 'function' || typeof graph.getBoundingClientRect !== 'function') return EMPTY_PANEL_MEASURE
      const frameOf = (element) => {
        if (element === null || element === undefined || typeof element.getBoundingClientRect !== 'function') return undefined
        const rect = element.getBoundingClientRect()
        return rect.width > 1 ? rect : undefined
      }
      const host = frameOf(graph.parentElement) === undefined ? frameOf(graph) : frameOf(graph.parentElement)
      const width = host === undefined ? 0 : Math.round(host.width)
      const sizes = {}
      for (const element of Array.from(graph.querySelectorAll('[data-gw-progress-pnode]'))) {
        const id = typeof element.getAttribute === 'function' ? element.getAttribute('data-gw-progress-pnode') : undefined
        if (typeof id !== 'string' || id === '') continue
        if (typeof element.getBoundingClientRect !== 'function') continue
        const rect = element.getBoundingClientRect()
        if (!(rect.width > 1) || !(rect.height > 1)) continue
        sizes[id] = { w: Math.round(rect.width), h: Math.round(rect.height) }
      }
      if (width === 0 && Object.keys(sizes).length === 0) return EMPTY_PANEL_MEASURE
      return { width, sizes }
    }

    /**
     * Whether two measurements are the same draw.
     *
     * The redraw runs after every render and on every resize, so without this comparison a
     * settled page would keep re-rendering itself: an identical measurement has to be a
     * no-op, or the observer would feed its own output back in.
     */
    function samePanelMeasure(left, right) {
      if (left === right) return true
      if (left === undefined || right === undefined) return false
      if (left.width !== right.width) return false
      const one = Object.keys(left.sizes)
      const other = Object.keys(right.sizes)
      if (one.length !== other.length) return false
      for (const id of one) {
        const mine = left.sizes[id]
        const theirs = right.sizes[id]
        if (theirs === undefined || mine.w !== theirs.w || mine.h !== theirs.h) return false
      }
      return true
    }

    /**
     * The badge a card prints beside its word, or `''` when the word says it all.
     *
     * One card carries one: 汇总 says which draft the run actually shipped, because a run may
     * ship a second or a third one and the opened list marks the row it went out on. A task
     * says nothing — a retry inside a task is a second sub box, and that box's own label
     * already numbers it (`· 第 2 遍`) — and so do the five places of the run.
     * @param node - one panel node.
     * @param shipped - the draft number the gate shipped, when the run shipped one.
     * @param t - translator.
     * @returns the badge text, or `''` when this node carries none.
     */
    function progressPanelBadge(node, shipped, t) {
      if (node.kind !== 'summarize') return ''
      if (!Number.isFinite(shipped) || shipped <= 0) return ''
      return t('progress.flow.draft', { n: shipped })
    }

    /**
     * The all-rejected verdict, as rows of the summary node's call list.
     *
     * There is no card for this: the verdict belongs to the step it happened on, so it is
     * read where that step's calls are. Three lines, in the order a reader asks them — how
     * many drafts went in, which gate the last one stopped at, and the gate's own words. The
     * gate is named with the leg word the page already prints for it (`检查` / `复核`), so the
     * verdict adds no vocabulary of its own.
     * @param rejected - the verdict the summary node carries.
     * @param t - translator.
     * @returns one row per fact, in reading order.
     */
    function progressRejectedLines(rejected, t) {
      const gate = t(rejected.stage === 'check' ? 'progress.flow.check' : 'progress.flow.review')
      return [
        ['drafts', t('progress.final.rejected', { n: rejected.drafts })],
        ['stage', t('progress.final.rejectedStage', { stage: gate })],
        ['reason', t('progress.final.rejectedReason', { reason: rejected.reason })],
      ].map(([fact, text]) => h('li', {
        key: 'rejected:' + fact,
        className: 'gw-progress-node-rejected',
        'data-gw-progress-node-rejected': fact,
      }, text))
    }

    /** One edge's identity while the page draws it: the layout carries ids, not objects. */
    function panelEdgeKey(from, to) {
      return `${from}\u0000${to}`
    }

    /**
     * The nodes one traced node lights: itself, and every node it is wired to.
     *
     * The trace owns no data of its own. It is a reading of the edges the figure already
     * draws, so both sets below are derived from `graph.edges` and nothing else — no second
     * description of the run, and no new sentence on the page.
     * @param graph - the panel model.
     * @param traced - the id a click traced, or `undefined` when nothing is traced.
     * @returns every id to mark `active`.
     */
    function panelTraceNodes(graph, traced) {
      const lit = new Set()
      if (traced === undefined) return lit
      lit.add(traced)
      for (const edge of graph.edges) {
        if (edge.from === traced) lit.add(edge.to)
        if (edge.to === traced) lit.add(edge.from)
      }
      return lit
    }

    /**
     * The edges one traced node lights, keyed the way the drawn layout names them.
     *
     * Every other edge of the same figure is dimmed instead, so the picture keeps its
     * structure while the reader's own branch steps forward.
     * @param graph - the panel model.
     * @param traced - the id a click traced, or `undefined` when nothing is traced.
     * @returns the edges to mark `active`.
     */
    function panelTraceEdges(graph, traced) {
      const lit = new Set()
      if (traced === undefined) return lit
      for (const edge of graph.edges) {
        if (edge.from === traced || edge.to === traced) lit.add(panelEdgeKey(edge.from, edge.to))
      }
      return lit
    }

    /**
     * The picture cache one progress page keeps for foreign children's results.
     *
     * `uiConversation.imageUrl` resolves an attachment asynchronously (it reads the stored
     * bytes and hands back an object URL), so a thumbnail cannot be a pure render. This
     * cache owns that one read per attachment: `ensure` starts it once, `subscribe` lets the
     * page repaint when it lands, and a failure is remembered instead of being retried on
     * every repaint. It holds only the URL the conversation service owns; it never creates
     * or revokes one itself.
     * @param load - `(attachment) => Promise<string>`, the conversation face's reader.
     * @returns the cache.
     */
    function createProgressImageCache(load) {
      const urls = new Map()
      const failed = new Set()
      const pending = new Set()
      const listeners = new Set()
      let version = 0
      const notify = () => {
        version += 1
        for (const listener of [...listeners]) {
          try {
            listener()
          } catch {
            /* one listener's failure must not keep the rest from repainting */
          }
        }
      }
      return {
        get(attachmentId) {
          return urls.get(attachmentId)
        },
        failed(attachmentId) {
          return failed.has(attachmentId)
        },
        ensure(image) {
          if (typeof image !== 'object' || image === null) return
          const id = image.attachmentId
          if (typeof id !== 'string' || id === '' || urls.has(id) || failed.has(id) || pending.has(id)) return
          if (typeof load !== 'function') return
          let value
          try {
            value = load(image)
          } catch {
            failed.add(id)
            notify()
            return
          }
          // A reader that already has the URL (a cached face, or a test double) draws on the
          // same render; a promise is read once and repaints when it lands.
          if (typeof value === 'string') {
            if (value !== '') urls.set(id, value)
            else failed.add(id)
            return
          }
          pending.add(id)
          Promise.resolve(value)
            .then((url) => {
              if (typeof url === 'string' && url !== '') urls.set(id, url)
              else failed.add(id)
            })
            .catch(() => { failed.add(id) })
            .then(() => {
              pending.delete(id)
              notify()
            })
        },
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        snapshot() {
          return version
        },
      }
    }

    /**
     * The result pictures one call row carries, drawn under it.
     *
     * A subagent another entrance opened has no report of ours: its pictures are the only
     * durable thing it left the progress page, so they are drawn where its call is read —
     * the opened sheet, on the row itself. Three states per thumbnail, all honest:
     * `pending` while the conversation face reads the bytes, `ready` once the object URL
     * exists (the picture links to the original), and `failed` when the read refused — a
     * framed placeholder with the reason in its tooltip, never a broken `<img>`.
     * @param props - `images`, the cache, the translator.
     * @returns the strip.
     */
    function ProgressImageStrip(props) {
      const cache = props.cache
      const images = props.images
      // The subscription is the repaint: a resolved attachment calls notify(), and this read
      // of the version is what makes React render the URL the cache now holds.
      useSyncExternalStore(cache.subscribe, cache.snapshot)
      const items = []
      for (const image of images) {
        cache.ensure(image)
        const url = cache.get(image.attachmentId)
        const state = typeof url === 'string' ? 'ready' : cache.failed(image.attachmentId) ? 'failed' : 'pending'
        const label = typeof image.name === 'string' && image.name !== '' ? image.name : props.t('progress.panel.image')
        items.push(h('li', {
          key: image.attachmentId,
          className: 'gw-progress-image',
          'data-gw-progress-image': image.attachmentId,
          'data-state': state,
          title: state === 'failed' ? props.t('progress.panel.imageFailed') : label,
        }, typeof url === 'string'
          ? h('a', { href: url, target: '_blank', rel: 'noreferrer noopener' },
            h('img', { src: url, alt: label, loading: 'lazy' }))
          : null))
      }
      return h('ul', {
        className: 'gw-progress-images',
        'data-gw-progress-images': true,
        'aria-label': props.t('progress.panel.images'),
      }, items)
    }

    /** The DOM id of one node's opened call list: the node's own id, reused verbatim. */
    function progressPanelCallsId(id) {
      return `gw-progress-calls-${id}`
    }

    /**
     * One node's opened calls: the rows it declared, then the verdict when it carries one.
     *
     * The list belongs to the node that opened it, and holds the same rows wherever it is
     * drawn: always in the panel's own column under the figure (one sheet at every width),
     * because a floating list over cards lands on the neighbour and the layout will not
     * move a card out of its way (see {@link ProgressPanelSheet}). A row comes from the
     * page's one log line — the same `progressStoryLogRow` any other reading of that call
     * would use — and only the row the gate shipped carries the shipped mark.
     * @param node - one panel node.
     * @param props - translator, the open gate, the opener and the shipped row's `seq`.
     * @returns the list element.
     */
    function ProgressPanelCalls(node, props) {
      const rows = node.calls.map((member) => ProgressLogRow(
        progressStoryLogRow(member, props.shippedSeq !== undefined && member.seq === props.shippedSeq ? member : undefined),
        props,
        { key: `call:${member.seq}`, childId: member.childId, pill: true,
          // A foreign child carries its own result pictures; every other row has none,
          // so the sheet it was drawn in is exactly the sheet it was before.
          ...Array.isArray(member.images) && member.images.length > 0 ? { images: member.images } : { },
        },
      ))
      // The all-rejected verdict has no card of its own: it belongs to the step it happened
      // on, so it is read where that step's calls are.
      const verdict = node.rejected === undefined ? [] : progressRejectedLines(node.rejected, props.t)
      return h('ol', {
        key: 'calls',
        className: 'gw-progress-node-calls',
        'data-gw-progress-node-calls': node.id,
        id: progressPanelCallsId(node.id),
        'aria-label': props.t('progress.panel.list', { node: node.label }),
      }, [...rows, ...verdict])
    }

    /** The dictionary prefix of each row: the three step words, the three acceptance frames. */
    const PROGRESS_STEP_KEY = 'progress.step.'
    const PROGRESS_CHECK_KEY = 'progress.verify.'

    /**
     * The opened calls, drawn under the figure instead of on top of it: the sheet lists what
     * a node called, and — for a task or the plan — the progress that goes with it.
     *
     * A node's list used to float out from under its own box and land on the card beside
     * it. So the list leaves the figure altogether and is drawn in the panel's own column,
     * right after the figure — where it can push the page down but never cross a rectangle
     * it did not draw, and where the dock's button stays in front of it rather than under it.
     *
     * Nothing in the list changes with the box that carries it: the same rows from the same
     * renderer, the same verdict lines, the same ids the node's `aria-controls` names. Each
     * opened node is named by the card's own word, because the figure may be out of sight by
     * the time the list is read, and one control puts the whole thing away — the second way
     * into the toggle a node click already owns.
     * The plan opens one group that carries every task card's own bar: that is what "点规划看全
     * 子任务" asks for — the whole fork's progress at once, without hunting each card on the
     * figure. A task opens its own bar and its calls: its progress, then what it called.
     * @param nodes - the opened nodes that have something to show, in the order they opened.
     * @param props - translator, the row props, the task cards and the close handler.
     * @returns the sheet element.
     */
    function ProgressPanelSheet(nodes, props) {
      const names = nodes.map((node) => node.label).filter((label) => label !== '').join('、')
      return h('div', {
        className: 'gw-progress-sheet',
        'data-gw-progress-sheet': true,
        role: 'region',
        'aria-label': props.t('progress.panel.calls') + (names === '' ? '' : '：' + names),
        // No inline height: the sheet grows with what it carries, so opening a node never
        // stretches a tall empty box under the figure.
      },
      h('div', { key: 'head', className: 'gw-progress-sheet-head' },
        h('span', { key: 'title', className: 'gw-progress-sheet-title' }, props.t('progress.panel.calls')),
        h('button', {
          key: 'hide',
          type: 'button',
          className: 'gw-progress-sheet-hide',
          'data-gw-progress-sheet-hide': true,
          onClick: props.onSheetClose,
        }, props.t('progress.panel.collapse'))),
      nodes.map((node) => h('div', { key: `calls:${node.id}`, className: 'gw-progress-sheet-group' },
        h('p', { key: 'node', className: 'gw-progress-sheet-node' }, node.label),
        node.kind === 'plan' ? ProgressPanelTaskList(props.tasks, props) : null,
        ProgressPanelSteps(node, props.t),
        node.calls.length > 0 || node.rejected !== undefined ? ProgressPanelCalls(node, props) : null)))
    }

    /**
     * Every task card's progress, in plan order: the plan capsule's answer.
     *
     * One row per task — its name, its own state word, and the same three-step bar the card
     * draws — so a reader can see the whole fork's progress in one place. It reads the model's
     * task nodes themselves, so the list and the figure can never disagree.
     * @param tasks - the figure's task nodes, in the order the plan declared them.
     * @param props - translator (the only prop this list needs).
     * @returns the list, or `null` when the plan declared no task.
     */
    function ProgressPanelTaskList(tasks, props) {
      if (!Array.isArray(tasks) || tasks.length === 0) return null
      const t = props.t
      return h('ul', {
        key: 'tasks',
        className: 'gw-progress-sheet-tasks',
        'data-gw-progress-sheet-tasks': true,
        'aria-label': t('progress.panel.tasks', { count: tasks.length }),
      }, tasks.map((task) => h('li', {
        key: task.id,
        className: 'gw-progress-sheet-task',
        'data-gw-progress-sheet-task': task.id,
      }, [
        h('span', { key: 'word', className: 'gw-progress-sheet-task-word', title: task.label }, task.label),
        h('span', { key: 'state', className: 'gw-progress-sheet-task-state' },
          t(PROGRESS_PLAN_KEY[task.state] === undefined ? 'progress.plan.waiting' : PROGRESS_PLAN_KEY[task.state])),
        ProgressPanelSteps(task, t),
      ])))
    }

    /**
     * The little bar one task card carries: one block per step the task walked.
     *
     * The steps are decoration looked up on the model by node id, not lines of the mermaid
     * text: they say how far the task got, not which task it is, and the text is the structure.
     * Each block is filled by the same state vocabulary every other mark on the page uses, with
     * its own word as the tooltip; the bar takes the card's whole width, so a finished task
     * reads full rather than half-lit. The row is `aria-hidden`, so the card's spoken label
     * stays the one short sentence a screen reader hears.
     * @param node - one panel node.
     * @param t - translator.
     * @returns the bar, or `null` when this card walks no step yet.
     */
    function ProgressPanelSteps(node, t) {
      const steps = node.steps
      if (!Array.isArray(steps) || steps.length === 0) return null
      return h('span', {
        key: 'steps',
        className: 'gw-progress-pnode-steps',
        'data-gw-progress-pnode-steps': 'steps',
        title: t('progress.panel.rings'),
        'aria-hidden': 'true',
      }, steps.map((step) => h('span', {
        key: step.key,
        className: 'gw-progress-block',
        'data-gw-progress-block': step.key,
        'data-state': step.state,
        title: t(PROGRESS_STEP_KEY + step.key),
      })))
    }

    /**
     * The three acceptance frames the acceptance card carries: 账面验 · 真机验 · 用户视角验.
     *
     * The same decoration rule as the bar: colour is the state, the word is the tooltip, and
     * the row is `aria-hidden` so the card keeps its one short spoken sentence. Each dot also
     * carries its frame's name as a hook, so a reader of the DOM can tell which frame failed.
     * @param node - one panel node.
     * @param t - translator.
     * @returns the frames' row, or `null` when this card carries none.
     */
    function ProgressPanelChecks(node, t) {
      const list = node.checks
      if (!Array.isArray(list) || list.length === 0) return null
      return h('span', {
        key: 'checks',
        className: 'gw-progress-pnode-lights',
        'data-gw-progress-pnode-lights': 'checks',
        title: t('progress.panel.checks'),
        'aria-hidden': 'true',
      }, list.map((check) => h('span', {
        key: check.key,
        className: 'gw-progress-check',
        'data-gw-progress-check': check.key,
        'data-gw-progress-accept-grid': check.key,
        'data-state': check.state,
        title: t(PROGRESS_CHECK_KEY + check.key),
      })))
    }

    /**
     * One card of the figure.
     *
     * The visible text is the step's own word, or a task's title, or a sub box's call, plus
     * the badge when one is due. Under it sits the second row: a task's three-step bar, or
     * 验收's three acceptance frames. Everything else is colour and a spoken state word — the page adds no
     * sentence to a card.
     *
     * The body is the card's control whenever it has something to open — a real `button`, so
     * Enter and Space reach it — and a plain `div` when it has nothing, which is the same rule
     * the page always had: a mark is not a control. One click does the two readings this page
     * offers: it opens (or closes) the calls, and it lights (or drops) the wires that touch
     * this card. The trace is not a second control, so a card with nothing to open still
     * answers a pointer and gets no button of its own.
     *
     * Where the opened list is drawn depends on the width, and only on that: on the card
     * itself while there is room beside it, in the page's sheet under the figure when there
     * is not (`props.sheet`). The click that opens it is the same click either way, so the
     * card's own behaviour does not change with the window.
     * @param node - one panel node.
     * @param box - its laid-out box; `box.column` is the column the text put it in.
     * @param props - translator, the open and trace state, the handlers and the row props.
     * @returns the node element.
     */
    function ProgressPanelNode(node, box, props) {
      const t = props.t
      const badge = progressPanelBadge(node, props.shippedDraft, t)
      const stateWord = t(PROGRESS_PLAN_KEY[node.state] === undefined ? 'progress.plan.waiting' : PROGRESS_PLAN_KEY[node.state])
      const spokenName = [node.label, badge, stateWord].filter((part) => part !== '').join(' ')
      const open = props.opened.indexOf(node.id) !== -1
      const traced = props.tracedNodes.has(node.id)
      const onClick = () => props.onNodeClick(node.id)
      const subtask = node.subtask === undefined || node.subtask === null ? undefined : node.subtask
      const badgeSpan = badge === '' ? null : h('span', {
        key: 'badge',
        className: 'gw-progress-pnode-badge',
        'data-gw-progress-pnode-badge': true,
      }, badge)
      // A capsule keeps its word alone on the line and puts the badge under it: 汇总 and a
      // draft number do not fit one 88 px pill, and a card that cuts its own title to `汇` is
      // worse than a card that is one row taller.
      const capsule = node.kind !== 'task' && node.kind !== 'sub'
      const main = h('span', { key: 'main', className: 'gw-progress-pnode-main' }, [
        h('span', { key: 'dot', className: 'gw-progress-pnode-dot', 'aria-hidden': 'true' }),
        h('span', {
          key: 'word',
          className: 'gw-progress-pnode-word',
          'data-gw-progress-pnode-word': true,
          title: node.label,
        }, node.label),
        capsule ? null : badgeSpan,
      ])
      const detail = capsule && badgeSpan !== null
        ? h('span', { key: 'detail', className: 'gw-progress-pnode-detail' }, badgeSpan)
        : null
      const parts = [main, detail, ProgressPanelSteps(node, t), ProgressPanelChecks(node, t)]
      return h('li', {
        key: node.id,
        className: 'gw-progress-pnode',
        'data-gw-progress-pnode': node.id,
        'data-kind': node.kind,
        // The column the text decided, not a number the model guessed at: the figure is laid
        // out from the mermaid source, so the drawn level is the layout's own.
        'data-level': String(box.column),
        'data-state': node.state,
        'data-current': node.current ? 'true' : 'false',
        ...node.current ? { 'aria-current': 'step' } : {},
        ...subtask === undefined ? {} : {
          // A branch without a plan number still belongs to a card: `taskId` is `u1`
          // then, so the marker carries the owner instead of vanishing. Without it the
          // DOM names the call but not the card it hangs under.
          'data-task': subtask.taskNumber === undefined ? subtask.taskId : String(subtask.taskNumber),
          'data-subtask': String(subtask.seq),
        },
        ...traced ? { 'data-trace': 'active' } : {},
        // Position and width come from the layout; the height is left to the box, so what
        // the page measures next is what a reader is really looking at.
        style: { left: `${box.x}px`, top: `${box.y}px`, width: `${box.w}px` },
        'aria-label': spokenName,
        // A card that carries a button answers the click on that button; a card that does
        // not is still the thing a reader points at, so the trace lives on the mark itself.
        ...node.openable ? {} : { onClick },
      },
      node.openable
        ? h('button', {
          key: 'body',
          type: 'button',
          className: 'gw-progress-pnode-body',
          'data-gw-progress-pnode-open': node.id,
          'aria-label': spokenName,
          'aria-expanded': open,
          'aria-controls': progressPanelCallsId(node.id),
          // The affordance is discoverable only where there is a line to read.
          ...props.linked.has(node.id) ? { title: t('progress.panel.trace') } : {},
          onClick,
        }, parts)
        : h('div', { key: 'body', className: 'gw-progress-pnode-body' }, parts),
      // The list is never the node's to draw: it lives in the sheet under the
      // figure, where it cannot land on the card beside this one. The node keeps the two
      // attributes that say what it opened; where that list lives is the page's business.
      // WHY the node draws nothing: the floating box a node used to draw over its own card
      // measured over the neighbour at desktop width (one open list over 2 cards, four over
      // 9). The sheet is in the page flow so it can only push the page down, never across
      // a card — the same box both widths now share.
      open && props.sheet !== true ? ProgressPanelCalls(node, props) : null)
    }

    /**
     * The page's manual, folded away: five short sentences behind one question mark.
     *
     * Only while a node is opened (traced !== undefined): a lit wire is a wire the reader's
     * own click lit, a dimmed wire is one it did not touch, the little blocks are a task
     * card's three steps, the three dots are the run's three acceptance frames, and a dimmed
     * mark only ever says the event stream has not reached that step yet — never that it
     * failed. Folded into a closed `<details>` so the first screen is the figure, not a
     * paragraph the operator has to scroll past; the copy is still in the page flow once
     * opened, so a phone wraps it instead of covering a card.
     * @param t - translator.
     * @returns the folded manual element.
     */
    function ProgressPanelLegend(t) {
      const item = (key, mark) => h('li', { key, className: 'gw-progress-legend-item' }, [mark, h('span', { key: 'word' }, t(key))])
      const help = t('progress.panel.legend.help')
      return h('details', {
        key: 'legend-box',
        className: 'gw-progress-legend-box',
        'data-gw-progress-legend-box': true,
      }, [
        h('summary', {
          key: 'summary',
          className: 'gw-progress-legend-help',
          'data-gw-progress-legend-help': true,
          'aria-label': help,
          title: help,
        }, '?'),
        h('ul', {
          key: 'legend',
          className: 'gw-progress-legend',
          'data-gw-progress-legend': true,
        }, [
          item('progress.panel.legend.traced', h('span', { key: 'mark', className: 'gw-progress-legend-wire', 'data-trace': 'active', 'aria-hidden': 'true' })),
          item('progress.panel.legend.untraced', h('span', { key: 'mark', className: 'gw-progress-legend-wire', 'data-trace': 'dim', 'aria-hidden': 'true' })),
          item('progress.panel.legend.rings', h('span', { key: 'mark', className: 'gw-progress-legend-block', 'aria-hidden': 'true' })),
          item('progress.panel.legend.checks', h('span', { key: 'mark', className: 'gw-progress-legend-dot', 'aria-hidden': 'true' })),
          item('progress.panel.legend.pending', h('span', { key: 'mark', className: 'gw-progress-legend-dot', 'data-state': 'pending', 'aria-hidden': 'true' })),
        ]),
      ])
    }

    /**
     * The graph itself: the wire layer, and the nodes it is drawn behind.
     *
     * The picture is laid out from the mermaid text the graph carries, so what a reader sees
     * and what any other reader can parse are one graph. The layer is always present, even
     * before anything was measured — an `svg` holding only the arrow head is the honest
     * drawing of "no line was measured yet", and adding the layer later would make the page
     * jump once on a real session. Every wire points: the arrow says which step follows
     * which, and it is drawn in the border token because direction is structure, never state.
     *
     * The figure is wrapped in its own scroll box: the run is left to right at every width, so
     * a phone scrolls the picture instead of folding it into a column — and the page itself
     * never scrolls sideways. The box only grows when a card's calls are open, because the
     * list floats under its card and the clip would otherwise be the one thing that eats it.
     *
     * The graph is also the page's "never mind" target: a click on the empty figure drops the
     * trace, while a click that bubbled up from a card is left to that card.
     * @param graph - the panel model.
     * @param layout - the computed layout of `parsePanelMermaid(graph.mermaid)`.
     * @param graphRef - the ref the measurement reads and the observer watches.
     * @param props - translator, the open and trace state, the handlers and the row props.
     * @returns the graph element.
     */
    function ProgressPanelGraph(graph, layout, graphRef, props, runName) {
      // The picture is laid out from the text, so a parsed id is translated back to the
      // model's own before anything is looked up: the DOM then agrees with the model.
      const boxes = new Map(layout.nodes.map((box) => [panelModelIdFor(box.id), box]))
      const kinds = new Map(graph.edges.map((edge) => [panelEdgeKey(edge.from, edge.to), edge.kind]))
      const nodes = graph.nodes.filter((node) => boxes.has(node.id))
      // A node only carries the trace's tooltip when it has a wire to light.
      const linked = new Set()
      for (const edge of graph.edges) {
        linked.add(edge.from)
        linked.add(edge.to)
      }
      const nodeProps = { ...props, linked }
      return h('div', {
        className: 'gw-progress-figure',
        'data-gw-progress-figure': true,
        role: 'region',
        tabIndex: 0,
        'aria-label': props.t('progress.panel.viewport', { run: runName }),
      },
      h('div', {
        className: 'gw-progress-graph',
        'data-gw-progress-graph': true,
        'data-gw-progress-source': graph.mermaid,
        'aria-label': props.t('progress.panel.graph', { run: runName }),
        role: 'group',
        ref: graphRef,
        style: { width: `${layout.width}px`, height: `${layout.height}px` },
        onClick: props.onBackgroundClick,
      },
      h('svg', {
        className: 'gw-progress-wires',
        'data-gw-progress-wires': true,
        'aria-hidden': 'true',
        viewBox: `0 0 ${layout.width} ${layout.height}`,
      },
      h('defs', { key: 'defs' }, h('marker', {
        id: 'gw-progress-arrow',
        markerWidth: 8,
        markerHeight: 8,
        refX: 7,
        refY: 4,
        orient: 'auto',
        markerUnits: 'userSpaceOnUse',
      }, h('path', { d: 'M0 0 L8 4 L0 8 Z', fill: 'var(--dsw-alias-border-l2, currentColor)' }))),
      layout.edges.map((edge, index) => {
        const from = panelModelIdFor(edge.from)
        const to = panelModelIdFor(edge.to)
        const key = panelEdgeKey(from, to)
        return h('path', {
          key: `edge:${index}`,
          'data-gw-progress-edge': true,
          'data-from': from,
          'data-to': to,
          'data-kind': kinds.get(key),
          // No trace, no mark: an untraced figure says nothing about a reading nobody made.
          ...props.traced === undefined ? {} : { 'data-trace': props.tracedEdges.has(key) ? 'active' : 'dim' },
          'marker-end': 'url(#gw-progress-arrow)',
          d: edge.d,
        })
      })),
      h('ol', { className: 'gw-progress-pnodes', 'data-gw-progress-pnodes': true },
        nodes.map((node) => ProgressPanelNode(node, boxes.get(node.id), nodeProps)))))
    }


    /**
     * The Guardian's whole visible surface: one square in the header's top right.
     *
     * The monitor's state is the square's colour — green while it is watching — and its
     * state word is the square's spoken name and its tooltip, so the mark still says what
     * the monitor is doing without a band, a panel or a tile. Nothing opens on a click: the
     * square is a mark, not a control, so no block ever lands over the figure and no card
     * is squeezed to make room. The liveness budget and the number of interventions ride
     * in the tooltip only, which costs no layout and tints nothing.
     * @param guardian - the run's recorded Guardian lifecycle, when the stream wrote one.
     * @param t - translator.
     * @returns the square, or `null` when no monitor was recorded.
     */
    function ProgressGuardianLight(guardian, t) {
      if (guardian === undefined || guardian === null || guardian.started !== true) return null
      const findings = Array.isArray(guardian.findings) ? guardian.findings : []
      const state = guardian.ended === true
        ? (guardian.cancelled === true ? 'cancelled' : 'finished')
        : (guardian.armed === true ? 'active' : 'disarmed')
      const statusKey = state === 'active'
        ? 'progress.guardian.active'
        : state === 'disarmed'
          ? 'progress.guardian.disarmed'
          : state === 'cancelled'
            ? 'progress.guardian.cancelled'
            : 'progress.guardian.finished'
      const budgetMs = Number(guardian.budgetMs)
      const seconds = Number.isFinite(budgetMs) && budgetMs > 0 ? Math.round(budgetMs / 1000) : 0
      const said = `${t('progress.guardian.title')} · ${t(statusKey)}`
      return h('span', {
        className: 'gw-progress-guardian',
        'data-gw-progress-guardian': true,
        'data-state': state,
        role: 'status',
        'aria-label': said,
        title: `${said} · ${t('progress.guardian.budget', { seconds })} · ${t('progress.guardian.count', { count: findings.length })}`,
      })
    }


    /** The step sentence under the title: the step the run is on, and the remainder when measured. */
    function progressPanelHeadline(graph, t) {
      const step = t('progress.panel.step', { at: graph.headline.at, total: graph.headline.total })
      const eta = graph.headline.eta
      if (eta === undefined) return step
      return `${step} · ${t('progress.panel.eta', { time: progressPanelDuration(eta.ms, t) })}`
    }

    /** The task sentence under the step sentence: how many task cards the figure draws, apart from the steps. */
    function progressPanelTaskLine(graph, t) {
      // A one-task run printed "1 tasks in the figure": plural shapes need a singular one.
      return graph.headline.taskCount === 1
        ? t('progress.panel.tasksOne')
        : t('progress.panel.tasks', { count: graph.headline.taskCount })
    }

    /**
     * How the estimate was obtained, as the sentence's tooltip.
     *
     * The visible line never says it: a reader who wants to know what the number rests on
     * asks for it, and a reader who does not is not made to read a method statement under
     * every run. Absent, like the estimate itself, when nothing was measured.
     */
    function progressPanelEtaTitle(graph, t) {
      const eta = graph.headline.eta
      if (eta === undefined) return undefined
      // The first estimate of a run rests on one level, and "from the 1 finished levels"
      // is the shape it printed then. One basis unit has its own sentence.
      return eta.basis === 1
        ? t('progress.panel.etaBasisOne')
        : t('progress.panel.etaBasis', { n: eta.basis })
    }

    /** The stuck line's one sentence, in the shape its verdict calls for. */
    function progressPanelStuckText(stuck, t) {
      if (stuck.kind === 'failed') return t('progress.panel.stuck.failed', { at: stuck.at, role: stuck.role, n: stuck.attempt })
      if (stuck.kind === 'blocked') return t('progress.panel.stuck.blocked', { at: stuck.at })
      return t('progress.panel.stuck.rejected', { at: stuck.at, n: stuck.drafts })
    }

    /**
     * One row of the duty roster: a foreign child, its three-state word, and what it left.
     *
     * The body is a control only when there is something to open — a picture it produced, or
     * a child session the shell can show. A row with neither is a mark, exactly as a node with
     * nothing to open is; the roster adds no sentence about it.
     * @param row - one roster row.
     * @param props - translator, the opened rows, the toggle, the open gate and the pictures.
     * @returns the row element.
     */
    function ProgressDutyRow(row, props) {
      const t = props.t
      const open = props.opened.indexOf(row.id) !== -1
      const canOpenChild = row.childId !== '' && props.canOpen(row.childId)
      const hasImages = props.imageCache !== undefined && row.images.length > 0
      const title = row.title === '' ? t('progress.roster.untitled') : row.title
      const kind = row.label === '' ? t('progress.roster.row') : row.label
      const openable = canOpenChild || hasImages
      const body = h(openable ? 'button' : 'div', {
        className: 'gw-progress-duty-body',
        type: openable ? 'button' : undefined,
        'data-gw-progress-duty-open': openable ? row.id : undefined,
        'aria-expanded': openable ? (open ? 'true' : 'false') : undefined,
        onClick: openable ? () => props.onToggle(row.id) : undefined,
      },
      h('span',{  key: 'dot', className: 'gw-progress-duty-dot', 'aria-hidden': 'true' }),
      h('span',{  key: 'copy', className: 'gw-progress-duty-copy' },
        h('span',{  key: 'label', className: 'gw-progress-duty-label', title, 'data-gw-progress-duty-title': true }, title),
        h('span',{  key: 'kind', className: 'gw-progress-duty-kind', 'data-gw-progress-duty-kind': true }, kind)),
      h('span',{  key: 'time', className: 'gw-progress-duty-time' },
        row.startedAt === undefined ? '' : progressClockText(row.startedAt)),
      h('span',{  key: 'state', className: 'gw-progress-duty-state', 'data-gw-progress-duty-state': row.state },
        t(PROGRESS_DUTY_STATE_KEY[row.state])))
      const detail = open && openable
        ? h('div', {
          key: 'detail',
          className: 'gw-progress-duty-detail',
          'data-gw-progress-duty-detail': row.id,
        },
        canOpenChild
          ? h('div',{  key: 'meta', className: 'gw-progress-duty-meta' }, ProgressOpenPill(row.childId, props))
          : null,
        hasImages
          ? h(ProgressImageStrip,{  key: 'images', images: row.images, cache: props.imageCache, t })
          : null)
        : null
      return h('li', {
        key: row.id,
        className: 'gw-progress-duty-row',
        'data-gw-progress-duty-row': row.id,
        'data-state': row.state,
      }, [body, detail])
    }

    /**
     * The duty roster: what a conversation that never ran the workflow really holds.
     *
     * No 起点, no 规划, no 汇总, no 验收 frames, no 终点, no step sentence and no verdict:
     * none of those is a fact this conversation reported. What is real is the list — one row
     * per foreign child, three states, and each row opening onto its own pictures and its own
     * session (2026-11-29, session 22444718).
     * @param rows - the roster rows, oldest first.
     * @param props - translator, the opened rows, the toggle, the open gate and the pictures.
     * @returns the roster element.
     */
    function ProgressDutyRoster(rows, props) {
      return h('div',{  className: 'gw-progress-roster', 'data-gw-progress-roster': true },
        h('header',{  className: 'gw-progress-roster-head', 'data-gw-progress-roster-head': true },
          h('span',{  className: 'gw-progress-roster-title', 'data-gw-progress-roster-title': true }, props.t('progress.roster.title'))),
        rows.length === 0
          ? h('p',{  className: 'gw-progress-roster-empty', 'data-gw-progress-roster-empty': true },
            props.t('progress.roster.empty'))
          : h('ul', {
            className: 'gw-progress-duty',
            'data-gw-progress-duty': true,
            'aria-label': props.t('progress.roster.title'),
          }, rows.map((row) => ProgressDutyRow(row, props))))
    }

    /**
     * The house-rule line: one sentence when a foreign child worked while the switch was on.
     *
     * The rule itself is a prompt instruction and cannot veto a tool call, so the plugin's
     * honest half is this after-the-fact mark: `src/external.ts` records the bypass on the
     * standalone run it draws for that child, and this line says so above the figure. The
     * row the child already owns is not renamed and no card is recoloured — the bypass is
     * one sentence, not a second verdict on work the run never did.
     * @param violations - the run's recorded violations, if any.
     * @param t - translator.
     * @returns the line, or `null` when nothing was recorded.
     */
    function ProgressHouseRuleNotice(violations, t) { 
      if (!Array.isArray(violations) || violations.length === 0) return null
      const names = violations
        .map((violation) => (violation !== null && typeof violation === 'object' && typeof violation.label === 'string' ? violation.label : ''))
        .filter((label) => label !== '')
        .join('、')
      return h('p',{ 
        className: 'gw-progress-house-rule',
        'data-gw-progress-house-rule': true,
        role: 'status',
        'aria-atomic': 'true',
        ...names === '' ? {} :{  title: names },
      }, t('progress.houseRule.violation',{  count: violations.length }))
    }

    /**
     * The "进度" view: one task panel.
     *
     * The page is the run, read top to bottom:
     *
     * - the **header**: the run's own name, the five-state chip and — when the stream
     *   recorded liveness monitoring — the Guardian's square at the right edge, on one row;
     *   under them one sentence, which step the run is on and, when it can be measured, what
     *   is left;
     * - the **graph**: every step, every plan task it walked, and the edges between them,
     *   laid out from the mermaid text the container carries;
     * - the **opened calls**: one sheet under the figure at every width (after the figure,
     *   before the stuck line), so an opened list only pushes the page down;
     * - the **stuck line**, and only while the run really is stuck;
     * - the **dock**: one button that fills the input box, or nothing.
     *
     * The page prints no number the events did not report — no percentage, no pass rate — and
     * the single estimate it does print says in its tooltip what it rests on. Two readings
     * are the reader's own: opening a node's calls, and lighting the wires that touch it.
     * Neither one writes, sends, or fetches anything; the dock's button is the only control
     * that reaches another surface, and it stops at the input box.
     * @param props - slot props.
     * @returns the tab element.
     */
    function ProgressView(props) {
      const t = guardedTranslator(props.t, typeof props.progressT === 'function' ? props.progressT : translator(FALLBACK_LOCALE))
      const snapshot = props.useWorkflowProgress === undefined ? EMPTY_PROGRESS_SNAPSHOT : props.useWorkflowProgress((value) => value)
      const run = snapshot === undefined ? undefined : snapshot.activeRun
      // A run the foreign-child bridge opened holds no workflow: the page draws the roster
      // instead of a skeleton nobody walked (2026-11-29, session 22444718).
      const duty = progressRunIsDutyRoster(run)
      // `t` belongs in the dependency list: the leg words and the mermaid text are resolved
      // into the model, so a locale switch has to build a new model or the graph would keep
      // the old language until the run changed.
      const graph = useMemo(
        () => (run === undefined || duty ? undefined : derivePanelGraph(run, t)),
        [run, t, duty],
      )
      // One picture cache for this page's foreign children, keyed by the face the
      // composition injected: a host without an image reader gets no cache, and the sheet
      // then draws no picture at all — an unchanged page, not a dead thumbnail.
      const imageCache = useMemo(
        () => (typeof props.imageUrl === 'function' ? createProgressImageCache(props.imageUrl) : undefined),
        [props.imageUrl],
      )
      // The one stateful thing on the page: whether *this* render already filled the box.
      const [filled, setFilled] = useState(false)
      // The other two are the reader's place: which nodes are open, and which node's wires
      // are being read. Both are this page's alone — they survive no reload and say nothing
      // to the session.
      const [opened, setOpened] = useState(EMPTY_PANEL_OPENED)
      const [traced, setTraced] = useState(undefined)
      // The roster's own reading: every foreign child of this conversation, oldest first,
      // and the one click that opens its pictures and its session.
      const dutyRows = duty ? progressDutyRoster(snapshot.runs) : undefined
      const dutyProps = duty
        ? {
          t,
          opened,
          onToggle: (id) => {
            setOpened((current) => (current.indexOf(id) === -1 ? [...current, id] : current.filter((entry) => entry !== id)))
          },
          canOpen: (childId) => typeof props.canOpen === 'function' && props.canOpen(childId) === true,
          openChild: (childId) => {
            if (typeof props.openChild === 'function') props.openChild(childId)
          },
          imageCache,
        }
        : undefined
      // There is no third piece of state: the monitor's mark is a square that opens
      // nothing, so no reader's click changes the header's height.
      const graphRef = useRef(null)
      const [measure, setMeasure] = useState(EMPTY_PANEL_MEASURE)
      // The list no longer depends on the width: both widths share the sheet under the
      // figure, so there is no breakpoint state to keep in step with the window.
      // WHY removed: `narrow` existed only to pick the box; one box needs no picker.
      // Rotation and resize need no listener for this: the sheet is in the page flow.
      // One draw per render, plus the two things that move the boxes the wires land on: a
      // container resize (a sidebar toggle does not resize the window) and a window resize.
      // An unchanged measurement is not a render, so the observer cannot feed itself.
      useEffect(() => {
        const host = graphRef === null || graphRef === undefined ? undefined : graphRef.current
        const draw = () => {
          const next = measureProgressPanel(host)
          setMeasure((current) => (samePanelMeasure(current, next) ? current : next))
        }
        draw()
        const ResizeObserverFace = globalThis.ResizeObserver
        const observer = host !== null && host !== undefined && typeof ResizeObserverFace === 'function'
          ? new ResizeObserverFace(draw)
          : undefined
        if (observer !== undefined) observer.observe(host)
        const view = globalThis
        if (typeof view.addEventListener === 'function') view.addEventListener('resize', draw)
        return () => {
          if (observer !== undefined) observer.disconnect()
          if (typeof view.removeEventListener === 'function') view.removeEventListener('resize', draw)
        }
      })
      // The sheet is the one box at every width, so no listener has to move the list
      // when the window narrows or widens. The initial reading stays the render's own.

      // The picture is laid out from its own mermaid text, which is why the figure a reader
      // sees and the structure anything else can read cannot disagree. Before the first
      // measurement the default sizes stand in, so a host without layout still renders.
      const parsed = graph === undefined ? undefined : parsePanelMermaid(graph.mermaid)
      // Which cards are two rows tall is a fact about the model, looked up by id: neither the
      // lights nor the shipped draft are in the text, so the layout is told about them instead
      // of reading them off it. The badge's own predicate is the one the card prints it with.
      const floors = new Map()
      if (graph !== undefined) {
        for (const node of graph.nodes) {
          if ((Array.isArray(node.steps) && node.steps.length > 0) || (Array.isArray(node.checks) && node.checks.length > 0)) {
            floors.set(node.id, PANEL_LIGHT_HEIGHT)
            continue
          }
          if (progressPanelBadge(node, graph.final === undefined ? undefined : graph.final.draft, t) === '') continue
          floors.set(node.id, PANEL_BADGE_ROW_HEIGHT)
        }
      }
      const layout = parsed === undefined
        ? undefined
        : layoutPanelGraph(parsed, measure.sizes, measure.width > 0 ? measure.width : PANEL_DEFAULT_WIDTH, floors)
      // One click, two readings: a node that has calls opens (or closes) them, and any node
      // lights (or drops) the wires that touch it — the trace is a way to read the lines the
      // figure already draws, not a second thing to look at.
      const onNodeClick = (id) => {
        setOpened((current) => (current.indexOf(id) === -1 ? [...current, id] : current.filter((entry) => entry !== id)))
        setTraced((current) => (current === id ? undefined : id))
      }
      // The empty part of the figure is the "never mind" target. A click that bubbled up from
      // a node is that node's, so the container only acts when the click landed on itself.
      const onBackgroundClick = (event) => {
        if (event !== undefined && event !== null && event.target !== event.currentTarget) return
        setTraced(undefined)
      }
      // The sheet's one control is the same toggle a node answers: every opened list closes
      // and the trace drops, which is what tapping each of those nodes again would do. A
      // phone reader who scrolled past the card can still put the list away from here.
      const onSheetClose = () => {
        setOpened(EMPTY_PANEL_OPENED)
        setTraced(undefined)
      }
      const panelProps = graph === undefined || layout === undefined ? undefined : {
        t,
        // Where the opened lists are drawn: always in the sheet under the figure.
        // WHY one box for both widths: the floating list that a node draws over its own
        // card lands on the neighbour card at any width where cards sit close together.
        // The narrow sheet already proved itself at 390/360 (intersection 0 with every
        // card and with the dock): reuse it everywhere instead of keeping a second box
        // that only works when the neighbours happen to be far apart. A wide window keeps
        // its three-column layout; only the opened calls move out of the figure.
        sheet: true,
        canOpen: (childId) => typeof props.canOpen === 'function' && props.canOpen(childId) === true,
        openChild: (childId) => {
          if (typeof props.openChild === 'function') props.openChild(childId)
        },
        // The row the gate shipped, by `seq`: the opened list marks it 交卷 and no other row.
        shippedSeq: graph.final === undefined ? undefined : graph.final.seq,
        // …and its draft number, which is the one badge the figure prints (on 汇总).
        shippedDraft: graph.final === undefined ? undefined : graph.final.draft,
        opened,
        traced,
        tracedNodes: panelTraceNodes(graph, traced),
        tracedEdges: panelTraceEdges(graph, traced),
        onNodeClick,
        onBackgroundClick,
        onSheetClose,
        // Every task card, for the plan's own answer: tapping 规划 lists them all with the
        // same bar each card draws.
        tasks: graph.nodes.filter((node) => node.kind === 'task'),
        // The opened list also draws the result pictures a row carries (a foreign
        // child's own pictures). Absent when this composition injected no reader.
        imageCache,
      }
      // Only what a reader could open is carried into the sheet: a node that declares nothing
      // has no list, so tapping one asks for lines that do not exist and the sheet stays away.
      const sheetNodes = graph === undefined
        ? []
        : opened
          .map((id) => graph.nodes.find((node) => node.id === id && node.openable))
          .filter((node) => node !== undefined)
      const sheet = panelProps !== undefined && sheetNodes.length > 0
        ? ProgressPanelSheet(sheetNodes, panelProps)
        : null
      // Opening a node writes no scroll: the sheet stands in the page's own flow under the
      // figure, so a click grows the page downwards and leaves the reader's place where it
      // was. Scrolling the column onto the sheet (the old reveal) pulled the figure off the
      // top of the screen — the operator's "点节点不跳顶" (2026-11-29).

      // The dock's button is the only thing the `conversation` service is needed for: with no
      // way to write the box, the page offers no button instead of one that would do nothing
      // (§19.4). One state asks for a click: a run that has not started yet is waiting for the
      // reader to say go. A finished run asks for nothing — the clicks it used to want were
      // bookkeeping, and the run is done whether or not anyone confirms it.
      const fillDraft = typeof props.fillDraft === 'function' ? props.fillDraft : undefined
      const dock = graph !== undefined && graph.state === 'waiting' ? 'start' : 'none'
      const dockButton = dock === 'none' || fillDraft === undefined
        ? null
        : h('button', {
          type: 'button',
          className: 'gw-progress-dock-fill',
          'data-gw-progress-dock-fill': true,
          onClick: () => {
            if (fillDraft() === true) setFilled(true)
          },
        }, t('progress.dock.start'))
      const header = graph === undefined ? null : h('header', {
        className: 'gw-progress-bar',
        'data-gw-progress-bar': true,
        // The header is the page's one labelled place: a reader landing here hears whose
        // run this is before the step sentence, the figure and the stuck line.
        'aria-label': run.name,
      },
        h('span', { className: 'gw-progress-run', 'data-gw-progress-run': true, title: run.name }, run.name),
        h('span', {
          className: 'gw-progress-chip',
          'data-gw-progress-chip': graph.state,
          'data-state': graph.state,
          role: 'status',
        },
        h('span', { className: 'gw-progress-chip-dot', 'aria-hidden': 'true' }),
        t(PROGRESS_CHIP_KEY[graph.state] === undefined ? 'progress.chip.running' : PROGRESS_CHIP_KEY[graph.state])),
        // The monitor's mark closes the header's first row, at the page's right edge: one
        // square, no word, no control. The two sentences keep the rows they always had.
        ProgressGuardianLight(run.guardian, t),
        h('p', {
          className: 'gw-progress-line',
          'data-gw-progress-line': true,
          title: progressPanelEtaTitle(graph, t),
        }, progressPanelHeadline(graph, t)),
        h('p', {
          className: 'gw-progress-count',
          'data-gw-progress-count': true,
        }, progressPanelTaskLine(graph, t)))
      const stuck = graph === undefined ? undefined : graph.stuck
      return h('section', {
        className: 'gw-progress',
        'data-gw-progress': true,
      },
      // Scoped stylesheet, rendered in the tab's own tree: React removes it when the tab
      // unmounts, and every rule is scoped to `.gw-progress`, so nothing leaks either way.
      h('style', { 'data-gw-progress-css': true }, PROGRESS_CSS),
      duty
        ? ProgressDutyRoster(dutyRows, dutyProps)
        : graph === undefined
          ? h('div',{  className: 'gw-progress-empty', 'data-progress-empty': true }, t('progress.empty.title'))
          : [
          header,
          ProgressHouseRuleNotice(graph.violations, t),
          ProgressPanelGraph(graph, layout, graphRef, panelProps, run.name),
          // The page manual stands under the figure, only while a trace is lit, and inside
          // a folded box: five standing words that say what a lit wire, a dimmed wire, the
          // task's little blocks, the three acceptance frames and a dimmed mark each mean
          // (dimmed is "not run yet"). Closed, only the "?" shows; with no reading made, the
          // page says nothing at all.
          panelProps.traced === undefined ? null : ProgressPanelLegend(t),
          // The opened calls come out of the figure and stand here, in the
          // panel's own column: after the figure, so they can only push the page down — never
          // across a card, and never over the dock's button, which follows them.
          sheet,
          // The sentence exists only while something is stuck: an empty box under the graph
          // would say "there is something here" about nothing.
          stuck === undefined
            ? null
            // One sentence, read whole: the live region is atomic so a reader hears the held
            // step and the verdict in one pass, never a fragment of a sentence.
            : h('p', { className: 'gw-progress-stuck', 'data-gw-progress-stuck': true, role: 'status', 'aria-atomic': 'true' },
              progressPanelStuckText(stuck, t)),
          h('footer', { className: 'gw-progress-foot' },
            h('div', { className: 'gw-progress-dock', 'data-gw-progress-dock': true, 'data-state': dock },
              dockButton,
              // The success line exists only after a write the editor accepted: a refused
              // fill says nothing rather than claiming the box was filled.
              filled && dockButton !== null
                ? h('p', { className: 'gw-progress-filled', 'data-gw-progress-filled': true, role: 'status', 'aria-live': 'polite' },
                  t('progress.dock.filled'))
                : null)),
        ])
    }

    /**
     * Apply one routed progress event without rebuilding or replaying the run history.
     * The member array preserves display order; the maps and set serve point lookups.
     */
    /** Move the final mark if a later same-draft resubmit arrives. */
    function progressRetagFinalDraft(members, draft) {
      for (const language of ['zh', 'en']) {
        const base = progressSummaryDraftName(draft, language, false)
        const final = progressSummaryDraftName(draft, language, true)
        for (const member of members) if (member.label === final) member.label = base
      }
      progressMarkFinalDraft(members, draft)
    }
    function updateProgressState(state, event) {
      const type = normalizeProgressRecordType(event.type)
      const data = progressRecord(event.data) || {}
      const changed = (patch) => ({ ...state, ...patch, revision: state.revision + 1 })

      if (type === PROGRESS_SUMMARY_FINAL_EVENT_TYPE) {
        const draft = Number(data.draft)
        if (!Number.isFinite(draft) || Math.trunc(draft) < 1 || state.summaryFinalDraft !== undefined) return state
        const number = Math.trunc(draft)
        const members = state.members.map((member) => ({ ...member }))
        progressMarkFinalDraft(members, number)
        const memberBySeq = new Map()
        for (const member of members) memberBySeq.set(member.seq, member)
        return changed({ summaryFinalDraft: number, members, memberBySeq })
      }
      if (type === PROGRESS_SUMMARY_REJECTED_EVENT_TYPE) {
        const drafts = Number(data.drafts)
        if (!Number.isFinite(drafts) || Math.trunc(drafts) < 1 || state.summaryRejected !== undefined) return state
        if (data.stage !== 'check' && data.stage !== 'verify') return state
        const reason = typeof data.reason === 'string' ? data.reason.trim() : ''
        if (reason === '') return state
        return changed({ summaryRejected: { drafts: Math.trunc(drafts), stage: data.stage, reason } })
      }
      if (type === PROGRESS_PLAN_ANNOUNCE_EVENT_TYPE) {
        const plan = progressReadPlan(data.tasks)
        if (plan === undefined) return state
        const previous = state.plan || []
        if (previous.length === plan.length && previous.every((task, index) => task.id === plan[index].id && task.phase === plan[index].phase)) return state
        return changed({ plan })
      }
      if (type === 'plugin:dsh-workflow/progress/guardian-start') {
        const previous = state.guardian
        const budget = Number(data.budgetMs)
        const armed = data.armed === true
        const budgetMs = Number.isFinite(budget) && budget > 0 ? Math.trunc(budget) : 0
        if (previous !== undefined && previous.started && previous.armed === armed && previous.budgetMs === budgetMs) return state
        return changed({ guardian: {
          started: true, armed, budgetMs,
          ended: previous === undefined ? false : previous.ended,
          cancelled: previous === undefined ? false : previous.cancelled,
          findings: previous === undefined ? [] : previous.findings,
        } })
      }
      if (type === 'plugin:dsh-workflow/progress/guardian-finding') {
        const seq = Number(data.seq)
        if (!Number.isFinite(seq)) return state
        const previous = state.guardian || { started: false, armed: false, budgetMs: 0, ended: false, cancelled: false, findings: [] }
        const finding = {
          seq,
          label: typeof data.label === 'string' ? data.label : '',
          signal: data.signal === 'heartbeat-loss' ? 'heartbeat-loss' : 'timeout',
          action: data.action === 'rescue' ? 'rescue' : data.action === 'cancel-run' ? 'cancel-run' : 'observe',
          reason: typeof data.reason === 'string' ? data.reason : '',
          atMs: Number.isFinite(data.atMs) ? data.atMs : undefined,
        }
        return changed({ guardian: { ...previous, findings: [...previous.findings, finding] } })
      }
      if (type === 'plugin:dsh-workflow/progress/guardian-end') {
        const previous = state.guardian || { started: false, armed: false, budgetMs: 0, ended: false, cancelled: false, findings: [] }
        const cancelled = data.cancelled === true
        if (previous.ended && previous.cancelled === cancelled) return state
        return changed({ guardian: { ...previous, ended: true, cancelled } })
      }
      if (type === 'plugin:dsh-workflow/progress/agent-title') {
        const seq = Number(data.seq)
        const rawTitle = typeof data.title === 'string' ? data.title.replace(/\s+/g, ' ').trim() : ''
        const title = Array.from(rawTitle).slice(0, 96).join('')
        if (!Number.isFinite(seq) || title === '') return state
        const member = state.memberBySeq.get(seq)
        if (member === undefined || member.title !== undefined) return state
        const updated = { ...member, title }
        const members = state.members.slice()
        members[member.order] = updated
        const memberBySeq = new Map(state.memberBySeq)
        memberBySeq.set(seq, updated)
        return changed({ members, memberBySeq })
      }
      if (type === 'plugin:dsh-workflow/progress/agent-image') {
        const seq = Number(data.seq)
        if (!Number.isFinite(seq)) return state
        const member = state.memberBySeq.get(seq)
        if (member === undefined) return state
        const images = progressReadImages(data.images)
        if (images.length === 0) return state
        const existing = member.images === undefined ? [] : member.images.slice()
        let added = false
        for (const image of images) {
          if (existing.length >= PROGRESS_IMAGE_LIMIT) break
          if (existing.some((known) => known.attachmentId === image.attachmentId)) continue
          existing.push(image)
          added = true
        }
        if (!added) return state
        const updated = { ...member, images: existing }
        const members = state.members.slice()
        members[member.order] = updated
        const memberBySeq = new Map(state.memberBySeq)
        memberBySeq.set(seq, updated)
        return changed({ members, memberBySeq })
      }
      if (type === 'plugin:dsh-workflow/progress/violation') {
        const childId = typeof data.childId === 'string' ? data.childId.trim() : ''
        if (childId === '' || state.violationChildIds.has(childId)) return state
        const violationChildIds = new Set(state.violationChildIds)
        violationChildIds.add(childId)
        const violations = [...(state.violations || []), {
          childId, label: typeof data.label === 'string' ? data.label : '',
          ...typeof event.time === 'number' ? { atMs: event.time } : {},
        }]
        return changed({ violations, violationChildIds })
      }
      if (type === 'plugin:dsh-workflow/progress/agent-start') {
        const seq = Number(data.seq)
        if (!Number.isFinite(seq) || state.memberBySeq.has(seq)) return state
        const member = {
          seq,
          label: typeof data.label === 'string' ? data.label : '',
          phase: typeof data.phase === 'string' ? data.phase : undefined,
          childId: typeof data.childId === 'string' ? data.childId : '',
          order: state.members.length,
          startedAt: event.time,
          ...state.settlements.has(seq) ? { outcome: state.settlements.get(seq) } : {},
        }
        const members = state.summaryFinalDraft === undefined
          ? [...state.members, member]
          : [...state.members.map((previous) => ({ ...previous })), member]
        if (state.summaryFinalDraft !== undefined) progressRetagFinalDraft(members, state.summaryFinalDraft)
        const memberBySeq = new Map()
        for (const row of members) memberBySeq.set(row.seq, row)
        return changed({ members, memberBySeq })
      }
      if (type === 'plugin:dsh-workflow/progress/agent-end') {
        const seq = Number(data.seq)
        if (!Number.isFinite(seq)) return state
        const outcome = typeof data.outcome === 'string' ? data.outcome : 'failed'
        const previous = state.settlements.get(seq)
        const member = state.memberBySeq.get(seq)
        if (previous === outcome && (member === undefined || (member.outcome === outcome && member.endedAt === event.time))) return state
        const settlements = new Map(state.settlements)
        settlements.set(seq, outcome)
        if (member === undefined) return { ...state, settlements }
        const updated = { ...member, endedAt: event.time, outcome }
        const members = state.members.slice()
        members[member.order] = updated
        const memberBySeq = new Map(state.memberBySeq)
        memberBySeq.set(seq, updated)
        return changed({ settlements, members, memberBySeq })
      }
      if (type === 'plugin:dsh-workflow/progress/run-end') {
        if (state.stopReason !== undefined) return state
        return changed({ stopReason: typeof data.stopReason === 'string' ? data.stopReason : 'error', endedAt: event.time })
      }
      return state
    }
    /**
     * The event definition: one node per run, updated directly from each recorded event.
     *
     * `kind` and `target` are registry identities, and they carry this plugin's own
     * prefix on purpose: a second registration of either name collides loudly instead of
     * silently displacing another bundle's view.
     *
     * The initial state owns an ordered member list and private indexes. Each update
     * changes only the affected row or field; a repeated event returns the same state
     * object, keeping unrelated session events out of the render path.
     */
    const progressEventDefinition = {
      kind: PROGRESS_KIND,
      target: PROGRESS_TARGET,
      match: (event) => {
        const type = normalizeProgressRecordType(event.type)
        if (PROGRESS_EVENT_TYPES.indexOf(type) === -1) return null
        const data = progressRecord(event.data)
        const runId = data === undefined || typeof data.runId !== 'string' ? undefined : data.runId
        if (runId === undefined) return null
        return { id: runId, role: type === 'plugin:dsh-workflow/progress/run-start' ? 'start' : 'update' }
      },
      start: (_context, match) => {
        const data = progressRecord(match.event.data) || {}
        return {
          runId: typeof data.runId === 'string' ? data.runId : '',
          name: typeof data.name === 'string' ? data.name : '',
          members: [],
          memberBySeq: new Map(),
          settlements: new Map(),
          violationChildIds: new Set(),
          revision: 0,
          startedAt: match.event.time,
        }
      },
      update: (context, match) => updateProgressState(context.state, match.event),
      buildViewNode: (context) => {
        const state = context.state
        if (state === undefined) return null
        const start = context.start
        const anchorSeq = start === undefined ? 0 : start.event.seq
        const data = {
          runId: state.runId,
          name: state.name,
          anchorSeq,
          members: state.members,
          plan: state.plan,
          guardian: state.guardian,
          violations: state.violations,
          startedAt: state.startedAt,
          endedAt: state.endedAt,
          stopReason: state.stopReason,
          summaryFinalDraft: state.summaryFinalDraft,
          summaryRejected: state.summaryRejected,
        }
        PROGRESS_DATA_REVISIONS.set(data, state.revision)
        return {
          key: context.key,
          kind: context.kind,
          id: context.id,
          target: PROGRESS_TARGET,
          anchorSeq,
          location: start === undefined ? { kind: 'unresolved' } : start.location,
          data,
        }
      },
    }

    /**
     * The view builder: one snapshot of every run in the session.
     *
     * Identity is the point of `apply`/`replace`: a transaction that changed nothing the
     * track renders returns the *same* snapshot object, so the component's `useMemo` and
     * the store's identity comparison do not fire on an unrelated session event.
     */
    class ProgressSnapshotBuilder {
      constructor() {
        this.nodes = new Map()
        this.signatures = new Map()
        this.current = EMPTY_PROGRESS_SNAPSHOT
        this.empty = EMPTY_PROGRESS_SNAPSHOT
      }

      replace(input) {
        this.nodes.clear()
        this.signatures.clear()
        for (const node of input.nodes) {
          this.nodes.set(node.key, node)
          this.signatures.set(node.key, progressDataSignature(node.data))
        }
        return this.snapshot()
      }

      apply(input) {
        if (input.upserts.length === 0) return this.current
        let changed = false
        for (const node of input.upserts) {
          const signature = progressDataSignature(node.data)
          if (this.signatures.get(node.key) !== signature) {
            changed = true
            this.signatures.set(node.key, signature)
          }
          this.nodes.set(node.key, node)
        }
        if (!changed) return this.current
        return this.snapshot()
      }

      snapshot() {
        const runs = [...this.nodes.values()]
          .map((node) => node.data)
          .sort((left, right) => (left.anchorSeq === right.anchorSeq ? String(left.runId).localeCompare(String(right.runId)) : left.anchorSeq - right.anchorSeq))
        const activeRun = selectActiveRun(runs)
        this.current = activeRun === undefined ? EMPTY_PROGRESS_SNAPSHOT : { runs, activeRun }
        return this.current
      }
    }

    // Progress nodes carry a private revision token so snapshot comparison is O(1).
    // Generic Builder clients keep the JSON fallback and its value-equality contract.
    const PROGRESS_DATA_REVISIONS = new WeakMap()
    function progressDataSignature(data) {
      const revision = PROGRESS_DATA_REVISIONS.get(data)
      return revision === undefined ? JSON.stringify(data) : revision
    }

    /** The view definition; `target` is the identity a duplicate registration collides on. */
    const progressViewDefinition = {
      target: PROGRESS_TARGET,
      create: () => new ProgressSnapshotBuilder(),
    }

    /**
     * Mount the tab: its two conversation registrations, then its `conversation.view` entry.
     *
     * Everything is wrapped: the tab is an addition, never a precondition, so a refusing
     * registry costs the tab and says so in the settings page's status area instead of
     * failing the plugin's own fiber.
     * @param ctx - the browser plugin context.
     * @param services - `uiConversation` and `sessions` faces.
     * @param i18n - live locale binding.
     * @param status - the settings page's progress-state store.
     * @param workspaceOf - reads the current `uiWorkspace` (it may arrive after the tab).
     * @returns a disposer, or `undefined` when the tab could not be mounted.
     */
    function mountProgress(ctx, services, i18n, status, workspaceOf) {
      const disposers = []
      const disposeAll = () => {
        while (disposers.length > 0) {
          const dispose = disposers.pop()
          try {
            if (typeof dispose === 'function') dispose()
          } catch {
            /* a disposer that throws must not stop the others */
          }
        }
      }
      const fail = (stage, error) => {
        const message = error && error.message ? error.message : String(error)
        disposeAll()
        status.set('failed', message)
        console.warn(`[dsh-workflow] the progress tab could not be registered (${stage}: ${message}); the tab stays out and the settings page reports it.`)
        return undefined
      }
      try {
        disposers.push(services.uiConversation.events.register(progressEventDefinition))
        disposers.push(services.uiConversation.views.register(progressViewDefinition))
      } catch (error) {
        return fail('conversation registries', error)
      }
      const sources = new WeakMap()
      /** One subagent address read; `undefined` when the sessions face cannot answer. */
      const addressOf = (childId) => (typeof services.sessions.subagentAddress === 'function' ? services.sessions.subagentAddress(childId) : undefined)
      /**
       * Whether one child session can be opened, decided by the *same* rule the chat panel
       * uses (`panelMemberMode`): a settle-able subagent address whose parent is this
       * session. A row without one stays inert rather than opening the wrong session.
       */
      const modeOf = (sessionId, childId) => {
        const address = addressOf(childId)
        return panelMemberMode(
          address === undefined ? undefined : { parentId: address.parentSessionId },
          address === undefined ? undefined : { mode: address.mode },
          sessionId,
        )
      }
      /**
       * Fill this session's input box with the approval word, and do nothing else.
       *
       * `conversation.input.for(binding.ctx)` is the per-session editor facade, and
       * `binding.ctx` is the session-scoped context it is addressed by — the same context
       * the shell hands its own slots, so the write lands in *this* session's composer.
       * `conversation.send` is deliberately not reachable from here: it would send the
       * message on the reader's behalf, which is the opposite of filling the box (§19.4).
       * @param sessionId - the session the tab was mounted for.
       * @returns whether the draft was written; a refusal is reported, never assumed.
       */
      const fillDraftOf = services.conversation === undefined || services.conversation === null
        || services.conversation.input === undefined || services.conversation.input === null
        || typeof services.conversation.input.for !== 'function'
        ? undefined
        : (sessionId) => {
          const binding = typeof services.sessions.binding === 'function' ? services.sessions.binding(sessionId) : undefined
          const actx = binding === undefined || binding === null ? undefined : binding.ctx
          if (actx === undefined) return false
          try {
            const input = services.conversation.input.for(actx)
            if (input === undefined || input === null || typeof input.setDraft !== 'function') return false
            input.setDraft(i18n.t('progress.dock.fill'))
            return true
          } catch (error) {
            const message = error && error.message ? error.message : String(error)
            console.warn(`[dsh-workflow] the progress tab could not fill the input box (${message}); the button reports nothing instead of claiming it did.`)
            return false
          }
        }
      /**
       * Resolve one attachment to a URL, when the conversation face offers the reader.
       *
       * `uiConversation.imageUrl(sessionId, attachment)` is the same call the chat's own image
       * rows use, so a picture the progress page shows is read through the session's own
       * attachment authorization rather than through a route this plugin invented.
       * @param sessionId - the session the tab was mounted for.
       * @returns the reader, or `undefined` when this composition has none.
       */
      const imageUrlOf = services.uiConversation === undefined || services.uiConversation === null
        || typeof services.uiConversation.imageUrl !== 'function'
        ? undefined
        : (sessionId, attachment) => services.uiConversation.imageUrl(sessionId, attachment)
      const options = {
        name: 'conversation.view',
        id: PROGRESS_VIEW_ID,
        order: PROGRESS_VIEW_ORDER,
        // A `list` slot in ascending order: no `priority`, which belongs to keyed
        // replacements and would be meaningless (and surprising) here.
        label: () => i18n.t('view.progress'),
        inject: (sessionId) => {
          const binding = typeof services.sessions.binding === 'function' ? services.sessions.binding(sessionId) : undefined
          let source = binding === undefined ? undefined : sources.get(binding)
          if (source === undefined) {
            try {
              const target = services.uiConversation.binding(sessionId).target(PROGRESS_TARGET)
              source = {
                getSnapshot: () => target.getSnapshot() || EMPTY_PROGRESS_SNAPSHOT,
                subscribe: (listener) => target.subscribe(listener),
              }
            } catch (error) {
              // A session the conversation shell cannot bind (a replayed id, a session
              // that closed between the tab mount and this render): the tab renders its
              // empty state instead of throwing inside the shell's own render.
              const message = error && error.message ? error.message : String(error)
              console.warn(`[dsh-workflow] the progress tab could not bind session "${sessionId}" (${message}); showing an empty track.`)
              source = {
                getSnapshot: () => EMPTY_PROGRESS_SNAPSHOT,
                subscribe: () => () => {},
              }
            }
            if (binding !== undefined && source !== undefined) sources.set(binding, source)
          }
          return {
            hooks: { workflowProgress: source },
            progressT: i18n.t,
            // The dock's one button writes the approval word into this session's composer
            // and stops there (§19.4). Absent when the composition has no `conversation`
            // service: the page then offers the quiet line instead of a dead button.
            ...fillDraftOf === undefined ? {} : { fillDraft: () => fillDraftOf(sessionId) },
            // The picture reader the opened list uses for a foreign child's result. Optional
            // for the same reason as the dock's button: a host without it draws no strip,
            // exactly as it did before this record existed.
            ...imageUrlOf === undefined ? {} : { imageUrl: (attachment) => imageUrlOf(sessionId, attachment) },
            canOpen: (childId) => modeOf(sessionId, childId) !== undefined,
            openChild: (childId) => {
              const mode = modeOf(sessionId, childId)
              if (mode === undefined) return false
              const workspace = workspaceOf()
              if (workspace === undefined) return false
              workspace.openSession({ parentSessionId: sessionId, childSessionId: childId, mode })
              return true
            },
          }
        },
      }
      if (i18n.locale !== undefined) options.locale = NS
      try {
        const dispose = ctx.slots.inject('conversation.view', () => ctx.slots.register(options, ProgressView))
        disposers.push(dispose)
      } catch (error) {
        return fail('view slot', error)
      }
      status.set('mounted')
      return () => {
        disposeAll()
        status.set('unmounted')
      }
    }

    /**
     * A tiny observable holding why the tab is not mounted, read by the settings page.
     *
     * The page is mounted before the tab's services are known, so this is how the two
     * halves talk: `unmounted` (no `uiConversation`, or the face left), `mounted`, and
     * `failed` with the registry's own message.
     */
    function createProgressStatus() {
      let value = 'unmounted'
      let message
      const listeners = new Set()
      return {
        getSnapshot: () => value,
        getMessage: () => message,
        subscribe: (listener) => {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        set: (next, detail) => {
          if (next === value && detail === message) return
          value = next
          message = detail
          // A snapshot, so a listener that subscribes or unsubscribes during dispatch
          // neither misses this notification nor receives it twice.
          for (const listener of Array.from(listeners)) listener()
        },
      }
    }

    /**
     * The status a page render reads when it was not handed this bundle's store.
     *
     * `unknown` is not a claim about the tab: it means "this caller did not inject the
     * store", so the page renders no note at all instead of accusing the composition of
     * missing a service it may well have.
     */
    const PROGRESS_STATUS_UNKNOWN = {
      getSnapshot: () => 'unknown',
      getMessage: () => undefined,
      subscribe: () => () => {},
    }

    // ─── Composer model menu: the three switches ────────────────────────────────
    //
    // The repeat-run heartbeat is the user's to start, and these switches are the user's
    // half of that rule. They are not a second implementation: every request goes to the
    // Host route named by `LOOP_ROUTE_PATH` / `ITERATE_ROUTE_PATH` in `src/loop.ts`, and
    // each route dispatches to the same `LoopService` methods the `dsh_loop` tool calls —
    // `status`, `open`, `close`. What differs is the caller: a browser request carries no
    // acting Agent, which is exactly the condition `LoopService.open` requires, while the
    // tool always has one and is refused for it. The authorization is therefore
    // structural, not a UI courtesy: there is no path from an Agent to these POSTs.
    // `test/client.spec.ts` pins each file's path and action list against `src/loop.ts`
    // and the tool's own schema, so the switches cannot drift into "one switch opens one
    // thing and the tool reads another".
    //
    // Two switches, one factory, two routes: **Auto-continue** owns the loop route, whose
    // service stores a `Loop heartbeat` task; **Self-iterate** owns the iterate route,
    // whose service stores an `RSI heartbeat` task. Each service filters every read,
    // write and delete by its own reserved title, so one switch can never create, report
    // or delete the other's row. The iterate open sends no prompt and no interval: the
    // template persisted in the profile (`iterateTemplate`) is the one source of the
    // stored prompt, which is what keeps the settings page's textarea and the armed
    // heartbeat from disagreeing.
    //
    // They sit in the model menu, in the `list` slot the model selector opens for session
    // options ({@link SWITCH_SLOT}), after the life-ledger entry that shares it. The
    // model-selector control itself belongs to model selection and stays untouched: no
    // switch reads or moves it, and no code here reaches for its DOM.
    const LOOP_ROUTE_PATH = '/dsh-workflow/loop'
    const ITERATE_ROUTE_PATH = '/dsh-workflow/iterate'
    // The workflow switch is not a heartbeat: it flips the same session record `/workflow
    // on|off` writes (`plugin:dsh-workflow/mode` in `src/mode.ts`), which is the record
    // `src/gate.ts` already honors. One truth source, two callers — the switch here and
    // the command there — so no second `masterEnabled` field is invented anywhere.
    const MODE_ROUTE_PATH = '/dsh-workflow/mode'
    const TITLE_LANGUAGE_ROUTE_PATH = '/dsh-workflow/title-language'
    // The record the switch follows in the session's own event window: the exact string
    // `src/mode.ts` appends, so a write the *command* makes is visible to the button
    // without a second route, a new host channel or a timer.
    const MODE_RECORD = 'plugin:dsh-workflow/mode'
    // The upgrade card's two verbs ride a Host route (`src/update-surface.ts`): a browser
    // click cannot run `dsh plugin`, so the Host does the install and this bundle only
    // asks — `GET ?action=status` to read, `POST {action:'install', tag}` to move. Same
    // fence, same never-throws transport as the switches below.
    const UPDATE_ROUTE_PATH = '/dsh-workflow/update'
    const LOOP_SWITCH_ORDER = 90
    const ITERATE_SWITCH_ORDER = 91
    const MODE_SWITCH_ORDER = 92
    /**
     * The one slot all three switches register into.
     *
     * `conversation.input.model.options` is the model menu's session-scoped `list` slot —
     * "session options appended after model and reasoning controls in the root menu" — so
     * an entry here is a row of the menu the model selector opens, not a control beside
     * it. Two consequences matter: `order` places the three rows after the life-ledger
     * entry (order 20) that already occupies the slot; and the slot is session-scoped, so
     * the framework resolves the session and hands each row both the `sessionId` prop and
     * its `inject(sessionId)` seat. The slot's stock occupancy is empty, so a fresh id
     * appends rather than replacing a shipped row.
     */
    const SWITCH_SLOT = 'conversation.input.model.options'
    /** The actions both routes dispatch; pinned against the tool schema by the spec. */
    const LOOP_ACTIONS = ['status', 'close', 'open']
    /** The actions the mode route dispatches: read the record, or write it on/off. */
    const MODE_ACTIONS = ['status', 'set']

    // Invalidation only: each surface re-reads the Host route instead of keeping a second state.
    let switchChangeSnapshot = { revision: 0, sessionId: undefined, key: undefined, source: undefined }
    const switchChangeListeners = new Set()
    const switchChangeSource = {
      getSnapshot: () => switchChangeSnapshot,
      subscribe: (listener) => {
        switchChangeListeners.add(listener)
        return () => switchChangeListeners.delete(listener)
      },
    }
    function publishSwitchChange(sessionId, key, source) {
      switchChangeSnapshot = { revision: switchChangeSnapshot.revision + 1, sessionId, key, source }
      for (const listener of Array.from(switchChangeListeners)) listener()
    }
    function watchMenuSwitchChanges(sessionId, key, callback) {
      return switchChangeSource.subscribe(() => {
        const change = switchChangeSource.getSnapshot()
        if (change.sessionId === sessionId && change.key === key && change.source === 'menu') callback()
      })
    }

    /**
     * Absolute URL of one Host route.
     *
     * Relative to `document.baseURI`, so a switch keeps working behind a path prefix or a
     * desktop carrier that serves the page from a subdirectory. Without a `document`
     * (unit tests, a non-page evaluator) the bare path is returned and the caller decides.
     * @param routePath - the Host's exact path.
     * @returns the URL to POST to.
     */
    function routeUrl(routePath) {
      if (typeof document === 'undefined' || typeof document.baseURI !== 'string') return routePath
      try {
        return new URL(routePath, document.baseURI).href
      } catch {
        return routePath
      }
    }

    /**
     * POST one JSON body to a Host route and read the answer.
     *
     * `credentials: 'include'` and a same-origin path are what make the composition's
     * connection fence accept the call: these routes are guarded by the Host's own
     * Host/Origin + browser-authentication check, the same fence DSH's shipped routes
     * use, so a switch needs no credential of its own and stores none.
     *
     * Never throws: a missing `fetch`, a closed socket and a body that is not JSON all
     * come back as `failure` (with no status), and each switch turns that into its own
     * failure code and sentence.
     * @param routePath - the Host's exact path.
     * @param body - the one JSON body shape that route accepts.
     * @param fetchImpl - fetch to use; defaults to the page's own. Tests pass a fake.
     * @returns `{ status, payload }`, or `{ failure }` when there was no answer at all.
     */
    async function postRoute(routePath, body, fetchImpl) {
      const post = fetchImpl !== undefined ? fetchImpl : (typeof fetch === 'function' ? fetch : undefined)
      if (typeof post !== 'function') {
        return { failure: 'this page has no fetch to reach the Host with' }
      }
      let response
      try {
        response = await post(routeUrl(routePath), {
          method: 'POST',
          credentials: 'include',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        })
      } catch (error) {
        return { failure: error && error.message ? error.message : String(error) }
      }
      let payload
      try {
        payload = await response.json()
      } catch {
        payload = undefined
      }
      return { status: response.status, payload }
    }

    /**
     * GET one Host route with query parameters and read the answer.
     *
     * Only the switch's read uses it: the route accepts `?action=status&sessionId=…`,
     * so a middle box that refuses POST cannot leave the button permanently blank.
     * Same fence and same never-throws contract as {@link postRoute}.
     * @param routePath - the Host's exact path.
     * @param params - query parameters to append.
     * @param fetchImpl - fetch to use; defaults to the page's own. Tests pass a fake.
     * @returns `{ status, payload }`, or `{ failure }` when there was no answer at all.
     */
    async function getRoute(routePath, params, fetchImpl) {
      const send = fetchImpl !== undefined ? fetchImpl : (typeof fetch === 'function' ? fetch : undefined)
      if (typeof send !== 'function') {
        return { failure: 'this page has no fetch to reach the Host with' }
      }
      const query = Object.entries(params)
        .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
        .join('&')
      let response
      try {
        response = await send(`${routeUrl(routePath)}?${query}`, { method: 'GET', credentials: 'include' })
      } catch (error) {
        return { failure: error && error.message ? error.message : String(error) }
      }
      let payload
      try {
        payload = await response.json()
      } catch {
        payload = undefined
      }
      return { status: response.status, payload }
    }

    // ─── The upgrade card's route calls ─────────────────────────────────────────
    //
    // `src/update-surface.ts` answers two verbs on {@link UPDATE_ROUTE_PATH}: a status read
    // (installed version, newest known release, whether this Host can install at all) and
    // an install for one exact tag. The page normalises both answers into one shape so the
    // card never has to look at an HTTP status, and so every silence — no `fetch`, a dead
    // socket, a body that is not JSON — comes back as a *stated* code instead of a thrown
    // exception. The precedent is `parseModePayload`: a refusal that arrives with a code is
    // reported with that code, and a refusal that arrives without one gets this page's own.

    /**
     * Whether `candidate` is a strictly newer release than `installed`.
     *
     * Both sides are `X.Y.Z`, the shape `PLUGIN_VERSION` / `UPDATE_LATEST` and the route
     * all use. A value that is not a version is never treated as an upgrade, so a Host that
     * answers nonsense cannot make the card offer an install for it.
     * @param candidate - the release that might be newer.
     * @param installed - what is installed now.
     * @returns true only when `candidate` is strictly greater.
     */
    function isNewerVersion(candidate, installed) {
      const parts = (value) => {
        if (typeof value !== 'string') return undefined
        const pieces = value.split(/[.+-]/)
        if (pieces.length < 3) return undefined
        const numbers = []
        for (let at = 0; at < 3; at += 1) {
          const number = Number.parseInt(pieces[at], 10)
          if (!Number.isFinite(number)) return undefined
          numbers.push(number)
        }
        return numbers
      }
      const next = parts(candidate)
      const now = parts(installed)
      if (next === undefined || now === undefined) return false
      for (let at = 0; at < 3; at += 1) {
        if (next[at] > now[at]) return true
        if (next[at] < now[at]) return false
      }
      return false
    }

    /**
     * One version field of a status answer, or null when the Host has no opinion.
     * @param value - the field as it arrived.
     * @returns the version string, or null.
     */
    function updateVersion(value) {
      return typeof value === 'string' && /^\d+\.\d+\.\d+/.test(value) ? value : null
    }

    /**
     * Read one status answer's `update` block, keeping every unknown as "unknown".
     *
     * A field the Host did not send is *not* filled in from this page's constants here —
     * the card decides how to fall back, because the difference between "the Host says
     * 0.13.31" and "this page was built as 0.13.31" is the difference between a fact and a
     * baseline.
     * @param update - the `update` block, if any.
     * @returns the normalised block, or undefined when the answer carried none.
     */
    function readStatusUpdate(update) {
      if (update === null || typeof update !== 'object' || Array.isArray(update)) return undefined
      return {
        current: updateVersion(update.current),
        latest: updateVersion(update.latest),
        latestSource: update.latestSource === 'remote' ? 'remote' : 'none',
        canInstall: update.canInstall === true,
        reason: typeof update.reason === 'string' && update.reason !== '' ? update.reason : undefined,
        command: typeof update.command === 'string' ? update.command : '',
      }
    }

    /**
     * Read one refused answer into the card's vocabulary.
     *
     * A 403 is the composition's fence (the request carried no accepted user credential);
     * a 405 is the method refused somewhere in front of the route. Both have their own
     * code, because "the route did not answer" would send the reader looking in the wrong
     * place. `command` is the line the Host itself says is still valid for the release it
     * refused; it is empty when the answer names none, and the card then keeps the line it
     * already had.
     * @param payload - the parsed body, if any.
     * @param status - HTTP status of the answer.
     * @returns the stated failure.
     */
    function parseUpdateFailure(payload, status) {
      const answered = `the update route answered HTTP ${String(status)}`
      const refused = status === 403 ? 'update/user-only' : status === 405 ? 'update/method' : 'update/response'
      const isObject = payload !== null && typeof payload === 'object' && !Array.isArray(payload)
      if (!isObject) return { ok: false, code: refused, error: answered }
      const code = typeof payload.code === 'string' && payload.code !== '' ? payload.code : refused
      const error = typeof payload.error === 'string' && payload.error !== '' ? payload.error : answered
      const command = typeof payload.command === 'string' ? payload.command : ''
      return { ok: false, code, error, command }
    }

    /**
     * Read the update status without writing anything.
     * @param fetchImpl - fetch to use; defaults to the page's own. Tests pass a fake.
     * @returns `{ ok: true, update }`, or `{ ok: false, code, error }` — never a throw.
     */
    async function checkUpdate(fetchImpl) {
      const answered = await getRoute(UPDATE_ROUTE_PATH, { action: 'status' }, fetchImpl)
      if (answered.failure !== undefined) return { ok: false, code: 'update/transport', error: answered.failure }
      const payload = answered.payload
      const isObject = payload !== null && typeof payload === 'object' && !Array.isArray(payload)
      if (isObject && payload.ok === true) {
        const update = readStatusUpdate(payload.update)
        if (update !== undefined) return { ok: true, update }
        return { ok: false, code: 'update/response', error: 'the update route answered without a status block' }
      }
      return parseUpdateFailure(payload, answered.status)
    }

    /**
     * Ask the Host to install one exact tag.
     *
     * The tag is built here (`v` + the version the card is offering) rather than taken
     * from the status answer, so the install is pinned to the release the reader saw on
     * screen and never to "whatever resolves today".
     * @param tag - the exact tag, e.g. `v0.13.32`.
     * @param fetchImpl - fetch to use; defaults to the page's own. Tests pass a fake.
     * @returns `{ ok: true, installed }`, or `{ ok: false, code, error, command, rolledBack, restored }`.
     */
    async function installUpdate(tag, fetchImpl) {
      const answered = await postRoute(UPDATE_ROUTE_PATH, { action: 'install', tag }, fetchImpl)
      if (answered.failure !== undefined) {
        return { ok: false, code: 'update/transport', error: answered.failure, rolledBack: false, restored: undefined }
      }
      const payload = answered.payload
      const isObject = payload !== null && typeof payload === 'object' && !Array.isArray(payload)
      if (isObject && payload.ok === true) {
        const installed = payload.installed
        // `to` is what the Host read back from the installed row, not what it asked for:
        // without it the card could not tell an install that landed from one that did not.
        if (installed !== null && typeof installed === 'object' && typeof installed.to === 'string' && installed.to !== '') {
          return {
            ok: true,
            installed: {
              from: updateVersion(installed.from),
              to: installed.to,
              spec: typeof installed.spec === 'string' ? installed.spec : '',
              saveExact: installed.saveExact === true,
            },
          }
        }
        return { ok: false, code: 'update/response', error: 'the update route answered without a read-back version', rolledBack: false, restored: undefined }
      }
      const failure = parseUpdateFailure(payload, answered.status)
      return {
        ...failure,
        rolledBack: isObject && payload.rolledBack === true,
        restored: isObject ? updateVersion(payload.restored) : null,
      }
    }

    /**
     * Build one heartbeat switch, rendered as a row of the model menu.
     *
     * The two switches differ in exactly four facts — the route path, the registration
     * id, the slot order and the copy prefix — and nothing else: the same state machine,
     * the same transport rules and the same DOM contract apply to both, so one factory
     * keeps them from drifting apart.
     * @param config - `routePath` (the exact Host route), `switchId` (the slot
     *   registration id), `switchOrder`, `dataAttr` (the `data-<attr>-toggle` DOM key,
     *   distinct per switch so a test can drive one without catching the other) and
     *   `textPrefix` (the dictionary prefix, `loop.switch.*` or `iterate.switch.*`).
     * @returns the bundle object the exports pin and the tests drive.
     */
    function makeHeartbeatSwitch(config) {
      const { routePath, switchId, switchOrder, dataAttr, textPrefix } = config

      /**
       * Absolute URL of this switch's route.
       *
       * Relative to `document.baseURI`, so the switch keeps working behind a path prefix
       * or a desktop carrier that serves the page from a subdirectory. Without a
       * `document` (unit tests, a non-page evaluator) the bare path is returned and the
       * caller decides.
       * @returns the URL to POST to.
       */
      function switchUrl() {
        return routeUrl(routePath)
      }

      /**
       * Read one route answer into the switch's own vocabulary.
       *
       * The route always answers JSON with `ok` plus either `loop` or `code`/`error`; a
       * proxy or a refusal that answers something else must not be reported as a state
       * change, so an unrecognized body becomes `loop/response` and the switch shows a
       * failure instead of pretending the loop moved.
       * @param payload - the parsed body, if any.
       * @param status - HTTP status of the answer.
       * @returns the loop snapshot, or the stated failure.
       */
      function parsePayload(payload, status) {
        const isObject = payload !== null && typeof payload === 'object' && !Array.isArray(payload)
        if (isObject && payload.ok === true && payload.loop !== undefined) {
          return { ok: true, loop: payload.loop }
        }
        const answered = `the heartbeat route answered HTTP ${String(status)}`
        // A 403 is the user-only refusal whichever body came with it: the status is the
        // composition's own fence saying the request carried no accepted user credential.
        const refused = status === 403 ? 'loop/user-only' : 'loop/response'
        if (!isObject) return { ok: false, code: refused, error: answered }
        const code = typeof payload.code === 'string' && payload.code !== '' ? payload.code : refused
        const error = typeof payload.error === 'string' && payload.error !== '' ? payload.error : answered
        return { ok: false, code, error }
      }

      /**
       * POST one heartbeat request to the Host route.
       *
       * The transport (same-origin path, `credentials: 'include'`, never a throw) is
       * {@link postRoute}, shared with the workflow switch so the two cannot drift into
       * two different ideas of how a browser reaches a Host route.
       * @param body - `{ action, sessionId }`, the one body shape the route accepts.
       * @param fetchImpl - fetch to use; defaults to the page's own. Tests pass a fake.
       * @returns the snapshot, or the stated failure — never a throw.
       */
      async function send(body, fetchImpl) {
        const answered = await postRoute(routePath, body, fetchImpl)
        if (answered.failure !== undefined) {
          return { ok: false, code: 'loop/transport', error: answered.failure }
        }
        return parsePayload(answered.payload, answered.status)
      }

      /** Read this session's heartbeat without writing: the same `status` the tool may call. */
      function read(sessionId, fetchImpl) {
        return send({ action: 'status', sessionId }, fetchImpl)
      }

      /** Open the heartbeat. Only reachable from a click: see the authorization note above. */
      function open(sessionId, fetchImpl) {
        return send({ action: 'open', sessionId }, fetchImpl)
      }

      /** Delete the heartbeat task; like the tool's `close`, this leaves nothing behind. */
      function close(sessionId, fetchImpl) {
        return send({ action: 'close', sessionId }, fetchImpl)
      }

      /**
       * The verbs one menu row calls, bound to the session the slot seated on it.
       *
       * The slot hands a row its session twice — as the `sessionId` prop and as the
       * argument of the registration's `inject` seat. The binding lives in one place so
       * the two agree by construction: `inject` returns exactly this object, and a harness
       * that mounts the component outside the slot machinery gets the same object from the
       * same function rather than a second description of how the row reaches its route.
       * @param sessionId - the session the slot seated the row on.
       * @returns `switchRead` / `switchOpen` / `switchClose`, each taking an optional fetch.
       */
      function sessionVerbs(sessionId) {
        return {
          switchRead: (fetchImpl) => read(sessionId, fetchImpl),
          switchOpen: (fetchImpl) => open(sessionId, fetchImpl),
          switchClose: (fetchImpl) => close(sessionId, fetchImpl),
        }
      }

      /** The one line under the switch, for one state, in one language. */
      function switchText(t, state) {
        const loop = state.loop
        if (state.phase === 'reading') return t(`${textPrefix}.switch.reading`)
        if (state.phase === 'busy') return t(`${textPrefix}.switch.busy`)
        if (state.phase === 'no-session') return t(`${textPrefix}.switch.noSession`)
        if (state.phase === 'failed') return failureText(t, state.code, state.error)
        if (loop === undefined || loop.open !== true) return t(`${textPrefix}.switch.off`)
        const minutes = typeof loop.intervalMinutes === 'number' ? String(loop.intervalMinutes) : '?'
        // One round is one round: "at most 1 rounds" was printed for a cap of one.
        const line = typeof loop.rounds === 'number'
          ? t(`${textPrefix}.switch.on${loop.rounds === 1 ? 'One' : ''}`, { minutes, rounds: String(loop.rounds) })
          : t(`${textPrefix}.switch.onUnbounded`, { minutes })
        // An edited template cannot reach a heartbeat the Schedule already holds; it is
        // rewritten at the next open. Saying so is the difference between a switch that
        // looks stale and one that says why it is stale.
        return loop.promptCurrent === false ? `${line} · ${t(`${textPrefix}.switch.promptPending`)}` : line
      }

      /**
       * One failure in the switch's words.
       *
       * The two codes a person can act on get their own sentence — "only you may open
       * this" and "this Host has no scheduler" are not the same problem as "the request
       * failed" — and everything else carries the Host's own message, which is already
       * redacted there.
       */
      function failureText(t, code, error) {
        if (code === 'loop/user-only') return t(`${textPrefix}.switch.userOnly`)
        if (code === 'loop/unavailable') return t(`${textPrefix}.switch.unavailable`)
        return t(`${textPrefix}.switch.failed`, { message: error === undefined ? '?' : String(error) })
      }

      /**
       * The switch itself: one button, one status line, no hidden writes.
       *
       * It reads on mount and never on a timer: a heartbeat's state is a fact the Host
       * owns, and polling it from the composer of every session would be work nobody
       * asked for. A click flips the state it last read — while it is still reading, the
       * switch is disabled rather than guessing, because a click on an unknown state
       * would open a heartbeat that may already exist (harmless) or report "off" over a
       * live task (not).
       * @param props - slot runtime props: `sessionId`, the seated `t`, the `inject` seat's
       *   `switchRead` / `switchOpen` / `switchClose`, and an optional transport override
       *   (`loopSend`, or `<dataAttr>Send`; tests pass a fake fetch-shaped stand-in;
       *   production uses the page's own fetch — never `send` itself, which already takes
       *   the request-body shape).
       */
      function Switch(props) {
        const t = guardedTranslator(props.t, translator(FALLBACK_LOCALE))
        const sessionId = typeof props.sessionId === 'string' && props.sessionId !== '' ? props.sessionId : undefined
        const override = typeof props[`${dataAttr}Send`] === 'function'
          ? props[`${dataAttr}Send`]
          : (typeof props.loopSend === 'function' ? props.loopSend : undefined)
        const send1 = override !== undefined
          ? override
          : (typeof fetch === 'function' ? fetch.bind(undefined) : send)
        // The injected verbs when the slot seated them, and the identical object from the
        // same function when this component is mounted directly. Either way the request
        // goes through `read` / `open` / `close` above; neither path invents another one.
        const injected = typeof props.switchRead === 'function'
          && typeof props.switchOpen === 'function'
          && typeof props.switchClose === 'function'
        const verbs = injected ? props : sessionVerbs(sessionId)
        const [state, setState] = useState(() => ({
          phase: sessionId === undefined ? 'no-session' : 'reading',
          loop: undefined,
          code: undefined,
          error: undefined,
        }))
        useEffect(() => {
          if (sessionId === undefined) return undefined
          let live = true
          verbs.switchRead(send1).then((result) => {
            if (!live) return
            setState(result.ok === true
              ? { phase: 'ready', loop: result.loop, code: undefined, error: undefined }
              : { phase: 'failed', loop: undefined, code: result.code, error: result.error })
          })
          return () => { live = false }
        }, [sessionId])
        useEffect(() => {
          if (sessionId === undefined) return undefined
          let live = true
          const stop = watchMenuSwitchChanges(sessionId, dataAttr, () => {
            verbs.switchRead(send1).then((result) => {
              if (!live || result.ok !== true) return
              setState({ phase: 'ready', loop: result.loop, code: undefined, error: undefined })
            })
          })
          return () => { live = false; stop() }
        }, [sessionId])
        const flip = () => {
          if (sessionId === undefined || state.phase === 'busy' || state.phase === 'reading') return
          const closing = state.loop !== undefined && state.loop.open === true
          setState((current) => ({ ...current, phase: 'busy' }))
          const answered = closing ? verbs.switchClose(send1) : verbs.switchOpen(send1)
          void answered.then((result) => {
            setState(result.ok === true
              ? { phase: 'ready', loop: result.loop, code: undefined, error: undefined }
              // A refused open leaves the previous state in place: the switch shows what it
              // last knew plus why the click did nothing, instead of flipping anyway.
              : { phase: 'failed', loop: state.loop, code: result.code, error: result.error })
            if (result.ok === true) publishSwitchChange(sessionId, dataAttr, 'composer')
          })
        }
        const openNow = state.phase === 'ready' && state.loop !== undefined && state.loop.open === true
        const disabled = state.phase === 'reading' || state.phase === 'busy' || state.phase === 'no-session'
        return h('div', { style: styles.loopDock, [`data-${dataAttr}-switch`]: switchId, [`data-${dataAttr}-state`]: state.phase },
          h('span', { style: styles.loopLabel }, t(`${textPrefix}.switch.label`)),
          h('button', {
            type: 'button', role: 'switch', 'aria-checked': openNow,
            'aria-label': t(`${textPrefix}.switch.aria`), title: t(`${textPrefix}.switch.aria`),
            [`data-${dataAttr}-toggle`]: true, disabled,
            style: openNow ? styles.switchOn : styles.switch,
            onClick: flip,
          }, h('span', { 'data-switch-thumb': true, 'aria-hidden': 'true', style: styles.switchThumb })),
          h('span', {
            style: state.phase === 'failed' ? styles.error : styles.hint,
            [`data-${dataAttr}-note`]: state.phase,
          }, switchText(t, state)))
      }

      /**
       * Register the switch as one row of the model menu.
       *
       * `locale: NS` is added only when the composition installs a locale face — the same
       * rule the settings page follows, for the same reason: a registration that names a
       * namespace the renderer cannot seat throws, and a switch in the wrong language
       * beats no switch. `inject` is the slot's per-session seat: the framework resolves
       * the session, calls it with that id and merges what it returns into the row's props,
       * which is what binds the row to the session whose state it shows. The registration
       * is additive (`list` slot, own id), so nothing the menu already renders is replaced.
       * @param ctx - the browser plugin context.
       * @param i18n - live locale binding.
       * @returns a disposer, or `undefined` when the registry refused the entry.
       */
      function start(ctx, i18n) {
        const options = {
          name: SWITCH_SLOT,
          id: switchId,
          order: switchOrder,
          inject: sessionVerbs,
        }
        if (i18n.locale !== undefined) options.locale = NS
        try {
          return ctx.slots.inject(SWITCH_SLOT, () => ctx.slots.register(options, Switch))
        } catch (error) {
          const message = error && error.message ? error.message : String(error)
          console.warn(`[dsh-workflow] the ${textPrefix} switch could not be registered (${message}); settings are unaffected.`)
          return undefined
        }
      }

      return {
        routePath, switchId, switchOrder, dataAttr, actions: LOOP_ACTIONS.slice(),
        component: Switch, mount: start, send, read, open, close,
        parsePayload, text: switchText, failureText, url: switchUrl,
      }
    }

    /** Auto-continue: the loop route, whose service owns the `Loop heartbeat` slot. */
    const LOOP_SWITCH = makeHeartbeatSwitch({
      routePath: LOOP_ROUTE_PATH, switchId: 'dsh-workflow-loop', switchOrder: LOOP_SWITCH_ORDER,
      dataAttr: 'loop', textPrefix: 'loop',
    })
    /** Self-iterate: the iterate route, whose service owns the `RSI heartbeat` slot. */
    const ITERATE_SWITCH = makeHeartbeatSwitch({
      routePath: ITERATE_ROUTE_PATH, switchId: 'dsh-workflow-iterate', switchOrder: ITERATE_SWITCH_ORDER,
      dataAttr: 'iterate', textPrefix: 'iterate',
    })

    /**
     * The workflow switch: the `/workflow on|off` toggle, in button form.
     *
     * This is deliberately *not* a third `makeHeartbeatSwitch`. A heartbeat has an
     * interval, a round budget and a Schedule task; this one has a single persisted
     * boolean in the session record `src/mode.ts` owns, and the same record
     * `src/gate.ts` reads to decide whether a message is workflow work at all. The
     * switch therefore has no `open`/`close` pair and no interval: `set(true)` is
     * `/workflow on`, `set(false)` is `/workflow off`, and the copy reports the session's own
     * record — a session with no record has decided nothing and says so ("not set yet"),
     * even though the route still folds the deployment `workflowDefault` into its answer for
     * `/workflow status` and the settings page. The intake reads the record only, so the
     * switch must not repeat the default as if it were a decision (D-154).
     *
     * It is a browser surface for the same reason the heartbeats are: the record is the
     * user's toggle, and a tool call from an Agent would be a model switching its own
     * gate. The route refuses a request that carries no accepted user credential
     * (`mode/session`), and nothing here has a tool counterpart.
     */

    /**
     * Read one mode-route answer into the switch's own vocabulary.
     *
     * The route answers `{ ok: true, action, mode }` with the record as written
     * (`{ v, enabled, turn, setBy, workflowMode? }`), or `{ ok: false, code, error }`.
     * A body that says `ok` but carries no boolean is a refusal to report, not a state:
     * the switch shows a failure instead of inventing an enabled flag.
     * @param payload - the parsed body, if any.
     * @param status - HTTP status of the answer.
     * @returns the record's enabled flag, or the stated failure.
     */
    function parseModePayload(payload, status) {
      const isObject = payload !== null && typeof payload === 'object' && !Array.isArray(payload)
      const answered = `the mode route answered HTTP ${String(status)}`
      if (isObject && payload.ok === true) {
        const mode = payload.mode
        if (mode !== null && typeof mode === 'object' && typeof mode.enabled === 'boolean') {
          return { ok: true, mode }
        }
        return { ok: false, code: 'mode/internal', error: 'the mode route answered without an enabled flag' }
      }
      // A 403 is the composition's fence saying this request carried no accepted user
      // credential — the same refusal `/workflow` itself would not need, because a command
      // always runs inside a user turn. It is the reader's own condition, not a fault, so
      // it has its own code and its own sentence; the fence's status is all we know, and
      // the Host's own words for it are English. A 405 with no code is the method being
      // refused somewhere in front of this route: that has its own sentence too, because
      // "the route did not answer" sent the operator looking in the wrong place.
      const refused = status === 403 ? 'mode/user-only' : status === 405 ? 'mode/method' : 'mode/internal'
      if (!isObject) return { ok: false, code: refused, error: answered }
      const code = typeof payload.code === 'string' && payload.code !== '' ? payload.code : refused
      const error = typeof payload.error === 'string' && payload.error !== '' ? payload.error : answered
      return { ok: false, code, error }
    }

    /** POST one mode request: `{ action: 'status' }`, or `{ action: 'set', enabled }`. */
    async function sendMode(body, fetchImpl) {
      const answered = await postRoute(MODE_ROUTE_PATH, body, fetchImpl)
      if (answered.failure !== undefined) {
        return { ok: false, code: 'mode/transport', error: answered.failure }
      }
      // A refused method on a read is worth one retry over GET: the route reads that way
      // too, so a middle box that refuses POST costs the button a round-trip instead of
      // its state. A write is never retried — the POST is the only way to move the switch.
      if (answered.status === 405 && body.action === 'status') {
        const retried = await getRoute(
          MODE_ROUTE_PATH,
          { action: 'status', sessionId: body.sessionId },
          fetchImpl,
        )
        if (retried.failure === undefined) return parseModePayload(retried.payload, retried.status)
      }
      return parseModePayload(answered.payload, answered.status)
    }

    /** Read this session's toggle without writing; the route also fills in `workflowDefault`. */
    function readMode(sessionId, fetchImpl) {
      return sendMode({ action: 'status', sessionId }, fetchImpl)
    }

    /** Write the toggle — `/workflow on` (`true`) or `/workflow off` (`false`). Click-only. */
    function setModeEnabled(sessionId, enabled, fetchImpl) {
      return sendMode({ action: 'set', sessionId, enabled }, fetchImpl)
    }

    /**
     * The verbs the workflow row calls, bound to the session the slot seated on it.
     *
     * The same two functions the exports pin — `readMode` and `setModeEnabled` — with the
     * session already applied. `inject` returns exactly this object, and a harness that
     * mounts the component outside the slot machinery gets it from the same function, so
     * there is one description of how the row reaches the mode route.
     * @param sessionId - the session the slot seated the row on.
     * @returns `switchRead` (one route read) and `switchSet` (`/workflow on`, or off).
     */
    function modeVerbs(sessionId) {
      return {
        switchRead: (fetchImpl) => readMode(sessionId, fetchImpl),
        switchSet: (enabled, fetchImpl) => setModeEnabled(sessionId, enabled, fetchImpl),
      }
    }

    /**
     * Whether the switch shows one mode answer as on.
     *
     * Only a record the session itself carries and switched on counts. A `source` of
     * `'default'` is the route's way of saying "this session has no record; here is the
     * deployment default it would fall back to" — the intake does not honour that default
     * (`canAcceptBlock` reads the record), so neither does the pill, the lamp or the click.
     * A missing `source` is an older answer about a record: read as before.
     * @param mode - the `mode` object from one route answer, if any.
     * @returns true when the switch may show this session as on.
     */
    function modeShownOn(mode) {
      return mode !== undefined && mode.enabled === true && mode.source !== 'default'
    }

    /** The one line under the workflow switch, for one state, in one language. */
    function modeSwitchText(t, state) {
      if (state.phase === 'reading') return t('mode.switch.reading')
      if (state.phase === 'busy') return t('mode.switch.busy')
      if (state.phase === 'no-session') return t('mode.switch.noSession')
      if (state.phase === 'failed') return modeFailureText(t, state.code, state.error)
      // No record yet is its own answer, in both directions of the deployment default:
      // "not set yet" is what the session did, not "on" (what the default would allow) and
      // not "off" (a decision nobody made).
      if (state.mode !== undefined && state.mode.source === 'default') return t('mode.switch.notOn')
      return modeShownOn(state.mode) ? t('mode.switch.on') : t('mode.switch.off')
    }

    /**
     * One failure in the switch's words.
     *
     * The failures a reader can act on get their own sentence, because the route's own
     * words for them are a diagnostic, not an instruction: a session that is not live (a
     * child whose run has ended, a session reopened from history), a Host with no session
     * store, and a request the fence refused for want of a user credential. Pasting the route's English diagnostic into the Chinese copy is exactly how
     * `模式服务没有回应：no live session <id>` reached the screen. Every other failure still
     * carries the Host's message, which is redacted there and is the only clue for a real
     * fault.
     * @param t - the seated translator.
     * @param code - the route's stable failure code, when its answer carried one.
     * @param error - the route's own message, when its answer carried one.
     * @returns the one line under the switch.
     */
    function modeFailureText(t, code, error) {
      if (code === 'mode/not-live') return t('mode.switch.notLive')
      if (code === 'mode/unavailable') return t('mode.switch.unavailable')
      if (code === 'mode/user-only') return t('mode.switch.userOnly')
      return t('mode.switch.failed', { message: error === undefined ? '?' : String(error) })
    }

    /**
     * The `sessions` face, once this composition has one: the switch's only view of a record
     * a *command* wrote.
     *
     * `/workflow off` runs in the Host, inside a user turn. Its write answers the command, not
     * this button, so the button's own state can only learn about it from something both
     * sides share — the session log, which `sessions.binding(id).eventSource` streams to the
     * browser. The face is optional and late for the same reason `locale` and `uiWorkspace`
     * are: requiring it would leave the whole bundle pending in a composition without it, and
     * the switch has always worked with no face at all (it reads and writes over the route).
     *
     * Hence the two halves. The face itself, and the switches that mounted before it arrived:
     * the composer is registered before `apply`'s injection resolves, so "look at mount" alone
     * loses the subscription to injection order. A waiter is called once, when the face lands,
     * which makes subscribing early and subscribing late the same thing.
     */
    let modeSessions
    /** Switches waiting for {@link modeSessions}; each is called once, with the face. */
    const modeSessionWaiters = new Set()

    /**
     * Announce the `sessions` face to the switch — `undefined` when it leaves.
     *
     * A departure wakes nobody: the face is coming back only in a composition that re-adds
     * the service, and a switch already subscribed keeps the window it holds. Nothing here
     * waits on a face, so nothing can pend on one.
     * @param face - the injected `sessions` service, or `undefined` when its scope is gone.
     */
    function offerModeSessions(face) {
      modeSessions = face
      if (face === undefined) return
      const waiters = Array.from(modeSessionWaiters)
      modeSessionWaiters.clear()
      for (const waiter of waiters) waiter(face)
    }

    /**
     * One session's live event window, or `undefined` when this composition cannot give it.
     *
     * `binding` is the sessions face's own door and answers only for a session the client has
     * materialized; an older face may not carry it at all. Both, plus a window without the
     * snapshot/subscribe pair, read as "no window", which the switch treats as "never refresh
     * in the background" — not as a failure, because the switch is complete without any of it.
     * @param face - the `sessions` service, if one was injected.
     * @param sessionId - the session the switch is seated on.
     * @returns the event source to follow, if any.
     */
    function modeEventWindow(face, sessionId) {
      if (face === undefined || face === null || typeof face.binding !== 'function') return undefined
      const binding = face.binding(sessionId)
      if (binding === undefined || binding === null) return undefined
      const source = binding.eventSource
      if (source === undefined || source === null) return undefined
      if (typeof source.getSnapshot !== 'function' || typeof source.subscribe !== 'function') return undefined
      return source
    }

    /**
     * The newest `seq` among this plugin's mode records in one event window, if any.
     *
     * The window holds every durable event of the session, this plugin's records included: they
     * carry `ignorable: true`, which keeps them away from the model, not from the browser. The
     * `seq` is what dedupes — a redelivered window, a replayed page or a second subscriber
     * names the same record, so the same record may never cost a second read.
     * @param snapshot - one `SessionEventWindow` snapshot.
     * @returns the highest record seq in the window, or `undefined` when it holds none.
     */
    function newestModeSeq(snapshot) {
      const entries = snapshot === undefined || snapshot === null || !Array.isArray(snapshot.entries) ? [] : snapshot.entries
      let newest
      for (const entry of entries) {
        if (entry === null || typeof entry !== 'object' || entry.type !== 'event') continue
        const event = entry.event
        if (event === null || typeof event !== 'object' || event.type !== MODE_RECORD) continue
        const seq = event.seq
        if (typeof seq !== 'number' || !Number.isFinite(seq)) continue
        if (newest === undefined || seq > newest) newest = seq
      }
      return newest
    }

    /**
     * The workflow switch itself: one button and one state line.
     *
     * It reads once on mount and never polls — the toggle is a fact the session owns, and
     * a composer that re-read it on a timer would be work nobody asked for. A click is
     * refused while the state is unknown or the write is in flight: flipping what it has
     * not read would be guessing at a gate. After a failed read the click retries the
     * read rather than writing blind.
     *
     * The one other read is an answer to a change it was told about: a new mode record in
     * the session's event window (a command wrote the toggle) gets exactly one re-read, and
     * the same record never gets a second one. That read is not a poll — no timer, no
     * per-event read — and it is silent about failure, because the person at the keyboard
     * did nothing to fail.
     * @param props - slot runtime props: `sessionId`, the seated `t`, the `inject` seat's
     *   `switchRead` / `switchSet`, and an optional transport override (`modeSend`; tests
     *   pass a fetch-shaped stand-in; production uses the page's own fetch).
     */
    function ModeSwitch(props) {
      const t = guardedTranslator(props.t, translator(FALLBACK_LOCALE))
      const sessionId = typeof props.sessionId === 'string' && props.sessionId !== '' ? props.sessionId : undefined
      const override = typeof props.modeSend === 'function' ? props.modeSend : undefined
      const send1 = override !== undefined ? override : (typeof fetch === 'function' ? fetch.bind(undefined) : undefined)
      // The injected verbs when the slot seated them, and the identical object from the
      // same function when this component is mounted directly: one route, one read path.
      const injected = typeof props.switchRead === 'function' && typeof props.switchSet === 'function'
      const verbs = injected ? props : modeVerbs(sessionId)
      const [state, setState] = useState(() => ({
        phase: sessionId === undefined ? 'no-session' : 'reading',
        mode: undefined,
        // The route's stable failure code, kept so a failure the reader can act on gets
        // its own sentence instead of the Host's English diagnostic pasted into Chinese.
        code: undefined,
        error: undefined,
      }))
      /** Read the toggle and repaint; shared by mount and by the retry after a failure. */
      const readNow = (live) => {
        verbs.switchRead(send1).then((result) => {
          if (live !== undefined && !live()) return
          setState(result.ok === true
            ? { phase: 'ready', mode: result.mode, code: undefined, error: undefined }
            : { phase: 'failed', mode: undefined, code: result.code, error: result.error })
        })
      }
      useEffect(() => {
        if (sessionId === undefined) return undefined
        let alive = true
        readNow(() => alive)
        return () => { alive = false }
      }, [sessionId])
      useEffect(() => {
        if (sessionId === undefined) return undefined
        let alive = true
        const stop = watchMenuSwitchChanges(sessionId, 'mode', () => {
          verbs.switchRead(send1).then((result) => {
            if (!alive || result.ok !== true) return
            setState({ phase: 'ready', mode: result.mode, code: undefined, error: undefined })
          })
        })
        return () => { alive = false; stop() }
      }, [sessionId])
      useEffect(() => {
        if (sessionId === undefined) return undefined
        let alive = true
        let stop
        /** The newest record seq already accounted for: the wall against reading twice. */
        let seen
        const follow = (source) => {
          if (!alive) return
          // What the window already carried was covered by the mount read; only a record
          // that arrives afterwards is news. Baselines per subscription, so a re-subscribe
          // cannot replay history as a burst of reads.
          seen = newestModeSeq(source.getSnapshot())
          const stopThis = source.subscribe(() => {
            if (!alive) return
            const seq = newestModeSeq(source.getSnapshot())
            if (seq === undefined || (seen !== undefined && seq <= seen)) return
            seen = seq
            verbs.switchRead(send1).then((result) => {
              // Nothing repaints a switch the user did not touch with a failure: a refused
              // or lost background read leaves the last known state and its line alone.
              if (!alive || result.ok !== true) return
              setState({ phase: 'ready', mode: result.mode, code: undefined, error: undefined })
            })
          })
          stop = typeof stopThis === 'function' ? stopThis : undefined
        }
        const attach = (face) => {
          const source = modeEventWindow(face, sessionId)
          if (source !== undefined) follow(source)
        }
        const known = modeEventWindow(modeSessions, sessionId)
        if (known !== undefined) follow(known)
        // No face yet is the normal case at mount: the injection resolves after the composer
        // is registered, so the waiter is what keeps that order from deciding whether the
        // switch ever follows the session.
        else modeSessionWaiters.add(attach)
        return () => {
          alive = false
          modeSessionWaiters.delete(attach)
          if (typeof stop === 'function') stop()
        }
      }, [sessionId])
      const flip = () => {
        if (sessionId === undefined || state.phase === 'busy' || state.phase === 'reading') return
        // Nothing was read, so nothing may be written: retry the read instead.
        if (state.phase === 'failed') {
          setState((current) => ({ ...current, phase: 'reading' }))
          readNow()
          return
        }
        const next = !modeShownOn(state.mode)
        setState((current) => ({ ...current, phase: 'busy' }))
        void verbs.switchSet(next, send1).then((result) => {
          setState(result.ok === true
            ? { phase: 'ready', mode: result.mode, code: undefined, error: undefined }
            // A refused write leaves the last known state on screen and says why the click
            // did nothing, instead of repainting a toggle that was never persisted.
            : { phase: 'failed', mode: state.mode, code: result.code, error: result.error })
          if (result.ok === true) publishSwitchChange(sessionId, 'mode', 'composer')
        })
      }
      // What is known, not what was hoped for: after a refused write the last state the
      // Host reported stays on screen (with the failure line beside it), so the pill never
      // swings to a value that was never persisted. `known` is false only when no read has
      // succeeded yet — then there is no lamp and the note is the failure itself.
      // `enabledNow` is the same judgement as the state line, from the same helper: a pill
      // lit green beside "not set yet" would be the lie this change removes, and the click
      // reads its target from here too, so "not set yet" + one click means `set(true)`.
      const known = state.mode !== undefined
      const enabledNow = modeShownOn(state.mode)
      const disabled = state.phase === 'reading' || state.phase === 'busy' || state.phase === 'no-session'
      return h('div', { style: styles.loopDock, 'data-mode-switch': 'dsh-workflow-mode', 'data-mode-state': state.phase },
        h('span', { style: styles.loopLabel }, t('mode.switch.label')),
        h('button', {
          type: 'button', role: 'switch', 'aria-checked': enabledNow,
          'aria-label': t('mode.switch.aria'), title: t('mode.switch.aria'),
          'data-mode-toggle': true, disabled,
          style: enabledNow ? styles.switchOn : styles.switch,
          onClick: flip,
        }, h('span', { 'data-switch-thumb': true, 'aria-hidden': 'true', style: styles.switchThumb })),
        // The lamp is the non-textual half of "off": a filled green dot when the session
        // runs workflow work, a hollow ring when it does not, so a grey pill is never the
        // only signal and nobody reads an off switch as "still running".
        known
          ? h('span', { 'data-mode-lamp': enabledNow ? 'on' : 'off', 'aria-hidden': 'true', style: enabledNow ? styles.dockDot : styles.dockDotOff })
          : null,
        h('span', {
          style: state.phase === 'failed' ? styles.error : styles.hint,
          'data-mode-note': state.phase,
        }, modeSwitchText(t, state)))
    }

    /**
     * Register the workflow switch as one row of the model menu.
     *
     * Same rule as the heartbeats: `locale: NS` only when a locale face exists, additive
     * own id, `inject` binding the row to the session the slot seated it on, and a refusing
     * registry costs this switch and nothing else.
     * @param ctx - the browser plugin context.
     * @param i18n - live locale binding.
     * @returns a disposer, or `undefined` when the registry refused the entry.
     */
    function startModeSwitch(ctx, i18n) {
      const options = {
        name: SWITCH_SLOT,
        id: 'dsh-workflow-mode',
        order: MODE_SWITCH_ORDER,
        inject: modeVerbs,
      }
      if (i18n.locale !== undefined) options.locale = NS
      try {
        return ctx.slots.inject(SWITCH_SLOT, () => ctx.slots.register(options, ModeSwitch))
      } catch (error) {
        const message = error && error.message ? error.message : String(error)
        console.warn(`[dsh-workflow] the mode switch could not be registered (${message}); settings are unaffected.`)
        return undefined
      }
    }

    /** The workflow switch, as one object: what mounts, plus the seams the specs drive. */
    const MODE_SWITCH = {
      routePath: MODE_ROUTE_PATH, switchId: 'dsh-workflow-mode', switchOrder: MODE_SWITCH_ORDER,
      dataAttr: 'mode', actions: MODE_ACTIONS.slice(),
      component: ModeSwitch, mount: startModeSwitch,
      send: sendMode, read: readMode, set: setModeEnabled,
      parsePayload: parseModePayload, text: modeSwitchText, failureText: modeFailureText,
      url: () => routeUrl(MODE_ROUTE_PATH),
      // The door `apply` uses to hand the switch the sessions face. Exported because it is
      // the same door the specs drive: a switch told about a face in a test is told the way
      // the running page tells it, not through a test-only prop.
      offerSessions: offerModeSessions,
    }

    // Session Header menu contribution: another presentation of the same three Host routes.
    // It resolves status on demand and re-reads immediately before every write; no switch
    // state is kept in this contribution.
    const SESSION_MENU_TARGET = 'sessionHeader'
    const SESSION_MENU_ID = 'dsh-workflow-switches'
    const SESSION_MENU_ORDER = 400

    function menuSwitchLabel(t, label, state) { return t('menu.switch.state', { label, state }) }
    function menuSwitchUnavailable(t, label, reason) { return t('menu.switch.unavailable', { label, reason }) }
    function notifyMenuSwitch(ctx, message, success) {
      if (ctx.contextMenus && typeof ctx.contextMenus.notify === 'function') ctx.contextMenus.notify(message, success)
    }

    function heartbeatMenuAction(ctx, t, sessionId, switchBundle, initial) {
      const label = t(switchBundle.dataAttr + '.switch.label')
      const state = initial.ok === true
        ? switchBundle.text(t, { phase: 'ready', loop: initial.loop })
        : switchBundle.failureText(t, initial.code, initial.error)
      return {
        id: 'workflow-switch.' + switchBundle.dataAttr,
        label: initial.ok === true ? menuSwitchLabel(t, label, state) : menuSwitchUnavailable(t, label, state),
        disabled: initial.ok !== true,
        failureLabel: t('menu.switch.actionFailed', { label }),
        run: async () => {
          const current = await switchBundle.read(sessionId)
          if (current.ok !== true) { notifyMenuSwitch(ctx, switchBundle.failureText(t, current.code, current.error), false); return }
          const closing = current.loop !== undefined && current.loop.open === true
          const changed = await (closing ? switchBundle.close(sessionId) : switchBundle.open(sessionId))
          if (changed.ok !== true) { notifyMenuSwitch(ctx, switchBundle.failureText(t, changed.code, changed.error), false); return }
          publishSwitchChange(sessionId, switchBundle.dataAttr, 'menu')
          notifyMenuSwitch(ctx, t('menu.switch.done', {
            label, state: switchBundle.text(t, { phase: 'ready', loop: changed.loop }),
          }), true)
        },
      }
    }

    function modeMenuAction(ctx, t, sessionId, initial) {
      const label = t('mode.switch.label')
      const state = initial.ok === true
        ? MODE_SWITCH.text(t, { phase: 'ready', mode: initial.mode })
        : MODE_SWITCH.failureText(t, initial.code, initial.error)
      return {
        id: 'workflow-switch.mode',
        label: initial.ok === true ? menuSwitchLabel(t, label, state) : menuSwitchUnavailable(t, label, state),
        disabled: initial.ok !== true, separatorBefore: true,
        failureLabel: t('menu.switch.actionFailed', { label }),
        run: async () => {
          const current = await MODE_SWITCH.read(sessionId)
          if (current.ok !== true) { notifyMenuSwitch(ctx, MODE_SWITCH.failureText(t, current.code, current.error), false); return }
          const changed = await MODE_SWITCH.set(sessionId, !modeShownOn(current.mode))
          if (changed.ok !== true) { notifyMenuSwitch(ctx, MODE_SWITCH.failureText(t, changed.code, changed.error), false); return }
          publishSwitchChange(sessionId, 'mode', 'menu')
          notifyMenuSwitch(ctx, t('menu.switch.done', {
            label, state: MODE_SWITCH.text(t, { phase: 'ready', mode: changed.mode }),
          }), true)
        },
      }
    }

    async function resolveSessionMenuSwitches(ctx, i18n, sessionId, signal) {
      const t = guardedTranslator(i18n.t, translator(FALLBACK_LOCALE))
      const answers = await Promise.all([
        LOOP_SWITCH.read(sessionId), ITERATE_SWITCH.read(sessionId), MODE_SWITCH.read(sessionId),
      ])
      if (signal.aborted) return []
      return [
        heartbeatMenuAction(ctx, t, sessionId, LOOP_SWITCH, answers[0]),
        heartbeatMenuAction(ctx, t, sessionId, ITERATE_SWITCH, answers[1]),
        modeMenuAction(ctx, t, sessionId, answers[2]),
      ]
    }

    function startSessionMenuSwitches(ctx, i18n) {
      if (ctx.contextMenus === undefined || typeof ctx.contextMenus.register !== 'function') {
        console.warn('[dsh-workflow] the Session Header menu service is unavailable; composer switches remain available.')
        return undefined
      }
      try {
        return ctx.effect(() => ctx.contextMenus.register({
          id: SESSION_MENU_ID, target: SESSION_MENU_TARGET, order: SESSION_MENU_ORDER,
          observe: (target) => {
            const sources = [switchChangeSource]
            if (i18n.locale !== undefined) sources.push(i18n.locale)
            const eventWindow = modeEventWindow(modeSessions, target.sessionId)
            if (eventWindow !== undefined) sources.push(eventWindow)
            return sources
          },
          resolve: (target, signal) => resolveSessionMenuSwitches(ctx, i18n, target.sessionId, signal),
        }), 'dsh-workflow: Session Header switch menu')
      } catch (error) {
        const message = error && error.message ? error.message : String(error)
        console.warn('[dsh-workflow] the Session Header switch menu could not be registered (' + message + '); composer switches remain available.')
        return undefined
      }
    }

    const SESSION_MENU_SWITCHES = {
      id: SESSION_MENU_ID, target: SESSION_MENU_TARGET, order: SESSION_MENU_ORDER,
      mount: startSessionMenuSwitches, revisionSource: switchChangeSource,
    }

    /**
     * Mount the three menu rows and return one disposer that takes them away.
     *
     * Auto-continue and self-iterate are heartbeats; the workflow switch is the session
     * toggle `/workflow on|off` writes. They share a slot and nothing else: each owns a
     * route, an id and a state line, so one switch can never create, report or delete
     * another's state.
     *
     * Each mount is additive and fails soft on its own: a registry that refuses one
     * registration costs that switch and still keeps the others, and a disposer that
     * only owns the registrations that actually landed never takes down a neighbor's.
     * @param ctx - the browser plugin context.
     * @param i18n - live locale binding.
     * @returns a combined disposer, or `undefined` when nothing was registered.
     */
    function startComposerSwitches(ctx, i18n) {
      const landed = [LOOP_SWITCH.mount(ctx, i18n), ITERATE_SWITCH.mount(ctx, i18n), MODE_SWITCH.mount(ctx, i18n)]
        .filter((disposer) => typeof disposer === 'function')
      if (landed.length === 0) return undefined
      return () => {
        for (const dispose of landed) dispose()
      }
    }

    /** Required services for the page: the slot registry and the shared config forms. */
    const inject = ['slots', 'configForms', 'contextMenus']

    /**
     * Register the settings entry for one namespace, in both places it belongs.
     *
     * Two registrations, one component:
     *
     * - `plugins.item` is the card in the Plugins page. The plugin manager renders it
     *   twice (card and detail page), and it is the discoverable path: a reader looking
     *   for "what does this plugin add" starts there.
     * - `settings.section` is the left column of the Host's own Settings panel, a peer
     *   of 通用 / 模型 / 内置插件, labelled `Workflow` in both languages. It renders the
     *   same component as the whole page: it passes no `view`, so the `summary` branch
     *   never runs, and it never reads `close`.
     *
     * Both are bound to `ns` — the namespace that actually projects this plugin's
     * fields, which is normally the shipped id and otherwise the renamed Loader row —
     * and both share one `inject`, so the page cannot see two different faces.
     *
     * `locale: NS` is added only when the composition really installs a locale face:
     * the renderer throws a `SlotAssemblyError` for an entry that declares a namespace
     * while no face is installed, and a page in the wrong language beats no page.
     * @param ctx - the browser plugin context.
     * @param face - the settings mirror.
     * @param ns - namespace to bind the page to.
     * @param i18n - live locale binding: `locale` is the service when present, `t` the
     *   translator the card label and the page fallback resolve through.
     * @returns a disposer that unmounts both registrations.
     */
    function mountPage(ctx, face, ns, i18n) {
      const options = {
        name: 'plugins.item',
        id: ns,
        order: 60,
        // Re-evaluated by the plugin manager on every locale revision, so the card title
        // follows a language switch even before the seat below exists.
        label: () => i18n.t('card.title'),
        inject: () => ({
          face,
          defaultNs: ns,
          translateOwn: i18n.t,
          getForm: (name) => ctx.configForms.get(name),
          // Why the "进度" tab is not on screen, as a live observable: the tab's services
          // arrive (or never do) after this page is mounted, so a snapshot read only at
          // mount time could not report the case the reader actually hits.
          progressStatus: i18n.progress,
        }),
      }
      // Same component, same inject, same id: the Settings left column is an entry point
      // to this page, not a second page. `order: 60` matches the card's.
      const section = {
        name: 'settings.section',
        id: ns,
        order: 60,
        label: () => i18n.t('section.label'),
        inject: options.inject,
      }
      if (i18n.locale !== undefined) {
        options.locale = NS
        section.locale = NS
      }
      const disposeCard = ctx.slots.inject('plugins.item', () => ctx.slots.register(options, WorkflowPage))
      const disposeSection = ctx.slots.inject('settings.section', () => ctx.slots.register(section, WorkflowPage))
      return () => {
        if (typeof disposeSection === 'function') disposeSection()
        if (typeof disposeCard === 'function') disposeCard()
      }
    }

    /**
     * Register the settings tab while the Host serves this plugin's namespace.
     *
     * Everything the page depends on is captured through `i18n`, so a locale service that
     * arrives (or leaves) later only requires a restart of these two effects, not a
     * different code path: `start()` is the single mounting routine.
     * @param ctx - the browser plugin context.
     * @param face - the settings mirror.
     * @param i18n - live locale binding.
     * @returns a disposer that unmounts both registrations.
     */
    function startPages(ctx, face, i18n) {
      const mountServed = () => ctx.configForms.whileServed([NS], () => mountPage(ctx, face, NS, i18n))
      const served = ctx.effect(() => {
        const dispose = mountServed()
        return typeof dispose === 'function' ? dispose : () => {}
      }, 'dsh-workflow: settings page')
      // The shipped namespace id is only the default: if a profile renames the
      // Loader row, the same fields project under another id. Re-bind there and say
      // so, rather than leaving the page silently missing (t34 residual risk). When
      // nothing projects our fields the plugin is disabled or did not activate — the
      // case that swallowed the whole feature in t33 — so name it in the console.
      const identity = ctx.effect(() => {
        let announced = undefined
        let unmount = undefined
        const check = () => {
          const snapshot = face.getSnapshot()
          const resolved = resolveNamespace(snapshot.view, NS)
          if (resolved.how === 'value') {
            if (announced !== resolved.ns) {
              announced = resolved.ns
              console.warn(`[dsh-workflow] settings namespace is "${resolved.ns}", not the shipped "${NS}": the Loader row id differs. The page follows the row that projects this plugin's fields.`)
              if (unmount !== undefined) { unmount(); unmount = undefined }
              unmount = mountPage(ctx, face, resolved.ns, i18n)
            }
            return
          }
          if (resolved.how === 'missing' && snapshot.status === 'ready' && announced !== 'missing') {
            announced = 'missing'
            console.warn('[dsh-workflow] no settings namespace projects this plugin\'s fields: the row is disabled, renamed with an unreadable projection, or did not activate (see docs/LOCAL-TESTING.md#enable). The DSH Workflow page cannot appear until it does.')
          }
        }
        const off = typeof face.subscribe === 'function' ? face.subscribe(check) : undefined
        check()
        return () => {
          if (typeof off === 'function') off()
          if (unmount !== undefined) unmount()
        }
      }, 'dsh-workflow: namespace identity')
      return () => {
        if (typeof served === 'function') served()
        if (typeof identity === 'function') identity()
      }
    }

    /**
     * Mount the settings page and bind it to the composition's language setting.
     *
     * The language service is *optional and late*: it is reached through a nested
     * `ctx.inject(['locale'], …)` fiber rather than through this bundle's own `inject`.
     * A required injection would leave the whole plugin `pending` in a composition
     * without a language setting — and DSH reports pending entries as a boot failure,
     * which is a far worse outcome than English copy. When the service is there (the
     * shipped web composition always has it), this bundle registers its dictionary and
     * remounts the page with `locale: NS`, so the framework seats a live `t` that
     * re-renders on every switch — the same source Settings → General writes to.
     * @param ctx - the browser plugin context.
     */
    function apply(ctx) {
      const face = ctx.configForms.describe()
      /** Live locale binding; English until the service has been injected. */
      const i18n = { locale: undefined, t: translator(FALLBACK_LOCALE), progress: createProgressStatus() }
      ctx.effect(() => { face.ensure().catch(() => undefined) }, 'dsh-workflow: settings mirror read')

      let stop = startPages(ctx, face, i18n)
      /**
       * Disposer of the model-menu switches.
       *
       * Mounted unconditionally, unlike the panel and the tab: the switch needs nothing
       * but the slot registry this bundle already requires, and a missing switch would
       * silently take away the only user path to a loop. It is remounted with the page
       * when the locale face arrives, because that is what seats a live `t`.
       */
      let stopSwitch
      /** Whether a switch registration was attempted: the initial mount must happen once. */
      let switchMounted = false
      /** The `uiWorkspace` service once injected: the task panel opens child sessions with it. */
      let workspace
      /** Disposer of the current task-panel registration, if any. */
      let stopPanel
      /** The `uiConversation` + `sessions` faces once injected: the progress tab's data. */
      let progressServices
      /**
       * The conversation registry the task panel's chat-node producer registers into.
       *
       * Its own binding, not `progressServices.uiConversation`: the panel is mounted under
       * the *workspace* fiber and the tab under the `uiConversation` fiber, and the two
       * arrive independently. Reading it here lets `startPanel` mount the producer when the
       * registry is present and skip it when it is not, without the panel depending on the
       * tab's lifetime.
       */
      let conversationFace
      /** Disposer of the current progress-tab registrations, if any. */
      let stopProgress
      /**
       * Whether every registration this bundle owns has been dropped.
       *
       * Set by {@link teardown} and read by {@link startPanel}: once a scope the bundle
       * depended on is gone, nothing may be mounted again. Cordis disposes a fiber's
       * nested scopes before their own disposers run, so a disposer that mounts is a
       * mount into a dying scope — the registrations land nowhere, `ctx.effect` never
       * runs, and the bundle keeps a stop function for an entry that does not exist.
       */
      let disposed = false
      /** Mount the task panel under the current locale binding (no-op without a workspace). */
      const startPanel = () => {
        if (disposed) return
        if (workspace === undefined) return
        stopPanel = mountPanel(ctx, workspace, i18n, conversationFace)
      }
      /** Drop the current panel registration and mount it again. */
      const restartPanel = () => {
        if (typeof stopPanel === 'function') stopPanel()
        stopPanel = undefined
        startPanel()
      }
      /**
       * Mount the progress tab under the current locale binding.
       *
       * It needs both faces: `uiConversation` owns the view/event registries and the
       * per-target snapshot, and `sessions` resolves a child session for the "open child"
       * action. Without them the tab is not registered, and `i18n.progress` says why the
       * settings page shows no third tab.
       */
      const startProgress = () => {
        if (disposed) return
        if (progressServices === undefined) return
        stopProgress = mountProgress(ctx, progressServices, i18n, i18n.progress, () => workspace)
      }
      /** Drop the current progress-tab registrations and mount them again. */
      const restartProgress = () => {
        if (typeof stopProgress === 'function') stopProgress()
        stopProgress = undefined
        startProgress()
      }
      /**
       * Mount the model-menu switches and the Session Header menu under the current
       * locale binding.
       *
       * Three rows go into the model menu: the auto-continue loop switch, the self-iterate
       * switch after it, and the workflow switch (`/workflow on|off` in button form) last.
       * The fourth registration is the header menu, which is a separate presentation of
       * the same three Host routes. Each is remounted (rather than mounted once) for the
       * same reason the page is: the registration carries `locale: NS` only once a locale
       * face exists, and that is what makes the framework seat a `t` that repaints on a
       * language switch.
       */
      const startSwitch = () => {
        if (disposed) return
        switchMounted = true
        const landed = [
          startComposerSwitches(ctx, i18n),
          startSessionMenuSwitches(ctx, i18n),
        ].filter((dispose) => typeof dispose === 'function')
        stopSwitch = landed.length === 0 ? undefined : () => {
          for (const dispose of landed) dispose()
        }
      }
      /** Drop the current switch registration and mount it again. */
      const restartSwitch = () => {
        if (typeof stopSwitch === 'function') stopSwitch()
        stopSwitch = undefined
        startSwitch()
      }
      /**
       * Drop every registration this bundle owns. Idempotent, and it never mounts.
       *
       * This is the `locale` scope's disposer *and* the plugin's own: both want the same
       * thing — the copy is back to English, the page and the panel are gone, nothing is
       * left registered. The difference that matters is what the old version did here: it
       * called `startPages` (and `restartPanel`) again, rebuilding page slots and an
       * `ctx.effect` from inside a disposer, in a scope the framework had already torn
       * down. Rebuilding there could not succeed; it could only leak a registration whose
       * disposer belonged to a dead fiber. So this function only ever takes away.
       *
       * Dropping the page is deliberate, not incidental: a slot left mounted while its
       * `locale: NS` dictionary registration is gone would be handed a `t` that answers
       * with key ids (`guardedTranslator` is the belt to this braces, this is the fix).
       * In the shipped web composition the locale face never leaves, so this path runs on
       * unload and on a locale-plugin reload, never mid-session.
       */
      const teardown = () => {
        if (disposed) return
        disposed = true
        i18n.locale = undefined
        i18n.t = translator(FALLBACK_LOCALE)
        if (typeof stop === 'function') stop()
        stop = () => {}
        if (typeof stopSwitch === 'function') stopSwitch()
        stopSwitch = undefined
        if (typeof stopPanel === 'function') stopPanel()
        stopPanel = undefined
        if (typeof stopProgress === 'function') stopProgress()
        stopProgress = undefined
        progressServices = undefined
        conversationFace = undefined
        offerModeSessions(undefined)
        workspace = undefined
      }

      if (typeof ctx.inject === 'function') {
        ctx.inject(['locale'], (scope) => {
          const locale = scope.locale
          i18n.locale = locale
          i18n.t = typeof locale.bind === 'function' ? locale.bind(NS) : translator(activeLocale(locale))
          ctx.effect(() => locale.register(NS, { zh: ZH, en: EN }), 'dsh-workflow: dictionaries')
          ctx.effect(() => locale.register(PANEL_NS, PANEL_DICT), 'dsh-workflow: task panel dictionaries')
          // Remount so the slot carries `locale: NS`: the framework then seats a `t` the
          // renderer re-derives on every locale revision, and the page repaints in place.
          stop()
          stop = startPages(ctx, face, i18n)
          restartPanel()
          restartProgress()
          // Last, so the switch joins the list after the page and the panel: the slot is
          // additive, and the entries that existed before keep their positions.
          restartSwitch()
          const syncTitleLanguage = () => {
            const snapshot = typeof locale.getSnapshot === 'function' ? locale.getSnapshot() : undefined
            const active = snapshot && snapshot.active
            const language = typeof active === 'string' && (active === 'zh' || active.startsWith('zh-') || active.startsWith('zh_')) ? 'zh' : 'en'
            void postRoute(TITLE_LANGUAGE_ROUTE_PATH, { language }).catch(() => undefined)
          }
          syncTitleLanguage()
          const stopTitleLanguageSync = typeof locale.subscribe === 'function' ? locale.subscribe(syncTitleLanguage) : undefined
          return () => {
            if (typeof stopTitleLanguageSync === 'function') stopTitleLanguageSync()
            teardown()
          }
        })
        // `uiWorkspace` is optional and late for the same reason `locale` is: a required
        // injection would leave the plugin pending in a composition that has no workspace
        // service, and DSH reports a pending entry as a boot failure. Without it the task
        // panel is simply not registered and the stock renderer keeps the key.
        ctx.inject(['uiWorkspace'], (scope) => {
          workspace = scope.uiWorkspace
          startPanel()
          return () => {
            if (typeof stopPanel === 'function') stopPanel()
            stopPanel = undefined
            workspace = undefined
          }
        })
        // The progress tab's services are optional and late for exactly the same reason:
        // requiring them would make the whole bundle pending in a composition that has no
        // conversation service, and a missing third tab is a far smaller loss than a
        // plugin that never boots. `status.progressMissing` names the absence on the page.
        ctx.inject(['uiConversation', 'sessions'], (scope) => {
          progressServices = { uiConversation: scope.uiConversation, sessions: scope.sessions }
          // The task panel's chat-node producer needs the same registry. Two independent
          // readers of one face, so the panel is remounted here rather than made to wait
          // for the tab: a composition whose tab never mounts still draws its run block.
          conversationFace = scope.uiConversation
          restartPanel()
          // The workflow switch follows the same face for a different reason: it is how a
          // record `/workflow off` wrote reaches an already-mounted button. Two readers of one
          // injection, so no second optional dependency is added to the graph.
          offerModeSessions(scope.sessions)
          // `conversation` is the tab's *optional* third face: it is the only way to write
          // the input box (§19.4), so it is asked for on its own fiber — inside the outer
          // one, like `uiWorkspace` — rather than added to the list above. Requiring it in
          // the outer list would leave the whole tab pending in a composition that has no
          // conversation service, and a missing draft face must cost the button, not the
          // page. The tab is remounted when it arrives or leaves, so the dock follows it.
          const stopConversation = scope.inject(['conversation'], (inner) => {
            progressServices = { ...progressServices, conversation: inner.conversation }
            restartProgress()
            return () => {
              if (progressServices !== undefined) {
                const rest = { ...progressServices }
                delete rest.conversation
                progressServices = rest
              }
              restartProgress()
            }
          })
          startProgress()
          return () => {
            if (typeof stopConversation === 'function') stopConversation()
            if (typeof stopProgress === 'function') stopProgress()
            stopProgress = undefined
            progressServices = undefined
            // The registry the panel's producer was registered into is going away: drop the
            // producer with it, and remount so the panel does not keep a registration whose
            // disposer belongs to a dead fiber.
            conversationFace = undefined
            restartPanel()
            offerModeSessions(undefined)
            // The face that served the tab is gone: say so, so the page does not keep a
            // "mounted" claim about a tab nobody can open.
            i18n.progress.set('unmounted')
          }
        })
      } else {
        console.warn('[dsh-workflow] this composition cannot inject services: the settings page keeps its English copy.')
      }
      // The switch needs no optional service, so it is mounted here — after the fiber-bound
      // entries — and stays mounted for the life of the plugin. `disposed` guards the one
      // case that matters: a disposer that runs before this line must not be followed by a
      // registration nobody can drop. When the locale fiber already mounted it (that path
      // runs first), `switchMounted` keeps this from registering a second copy.
      if (!switchMounted) startSwitch()
      return teardown
    }

    exports.apply = apply
    exports.inject = inject
    exports.NS = NS
    exports.DSH_WORKFLOW_FIELDS = FIELDS
    exports.DSH_WORKFLOW_READ_ONLY = READ_ONLY
    exports.DSH_WORKFLOW_ROLES = ROLES
    // T5: kept for the bundle shape; always empty since T4 (`switchOn` fixed).
    exports.DSH_WORKFLOW_SWITCHABLE_CLASSES = []
    exports.DSH_WORKFLOW_GROUPS = GROUPS
    exports.DSH_WORKFLOW_LOCALES = LOCALES
    exports.DSH_WORKFLOW_DICT = DICT
    // D-155: the removed-key list duplicated for the browser; `test/client.spec.ts`
    // pins it equal to `REMOVED_CONFIG_KEYS` item by item.
    exports.DSH_WORKFLOW_REMOVED_KEYS = REMOVED_KEYS
    exports.DSH_WORKFLOW_CHAIN_LIMIT = CHAIN_LIMIT
    exports.DSH_WORKFLOW_ROUTE_INFLIGHT_MIN = ROUTE_INFLIGHT_MIN
    exports.DSH_WORKFLOW_ROUTE_INFLIGHT_MAX = ROUTE_INFLIGHT_MAX
    /** Internals pinned by test/client.spec.ts (no runtime caller). */
    exports.DSH_WORKFLOW_INTERNALS = {
      validate, formatError, fieldLabel, opsFor, draftOf, resolveNamespace, translate, translator, activeLocale,
      comboWarn, emptyCapWarn, limitOverrunWarn, parseConfigNotices, refreshConfigNotices, configNotices,
      CONFIG_NOTICES_ROUTE_PATH, EnumField, ROLE_ORDER, UpdateCard,
      PLUGIN_VERSION, UPDATE_LATEST, UPDATE_COMMAND,
      // The upgrade card's route verbs, so `test/update-entry.spec.ts` drives the same
      // normalisation the button does instead of a copy of it.
      UPDATE_ROUTE_PATH, checkUpdate, installUpdate, isNewerVersion,
    }
    exports.DSH_WORKFLOW_UPDATE = {
      version: PLUGIN_VERSION,
      latest: UPDATE_LATEST,
      command: UPDATE_COMMAND,
      state: UPDATE_UP_TO_DATE ? 'latest' : 'newer',
    }
    /** Task panel: the `workflow-run` node this bundle produces and draws in place of the stock pair. */
    exports.DSH_WORKFLOW_PANEL = {
      NS: PANEL_NS,
      DICT: PANEL_DICT,
      nodeKind: PANEL_NODE_KIND,
      definitionKind: PANEL_RUN_DEFINITION,
      eventNames: {
        runStart: PANEL_RUN_START_EVENT,
        agentStart: PANEL_AGENT_START_EVENT,
        agentTitle: PANEL_AGENT_TITLE_EVENT,
        agentEnd: PANEL_AGENT_END_EVENT,
        runEnd: PANEL_RUN_END_EVENT,
      },
      definition: panelRunDefinition,
      registerDefinition: registerRunDefinition,
      projectRun: panelProjectRun,
      agentTitle: panelAgentTitleOf,
      component: WorkflowRunPanel,
      mount: mountPanel,
      translate: panelTranslate,
      translator: panelTranslator,
      memberMode: panelMemberMode,
      openableKey: panelOpenableKey,
      openableMap: panelOpenableMap,
      runMode: panelRunMode,
      phaseSummary: panelPhaseSummary,
      statusKey: PANEL_STATUS_KEY,
    }
    /**
     * Progress tab: everything `test/client.spec.ts` pins, so the hand-written
     * JavaScript here and the typed rules in `src/progress-tab.ts` are compared rather
     * than assumed to agree.
     */
    exports.DSH_WORKFLOW_PROGRESS = {
      target: PROGRESS_TARGET,
      kind: PROGRESS_KIND,
      viewId: PROGRESS_VIEW_ID,
      viewOrder: PROGRESS_VIEW_ORDER,
      eventTypes: PROGRESS_EVENT_TYPES,
      detailEventType: PROGRESS_DETAIL_EVENT_TYPE,
      summaryFinalEventType: PROGRESS_SUMMARY_FINAL_EVENT_TYPE,
      summaryRejectedEventType: PROGRESS_SUMMARY_REJECTED_EVENT_TYPE,
      stages: PROGRESS_STAGES,
      detailFields: PROGRESS_DETAIL_FIELDS,
      chipKey: PROGRESS_CHIP_KEY,
      planKey: PROGRESS_PLAN_KEY,
      logStateKey: PROGRESS_LOG_STATE_KEY,
      logRoleKey: PROGRESS_LOG_ROLE_KEY,
      css: PROGRESS_CSS,
      component: ProgressView,
      eventDefinition: progressEventDefinition,
      viewDefinition: progressViewDefinition,
      Builder: ProgressSnapshotBuilder,
      mount: mountProgress,
      fold: foldProgressEvents,
      selectActiveRun,
      nodeState: progressNodeState,
      recoveredFailures: progressRecoveredFailures,
      currentFailureCount: progressCurrentFailureCount,
      percent: progressPercent,
      deriveTrack: deriveProgressTrack,
      deriveProgressFlow,
      derivePanelGraph,
      panelMermaid,
      parsePanelMermaid,
      layoutPanelGraph,
      detailFor: progressDetailFor,
      detailSources: progressDetailSources,
      detailField: progressDetailField,
      parseCoordination: parseProgressCoordination,
      createStatus: createProgressStatus,
    }
    /**
     * Exports.DSH_WORKFLOW_LOOP points into {@link LOOP_SWITCH}; the bundle object is
     * the same shape the factory returns, so the tests drive exactly what mounts.
     */
    exports.DSH_WORKFLOW_LOOP = LOOP_SWITCH
    /**
     * Model-menu self-iteration switch: the browser half of the iterate route.
     * Pinned by `test/client.spec.ts` against `ITERATE_ROUTE_PATH` in `src/loop.ts`
     * and against the identity separation in `test/iterate.spec.ts`, so the two
     * switches cannot drift into sharing a slot.
     */
    exports.DSH_WORKFLOW_ITERATE = ITERATE_SWITCH
    /**
     * Model-menu workflow switch: `/workflow on|off` as a button. Pinned by
     * `test/client.spec.ts` against the mode route's path, action list and answer
     * shape, so the button and the slash command cannot drift into two switches.
     */
    exports.DSH_WORKFLOW_MODE = MODE_SWITCH
    exports.DSH_WORKFLOW_SESSION_MENU = SESSION_MENU_SWITCHES
    return module.exports
  },
})
