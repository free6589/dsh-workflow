export declare const UPSTREAM_LIMITS: {
    readonly perTaskChars: 2000;
    readonly totalChars: 12000;
    readonly items: 4;
};
export interface UpstreamEvidenceSource {
    readonly id: string;
    readonly summary: string;
    readonly deliverables?: readonly {
        readonly description: string;
        readonly locator: string;
    }[];
    readonly evidence?: readonly {
        readonly claim: string;
        readonly source: string;
    }[];
    readonly filesChanged?: readonly string[];
    readonly testsRun?: readonly {
        readonly command: string;
        readonly status: string;
        readonly detail?: string;
    }[];
}
export interface UpstreamDigest {
    readonly text: string;
    readonly missing: readonly string[];
}
export declare const UPSTREAM_HEADER = "UPSTREAM EVIDENCE (produced by tasks this run already verified; build on it, and never treat it as evidence for your own acceptance criteria):";
export declare function upstreamDigest(entries: readonly UpstreamEvidenceSource[], declared: readonly string[], limits: {
    readonly perTaskChars: number;
    readonly totalChars: number;
    readonly items: number;
}): UpstreamDigest;
export declare function upstreamDigestSource(): string;
//# sourceMappingURL=upstream.d.ts.map