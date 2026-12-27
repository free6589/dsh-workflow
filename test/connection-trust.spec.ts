import { describe, expect, it } from 'vitest'
import { trustFenceRejection } from '../src/connection-trust.js'

describe('trustFenceRejection', () => {
  it('lets the request through when the Host has no connection service', () => {
    expect(trustFenceRejection(undefined, { headers: {} })).toBeUndefined()
  })

  it('uses the 0.2.2 method when the Host still offers it', () => {
    const connection = { requestRejection: () => 401 }
    expect(trustFenceRejection(connection, { headers: {} })).toBe(401)
  })

  it('passes the request through to the 0.2.2 method and keeps its this binding', () => {
    const seen: unknown[] = []
    const connection = {
      marker: 'fence',
      requestRejection(this: { marker: string }, request: unknown) {
        seen.push(request, this.marker)
        return undefined
      },
    }
    const request = { headers: { origin: 'https://example.test' } }
    expect(trustFenceRejection(connection, request)).toBeUndefined()
    expect(seen).toEqual([request, 'fence'])
  })

  it('reaches the status through admit() when the Host is 0.2.3 or later', () => {
    const connection = { admit: () => ({ rejection: 403 }) }
    expect(trustFenceRejection(connection, { headers: {} })).toBe(403)
  })

  it('carries the wider rejection union admit() introduced', () => {
    const connection = { admit: () => ({ rejection: 503 }) }
    expect(trustFenceRejection(connection, { headers: {} })).toBe(503)
  })

  it('lets the request through when admit() returns a peer instead of a rejection', () => {
    const connection = { admit: () => ({ peer: { id: 'peer-1' } }) }
    expect(trustFenceRejection(connection, { headers: {} })).toBeUndefined()
  })

  it('lets the request through when admit() answers nothing at all', () => {
    const connection = { admit: () => undefined }
    expect(trustFenceRejection(connection, { headers: {} })).toBeUndefined()
  })

  it('prefers the 0.2.2 method when a Host somehow carries both', () => {
    const connection = {
      requestRejection: () => 401,
      admit: () => ({ rejection: 403 }),
    }
    expect(trustFenceRejection(connection, { headers: {} })).toBe(401)
  })

  it('lets the request through when the service carries neither member', () => {
    expect(trustFenceRejection({}, { headers: {} })).toBeUndefined()
  })
})