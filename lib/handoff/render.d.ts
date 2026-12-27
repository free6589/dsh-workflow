import type { HandoffContract } from './contract.js';
export type HandoffLang = 'zh' | 'en';
export declare const HANDOFF_HEADINGS: Record<HandoffLang, [string, string, string, string]>;
export declare const UNVERIFIED_EVIDENCE_MARKER = "unverified evidence pointer:";
export declare function renderHandoff(contract: HandoffContract, lang?: HandoffLang): string;
export declare function renderHandoffSection(contract: HandoffContract, lang?: HandoffLang): string;
//# sourceMappingURL=render.d.ts.map