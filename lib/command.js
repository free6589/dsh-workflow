/**
 * The `/workflow [on|off]` slash command: flip the per-session workflow-mode toggle.
 *
 * Mounted exactly like `@deepseek-ai/dsh-plan-mode` mounts `/plan`: a lazy
 * `ctx.inject(['commands'], ...)` registration, so the command exists only
 * where a `commands` service is composed (interactive UIs: CLI / Web).
 * Headless/ACP surfaces compose no commands service, the callback never runs,
 * and the config default (`workflowDefault`) governs there — the command is never
 * forced onto no-command surfaces. `commands` deliberately stays out of the
 * plugin's static `inject` (plan-mode's `static inject` omits it too): it is
 * optional everywhere.
 *
 * The commands parser reads the **first line** of a message as a command and
 * hands everything after `/workflow` to this handler as `rawInput`
 * (`@deepseek-ai/dsh-commands` `parseCommand`). That makes this handler the
 * intake boundary for every stored team task prompt, because those prompts are
 * meant for a workflow-enabled session and open with `/workflow`. An argument that is
 * not `on`/`off` therefore never goes quiet: a one-line argument gets an
 * explicit grammar error, a prompt-shaped argument gets the measured, bilingual
 * refusal from `src/intake.ts` (see `test/command.spec.ts`). The toggle
 * semantics are unchanged — only the argument handling is.
 *
 * The handler runs directly against the agent (no model message is created):
 * it writes the durable toggle in `src/mode.ts`, which the session's own readers
 * consult. The `turn` field is informational metadata only — a reader looks at
 * `enabled`.
 *
 * The settle text reports what the session's own log shows, not what the write
 * call did: an enable that did not land settles as `kind: 'error'` and never
 * uses the success wording, so "the toggle is on" is only ever said about a
 * record a reader can see.
 *
 * The registration surface is structural (not imported from
 * `@deepseek-ai/dsh-commands`): that package is a UI-side service, not a
 * dependency of this bundle, and the contract used here is exactly the
 * documented one (`name`, `description`, `input`, `handler` →
 * `{ kind: 'success' | 'error', text }`).
 */
import { homedir } from 'node:os';
import { readModeRecord, setMode } from './mode.js';
import { countOf } from './plural.js';
import { redactError } from './redact.js';
import { isPromptShapedArgument, refuseDiscardedCommandPrompt } from './intake.js';
import { readLatestCheckpointSync, resumeDecision } from './checkpoint/wiring.js';
import { PROGRESS_AGENT_END, PROGRESS_AGENT_START, PROGRESS_GUARDIAN_END, PROGRESS_RUN_END, PROGRESS_RUN_START, normalizeProgressRecord } from './records.js';
/** The state a session is left in when the toggle write did not take effect. */
function currentStateText(record) {
    if (record === undefined)
        return 'no toggle was recorded';
    return `the toggle is still ${record.enabled ? 'on' : 'off'}`;
}
/**
 * The `kind: 'error'` settle text for a write that did not land.
 *
 * It must never carry the success wording: a refused write answered with
 * "the model may commission reviewed blocks of work in this session" is the
 * user acting on a toggle that does not exist.
 */
function toggleFailureText(reason, current) {
    return `DSH Workflow toggle not changed: ${reason}. In this session ${currentStateText(current)}.`;
}
/**
 * Whether the toggle's receipt may claim the requested state.
 *
 * The value is the promise; the writer and the turn are provenance, and a concurrent writer
 * (the composer switch in another tab, a second command) can leave a different provenance
 * over the same value. Requiring our own `setBy` reported "toggle not changed" while the
 * state was exactly what was asked for — a false failure in the other direction.
 * @param wrote - whether the append itself was accepted.
 * @param current - the record read back, or undefined when the session has none.
 * @param enable - the state the user asked for.
 * @returns true when the receipt may say the state is what was requested.
 */
