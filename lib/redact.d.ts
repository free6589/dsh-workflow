export interface RedactionRule {
    name: string;
    pattern: RegExp;
    replacement: string;
}
export declare const REDACTION_RULES: readonly RedactionRule[];
export declare function redactSecrets(input: string): string;
export declare function redactError(error: unknown): string;
export declare function redactDeep<T>(value: T): T;
//# sourceMappingURL=redact.d.ts.map