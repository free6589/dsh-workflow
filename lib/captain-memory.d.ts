import { type ArchiveOptions } from './memory/archive.js';
export declare const CAPTAIN_PROFILE_FILE = "profile.md";
export declare const CAPTAIN_EXPERIENCE_FILE = "experience.md";
export declare const CAPTAIN_MEMORY_LIMITS: {
    readonly profileChars: 1200;
    readonly experienceChars: 1200;
    readonly progressChars: 1200;
    readonly entryChars: 400;
    readonly readBytes: number;
    readonly progressEntries: 5;
    readonly briefChars: 2400;
    readonly profileWriteChars: 400;
};
export interface CaptainMemory {
    profile: string;
    experience: string;
    progress: string;
}
export interface CaptainExperienceInput {
    runId: string;
    status?: string;
    objective?: string;
    summary: string;
    evidence?: readonly string[];
    now?: () => number;
}
export declare function captainMemoryFiles(options?: ArchiveOptions): {
    dir: string;
    profile: string;
    experience: string;
};
export declare function readCaptainMemory(options?: ArchiveOptions): CaptainMemory;
export declare function captainBrief(memory: CaptainMemory): string;
export declare function rememberCaptainProfile(text: string, options?: ArchiveOptions): boolean;
export declare function appendCaptainExperience(input: CaptainExperienceInput, options?: ArchiveOptions): boolean;
//# sourceMappingURL=captain-memory.d.ts.map