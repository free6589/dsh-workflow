/**
 * Handoff contract (交接契约): fixed four-line handoff for the next agent.
 *
 * The contract is exactly four rows:
 *
 * 1. 结论 / Conclusion — what was decided or achieved.
 * 2. 证据指针 / Evidence — pointers that lead back to something the next agent
 *    can open and look at: a file path (optionally with a line and/or a
 *    checksum), a command that can be run again, or a checkpoint id. Bare
 *    prose is never evidence.
 * 3. 未决问题 / Open questions — what is still unknown or disputed.
 * 4. 下一步 / Next steps — what the next agent should do.
 *
 * Two different things can go wrong, and they are not the same failure:
 *
 * - A missing row fails closed: {@link assertHandoffContract} throws a
 *   {@link HandoffContractError} that carries both languages, so the next agent
 *   is rejected with a reason instead of silently continuing on half a handoff.
 * - A weak evidence pointer degrades: the pointer is kept verbatim, marked
 *   `unverified`, and every renderer prints `unverified evidence pointer: …`.
 *   The next agent still gets the conclusion, the open questions and the next
 *   steps — and it is told, inside the same block, that the evidence does not
 *   hold up. Throwing instead would delete the three rows that did hold up at
 *   the exact moment they are worth the most.
 *
 * The judgement is structural only: this module never touches the filesystem.
 * The report travels — into a conversation, a carry-over digest, another
 * agent's context — so an existence check made here would be a claim about this
 * machine at this second: the reader cannot re-run it, and it goes stale the
 * moment an artifact is rebuilt. Saying plainly what was written is more useful
 * than pretending to verify it.
 */
/** What one evidence pointer aims at. */
export type HandoffEvidenceKind = 'path' | 'command' | 'checkpoint';
/**
 * Why a pointer is not evidence, in both languages. Carried by the pointer
 * itself, so the annotation can be rendered in either language later.
 */
export interface HandoffUnverifiedPointer {
    /** The pointer as the caller wrote it, in compact `key=value` form and bounded. */
    raw: string;
    /** What is wrong with it, bilingual. */
    reason: HandoffErrorText;
}
/**
 * One evidence pointer.
 *
 * Exactly one of `path` / `command` / `checkpoint` names the target; `checksum`
 * and `line` are optional check bits that narrow it. A pointer that fails the
 * structural check carries `unverified` instead of a target: it is kept, not
 * dropped, so the reader sees what was actually claimed.
 */
export interface HandoffEvidencePointer {
    /** Checkpoint file path or artifact file path (e.g. `checkpoints/run.json`, `src/report.ts`). */
    path?: string;
    /** A command the next agent can run again (e.g. `npm test`, `git show HEAD:src/a.ts`). */
    command?: string;
    /** A checkpoint identifier (e.g. a run id written by `src/checkpoint/`). */
    checkpoint?: string;
    /** Checksum of the referenced content (hex, 7-128 characters). */
    checksum?: string;
    /** 1-based line number inside the referenced file. */
    line?: number;
    /** Present only when the pointer could not be verified structurally. */
    unverified?: HandoffUnverifiedPointer;
}
/** The fixed four-line handoff contract. */
export interface HandoffContract {
    /** 结论 / Conclusion. */
    conclusion: string;
    /** 证据指针 / Evidence pointers (at least one; weak ones are marked, not dropped). */
    evidence: HandoffEvidencePointer[];
    /** 未决问题 / Open questions (at least one). */
    openQuestions: string[];
    /** 下一步 / Next steps (at least one). */
    nextSteps: string[];
}
/** Bilingual error text: Chinese first, English second. */
export interface HandoffErrorText {
    zh: string;
    en: string;
}
/** Bounds for handoff fields (same scale as the checkpoint text bounds). */
export declare const HANDOFF_LIMITS: {
    /** Maximum characters of the conclusion. */
    readonly conclusionChars: 4000;
    /** Maximum characters of one open question / next step. */
    readonly itemChars: 600;
    /** Maximum characters of one evidence path. */
    readonly pathChars: 400;
    /** Maximum characters of one evidence pointer (a path, a command, a checkpoint id, or a raw text). */
    readonly pointerChars: 400;
    /** Maximum evidence pointers in one contract. */
    readonly evidenceItems: 32;
    /** Maximum open questions in one contract. */
    readonly questionItems: 32;
    /** Maximum next steps in one contract. */
    readonly stepItems: 32;
};
/**
 * Bilingual error catalogue. Every validation failure maps to one entry here,
 * so the caller can show either language without re-deriving the message. The
 * `EVIDENCE_*` entries are also the reasons a pointer is marked unverified.
 */
