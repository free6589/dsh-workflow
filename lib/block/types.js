export const BLOCK_LEDGER_VERSION = 1;
export const BLOCK_INTAKE_LIMITS = {
    blocksPerPreview: 3,
    previewTtlMs: 600_000,
    previewsTotal: 256,
    previewsPerSession: 20,
    versionsPerBlock: 20,
    titleChars: 120,
    objectiveChars: 2_000,
    deliverableChars: 2_000,
    criteriaPerBlock: 8,
    criterionChars: 300,
    writesPathsPerBlock: 16,
    pathChars: 300,
    quoteChars: 2_000,
    ownerChars: 80,
};
export class BlockIntakeError extends Error {
    code;
    constructor(code, message) {
        super(message);
        this.name = 'BlockIntakeError';
        this.code = code;
    }
}
//# sourceMappingURL=types.js.map