/**
 * Synchronize the active WebUI locale with the Host's workflow title-language reader.
 * Browser-derived locale is not necessarily stored in locale.preference, so the
 * authenticated route carries the active zh/en choice in memory without persisting it.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ConnectionTrustFence } from './connection-trust.js';
export declare const TITLE_LANGUAGE_ROUTE_PATH = "/dsh-workflow/title-language";
interface WebServer {
    register(route: {
        readonly kind: 'exact';
        readonly path: string;
        readonly handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>;
    }): unknown;
}
interface HostContext {
    readonly webServer?: WebServer | undefined;
    readonly connection?: ConnectionTrustFence | undefined;
    readonly get?: ((name: string) => unknown) | undefined;
    readonly inject?: unknown;
    readonly effect?: (installer: () => undefined | (() => unknown)) => unknown;
}
export declare function installTitleLanguageRoute(ctx: HostContext): void;
export declare function handleTitleLanguageRoute(connection: ConnectionTrustFence | undefined, req: IncomingMessage, res: ServerResponse): Promise<void>;
export {};
//# sourceMappingURL=title-language-surface.d.ts.map