export declare const HANDOFF_ERRORS: {
    readonly MISSING_CONCLUSION: {
        readonly zh: "交接契约缺少“结论”：结论不能为空，必须是一行非空文字。";
        readonly en: "Handoff contract is missing \"conclusion\": conclusion must be a non-empty string.";
    };
    readonly MISSING_EVIDENCE: {
        readonly zh: "交接契约缺少“证据指针”：至少需要一条可复验的证据指针。";
        readonly en: "Handoff contract is missing \"evidence\": at least one verifiable evidence pointer is required.";
    };
    readonly MISSING_OPEN_QUESTIONS: {
        readonly zh: "交接契约缺少“未决问题”：至少需要一条未决问题。";
        readonly en: "Handoff contract is missing \"open questions\": at least one open question is required.";
    };
    readonly MISSING_NEXT_STEPS: {
        readonly zh: "交接契约缺少“下一步”：至少需要一条下一步。";
        readonly en: "Handoff contract is missing \"next steps\": at least one next step is required.";
    };
    readonly EVIDENCE_NOT_VERIFIABLE: {
        readonly zh: "不是可指回的指针：既不是文件路径（可带行号）、可重跑的命令，也不是 checkpoint 标识；纯文字自述不算证据。";
        readonly en: "Not a pointer: not a file path (with an optional line), a re-runnable command, or a checkpoint id; bare prose is not evidence.";
    };
    readonly EVIDENCE_CHECKSUM_MALFORMED: {
        readonly zh: "checksum 不是 7-128 位十六进制，指不回被引用的内容。";
        readonly en: "checksum is not 7-128 hex characters, so it does not point at the referenced content.";
    };
    readonly EVIDENCE_LINE_MALFORMED: {
        readonly zh: "line 不是 ≥1 的整数行号，定位不到被引用的位置。";
        readonly en: "line is not an integer line number >= 1, so it locates nothing.";
    };
    readonly EVIDENCE_MULTIPLE_TARGETS: {
        readonly zh: "一条证据只能指向一种目标（path / command / checkpoint），这里同时给了多个。";
        readonly en: "One pointer names exactly one target (path / command / checkpoint); this entry names more than one.";
    };
    readonly EVIDENCE_EMPTY: {
        readonly zh: "这条证据是空的：既没有路径、命令，也没有 checkpoint 标识。";
        readonly en: "This pointer is empty: it names no path, no command, and no checkpoint.";
    };
    readonly TOO_MANY_ITEMS: {
        readonly zh: "这一项超过条数上限：请合并或删减，不是补更多。";
        readonly en: "This field is over its item limit: merge or drop items, do not add more.";
    };
    readonly TOO_LONG_TEXT: {
        readonly zh: "这一项超过长度上限：请写短，不是补长。";
        readonly en: "This field is over its length limit: write it shorter, not longer.";
    };
};
/** Why a handoff operation failed. `field` drives test and caller branching. */
export declare class HandoffContractError extends Error {
    readonly field: string;
    readonly zh: string;
    readonly en: string;
    constructor(field: string, text: HandoffErrorText, detail?: string);
}
/**
 * Validate an unknown value as a handoff contract.
 *
 * A missing row fails closed. A weak evidence pointer does not: it is kept and
 * marked `unverified`, because the block is what the next agent reads.
 */
export declare function assertHandoffContract(value: unknown): HandoffContract;
/** True when the value already satisfies the contract's shape; never throws. */
export declare function isHandoffContract(value: unknown): value is HandoffContract;
/** The pointers that failed the structural check, in order. Empty when every pointer holds up. */
export declare function handoffUnverifiedPointers(contract: HandoffContract): HandoffEvidencePointer[];
//# sourceMappingURL=contract.d.ts.map