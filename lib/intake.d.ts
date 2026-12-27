export declare const INTAKE_LIMITS: {
    readonly promptChars: 32000;
    readonly commandPromptChars: 200;
};
export type IntakeRefusalCode = 'command-prompt';
export interface IntakeRefusal {
    code: IntakeRefusalCode;
    chars: number;
    limit?: number;
    text: string;
}
export interface PromptSection {
    heading: string;
    body: string;
}
export declare function refuseDiscardedCommandPrompt(arg: string): IntakeRefusal;
export declare function isPromptShapedArgument(arg: string): boolean;
export declare function assembleTaskPrompt(sections: readonly PromptSection[], limit?: 32000): {
    text: string;
    chars: number;
    fits: boolean;
    parts: number;
};
//# sourceMappingURL=intake.d.ts.map