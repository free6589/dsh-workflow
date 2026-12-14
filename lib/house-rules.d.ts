/**
 * House rules: the long-term prompt rule a session carries while its workflow switch is on.
 *
 * The operator's complaint (2026-11-29, requirement §9) is that the switch used to be
 * decoration: turning it on changed nothing the model could see, so a session still had to
 * name `dsh_workflow` out loud before multi-step work went through the plugin. The fix is
 * one fixed rule block the model reads on every request for as long as the switch is on.
 * Turning the switch off removes the rule; the tool is then used only when the user names it.
 *
 * **Why a prompt section and not `agent/pre-step`.** The first version of this module did
 * append the rule to the user-authored message the step entered with: the words stayed a
 * byte-identical prefix, but the message the loop committed — the one written to the session
 * file — carried nine extra lines, and the transcript showed the operator's own turn with
 * the plugin's rule glued to it. That contradicts the plugin's standing contract that a user
 * message reaches the model and the log exactly as the user wrote it, so the append was
 * wrong even though the intent (one durable rule, per session) was right. A
 * `ctx.systemPrompt.section` is the Host's own channel for exactly this: registered once at
 * load, but with `text` as a function it is evaluated at **every** assembly with that
 * assembly's agent, which is what lets it answer "on for this conversation, off for that
 * one" without writing a byte into the conversation. Nothing is appended to a message, the
 * batch is handed over as the very same decision object, and the archived session holds the
 * operator's words alone.
 *
 * **The rule itself is a router, not an enforcement.** Three self-checks decide whether a
 * request is workflow work (touch things / more than one step / needs acceptance), and the
 * named forbidden list keeps multi-step work on this plugin's one road instead of the
 * built-in team collaboration, the shared task board or a bare subagent. Nothing here can
 * stop a model that ignores the rule — the Host gives a plugin no tool-call veto — which is
 * why `src/external.ts` also watches the session afterwards and records a violation when a
 * foreign child works while the switch is on (see `PROGRESS_VIOLATION` in `src/records.ts`).
 *
 * **A child is not the user.** A delegated session's prompt is its parent's task text, and
 * the parent already runs under the rule; a child that carried it too would nest the rule
 * under the workflow that follows it. The section answers the empty string for every
 * delegated session, the same rule the narrow heartbeat listener and the forced-team route
 * apply.
 *
 * **Off is silence, and it is silence the model can see nothing of.** A session with no
 * toggle record, or with `enabled: false`, gets an empty section: the assembled prompt is
 * the prompt the deployment would have had without this feature, and a section that
 * renders to nothing is dropped before it reaches a request.
 *
 * @module dsh-workflow/house-rules
 */
import type { Session } from '@deepseek-ai/dsh-session';
import type { ResolvedConfig } from './types.js';
import type { NamingLanguage } from './naming.js';
/** Language of the rule block: one of the two languages this plugin ships copy for. */
export type HouseRuleLang = NamingLanguage;
/** Section name of the rule in the assembled system prompt. */
export declare const HOUSE_RULE_SECTION = "dsh-workflow:house-rules";
/**
 * The fixed rule block, Chinese.
 *
 * The three checks are the operator's own three questions, in the operator's order. The
 * routing sentence is deliberately asymmetric: a "yes" is a hard requirement, an "all no"
 * is a plain answer, and "unsure" goes to the workflow because a background run costs less
 * than a bypass. The forbidden line is a routing rule, not a blanket ban: it names what
 * must not replace acceptance, and the one thing that is downstream of the work rather
 * than a detour around it (a card the workflow exported, naming its run).
 * @param toolName - the live tool name (`config.toolName`), so a renamed tool stays named.
 * @returns the block, as one multi-line string.
 */
export declare function houseRuleTextZh(toolName: string): string;
/** The same rule block, English, with the same three checks in the same order. */
export declare function houseRuleTextEn(toolName: string): string;
/** The rule block for one language. */
export declare function houseRuleText(toolName: string, lang: HouseRuleLang): string;
/**
 * Whether this session carries the house rules.
 *
 * Only the session's **own** toggle record counts — not the deployment default. The
 * composer switch and `/workflow status` already report a session with no record as "not set
 * yet", and the house rules must agree with the switch the user is looking at: a default
 * that says "on" must not silently attach a rule the pill denies. An unreadable session
 * answers false rather than guessing, because injecting a rule into a conversation that
 * never opted in is the mistake this section cannot undo.
 * @param session - the session whose toggle is read.
 * @returns true only for an explicit per-session `enabled: true`.
 */
export declare function houseRulesOn(session: Session | undefined): boolean;
/**
 * The rule text one assembly should carry, or the empty string for "nothing".
 *
 * Pure on purpose: every input is a parameter, so the policy ("whose session, which
 * switch, what does the model read") can be pinned without registering a prompt at all.
 * A session that is a delegated child answers `''` even when its toggle happens to say
 * on, and an unreadable session answers `''` rather than guessing — the caller logs that
 * case, because a silent empty rule is a switch that looks on and does nothing.
 * @param session - the session this assembly belongs to.
 * @param toolName - the live tool name to name in the rule.
 * @param lang - language of the block.
 * @returns the rule block, or `''` when this session carries no rule.
 */
export declare function houseRuleSectionText(session: Session | undefined, toolName: string, lang: HouseRuleLang): string;
/** Dependencies of the section registration. */
export interface HouseRuleInput {
    /**
     * Host context; `systemPrompt` is used, plus `get` for the deployment language.
     * Typed structurally for the same reason the forced-team listener does it: cordis's
     * `on` and service accessors are generic overloads over the host's own event map, and
     * the runtime check below is what actually guards them.
     */
    ctx: {
        systemPrompt?: unknown;
        get?: unknown;
    };
    logger: {
        warn(message: string): void;
    };
    /** Load-time configuration, and the fallback a broken live read degrades to. */
    config: ResolvedConfig;
    /** Live configuration reader; omitted means the load-time snapshot is final. */
    readConfig?: (() => ResolvedConfig) | undefined;
}
/**
 * Register the house-rule section for the life of the plugin.
 *
 * Always registered: the switch is per-session durable state that can change between
 * turns, so there is no load-time switch that could decide this once. The registration
 * itself is unconditional and cheap — a session whose switch is off renders the empty
 * string, which the prompt renderer drops, so "off attaches nothing" is still a fact
 * about the request rather than a promise.
 * @param input - context, logger and the configuration reader.
 * @returns the disposer cordis already owns.
 */
export declare function installHouseRules(input: HouseRuleInput): () => void;
//# sourceMappingURL=house-rules.d.ts.map