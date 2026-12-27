import { rmSync } from 'node:fs';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TaskBoard, TASKBOARD_STORE_FILE, TaskboardError } from '../taskboard/store.js';
import { boardReader } from './board-reader.js';
import { decideIntent, decideRawIntent, } from './policy.js';
export class DispatcherSession {
    boardDir;
    board;
    memDir;
    overlays = new Map();
    active = false;
    mutex = Promise.resolve();
    serialize(body) {
        const run = this.mutex.then(body, body);
        this.mutex = run.then(() => undefined, () => undefined);
        return run;
    }
    constructor(boardDir) {
        this.boardDir = boardDir;
    }
    get isActive() {
        return this.active;
    }
    get path() {
        return this.boardDir;
    }
    get(id) {
        const board = this.board;
        if (board === undefined)
            return undefined;
        const task = boardReader(board).get(id);
        if (task === undefined)
            return undefined;
        return this.applyOverlay(task);
    }
    has(id) {
        return this.board?.has(id) ?? false;
    }
    list() {
        const board = this.board;
        if (board === undefined)
            return [];
        const read = boardReader(board);
        return board
            .list()
            .flatMap((record) => {
            const task = read.get(record.id);
            return task === undefined ? [] : [this.applyOverlay(task)];
        })
            .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    }
    pending() {
        const board = this.board;
        if (board === undefined)
            return [];
        const read = boardReader(board);
        return board.arrival().flatMap((record) => {
            if (record.status !== 'pending')
                return [];
            const task = read.get(record.id);
            return task === undefined ? [] : [this.applyOverlay(task)];
        });
    }
    start() {
        this.overlays.clear();
        this.board = undefined;
        if (this.memDir !== undefined) {
            rmSync(this.memDir, { recursive: true, force: true });
            this.memDir = undefined;
        }
        else if (this.boardDir !== undefined) {
            try {
                rmSync(join(this.boardDir, TASKBOARD_STORE_FILE), { force: true });
            }
            catch {
            }
        }
        this.active = true;
    }
    async stop() {
        this.active = false;
        this.overlays.clear();
        this.board = undefined;
        if (this.memDir !== undefined) {
            const dir = this.memDir;
            this.memDir = undefined;
            await rm(dir, { recursive: true, force: true });
        }
    }
    async resume() {
        if (this.boardDir === undefined) {
            this.overlays.clear();
            this.board = undefined;
            if (this.memDir !== undefined) {
                const dir = this.memDir;
                this.memDir = undefined;
                await rm(dir, { recursive: true, force: true });
            }
            this.active = true;
            return { restored: false, tasks: 0, pending: 0 };
        }
        let restored;
        try {
            await stat(join(this.boardDir, TASKBOARD_STORE_FILE));
            restored = true;
        }
        catch (error) {
            if (error?.code === 'ENOENT') {
                restored = false;
            }
            else {
                throw error;
            }
        }
        const board = await TaskBoard.open(this.boardDir);
        this.board = board;
        this.overlays.clear();
        this.active = true;
        return { restored, tasks: board.size, pending: this.pending().length, path: this.boardDir };
    }
    async handle(intent) {
        return this.serialize(async () => {
            if (!this.active) {
                const id = 'id' in intent ? intent.id : undefined;
                return {
                    ok: false,
                    op: intent.op,
                    ...(id === undefined ? {} : { id }),
                    code: 'invalid:session-inactive',
                    message: `dispatcher refused ${intent.op}: session is not active (先 start/resume 再记事)`,
                };
            }
            const board = await this.ensureBoard();
            const decision = decideIntent(this, intent);
            if (decision.ok) {
                await this.applyEffect(decision.effect, board);
            }
            return decision;
        });
    }
    async handleRaw(raw) {
        return this.serialize(async () => {
            if (!this.active) {
                const op = typeof raw['op'] === 'string' ? raw['op'] : String(raw['op']);
                const id = typeof raw['id'] === 'string' ? raw['id'] : undefined;
                return {
                    ok: false,
                    op,
                    ...(id === undefined ? {} : { id }),
                    code: 'invalid:session-inactive',
                    message: `dispatcher refused ${op}: session is not active (先 start/resume 再记事)`,
                };
            }
            const board = await this.ensureBoard();
            const decision = decideRawIntent(this, raw);
            if (decision.ok) {
                await this.applyEffect(decision.effect, board);
            }
            return decision;
        });
    }
    async ensureBoard() {
        if (this.board === undefined) {
            if (this.boardDir === undefined) {
                this.memDir = await mkdtemp(join(tmpdir(), 'dispatcher-mem-'));
                this.board = await TaskBoard.open(this.memDir);
            }
            else {
                this.board = await TaskBoard.open(this.boardDir);
            }
        }
        return this.board;
    }
    applyOverlay(task) {
        const overlay = this.overlays.get(task.id);
        if (overlay === undefined)
            return task;
        const next = { ...task };
        if (overlay.title !== undefined)
            next.title = overlay.title;
        if (overlay.objective !== undefined)
            next.objective = overlay.objective;
        if (overlay.creator !== undefined)
            next.creator = overlay.creator;
        return next;
    }
    async applyEffect(effect, board) {
        if (effect.kind === 'insert') {
            try {
                await board.create({ id: effect.task.id, title: effect.task.title });
            }
            catch (error) {
                if (error instanceof TaskboardError && error.code === 'duplicate-id')
                    return;
                throw error;
            }
            if (effect.task.owner !== undefined && effect.task.owner !== '') {
                await board.assign(effect.task.id, effect.task.owner);
            }
            if (effect.task.objective !== undefined || effect.task.creator !== undefined) {
                const overlay = {};
                if (effect.task.objective !== undefined)
                    overlay.objective = effect.task.objective;
                if (effect.task.creator !== undefined)
                    overlay.creator = effect.task.creator;
                this.overlays.set(effect.task.id, overlay);
            }
            return;
        }
        const patch = effect.patch;
        if (patch.owner === undefined && patch.status === undefined) {
            const prev = this.overlays.get(effect.id) ?? {};
            const next = { ...prev };
            if (patch.title !== undefined)
                next.title = patch.title;
            if (patch.objective !== undefined)
                next.objective = patch.objective;
            this.overlays.set(effect.id, next);
            return;
        }
        if (typeof patch.owner === 'string' && patch.owner !== '') {
            const current = board.get(effect.id);
            if (current.status === 'blocked' || current.status === 'failed') {
                await board.requeue(effect.id);
            }
            await board.assign(effect.id, patch.owner);
            return;
        }
        if (patch.status === 'blocked') {
            const reason = typeof patch.blockedReason === 'string' ? patch.blockedReason : '';
            const detail = reason === '' ? undefined : { detail: reason };
            const current = board.get(effect.id);
            if (current.status === 'pending') {
                const holder = current.owner ?? 'dispatcher';
                try {
                    await board.claim(effect.id, holder);
                }
                catch (error) {
                    if (!(error instanceof TaskboardError && error.code === 'invalid-transition'))
                        throw error;
                }
            }
            await board.blockTask(effect.id, detail);
        }
    }
}
//# sourceMappingURL=session.js.map