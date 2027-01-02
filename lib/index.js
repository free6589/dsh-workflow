import { defineTool } from '@deepseek-ai/dsh-tools';
import { DEFAULT_ITERATE_TEMPLATE, FIXED_HISTORY_CHARS, FIXED_HISTORY_TURNS, FIXED_UNLOAD_DRAIN_MS, FIXED_UNLOAD_DRAIN_QUIET_MS, FIXED_UNLOAD_DRAIN_STEP_MS, createConfigReader, describeResolvedConfig, limitOverrunWarning, removedKeyWarning, repairLimitOverruns, repairSynthesisInconsistency, resolveConfig, snapshotConfig, takeLimitOverruns, takeRemovedKeys } from './config.js';
import { describeSurface, validateRoutes } from './settings.js';
import { carryoverBounds, carryoverForSession } from './carryover.js';
import { readModeRecord } from './mode.js';
import { registerWorkflowCommand } from './command.js';
import { buildHandoffCards, boardOf, createCards, DEFAULT_MAX_CARDS, HARD_MAX_CARDS } from './card-export/index.js';
import { DEFAULT_CARD_RUN_LIMIT, planCardRun, selectCards } from './card-import/index.js';
import { installHeartbeatBrakes } from './block/brakes.js';
import { registerBlockTools } from './block/tools.js';
import { installForceTeam } from './force-team.js';
import { installHouseRules } from './house-rules.js';
import { installHeartbeatListen } from './heartbeat-listen.js';
import { installScheduleVerified } from './schedule-verified.js';
import { createLoopBrakes, loopStopFiles } from './loop-brakes.js';
import { ITERATE_TASK_TITLE, createLoopService, loopPolicyFromConfig, scheduleServiceOf } from './loop.js';
import { installLoop } from './loop-surface.js';
import { installModeRoute } from './mode-surface.js';
import { installTitleLanguageRoute } from './title-language-surface.js';
import { installConfigNoticesRoute } from './config-notices-surface.js';
import { announceSettledRun, installShutdownProbe } from './records.js';
import { normalizeCallerTasks, WorkflowInputError, TASK_LIMITS } from './input.js';
import { gatherOverview, readBoard, renderOverview } from './overview/index.js';
import { renderReport } from './report.js';
import { RECEIPT_COPY } from './report-copy.js';
import { STEERING_TOOL_NAME, closeAllSteering, pullSteering } from './steering.js';
import { installSteeringInbox } from './steering-inbox.js';
import { redactError } from './redact.js';
import { assertRunCapacity, createActiveState, disposeActiveState, formatElapsed, progressNamingLanguage, runWorkflow } from './run.js';
import { declaredWritePaths } from './background.js';
import { externalSubagentLabel, runSlugFromText } from './naming.js';
import { installExternalBridge } from './external.js';
import { installUpdateRoute } from './update-surface.js';
import { countOf } from './plural.js';
export { Config, HARD_LIMITS } from './config.js';
export { WorkflowInputError } from './input.js';
export const name = 'dsh-workflow';
export const inject = ['tools', 'systemPrompt', 'subagents'];
export function apply(ctx, rawConfig = {}) {
    const logger = ctx.logger('dsh-workflow');
    const reader = createConfigReader(rawConfig);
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
            const synthesis = repairSynthesisInconsistency(snap);
            const limits = repairLimitOverruns(synthesis.repaired);
            const warnings = [...synthesis.warnings, ...limits.warnings];
            if (warnings.length === 0)
                throw error;
            const fixed = resolveConfig(limits.repaired);
            announceRemovedKeys();
            if (synthesis.warnings.length > 0)
                fixed.synthesisRepaired = true;
            for (const warning of synthesis.warnings)
                logger.warn(warning);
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
    const statusToolName = config.toolName + '_status';
    if (statusToolName.length > 41 || !/^[a-z][a-z0-9_]*$/.test(statusToolName)) {
        throw new Error('toolName is too long to derive the status tool name (' + statusToolName + '); keep toolName at most 34 characters');
    }
    const MAX_STATUS_WAIT_MS = 600_000;
    const reportSurfaceLanguage = () => progressNamingLanguage(ctx);
    const describeBackgroundRun = (view, receipt) => receipt.listRow(view.runId, view.status, formatElapsed(view.elapsedMs), view.objective);
    const announceSettlement = (callerAgent, view, alreadyWatched) => {
        if (state.disposed)
            return;
        announceSettledRun({
            session: callerAgent.session,
            agent: callerAgent,
            view,
            elapsed: formatElapsed(view.elapsedMs),
            statusToolName,
            alreadyWatched,
            logger,
        });
    };
    const describeCardExport = (result, lang) => {
        const status = RECEIPT_COPY[lang].statusWord(result.reportStatus);
        const ids = result.board ? result.created : result.drafts.map(card => card.cardId);
        const lines = [];
        if (lang === 'zh') {
            lines.push(result.board
                ? (result.planned === 0
                    ? '报告 ' + result.runId + '（' + status + '）没有未完成任务，任务板没有新卡。'
                    : '报告 ' + result.runId + '（' + status + '）已交给任务板：新建 ' + String(result.created.length)
                        + ' 张，已有 ' + String(result.already.length) + ' 张，被拒 ' + String(result.refused.length) + ' 张。')
                : (result.planned === 0
                    ? '报告 ' + result.runId + '（' + status + '）没有未完成任务，没有可导出的东西。'
                    : '这个 profile 没挂任务板：报告 ' + result.runId + '（' + status + '）只生成草稿 '
                        + String(result.planned) + ' 张，没建卡。'));
            if (ids.length > 0)
                lines.push((result.board ? '新建的卡：' : '草稿卡：') + ids.join('、'));
            for (const card of result.refused)
                lines.push('被拒：' + card.cardId + ' —— ' + card.message);
            for (const skip of result.skipped)
                lines.push('跳过：' + skip.taskId + ' —— ' + skip.why);
            return lines.join('\n');
        }
        lines.push(result.board
            ? (result.planned === 0
                ? 'Report ' + result.runId + ' (' + status + ') has no unfinished task; the board got no new card.'
                : 'Report ' + result.runId + ' (' + status + ') sent to the task board: '
                    + String(result.created.length) + ' created, ' + String(result.already.length) + ' already there, '
                    + String(result.refused.length) + ' refused.')
            : (result.planned === 0
                ? 'Report ' + result.runId + ' (' + status + ') has no unfinished task; there is nothing to export.'
                : 'No task board on this profile: report ' + result.runId + ' (' + status + ') is drafted into '
                    + countOf(result.planned, 'card') + ' and nothing was created.'));
        if (ids.length > 0)
            lines.push((result.board ? 'Created: ' : 'Draft cards: ') + ids.join(', '));
        for (const card of result.refused)
            lines.push('Refused: ' + card.cardId + ' — ' + card.message);
        for (const skip of result.skipped)
            lines.push('Skipped: ' + skip.taskId + ' — ' + skip.why);
        return lines.join('\n');
    };
    const describeCardRun = (result, lang) => {
        const lines = [];
        const skips = result.skipped.map(skip => (lang === 'zh' ? '跳过 ' : 'Skipped ')
            + (skip.cardId === '' ? '(no id)' : skip.cardId)
            + (skip.title === '' ? '' : ' (' + skip.title + ')')
            + ' —— ' + skip.why);
        if (lang === 'zh') {
            if (!result.board)
                lines.push('这个 profile 没挂任务板：读不到卡，也没起运行。');
            else if (!result.admitted)
                lines.push('这次没起运行：' + (result.stopped ?? '没有可跑的卡'));
            else
                lines.push('已把 ' + String(result.taken.length) + ' 张卡交给运行 ' + String(result.runId)
                    + '，结果用 ' + statusToolName + ' 查。');
            if (result.admitted) {
                lines.push('接回来跑的卡：' + result.taken.map(entry => entry.title + '（' + entry.cardId + '）').join('、'));
                for (const entry of result.taken) {
                    for (const note of entry.notes)
                        lines.push('说明 ' + entry.cardId + '：' + note);
                }
            }
            lines.push(...skips);
            return lines.join('\n');
        }
        if (!result.board)
            lines.push('No task board on this profile: no card could be read and no run was started.');
        else if (!result.admitted)
            lines.push('Nothing was started: ' + (result.stopped ?? 'no card could run'));
        else
            lines.push('Handed ' + countOf(result.taken.length, 'card') + ' to run ' + String(result.runId)
                + '; read the result with ' + statusToolName + '.');
        if (result.admitted) {
            lines.push('Cards taken: ' + result.taken.map(entry => entry.title + ' (' + entry.cardId + ')').join(', '));
            for (const entry of result.taken) {
                for (const note of entry.notes)
                    lines.push('Note on ' + entry.cardId + ': ' + note);
            }
        }
        lines.push(...skips);
        return lines.join('\n');
    };
    const surface = describeSurface(ctx);
    if (surface.level === 'warn')
        logger.warn(surface.text);
    else
        logger.info?.(surface.text);
    const routes = validateRoutes(ctx, config);
    for (const note of routes.notes)
        logger.warn(note);
    if (routes.errors.length > 0)
        throw new Error(routes.errors.join('; '));
    ctx.effect(() => installShutdownProbe(state));
    ctx.effect(() => async () => {
        closeAllSteering();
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
        order: ctx.systemPrompt.getSectionOrder('TOOL_SUBAGENT'),
        text: [
            `Use ${config.toolName} for substantial objectives that benefit from decomposition, independent subtasks, explicit verification, and a bounded retry policy.`,
            'It plans first when no tasks are supplied, runs independent tasks concurrently, verifies every acceptance criterion with evidence, and reports completed/partial/failed honestly.',
            'It runs in the background and returns a run id at once; read the result with ' + statusToolName + '. Do not use it for a single trivial lookup or a task whose result cannot be checked.',
        ].join(' '),
    });
    registerWorkflowCommand(ctx, logger, {
        deploymentDefault: () => readConfig().workflowDefault,
        heartbeats: async (session) => {
            const lines = [];
            const sessionId = typeof session?.id === 'string'
                ? session.id
                : '';
            const stopPath = loopStopFiles(session?.header?.cwd)[0];
            for (const [name, service] of [['auto-continue', loop], ['auto-iterate', iterate]]) {
                let open = false;
                let interval;
                let rounds;
                try {
                    const snapshot = await service.status({ sessionId });
                    open = snapshot.open === true;
                    interval = snapshot.intervalMinutes;
                    rounds = snapshot.rounds;
                }
                catch (error) {
                    lines.push(`${name}: unknown (the scheduler did not answer: ${redactError(error)})`);
                    continue;
                }
                if (!open)
                    continue;
                const every = interval === undefined ? 'every ??? min' : `every ${interval} min`;
                const cap = rounds === undefined ? '' : `, at most ${rounds} rounds`;
                lines.push(`${name} on, ${every}${cap}${stopPath === undefined ? '' : ` · stop it by creating this file: ${stopPath}`}`);
            }
            return lines.length === 0 ? ['none armed for this session'] : lines;
        },
    });
    const parameters = {
        objective: {
            type: 'string',
            required: true,
            description: `The complete objective to plan, execute, verify, and report. At most ${TASK_LIMITS.objectiveChars} characters. Be specific about scope and desired deliverable.`,
        },
        name: {
            type: 'string',
            description: 'Optional short English name for the run id, such as fix_login. Words become the slug in workflow_<slug>_<seq>; omit to derive it from the objective.',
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
                void readConfig;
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
            if (readModeRecord(agent.session)?.enabled === false) {
                throw new WorkflowInputError(`${config.toolName} is switched off for this session: turn the workflow back on `
                    + '(the composer switch, or /workflow on) before starting a run');
            }
            const objective = args.objective.trim();
            if (!objective)
                throw new WorkflowInputError('objective must be a non-empty string');
            if (objective.length > TASK_LIMITS.objectiveChars) {
                throw new WorkflowInputError(`objective must be at most ${TASK_LIMITS.objectiveChars} characters`);
            }
            const nameSlug = args.name === undefined ? undefined : runSlugFromText(args.name);
            if (nameSlug === '') {
                throw new WorkflowInputError('name must contain at least one ASCII letter or digit');
            }
            const callerTasks = normalizeCallerTasks(args.tasks, live.maxTasks);
            const carryover = carryoverForSession(agent.session, carryoverBounds({ historyTurns: FIXED_HISTORY_TURNS, historyChars: FIXED_HISTORY_CHARS }));
            const steeringSessionId = String(agent.session?.id ?? '').trim();
            assertRunCapacity(state, live, agent);
            const declaredWrites = live.warnOnCrossRunWriteOverlap ? declaredWritePaths(callerTasks) : undefined;
            const admitted = state.background.admit({
                sessionId: steeringSessionId,
                objective,
                ...nameSlug === undefined ? {} : { nameSlug },
                ...declaredWrites === undefined ? {} : { writesPaths: declaredWrites },
            }, () => runWorkflow({
                ctx,
                config: live,
                state,
                logger,
                agent,
                objective,
                ...callerTasks === undefined ? {} : { callerTasks },
                ...carryover.digest === '' ? {} : { carryover: carryover.digest },
                ...steeringSessionId === '' ? {} : { steering: { sessionId: steeringSessionId } },
                failureMode: 'report',
            }), (view, alreadyWatched) => announceSettlement(agent, view, alreadyWatched));
            for (const warning of admitted.warnings ?? [])
                logger.warn(warning);
            return admitted;
        },
    });
    ctx.tools.register(tool);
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
                    const short = receipt.stillRunningShort(view.runId, formatElapsed(view.elapsedMs));
                    const asked = Number(_args['wait_ms']);
                    const askedMs = Number.isFinite(asked) && asked > 0 ? Math.trunc(asked) : 0;
                    if (askedMs <= 0)
                        return [{ type: 'text', text: short }];
                    const waitedMs = Math.min(askedMs, MAX_STATUS_WAIT_MS);
                    return [{
                            type: 'text',
                            text: short + ' '
                                + receipt.waitEnded(formatElapsed(waitedMs), askedMs > waitedMs ? formatElapsed(askedMs) : undefined),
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
    const cardExportTool = (toolName) => defineTool({
        name: toolName,
        description: [
            'Turn the unfinished work of a settled workflow run into task-board cards.',
            'Pass the run id ' + config.toolName + ' returned; the run must have settled with a report.',
            'Each card is one task that did not pass, and carries the reason the report recorded plus the criteria the verifier marked unmet.',
            'Card ids are derived from the run and the task, so exporting the same run twice creates nothing new.',
        ].join(' '),
        parameters: {
            run_id: {
                type: 'string',
                required: true,
                description: 'Run id returned by ' + config.toolName + '.',
            },
            max_cards: {
                type: 'number',
                description: 'Optional upper bound on the cards one export creates (default '
                    + String(DEFAULT_MAX_CARDS) + ', at most ' + String(HARD_MAX_CARDS) + ').',
            },
        },
        output: {
            schema: { type: 'json' },
            render: (_args, value) => [{
                    type: 'text',
                    text: describeCardExport(value, reportSurfaceLanguage()),
                }],
        },
        isConcurrencySafe: () => true,
        async execute(args) {
            const runId = typeof args.run_id === 'string' ? args.run_id.trim() : '';
            if (runId === '')
                throw new WorkflowInputError('run_id must be a non-empty string');
            let maxCards;
            if (args.max_cards !== undefined) {
                const rawMax = args.max_cards;
                if (typeof rawMax !== 'number' || !Number.isFinite(rawMax) || rawMax < 1) {
                    throw new WorkflowInputError('max_cards must be a number of at least 1');
                }
                maxCards = rawMax;
            }
            const view = state.background.view(runId);
            if (view === undefined) {
                const known = state.background.list().map(entry => entry.runId);
                throw new WorkflowInputError('no workflow run with id ' + runId
                    + (known.length === 0 ? '; this plugin instance has no retained run' : '; retained runs: ' + known.join(', ')));
            }
            if (view.status === 'running') {
                throw new Error('workflow run ' + runId + ' is still running, so there is nothing to export yet;'
                    + ' wait for it with ' + statusToolName + ' (wait_ms) and export once it settles');
            }
            if (view.report === undefined) {
                const cause = view.cancelled === true
                    ? 'the plugin unloaded while the run was live'
                    : (view.error === undefined || view.error === '' ? 'the run recorded no reason' : view.error);
                throw new Error('workflow run ' + runId + ' produced no report, so there is nothing to export: ' + cause);
            }
            const report = view.report;
            const plan = buildHandoffCards(report, maxCards === undefined ? { runId } : { runId, maxCards });
            const board = boardOf(ctx);
            if (board === undefined) {
                return {
                    runId,
                    reportStatus: report.status,
                    board: false,
                    planned: plan.cards.length,
                    created: [],
                    already: [],
                    refused: [],
                    skipped: plan.skipped,
                    drafts: plan.cards,
                };
            }
            const delivery = await createCards(board, plan.cards, view.sessionId);
            return {
                runId,
                reportStatus: report.status,
                board: true,
                planned: plan.cards.length,
                created: delivery.created,
                already: delivery.already,
                refused: delivery.refused,
                skipped: plan.skipped,
                drafts: [],
            };
        },
    });
    const exportToolName = config.toolName + '_export_cards';
    if (exportToolName.length > 41 || !/^[a-z][a-z0-9_]*$/.test(exportToolName)) {
        logger.warn('toolName is too long to derive the card export tool name (' + exportToolName + ');'
            + ' keep toolName at most 28 characters to register it');
    }
    else {
        ctx.tools.register(cardExportTool(exportToolName));
    }
    const overviewToolName = config.toolName + '_overview';
    if (overviewToolName.length > 41 || !/^[a-z][a-z0-9_]*$/.test(overviewToolName)) {
        logger.warn('toolName is too long to derive the overview tool name (' + overviewToolName + ');'
            + ' keep toolName at most 32 characters to register it');
    }
    else {
        ctx.tools.register(defineTool({
            name: overviewToolName,
            description: [
                'One read-only view over what is still going: this plugin background workflow runs and the task board cards waiting to be picked up.',
                'The two halves are reported separately and are never added together.',
                'A profile without a task board says so: that column is empty rather than merged.',
                'It starts nothing and changes nothing.',
            ].join(' '),
            parameters: {
                include_finished: {
                    type: 'boolean',
                    description: 'List the retained settled runs as rows (default true). Their count is reported either way.',
                },
            },
            output: {
                schema: { type: 'json' },
                render: (_args, value) => [{
                        type: 'text',
                        text: renderOverview(value, reportSurfaceLanguage()),
                    }],
            },
            isConcurrencySafe: () => true,
            async execute(args) {
                return gatherOverview({
                    runs: state.background.list(),
                    board: readBoard(boardOf(ctx)),
                    includeFinished: args.include_finished !== false,
                });
            },
        }));
    }
    const cardRunTool = (toolName) => defineTool({
        name: toolName,
        description: [
            'Take todo cards off the task board and run them as one verified workflow.',
            'Each card becomes one task: its description is the objective, its title the task title, and its acceptance criteria are read from the card freeze.next or from the criteria section of its prompt.',
            'A card with no readable acceptance criteria is left on the board and reported as skipped; nothing is invented for it.',
            'Runs in the background and returns a run id at once; read the result with ' + statusToolName + '.',
        ].join(' '),
        parameters: {
            card_ids: {
                type: 'array',
                description: 'Optional exact card ids, in the order to run them. Omit to take every todo card in board order.',
                items: { type: 'string' },
            },
            limit: {
                type: 'number',
                description: 'Optional cap on the cards one run takes (default ' + String(DEFAULT_CARD_RUN_LIMIT)
                    + '; never above the configured maxTasks).',
            },
            tag: {
                type: 'string',
                description: 'Optional tag name: only todo cards carrying it are considered.',
            },
            id_prefix: {
                type: 'string',
                description: 'Optional card-id prefix: only todo cards whose id starts with it are considered.',
            },
        },
        output: {
            schema: { type: 'json' },
            render: (_args, value) => [{
                    type: 'text',
                    text: describeCardRun(value, reportSurfaceLanguage()),
                }],
        },
        isConcurrencySafe: () => false,
        async execute(args, exec) {
            let live;
            try {
                live = readConfig();
            }
            catch (error) {
                throw new Error(`${config.toolName} cannot run cards: the current configuration is invalid: ${redactError(error)}`);
            }
            const { agent } = exec;
            if (!agent) {
                throw new Error(`${config.toolName}_run_cards requires a calling agent (exec.agent was undefined)`);
            }
            const sessionHeader = agent.session?.header;
            const delegationDepth = sessionHeader?.delegationDepth ?? 0;
            if (sessionHeader?.origin === 'subagent' || delegationDepth > 0) {
                throw new Error(`${config.toolName}_run_cards cannot be invoked from a subagent (delegation depth ${delegationDepth})`);
            }
            if (state.disposed) {
                throw new Error(`${config.toolName}_run_cards is unavailable: plugin has been unloaded`);
            }
            if (exec.signal.aborted) {
                throw new Error(`${config.toolName}_run_cards cancelled before start`);
            }
            const rawLimit = args.limit;
            let cap = DEFAULT_CARD_RUN_LIMIT;
            if (rawLimit !== undefined) {
                if (typeof rawLimit !== 'number' || !Number.isFinite(rawLimit) || rawLimit < 1) {
                    throw new WorkflowInputError('limit must be a number of at least 1');
                }
                cap = Math.trunc(rawLimit);
            }
            const limit = Math.max(1, Math.min(cap, live.maxTasks));
            const rawIds = args.card_ids;
            const cardIds = Array.isArray(rawIds) ? rawIds.filter((id) => typeof id === 'string') : [];
            const rawTag = args.tag;
            const tag = typeof rawTag === 'string' ? rawTag.trim() : '';
            const rawPrefix = args.id_prefix;
            const idPrefix = typeof rawPrefix === 'string' ? rawPrefix.trim() : '';
            const board = boardOf(ctx);
            if (board === undefined) {
                return {
                    admitted: false,
                    board: false,
                    stopped: 'this profile has no task board mounted (the taskBoard service is absent), so no card could be read',
                    taken: [],
                    skipped: [],
                };
            }
            const readSnapshot = board.snapshot;
            const snapshot = typeof readSnapshot === 'function' ? readSnapshot.call(board) : undefined;
            const selection = selectCards(snapshot, {
                ...cardIds.length === 0 ? {} : { cardIds },
                ...tag === '' ? {} : { tag },
                ...idPrefix === '' ? {} : { idPrefix },
                limit,
            });
            const skipped = selection.skipped.map(skip => ({ cardId: skip.cardId, title: skip.title, why: skip.why }));
            if (selection.unreadable !== undefined) {
                return {
                    admitted: false,
                    board: true,
                    stopped: 'the board is mounted but its snapshot cannot be read: ' + selection.unreadable,
                    taken: [],
                    skipped,
                };
            }
            const plan = planCardRun(selection.cards);
            for (const skip of plan.skipped)
                skipped.push({ cardId: skip.cardId, title: skip.title, why: skip.why });
            if (plan.cards.length === 0) {
                return {
                    admitted: false,
                    board: true,
                    stopped: skipped.length === 0
                        ? 'the board holds no card in the todo column'
                        : 'nothing was started: every card this call considered was skipped, one reason each below',
                    taken: [],
                    skipped,
                };
            }
            const callerTasks = normalizeCallerTasks(plan.cards.map(entry => entry.task), live.maxTasks);
            const objective = 'Task-board cards handed to one verified run: '
                + plan.cards.map(entry => entry.cardId + ' (' + entry.title + ')').join('; ');
            const steeringSessionId = String(agent.session?.id ?? '').trim();
            const carryover = carryoverForSession(agent.session, carryoverBounds({ historyTurns: FIXED_HISTORY_TURNS, historyChars: FIXED_HISTORY_CHARS }));
            assertRunCapacity(state, live, agent);
            const view = state.background.admit({ sessionId: steeringSessionId, objective }, () => runWorkflow({
                ctx,
                config: live,
                state,
                logger,
                agent,
                objective,
                ...callerTasks === undefined ? {} : { callerTasks },
                ...carryover.digest === '' ? {} : { carryover: carryover.digest },
                ...steeringSessionId === '' ? {} : { steering: { sessionId: steeringSessionId } },
                failureMode: 'report',
            }), (view, alreadyWatched) => announceSettlement(agent, view, alreadyWatched));
            return {
                admitted: true,
                runId: view.runId,
                objective,
                board: true,
                taken: plan.cards.map(entry => ({
                    cardId: entry.cardId,
                    title: entry.title,
                    taskId: String(entry.task.id),
                    criteriaFrom: entry.criteriaFrom,
                    notes: entry.notes,
                })),
                skipped,
            };
        },
    });
    const runCardsToolName = config.toolName + '_run_cards';
    if (runCardsToolName.length > 41 || !/^[a-z][a-z0-9_]*$/.test(runCardsToolName)) {
        logger.warn('toolName is too long to derive the board run tool name (' + runCardsToolName + ');'
            + ' keep toolName at most 31 characters to register it');
    }
    else {
        ctx.tools.register(cardRunTool(runCardsToolName));
    }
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
    ctx.effect(() => installSteeringInbox({ ctx, logger }));
    ctx.effect(() => installExternalBridge({
        ctx: ctx,
        logger,
        label: () => externalSubagentLabel(progressNamingLanguage(ctx)),
    }));
    const loop = createLoopService({
        schedule: () => scheduleServiceOf(ctx),
        logger,
        policy: () => {
            const live = readConfig();
            return loopPolicyFromConfig(live.timeoutMs, live.loopIntervalMin, live.loopMaxRounds, live.loopFailStreak);
        },
    });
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
                return config.workflowDefault === 'on';
            }
        },
        logger,
    });
    installUpdateRoute({ ctx: ctx, logger });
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
    installForceTeam({
        ctx,
        logger,
        enabled: config.forceTeamRouting === true,
        config,
        readConfig,
    });
    installScheduleVerified({
        ctx,
        logger,
        enabled: config.scheduleVerifiedWork === true,
        config,
        readConfig,
        scheduleAvailable: () => scheduleServiceOf(ctx) !== undefined,
    });
    installHouseRules({ ctx, logger, config, readConfig });
    if (config.blockIntake === true) {
        installHeartbeatBrakes({ ctx, logger, enabled: true });
        registerBlockTools({ ctx, logger, readConfig, state });
    }
}
//# sourceMappingURL=index.js.map