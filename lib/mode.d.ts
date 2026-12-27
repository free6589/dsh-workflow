import type { Session } from '@deepseek-ai/dsh-session';
export declare const MODE_RECORD = "plugin:dsh-workflow/mode";
export interface ModeRecord {
    v: 1;
    enabled: boolean;
    turn: number;
    setBy: string;
    workflowMode?: 'full' | 'triage';
}
declare module '@deepseek-ai/dsh-session/types' {
    interface PluginRecordMap {
        'plugin:dsh-workflow/mode': ModeRecord;
    }
}
export declare function isModeRecord(value: unknown): value is ModeRecord;
export declare function readModeRecord(session: Session | undefined): ModeRecord | undefined;
export interface SetModeResult {
    ok: boolean;
    reason?: string;
}
export declare function setMode(session: Session | undefined, record: ModeRecord, logger?: {
    warn?(message: string): void;
}): SetModeResult;
//# sourceMappingURL=mode.d.ts.map