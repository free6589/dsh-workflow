import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ConnectionTrustFence } from './connection-trust.js';
import type { Session } from '@deepseek-ai/dsh-session';
import type { WorkflowLogger } from './run.js';
export declare const MODE_ROUTE_PATH = "/dsh-workflow/mode";
export declare const MODE_ROUTE_METHODS: readonly string[];
export type ModeErrorCode = 'mode/method' | 'mode/body' | 'mode/action' | 'mode/enabled' | 'mode/request' | 'mode/not-live' | 'mode/unavailable' | 'mode/config' | 'mode/write' | 'mode/internal';
export declare class ModeError extends Error {
    readonly code: ModeErrorCode;
    constructor(code: ModeErrorCode, message: string);
}
export interface ModeState {
    enabled: boolean;
    source: 'record' | 'default';
    setBy: string | null;
    turn: number | null;
    workflowMode: 'full' | 'triage' | null;
    fallback: boolean | null;
}
export interface ModeSessionStore {
    get(id: string): Session | undefined;
}
export interface ModeRouteDeps {
    readonly sessions?: ModeSessionStore | undefined;
    readonly resolveSessions?: (() => ModeSessionStore | undefined) | undefined;
    readonly fallback: () => boolean;
    readonly connection?: ModeConnection | undefined;
    readonly logger?: WorkflowLogger | undefined;
}
export declare function modeState(deps: Pick<ModeRouteDeps, 'fallback'>, session: Session): ModeState;
export declare function applyMode(deps: Pick<ModeRouteDeps, 'fallback' | 'logger'>, session: Session, enabled: boolean): ModeState;
export interface ModeWebServer {
    register(route: {
        readonly kind: 'exact';
        readonly path: string;
        readonly handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>;
    }): unknown;
}
export type ModeConnection = ConnectionTrustFence;
export interface ModeHostContext {
    readonly webServer?: ModeWebServer | undefined;
    readonly connection?: ModeConnection | undefined;
    readonly sessions?: ModeSessionStore | undefined;
    readonly get?: ((name: string) => unknown) | undefined;
    readonly inject?: unknown;
    readonly effect?: (installer: () => undefined | (() => unknown)) => unknown;
}
export interface InstallModeRouteOptions {
    readonly ctx: ModeHostContext;
    readonly fallback: () => boolean;
    readonly logger?: WorkflowLogger | undefined;
}
export declare function installModeRoute(options: InstallModeRouteOptions): void;
export declare function handleModeRoute(deps: ModeRouteDeps, req: IncomingMessage, res: ServerResponse): Promise<void>;
//# sourceMappingURL=mode-surface.d.ts.map