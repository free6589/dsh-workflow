export type HandoffEvidenceKind = 'path' | 'command' | 'checkpoint';
export interface HandoffUnverifiedPointer {
    raw: string;
    reason: HandoffErrorText;
}
export interface HandoffEvidencePointer {
    path?: string;
    command?: string;
    checkpoint?: string;
    checksum?: string;
    line?: number;
    unverified?: HandoffUnverifiedPointer;
}
export interface HandoffContract {
    conclusion: string;
    evidence: HandoffEvidencePointer[];
    openQuestions: string[];
    nextSteps: string[];
}
export interface HandoffErrorText {
    zh: string;
    en: string;
}
export declare const HANDOFF_LIMITS: {
    readonly conclusionChars: 4000;
    readonly itemChars: 600;
    readonly pathChars: 400;
    readonly pointerChars: 400;
    readonly evidenceItems: 32;
    readonly questionItems: 32;
    readonly stepItems: 32;
};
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
export declare class HandoffContractError extends Error {
    readonly field: string;
    readonly zh: string;
    readonly en: string;
    constructor(field: string, text: HandoffErrorText, detail?: string);
}
export declare function assertHandoffContract(value: unknown): HandoffContract;
export declare function isHandoffContract(value: unknown): value is HandoffContract;
export declare function handoffUnverifiedPointers(contract: HandoffContract): HandoffEvidencePointer[];
//# sourceMappingURL=contract.d.ts.map