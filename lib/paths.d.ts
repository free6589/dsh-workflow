export declare const WRITE_PATH_LIMITS: {
    readonly items: 16;
    readonly chars: 300;
    readonly total: 64;
};
export declare function normalizeWritePath(raw: string): string | undefined;
export declare function pathsOverlap(left: string, right: string): boolean;
export declare function normalizeWritesPaths(raw: unknown): string[] | undefined;
export declare function tasksConflict(left: readonly string[] | undefined, right: readonly string[] | undefined): boolean;
export declare function hasDeclaredPaths(declarations: readonly (readonly string[] | undefined)[]): boolean;
//# sourceMappingURL=paths.d.ts.map