export function toggleApplied(wrote, current, enable) {
    return wrote && current !== undefined && current.enabled === enable;
}
/** The `kind: 'error'` settle text for an argument that is not a toggle word. */
export const WORKFLOW_USAGE_TEXT = 'Usage: /workflow [on|off|status]. This text was not sent as a prompt, so nothing ran.';
/**
 * Fold the session journal into the facts `/workflow status` prints.
 * @param session - session whose own log is read.
 * @returns The latest run's facts; empty fields when nothing was recorded.
 */
export function readRunStatusFacts(session) {
    const facts = { inFlight: [] };
    if (session === undefined || typeof session.ownEvents !== 'function')
        return facts;
    const started = new Map();
    const settled = new Set();
    let sawGuard = false;
    for (const event of session.ownEvents()) {
        const rawType = event.type;
        const data = event.data;
        if (typeof rawType !== 'string' || data === undefined || data === null)
            continue;
        // Old sessions carry the retired `tool-workflow/*` names; normalize before reading.
        const type = normalizeProgressRecord(rawType);
        if (type === PROGRESS_RUN_START) {
            if (typeof data['runId'] === 'string')
                facts.runId = data['runId'];
            if (typeof data['name'] === 'string')
                facts.name = data['name'];
            // A new run restarts the fold: the status is about the latest run, and the
            // previous run's stop reason must not be read as this one's.
            delete facts.stopReason;
            delete facts.guard;
            started.clear();
            settled.clear();
            sawGuard = false;
            continue;
        }
        if (type === PROGRESS_AGENT_START) {
            const seq = Number(data['seq']);
            if (!Number.isFinite(seq))
                continue;
            started.set(seq, {
                label: typeof data['label'] === 'string' ? data['label'] : '',
                ...typeof data['phase'] === 'string' ? { phase: data['phase'] } : {},
                ...typeof data['childId'] === 'string' && data['childId'] !== '' ? { childId: data['childId'] } : {},
            });
            continue;
        }
        if (type === PROGRESS_AGENT_END) {
            const seq = Number(data['seq']);
            if (Number.isFinite(seq))
                settled.add(seq);
            continue;
        }
        if (type === PROGRESS_RUN_END) {
            if (typeof data['stopReason'] === 'string')
                facts.stopReason = data['stopReason'];
            continue;
        }
        // The Guardian settlement is written by `src/run.ts` with these two fields
        // (old sessions carry the retired `tool-workflow/guardian-end` name, already
        // normalized above, so both spellings land here).
        if (type === PROGRESS_GUARDIAN_END) {
            const findings = Number(data['findingCount']);
            const cancelled = data['cancelled'] === true;
            if (Number.isFinite(findings)) {
                facts.guard = { findings, cancelled };
                sawGuard = true;
            }
        }
    }
    facts.inFlight = [...started.entries()]
        .filter(([seq]) => !settled.has(seq))
        .sort((left, right) => left[0] - right[0])
        .map(([seq, member]) => ({ seq, ...member }));
    if (!sawGuard)
        delete facts.guard;
    return facts;
}
/** Plain words for a stop reason, so the status line does not answer in jargon. */
function stopWords(stopReason) {
    if (stopReason === undefined)
        return 'still running, or it never settled';
    if (stopReason === 'completed')
        return 'finished on its own terms';
    if (stopReason === 'cancelled')
        return 'cancelled (by the caller, a deadline, or a plugin unload — see the checkpoint cause)';
    return `stopped with ${stopReason}`;
}
/**
 * The checkpoint's own cause in plain words.
 *
 * The run's cause is an internal token (`cancelled` / `unloaded` / `timeout`, see
 * `src/run.ts`). Printing it raw was the only line in the answer that spoke the code's
 * vocabulary instead of the reader's, and `stopWords` cannot be reused here: for
 * `cancelled` it points at the checkpoint cause, which is circular on the checkpoint line.
 * @param cause - the recorded cause.
 * @returns one sentence a reader can act on.
 */
