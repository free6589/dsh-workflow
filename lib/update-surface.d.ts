import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ConnectionTrustFence } from './connection-trust.js';
import type { WorkflowLogger } from './run.js';
export declare const UPDATE_ROUTE_PATH = "/dsh-workflow/update";
export declare const UPDATE_ROUTE_METHODS: readonly string[];
export declare const UPDATE_REPO = "free6589/dsh-workflow";
export declare const UPDATE_BUNDLE_NAME = "dsh-workflow";
export declare const RELEASE_TAG_PATTERN: RegExp;
export declare const RELEASE_CACHE_TTL_MS = 60000;
export declare const UPDATE_CACHE_ENV = "DSH_WORKFLOW_UPDATE_CACHE";
export type UpdateErrorCode = 'update/method' | 'update/body' | 'update/action' | 'update/spec' | 'update/tag' | 'update/unknown-tag' | 'update/not-newer' | 'update/current' | 'update/discover' | 'update/unavailable' | 'update/install' | 'update/readback' | 'update/internal';
export declare class UpdateError extends Error {
    readonly code: UpdateErrorCode;
    readonly command: string | undefined;
    constructor(code: UpdateErrorCode, message: string, command?: string);
}
export interface UpdateBundleRow {
    readonly name?: unknown;
    readonly version?: unknown;
    readonly source?: unknown;
}
export interface UpdateInstallOptions {
    readonly saveExact?: boolean;
    readonly expected?: {
        readonly name: string;
        readonly version: string;
    };
}
export interface UpdatePluginManager {
    listBundles(): Promise<readonly UpdateBundleRow[]>;
    installBundle(spec: string, options?: UpdateInstallOptions): Promise<unknown>;
}
export type UpdateConnection = ConnectionTrustFence;
export interface UpdateWebServer {
    register(route: {
        readonly kind: 'exact';
        readonly path: string;
        readonly handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>;
    }): unknown;
}
export interface UpdateHostContext {
    readonly webServer?: UpdateWebServer | undefined;
    readonly connection?: UpdateConnection | undefined;
    readonly pluginManager?: unknown;
    readonly get?: ((name: string) => unknown) | undefined;
    readonly inject?: unknown;
    readonly effect?: (installer: () => undefined | (() => unknown)) => unknown;
}
export interface InstallUpdateRouteOptions {
    readonly ctx: UpdateHostContext;
    readonly discover?: (() => Promise<readonly string[] | undefined>) | undefined;
    readonly releaseCache?: ReleaseTagCache | undefined;
    readonly logger?: WorkflowLogger | undefined;
}
export interface ReleaseTagCache {
    get(): readonly string[] | undefined;
    set(tags: readonly string[] | undefined): void;
}
export declare function releaseTagCache(options: {
    read: () => Promise<readonly string[] | undefined>;
    ttlMs?: number;
    now?: () => number;
    envValue?: string;
}): ReleaseTagCache & {
    read(): Promise<readonly string[] | undefined>;
};
export declare function cacheDisabled(value: string | undefined): boolean;
export interface UpdateRouteDeps {
    readonly pluginManager?: UpdatePluginManager | undefined;
    readonly resolvePluginManager?: (() => UpdatePluginManager | undefined) | undefined;
    readonly discover?: (() => Promise<readonly string[] | undefined>) | undefined;
    readonly updateCache?: ReleaseTagCache | undefined;
    readonly connection?: UpdateConnection | undefined;
    readonly logger?: WorkflowLogger | undefined;
}
export type UpdateReason = 'update/unavailable' | 'update/latest' | 'update/discover' | 'update/current';
export interface UpdateStatus {
    current: string | null;
    latest: string | null;
    latestSource: 'remote' | 'none';
    canInstall: boolean;
    reason?: UpdateReason;
    command: string;
}
export declare function releaseSpec(version: string): string;
export declare function discoverReleaseTags(): Promise<readonly string[] | undefined>;
export declare function installUpdateRoute(options: InstallUpdateRouteOptions): void;
export declare function handleUpdateRoute(deps: UpdateRouteDeps, req: IncomingMessage, res: ServerResponse): Promise<void>;
//# sourceMappingURL=update-surface.d.ts.map