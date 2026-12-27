import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ConnectionTrustFence } from './connection-trust.js';
import type { LoopService, LoopSnapshot } from './loop.js';
import type { WorkflowLogger } from './run.js';
export interface LoopWebServer {
    register(route: {
        readonly kind: 'exact';
        readonly path: string;
        readonly handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>;
    }): unknown;
}
export type LoopConnection = ConnectionTrustFence;
export interface LoopHostContext {
    readonly tools?: {
        register(tool: unknown): unknown;
    };
    readonly webServer?: LoopWebServer;
    readonly connection?: LoopConnection;
    readonly get?: ((name: string) => unknown) | undefined;
    readonly inject?: unknown;
    readonly on?: (event: string, listener: (request: {
        readonly sessionId?: unknown;
        readonly sessionIds?: unknown;
    }) => unknown) => unknown;
    readonly effect?: (installer: () => undefined | (() => unknown)) => unknown;
}
export interface InstallLoopOptions {
    readonly ctx: LoopHostContext;
    readonly loop: LoopService;
    readonly logger: WorkflowLogger;
    readonly iterate?: LoopService;
}
export declare function installLoop(options: InstallLoopOptions): void;
export declare function createLoopTool(loop: LoopService): import("@deepseek-ai/dsh-tools").ToolDefinition;
export interface LoopToolResult {
    readonly ok: boolean;
    readonly action?: string;
    readonly loop?: LoopSnapshot;
}
export declare function handleLoopRoute(loop: LoopService, connection: LoopConnection | undefined, req: IncomingMessage, res: ServerResponse, dispatch?: typeof dispatchLoopAction): Promise<void>;
declare function dispatchLoopAction(loop: LoopService, action: unknown, sessionId: unknown, body: Record<string, unknown>): Promise<LoopSnapshot>;
export declare function dispatchIterateAction(loop: LoopService, action: unknown, sessionId: unknown): Promise<LoopSnapshot>;
export {};
//# sourceMappingURL=loop-surface.d.ts.map