function checkpointCauseWords(cause) {
    if (cause === 'cancelled')
        return 'someone stopped it on purpose';
    if (cause === 'unloaded')
        return 'the plugin was unloaded while it was running';
    if (cause === 'timeout')
        return 'it ran out of time';
    return `stopped with ${cause}`;
}
/**
 * The "not resumable yet" reason in units a reader can picture.
 *
 * `resumeDecision`'s reason is written to be quoted by a log line and carries raw
 * milliseconds ("written 3000 ms ago (below 7200000 ms)"), which is the wrong shape for
 * the one answer a user reads after a crash. The decision is unchanged; only the numbers
 * are said the way a person says them.
 * @param checkpoint - the checkpoint the decision was made about.
 * @param reason - the decision's own reason.
 * @returns the reason with its spans in seconds, minutes or hours.
 */
function resumeWaitReason(checkpoint, reason) {
    const age = Math.max(0, Date.now() - checkpoint.time.updatedAtMs);
    return reason.replace(/\b(\d+) ms\b/g, (_all, raw) => humanSpan(Number(raw)))
        + ` (age was ${humanSpan(age)})`.replace(/ \(age was \)$/, '');
}
/** Milliseconds as one short phrase: "3 seconds", "4 minutes", "2 hours". */
function humanSpan(ms) {
    const safe = Number.isFinite(ms) && ms > 0 ? ms : 0;
    if (safe < 60_000)
        return `${Math.max(1, Math.round(safe / 1_000))} second${Math.round(safe / 1_000) === 1 ? '' : 's'}`;
    if (safe < 3_600_000) {
        const minutes = Math.round(safe / 60_000);
        return `${minutes} minute${minutes === 1 ? '' : 's'}`;
    }
    const hours = Math.round(safe / 3_600_000);
    return `${hours} hour${hours === 1 ? '' : 's'}`;
}
/**
 * What the deployment default says about a session that never set the toggle.
 *
 * The caller supplies the reader because this module has no configuration of its own, and
 * an answer of "unknown" is kept rather than guessed: a status line must not invent the
 * one fact it is there to report.
 * @param reader - reads the deployment default, or undefined when the caller has none.
 * @returns "on", "off", or "unknown".
 */
function deploymentWord(reader) {
    if (reader === undefined)
        return 'unknown';
    try {
        return reader() === 'on' ? 'on' : 'off';
    }
    catch {
        return 'unknown';
    }
}
/**
 * A checkpoint file as the status answer may print it: never this machine's layout.
 *
 * `/workflow status` is read by whoever is at the keyboard and pasted into bug reports,
 * so the absolute path the reader resolved (`/home/<account>/.dsh/checkpoints/...`)
 * hands out the account name and the directory layout while telling the reader
 * nothing the file name does not. A path under home collapses to `~`; a path
 * outside home keeps only its file name behind an ellipsis.
 * @param path - the resolved checkpoint path.
 * @returns A path safe to print; a relative input is returned unchanged.
 */
export function displayCheckpointPath(path) {
    const normalized = path.replace(/\\/g, '/');
    const home = homedir().replace(/\\/g, '/').replace(/\/+$/, '');
    if (home !== '' && normalized.startsWith(home + '/'))
        return '~/' + normalized.slice(home.length + 1);
    if (!normalized.startsWith('/'))
        return normalized;
    const name = normalized.slice(normalized.lastIndexOf('/') + 1);
    return name === '' ? '…' : '…/' + name;
}
/**
 * Compose the `/workflow status` answer: run state, why it stopped, what the guard saw,
 * whether a checkpoint can be resumed, and what is still unfinished.
 *
 * Everything here is read from the session journal and the checkpoint file, so the
 * answer survives the process that produced it — which is the whole point of a
 * status command after an unload.
 * @param session - session to report on.
 * @param checkpointDirOverride - explicit checkpoint directory (tests, e2e lanes).
 * @returns The settled text (never empty).
 */
