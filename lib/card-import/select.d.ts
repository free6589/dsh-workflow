export interface BoardCard {
    id: string;
    title: string;
    description: string;
    prompt: string;
    status: string;
    tags?: {
        name?: unknown;
    }[];
    freeze?: {
        goal?: unknown;
        progress?: unknown;
        next?: unknown;
    };
    archivedAt?: unknown;
    hidden?: unknown;
}
export interface SelectOptions {
    cardIds?: readonly string[];
    tag?: string;
    idPrefix?: string;
    limit?: number;
}
export interface SelectSkip {
    cardId: string;
    title: string;
    why: string;
}
export interface Selection {
    cards: BoardCard[];
    skipped: SelectSkip[];
    unreadable?: string;
}
export declare function selectCards(snapshot: unknown, opts?: SelectOptions): Selection;
//# sourceMappingURL=select.d.ts.map