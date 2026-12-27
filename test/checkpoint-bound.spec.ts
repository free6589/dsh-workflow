import { mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  buildCheckpoint,
  canonicalJson,
  CHECKPOINT_LIMITS,
  sealCheckpoint,
  stripIntegrity,
  type CheckpointInput,
} from '../src/checkpoint/schema.js'
import { readCheckpoint, writeCheckpoint } from '../src/checkpoint/writer.js'


const NOW = 1_700_000_000_000

const RECORD_FIXED_BYTES = 122
const CEILING_DIGITS = 7
const RECORD_BYTES_AT_CEILING = RECORD_FIXED_BYTES + CEILING_DIGITS
const PAYLOAD_CEILING = 1_048_447

function sizedInput(target: number): CheckpointInput {
  const input = (rows: number, digest: number): CheckpointInput => ({
    run: { runId: 'r', objective: 'o', status: 'running' },
    plan: { source: 'caller', tasks: [{ id: 't1', title: 'T' }] },
    tasks: [{ id: 't1', title: 'T', status: 'failed', attempts: 1 }],
    evidence: Array.from({ length: rows }, () => ({
      taskId: 't1',
      criterion: 'c'.repeat(CHECKPOINT_LIMITS.criterionChars),
      claim: 'x'.repeat(CHECKPOINT_LIMITS.claimChars),
      locator: `file://${'l'.repeat(CHECKPOINT_LIMITS.locatorChars - 7)}`,
    })),
    minContext: { digest: 'd'.repeat(digest) },
  })
  const bytes = (rows: number, digest: number) =>
    Buffer.byteLength(canonicalJson(stripIntegrity(buildCheckpoint(input(rows, digest), NOW))), 'utf8')
  const perRow = bytes(101, 0) - bytes(100, 0)
  let rows = Math.max(1, Math.floor((target - bytes(0, 0)) / perRow))
  while (rows > 1 && bytes(rows, 0) > target) rows -= 1
  const digest = target - bytes(rows, 0)
  if (digest < 0 || digest > CHECKPOINT_LIMITS.digestChars) {
    throw new Error(`cannot size a payload of ${target} bytes (rows ${rows}, digest ${digest})`)
  }
  if (bytes(rows, digest) !== target) throw new Error(`payload of ${target} bytes did not land on target`)
  return input(rows, digest)
}

function fileBytesOf(checkpoint: ReturnType<typeof buildCheckpoint>): number {
  return Buffer.byteLength(canonicalJson(sealCheckpoint(checkpoint)), 'utf8')
}

describe('checkpoint byte bound', () => {
  let dir: string

  beforeEach(async () => {
    dir = join(tmpdir(), `ckpt-bound-${process.pid}-${Math.random().toString(36).slice(2, 8)}`)
    await mkdir(dir, { recursive: true })
  })

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  const target = () => join(dir, 'checkpoint-bound.json')

  it('measures the integrity record and derives the payload ceiling from it', () => {
    const sample = sealCheckpoint(buildCheckpoint(sizedInput(4_000), NOW))
    const payload = sample.integrity!.bytes
    const file = fileBytesOf(buildCheckpoint(sizedInput(4_000), NOW))
    expect(file - payload - String(payload).length).toBe(RECORD_FIXED_BYTES)
    expect(String(payload)).toHaveLength(4)

    expect(String(PAYLOAD_CEILING)).toHaveLength(CEILING_DIGITS)
    expect(RECORD_BYTES_AT_CEILING).toBe(129)
    expect(CHECKPOINT_LIMITS.maxBytes - RECORD_BYTES_AT_CEILING).toBe(PAYLOAD_CEILING)

    const atCeiling = sealCheckpoint(buildCheckpoint(sizedInput(PAYLOAD_CEILING), NOW))
    expect(atCeiling.integrity!.bytes).toBe(PAYLOAD_CEILING)
    expect(fileBytesOf(buildCheckpoint(sizedInput(PAYLOAD_CEILING), NOW)) - PAYLOAD_CEILING).toBe(RECORD_BYTES_AT_CEILING)
  })

  it('writes at the payload ceiling and reads the file back intact', async () => {
    const result = await writeCheckpoint(target(), sizedInput(PAYLOAD_CEILING))
    expect(result.bytes).toBe(CHECKPOINT_LIMITS.maxBytes)

    const read = await readCheckpoint(target())
    expect(read.integrity!.bytes).toBe(PAYLOAD_CEILING)
    expect(read.integrity!.checksum).toBe(result.checksum)
  })

  it('refuses one payload byte above the ceiling as too large', async () => {
    await expect(writeCheckpoint(target(), sizedInput(PAYLOAD_CEILING + 1)))
      .rejects.toMatchObject({ reason: 'too-large' })
    expect(sealCheckpoint(buildCheckpoint(sizedInput(PAYLOAD_CEILING + 1), NOW)).integrity!.bytes).toBe(PAYLOAD_CEILING + 1)
  })

  it('refuses a file above the bound before parsing it', async () => {
    await writeFile(target(), 'x'.repeat(CHECKPOINT_LIMITS.maxBytes + 1), 'utf8')
    await expect(readCheckpoint(target())).rejects.toMatchObject({ reason: 'too-large' })
  })
})
