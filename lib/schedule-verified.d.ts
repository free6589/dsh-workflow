/**
 * Verified work for scheduler-triggered turns: one fixed instruction on a Schedule
 * delivery, and nothing else.
 *
 * **Why this module exists.** The plugin's repeat-run surfaces (`src/loop.ts`) already
 * ride the Host Schedule, but a delivery is only ever a message: DSH hands it to the
 * session as `source.kind === 'schedule'` and the session runs one ordinary turn.
 * Whether that turn produced a *verified* answer was left to the model, and the prompt
 * this repository ships asks for none — the loop's own default says "continue this
 * session's unfinished work" (`src/loop.ts:437-444`). So "every morning, check these five
 * things and tell me what broke" ran as chat, and `docs/COMPARISON-AGENT-TEAMS.md:288-292`
 * recorded the gap as an open feature rather than a guarantee.
 *
 * **What the entry actually is, measured.** There is no plugin-side door a delivery goes
 * through. `agent/pre-step` is the only admission point the Host gives a plugin
 * (`src/force-team.ts:5-10`), and what it receives is the batch of messages the turn is
 * about to run with. The workflow path is entered by a *tool call*, not by a delivery:
 * the two places that call `state.background.admit` + `runWorkflow` are the workflow tool
 * (`src/index.ts:510-535`) and the board-run tool (`src/index.ts:914-928`). A delivery
 * reaches neither on its own, so a listener cannot put it on the verified path — it can
 * only make the delivery ask to be taken there.
 *
 * **Why an instruction and not a run of this module's own.** A listener that started its
 * own run would leave the delivery's turn running next to it: two runs, two quotas, one
 * question. Refusing the turn instead has a measured failure mode in this repository
 * (D-169, `src/force-team.ts:22-31`: a turn that ends with no answer at all), and a
 * scheduled beat whose answer is "nothing" is worse than the unverified answer it
 * replaced. So this is a lever, not a gate: a model that ignores the instruction answers
 * the turn normally, exactly as before this module existed.
 *
 * **Off is inert, and off is the default.** No listener is registered when the switch is
 * off, so the chain such a profile carries is the pre-feature chain. On is opt-in because
 * it changes what a beat costs: a delivery told to run a verified workflow spends several
 * child calls where it used to spend one (`src/config.ts`, `DEFAULT_SCHEDULE_VERIFIED_WORK`).
 *
 * **No Schedule, no delivery.** When the composition has no Schedule service, nothing on
 * this Host can produce a `source.kind === 'schedule'` message; a message that claims to
 * be one is then forged, so the instruction is not appended. The probe is optional and
 * only ever a guard — it never decides whether the ordinary path works.
 */
import type { Session } from '@deepseek-ai/dsh-session';
import type { UserMessage } from '@deepseek-ai/dsh-llm';
import type { ForceTeamLang } from './force-team.js';
import type { ResolvedConfig } from './types.js';
/** Payload shape of one `agent/pre-step` dispatch (only the fields read here). */
export interface ScheduleVerifiedPayload {
    agent?: {
        session?: Session;
    } | undefined;
    messages?: UserMessage[] | undefined;
}
/** The message shape this module reads; everything else is opaque. */
interface MessageLike {
    content?: unknown;
    source?: unknown;
}
/**
 * The one instruction block, in the delivery's own language.
 * @param lang - language of the delivery text.
 * @param toolName - the configured model-facing tool name.
 * @returns the text of the block.
 */
export declare function scheduleVerifiedInstruction(lang: ForceTeamLang, toolName: string): string;
/**
 * True when this message was delivered by the Host scheduler.
 *
 * The source kind is the whole test, and it is the Host's own field: a `reminder_prompt`
 * row carries `{ kind: 'schedule' }`, which is why the narrow heartbeat listener reads the
 * same field before it looks for a marker (`src/heartbeat-listen.ts:160-165`). Text is not
 * consulted here, so a delivery this plugin did not write is treated the same as one it
 * did.
 * @param message - one message of the claimed batch; null and undefined are tolerated.
 * @returns true only for a scheduler delivery.
 */
export declare function isScheduleDelivery(message: MessageLike | null | undefined): boolean;
/**
 * The delivery the step should enter with: the same message, plus one trailing block.
 *
 * Identity is preserved — `id`, `role`, `source` and every existing block — because the
 * loop commits this message instead of the one it claimed; a substituted message would
 * rewrite the transcript row the scheduler delivered.
 * @param message - the claimed delivery.
 * @param lang - language of the instruction.
 * @param toolName - the configured model-facing tool name.
 * @returns the message the step should enter with.
 */
export declare function withScheduleVerifiedInstruction(message: UserMessage, lang: ForceTeamLang, toolName: string): UserMessage;
/** Dependencies of the listener. */
export interface ScheduleVerifiedInput {
    /**
     * Host context; only `on` is used.
     *
     * Typed as `unknown` on purpose, exactly like the two listeners beside this one:
     * cordis's `on` is a generic overload over its own event map, so a structural parameter
     * type cannot name it without importing the whole event table.
     */
    ctx: {
        on?: unknown;
    };
    logger: {
        warn(message: string): void;
    };
    /** `true` registers the listener; anything else registers nothing at all. */
    enabled: boolean;
    /** Load-time configuration, and the fallback a broken live read degrades to. */
    config: ResolvedConfig;
    /** Live configuration reader; omitted means the load-time snapshot is final. */
    readConfig?: (() => ResolvedConfig) | undefined;
    /**
     * Whether this Host composes the Schedule service at all.
     *
     * Omitted means "do not ask". `src/index.ts` passes the real probe, so a profile with
     * no Schedule cannot be talked into an instruction by a forged source kind.
     */
    scheduleAvailable?: (() => boolean) | undefined;
}
/**
 * Install the scheduler-verified-work listener.
 *
 * @param input - context, logger, the switch, the configuration reader and the probe.
 * @returns The disposer cordis already owns; a no-op when the switch is off.
 */
export declare function installScheduleVerified(input: ScheduleVerifiedInput): () => void;
export {};
//# sourceMappingURL=schedule-verified.d.ts.map