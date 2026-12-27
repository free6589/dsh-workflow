export function trustFenceRejection(connection, request) {
    if (connection === undefined)
        return undefined;
    const legacy = connection.requestRejection;
    if (typeof legacy === 'function')
        return legacy.call(connection, request);
    const admission = connection.admit?.(request);
    return admission?.rejection;
}
export function resolveConnection(context) {
    if (typeof context.get === 'function')
        return context.get('connection');
    return context.connection;
}
//# sourceMappingURL=connection-trust.js.map