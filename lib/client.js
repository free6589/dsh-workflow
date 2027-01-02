window.__ModuleLoader__.load({
  id: 'dsh-workflow',
  factory: (require) => {
    const module = { exports: {} }
    const exports = module.exports
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useMemo, useRef, useSyncExternalStore } = React

    const NS = 'dsh-workflow'

    const READ_ONLY = []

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
      { key: 'workflowDefault', group: 'mode', kind: 'enum', options: ['off', 'on'], def: 'off' },
      { key: 'taskTitleLanguage', group: 'mode', kind: 'enum', options: ['follow', 'input', 'zh', 'en'], def: 'follow' },
      { key: 'maxConcurrency', group: 'limits', kind: 'number', min: 1, max: 100, def: 10 },
      { key: 'maxTasks', group: 'limits', kind: 'number', min: 1, max: 100, def: 10 },
      { key: 'guardianModel', group: 'roles', kind: 'model', def: { provider: '', model: '' } },
      { key: 'timeoutMs', group: 'limits', kind: 'number', min: 0, max: Number.MAX_SAFE_INTEGER, def: 0 },
      { key: 'childTimeoutMs', group: 'limits', kind: 'number', min: 1000, max: 7200000, def: 7200000 },
      { key: 'replan', group: 'loop', kind: 'boolean', def: true },
      { key: 'warnOnCrossRunWriteOverlap', group: 'loop', kind: 'boolean', def: false },
      { key: 'switchOnRateLimit', group: 'roles', kind: 'boolean', def: true },
      { key: 'verificationLevel', group: 'roles', kind: 'enum', options: ['evidence', 'structural'], def: 'evidence' },
      { key: 'loopEnabled', group: 'loop', kind: 'boolean', def: false },
      { key: 'loopMaxRounds', group: 'loop', kind: 'number', min: 1, max: 100, def: 10 },
      { key: 'loopFailStreak', group: 'loop', kind: 'number', min: 1, max: 20, def: 3 },
      { key: 'loopIntervalMin', group: 'loop', kind: 'number', min: 0, max: 10080, def: 0 },
      { key: 'iterateIntervalMin', group: 'iterate', kind: 'number', min: 0, max: 10080, def: 0 },
      { key: 'iterateTemplate', group: 'iterate', kind: 'textarea', max: 4000, def: DEFAULT_ITERATE_TEMPLATE },
    ]

    const ROLES = ['planner', 'worker', 'verifier', 'supervisor', 'synthesizer']

    const CHAIN_LIMIT = 50
    const ROUTE_FIELD_LIMIT = 120

    const REMOVED_KEYS = [
      'enforceGate', 'gateRequired', 'gateScope', 'gatePreset', 'answerStrategy',
      'triageAsk', 'triageModel', 'triageClassifier', 'triageFollowupAsFast',
      'instantReceipt', 'humanSummary', 'showDiagnostics', 'historyTurns', 'historyChars',
      'maxQueuedMessages', 'maxRetries', 'maxActiveRuns', 'maxActiveRunsTotal',
      'subagentProvider', 'switchOn', 'recordRuns', 'recordLimit', 'showProgress',
      'mode', 'grokDefault', 'legacyGate',
    ]
    const ROUTE_INFLIGHT_MIN = 1
    const ROUTE_INFLIGHT_MAX = 64

    const GROUPS = ['mode', 'roles', 'limits', 'loop', 'iterate']

    const PLUGIN_VERSION = '2.0.1'
    const UPDATE_LATEST = '2.0.1'
    const UPDATE_COMMAND = 'dsh plugin --profile <profile> add github:free6589/dsh-workflow#v' + UPDATE_LATEST
    const UPDATE_UP_TO_DATE = PLUGIN_VERSION === UPDATE_LATEST

    const EN = {
      'card.title': 'DSH Workflow',
      'section.label': 'Workflow',
      'card.summary': 'Defaults for the DSH Workflow: what a session reports before /workflow, five role chains, the limits, and whether it repeats.',

      'page.intro': 'How workflow works for you.',

      'status.off': 'Off — what a session reports before /workflow',
      'status.off.detail': 'A session that has not run /workflow reports this, and the block intake takes no work there: the model cannot open a reviewed block. Messages themselves never become a workflow.',
      'status.on': 'On — what a session reports before /workflow',
      'status.on.detail': 'A reported default, nothing more: opening a reviewed block still needs the session to run /workflow on itself.',

      'group.mode': 'Session default',
      'group.limits': 'How much effort',
      'group.roles': 'Who does what',
      'group.loop': 'Repeat runs',
      'group.iterate': 'Self-iteration',

      'field.workflowDefault': 'Default before /workflow',
      'field.taskTitleLanguage': 'Task title language',
      'field.taskTitleLanguage.hint': 'Affects planner-generated task names only. Follow the active WebUI language, detect the language of your request, or pin Chinese/English.',
      'field.maxConcurrency': 'Jobs at once',
      'field.maxTasks': 'Splits per job',
      'field.timeoutMs': 'Run deadline (minutes)',
      'field.timeoutMs.hint': 'Default unlimited (0 = no timer is armed). 0 = no limit; set minutes for a deadline.',
      'field.childTimeoutMs': 'One call at most (minutes)',
      'field.childTimeoutMs.hint': 'Default 120 minutes. One agent() call runs this long before the run stops waiting on it; the Guardian stall budget follows this number too; the run deadline still caps the whole run.',
      'field.guardianModel': 'Guardian (stall judge)',
      'field.guardianModel.hint': 'Judges a stalled child before it is killed: wait extends by 5 minutes at most twice, never past the run deadline. Empty = off, a timed-out call fails straight to retry.',
      'field.loopEnabled': 'Repeat by default',
      'field.loopEnabled.hint': 'Stored as this deployment\'s default and validated on every load, but nothing opens a loop automatically yet: the repeat switch in the composer is what actually starts one. Turn this on to record the intent for the driver, not to start anything.',
      'field.replan': 'Join a running plan (mid-run)',
      'field.replan.hint': 'On by default. A message sent while a run is working is answered at once and joins that run at the next wave boundary; settled work is never redone. Turn it off to give every message its own round.',
      'field.switchOnRateLimit': 'Switch model on 429',
      'field.switchOnRateLimit.hint': 'On by default: a rate-limited (429) route advances to the next model in the chain. Off: only the other failure classes advance, and a 429 keeps the route for the task retry.',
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
      'unit.deadlineMinutes': 'min · 0 = no limit',
      'unit.childMinutes': 'min',
      'unit.rounds': 'rounds',
      'unit.failures': 'in a row',
      'unit.minutes': "min · 0 = the loop's floor",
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

      'view.progress': 'Progress',
      'progress.chip.waiting': 'Waiting for you',
      'progress.chip.running': 'Running',
      'progress.chip.done': 'Done',
      'progress.chip.failed': 'Not passed',
      'progress.chip.cancelled': 'Cancelled',
      'progress.flow.start': 'Start',
      'progress.flow.plan': 'Plan',
      'progress.flow.execute': 'Execute',
      'progress.flow.check': 'Check',
      'progress.flow.review': 'Review',
      'progress.flow.summarize': 'Summarize',
      'progress.flow.end': 'End',
      'progress.flow.accept': 'Accept',
      'progress.flow.draft': 'Draft {n}',
      'progress.flow.attempt': 'Attempt {n}',
      'progress.step.execute': 'Execute',
      'progress.step.check': 'Check',
      'progress.step.review': 'Review',
      'progress.verify.isolated': 'Real-machine check',
      'progress.verify.human': 'User-perspective check',
      'progress.verify.ledger': 'Ledger check',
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
      'progress.panel.legend.traced': "Lit wire: the traced step's own connections",
      'progress.panel.legend.untraced': 'Dimmed wire: every other connection',
      'progress.panel.legend.rings': 'Bars on a task card: the steps it walked (execute, check, review) — green once finished',
      'progress.panel.legend.checks': 'Three dots: ledger / real-machine / user-perspective checks',
      'progress.panel.legend.pending': 'Dim means nothing was reported, never that it failed',
      'progress.panel.legend.help': 'Legend',
      'progress.panel.rings': 'Steps this task walked',
      'progress.panel.checks': 'Three checks',
      'progress.panel.calls': 'Calls',
      'progress.panel.collapse': 'Hide',
      'progress.panel.images': 'Result images',
      'progress.panel.image': 'Result image',
      'progress.panel.imageFailed': 'This image could not be loaded',
      'progress.plan.waiting': 'Waiting',
      'progress.plan.running': 'Doing',
      'progress.plan.done': 'Passed',
      'progress.plan.failed': 'Not passed',
      'progress.plan.cancelled': 'Cancelled',
      'progress.task.detail': 'Detail',
      'progress.log.done': 'Did it',
      'progress.log.passed': 'Passed',
      'progress.log.reviewed': 'Approved',
      'progress.log.running': 'Checking',
      'progress.log.failed': 'Not passed',
      'progress.log.shipped': 'Shipped',
      'progress.log.cancelled': 'Cancelled',
      'progress.final.mark': '(final)',
      'progress.final.rejected': 'Every draft was rejected: {n}',
      'progress.final.rejectedStage': 'Held at {stage}',
      'progress.final.rejectedReason': 'Last failure: {reason}',
      'progress.dock.start': 'Start',
      'progress.dock.fill': 'yes',
      'progress.dock.filled': 'Filled the box; press send',
      'progress.member.open': 'Open child session',
      'progress.chain.execute': 'Execute',
      'progress.chain.check': 'Verify',
      'progress.chain.review': 'Review',
      'progress.unphased': 'Unphased',
      'progress.empty.title': 'No workflow progress in this session yet',
      'progress.houseRule.violation': 'House rule is on: {count} subagent(s) did multi-step work without going through the workflow',
      'progress.roster.title': 'Duty roster',
      'progress.roster.doing': 'Working',
      'progress.roster.done': 'Finished',
      'progress.roster.failed': 'Failed',
      'progress.roster.row': 'Subagent',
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

      'loop.switch.label': 'Auto-continue',
      'loop.switch.aria': 'Auto-continue this session',
      'loop.switch.off': 'Disabled',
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

      'mode.switch.label': 'Enable workflow',
      'mode.switch.aria': 'Enable or disable the workflow for this session',
      'mode.switch.off': 'Disabled',
      'mode.switch.on': 'Enabled',
      'mode.switch.notOn': 'Not set yet — runs follow this deployment\'s default',
      'mode.switch.reading': 'Checking…',
      'mode.switch.busy': 'Working…',
      'mode.switch.noSession': 'No session to switch',
      'mode.switch.failed': 'The workflow mode service did not answer: {message}',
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

      'status.off': '关：没打过 /workflow 的会话报这个',
      'status.off.detail': '没打过 /workflow 的会话报的就是这个，接单台在那里不接活：模型开不出可复核的块。消息本身永远不会变成工作流。',
      'status.on': '开：没打过 /workflow 的会话报这个',
      'status.on.detail': '只是报出来的默认值：要在这个会话里开可复核的块，还得这个会话自己打一句 /workflow。',

      'group.mode': '会话默认',
      'group.limits': '下多大力气',
      'group.roles': '谁来干',
      'group.loop': '自动接着干',
      'group.iterate': '自迭代',

      'field.workflowDefault': '没打 /workflow 时的默认',
      'field.taskTitleLanguage': '任务名称语言',
      'field.taskTitleLanguage.hint': '只影响规划器自动生成的任务名称，不改变任务内容。可跟随 WebUI、按用户输入判断，或固定中文/英文。',
      'field.maxConcurrency': '同时干几件',
      'field.maxTasks': '一次拆几件',
      'field.timeoutMs': '运行死线（分钟）',
      'field.timeoutMs.hint': '默认不限时（0 = 不设 timer）。0 = 不限时；填分钟数即设死线。',
      'field.childTimeoutMs': '单次调用上限（分钟）',
      'field.childTimeoutMs.hint': '默认 120 分钟。一次 agent() 调用最多跑这么久，超时只重试该任务；守卫判停预算同样跟这个数；整轮仍受运行死线约束。',
      'field.guardianModel': '守卫（判停模型）',
      'field.guardianModel.hint': '子代理卡死先取证再判：判 wait 最多延长 5 分钟×2，且不越过运行死线；留空 = 不判停，超时直接按失败重试。',
      'field.loopEnabled': '默认自动续跑',
      'field.loopEnabled.hint': '这个值会被保存、每次加载都会校验，但目前没有任何东西会自动开续跑：真正开始续跑的是输入框里的那个开关。打开它只是把这个意图记下来，不会启动任何东西。',
      'field.replan': '跑中并入活计划',
      'field.replan.hint': '默认打开。跑中发来的消息立刻得到回执，并在下个波边界并入正在跑的计划；已验证的成果不会重做。关掉后，每条消息另起一轮。',
      'field.switchOnRateLimit': '限流（429）时换模型',
      'field.switchOnRateLimit.hint': '默认打开：限流（429）时换到链上的下一个模型。关掉后只有其它失败类别换人，429 留在原路由交给任务重试。',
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
      'unit.minutes': '分钟 · 0 = 用循环自己的下限',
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

      'view.progress': '进度',
      'progress.chip.waiting': '等你点头',
      'progress.chip.running': '进行中',
      'progress.chip.done': '已完成',
      'progress.chip.failed': '未通过',
      'progress.chip.cancelled': '已取消',
      'progress.flow.start': '起点',
      'progress.flow.plan': '规划',
      'progress.flow.execute': '执行',
      'progress.flow.check': '检查',
      'progress.flow.review': '复核',
      'progress.flow.summarize': '汇总',
      'progress.flow.end': '终点',
      'progress.flow.accept': '验收',
      'progress.flow.draft': '第 {n} 稿',
      'progress.flow.attempt': '第 {n} 遍',
      'progress.step.execute': '执行',
      'progress.step.check': '检查',
      'progress.step.review': '复核',
      'progress.verify.isolated': '真机验',
      'progress.verify.human': '用户视角验',
      'progress.verify.ledger': '账面验',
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
      'progress.panel.legend.traced': '亮线：点中那一步自己的连线',
      'progress.panel.legend.untraced': '暗线：其余连线',
      'progress.panel.legend.rings': '任务卡上的横格：它真走过的步子（执行、检查、复核），走完一步绿一格',
      'progress.panel.legend.checks': '三点：三验，账面验·真机验·用户视角验',
      'progress.panel.legend.pending': '暗色是没报到，不是没过',
      'progress.panel.legend.help': '说明',
      'progress.panel.rings': '这张卡走过的步子',
      'progress.panel.checks': '三验',
      'progress.panel.calls': '调用',
      'progress.panel.collapse': '收起',
      'progress.panel.images': '效果图',
      'progress.panel.image': '效果图',
      'progress.panel.imageFailed': '这张图没能加载',
      'progress.plan.waiting': '等着',
      'progress.plan.running': '在做',
      'progress.plan.done': '过了',
      'progress.plan.failed': '没过',
      'progress.plan.cancelled': '没做',
      'progress.task.detail': '详情',
      'progress.log.done': '做完',
      'progress.log.passed': '过了',
      'progress.log.reviewed': '通过',
      'progress.log.running': '正在看',
      'progress.log.failed': '没过',
      'progress.log.shipped': '交卷',
      'progress.log.cancelled': '取消',
      'progress.final.mark': '（定稿）',
      'progress.final.rejected': '第 {n} 稿全被退回',
      'progress.final.rejectedStage': '卡在{stage}',
      'progress.final.rejectedReason': '最后不过：{reason}',
      'progress.dock.start': '开工',
      'progress.dock.fill': '确认',
      'progress.dock.filled': '已填进输入框，按发送',
      'progress.member.open': '打开子会话',
      'progress.chain.execute': '执行',
      'progress.chain.check': '检查',
      'progress.chain.review': '复核',
      'progress.unphased': '未分阶段',
      'progress.empty.title': '这次会话还没有工作流进度',
      'progress.houseRule.violation': '家规开着：{count} 个子代理绕开工作流干了活',
      'progress.roster.title': '值班表',
      'progress.roster.doing': '在干',
      'progress.roster.done': '干完',
      'progress.roster.failed': '没过',
      'progress.roster.row': '子代理',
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

      'mode.switch.label': '启用workflow',
      'mode.switch.aria': '为当前会话启用或关闭工作流',
      'mode.switch.off': '已关闭',
      'mode.switch.on': '已启用',
      'mode.switch.notOn': '尚未设置——运行按这个部署的默认值决定',
      'mode.switch.reading': '读取中…',
      'mode.switch.busy': '处理中…',
      'mode.switch.noSession': '还没有可切换的会话',
      'mode.switch.failed': '工作流开关服务没有回应：{message}',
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
      'update.check': '检查有没有新版本',
      'update.install': '安装 {target}',
      'update.installing': '正在安装…',
      'update.refresh': '新版本要等这个页面刷新之后才生效。',
      'update.unavailable': '这个宿主装不了——用上面的命令装。',
      'update.failed': '升级没成：{message}',
    }

    const LOCALES = ['zh', 'en']
    const DICT = { zh: ZH, en: EN }
    const FALLBACK_LOCALE = 'en'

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

    function translator(locale) {
      return (key, params) => translate(locale, key, params)
    }

    const UNRESOLVED_COPY = '—'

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

    const STATUS_COLOR = {
      doing: 'var(--dsw-alias-state-business-primary, #2f6fed)',
      done: 'var(--dsw-alias-state-success-primary, #1a9d5a)',
      failed: 'var(--dsw-alias-state-error-primary, #d33b3b)',
      blocked: 'var(--dsw-alias-state-warn-primary, #b7791f)',
      pending: 'var(--dsw-alias-state-idle-primary, #9aa0a6)',
    }

    function activeLocale(locale) {
      if (locale === undefined || locale === null || typeof locale.getSnapshot !== 'function') return FALLBACK_LOCALE
      const snapshot = locale.getSnapshot()
      return snapshot === undefined || snapshot.active === undefined ? FALLBACK_LOCALE : snapshot.active
    }

    const emptyRoles = () => ({ planner: [], worker: [], verifier: [], synthesizer: [], supervisor: [] })
    const clone = (value) => {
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

    const validate = (draft) => {
      const errors = []
      for (const field of FIELDS) {
        if (field.kind === 'number') {
          const raw = draft[field.key]
          if (!Number.isSafeInteger(raw) || raw < field.min || raw > field.max) {
            errors.push({ key: 'error.number', params: { key: field.key, min: field.min, max: field.max } })
          }
        } else if (field.kind === 'boolean') {
          if (typeof draft[field.key] !== 'boolean') {
            errors.push({ key: 'error.badBoolean', params: { key: field.key } })
          }
        } else if (field.kind === 'enum') {
          const known = field.options.map((option) => String(option))
          if (!known.includes(String(draft[field.key]))) {
            errors.push({ key: 'error.badEnum', params: { key: field.key } })
          }
        } else if (field.kind === 'textarea') {
          const raw = typeof draft[field.key] === 'string' ? draft[field.key] : ''
          if (raw.length > field.max) {
            errors.push({ key: 'error.badTemplate', params: { key: field.key, limit: field.max } })
          }
        } else if (field.kind === 'model') {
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
          const capRaw = route === undefined || route === null ? undefined : route.maxInFlight
          if (capRaw !== undefined && capRaw !== null && String(capRaw).trim() !== '') {
            const cap = Number(capRaw)
            if (!Number.isSafeInteger(cap) || cap < ROUTE_INFLIGHT_MIN || cap > ROUTE_INFLIGHT_MAX) {
              errors.push({ key: 'error.badCap', params: { role, index: index + 1, min: ROUTE_INFLIGHT_MIN, max: ROUTE_INFLIGHT_MAX } })
            }
          }
          const key = `${provider}::${model}`
          if (model !== '' && seen.has(key)) errors.push({ key: 'error.duplicate', params: { role, index: index + 1 } })
          if (model !== '') seen.add(key)
        })
      }
      return errors
    }

    function comboWarn(draft) {
      return false
    }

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

    const CONFIG_NOTICES_ROUTE_PATH = '/dsh-workflow/config-notices'

    function createNoticesStore() {
      let value = []
      const listeners = new Set()
      return {
        set(next) {
          const same = next.length === value.length && next.every((key, index) => key === value[index])
          value = next
          if (same) return
          for (const listener of listeners) listener()
        },
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        getSnapshot: () => value,
      }
    }

    const configNotices = createNoticesStore()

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

    async function refreshConfigNotices(fetchImpl) {
      const answered = await getRoute(CONFIG_NOTICES_ROUTE_PATH, {}, fetchImpl)
      const keys = answered.failure === undefined && answered.status === 200 ? parseConfigNotices(answered.payload) : []
      configNotices.set(keys)
      return keys
    }

    const FIELD_KEYS = new Set(FIELDS.map((field) => field.key))

    function fieldLabel(t, key) {
      return FIELD_KEYS.has(key) ? t(`field.${key}`) : key
    }

    function formatError(error, t) {
      const source = error === undefined || error.params === undefined ? {} : error.params
      const params = { ...source }
      if (typeof params.role === 'string') params.role = t(`role.${params.role}`)
      if (typeof params.key === 'string') params.key = fieldLabel(t, params.key)
      return t(error.key, params)
    }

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
      state: { display: 'flex', flexDirection: 'column', gap: '10px', alignItems: 'flex-start', padding: '4px 2px' },
      control: { minWidth: 0, paddingTop: '6px' },
      input: { width: '100%', minWidth: 0, boxSizing: 'border-box', height: '32px', padding: '0 10px', borderRadius: '8px', border: '1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.4))', background: 'transparent', color: 'inherit', font: 'inherit', fontSize: '13px' },
      narrow: { maxWidth: '220px' },
      statusOn: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', rowGap: '4px', border: `1px solid ${STATUS_COLOR.done}`, background: 'var(--dsw-alias-state-success-tertiary, rgba(26,157,90,0.10))', borderRadius: '10px', padding: '10px 14px', fontSize: '13px' },
      statusOff: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', rowGap: '4px', border: `1px solid var(--dsw-alias-border-l2, var(--dsw-alias-border-l2, rgba(128,128,128,0.28)))`, background: 'var(--dsw-alias-fill-l2, var(--dsw-alias-fill-l2, rgba(128,128,128,0.08)))', borderRadius: '10px', padding: '10px 14px', fontSize: '13px' },
      statusDot: { display: 'inline-block', width: '8px', height: '8px', borderRadius: '50%', marginRight: '8px', flex: 'none' },
      warn: { border: '1px solid var(--dsw-alias-state-warn-primary, currentColor)', background: 'var(--dsw-alias-state-warn-tertiary, rgba(183,121,31,0.12))', borderRadius: '10px', padding: '9px 13px', fontSize: '12px', lineHeight: 1.6 },
      danger: { display: 'flex', flexDirection: 'column', gap: '0', border: '1px solid var(--dsw-alias-state-warn-primary, currentColor)', background: 'var(--dsw-alias-state-warn-tertiary, rgba(183,121,31,0.12))', borderRadius: '12px', padding: '16px 20px 8px' },
      chain: { display: 'flex', flexDirection: 'column', gap: '8px', borderLeft: '2px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.25))', paddingLeft: '12px', maxHeight: '340px', overflowY: 'auto', paddingRight: '4px', paddingTop: '2px', paddingBottom: '2px' },
      roleCard: { display: 'flex', flexDirection: 'column', gap: '10px', background: 'var(--dsw-alias-bg-l1, rgba(128,128,128,0.05))', border: '1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.16))', borderRadius: '10px', padding: '12px 14px' },
      roleHead: { display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' },
      roleIndex: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '22px', height: '22px', borderRadius: '50%', background: 'var(--dsw-alias-fill-l2, rgba(59,110,246,0.12))', color: 'var(--dsw-alias-link, #3b6ef6)', fontSize: '12px', fontWeight: 700, flex: 'none' },
      route: { display: 'flex', gap: '8px', alignItems: 'center' },
      switch: { position: 'relative', width: '38px', height: '21px', borderRadius: '999px', border: 0, cursor: 'pointer', flex: 'none', background: 'var(--dsw-alias-state-idle-primary, #d1d5db)', display: 'inline-flex', alignItems: 'center', justifyContent: 'flex-start', padding: '2px' },
      switchOn: { position: 'relative', width: '38px', height: '21px', borderRadius: '999px', border: 0, cursor: 'pointer', flex: 'none', background: 'var(--dsw-alias-state-success-primary, #2f9e44)', display: 'inline-flex', alignItems: 'center', justifyContent: 'flex-end', padding: '2px' },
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
      loopDock: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', padding: '2px 2px', fontSize: '12px', lineHeight: 1.5, color: 'var(--dsw-alias-label-secondary, inherit)' },
      loopLabel: { fontWeight: 600 },
      dockDot: { display: 'inline-block', width: '8px', height: '8px', borderRadius: '50%', flex: 'none', background: STATUS_COLOR.done },
      dockDotOff: { display: 'inline-block', width: '8px', height: '8px', borderRadius: '50%', flex: 'none', boxSizing: 'border-box', border: '2px solid var(--dsw-alias-border-l2, var(--dsw-alias-border-l2, rgba(128,128,128,0.7)))', background: 'transparent' },
    }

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
        '@media (max-width: 560px) { .gw-chain { padding-left: 8px !important; } }',
