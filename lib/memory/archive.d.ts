export type ArchiveKind = 'round' | 'agent' | 'note';
export declare const ARCHIVE_LIMITS: {
    readonly objectiveChars: 300;
    readonly summaryChars: 4000;
    readonly evidenceChars: 400;
    readonly evidenceItems: 8;
    readonly idChars: 200;
    readonly readLimit: 50;
    readonly scanBytes: number;
};
export interface ArchiveEntry {
    v: 1;
    id: string;
    kind: ArchiveKind;
    at: string;
    atMs: number;
    sessionId?: string;
    runId?: string;
    turn?: number;
    seq?: number;
    phase?: string;
    label?: string;
    status?: string;
    objective?: string;
    summary: string;
    evidence?: string[];
    supersedes?: string;
    supersededBy?: string;
}
export type ArchiveEntryInput = ArchiveEntry;
export interface ArchiveOptions {
    dir?: string;
    logger?: {
        warn(message: string): void;
    };
    now?: () => number;
}
export interface ArchiveAppendResult {
    written: boolean;
    id: string;
    reason?: 'duplicate' | 'invalid' | 'write-failed';
    detail?: string;
    path?: string;
}
export declare function archiveDir(options?: ArchiveOptions): string;
export declare function archiveFile(options?: ArchiveOptions): string;
export declare function sanitizeEntry(input: ArchiveEntry): ArchiveEntry | undefined;
export declare function appendSupersedeEntry(input: {
    supersedes: string;
    supersededBy: string;
    sessionId?: string;
    reason?: string;
    objective?: string;
}, options?: ArchiveOptions): ArchiveAppendResult;
export interface Supersession {
    by: string;
    at: string;
}
export declare function supersessionMap(entries: readonly ArchiveEntry[]): Map<string, Supersession>;
export declare function archivedIds(options?: ArchiveOptions): Set<string>;
export declare function appendArchiveEntry(input: ArchiveEntry, options?: ArchiveOptions): ArchiveAppendResult;
export interface ArchiveReadOptions extends ArchiveOptions {
    limit?: number;
    kinds?: readonly ArchiveKind[];
    sinceMs?: number;
}
export declare function readArchive(options?: ArchiveReadOptions): ArchiveEntry[];
export declare function formatArchiveEntry(entry: ArchiveEntry): string;
export declare function recentArchiveDigest(options?: ArchiveReadOptions): string;
//# sourceMappingURL=archive.d.ts.map