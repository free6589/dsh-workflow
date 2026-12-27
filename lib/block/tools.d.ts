import type { Context } from '@deepseek-ai/cordis';
import type { ActiveState } from '../run.js';
import type { ResolvedConfig } from '../types.js';
export declare const BLOCK_TOOL_NAMES: {
    readonly open: "dsh_open_block";
    readonly accept: "dsh_accept_block";
    readonly close: "dsh_close_block";
    readonly status: "dsh_block_status";
    readonly steer: "dsh_steer";
    readonly stop: "dsh_stop";
};
export declare class BlockToolError extends Error {
    readonly code: string;
    constructor(code: string, detail: string);
}
export interface BlockToolDeps {
    ctx: Context;
    logger: {
        warn(message: string): void;
        info?(message: string): void;
    };
    readConfig: () => ResolvedConfig;
    state?: ActiveState;
    now?: () => number;
}
export declare function registerBlockTools(deps: BlockToolDeps): void;
//# sourceMappingURL=tools.d.ts.map