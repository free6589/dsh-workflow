export declare const WAVE_LIMIT = 8;
export type SingleWaveCause = 'single-task' | 'dependency-chain' | 'write-overlap' | 'planned';
export interface WaveReasonTask {
    readonly writesPaths: string[] | null;
    readonly dependsOn?: readonly string[];
}
export declare function singleWaveCause(tasks: readonly WaveReasonTask[], waveCount: number | undefined): SingleWaveCause | undefined;
export declare function singleWaveReason(cause: SingleWaveCause, language?: 'zh' | 'en'): string;
export declare function planWaveReason(tasks: readonly WaveReasonTask[], waveCount: number | undefined, language?: 'zh' | 'en', source?: 'planner' | 'caller' | 'fallback' | 'unavailable'): string | undefined;
//# sourceMappingURL=waves.d.ts.map