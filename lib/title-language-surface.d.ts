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