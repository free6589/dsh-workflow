import { TaskboardError } from '../taskboard/store.js';
function mapStatus(status, detail, owner) {
    if (status === 'in_progress')
        return { status: 'running' };
    if (status === 'failed') {
        if (detail === null)
            return { status: 'blocked' };
        return { status: 'blocked', blockedReason: detail };
    }
    if (status === 'blocked' && owner === 'dispatcher' && detail !== null) {
        return { status, blockedReason: detail };
    }
    return { status };
}
export function boardReader(board) {
    return {
        has: (id) => board.has(id),
        get: (id) => {
            let record;
            try {
                record = board.get(id);
            }
            catch (error) {
                if (error instanceof TaskboardError && error.code === 'not-found')
                    return undefined;
                throw error;
            }
            const mapped = mapStatus(record.status, record.detail, record.owner);
            const task = {
                id: record.id,
                title: record.title,
                status: mapped.status,
            };
            if (record.owner !== null && record.owner !== 'dispatcher')
                task.owner = record.owner;
            if (mapped.blockedReason !== undefined)
                task.blockedReason = mapped.blockedReason;
            return task;
        },
    };
}
//# sourceMappingURL=board-reader.js.map