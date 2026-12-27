import type { Context } from '@deepseek-ai/cordis';
import type { ResolvedConfig } from './types.js';
export interface SettingsFormsLike {
    configure?: (presentation: {
        auto?: boolean;
    }) => unknown;
    describe?: (options?: {
        redactSecrets?: boolean;
    }) => SettingsDescriptorLike[];
}
export interface SettingsDescriptorLike {
    ns: string;
    value?: unknown;
    autoGenerate?: boolean;
    revision?: number;
    applies?: string;
    schema?: unknown;
}
export interface ConfigurableProviderLike {
    provider: string;
    settingsNs: string;
    settingsPath?: readonly string[];
}
export interface LlmRuntimeLike {
    listProviders?: () => {
        id: string;
        name?: string;
    }[];
    listConfigurableProviders?: () => ConfigurableProviderLike[];
}
export interface RouteValidation {
    errors: string[];
    notes: string[];
}
export declare function declareSettingsSurface(ctx: Context): 'declared' | 'absent' | 'unsupported';
export declare function validateRoutes(ctx: Context, config: ResolvedConfig): RouteValidation;
export interface SettingsSelfView {
    ns?: string;
    autoGenerate?: boolean;
    applies?: string;
    fields: string[];
    schemaMatches: boolean;
    matchedBy?: 'id' | 'uid' | 'value';
}
export declare function describeSelf(ctx: Context, entryIds?: readonly string[]): SettingsSelfView | undefined;
export interface SurfaceReport {
    text: string;
    level: 'info' | 'warn';
}
export declare function describeSurface(ctx: Context, entryIds?: readonly string[]): SurfaceReport;
//# sourceMappingURL=settings.d.ts.map