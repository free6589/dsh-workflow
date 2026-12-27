export interface ChildFailureFact {
    message: string;
    code?: string;
    status?: number;
}
export interface ChildSessionVerdict {
    stopReason?: string;
    failure?: ChildFailureFact;
}
export declare function failureFact(value: unknown): ChildFailureFact | undefined;
export declare function sessionVerdict(session: unknown, fromSeq?: number): ChildSessionVerdict | undefined;
export declare function sessionPosition(session: unknown): number | undefined;
//# sourceMappingURL=child-evidence.d.ts.map