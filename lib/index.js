import { defineTool } from '@deepseek-ai/dsh-tools';
import { DEFAULT_ITERATE_TEMPLATE, FIXED_HISTORY_CHARS, FIXED_HISTORY_TURNS, FIXED_UNLOAD_DRAIN_MS, FIXED_UNLOAD_DRAIN_QUIET_MS, FIXED_UNLOAD_DRAIN_STEP_MS, createConfigReader, describeResolvedConfig, limitOverrunWarning, removedKeyWarning, repairLimitOverruns, repairSynthesisInconsistency, resolveConfig, snapshotConfig, takeLimitOverruns, takeRemovedKeys } from './config.js';
import { describeSurface, validateRoutes } from './settings.js';
import { carryoverBounds, carryoverForSession } from './carryover.js';
import { registerWorkflowCommand } from './command.js';
import { installHeartbeatBrakes } from './block/brakes.js';
import { registerBlockTools } from './block/tools.js';
import { installForceTeam } from './force-team.js';
import { installHouseRules } from './house-rules.js';
import { installHeartbeatListen } from './heartbeat-listen.js';
import { createLoopBrakes } from './loop-brakes.js';
import { ITERATE_TASK_TITLE, createLoopService, loopPolicyFromConfig, scheduleServiceOf } from './loop.js';
import { installLoop } from './loop-surface.js';
import { installModeRoute } from './mode-surface.js';
import { installTitleLanguageRoute } from './title-language-surface.js';
import { installConfigNoticesRoute } from './config-notices-surface.js';
import { installShutdownProbe } from './records.js';
import { normalizeCallerTasks, WorkflowInputError, TASK_LIMITS } from './input.js';
import { renderReport } from './report.js';
import { RECEIPT_COPY } from './report-copy.js';
import { STEERING_TOOL_NAME, closeAllSteering, pullSteering } from './steering.js';
import { installSteeringInbox } from './steering-inbox.js';
import { redactError } from './redact.js';
import { assertRunCapacity, createActiveState, disposeActiveState, formatElapsed, progressNamingLanguage, runWorkflow } from './run.js';
import { externalSubagentLabel } from './naming.js';
import { installExternalBridge } from './external.js';
import { installUpdateRoute } from './update-surface.js';
export { Config, HARD_LIMITS } from './config.js';
export { WorkflowInputError } from './input.js';
/** Unique plugin name for DSH diagnostics. */
export const name = 'dsh-workflow';
/** Required DSH services. The base/web/headless bundles provide them. */
export const inject = ['tools', 'workflowEngine', 'systemPrompt'];
/** Install the workflow tool and its lifetime-scoped state. */
export function apply(ctx, rawConfig = {}) {
    const logger = ctx.logger('dsh-workflow');
    // One reader, re-validated per admission (DD-9 1-2): a settings edit applies to
    // the next message, and a run that already started keeps the snapshot it was
    // given, so its limits cannot move under it.
    const reader = createConfigReader(rawConfig);
    // t47: every effective-configuration change is announced once. The t46 round could
    // not tell a settings save from a profile-patch edit — and could not read the
    // deadline the run actually used — because both lived only in memory.
    //
    // P1 (synthesis fallback) and B07 (stored limit over the hard maximum): only those
    // recoverable shapes are repaired at load, and on every later read too, so the tool
    // keeps working after a bad settings save or a stale pre-v0.9.0 patch. Everything
    // else still throws (R-06), and the cap itself is never widened.
    //
    // The limit half is normally repaired *earlier* than this function: the host
    // validates the profile patch against the exported `Config` schema before the plugin
    // is called, so `Config` clamps the overrun and leaves a note here (a schema has no
    // logger). Announcing that note is what makes the repair visible, and the map below
    // is per load, so a document the host re-parses on every settings read cannot turn
    // one overrun into a warning per message.
    const announcedOverruns = new Set();
    const announceOverruns = () => {
        for (const overrun of takeLimitOverruns()) {
            const key = `${overrun.field}:${overrun.stored}`;
            if (announcedOverruns.has(key))
                continue;
            announcedOverruns.add(key);
            logger.warn(limitOverrunWarning(overrun));
        }
    };
    // D-155: a patch that still carries a removed key (`mode`, `legacyGate`, …) loads, and
    // its leftovers are named once instead of taking the row down with them. Same shape as
    // the overruns above and for the same reason: the check runs inside `resolveConfig`,
    // which the host may reach before `apply()` and which has no logger, and a read happens
    // per message — so the buffer records, this drains, and the set keeps one line per key.
    const announcedRemovedKeys = new Set();
    const announceRemovedKeys = () => {
        for (const key of takeRemovedKeys()) {
            if (announcedRemovedKeys.has(key))
                continue;
            announcedRemovedKeys.add(key);
            logger.warn(removedKeyWarning(key));
        }
    };
    let configSignature = '';
    const readConfig = () => {
        announceOverruns();
        try {
            const next = reader.read();
            // The leftover keys are recorded *by* this read (the check runs inside
            // `resolveConfig`), so this drain sits after it, unlike the overruns' which the
            // schema clamp fills before `apply()` is ever called.
            announceRemovedKeys();
            const signature = describeResolvedConfig(next);
            if (signature !== configSignature) {
                configSignature = signature;
                logger.info?.(`configuration in effect: ${signature}`);
            }
            return next;
        }
        catch (error) {
            const snap = snapshotConfig(rawConfig);
            // Two load-time repairs, in a fixed order so a config carrying both defects is
            // repaired by one round instead of needing two restarts. Both are the D-031
            // "configurable mistake must not remove the page you would fix it on" path; the
            // repairs themselves never validate, and anything else still throws (R-06).
            // The limit repair is the backstop for a caller whose config never met the
            // schema (a programmatic `apply()`, a stale `lib/`): on the host path the schema
            // has already clamped, so this branch finds nothing to do there.
            const synthesis = repairSynthesisInconsistency(snap);
            const limits = repairLimitOverruns(synthesis.repaired);
            const warnings = [...synthesis.warnings, ...limits.warnings];
            if (warnings.length === 0)
                throw error;
            // A repaired shape may still hide another defect: resolving it must succeed
            // before any warning is emitted, otherwise the non-repairable error stays a
            // hard fail and no "repaired" line is ever logged for a config that cannot run.
            const fixed = resolveConfig(limits.repaired);
            // `limits.repaired` still carries the leftover removed keys, so this resolve
            // recorded them again: announce them here as well, or a config that needed a
            // repair would keep its leftover note until some later read.
            announceRemovedKeys();
            if (synthesis.warnings.length > 0)
                fixed.synthesisRepaired = true;
            for (const warning of synthesis.warnings)
                logger.warn(warning);
            // The limit half is announced through the same set as the schema clamp (B04):
            // `repairLimitOverruns` only *records* what it clamped, so the wording is the
            // schema path's own sentence and a read that keeps landing here — this branch
            // runs once per message while another defect keeps failing — warns once, not
            // once per message. `limits.warnings` still decides that a repair happened.
            announceOverruns();
            const signature = describeResolvedConfig(fixed);
            if (signature !== configSignature) {
                configSignature = signature;
                logger.info?.(`configuration in effect: ${signature}`);
            }
            return fixed;
        }
    };
    const config = readConfig();
    const state = createActiveState();
    // The query surface for background runs. Derived from `toolName` so a renamed tool
    // keeps a matching companion, and checked here because the tool registry accepts a
    // narrower name shape than "toolName + suffix" guarantees.
    const statusToolName = config.toolName + '_status';
    if (statusToolName.length > 41 || !/^[a-z][a-z0-9_]*$/.test(statusToolName)) {
        throw new Error('toolName is too long to derive the status tool name (' + statusToolName + '); keep toolName at most 34 characters');
    }
    /** Upper bound on the query tool's opt-in wait: a query never becomes a foreground run. */
    const MAX_STATUS_WAIT_MS = 600_000;
    /**
     * The interface language for the tool surfaces' own text.
     *
     * Read from the live settings projection on every render, the same source
     * `progressNamingLanguage` uses for the progress page and `src/house-rules.ts`
     * uses for its rule block — so a runner whose page is in Chinese reads a
     * Chinese report and Chinese receipts instead of a Chinese page wrapped around
     * English scaffolding. Read at render time rather than at registration: a
     * settings edit reaches the next call, which is what an operator expects from a
     * language switch.
     */
    const reportSurfaceLanguage = () => progressNamingLanguage(ctx);
    /** One line per retained run, for the list form of the query tool. */
    const describeBackgroundRun = (view, receipt) => receipt.listRow(view.runId, view.status, formatElapsed(view.elapsedMs), view.objective);
    // Settings surface: the generated form comes from the `Config` schema this
    // module exports, so the fields a user edits in the Web UI are the fields the
    // run reads. Declaring it is intent, not enablement (auto defaults to true);
    // the diagnostics line below makes "the page is real" answerable from the log
    // alone, and says what the only surface is when there is none (R-004).
    const surface = describeSurface(ctx);
    if (surface.level === 'warn')
        logger.warn(surface.text);
    else
        logger.info?.(surface.text);
    // Route validation (D): fail the load on a provider or enumerated model that
    // the runtime does not have, because a silently ignored chain looks like
    // routing that works. Anything the runtime cannot judge becomes a warning.
    const routes = validateRoutes(ctx, config);
    for (const note of routes.notes)
        logger.warn(note);
    if (routes.errors.length > 0)
        throw new Error(routes.errors.join('; '));
    // t45: remember shutdown signals, so the dispose record can say "the process is
    // shutting down" instead of "cause unknown". Removed again on reload.
    ctx.effect(() => installShutdownProbe(state));
    ctx.effect(() => async () => {
        // The disposer is where the t41 blind spot lived: two runs in two workspaces
        // were cancelled 573 ms apart with no way to tell who unloaded the plugin.
        // The raw stack is captured here, at the only place that knows the answer,
        // and `disposeActiveState` records what it attributes it to (t45, P0-1).
        // The steering queues die with the run; an unload closes them explicitly so a
        // reloaded plugin cannot hand an old token to a new boundary child.
        closeAllSteering();
        // The drain window is stated here, at the plugin boundary, because this is
        // where "an unload is cheap" used to be decided: an in-process reload cut a
        // ten-minute child call that was about to report. `disposeActiveState` still
        // owns the mechanics and reads the same fixed values by default; passing them
        // explicitly keeps the policy visible to whoever reads the entry point, and a
        // `kill -9` is unaffected either way.
        await disposeActiveState(state, {
            logger,
            drain: {
                maxMs: FIXED_UNLOAD_DRAIN_MS,
                quietMs: FIXED_UNLOAD_DRAIN_QUIET_MS,
                stepMs: FIXED_UNLOAD_DRAIN_STEP_MS,
            },
            ...new Error('dsh-workflow disposer').stack === undefined
                ? {}
                : { callSite: String(new Error('dsh-workflow disposer').stack) },
        });
    }, 'dsh-workflow: active runs');
    ctx.systemPrompt.section({
        name: 'tool:dsh-workflow',
        order: ctx.systemPrompt.getSectionOrder('TOOL_WORKFLOW'),
        text: [
            `Use ${config.toolName} for substantial objectives that benefit from decomposition, independent subtasks, explicit verification, and a bounded retry policy.`,
            'It plans first when no tasks are supplied, runs independent tasks concurrently, verifies every acceptance criterion with evidence, and reports completed/partial/failed honestly.',
            'It runs in the background and returns a run id at once; read the result with ' + statusToolName + '. Do not use it for a single trivial lookup or a task whose result cannot be checked.',
        ].join(' '),
    });
    // `/workflow [on|off]`: the per-session toggle command. Lazy `commands` mount,
    // exactly like plan-mode's `/plan` — interactive UIs only; headless surfaces
    // compose no commands service and stay governed by `workflowDefault`.
    registerWorkflowCommand(ctx, logger);
    const parameters = {
        objective: {
            type: 'string',
            required: true,
            description: `The complete objective to plan, execute, verify, and report. At most ${TASK_LIMITS.objectiveChars} characters. Be specific about scope and desired deliverable.`,
        },
        tasks: {
            type: 'array',
            description: 'Optional independent plan. When omitted, a planner child decomposes the objective. Caller tasks must not depend on each other.',
            items: {
                type: 'object',
                additionalProperties: false,
                properties: {
                    id: { type: 'string', description: 'Stable id; generated as task-N when omitted. Unique within the plan.' },
                    title: { type: 'string', required: true, description: 'Short task title.' },
                    objective: { type: 'string', required: true, description: 'Outcome this task must achieve.' },
                    expectedOutput: { type: 'string', required: true, description: 'Concrete expected output.' },
                    acceptanceCriteria: {
                        type: 'array',
                        required: true,
                        description: 'Non-empty testable acceptance checks; the verifier must cite evidence for each one.',
                        items: { type: 'string' },
                    },
                    context: { type: 'string', description: 'Optional context the worker needs.' },
                    constraints: {
                        type: 'array',
                        description: 'Optional constraints and non-goals.',
                        items: { type: 'string' },
                    },
                    writesPaths: {
                        type: 'array',
                        description: 'File or directory paths this task writes. Overlapping tasks are serialized (they share one working directory); omit when unknown.',
                        items: { type: 'string' },
                    },
                },
            },
        },
    };
    const tool = defineTool({
        name: config.toolName,
        description: [
            'Plan, execute, independently verify, retry within a bounded limit, and synthesize a complex objective.',
            'Use for multi-step work with independent subtasks and concrete acceptance checks.',
            'Runs in the background: the call returns immediately with a run id, the work continues after this turn, and the result is read with ' + statusToolName + '.',
        ].join(' '),
        parameters,
        output: {
            schema: { type: 'json' },
            render: (_args, value) => {
                // T4: diagnostics always off — the relay text carries the human block,
                // the PTC render path renders the same report without the ledger.
                void readConfig;
                // D-132: a run that did not complete comes back with its complete
                // machine record attached (`src/report-audit.ts`), so the caller of a
                // failed or partial run holds every field the record captured. A
                // completed run's text stays exactly what it is today — the audit tail
                // is an addition for the reader who has something to investigate, not
                // a new shape for every answer.
                const view = value;
                const surfaceLang = reportSurfaceLanguage();
                if (view.report !== undefined) {
                    return [{
                            type: 'text',
                            text: renderReport(view.report, { lang: surfaceLang, auditTrail: view.report.status !== 'completed' }),
                        }];
                }
                const receipt = RECEIPT_COPY[surfaceLang];
                const text = view.status === 'running'
                    ? receipt.stillRunning(view.runId, formatElapsed(view.elapsedMs), statusToolName)
                    : receipt.endedWithoutReport(view.runId, view.error ?? receipt.unknownCause);
                return [{ type: 'text', text }];
            },
        },
        isConcurrencySafe: () => false,
        async execute(args, exec) {
            // Read at execution time, not at registration: a settings edit applies to
            // the next call. An invalid edit is reported as the reason the call cannot
            // run (never silently replaced by defaults).
            let live;
            try {
                live = readConfig();
            }
            catch (error) {
                throw new Error(`${config.toolName} cannot run: the current configuration is invalid: ${redactError(error)}`);
            }
            const { agent } = exec;
            if (!agent) {
                throw new Error(`${config.toolName} requires a calling agent (exec.agent was undefined)`);
            }
            const sessionHeader = agent.session?.header;
            const delegationDepth = sessionHeader?.delegationDepth ?? 0;
            if (sessionHeader?.origin === 'subagent' || delegationDepth > 0) {
                throw new Error(`${config.toolName} cannot be invoked from a subagent (delegation depth ${delegationDepth})`);
            }
            if (state.disposed) {
                throw new Error(`${config.toolName} is unavailable: plugin has been unloaded`);
            }
            if (exec.signal.aborted) {
                throw new Error(`${config.toolName} cancelled before start`);
            }
            const objective = args.objective.trim();
            if (!objective)
                throw new WorkflowInputError('objective must be a non-empty string');
            if (objective.length > TASK_LIMITS.objectiveChars) {
                throw new WorkflowInputError(`objective must be at most ${TASK_LIMITS.objectiveChars} characters`);
            }
            const callerTasks = normalizeCallerTasks(args.tasks, live.maxTasks);
            // Cross-round carry-over (v0.5): a tool call is also a new round inside the
            // session, so it gets the same bounded digest of the earlier rounds that a
            // message-driven run gets. Empty when the session has none.
            const carryover = carryoverForSession(agent.session, carryoverBounds({ historyTurns: FIXED_HISTORY_TURNS, historyChars: FIXED_HISTORY_CHARS }));
            // L2 live steering: a demand that arrives while this run works is resolved by
            // the conversation it arrived in (`dsh_steer` looks the queue up by session
            // id), and this is the only frame that knows which conversation the call
            // belongs to. The run mints the token, hands it to the boundary planner and
            // closes the queue when it settles; the `replan` switch still decides whether
            // a channel exists at all.
            const steeringSessionId = String(agent.session?.id ?? '').trim();
            // Background is the only mode (requirement §8): the capacity refusal is made
            // here, synchronously, so the run number handed back is one the plugin has
            // already admitted. `runWorkflow` re-checks on its own path for direct callers.
            assertRunCapacity(state, live, agent);
            return state.background.admit({ sessionId: steeringSessionId, objective }, () => runWorkflow({
                ctx,
                config: live,
                state,
                logger,
                agent,
                objective,
                // Deliberately no `signals: [exec.signal]`: the run belongs to the plugin
                // lifetime, not to the turn that started it. That is the whole contract —
                // cancelling the turn does not cancel the work, and only an unload
                // (`state.controller`) stops it.
                ...callerTasks === undefined ? {} : { callerTasks },
                ...carryover.digest === '' ? {} : { carryover: carryover.digest },
                ...steeringSessionId === '' ? {} : { steering: { sessionId: steeringSessionId } },
                // Engine and report failures come back as a failure report, so a settled
                // background run always has something to show; only a refused admission
                // throws, and the registry records that as the run's error.
                failureMode: 'report',
            }));
        },
    });
    ctx.tools.register(tool);
    // Background run query (requirement §8): the tool above returns a run id before the
    // run settles, so this is the surface that answers "is it done, and what came of
    // it". It reads the plugin's own registry and starts nothing; an unknown id is
    // refused with the ids this instance still retains.
    const statusTool = defineTool({
        name: statusToolName,
        description: [
            'Read the state and result of a background workflow run started by ' + config.toolName + '.',
            'Pass the run id that call returned; omit it to list retained runs.',
            'Status is "running" until the run settles, then the validated report.',
        ].join(' '),
        parameters: {
            run_id: {
                type: 'string',
                description: 'Run id returned by ' + config.toolName + '. Omit to list retained runs.',
            },
            wait_ms: {
                type: 'number',
                description: 'Optional bounded wait in milliseconds for the run to settle before answering; 0 (default) reads the current state.',
            },
        },
        output: {
            schema: { type: 'json' },
            render: (_args, value) => {
                const view = value;
                const surfaceLang = reportSurfaceLanguage();
                const receipt = RECEIPT_COPY[surfaceLang];
                if (Array.isArray(view)) {
                    return [{
                            type: 'text',
                            text: view.length === 0
                                ? receipt.noneRetained
                                : view.map(entry => describeBackgroundRun(entry, receipt)).join('\n'),
                        }];
                }
                if (view.status === 'running') {
                    return [{
                            type: 'text',
                            text: receipt.stillRunningShort(view.runId, formatElapsed(view.elapsedMs)),
                        }];
                }
                if (view.report === undefined) {
                    return [{
                            type: 'text',
                            text: receipt.producedNoReport(view.runId, view.error ?? receipt.unknownCause),
                        }];
                }
                return [{
                        type: 'text',
                        text: receipt.settled(view.runId, receipt.statusWord(view.report.status), formatElapsed(view.elapsedMs)) + '\n'
                            + renderReport(view.report, { lang: surfaceLang, auditTrail: view.report.status !== 'completed' }),
                    }];
            },
        },
        isConcurrencySafe: () => true,
        async execute(args) {
            const runId = typeof args.run_id === 'string' ? args.run_id.trim() : '';
            const rawWait = typeof args.wait_ms === 'number' && Number.isFinite(args.wait_ms) ? args.wait_ms : 0;
            const waitMs = Math.max(0, Math.min(Math.trunc(rawWait), MAX_STATUS_WAIT_MS));
            if (runId === '') {
                if (waitMs > 0)
                    throw new WorkflowInputError('wait_ms needs a run_id');
                return state.background.list();
            }
            const view = await state.background.wait(runId, waitMs);
            if (view === undefined) {
                const known = state.background.list().map(entry => entry.runId);
                throw new WorkflowInputError('no workflow run with id ' + runId
                    + (known.length === 0 ? '; this plugin instance has no retained run' : '; retained runs: ' + known.join(', ')));
            }
            return view;
        },
    });
    ctx.tools.register(statusTool);
    // Mid-run replan channel (L2): the boundary planner child of a running workflow
    // pulls the demands queued for its run with this tool. The run token is the only
    // credential: an unknown token answers an empty list, so a stale child costs one
    // call instead of the run. Registered always, inert until a run with `replan` on
    // opens a queue.
    const replanTool = defineTool({
        name: STEERING_TOOL_NAME,
        description: [
            'Pull the user demands queued for the running plan identified by the token.',
            'Only a workflow boundary planner should call this, once, with the run token from its prompt.',
        ].join(' '),
        parameters: {
            token: {
                type: 'string',
                required: true,
                description: 'Run token quoted in the boundary prompt. Consumes every queued demand exactly once.',
            },
        },
        output: {
            schema: { type: 'json' },
            render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
        },
        isConcurrencySafe: () => true,
        async execute(args) {
            return pullSteering(args.token);
        },
    });
    ctx.tools.register(replanTool);
    // Mid-run steering entrance (D-162): the message that arrives while this session's
    // workflow is working is queued for that run by the Host's own inbox event, not by the
    // turn that is busy. It opens nothing — no live queue means the message is ignored —
    // and it leaves the message itself in the inbox, so the same words are still answered
    // as an ordinary turn afterwards. Disposed with the rest of the plugin surface.
    ctx.effect(() => installSteeringInbox({ ctx, logger }));
    // 外部子代理翻译层：别的入口（`subagent` 工具、Agent Teams、技能里的无头 agent）开出来的子代理
    // 只在自己的会话里活动，进度页一条记录都看不到。这一层监听全局会话事件，把它的开工、出图、
    // 收工译成进度记录写进父会话；本插件引擎自己开的子代理由 `records.ts` 登记跳过，同一次调用不会
    // 出现两行。只读事件、只在事件到来时写，旧会话一条记录都不会多；随插件卸载一起摘掉。
    ctx.effect(() => installExternalBridge({
        ctx: ctx,
        logger,
        label: () => externalSubagentLabel(progressNamingLanguage(ctx)),
    }));
    // Repeat-run driver (Host loop service). A loop is one durable Schedule rrule task
    // whose delivery target is the same session; this plugin owns no timer, so an open
    // loop survives a plugin reload and an unload deletes it (no ownerless work). The
    // policy is read at open time, so a settings edit reaches the next switch flip rather
    // than the next restart; `loopEnabled` stays the deployment default for a future
    // automatic driver, and the composer switch is the session's explicit override.
    const loop = createLoopService({
        schedule: () => scheduleServiceOf(ctx),
        logger,
        policy: () => {
            const live = readConfig();
            return loopPolicyFromConfig(live.timeoutMs, live.loopIntervalMin, live.loopMaxRounds, live.loopFailStreak);
        },
    });
    // Self-iteration driver: a second service instance over the same Schedule, bound to
    // the `RSI heartbeat` slot instead of the loop slot, so the two switches can never
    // adopt, charge or delete each other's row. Its prompt is the editable template
    // persisted in the profile (`iterateTemplate`), so a settings edit reaches the next
    // open; a whitespace-only template falls back to the built-in default. No routing
    // marker and no unload sweep: these deliveries route as ordinary schedule messages
    // and the beat is the repository's own (docs/knowledge/HEARTBEATS.md §1).
    const iterate = createLoopService({
        schedule: () => scheduleServiceOf(ctx),
        logger,
        identity: {
            title: ITERATE_TASK_TITLE,
            defaultPrompt: () => {
                const template = readConfig().iterateTemplate.trim();
                return template === '' ? DEFAULT_ITERATE_TEMPLATE : template;
            },
        },
        policy: () => {
            const live = readConfig();
            return loopPolicyFromConfig(live.timeoutMs, live.iterateIntervalMin, live.loopMaxRounds, live.loopFailStreak);
        },
    });
    installLoop({ ctx: ctx, loop, logger, iterate });
    // The composer's master switch rides the same durable mode record `/workflow`
    // writes: a browser click has no commanding agent, so it gets one exact route
    // (`POST /dsh-workflow/mode`) instead of a second store. `status` reports the
    // live `workflowDefault` fallback, which is what a session with no record reads — the
    // default is stated once, never copied into the button.
    // D-155, page half: the settings page cannot read a removed key out of
    // `settings/describe` — the Host projects `user` through the namespace's schema, and a
    // removed key is by definition not in it. So the list travels over the plugin's own
    // read-only route, read off the same per-load set the load log drains (reading, never
    // draining: the warning must still be announced once, whatever the page does).
    installConfigNoticesRoute({
        ctx: ctx,
        leftovers: () => [...announcedRemovedKeys],
        logger,
    });
    installTitleLanguageRoute(ctx);
    installModeRoute({
        ctx: ctx,
        fallback: () => {
            try {
                return readConfig().workflowDefault === 'on';
            }
            catch {
                // A broken live edit must not make "is the workflow on?" unanswerable:
                // the load-time snapshot is the same fallback a session with no record reads.
                return config.workflowDefault === 'on';
            }
        },
        logger,
    });
    // The settings card's upgrade button needs a Host verb: a browser cannot run the
    // `dsh plugin add` line the card prints. The install spec is built host-side from this
    // repository's own release tag, so the browser can never name a package; the route is
    // mounted inside `effect`, so an unload withdraws it with the rest of the surface.
    installUpdateRoute({ ctx: ctx, logger });
    // The narrow heartbeat listener is the only brake owner, so it is installed
    // unconditionally — outside the intake's own switch. Tying it to `blockIntake` would
    // leave a profile with the intake off and no owner of a beat at all: a stopped loop
    // would keep running with nobody left to stop it. It goes in first so it is the
    // outermost `agent/pre-step` listener: it answers `reject` without calling `next()`,
    // so a beat it stops never reaches the intake's own observer.
    installHeartbeatListen({
        ctx,
        logger,
        enabled: true,
        config,
        readConfig,
        loop: createLoopBrakes({
            schedule: () => scheduleServiceOf(ctx),
            logger,
            disposed: () => state.disposed,
        }),
    });
    // Forced team routing (强制路由): a keyword in the user's message buys one fixed hard
    // instruction appended to the model-facing text, and nothing else — no half of this
    // listener can refuse a turn, so a model that ignores the instruction answers
    // normally (D-169 deleted the refusal half). A load-time switch like `blockIntake` —
    // off registers no listener, which is what makes "off is the pre-feature chain" a
    // testable claim (`test/force-team.spec.ts`). Installed after the narrow heartbeat
    // listener, so a beat the brakes stopped never reaches this one; the intake's observer
    // goes in after it, and it only ever observes what it is handed
    // (`src/block/brakes.ts`).
    installForceTeam({
        ctx,
        logger,
        enabled: config.forceTeamRouting === true,
        config,
        readConfig,
    });
    // House rules (家规): the switch is the session's own mode record, not a load-time
    // flag, so this prompt section is always registered and reads the toggle per assembly.
    // On, the rule block (three self-checks + the named forbidden list) joins the system
    // prompt; off, the section renders empty and the prompt renderer drops it. It is a
    // prompt section rather than a `agent/pre-step` rewrite on purpose: the earlier shape
    // appended nine lines to the user's own message, which then went to the model and into
    // the session file that way. See `src/house-rules.ts` for the contract it restores.
    installHouseRules({ ctx, logger, config, readConfig });
    // Block intake (接单台子): a load-time switch, read from the load-time snapshot
    // because every half is a registration — the six tools and the observer — and a
    // registration cannot appear without a reload. It is on by default; off registers
    // **nothing from the intake**: no tool name and no observer, which is what makes
    // "off is the intake-free tree" a testable claim instead of a promise
    // (`test/block-flag.spec.ts`).
    //
    // Listener counts on `agent/pre-step`, by registration: the narrow heartbeat
    // listener always (1); the forced-team route when `forceTeamRouting` is on (2, the
    // default); the intake's own observer when `blockIntake` is on (3, the default). So a
    // default load carries three listeners, a load with both load-time switches off one,
    // and nothing else in this plugin registers one. The house rules are not on this chain
    // at all — they are a prompt section (`src/house-rules.ts`), which is what keeps a user
    // message byte-identical from the inbox to the session file.
    if (config.blockIntake === true) {
        // The intake's own observer records which blocks a beat found open. It writes its
        // own file (`heartbeats.jsonl`) and the narrow listener writes
        // `heartbeats-listen.jsonl`: two files, one writer each, so one beat is one line in
        // each and "how many beats arrived" stays answerable.
        installHeartbeatBrakes({ ctx, logger, enabled: true });
        registerBlockTools({ ctx, logger, readConfig, state });
    }
}
//# sourceMappingURL=index.js.map