/**
 * Where the block-intake ledger lives.
 *
 * Same three-step rule as the task board (`src/taskboard/paths.ts`), the
 * checkpoint recorder and the memory archive — one rule, three callers, so a
 * test that redirects one of them never has to learn a second convention:
 *
 * 1. an explicit `dir` from the caller;
 * 2. `DSH_WORKFLOW_BLOCK_LEDGER_DIR`, so tests and e2e lanes can redirect the
 *    ledger without a configuration key and without touching a real `$DSH_HOME`;
 * 3. `$DSH_HOME` (else `~/.dsh`) + `taskboards/dsh-workflow` — the *same*
 *    directory as `store.jsonl`, because the ledger and the board describe the
 *    same work and an operator should find both in one place.
 *
 * Inside that directory the intake ledger is three files, each one JSON object per
 * line: `blocks.jsonl` (one line per version of an intake row) and `verdicts.jsonl`
 * (one line per supervisor verdict) — the two paths this module resolves — plus
 * `heartbeats.jsonl` (one line per observed heartbeat delivery), which is named,
 * resolved and read by `./brakes.ts` because the observer owns it. That third file
 * is absent from this module on purpose, not by oversight: the two paths here are
 * written by `./store.ts`, and the observer deliberately writes no row into either.
 * No line of any of the three is ever edited or removed — see `./store.ts` and
 * `./brakes.ts`.
 *
 * The directory holds one more file, and it is not this ledger's:
 * `heartbeats-listen.jsonl`, named, resolved and read by the narrow heartbeat
 * listener (`src/heartbeat-listen.ts`), which records what a beat did. This module
 * never resolves it, so "the intake ledger is three files" and "the directory holds
 * four" are both true, and neither is a miscount.
 */
/** Environment override for the ledger directory (tests, e2e, alternate profiles). */
export declare const BLOCK_LEDGER_DIR_ENV: "DSH_WORKFLOW_BLOCK_LEDGER_DIR";
/** File name of the intake rows, one version per line. */
export declare const BLOCKS_FILE: "blocks.jsonl";
/** File name of the supervisor verdicts, one verdict per line. */
export declare const VERDICTS_FILE: "verdicts.jsonl";
/** Caller-supplied location; an explicit `dir` wins over everything else. */
export interface BlockLedgerOptions {
    dir?: string | undefined;
}
/**
 * Resolve the ledger directory.
 * @param options - caller options; `dir` wins over the environment.
 * @returns The directory (not created until the first write).
 */
export declare function blockLedgerDir(options?: BlockLedgerOptions): string;
/** Path of the intake rows: `<ledgerDir>/blocks.jsonl`. */
export declare function blocksFile(options?: BlockLedgerOptions): string;
/** Path of the supervisor verdicts: `<ledgerDir>/verdicts.jsonl`. */
export declare function verdictsFile(options?: BlockLedgerOptions): string;
//# sourceMappingURL=paths.d.ts.map