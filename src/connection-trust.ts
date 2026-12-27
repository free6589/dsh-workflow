
export interface ConnectionAdmission {
  readonly rejection?: number | undefined
  readonly peer?: unknown
}

export interface ConnectionTrustFence {
  requestRejection?(request: unknown): number | undefined
  admit?(request: unknown): ConnectionAdmission | undefined
}

export function trustFenceRejection(
  connection: ConnectionTrustFence | undefined,
  request: unknown,
): number | undefined {
  if (connection === undefined) return undefined
  const legacy = connection.requestRejection
  if (typeof legacy === 'function') return legacy.call(connection, request)
  const admission = connection.admit?.(request)
  return admission?.rejection
}
export function resolveConnection<Service>(
  context: { readonly get?: ((name: string) => unknown) | undefined; readonly connection?: Service | undefined },
): Service | undefined {
  if (typeof context.get === 'function') return context.get('connection') as Service | undefined
  return context.connection
}
