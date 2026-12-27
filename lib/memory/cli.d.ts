export interface ArchiveCliIo {
    out(line: string): void;
    err(line: string): void;
}
export declare function runArchiveCli(argv: readonly string[], io?: ArchiveCliIo): number;
//# sourceMappingURL=cli.d.ts.map