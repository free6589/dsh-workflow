import type { Context } from '@deepseek-ai/cordis';
import type { HandoffCard } from './cards.js';
export declare const TASK_BOARD_SERVICE = "taskBoard";
export interface TaskBoardFace {
    apply(requestId: string, action: {
        kind: 'create';
        id: string;
        input: unknown;
    }, initiator?: string): unknown;
    snapshot?(): unknown;
}
export interface HandoffDelivery {
    created: string[];
    already: string[];
    refused: {
        cardId: string;
        message: string;
    }[];
}
export declare function boardOf(ctx: Context): TaskBoardFace | undefined;
export declare function createCards(board: TaskBoardFace, cards: HandoffCard[], initiator?: string): Promise<HandoffDelivery>;
//# sourceMappingURL=board.d.ts.map