'@media (max-width: 560px) { .gw-route-row { flex-wrap: wrap; gap: 6px; }',
'  .gw-route-row > .gw-route-provider-wrap, .gw-route-row > .gw-route-model-wrap { flex: 1 1 calc(50% - 22px) !important; }',
'  .gw-route-row > .gw-route-cap-wrap { flex: 0 0 64px !important; margin-left: 24px; }',
'  .gw-route-row > button[data-remove-route] { margin-left: auto; }',
'}',
      ].join('\n'))
    }

    function resolveNamespace(view, defaultNs) {
      const namespaces = view === undefined || view.namespaces === undefined ? [] : view.namespaces
      const byId = namespaces.find((item) => item.ns === defaultNs)
      if (byId !== undefined) return { ns: defaultNs, how: 'id' }
      const byValue = namespaces.find((item) => {
        const value = item.value !== undefined && item.value !== null ? item.value : {}
        if (value.roles === undefined || value.roles === null || typeof value.roles !== 'object') return false
        if (!ROLES.every((role) => Array.isArray(value.roles[role]))) return false
        return FIELDS.every((field) => field.key in value)
      })
      if (byValue !== undefined) return { ns: byValue.ns, how: 'value' }
      return { ns: defaultNs, how: view === undefined ? 'default' : 'missing' }
    }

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
        writable: view === undefined || view.writable !== false,
      }
    }

    function readCatalog(face) {
      try {
        if (face === undefined || face === null || typeof face.getSnapshot !== 'function') return undefined
        const snapshot = face.getSnapshot()
        const namespaces = snapshot === undefined || snapshot.view === undefined || snapshot.view.namespaces === undefined
          ? []
          : snapshot.view.namespaces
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
        h('span', { 'data-switch-thumb': true, 'aria-hidden': 'true', style: styles.switchThumb })),
        h('span', null, label))
    }

    function EnumField(props) {
      const { field, value, disabled, onChange, t, id, ariaLabel } = props
      const optionKey = (option) => `option.${field.key}.${option}`
      const known = new Set(field.options.map((option) => String(option)))
      const current = String(value)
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

    function UpdateCard(props) {
      const { t } = props
      const fetchImpl = typeof props.updateFetch === 'function'
        ? props.updateFetch
        : (typeof fetch === 'function' ? fetch.bind(undefined) : undefined)
      const [copied, setCopied] = useState(false)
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
      const readback = state.installed !== undefined
        ? state.installed.to
        : (state.restored !== undefined && state.restored !== null
          ? state.restored
          : (known !== undefined && known.current !== null ? known.current : PLUGIN_VERSION))
      const target = known !== undefined && known.latest !== null ? known.latest : UPDATE_LATEST
      const newer = isNewerVersion(target, readback)
      const canInstall = known !== undefined && known.canInstall === true && newer
      const blind = known !== undefined && known.latest === null
      const answered = known !== undefined && known.latest !== null
      const nothingToDo = blind || (answered && !newer)

      const applyStatus = (result) => {
        if (result.ok !== true) {
          setState((live) => ({ ...live, phase: 'failed', checking: false, code: result.code, error: result.error }))
          return
        }
        const update = result.update
        const latest = update.latest !== null ? update.latest : UPDATE_LATEST
        const installedNow = update.current !== null ? update.current : PLUGIN_VERSION
        setState({
          phase: update.latest === null || isNewerVersion(latest, installedNow) ? 'check' : 'latest',
          status: update,
          checking: false,
          installed: undefined,
          restored: undefined,
          code: undefined,
          error: undefined,
          command: undefined,
        })
      }

      const runCheck = () => {
        setState((live) => ({
          ...live,
          phase: 'check',
          checking: true,
          code: undefined,
          error: undefined,
          command: undefined,
        }))
        void checkUpdate(fetchImpl).then(applyStatus)
      }

      const install = () => {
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
              command: typeof result.command === 'string' && result.command !== ''
                ? result.command
                : live.command,
            }))
            return
          }
          setState((live) => ({
            ...live,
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
          ? h('button', {
            type: 'button', style: styles.button, disabled: state.checking === true, onClick: runCheck,
            'data-action': 'update-check',
          }, t('update.check'))
          : state.phase === 'check' && canInstall
            ? h('button', {
              type: 'button', style: styles.primary, disabled: state.checking === true, onClick: install,
              'data-action': 'update-install',
            }, t('update.install', { target }))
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
        h('p', { style: styles.hint },
          blind
            ? t('update.body.blind', { current: readback })
            : answered && !newer
              ? t('update.body.latest', { current: readback, target })
              : t('update.body', { current: readback, target, command })),
        nothingToDo
          ? null
          : h('p', { style: styles.mono, 'data-gw-update-command': true }, command),
        state.phase === 'failed' || known === undefined || known.latest === null
          ? null
          : h('p',
            { style: styles.hint, 'data-gw-update-state': newer ? 'newer' : 'latest' },
            newer ? t('update.state.newer', { target }) : t('update.state.latest')),
        known !== undefined && known.canInstall !== true && newer
          ? h('p',
            {
              style: styles.warn,
              'data-gw-update-unavailable': true,
              'data-gw-update-reason': known.reason === undefined ? 'update/unavailable' : known.reason,
            },
            t('update.unavailable'))
          : null,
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
      const t = guardedTranslator(props.t, typeof props.translateOwn === 'function' ? props.translateOwn : translator(FALLBACK_LOCALE))
      if (props.view === 'summary') {
        return t('card.summary')
      }
      const namespace = useNamespace(props.face, props.defaultNs === undefined ? NS : props.defaultNs)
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
      const revision = entry === undefined ? undefined : entry.revision
      const stamp = `${String(revision)}:${namespace.status}`
      useEffect(() => { setDraft(draftOf(value)) }, [stamp])
      const errors = useMemo(() => validate(draft), [draft])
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
      const warnLimits = useMemo(() => limitOverrunWarn(entry), [entry, value, stamp])
      const pendingOps = useMemo(() => {
        if (ops.length > 0) return ops
        return warnLimits.map((item) => ({ op: 'set', path: [item.key], value: draft[item.key] }))
      }, [ops, warnLimits, draft])
      const warnRemoved = useSyncExternalStore(configNotices.subscribe, configNotices.getSnapshot)
      useEffect(() => { void refreshConfigNotices() }, [])
      const disabled = saving || namespace.status !== 'ready' || entry === undefined || namespace.writable === false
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
          setMessage(accepted === true ? { kind: 'ok', key: 'status.saved' } : { kind: 'error', key: 'status.refused' })
        } catch (error) {
          setMessage({ kind: 'error', key: 'status.writeFailed', params: { message: (error && error.message) || error } })
        } finally {
          setSaving(false)
        }
      }

      const retry = typeof props.face !== 'undefined' && props.face !== null && typeof props.face.load === 'function'
        ? () => {
          setRetrying(true)
          Promise.resolve()
            .then(() => props.face.load())
            .catch(() => undefined)
            .then(() => setRetrying(false))
        }
        : undefined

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

      const fieldByKey = (key) => FIELDS.find((field) => field.key === key)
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
        const shown = raw === '' || raw === undefined ? '' : String(Number(raw) / scale)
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
        h('div', { style: styles.card },
          h('h3', { style: styles.groupTitle }, t('group.roles')),
          h('div', { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
            h(GuardianModelRow, {
              route: draft.guardianModel,
              disabled, catalog, t,
              onChangeRoute: (next) => onChange('guardianModel', { provider: '', model: '', ...next }),
            }),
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
        h('div', { style: styles.card },
          h('h3', { style: styles.groupTitle }, t('group.limits')),
          numberRow('maxConcurrency'),
          numberRow('maxTasks'),
          numberRow('timeoutMs'),
          h('p', { style: styles.hint, 'data-gw-timeout-hint': true }, t('field.timeoutMs.hint')),
          numberRow('childTimeoutMs'),
          h('p', { style: styles.hint, 'data-gw-child-timeout-hint': true }, t('field.childTimeoutMs.hint'))),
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
          h(FieldRow, {
            key: 'warnOnCrossRunWriteOverlap', fieldKey: 'warnOnCrossRunWriteOverlap',
            title: t('field.warnOnCrossRunWriteOverlap'),
            control: h(Toggle, {
              on: draft.warnOnCrossRunWriteOverlap === true, disabled,
              id: 'gw-field-warnOnCrossRunWriteOverlap', ariaLabel: t('field.warnOnCrossRunWriteOverlap'),
              onFlip: (next) => onChange('warnOnCrossRunWriteOverlap', next),
              label: t(draft.warnOnCrossRunWriteOverlap === true ? 'option.replan.on' : 'option.replan.off'),
            }),
          }),
          h('p', { style: styles.hint, 'data-gw-overlap-hint': true }, t('field.warnOnCrossRunWriteOverlap.hint')),
          numberRow('loopMaxRounds'),
          numberRow('loopFailStreak'),
          numberRow('loopIntervalMin')),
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
    const PANEL_NS = 'dsh-workflow-panel'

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

    const PANEL_STATUS_KEY = {
      running: 'status.running',
      completed: 'status.completed',
      failed: 'status.failed',
      cancelled: 'status.cancelled',
      interrupted: 'status.interrupted',
      unknown: 'status.unknown',
    }

    const PANEL_UNKNOWN_STATUS = 'unknown'

    function panelStatusText(status, t) {
      return t(PANEL_STATUS_KEY[status] === undefined ? PANEL_STATUS_KEY[PANEL_UNKNOWN_STATUS] : PANEL_STATUS_KEY[status])
    }

    const PANEL_STATUS_COLOR = {
      running: STATUS_COLOR.doing,
      completed: STATUS_COLOR.done,
      failed: STATUS_COLOR.blocked,
      cancelled: STATUS_COLOR.blocked,
      interrupted: STATUS_COLOR.blocked,
    }

    function panelStatusColor(status) {
      return PANEL_STATUS_COLOR[status] === undefined ? STATUS_COLOR.pending : PANEL_STATUS_COLOR[status]
    }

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

    function panelTranslator(locale) {
      return (key, params) => panelTranslate(locale, key, params)
    }

    function panelAbnormal(status) {
      return status === 'failed' || status === 'cancelled' || status === 'interrupted'
    }

    function panelRunMode(data) {
      if (panelAbnormal(data.status)) return 'abnormal'
      if (data.status === 'running') return 'running'
      const members = []
      for (const phase of data.phases) for (const member of phase.members) members.push(member.status)
      if (members.some(panelAbnormal)) return 'abnormal'
      return members.includes('running') ? 'running' : 'clean'
    }

    function panelMemberMode(child, identity, parentSessionId) {
      if (child === undefined || child === null || typeof child !== 'object') return undefined
      if (typeof parentSessionId === 'string' && child.parentId !== parentSessionId) return undefined
      if (identity === undefined || identity === null || typeof identity !== 'object') return undefined
      const mode = identity.mode
      if (mode !== 'continuable' && mode !== 'one-shot') return undefined
      return mode
    }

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

    function panelOpenableMap(key) {
      const map = new Map()
      if (typeof key !== 'string' || key === '') return map
      for (const part of key.split('\u0000')) {
        const at = part.lastIndexOf('=')
        if (at > 0) map.set(part.slice(0, at), part.slice(at + 1))
      }
      return map
    }

    function panelPhaseSummary(members, t) {
      const counts = new Map()
      for (const member of members) {
        const status = PANEL_STATUS_KEY[member.status] === undefined ? PANEL_UNKNOWN_STATUS : member.status
        counts.set(status, (counts.get(status) ?? 0) + 1)
      }
      const count = (status) => counts.get(status) ?? 0
      const active = ['running', 'failed', 'cancelled', 'interrupted', PANEL_UNKNOWN_STATUS].filter((status) => count(status) > 0)
      if (active.length === 0) return t('statusCount.completed', { count: count('completed') })
      const ordered = count('completed') > 0 ? ['completed', ...active] : active
      return ordered.map((status) => t(`statusCount.${status}`, { count: count(status) })).join(' · ')
    }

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

    function WorkflowRunPanel(props) {
      const data = props.node.data
      const t = guardedTranslator(props.t, props.panelT)
      const openKey = props.useSessions((sessions) => panelOpenableKey(sessions, data.phases, props.sessionId))
      const navigable = useMemo(() => panelOpenableMap(openKey), [openKey])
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

    const PANEL_RUN_DEFINITION = 'dsh-workflow-run'
    const PANEL_NODE_KIND = 'workflow-run'
    const PANEL_RUN_START_EVENT = 'plugin:dsh-workflow/progress/run-start'
    const PANEL_AGENT_START_EVENT = 'plugin:dsh-workflow/progress/agent-start'
    const PANEL_AGENT_END_EVENT = 'plugin:dsh-workflow/progress/agent-end'
    const PANEL_RUN_END_EVENT = 'plugin:dsh-workflow/progress/run-end'
    const PANEL_AGENT_TITLE_EVENT = 'plugin:dsh-workflow/progress/agent-title'
    const PANEL_TITLE_CHARS = 96

    function panelPhaseKey(phase) {
      return phase === null ? 'missing' : `value:${phase.length}:${phase}`
    }

    function panelAgentTitleOf(data) {
      const raw = typeof data.title === 'string' ? data.title.replace(/\s+/g, ' ').trim() : ''
      if (raw === '') return undefined
      return Array.from(raw).slice(0, PANEL_TITLE_CHARS).join('')
    }

    function panelStatusFromStopReason(stopReason) {
      if (stopReason === 'completed') return 'completed'
      if (stopReason === 'cancelled') return 'cancelled'
      if (stopReason === 'error') return 'failed'
      return stopReason
    }

    function panelStatusFromOutcome(outcome) {
      if (outcome === 'completed') return 'completed'
      if (outcome === 'cancelled') return 'cancelled'
      if (outcome === 'failed') return 'failed'
      return outcome
    }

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

    function panelProjectRun(state, location) {
      const abandoned = state.stopReason === undefined && panelTurnAbandoned(location)
      const ended = state.ended === true || abandoned
      const runStatus = !ended
        ? 'running'
        : abandoned || state.stopReason === undefined
          ? 'interrupted'
          : panelStatusFromStopReason(state.stopReason)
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
        if (type === PANEL_AGENT_TITLE_EVENT) {
          const title = panelAgentTitleOf(data)
          if (title === undefined) return state
          if (!state.members.some((member) => member.seq === data.seq)) return state
          return {
            ...state,
            members: state.members.map((member) => (member.seq === data.seq ? { ...member, title } : member)),
          }
        }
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
        console.warn(`[dsh-workflow] the workflow-run task panel could not be registered (${error && error.message ? error.message : error}); the stock panel stays in place and finished rows keep their stock behaviour.`)
      }
      const stopProducer = registerRunDefinition(conversation)
      if (typeof stopRenderer !== 'function' && typeof stopProducer !== 'function') return undefined
      return () => {
        if (typeof stopProducer === 'function') stopProducer()
        if (typeof stopRenderer === 'function') stopRenderer()
      }
    }

    const PROGRESS_TARGET = 'dsh-workflow-progress'
    const PROGRESS_KIND = 'dsh-workflow-progress-run'
    const PROGRESS_VIEW_ID = 'dsh-workflow-progress'
    const PROGRESS_VIEW_ORDER = 5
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
      'plugin:dsh-workflow/progress/agent-image',
      'plugin:dsh-workflow/progress/agent-title',
      'plugin:dsh-workflow/progress/violation',
      'plugin:dsh-workflow/progress/run-end',
    ]

    const PROGRESS_STAGES = [
      { key: 'start', tokens: [], edge: true },
      { key: 'plan', tokens: ['规划', 'plan'], edge: false },
      { key: 'execute', tokens: ['执行', 'execute'], edge: false },
      { key: 'verify', tokens: ['检查', '核验', 'verify'], edge: false },
      { key: 'synthesize', tokens: ['汇总', 'synthesize'], edge: false },
      { key: 'end', tokens: [], edge: true },
    ]

    const PROGRESS_CHAIN = [
      { key: 'execute', tokens: ['执行', 'execute', 'worker'] },
      { key: 'check', tokens: ['检查', '核验', 'verify', 'check', 'verifier'] },
      { key: 'review', tokens: ['复核', 'review', 'supervisor', 'reviewer'] },
    ]

    const PROGRESS_DETAIL_EVENT_TYPE = 'tool-workflow/stage-detail'

    const PROGRESS_SUMMARY_FINAL_EVENT_TYPE = 'plugin:dsh-workflow/progress/summary-final'
    const PROGRESS_SUMMARY_FINAL_EVENT_TYPE_LEGACY = 'tool-workflow/summary-final'

    const PROGRESS_SUMMARY_REJECTED_EVENT_TYPE = 'plugin:dsh-workflow/progress/summary-rejected'
    const PROGRESS_SUMMARY_REJECTED_EVENT_TYPE_LEGACY = 'tool-workflow/summary-rejected'

    const PROGRESS_PLAN_ANNOUNCE_EVENT_TYPE = 'plugin:dsh-workflow/progress/plan-announce'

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

    function progressSummaryDraftName(draft, language, final) {
      const copy = PROGRESS_SUMMARY_DRAFTS[language]
      return copy.draft.replace('{n}', String(draft)) + (final ? copy.final : '')
    }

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

    const PROGRESS_DETAIL_FIELDS = ['workCommit', 'changes', 'testsRun', 'results', 'localRuntimeVerified', 'blockers', 'nextAction']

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

    function progressDetailField(name) {
      if (typeof name !== 'string') return undefined
      return PROGRESS_DETAIL_ALIASES[name.toLowerCase().replace(/[^a-z0-9]/g, '')]
    }

    const PROGRESS_CHIP_KEY = {
      waiting: 'progress.chip.waiting',
      running: 'progress.chip.running',
      done: 'progress.chip.done',
      failed: 'progress.chip.failed',
      cancelled: 'progress.chip.cancelled',
    }

    const PROGRESS_PLAN_KEY = {
      pending: 'progress.plan.waiting',
      doing: 'progress.plan.running',
      done: 'progress.plan.done',
      failed: 'progress.plan.failed',
      blocked: 'progress.plan.failed',
      cancelled: 'progress.plan.cancelled',
    }

    const PROGRESS_LOG_STATE_KEY = {
      pending: 'progress.log.running',
      doing: 'progress.log.running',
      done: 'progress.log.done',
      failed: 'progress.log.failed',
      blocked: 'progress.log.failed',
      cancelled: 'progress.log.cancelled',
    }

    const PROGRESS_LOG_ROLE_KEY = {
      execute: 'progress.log.done',
      check: 'progress.log.passed',
      review: 'progress.log.reviewed',
    }

    const EMPTY_PROGRESS_SNAPSHOT = { runs: [], activeRun: undefined }

    function progressRecord(value) {
      return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : undefined
    }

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

    const PROGRESS_IMAGE_LIMIT = 6

    const PROGRESS_IMAGE_MEDIA_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']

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

    function progressReadPlan(value) {
      if (!Array.isArray(value) || value.length === 0) return undefined
      const tasks = []
      for (const entry of value) {
        const task = progressRecord(entry)
        if (task === undefined) return undefined
        const id = typeof task.id === 'string' ? task.id : ''
        const phase = typeof task.phase === 'string' ? task.phase : ''
        if (id.trim() === '' || phase.trim() === '') return undefined
        tasks.push({ id, phase })
      }
      return tasks
    }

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
          if (Object.keys(fields).length === 0 && coordinationText === undefined) continue
          draft.details.push({
            phase: typeof data.phase === 'string' ? data.phase : undefined,
            fields,
            coordinationText,
          })
          continue
        }
        if (isSummaryFinal) {
          const draftNumber = Number(data.draft)
          if (!Number.isFinite(draftNumber) || Math.trunc(draftNumber) < 1) continue
          if (draft.summaryFinalDraft === undefined) draft.summaryFinalDraft = Math.trunc(draftNumber)
          continue
        }
        if (isSummaryRejected) {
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

    function selectActiveRun(runs) {
      let best
      for (const run of runs) {
        if (best === undefined) { best = run; continue }
        if (run.anchorSeq > best.anchorSeq) { best = run; continue }
        if (run.anchorSeq === best.anchorSeq && best.stopReason !== undefined && run.stopReason === undefined) best = run
      }
      return best
    }

    function progressAttemptBaseLabel(label) {
      const text = typeof label === 'string' ? label.trim() : ''
      const match = /^(.*?)\s*[（(][^（()）]*\d[^（()）]*[)）]$/u.exec(text)
      if (match === null) return text
      return (match[1] || '').trim()
    }

    function progressAttemptUnit(member) {
      const phase = member.phase === undefined ? '' : member.phase
      return `${phase}\u0000${progressAttemptBaseLabel(member.label)}`
    }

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

    function progressCurrentFailureCount(members) {
      const recovered = progressRecoveredFailures(members)
      let count = 0
      for (const member of members) {
        if (member.outcome === 'failed' && !recovered.has(member.seq)) count += 1
      }
      return count
    }

    function progressNodeState(members, ended, cancelled) {
      const recovered = progressRecoveredFailures(members)
      const current = recovered.size === 0 ? members : members.filter((member) => !recovered.has(member.seq))
      const settled = current.filter((member) => member.outcome !== undefined)
      const unsettled = current.length - settled.length
      if (settled.some((member) => member.outcome === 'failed')) return 'failed'
      if (!ended && unsettled > 0) return 'doing'
      if (settled.length > 0 && settled.length === current.length && settled.every((member) => member.outcome === 'completed')) return 'done'
      if (ended && unsettled > 0) return cancelled === true ? 'cancelled' : 'blocked'
      if (settled.some((member) => member.outcome === 'cancelled')) return 'cancelled'
      if (settled.some((member) => member.outcome !== 'completed' && member.outcome !== 'cancelled')) return 'blocked'
      return 'pending'
    }

    function progressBlockedReason(members, ended) {
      const unsettled = members.length - members.filter((member) => member.outcome !== undefined).length
      return ended && unsettled > 0 ? 'runEndedUnsettled' : 'outcomeUnsettled'
    }

    function progressPercent(members) {
      const declared = members.length
      if (declared === 0) return undefined
      const settled = members.filter((member) => member.outcome !== undefined).length
      return { settled, declared, value: Math.round((settled / declared) * 100) }
    }

    function progressWordChar(character) {
      return character !== '' && /[a-z0-9_]/i.test(character)
    }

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

    const PROGRESS_STAGE_ROLE_LABELS = {
      plan: ['规划助手', '规划', 'planner'],
      execute: ['执行', 'execute', 'worker'],
      verify: ['检查', '核验', 'verify', 'check', 'verifier'],
      synthesize: ['汇总助手', '汇总', 'summarize', 'synthesizer'],
    }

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

    function progressChainForLabel(label) {
      const haystack = label.toLowerCase()
      for (const slot of PROGRESS_CHAIN) {
        for (const token of slot.tokens) {
          if (progressPhaseCarriesToken(haystack, token)) return slot
        }
      }
      return undefined
    }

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

    function progressTaskNumber(phase) {
      if (typeof phase !== 'string') return undefined
      const match = /^\s*(?:任务|task)\s*(\d+)/iu.exec(phase)
      if (match === null) return undefined
      const value = Number(match[1])
      return Number.isInteger(value) && value > 0 ? value : undefined
    }

    function progressIsGuardianCard(text) {
      if (typeof text !== 'string') return false
      return /^(?:guardian|守卫)/iu.test(text.trim())
    }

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
      const edgeState = (stageKey) => {
        if (stageKey === 'start') return 'done'
        if (!ended) return 'doing'
        if (run.stopReason === 'cancelled') return 'cancelled'
        if (run.stopReason === 'completed') return 'done'
        return 'failed'
      }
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

    function progressAttemptNumber(label) {
      const text = typeof label === 'string' ? label.trim() : ''
      const match = /[（(][^（()）]*?(\d+)[^（()）]*[)）]$/u.exec(text)
      if (match === null) return 1
      const value = Number(match[1])
      return Number.isInteger(value) && value > 0 ? value : 1
    }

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

    function progressStoryRole(member) {
      return progressWithoutFinalMark(progressAttemptBaseLabel(member.label))
    }

    function progressRowState(member, ended) {
      if (member.outcome === undefined) return ended ? 'blocked' : 'doing'
      if (member.outcome === 'completed') return 'done'
      if (member.outcome === 'cancelled') return 'cancelled'
      if (member.outcome === 'failed') return 'failed'
      return 'blocked'
    }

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

    const PROGRESS_FLOW_LEGS = [
      { kind: 'plan', tokens: ['规划助手', '规划', 'planner', 'plan'] },
      { kind: 'execute', tokens: ['执行', 'execute', 'worker'] },
      { kind: 'check', tokens: ['检查', '核验', 'check', 'verifier', 'verify'] },
      { kind: 'review', tokens: ['复核', 'review', 'supervisor', 'reviewer'] },
      { kind: 'summarize', tokens: ['汇总助手', '汇总', 'summarize', 'synthesizer'] },
    ]

    const PROGRESS_FLOW_WORD_KEY = {
      start: 'progress.flow.start',
      plan: 'progress.flow.plan',
      execute: 'progress.flow.execute',
      check: 'progress.flow.check',
      review: 'progress.flow.review',
      summarize: 'progress.flow.summarize',
      end: 'progress.flow.end',
    }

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

    function progressFlowNumber(label) {
      if (typeof label !== 'string') return undefined
      const match = /\d+/u.exec(label)
      if (match === null) return undefined
      const value = Number(match[0])
      return Number.isInteger(value) && value > 0 ? value : undefined
    }

    function deriveProgressFlow(run) {
      const ended = run.stopReason !== undefined
      const cancelled = run.stopReason === 'cancelled'
      const state = !ended
        ? (run.members.length === 0 ? 'waiting' : 'running')
        : run.stopReason === 'completed' ? 'done' : run.stopReason === 'cancelled' ? 'cancelled' : 'failed'
      const start = { key: 'flow:start', kind: 'start', ordinal: 0, state: 'done', members: [] }
      const middle = []
      for (const member of [...run.members].sort((left, right) => left.seq - right.seq)) {
        if (progressIsGuardianCard(typeof member.label === 'string' ? member.label : '')) continue
        const kind = progressFlowLegOf(member.label)
        if (kind === undefined) {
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
      for (const node of middle) node.state = progressNodeState(node.members, ended, cancelled)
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
      const rejected = run.summaryFinalDraft === undefined ? run.summaryRejected : undefined
      if (rejected !== undefined) {
        let last = -1
        for (let index = 0; index < nodes.length; index++) if (nodes[index].kind === 'summarize') last = index
        if (last === -1) {
          nodes.splice(nodes.length - 1, 0, {
            key: `flow:${middle.length}:summarize:1`,
            kind: 'summarize',
            ordinal: 1,
            state: 'failed',
            members: [],
            rejected,
          })
        } else {
          nodes[last] = { ...nodes[last], state: 'failed', rejected }
        }
      }
      const total = nodes.length
      const open = [...run.members]
        .filter((member) => member.outcome === undefined)
        .sort((left, right) => left.seq - right.seq)[0]
      let at = total
      if (open !== undefined) {
        const owner = nodes.findIndex((node) => node.members.some((member) => member.seq === open.seq)
          || (node.subs !== undefined && node.subs.some((sub) => sub.members.some((member) => member.seq === open.seq))))
        at = owner === -1 ? total : owner + 1
      } else if (ended) {
        const broken = nodes.findIndex((node) => node.state === 'failed' || node.state === 'blocked')
        at = broken === -1 ? total : broken + 1
      }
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

    const PANEL_DEFAULT_WIDTH = 720

    const PANEL_COLUMN_GAP = 48
    const PANEL_SIBLING_GAP = 14
    const PANEL_STACK_WIDTH = 720



    const PANEL_BYPASS = 10

    const PANEL_BOX = {
      stadium: { min: 88, max: 120, h: 32 },
      round: { min: 160, max: 240, h: 56 },
      rect: { min: 110, max: 190, h: 30 },
    }

    const PANEL_LIGHT_HEIGHT = 56
    const PANEL_BADGE_ROW_HEIGHT = 48

    const PANEL_LEVELS = 7

    const PANEL_STEP_KEYS = ['execute', 'check', 'review']

    const PANEL_CHECK_KEYS = ['ledger', 'isolated', 'human']

    const PANEL_CHECK_SCREENS = {
      isolated: ['真机', '隔离', 'soak', 'isolated'],
      human: ['人验', '人工', 'human'],
      ledger: ['对账', '核对', 'reconcil'],
    }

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

    function panelRowWord(row, say) {
      const leg = progressFlowLegOf(row.label)
      if (leg === undefined) return typeof row.label === 'string' ? row.label : ''
      return say(PROGRESS_FLOW_WORD_KEY[leg])
    }

    const PROGRESS_EXTERNAL_SEQ_BASE = 1_000_000

    function progressRowIsForeign(row) {
      return typeof row.seq === 'number' && row.seq >= PROGRESS_EXTERNAL_SEQ_BASE
    }

    const PROGRESS_EXTERNAL_RUN_PREFIX = 'external:'

    function progressRunIsDutyRoster(run) {
      return run !== undefined && run !== null
        && typeof run.runId === 'string'
        && run.runId.indexOf(PROGRESS_EXTERNAL_RUN_PREFIX) === 0
    }

    const PROGRESS_DUTY_STATE_KEY = {
      doing: 'progress.roster.doing',
      done: 'progress.roster.done',
      failed: 'progress.roster.failed',
    }

    function progressDutyState(member) {
      if (member.outcome === undefined) return 'doing'
      return member.outcome === 'completed' ? 'done' : 'failed'
    }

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

    function panelRecordedPosition(row) {
      return Number.isFinite(row.order) ? row.order : row.seq
    }

    function panelRecordedOrder(left, right) {
      return panelRecordedPosition(left) - panelRecordedPosition(right) || left.seq - right.seq
    }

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

    function progressPanelRounded(ms) {
      const seconds = ms / 1000
      const step = seconds < 60 ? 5 : 10
      return Math.round(seconds / step) * step * 1000
    }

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
      if (!(ms > 0)) return undefined
      return { ms, basis: spans.length }
    }

    function progressPanelDuration(ms, t) {
      const seconds = Math.max(0, Math.round(ms / 1000))
      if (seconds < 60) return t('progress.panel.durationSec', { s: seconds })
      if (seconds < 3600) return t('progress.panel.durationMin', { m: Math.floor(seconds / 60), s: seconds % 60 })
      return t('progress.panel.durationHour', { h: Math.floor(seconds / 3600), m: Math.floor((seconds % 3600) / 60) })
    }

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

    function progressPanelStuck(run, steps) {
      if (run.stopReason === 'cancelled') return undefined
      for (const step of steps) {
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

    function panelRows(run) {
      const rows = []
      for (const row of run.members) {
        if (progressIsGuardianCard(typeof row.label === 'string' ? row.label : '')) continue
        rows.push(row)
      }
      return rows.sort(panelRecordedOrder)
    }

    function panelTaskId(number) {
      return number === undefined ? 'u1' : `t${number}`
    }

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
      const firstSum = sum.length === 0 ? undefined : panelRecordedPosition(sum[0])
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
      for (const card of declared) cardOf(card.number, card.phase)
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

    function panelTaskLabel(rows, say) {
      for (const row of rows) {
        if (typeof row.phase === 'string' && row.phase.trim() !== '') return row.phase
      }
      return panelRowWord(rows[0], say)
    }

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

    function panelCheckState(rows) {
      if (rows.length === 0) return 'pending'
      if (rows.some((row) => row.outcome === undefined)) return 'doing'
      const recovered = progressRecoveredFailures(rows)
      if (rows.some((row) => row.outcome === 'failed' && !recovered.has(row.seq))) return 'failed'
      return 'done'
    }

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

    function derivePanelGraph(run, t) {
      const say = typeof t === 'function' ? t : translator(FALLBACK_LOCALE)
      const ended = run.stopReason !== undefined
      const state = !ended
        ? (run.members.length === 0 ? 'waiting' : 'running')
        : run.stopReason === 'completed' ? 'done' : run.stopReason === 'cancelled' ? 'cancelled' : 'failed'
      const endState = !ended
        ? 'pending'
        : run.stopReason === 'completed' ? 'done' : run.stopReason === 'cancelled' ? 'cancelled' : 'failed'
      const cancelled = run.stopReason === 'cancelled'
      const rows = panelRows(run)
      const boxes = panelBoxRows(rows, run.plan)
      const rejected = run.summaryFinalDraft === undefined ? run.summaryRejected : undefined
      const planOwn = boxes.plan.filter((row) => !progressRowIsForeign(row))
      const planState = planOwn.length > 0
        ? progressNodeState(planOwn, ended, cancelled)
        : boxes.tasks.length > 0 ? 'done' : 'pending'
      const sumOwn = boxes.sum.filter((row) => !progressRowIsForeign(row))
      const sumState = rejected !== undefined
        ? 'failed'
        : sumOwn.length > 0
          ? progressNodeState(sumOwn, ended)
          : ended ? endState : 'pending'
      const checks = panelChecks(rows)
      const failedFrame = checks.some((check) => check.state === 'failed')
      const openFrame = checks.some((check) => check.state !== 'done')
      const acceptState = failedFrame
        ? 'failed'
        : endState === 'done' && openFrame
          ? checks.some((check) => check.state === 'doing') ? 'doing' : 'pending'
          : endState
      const tasks = boxes.tasks.map((task) => {
        const state = progressNodeState(task.rows.filter((row) => !progressRowIsForeign(row)), ended, cancelled)
        return {
          id: task.id,
          kind: 'task',
          level: 2,
          label: task.phase === undefined ? panelTaskLabel(task.rows, say) : task.phase,
          state,
          current: false,
          calls: task.rows,
          openable: task.rows.length > 0,
          steps: panelSteps(task.rows, state, ended, cancelled),
        }
      })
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
          openable: boxes.sum.length > 0 || rejected !== undefined,
          ...rejected === undefined ? {} : { rejected },
        },
        { id: 'accept', kind: 'accept', level: 5, label: say('progress.flow.accept'), state: acceptState, current: false, calls: [], openable: false, checks },
        { id: 'end', kind: 'end', level: 6, label: say('progress.flow.end'), state: endState, current: false, calls: [], openable: false },
      ]
      const owners = new Map()
      for (const node of nodes) {
        for (const row of node.calls) owners.set(row.seq, node)
      }
      const openLeg = rows.find((row) => row.outcome === undefined && !progressRowIsForeign(row))
      const open = openLeg === undefined ? rows.find((row) => row.outcome === undefined) : openLeg
      let place = open === undefined ? undefined : owners.get(open.seq)
      if (place === undefined && ended) {
        place = nodes.find((node) => node.state === 'failed' || node.state === 'blocked')
      }
      if (place === undefined) place = rows.length === 0 ? nodes[0] : nodes[nodes.length - 1]
      for (const node of nodes) node.current = node.id === place.id
      const edges = [{ from: 'start', to: 'plan', kind: 'chain' }]
      if (tasks.length === 0) edges.push({ from: 'plan', to: 'sum', kind: 'chain' })
      for (const task of tasks) edges.push({ from: 'plan', to: task.id, kind: 'fork' })
      for (const task of tasks) {
        const branches = subs.filter((sub) => sub.subtask.taskId === task.id)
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
        ...run.violations === undefined ? {} :{  violations: run.violations },
        ...shipped === undefined ? {} : { final: { draft: run.summaryFinalDraft, seq: shipped.seq } },
      }
      if (stuck !== undefined) graph.stuck = stuck
      graph.mermaid = panelMermaid(graph)
      return graph
    }

    const PANEL_MERMAID_ID = { end: 'finish' }

    function panelMermaidIdFor(id) {
      const named = PANEL_MERMAID_ID[id]
      return named === undefined ? id : named
    }

    function panelModelIdFor(id) {
      for (const model of Object.keys(PANEL_MERMAID_ID)) {
        if (PANEL_MERMAID_ID[model] === id) return model
      }
      return id
    }

    function panelMermaidId(value) {
      return String(value === undefined || value === null ? '' : value).replace(/[^A-Za-z0-9_]/g, '')
    }

    function panelMermaidLabel(value) {
      return String(value === undefined || value === null ? '' : value).replace(/"/g, '#quot;').replace(/\s*\r?\n\s*/g, ' ')
    }

    const PANEL_MERMAID_STADIUM = new Set(['start', 'plan', 'summarize', 'accept', 'end'])

    function panelMermaidNode(node) {
      const id = panelMermaidId(panelMermaidIdFor(node.id))
      const label = panelMermaidLabel(node.label)
      if (PANEL_MERMAID_STADIUM.has(node.kind)) return `${id}(["${label}"])`
      if (node.kind === 'task') return `${id}("${label}")`
      return `${id}["${label}"]`
    }

    function panelMermaid(graph) {
      const lines = ['flowchart LR']
      for (const node of graph.nodes) lines.push(`  ${panelMermaidNode(node)}`)
      for (const edge of graph.edges) lines.push(`  ${panelMermaidId(panelMermaidIdFor(edge.from))} --> ${panelMermaidId(panelMermaidIdFor(edge.to))}`)
      return lines.join('\n')
    }

    const PANEL_MERMAID_SHAPES = {
      '([': 'stadium',
      '[': 'rect',
      '(': 'round',
    }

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

    function panelClampWidth(value, band) {
      return Math.max(band.min, Math.min(band.max, Math.round(value)))
    }

    function panelDefaultSize(node) {
      const band = PANEL_BOX[node.shape] === undefined ? PANEL_BOX.rect : PANEL_BOX[node.shape]
      const length = typeof node.label === 'string' ? node.label.length : 0
      const base = node.shape === 'stadium' ? 24 : node.shape === 'round' ? 30 : 24
      const per = node.shape === 'stadium' ? 13 : node.shape === 'round' ? 12 : 11
      return { w: panelClampWidth(base + per * length, band), h: band.h }
    }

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

    function panelNumber(value) {
      return String(Math.round(value * 100) / 100)
    }

    function panelDistance(from, to) {
      return Math.hypot(to[0] - from[0], to[1] - from[1])
    }

    function panelPolyline(input) {
      const points = []
      for (const point of input) {
        const last = points[points.length - 1]
        if (last !== undefined
          && Math.round(last[0] * 100) === Math.round(point[0] * 100)
          && Math.round(last[1] * 100) === Math.round(point[1] * 100)) continue
        points.push(point)
      }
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

    function panelWirePath(from, to, bypass) {
      const sy = from.y + from.h / 2
      const ty = to.y + to.h / 2
      const sx = from.x + from.w
      const tx = to.x
      const half = PANEL_COLUMN_GAP / 2
      if (to.column === from.column + 1) return panelPolyline([[sx, sy], [sx + half, sy], [sx + half, ty], [tx, ty]])
      return panelPolyline([[sx, sy], [sx + half, sy], [sx + half, bypass], [tx - half, bypass], [tx - half, ty], [tx, ty]])
    }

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

    const PROGRESS_COORDINATION_LABEL = /^[ \t>*_`-]*([A-Za-z][A-Za-z_ -]*?)[ \t]*[:：][ \t]*(.*?)[ \t]*$/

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
      if (nested === undefined && language !== 'dsh-workflow-coordination' && known < 2) return undefined
      return fields
    }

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

    const PROGRESS_CSS = [
      '.gw-progress { position: relative; box-sizing: border-box; display: flex; flex-direction: column; width: 100%; min-width: 0; color: var(--dsw-alias-label-primary); font-family: var(--dsw-font-family-sans, inherit); font-size: 13px; }',
      '.gw-progress-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 10px; padding: 12px 4px 9px; border-bottom: 1px solid var(--dsw-alias-border-l2, currentColor); }',
      '.gw-progress-run { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; font-weight: 600; color: var(--dsw-alias-label-secondary, inherit); }',
      '.gw-progress-chip { display: inline-flex; align-items: center; gap: 6px; flex: none; height: 24px; padding: 0 10px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l2, currentColor); background: color-mix(in srgb, var(--dsw-alias-state-idle-primary) 12%, transparent); color: var(--dsw-alias-label-secondary, inherit); font-size: 12px; font-weight: 600; white-space: nowrap; }',
      '.gw-progress-chip-dot { display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }',
      '.gw-progress-chip[data-state="waiting"] { border-color: var(--dsw-alias-state-business-primary); background: var(--dsw-alias-state-business-primary); color: var(--dsw-alias-label-inverse, inherit); }',
      '.gw-progress-chip[data-state="running"] { border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary) 45%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 10%, transparent); color: var(--dsw-alias-state-business-primary); }',
      '.gw-progress-chip[data-state="running"] .gw-progress-chip-dot { animation: gw-progress-pulse 1.7s ease-in-out infinite; }',
      '.gw-progress-chip[data-state="done"] { border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 45%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 10%, transparent); color: var(--dsw-alias-state-success-primary); }',
      '.gw-progress-chip[data-state="failed"], .gw-progress-chip[data-state="cancelled"] { border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 45%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 10%, transparent); color: var(--dsw-alias-state-warn-primary); }',
      '.gw-progress-line { flex: 1 0 100%; min-width: 0; margin: 0; font-size: 12px; color: var(--dsw-alias-label-secondary, inherit); font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }',
      '.gw-progress-count { flex: 1 0 100%; min-width: 0; margin: 0; font-size: 12px; color: var(--dsw-alias-label-secondary, inherit); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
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
      '.gw-progress-figure { box-sizing: border-box; width: 100%; min-width: 0; margin: 14px 0 0; overflow-x: auto; overflow-y: hidden; }',
      '.gw-progress-figure:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, currentColor); outline-offset: 3px; border-radius: 6px; }',
      '.gw-progress-graph { position: relative; box-sizing: border-box; flex: none; margin: 0 auto; }',
      '.gw-progress-wires { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; pointer-events: none; }',
      '.gw-progress-wires > path { fill: none; stroke: var(--dsw-alias-border-l2, currentColor); stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }',
      '.gw-progress-pnodes { position: absolute; inset: 0; margin: 0; padding: 0; list-style: none; }',
      '.gw-progress-pnode { position: absolute; box-sizing: border-box; min-width: 0; }',
      '.gw-progress-pnode-body { box-sizing: border-box; display: flex; flex-direction: column; justify-content: center; align-items: stretch; gap: 4px; width: 100%; min-width: 0; max-width: 100%; min-height: 32px; padding: 4px 8px; border: 1px solid var(--dsw-alias-border-l2, currentColor); border-radius: 10px; background-color: transparent; color: inherit; font: inherit; text-align: left; }',
      '.gw-progress-pnode-main { display: flex; align-items: center; gap: 6px; min-width: 0; }',
      '.gw-progress-pnode-body[type="button"] { cursor: pointer; }',
      '.gw-progress-pnode-body:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 2px; }',
      '.gw-progress-pnode[data-kind="task"] .gw-progress-pnode-body { min-height: 56px; padding: 6px 8px; }',
      '.gw-progress-pnode[data-kind="sub"] .gw-progress-pnode-body { min-height: 30px; padding: 0 8px; border-radius: 8px; }',
      '.gw-progress-pnode[data-kind="start"] .gw-progress-pnode-body, .gw-progress-pnode[data-kind="plan"] .gw-progress-pnode-body, .gw-progress-pnode[data-kind="summarize"] .gw-progress-pnode-body, .gw-progress-pnode[data-kind="accept"] .gw-progress-pnode-body, .gw-progress-pnode[data-kind="end"] .gw-progress-pnode-body { justify-content: center; border-radius: 999px; }',
      '.gw-progress-pnode[data-kind="accept"] .gw-progress-pnode-body { min-height: 56px; }',
      '.gw-progress-pnode-dot { display: inline-block; flex: none; width: 7px; height: 7px; border-radius: 50%; background: var(--dsw-alias-state-idle-primary); }',
      '.gw-progress-pnode-word { min-width: 0; flex: 1 1 auto; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; white-space: normal; overflow-wrap: anywhere; font-size: 13px; line-height: 1.25; font-weight: 600; }',
      '.gw-progress-pnode[data-kind="task"] .gw-progress-pnode-word { font-size: 12px; }',
      '.gw-progress-pnode[data-kind="sub"] .gw-progress-pnode-word { font-size: 11px; font-weight: 500; }',
      '.gw-progress-pnode[data-kind="start"] .gw-progress-pnode-word, .gw-progress-pnode[data-kind="end"] .gw-progress-pnode-word { flex: 0 1 auto; }',
      '.gw-progress-pnode-badge { flex: none; font-size: 11px; color: var(--dsw-alias-label-secondary, inherit); white-space: nowrap; font-variant-numeric: tabular-nums; }',
      '.gw-progress-pnode-detail { display: flex; justify-content: center; align-items: center; min-width: 0; }',
      '.gw-progress-pnode-steps { display: flex; align-items: center; gap: 3px; width: 100%; min-width: 0; }',
      '.gw-progress-block { display: inline-block; flex: 1 1 0; min-width: 0; height: 5px; border-radius: 1px; background: var(--dsw-alias-state-idle-primary); }',
      '.gw-progress-block[data-state="done"] { background: var(--dsw-alias-state-success-primary); }',
      '.gw-progress-block[data-state="doing"] { background: var(--dsw-alias-state-business-primary); animation: gw-progress-breathe 1.7s ease-in-out infinite; }',
      '.gw-progress-block[data-state="pending"] { background: transparent; box-shadow: inset 0 0 0 1px var(--dsw-alias-state-idle-primary); }',
      '.gw-progress-block[data-state="failed"], .gw-progress-block[data-state="blocked"], .gw-progress-block[data-state="cancelled"] { background: var(--dsw-alias-state-warn-primary); }',
      '.gw-progress-pnode-lights { display: flex; align-items: center; gap: 4px; min-width: 0; flex-wrap: wrap; }',
      '.gw-progress-check { display: inline-block; flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--dsw-alias-state-idle-primary); }',
      '.gw-progress-check[data-state="done"] { background: var(--dsw-alias-state-success-primary); }',
      '.gw-progress-check[data-state="doing"] { background: var(--dsw-alias-state-business-primary); animation: gw-progress-breathe 1.7s ease-in-out infinite; }',
      '.gw-progress-check[data-state="pending"] { background: transparent; box-shadow: inset 0 0 0 1px var(--dsw-alias-state-idle-primary); }',
      '.gw-progress-check[data-state="failed"], .gw-progress-check[data-state="blocked"], .gw-progress-check[data-state="cancelled"] { background: var(--dsw-alias-state-warn-primary); }',
      '.gw-progress-pnode[data-state="done"] .gw-progress-pnode-body { border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 45%, transparent); background-image: linear-gradient(180deg, color-mix(in srgb, var(--dsw-alias-state-success-primary) 12%, transparent), color-mix(in srgb, var(--dsw-alias-state-success-primary) 5%, transparent)); }',
      '.gw-progress-pnode[data-state="done"] .gw-progress-pnode-dot { background: var(--dsw-alias-state-success-primary); }',
      '.gw-progress-pnode[data-state="done"] .gw-progress-pnode-word { color: var(--dsw-alias-state-success-primary); }',
      '.gw-progress-pnode[data-state="doing"] .gw-progress-pnode-body { border-color: var(--dsw-alias-state-business-primary); background-image: linear-gradient(180deg, color-mix(in srgb, var(--dsw-alias-state-business-primary) 12%, transparent), color-mix(in srgb, var(--dsw-alias-state-business-primary) 5%, transparent)); }',
      '.gw-progress-pnode[data-state="doing"] .gw-progress-pnode-dot { background: var(--dsw-alias-state-business-primary); animation: gw-progress-breathe 1.7s ease-in-out infinite; }',
      '.gw-progress-pnode[data-state="doing"] .gw-progress-pnode-word { color: var(--dsw-alias-state-business-primary); }',
      '.gw-progress-pnode[data-state="pending"] .gw-progress-pnode-body { border-style: dashed; background-image: none; }',
      '.gw-progress-pnode[data-state="pending"] .gw-progress-pnode-dot { background: transparent; box-shadow: inset 0 0 0 1px var(--dsw-alias-state-idle-primary); }',
      '.gw-progress-pnode[data-state="pending"] .gw-progress-pnode-word { color: var(--dsw-alias-label-secondary, inherit); }',
      '.gw-progress-pnode[data-state="failed"] .gw-progress-pnode-body, .gw-progress-pnode[data-state="blocked"] .gw-progress-pnode-body, .gw-progress-pnode[data-state="cancelled"] .gw-progress-pnode-body { border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 50%, transparent); background-image: linear-gradient(180deg, color-mix(in srgb, var(--dsw-alias-state-warn-primary) 12%, transparent), color-mix(in srgb, var(--dsw-alias-state-warn-primary) 5%, transparent)); }',
      '.gw-progress-pnode[data-state="failed"] .gw-progress-pnode-dot, .gw-progress-pnode[data-state="blocked"] .gw-progress-pnode-dot, .gw-progress-pnode[data-state="cancelled"] .gw-progress-pnode-dot { background: var(--dsw-alias-state-warn-primary); }',
      '.gw-progress-pnode[data-state="failed"] .gw-progress-pnode-word, .gw-progress-pnode[data-state="blocked"] .gw-progress-pnode-word, .gw-progress-pnode[data-state="cancelled"] .gw-progress-pnode-word { color: var(--dsw-alias-state-warn-primary); }',
      '.gw-progress-pnode[data-current="true"] .gw-progress-pnode-body { box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-state-business-primary) 18%, transparent); }',
      '.gw-progress-node-rejected { margin: 0; padding: 6px 4px; font-size: 12px; color: var(--dsw-alias-label-secondary, inherit); overflow-wrap: anywhere; }',
      '.gw-progress-node-rejected[data-gw-progress-node-rejected="drafts"] { font-weight: 600; color: var(--dsw-alias-state-warn-primary); }',
      '.gw-progress-node-calls [data-gw-progress-task-chain] { flex: none; padding: 1px 6px; border: 1px solid var(--dsw-alias-border-l2, currentColor); border-radius: 999px; color: var(--dsw-alias-label-secondary, inherit); font-size: 11px; white-space: nowrap; }',
      '.gw-progress-sheet { box-sizing: border-box; display: flex; flex: none; flex-direction: column; gap: 6px; min-width: 0; max-height: min(72vh, 560px); overflow-y: auto; margin: 12px 0 0; padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l2, currentColor); border-radius: 12px; background: var(--dsw-alias-bg-elevated, var(--dsw-alias-bg-l1, transparent)); }',
      '.gw-progress-sheet-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }',
      '.gw-progress-sheet-title { min-width: 0; font-size: 11px; font-weight: 600; letter-spacing: .06em; color: var(--dsw-alias-label-secondary, inherit); }',
      '.gw-progress-sheet-hide { flex: none; display: inline-flex; align-items: center; height: 28px; padding: 0 12px; border: 1px solid var(--dsw-alias-border-l2, currentColor); border-radius: 999px; background: transparent; color: inherit; font: inherit; font-size: 12px; cursor: pointer; }',
      '.gw-progress-sheet-hide:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 2px; }',
      '.gw-progress-sheet-group { display: flex; flex-direction: column; gap: 2px; min-width: 0; }',
      '.gw-progress-sheet-node { margin: 0; font-size: 12px; font-weight: 600; overflow-wrap: anywhere; }',
      '.gw-progress-sheet .gw-progress-node-calls { position: static; max-height: none; overflow-y: visible; margin: 0; padding: 0; list-style: none; border: 0; border-radius: 0; background: none; box-shadow: none; }',
      '.gw-progress-log-row > .gw-progress-images{ flex: 1 1 100%; grid-column: 1 / -1; }',
      '.gw-progress-images{ display: flex; flex-wrap: wrap; gap: 8px; margin: 6px 0 0; padding: 0; list-style: none; min-width: 0; }',
      '.gw-progress-image{ flex: none; width: 88px; height: 88px; margin: 0; padding: 0; border: 1px solid var(--dsw-alias-border-l2, currentColor); border-radius: 8px; overflow: hidden; background: color-mix(in srgb, var(--dsw-alias-state-idle-primary) 10%, transparent); }',
      '.gw-progress-image[data-state="pending"]{ opacity: .5; }',
      '.gw-progress-image[data-state="failed"]{ border-style: dashed; }',
      '.gw-progress-image a{ display: block; width: 100%; height: 100%; }',
      '.gw-progress-image img{ display: block; width: 100%; height: 100%; object-fit: cover; }',
      '.gw-progress-image a:focus-visible{ outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: -2px; }',
      '.gw-progress-sheet-tasks { display: flex; flex-direction: column; gap: 8px; margin: 2px 0 4px; padding: 0; list-style: none; }',
      '.gw-progress-sheet-task { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 3px 8px; min-width: 0; }',
      '.gw-progress-sheet-task-word { min-width: 0; font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
      '.gw-progress-sheet-task-state { flex: none; font-size: 11px; color: var(--dsw-alias-label-secondary, inherit); white-space: nowrap; }',
      '.gw-progress-sheet-task .gw-progress-pnode-steps { grid-column: 1 / -1; }',
      '.gw-progress-wires > path[data-trace="active"] { stroke: var(--dsw-alias-state-business-primary); stroke-width: 2; }',
      '.gw-progress-wires > path[data-trace="dim"] { opacity: 0.3; }',
      '.gw-progress-pnode[data-trace="active"] .gw-progress-pnode-body { border-color: var(--dsw-alias-state-business-primary); }',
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
      '.gw-progress-log-row { display: grid; grid-template-columns: 46px minmax(0, 1fr) auto; gap: 8px; align-items: baseline; padding: 8px 6px; border-bottom: 1px solid var(--dsw-alias-border-l2, currentColor); }',
      '.gw-progress-node-calls .gw-progress-log-row { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 8px; padding: 6px 4px; }',
      '.gw-progress-node-calls .gw-progress-log-line { display: contents; }',
      '.gw-progress-node-calls .gw-progress-log-time { flex: none; white-space: nowrap; }',
      '.gw-progress-node-calls .gw-progress-log-role, .gw-progress-node-calls .gw-progress-call-chain { flex: none; white-space: nowrap; }',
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
      '.gw-progress-stuck { margin: 10px 4px 0; font-size: 12px; color: var(--dsw-alias-state-warn-primary); overflow-wrap: anywhere; }',
      '.gw-progress-house-rule{  margin: 10px 4px 0; font-size: 12px; color: var(--dsw-alias-state-warn-primary); overflow-wrap: anywhere; }',
      '.gw-progress-foot { display: flex; flex-direction: column; gap: 8px; margin-top: 18px; padding: 0 4px 4px; border-top: 1px solid var(--dsw-alias-border-l2, currentColor); }',
      '.gw-progress-dock { display: flex; flex-direction: column; align-items: stretch; gap: 8px; padding-top: 10px; }',
      '.gw-progress-dock-fill { display: block; width: 100%; height: 40px; border: 0; border-radius: 12px; background: var(--dsw-alias-state-business-primary); color: var(--dsw-alias-label-inverse, inherit); font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; }',
      '.gw-progress-dock-fill:hover { background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 85%, var(--dsw-alias-label-primary, currentColor)); }',
      '.gw-progress-dock-fill:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 3px; }',
      '.gw-progress-filled { margin: 0; text-align: center; font-size: 12px; color: var(--dsw-alias-state-success-primary); }',
      '.gw-progress-empty { padding: 14px 4px; color: var(--dsw-alias-label-secondary, inherit); }',
      '.gw-progress-guardian { flex: none; align-self: center; box-sizing: border-box; width: 14px; height: 14px; margin: 0; padding: 0; border: 0; border-radius: 0; background: var(--dsw-alias-state-idle-primary); }',
      '.gw-progress-guardian[data-state="active"] { background: var(--dsw-alias-state-success-primary); animation: gw-progress-breathe 1.7s ease-in-out infinite; }',
      '.gw-progress-guardian[data-state="finished"] { background: var(--dsw-alias-state-success-primary); }',
      '.gw-progress-guardian[data-state="cancelled"] { background: var(--dsw-alias-state-warn-primary); }',
      '@keyframes gw-progress-breathe { 0%, 100% { opacity: 1; } 50% { opacity: 0.45; } }',
      '@keyframes gw-progress-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.45; } }',
      '@media (prefers-reduced-motion: reduce) {',
      '  .gw-progress-pnode[data-state="doing"] .gw-progress-pnode-dot, .gw-progress-block[data-state="doing"], .gw-progress-ring[data-state="doing"], .gw-progress-check[data-state="doing"], .gw-progress-chip[data-state="running"] .gw-progress-chip-dot, .gw-progress-guardian[data-state="active"], .gw-progress-corner-fill[data-state="running"] { animation: none; }',
      '}',
      '@media (max-width: 720px) {',
      '  .gw-progress-pnode[data-kind] .gw-progress-pnode-body { min-height: 34px; padding: 4px 8px; }',
      '  .gw-progress-pnode-word { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; white-space: normal; overflow-wrap: anywhere; }',
      '  .gw-progress-run { white-space: normal; overflow-wrap: anywhere; }',
      '  .gw-progress-count { flex: 1 0 100%; min-width: 0; }',
      '}',
      '@media (max-width: 480px) {',
      '  .gw-progress-dock { flex-direction: column; align-items: stretch; }',
      '  .gw-progress-node-calls .gw-progress-log-row { grid-template-columns: minmax(0, 1fr) auto; }',
      '  .gw-progress-node-calls .gw-progress-log-time { display: none; }',
      '  .gw-progress-sheet .gw-progress-log-row { grid-template-columns: 40px minmax(0, 1fr) auto auto; }',
      '  .gw-progress-sheet .gw-progress-log-time { display: inline; }',
      '}',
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

    const PROGRESS_CHAIN_LABEL_KEY = {
      execute: 'progress.chain.execute',
      check: 'progress.chain.check',
      review: 'progress.chain.review',
    }

    function progressLogWord(row, t) {
      if (row.state !== 'done') return t(PROGRESS_LOG_STATE_KEY[row.state] === undefined ? 'progress.log.done' : PROGRESS_LOG_STATE_KEY[row.state])
      if (row.shipped === true) return t('progress.log.shipped')
      const chain = progressChainForLabel(row.role)
      return t(chain === undefined ? 'progress.log.done' : PROGRESS_LOG_ROLE_KEY[chain.key])
    }

    function progressClockText(at) {
      const date = new Date(at)
      const hours = date.getHours()
      const minutes = date.getMinutes()
      if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return ''
      return `${hours}:${String(minutes).padStart(2, '0')}`
    }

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

    const EMPTY_PANEL_MEASURE = { width: 0, sizes: {} }

    const EMPTY_PANEL_OPENED = []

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

    function progressPanelBadge(node, shipped, t) {
      if (node.kind !== 'summarize') return ''
      if (!Number.isFinite(shipped) || shipped <= 0) return ''
      return t('progress.flow.draft', { n: shipped })
    }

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

    function panelEdgeKey(from, to) {
      return `${from}\u0000${to}`
    }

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

    function panelTraceEdges(graph, traced) {
      const lit = new Set()
      if (traced === undefined) return lit
      for (const edge of graph.edges) {
        if (edge.from === traced || edge.to === traced) lit.add(panelEdgeKey(edge.from, edge.to))
      }
      return lit
    }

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

    function ProgressImageStrip(props) {
      const cache = props.cache
      const images = props.images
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

    function progressPanelCallsId(id) {
      return `gw-progress-calls-${id}`
    }

    function ProgressPanelCalls(node, props) {
      const rows = node.calls.map((member) => ProgressLogRow(
        progressStoryLogRow(member, props.shippedSeq !== undefined && member.seq === props.shippedSeq ? member : undefined),
        props,
        { key: `call:${member.seq}`, childId: member.childId, pill: true,
          ...Array.isArray(member.images) && member.images.length > 0 ? { images: member.images } : { },
        },
      ))
      const verdict = node.rejected === undefined ? [] : progressRejectedLines(node.rejected, props.t)
      return h('ol', {
        key: 'calls',
        className: 'gw-progress-node-calls',
        'data-gw-progress-node-calls': node.id,
        id: progressPanelCallsId(node.id),
        'aria-label': props.t('progress.panel.list', { node: node.label }),
      }, [...rows, ...verdict])
    }

    const PROGRESS_STEP_KEY = 'progress.step.'
    const PROGRESS_CHECK_KEY = 'progress.verify.'

    function ProgressPanelSheet(nodes, props) {
      const names = nodes.map((node) => node.label).filter((label) => label !== '').join('、')
      return h('div', {
        className: 'gw-progress-sheet',
        'data-gw-progress-sheet': true,
        role: 'region',
        'aria-label': props.t('progress.panel.calls') + (names === '' ? '' : '：' + names),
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
        'data-level': String(box.column),
        'data-state': node.state,
        'data-current': node.current ? 'true' : 'false',
        ...node.current ? { 'aria-current': 'step' } : {},
        ...subtask === undefined ? {} : {
          'data-task': subtask.taskNumber === undefined ? subtask.taskId : String(subtask.taskNumber),
          'data-subtask': String(subtask.seq),
        },
        ...traced ? { 'data-trace': 'active' } : {},
        style: { left: `${box.x}px`, top: `${box.y}px`, width: `${box.w}px` },
        'aria-label': spokenName,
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
          ...props.linked.has(node.id) ? { title: t('progress.panel.trace') } : {},
          onClick,
        }, parts)
        : h('div', { key: 'body', className: 'gw-progress-pnode-body' }, parts),
      open && props.sheet !== true ? ProgressPanelCalls(node, props) : null)
    }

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

    function ProgressPanelGraph(graph, layout, graphRef, props, runName) {
      const boxes = new Map(layout.nodes.map((box) => [panelModelIdFor(box.id), box]))
      const kinds = new Map(graph.edges.map((edge) => [panelEdgeKey(edge.from, edge.to), edge.kind]))
      const nodes = graph.nodes.filter((node) => boxes.has(node.id))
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
          ...props.traced === undefined ? {} : { 'data-trace': props.tracedEdges.has(key) ? 'active' : 'dim' },
          'marker-end': 'url(#gw-progress-arrow)',
          d: edge.d,
        })
      })),
      h('ol', { className: 'gw-progress-pnodes', 'data-gw-progress-pnodes': true },
        nodes.map((node) => ProgressPanelNode(node, boxes.get(node.id), nodeProps)))))
    }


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


    function progressPanelHeadline(graph, t) {
      const step = t('progress.panel.step', { at: graph.headline.at, total: graph.headline.total })
      const eta = graph.headline.eta
      if (eta === undefined) return step
      return `${step} · ${t('progress.panel.eta', { time: progressPanelDuration(eta.ms, t) })}`
    }

    function progressPanelTaskLine(graph, t) {
      return graph.headline.taskCount === 1
        ? t('progress.panel.tasksOne')
        : t('progress.panel.tasks', { count: graph.headline.taskCount })
    }

    function progressPanelEtaTitle(graph, t) {
      const eta = graph.headline.eta
      if (eta === undefined) return undefined
      return eta.basis === 1
        ? t('progress.panel.etaBasisOne')
        : t('progress.panel.etaBasis', { n: eta.basis })
    }

    function progressPanelStuckText(stuck, t) {
      if (stuck.kind === 'failed') return t('progress.panel.stuck.failed', { at: stuck.at, role: stuck.role, n: stuck.attempt })
      if (stuck.kind === 'blocked') return t('progress.panel.stuck.blocked', { at: stuck.at })
      return t('progress.panel.stuck.rejected', { at: stuck.at, n: stuck.drafts })
    }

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

    function ProgressView(props) {
      const t = guardedTranslator(props.t, typeof props.progressT === 'function' ? props.progressT : translator(FALLBACK_LOCALE))
      const snapshot = props.useWorkflowProgress === undefined ? EMPTY_PROGRESS_SNAPSHOT : props.useWorkflowProgress((value) => value)
      const run = snapshot === undefined ? undefined : snapshot.activeRun
      const duty = progressRunIsDutyRoster(run)
      const graph = useMemo(
        () => (run === undefined || duty ? undefined : derivePanelGraph(run, t)),
        [run, t, duty],
      )
      const imageCache = useMemo(
        () => (typeof props.imageUrl === 'function' ? createProgressImageCache(props.imageUrl) : undefined),
        [props.imageUrl],
      )
      const [filled, setFilled] = useState(false)
      const [opened, setOpened] = useState(EMPTY_PANEL_OPENED)
      const [traced, setTraced] = useState(undefined)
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
      const graphRef = useRef(null)
      const [measure, setMeasure] = useState(EMPTY_PANEL_MEASURE)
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

      const parsed = graph === undefined ? undefined : parsePanelMermaid(graph.mermaid)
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
      const onNodeClick = (id) => {
        setOpened((current) => (current.indexOf(id) === -1 ? [...current, id] : current.filter((entry) => entry !== id)))
        setTraced((current) => (current === id ? undefined : id))
      }
      const onBackgroundClick = (event) => {
        if (event !== undefined && event !== null && event.target !== event.currentTarget) return
        setTraced(undefined)
      }
      const onSheetClose = () => {
        setOpened(EMPTY_PANEL_OPENED)
        setTraced(undefined)
      }
      const panelProps = graph === undefined || layout === undefined ? undefined : {
        t,
        sheet: true,
        canOpen: (childId) => typeof props.canOpen === 'function' && props.canOpen(childId) === true,
        openChild: (childId) => {
          if (typeof props.openChild === 'function') props.openChild(childId)
        },
        shippedSeq: graph.final === undefined ? undefined : graph.final.seq,
        shippedDraft: graph.final === undefined ? undefined : graph.final.draft,
        opened,
        traced,
        tracedNodes: panelTraceNodes(graph, traced),
        tracedEdges: panelTraceEdges(graph, traced),
        onNodeClick,
        onBackgroundClick,
        onSheetClose,
        tasks: graph.nodes.filter((node) => node.kind === 'task'),
        imageCache,
      }
      const sheetNodes = graph === undefined
        ? []
        : opened
          .map((id) => graph.nodes.find((node) => node.id === id && node.openable))
          .filter((node) => node !== undefined)
      const sheet = panelProps !== undefined && sheetNodes.length > 0
        ? ProgressPanelSheet(sheetNodes, panelProps)
        : null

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
      h('style', { 'data-gw-progress-css': true }, PROGRESS_CSS),
      duty
        ? ProgressDutyRoster(dutyRows, dutyProps)
        : graph === undefined
          ? h('div',{  className: 'gw-progress-empty', 'data-progress-empty': true }, t('progress.empty.title'))
          : [
          header,
          ProgressHouseRuleNotice(graph.violations, t),
          ProgressPanelGraph(graph, layout, graphRef, panelProps, run.name),
          panelProps.traced === undefined ? null : ProgressPanelLegend(t),
          sheet,
          stuck === undefined
            ? null
            : h('p', { className: 'gw-progress-stuck', 'data-gw-progress-stuck': true, role: 'status', 'aria-atomic': 'true' },
              progressPanelStuckText(stuck, t)),
          h('footer', { className: 'gw-progress-foot' },
            h('div', { className: 'gw-progress-dock', 'data-gw-progress-dock': true, 'data-state': dock },
              dockButton,
              filled && dockButton !== null
                ? h('p', { className: 'gw-progress-filled', 'data-gw-progress-filled': true, role: 'status', 'aria-live': 'polite' },
                  t('progress.dock.filled'))
                : null)),
        ])
    }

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

    const PROGRESS_DATA_REVISIONS = new WeakMap()
    function progressDataSignature(data) {
      const revision = PROGRESS_DATA_REVISIONS.get(data)
      return revision === undefined ? JSON.stringify(data) : revision
    }

    const progressViewDefinition = {
      target: PROGRESS_TARGET,
      create: () => new ProgressSnapshotBuilder(),
    }

    function mountProgress(ctx, services, i18n, status, workspaceOf) {
      const disposers = []
      const disposeAll = () => {
        while (disposers.length > 0) {
          const dispose = disposers.pop()
          try {
            if (typeof dispose === 'function') dispose()
          } catch {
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
      const addressOf = (childId) => (typeof services.sessions.subagentAddress === 'function' ? services.sessions.subagentAddress(childId) : undefined)
      const modeOf = (sessionId, childId) => {
        const address = addressOf(childId)
        return panelMemberMode(
          address === undefined ? undefined : { parentId: address.parentSessionId },
          address === undefined ? undefined : { mode: address.mode },
          sessionId,
        )
      }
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
      const imageUrlOf = services.uiConversation === undefined || services.uiConversation === null
        || typeof services.uiConversation.imageUrl !== 'function'
        ? undefined
        : (sessionId, attachment) => services.uiConversation.imageUrl(sessionId, attachment)
      const options = {
        name: 'conversation.view',
        id: PROGRESS_VIEW_ID,
        order: PROGRESS_VIEW_ORDER,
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
            ...fillDraftOf === undefined ? {} : { fillDraft: () => fillDraftOf(sessionId) },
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
          for (const listener of Array.from(listeners)) listener()
        },
      }
    }

    const PROGRESS_STATUS_UNKNOWN = {
      getSnapshot: () => 'unknown',
      getMessage: () => undefined,
      subscribe: () => () => {},
    }

    const LOOP_ROUTE_PATH = '/dsh-workflow/loop'
    const ITERATE_ROUTE_PATH = '/dsh-workflow/iterate'
    const MODE_ROUTE_PATH = '/dsh-workflow/mode'
    const TITLE_LANGUAGE_ROUTE_PATH = '/dsh-workflow/title-language'
    const MODE_RECORD = 'plugin:dsh-workflow/mode'
    const UPDATE_ROUTE_PATH = '/dsh-workflow/update'
    const LOOP_SWITCH_ORDER = 90
    const ITERATE_SWITCH_ORDER = 91
    const MODE_SWITCH_ORDER = 92
    const SWITCH_SLOT = 'conversation.input.model.options'
    const LOOP_ACTIONS = ['status', 'close', 'open']
    const MODE_ACTIONS = ['status', 'set']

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

    function routeUrl(routePath) {
      if (typeof document === 'undefined' || typeof document.baseURI !== 'string') return routePath
      try {
        return new URL(routePath, document.baseURI).href
      } catch {
        return routePath
      }
    }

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

    function updateVersion(value) {
      return typeof value === 'string' && /^\d+\.\d+\.\d+/.test(value) ? value : null
    }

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

    async function installUpdate(tag, fetchImpl) {
      const answered = await postRoute(UPDATE_ROUTE_PATH, { action: 'install', tag }, fetchImpl)
      if (answered.failure !== undefined) {
        return { ok: false, code: 'update/transport', error: answered.failure, rolledBack: false, restored: undefined }
      }
      const payload = answered.payload
      const isObject = payload !== null && typeof payload === 'object' && !Array.isArray(payload)
      if (isObject && payload.ok === true) {
        const installed = payload.installed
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

    function makeHeartbeatSwitch(config) {
      const { routePath, switchId, switchOrder, dataAttr, textPrefix } = config

      function switchUrl() {
        return routeUrl(routePath)
      }

      function parsePayload(payload, status) {
        const isObject = payload !== null && typeof payload === 'object' && !Array.isArray(payload)
        if (isObject && payload.ok === true && payload.loop !== undefined) {
          return { ok: true, loop: payload.loop }
        }
        const answered = `the heartbeat route answered HTTP ${String(status)}`
        const refused = status === 403 ? 'loop/user-only' : 'loop/response'
        if (!isObject) return { ok: false, code: refused, error: answered }
        const code = typeof payload.code === 'string' && payload.code !== '' ? payload.code : refused
        const error = typeof payload.error === 'string' && payload.error !== '' ? payload.error : answered
        return { ok: false, code, error }
      }

      async function send(body, fetchImpl) {
        const answered = await postRoute(routePath, body, fetchImpl)
        if (answered.failure !== undefined) {
          return { ok: false, code: 'loop/transport', error: answered.failure }
        }
        return parsePayload(answered.payload, answered.status)
      }

      function read(sessionId, fetchImpl) {
        return send({ action: 'status', sessionId }, fetchImpl)
      }

      function open(sessionId, fetchImpl) {
        return send({ action: 'open', sessionId }, fetchImpl)
      }

      function close(sessionId, fetchImpl) {
        return send({ action: 'close', sessionId }, fetchImpl)
      }

      function sessionVerbs(sessionId) {
        return {
          switchRead: (fetchImpl) => read(sessionId, fetchImpl),
          switchOpen: (fetchImpl) => open(sessionId, fetchImpl),
          switchClose: (fetchImpl) => close(sessionId, fetchImpl),
        }
      }

      function switchText(t, state) {
        const loop = state.loop
        if (state.phase === 'reading') return t(`${textPrefix}.switch.reading`)
        if (state.phase === 'busy') return t(`${textPrefix}.switch.busy`)
        if (state.phase === 'no-session') return t(`${textPrefix}.switch.noSession`)
        if (state.phase === 'failed') return failureText(t, state.code, state.error)
        if (loop === undefined || loop.open !== true) return t(`${textPrefix}.switch.off`)
        const minutes = typeof loop.intervalMinutes === 'number' ? String(loop.intervalMinutes) : '?'
        const line = typeof loop.rounds === 'number'
          ? t(`${textPrefix}.switch.on${loop.rounds === 1 ? 'One' : ''}`, { minutes, rounds: String(loop.rounds) })
          : t(`${textPrefix}.switch.onUnbounded`, { minutes })
        return loop.promptCurrent === false ? `${line} · ${t(`${textPrefix}.switch.promptPending`)}` : line
      }

      function failureText(t, code, error) {
        if (code === 'loop/user-only') return t(`${textPrefix}.switch.userOnly`)
        if (code === 'loop/unavailable') return t(`${textPrefix}.switch.unavailable`)
        return t(`${textPrefix}.switch.failed`, { message: error === undefined ? '?' : String(error) })
      }

      function Switch(props) {
        const t = guardedTranslator(props.t, translator(FALLBACK_LOCALE))
        const sessionId = typeof props.sessionId === 'string' && props.sessionId !== '' ? props.sessionId : undefined
        const override = typeof props[`${dataAttr}Send`] === 'function'
          ? props[`${dataAttr}Send`]
          : (typeof props.loopSend === 'function' ? props.loopSend : undefined)
        const send1 = override !== undefined
          ? override
          : (typeof fetch === 'function' ? fetch.bind(undefined) : send)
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

    const LOOP_SWITCH = makeHeartbeatSwitch({
      routePath: LOOP_ROUTE_PATH, switchId: 'dsh-workflow-loop', switchOrder: LOOP_SWITCH_ORDER,
      dataAttr: 'loop', textPrefix: 'loop',
    })
    const ITERATE_SWITCH = makeHeartbeatSwitch({
      routePath: ITERATE_ROUTE_PATH, switchId: 'dsh-workflow-iterate', switchOrder: ITERATE_SWITCH_ORDER,
      dataAttr: 'iterate', textPrefix: 'iterate',
    })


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
      const refused = status === 403 ? 'mode/user-only' : status === 405 ? 'mode/method' : 'mode/internal'
      if (!isObject) return { ok: false, code: refused, error: answered }
      const code = typeof payload.code === 'string' && payload.code !== '' ? payload.code : refused
      const error = typeof payload.error === 'string' && payload.error !== '' ? payload.error : answered
      return { ok: false, code, error }
    }

    async function sendMode(body, fetchImpl) {
      const answered = await postRoute(MODE_ROUTE_PATH, body, fetchImpl)
      if (answered.failure !== undefined) {
        return { ok: false, code: 'mode/transport', error: answered.failure }
      }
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

    function readMode(sessionId, fetchImpl) {
      return sendMode({ action: 'status', sessionId }, fetchImpl)
    }

    function setModeEnabled(sessionId, enabled, fetchImpl) {
      return sendMode({ action: 'set', sessionId, enabled }, fetchImpl)
    }

    function modeVerbs(sessionId) {
      return {
        switchRead: (fetchImpl) => readMode(sessionId, fetchImpl),
        switchSet: (enabled, fetchImpl) => setModeEnabled(sessionId, enabled, fetchImpl),
      }
    }

    function modeShownOn(mode) {
      return mode !== undefined && mode.enabled === true && mode.source !== 'default'
    }

    function modeSwitchText(t, state) {
      if (state.phase === 'reading') return t('mode.switch.reading')
      if (state.phase === 'busy') return t('mode.switch.busy')
      if (state.phase === 'no-session') return t('mode.switch.noSession')
      if (state.phase === 'failed') return modeFailureText(t, state.code, state.error)
      if (state.mode !== undefined && state.mode.source === 'default') return t('mode.switch.notOn')
      return modeShownOn(state.mode) ? t('mode.switch.on') : t('mode.switch.off')
    }

    function modeFailureText(t, code, error) {
      if (code === 'mode/not-live') return t('mode.switch.notLive')
      if (code === 'mode/unavailable') return t('mode.switch.unavailable')
      if (code === 'mode/user-only') return t('mode.switch.userOnly')
      return t('mode.switch.failed', { message: error === undefined ? '?' : String(error) })
    }

    let modeSessions
    const modeSessionWaiters = new Set()

    function offerModeSessions(face) {
      modeSessions = face
      if (face === undefined) return
      const waiters = Array.from(modeSessionWaiters)
      modeSessionWaiters.clear()
      for (const waiter of waiters) waiter(face)
    }

    function modeEventWindow(face, sessionId) {
      if (face === undefined || face === null || typeof face.binding !== 'function') return undefined
      const binding = face.binding(sessionId)
      if (binding === undefined || binding === null) return undefined
      const source = binding.eventSource
      if (source === undefined || source === null) return undefined
      if (typeof source.getSnapshot !== 'function' || typeof source.subscribe !== 'function') return undefined
      return source
    }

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

    function ModeSwitch(props) {
      const t = guardedTranslator(props.t, translator(FALLBACK_LOCALE))
      const sessionId = typeof props.sessionId === 'string' && props.sessionId !== '' ? props.sessionId : undefined
      const override = typeof props.modeSend === 'function' ? props.modeSend : undefined
      const send1 = override !== undefined ? override : (typeof fetch === 'function' ? fetch.bind(undefined) : undefined)
      const injected = typeof props.switchRead === 'function' && typeof props.switchSet === 'function'
      const verbs = injected ? props : modeVerbs(sessionId)
      const [state, setState] = useState(() => ({
        phase: sessionId === undefined ? 'no-session' : 'reading',
        mode: undefined,
        code: undefined,
        error: undefined,
      }))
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
        let seen
        const follow = (source) => {
          if (!alive) return
          seen = newestModeSeq(source.getSnapshot())
          const stopThis = source.subscribe(() => {
            if (!alive) return
            const seq = newestModeSeq(source.getSnapshot())
            if (seq === undefined || (seen !== undefined && seq <= seen)) return
            seen = seq
            verbs.switchRead(send1).then((result) => {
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
        else modeSessionWaiters.add(attach)
        return () => {
          alive = false
          modeSessionWaiters.delete(attach)
          if (typeof stop === 'function') stop()
        }
      }, [sessionId])
      const flip = () => {
        if (sessionId === undefined || state.phase === 'busy' || state.phase === 'reading') return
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
            : { phase: 'failed', mode: state.mode, code: result.code, error: result.error })
          if (result.ok === true) publishSwitchChange(sessionId, 'mode', 'composer')
        })
      }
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
        known
          ? h('span', { 'data-mode-lamp': enabledNow ? 'on' : 'off', 'aria-hidden': 'true', style: enabledNow ? styles.dockDot : styles.dockDotOff })
          : null,
        h('span', {
          style: state.phase === 'failed' ? styles.error : styles.hint,
          'data-mode-note': state.phase,
        }, modeSwitchText(t, state)))
    }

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

    const MODE_SWITCH = {
      routePath: MODE_ROUTE_PATH, switchId: 'dsh-workflow-mode', switchOrder: MODE_SWITCH_ORDER,
      dataAttr: 'mode', actions: MODE_ACTIONS.slice(),
      component: ModeSwitch, mount: startModeSwitch,
      send: sendMode, read: readMode, set: setModeEnabled,
      parsePayload: parseModePayload, text: modeSwitchText, failureText: modeFailureText,
      url: () => routeUrl(MODE_ROUTE_PATH),
      offerSessions: offerModeSessions,
    }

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

    function startComposerSwitches(ctx, i18n) {
      const landed = [LOOP_SWITCH.mount(ctx, i18n), ITERATE_SWITCH.mount(ctx, i18n), MODE_SWITCH.mount(ctx, i18n)]
        .filter((disposer) => typeof disposer === 'function')
      if (landed.length === 0) return undefined
      return () => {
        for (const dispose of landed) dispose()
      }
    }

    const inject = ['slots', 'configForms', 'contextMenus']

    function mountPage(ctx, face, ns, i18n) {
      const options = {
        name: 'plugins.item',
        id: ns,
        order: 60,
        label: () => i18n.t('card.title'),
        inject: () => ({
          face,
          defaultNs: ns,
          translateOwn: i18n.t,
          getForm: (name) => ctx.configForms.get(name),
          progressStatus: i18n.progress,
        }),
      }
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

    function startPages(ctx, face, i18n) {
      const mountServed = () => ctx.configForms.whileServed([NS], () => mountPage(ctx, face, NS, i18n))
      const served = ctx.effect(() => {
        const dispose = mountServed()
        return typeof dispose === 'function' ? dispose : () => {}
      }, 'dsh-workflow: settings page')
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

    function apply(ctx) {
      const face = ctx.configForms.describe()
      const i18n = { locale: undefined, t: translator(FALLBACK_LOCALE), progress: createProgressStatus() }
      ctx.effect(() => { face.ensure().catch(() => undefined) }, 'dsh-workflow: settings mirror read')

      let stop = startPages(ctx, face, i18n)
      let stopSwitch
      let switchMounted = false
      let workspace
      let stopPanel
      let progressServices
      let conversationFace
      let stopProgress
      let disposed = false
      const startPanel = () => {
        if (disposed) return
        if (workspace === undefined) return
        stopPanel = mountPanel(ctx, workspace, i18n, conversationFace)
      }
      const restartPanel = () => {
        if (typeof stopPanel === 'function') stopPanel()
        stopPanel = undefined
        startPanel()
      }
      const startProgress = () => {
        if (disposed) return
        if (progressServices === undefined) return
        stopProgress = mountProgress(ctx, progressServices, i18n, i18n.progress, () => workspace)
      }
      const restartProgress = () => {
        if (typeof stopProgress === 'function') stopProgress()
        stopProgress = undefined
        startProgress()
      }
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
      const restartSwitch = () => {
        if (typeof stopSwitch === 'function') stopSwitch()
        stopSwitch = undefined
        startSwitch()
      }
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
          stop()
          stop = startPages(ctx, face, i18n)
          restartPanel()
          restartProgress()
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
        ctx.inject(['uiWorkspace'], (scope) => {
          workspace = scope.uiWorkspace
          startPanel()
          return () => {
            if (typeof stopPanel === 'function') stopPanel()
            stopPanel = undefined
            workspace = undefined
          }
        })
        ctx.inject(['uiConversation', 'sessions'], (scope) => {
          progressServices = { uiConversation: scope.uiConversation, sessions: scope.sessions }
          conversationFace = scope.uiConversation
          restartPanel()
          offerModeSessions(scope.sessions)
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
            conversationFace = undefined
            restartPanel()
            offerModeSessions(undefined)
            i18n.progress.set('unmounted')
          }
        })
      } else {
        console.warn('[dsh-workflow] this composition cannot inject services: the settings page keeps its English copy.')
      }
      if (!switchMounted) startSwitch()
      return teardown
    }

    exports.apply = apply
    exports.inject = inject
    exports.NS = NS
    exports.DSH_WORKFLOW_FIELDS = FIELDS
    exports.DSH_WORKFLOW_READ_ONLY = READ_ONLY
    exports.DSH_WORKFLOW_ROLES = ROLES
    exports.DSH_WORKFLOW_SWITCHABLE_CLASSES = []
    exports.DSH_WORKFLOW_GROUPS = GROUPS
    exports.DSH_WORKFLOW_LOCALES = LOCALES
    exports.DSH_WORKFLOW_DICT = DICT
    exports.DSH_WORKFLOW_REMOVED_KEYS = REMOVED_KEYS
    exports.DSH_WORKFLOW_CHAIN_LIMIT = CHAIN_LIMIT
    exports.DSH_WORKFLOW_ROUTE_INFLIGHT_MIN = ROUTE_INFLIGHT_MIN
    exports.DSH_WORKFLOW_ROUTE_INFLIGHT_MAX = ROUTE_INFLIGHT_MAX
    exports.DSH_WORKFLOW_INTERNALS = {
      validate, formatError, fieldLabel, opsFor, draftOf, resolveNamespace, translate, translator, activeLocale,
      comboWarn, emptyCapWarn, limitOverrunWarn, parseConfigNotices, refreshConfigNotices, configNotices,
      CONFIG_NOTICES_ROUTE_PATH, EnumField, ROLE_ORDER, UpdateCard,
      PLUGIN_VERSION, UPDATE_LATEST, UPDATE_COMMAND,
      UPDATE_ROUTE_PATH, checkUpdate, installUpdate, isNewerVersion,
    }
    exports.DSH_WORKFLOW_UPDATE = {
      version: PLUGIN_VERSION,
      latest: UPDATE_LATEST,
      command: UPDATE_COMMAND,
      state: UPDATE_UP_TO_DATE ? 'latest' : 'newer',
    }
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
    exports.DSH_WORKFLOW_LOOP = LOOP_SWITCH
    exports.DSH_WORKFLOW_ITERATE = ITERATE_SWITCH
    exports.DSH_WORKFLOW_MODE = MODE_SWITCH
    exports.DSH_WORKFLOW_SESSION_MENU = SESSION_MENU_SWITCHES
    return module.exports
  },
})
