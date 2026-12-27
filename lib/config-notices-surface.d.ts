import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ConnectionTrustFence } from './connection-trust.js';
import type { WorkflowLogger } from './run.js';
export declare const CONFIG_NOTICES_ROUTE_PATH = "/dsh-workflow/config-notices";
export declare const CONFIG_NOTICES_ROUTE_METHODS: readonly string[];
export interface ConfigNotice {
    readonly key: string;
    readonly message: string;
}
export interface ConfigNoticesWebServer {
    register(route: {
        readonly kind: 'exact';
        readonly path: string;
        readonly handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>;
    }): unknown;
}
export type ConfigNoticesConnection = ConnectionTrustFence;
export interface ConfigNoticesHostContext {
    readonly webServer?: ConfigNoticesWebServer | undefined;
    readonly connection?: ConfigNoticesConnection | undefined;
    readonly get?: ((name: string) => unknown) | undefined;
    readonly inject?: unknown;
    readonly effect?: (installer: () => undefined | (() => unknown)) => unknown;
}
export interface ConfigNoticesRouteDeps {
    readonly leftovers: () => readonly string[];
    readonly connection?: ConfigNoticesConnection | undefined;
    readonly logger?: WorkflowLogger | undefined;
}
export declare function configNoticesBody(keys: readonly string[]): {
    ok: true;
    notices: ConfigNotice[];
};
export declare function handleConfigNoticesRoute(deps: ConfigNoticesRouteDeps, req: IncomingMessage, res: ServerResponse): void;
export declare function installConfigNoticesRoute(options: {
    readonly ctx: ConfigNoticesHostContext;
    readonly leftovers: () => readonly string[];
    readonly logger?: WorkflowLogger | undefined;
}): void;
//# sourceMappingURL=config-notices-surface.d.ts.map