export function workflowStatusText(session, checkpointDirOverride, deploymentDefault, heartbeats) {
    // The landing page has no session yet, and a status answer is the one place a
    // reader checks a claim they cannot otherwise see: scanning the global checkpoint
    // directory here would answer with *another* session's run (and its path), which is
    // worse than saying plainly that there is nothing to report.
    if (session === undefined) {
        return 'DSH Workflow status: no session yet. The toggle and the run history belong to a session, so there is nothing to report — send a message first, then /workflow status again.';
    }
    const toggle = readModeRecord(session);
    const facts = readRunStatusFacts(session);
    const sessionId = typeof session?.id === 'string' ? session.id : undefined;
    const latest = readLatestCheckpointSync({
        ...checkpointDirOverride === undefined ? {} : { dir: checkpointDirOverride },
        ...sessionId === undefined ? {} : { sessionId },
        ...facts.runId === undefined ? {} : { runId: facts.runId },
    });
    const lines = ['DSH Workflow status:'];
    // An unset toggle is not the same as "off": the main tool still runs, because the
    // deployment default decides for a session that never chose. Saying "never set" alone
    // left the reader to guess which of the two it was, and the answer differs by deployment.
    lines.push(`- Toggle: ${toggle === undefined
        ? `never set in this session, so runs follow this deployment's default (${deploymentWord(deploymentDefault)})`
        : toggle.enabled ? 'on' : 'off (runs are refused here until it is turned back on)'}`);
    // Printed before the run history: a heartbeat is the thing a reader is most likely to
    // have forgotten, and it starts runs without anyone typing a word.
    if (heartbeats !== undefined)
        for (const line of heartbeats)
            lines.push(`- Heartbeat: ${line}`);
    if (facts.runId === undefined && latest === undefined) {
        lines.push('- Last run: none recorded in this session');
        return lines.join('\n');
    }
    lines.push(`- Last run: ${facts.name ?? latest?.checkpoint.run.name ?? 'unnamed'} (${facts.runId ?? latest?.checkpoint.run.runId ?? 'unknown id'})`);
    lines.push(`- State: ${stopWords(facts.stopReason)}`);
    const stopCause = latest?.checkpoint.run.cause;
    if (stopCause !== undefined)
        lines.push(`- Why it stopped (checkpoint): ${checkpointCauseWords(stopCause)}`);
    const guard = facts.guard;
    lines.push(guard === undefined
        ? '- Guard: no guardian settlement recorded for this run'
        : `- Guard: ${countOf(guard.findings, 'finding')}; ${guard.cancelled ? 'it cancelled the run' : 'it never terminated a subagent'}`);
    if (facts.inFlight.length > 0) {
        lines.push(`- Still in flight when the rows ended: ${facts.inFlight.map(member => `${member.childId ?? `#${member.seq}`}${member.phase === undefined ? '' : ` (${member.phase})`}`).join(', ')}`);
    }
    if (latest === undefined) {
        lines.push('- Checkpoint: none readable');
        return lines.join('\n');
    }
    const checkpoint = latest.checkpoint;
    const unfinished = checkpoint.tasks.filter(task => task.status !== 'verified').map(task => `${task.id}${task.status === 'pending' ? '' : ` (${task.status})`}`);
    // "Resumable" is a claim about the next run, so it is read from the same decision the
    // next run makes. A completed run is never resumed ("re-driving it would redo verified
    // work") and a checkpoint written moments ago may belong to a process that is still
    // alive; both used to be advertised here as resume points, and the sentence after them
    // told the reader to send the request again.
    const decision = resumeDecision(checkpoint);
    const writtenAt = new Date(checkpoint.time.updatedAtMs).toISOString();
    const where = displayCheckpointPath(latest.path);
    if (decision.action === 'resume') {
        lines.push(`- Checkpoint: ${checkpoint.run.status} at ${writtenAt} (${where}) — resumable`);
        lines.push('- To continue: send the same request again. The new run carries this checkpoint\'s progress '
            + 'digest into its plan — the engine journals nothing, so tasks are re-planned around what is already '
            + 'verified, not continued mid-task.');
    }
    else if (decision.action === 'wait') {
        lines.push(`- Checkpoint: ${checkpoint.run.status} at ${writtenAt} (${where}) — not resumable yet`);
        lines.push(`- Why not: ${resumeWaitReason(checkpoint, decision.reason)}`);
        lines.push('- To continue: wait until that process is gone, then run /workflow status again.');
    }
    else {
        lines.push(`- Checkpoint: ${checkpoint.run.status} at ${writtenAt} (${where}) — not a resume point`);
        lines.push(`- Why not: ${decision.reason}`);
        lines.push('- To continue: send a new request; this run has nothing left to pick up.');
    }
    const running = checkpoint.inFlight ?? [];
    if (running.length > 0) {
        lines.push(`- Checkpointed in-flight calls: ${running.map(row => `${row.childId ?? `#${row.seq}`} — ${row.lastStep}`).join('; ')}`);
    }
    lines.push(unfinished.length === 0
        ? '- Unfinished: none; every recorded task verified'
        : `- Unfinished (${unfinished.length}): ${unfinished.join(', ')}`);
    return lines.join('\n');
}
/**
 * `/workflow status`, once the heartbeats are known.
 *
 * Split out so the rest of the grammar stays synchronous: a status answer is the only one
 * that has to ask another service, and everything else must keep answering in the same turn.
 * @param session - the calling session, when the invocation carries one.
 * @param options - the deployment default and the heartbeat reader.
 * @returns the answer; a promise only when there is a heartbeat reader to await.
 */
function statusAnswer(session, options) {
    const plain = () => ({ kind: 'success', text: workflowStatusText(session, undefined, options.deploymentDefault) });
    // No session means no slot to ask about: the answer below already says so, and asking the
    // scheduler with an empty id would only produce a refusal dressed up as a gap.
    if (options.heartbeats === undefined || session === undefined)
        return plain();
    return options.heartbeats(session).then(heartbeats => ({
        kind: 'success',
        text: workflowStatusText(session, undefined, options.deploymentDefault, heartbeats),
    }), 
    // The schedule is a different service; a status answer must still be readable when it
    // is missing, so the gap is stated rather than thrown away.
    error => ({
        kind: 'success',
        text: workflowStatusText(session, undefined, options.deploymentDefault, [
            `unknown (the scheduler did not answer: ${redactError(error)})`,
        ]),
    }));
}
export function workflowCommand(logger, options = {}) {
    return {
        name: 'workflow',
        description: 'Turn the DSH Workflow on or off, or report the last run',
        input: { hint: '[on|off|status]' },
        // Only the `status` branch needs to wait for the scheduler; every other word answers
        // synchronously, so the handler stays a plain function and returns a promise from the
        // one branch that has something to wait for.
        handler: ({ agent, rawInput }) => {
            // A malformed invocation is an error, not an enable: an invocation object
            // without a string argument must never fall through to "no argument means
            // on" and write a toggle nobody asked for.
            if (typeof rawInput !== 'string')
                return { kind: 'error', text: WORKFLOW_USAGE_TEXT };
            // Grammar: trim, then match the switch word case-insensitively. `trim`
            // removes every Unicode `WhiteSpace` code point (spaces, tabs, newlines,
            // U+00A0, U+3000), so the word is the only thing that decides.
            const arg = rawInput.trim();
            const word = arg.toLowerCase();
            // `/workflow status` answers a question instead of flipping the toggle: it never
            // writes, so a reader can ask "what happened to my run" without changing the
            // session's mode. It is matched before the toggle grammar because `status`
            // would otherwise be refused as a malformed switch word.
            if (word === 'status')
                return statusAnswer(agent.session, options);
            const enable = arg === '' || word === 'on';
            if (!enable && word !== 'off') {
                // A pasted prompt that opens with `/workflow` reaches this line with the whole
                // prompt as its argument. Answering that with the usage line alone is what
                // made a 2 000-character request vanish; state the measured loss instead.
                return {
                    kind: 'error',
                    text: isPromptShapedArgument(arg)
                        ? refuseDiscardedCommandPrompt(arg).text
                        : WORKFLOW_USAGE_TEXT,
                };
            }
            // A page with no session yet still reaches this handler, and the write path's
            // own reason ("the session cannot persist plugin records") describes plumbing the
            // reader cannot act on. Name the situation and the next step instead: the switch is
            // durable per session, so there is nowhere to put it until the page has one.
            if (agent.session === undefined) {
                return {
                    kind: 'error',
                    text: `DSH Workflow toggle not changed: no session exists yet, so there is nothing to hold the switch. Send a message first, then /workflow ${enable ? 'on' : 'off'}.`,
                };
            }
            const turn = typeof agent.turn === 'number' && Number.isFinite(agent.turn) ? agent.turn : 0;
            const written = setMode(agent.session, {
                v: 1,
                enabled: enable,
                turn,
                setBy: enable ? 'command:/workflow' : 'command:/workflow off',
                // An explicit enable still stamps the record's shape (`full`), because a
                // reader expects the record `/workflow` has always written; the shape routes
                // nothing — `enabled` is what the intake's admission rule reads.
                // `/workflow off` carries no shape; the next `/workflow` re-selects `full`.
                ...enable ? { workflowMode: 'full' } : {},
            }, logger);
            // Read back instead of trusting the writer. "DSH Workflow ON" is a claim
            // about durable state, so it is only allowed to settle when the session's
            // own log shows exactly that record — a session can accept an append
            // without committing it, and the user would then act on a toggle that
            // never existed.
            const current = readModeRecord(agent.session);
            // The value is what the receipt promises; the writer and the turn are provenance.
            // Requiring our own `setBy` made a concurrent writer (the composer switch in another
            // tab, a second command) report "toggle not changed" while the state was exactly what
            // the user asked for — a false failure in the other direction. When the read-back
            // carries the same `enabled`, the answer is the requested state whoever wrote it.
            const applied = toggleApplied(written.ok, current, enable);
            if (!applied) {
                return {
                    kind: 'error',
                    text: toggleFailureText(written.reason ?? 'the session did not record it', current),
                };
            }
            // The ON receipt names the record this write actually creates (the intake's
            // admission rule reads it) and the load-time switch that has to be on for
            // the tools to exist at all. Both qualifiers are plain text: reading
            // `blockIntake` here would turn a receipt into a second config reader.
            // Both receipts state what the record actually changes. An ON record does more than
            // allow: the house rules are injected into every turn from now on and tell the model to
            // route through the tool, which a receipt saying "may" understated. An OFF record is
            // more than "normal chat": `dsh_workflow` refuses here until it is turned back on, and
            // a reader who asks for a big job should know why the answer mentions a switch.
            return {
                kind: 'success',
                text: enable
                    ? 'DSH Workflow ON — from the next message every turn carries the routing rules: work that changes files, needs more than one step, or needs checking goes to the tool instead of being done inline. The block intake still has its own switch, and messages themselves are never turned into a workflow.'
                    : 'DSH Workflow OFF — normal chat, and the tool refuses here until the switch is turned back on (the composer switch, or /workflow on).',
            };
        },
    };
}
/**
 * Lazy-mount the `/workflow` command wherever a `commands` service is composed.
 *
 * The mount mirrors plan-mode's: `ctx.inject(['commands'], ...)` only. The
 * capability check keeps the call a no-op on hosts whose plugin context lacks
 * the cordis registry mixin (test doubles of the plugin context); a real
 * cordis context always exposes `inject`, and its fiber waits for the
 * `commands` service — never forcing the command onto no-command surfaces.
 */
export function registerWorkflowCommand(ctx, logger, options = {}) {
    if (typeof ctx.inject !== 'function')
        return;
    ctx.inject(['commands'], (commandCtx) => {
        const commands = commandCtx.commands;
        commands.register(workflowCommand(logger, options));
    });
}
//# sourceMappingURL=command.js.map