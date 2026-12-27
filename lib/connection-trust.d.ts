export interface ConnectionAdmission {
    readonly rejection?: number | undefined;
    readonly peer?: unknown;
}
export interface ConnectionTrustFence {
    requestRejection?(request: unknown): number | undefined;
    admit?(request: unknown): ConnectionAdmission | undefined;
}
export declare function trustFenceRejection(connection: ConnectionTrustFence | undefined, request: unknown): number | undefined;
export declare function resolveConnection<Service>(context: {
    readonly get?: ((name: string) => unknown) | undefined;
    readonly connection?: Service | undefined;
}): Service | undefined;
//# sourceMappingURL=connection-trust.d.ts.map