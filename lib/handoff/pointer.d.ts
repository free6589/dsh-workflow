/**
 * One rule for "does this evidence lead back?" — shared by both handoffs.
 *
 * Two handoffs exist in this repository, and only one of them carries production
 * traffic:
 *
 * | side | entry | who writes it | who reads it |
 * | --- | --- | --- | --- |
 * | report | `src/report.ts` with the `handoff` option | the plugin's own report | a person, or another agent's context |
 * | desk | `dsh_close_block` → `src/supervisor/checks.ts` | the closing model, four lines | the next agent, and the judge |
 *
 * Both ask one question about the evidence row: does it name something the
 * reader can open, run again, or look up? That question is answered here and
 * nowhere else. `./contract.ts` validates one pointer per entry with
 * {@link judgeEvidenceText}; `src/supervisor/checks.ts` reads a whole evidence
 * line with {@link judgeEvidenceLine}. A second copy of the rules would drift,
 * and the two handoffs would then disagree about the same string.
 *
 * The judgement is structural: no filesystem, no model. It says what the text
 * is, not whether the artifact behind it still exists.
 */
import type { HandoffEvidencePointer } from './contract.js';
/** Maximum characters of one pointer text. */
export declare const POINTER_CHARS = 400;
/** What one evidence pointer aims at. */
export type HandoffPointerKind = 'path' | 'command' | 'checkpoint';
/**
 * Why a text is not a pointer, as a key into `HANDOFF_ERRORS` in `./contract.ts`.
 * A key rather than the message, so this module stays free of the copy and the
 * two sides cannot end up with two different explanations.
 */
export type HandoffPointerCode = 'EVIDENCE_EMPTY' | 'EVIDENCE_NOT_VERIFIABLE';
/**
 * The outcome of judging one pointer: the pointer, or the reason it is not one.
 *
 * `verifiable: false` is not a failure of the handoff. The desk downgrades and
 * annotates, the contract keeps the text and marks it `unverified`; nothing is
 * thrown away.
 */
export type HandoffPointerJudgement = {
    verifiable: true;
    pointer: HandoffEvidencePointer;
} | {
    verifiable: false;
    code: HandoffPointerCode;
};
/**
 * True when the path looks like a file reference rather than bare prose.
 * A verifiable pointer names a file: an absolute path, a `file://` URL, or a
 * relative path with a directory separator or file extension.
 */
export declare function looksLikeFilePath(path: string): boolean;
/**
 * True when the text is a command someone can run again.
 *
 * Structural, not a shell parse: the first word must be a program name or a
 * path (ASCII, no spaces), and the text must either have another word or a
 * shell operator. That is what separates `npm test` from `it works` and from a
 * bare run id, which is a checkout id and not a command.
 */
export declare function looksLikeCommand(text: string): boolean;
/**
 * True when the text is a checkpoint identifier: one ASCII token, no spaces, at
 * least three characters. A run id from `src/checkpoint/` is the shape this is
 * written for; a path to a checkpoint file is the `path` kind instead.
 */
export declare function looksLikeCheckpointId(text: string): boolean;
/**
 * Split the `path:12` / `path:12-30` / `path#L12` / `path#L12-L30` spellings
 * this repository already uses (`src/supervisor/checks.ts` documents the same
 * set) into the path and the first line number.
 */
export declare function splitInlineLine(text: string): {
    base: string;
    line?: number;
};
/**
 * Judge one evidence pointer.
 *
 * A command is tested first: `git show HEAD:src/a.ts` contains a path, and the
 * pointer it makes is the command, which can be run again.
 *
 * @param text - the pointer as written.
 * @returns the pointer, or the catalogue key of the reason it is not one.
 */
export declare function judgeEvidenceText(text: string): HandoffPointerJudgement;
/**
 * Judge one whole evidence line of the four-line handoff.
 *
 * The desk's evidence row is a sentence, not an array of pointers: it is written
 * as `证据：<what I claim>`, and a real pointer may sit inside it next to prose.
 * So the line is read three ways, in order, and the first answer wins:
 *
 * 1. the whole line as one pointer (a row that is nothing but a pointer);
 * 2. every piece between separators, and between spaces, as one pointer;
 * 3. otherwise it is prose, and the reader is told so.
 *
 * Step 2 accepts a `path` or a `command` from any piece, but a `checkpoint` only
 * when the piece looks like an id: a bare ASCII word is a checkpoint id by shape,
 * so `我跑过了 unit test` would otherwise pass on the word `test`.
 *
 * @param line - the evidence row as written, label included.
 * @returns the pointer it points at, or the catalogue key of why it points at nothing.
 */
export declare function judgeEvidenceLine(line: string): HandoffPointerJudgement;
//# sourceMappingURL=pointer.d.ts.map