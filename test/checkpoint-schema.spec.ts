import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_MAX_CONCURRENCY, FIXED_MAX_RETRIES, HARD_LIMITS } from '../src/config.js'
import {
  assertCheckpoint,
  buildCheckpoint,
  buildMinContextDigest,
  canonicalJson,
  CheckpointError,
  CHECKPOINT_LIMITS,
  CHECKPOINT_VERSION,
  ENGINE_HOOK_LIMITS,
  limitContractViolations,
  sealCheckpoint,
  stripIntegrity,
  verifyCheckpointIntegrity,
  type CheckpointInput,
} from '../src/checkpoint/schema.js'
import { checkpointFileName, readCheckpoint, writeCheckpoint } from '../src/checkpoint/writer.js'


const NOW = 1_700_000_000_000

function fullInput(): CheckpointInput {
  return {
    run: { runId: 'run-42', sessionId: 'session-abc', objective: 'Deliver the checkpoint module', status: 'running' },
    plan: {
      source: 'planner',
      tasks: [
        { id: 'task-1', title: 'Schema', writesPaths: ['src/checkpoint/schema.ts'] },
        { id: 'task-2', title: 'Writer', writesPaths: null },
        { id: 'task-3', title: 'Docs', writesPaths: [] },
      ],
    },
    tasks: [
      { id: 'task-1', title: 'Schema', status: 'verified', attempts: 1 },
      { id: 'task-2', title: 'Writer', status: 'running', attempts: 1 },
      { id: 'task-3', title: 'Docs', status: 'pending', attempts: 0 },
    ],
    agents: [
      { role: 'worker', outcome: 'ok', taskId: 'task-1', attempt: 1, route: 'prov/model-a', startedAtMs: NOW, durationMs: 1_200 },
      { role: 'verifier', outcome: 'failed', taskId: 'task-1', attempt: 1, route: 'prov/model-b', failureClass: 'task-failed', reason: 'evidence missing' },
    ],
    stages: [
      { phase: 'plan', status: 'completed', startedAtMs: NOW - 10, endedAtMs: NOW },
      { phase: 'execute', status: 'running', startedAtMs: NOW },
    ],
    evidence: [
      { taskId: 'task-1', criterion: 'schema covers every section', claim: 'all section keys present', locator: 'src/checkpoint/schema.ts' },
    ],
    git: { branch: 'main', head: '84e6894dfb10c64aa2e75e755fc3e202839c9de8', dirty: true, ahead: 0, behind: 0 },
    time: { startedAtMs: NOW - 5_000, updatedAtMs: NOW, deadlineAtMs: NOW + 3_600_000 },
    limits: { maxConcurrency: 10, maxRetries: 1, maxTasks: 3 },
    watchdog: { deadlineHit: false, cancelled: false, deadlineMs: 3_600_000 },
  }
}

function evidenceSizedInput(rows: number): CheckpointInput {
  return {
    run: { runId: 'r', objective: 'o', status: 'running' },
    plan: { source: 'caller', tasks: [{ id: 't1', title: 'T' }] },
    tasks: [{ id: 't1', title: 'T', status: 'failed', attempts: 1 }],
    evidence: Array.from({ length: rows }, () => ({
      taskId: 't1',
      criterion: 'c'.repeat(CHECKPOINT_LIMITS.criterionChars),
      claim: 'x'.repeat(CHECKPOINT_LIMITS.claimChars),
      locator: `file://${'l'.repeat(CHECKPOINT_LIMITS.locatorChars - 7)}`,
    })),
  }
}

function inputOfPayloadBytes(target: number): CheckpointInput {
  const build = (rows: number, digest: number): CheckpointInput => ({
    ...evidenceSizedInput(rows),
    minContext: { digest: 'd'.repeat(digest) },
  })
  const payload = (rows: number, digest: number) =>
    Buffer.byteLength(canonicalJson(stripIntegrity(buildCheckpoint(build(rows, digest), NOW))), 'utf8')
  const perRow = payload(101, 0) - payload(100, 0)
  let rows = Math.max(1, Math.floor((target - payload(0, 0)) / perRow))
  while (rows > 1 && payload(rows, 0) > target) rows -= 1
  const digest = target - payload(rows, 0)
  if (digest < 0 || digest > CHECKPOINT_LIMITS.digestChars) {
    throw new Error(`cannot size a payload of ${target} bytes (rows ${rows}, digest ${digest})`)
  }
  const sized = payload(rows, digest)
  if (sized !== target) throw new Error(`payload of ${target} bytes came out ${sized}`)
  return build(rows, digest)
}

function payloadBytesForRows(rows: number): number {
  return Buffer.byteLength(canonicalJson(stripIntegrity(buildCheckpoint(evidenceSizedInput(rows), NOW))), 'utf8')
}

function rowsAboveRowCeiling(target: number): number {
  const sample = 100
  const perRow = payloadBytesForRows(sample + 1) - payloadBytesForRows(sample)
  const rows = sample + Math.ceil((target - payloadBytesForRows(sample)) / perRow)
  return Math.min(CHECKPOINT_LIMITS.maxEvidence, Math.max(1, rows))
}

describe('schema coverage', () => {
  it('carries every documented section (run plan tasks agents stages evidence git time min-context)', () => {
    const checkpoint = buildCheckpoint(fullInput(), NOW)
    for (const section of ['version', 'run', 'plan', 'tasks', 'agents', 'stages', 'evidence', 'git', 'time', 'minContext', 'limits', 'watchdog']) {
      expect(checkpoint, `section ${section}`).toHaveProperty(section)
    }
    expect(checkpoint.version).toBe(CHECKPOINT_VERSION)
    expect(checkpoint.run.runId).toBe('run-42')
    expect(checkpoint.plan.taskCount).toBe(3)
    expect(checkpoint.tasks).toHaveLength(3)
    expect(checkpoint.agents).toHaveLength(2)
    expect(checkpoint.stages.map(stage => stage.phase)).toEqual(['plan', 'execute'])
    expect(checkpoint.evidence).toHaveLength(1)
    expect(checkpoint.git.head).toBe('84e6894dfb10c64aa2e75e755fc3e202839c9de8')
    expect(checkpoint.time.startedAtMs).toBe(NOW - 5_000)
    expect(checkpoint.minContext.source).toBe('auto')
    expect(checkpoint.watchdog.deadlineHit).toBe(false)
  })

  it('normalizes plan write paths and defaults absent task rows to pending', () => {
    const checkpoint = buildCheckpoint(
      {
        run: { runId: 'r', objective: 'o', status: 'running' },
        plan: { source: 'caller', tasks: [{ id: 't1', title: 'T', writesPaths: ['./SRC/A.ts', 'src//a.ts'] }] },
      },
      NOW,
    )
    expect(checkpoint.plan.tasks[0]!.writesPaths).toEqual(['src/a.ts'])
    expect(checkpoint.tasks).toEqual([{ id: 't1', title: 'T', status: 'pending', attempts: 0 }])
    expect(checkpoint.git.dirty).toBe(false)
    expect(checkpoint.limits).toEqual({ maxConcurrency: 10, maxRetries: 1, maxTasks: 10 })
    expect(checkpoint.watchdog).toEqual({ deadlineHit: false, cancelled: false })
    expect(checkpoint.time).toEqual({ startedAtMs: NOW, updatedAtMs: NOW })
  })

  it('builds an auto min-context digest from objective, plan, and evidence', () => {
    const checkpoint = buildCheckpoint(fullInput(), NOW)
    expect(checkpoint.minContext.objective).toBe('Deliver the checkpoint module')
    expect(checkpoint.minContext.digest).toContain('objective: Deliver the checkpoint module')
    expect(checkpoint.minContext.digest).toContain('plan: 3 task(s), 1 finished')
    expect(checkpoint.minContext.digest).toContain('- task-1 verified Schema')
    expect(checkpoint.minContext.digest).toContain('- [task-1] schema covers every section :: all section keys present')
  })

  it('carries the run\'s durable task identity, redacted and bounded (B12)', () => {
    const named = buildCheckpoint({ ...fullInput(), run: { ...fullInput().run, name: '  checkpoint wiring  ' } }, NOW)
    expect(named.run.name).toBe('checkpoint wiring')
    expect(assertCheckpoint(JSON.parse(canonicalJson(sealCheckpoint(named)))).run.name).toBe('checkpoint wiring')

    expect(buildCheckpoint(fullInput(), NOW).run.name).toBeUndefined()
    expect(buildCheckpoint({ ...fullInput(), run: { ...fullInput().run, name: '   ' } }, NOW).run.name).toBeUndefined()

    const secret = 'sk-proj-abcdefghijklmnopqrstuvwxyz0123456789'
    const leaky = buildCheckpoint({ ...fullInput(), run: { ...fullInput().run, name: `run for ${secret}` } }, NOW)
    expect(leaky.run.name).not.toContain(secret)
    const long = buildCheckpoint({ ...fullInput(), run: { ...fullInput().run, name: 'n'.repeat(5_000) } }, NOW)
    expect(long.run.name).toHaveLength(CHECKPOINT_LIMITS.titleChars)
  })

  it('keeps a caller-supplied digest verbatim and marks the source', () => {
    const checkpoint = buildCheckpoint(
      {
        ...fullInput(),
        minContext: { digest: 'hand-compiled digest' },
      },
      NOW,
    )
    expect(checkpoint.minContext).toEqual({ objective: 'Deliver the checkpoint module', digest: 'hand-compiled digest', source: 'caller' })
  })
})

describe('redaction and bounding', () => {
  it('redacts credential shapes in every free-text field', () => {
    const secret = 'sk-proj-abcdefghijklmnopqrstuvwxyz0123456789'
    const checkpoint = buildCheckpoint(
      {
        run: { runId: 'r', objective: `leak ${secret} and password=hunter2secret`, status: 'running', cause: `token=${secret}` },
        plan: { source: 'caller', tasks: [{ id: 't1', title: `secret ${secret}` }] },
        tasks: [{ id: 't1', title: 'T', status: 'failed', attempts: 2, error: `api_key = ${secret}` }],
        evidence: [{ taskId: 't1', criterion: 'c', claim: `bearer ${secret}` }],
      },
      NOW,
    )
    const rendered = canonicalJson(checkpoint)
    expect(rendered).not.toContain(secret)
    expect(rendered).not.toContain('hunter2secret')
    expect(checkpoint.run.objective).toContain('[REDACTED')
    expect(checkpoint.tasks[0]!.error).toContain('[REDACTED')
  })

  it('bounds oversized text with an explicit ellipsis, never a dangling surrogate', () => {
    const checkpoint = buildCheckpoint(
      {
        run: { runId: 'r', objective: 'a'.repeat(10_000), status: 'running' },
        plan: { source: 'caller', tasks: [{ id: 't1', title: 'x'.repeat(5_000) }] },
      },
      NOW,
    )
    expect(checkpoint.run.objective.length).toBe(CHECKPOINT_LIMITS.objectiveChars)
    expect(checkpoint.run.objective.endsWith('…')).toBe(true)
    expect(checkpoint.plan.tasks[0]!.title.length).toBe(CHECKPOINT_LIMITS.titleChars)
    const surrogate = buildCheckpoint(
      { run: { runId: 'r', objective: `${'a'.repeat(CHECKPOINT_LIMITS.objectiveChars - 1)}😀`, status: 'running' }, plan: { source: 'caller', tasks: [] } },
      NOW,
    )
    const tail = surrogate.run.objective.charCodeAt(surrogate.run.objective.length - 2)
    expect(tail).not.toBeGreaterThanOrEqual(0xd800)
    expect(tail).not.toBeGreaterThan(0xdbff)
  })

  it('bounds the auto digest by the digest limit', () => {
    const bounded = buildMinContextDigest({
      objective: 'o',
      tasks: Array.from({ length: 70 }, (_, index) => ({ id: `t${index}`, title: 'T'.repeat(100), status: 'pending' as const })),
    })
    expect(bounded.length).toBeLessThanOrEqual(CHECKPOINT_LIMITS.digestChars)
    expect(bounded).toContain('[truncated: 6 more task row(s)]')
    const hardCut = buildMinContextDigest({
      objective: 'o',
      tasks: Array.from({ length: 200 }, (_, index) => ({ id: `t${index}`, title: 'T'.repeat(500), status: 'pending' as const })),
    })
    expect(hardCut.length).toBeLessThanOrEqual(CHECKPOINT_LIMITS.digestChars)
  })
})

describe('canonical form and checksum', () => {
  it('is stable across key insertion order and drops undefined fields', () => {
    expect(canonicalJson({ a: 1, b: { d: 2, c: 3 } })).toBe(canonicalJson({ b: { c: 3, d: 2 }, a: 1 }))
    expect(canonicalJson({ a: 1, b: undefined })).toBe('{"a":1}')
  })

  it('produces the same checksum for the same input, twice in a row', () => {
    const first = sealCheckpoint(buildCheckpoint(fullInput(), NOW))
    const second = sealCheckpoint(buildCheckpoint(fullInput(), NOW))
    expect(canonicalJson(first)).toBe(canonicalJson(second))
    expect(first.integrity!.checksum).toBe(second.integrity!.checksum)
    expect(first.integrity!.checksum).toMatch(/^[0-9a-f]{64}$/)
    expect(first.integrity!.bytes).toBe(Buffer.byteLength(canonicalJson(stripIntegrity(first)), 'utf8'))
  })

  it('detects any payload mutation through the checksum', () => {
    const sealed = sealCheckpoint(buildCheckpoint(fullInput(), NOW))
    const tampered = { ...stripIntegrity(sealed), run: { ...sealed.run, status: 'failed' as const } }
    const verdict = verifyCheckpointIntegrity({ ...tampered, integrity: sealed.integrity! })
    expect(verdict.ok).toBe(false)
    expect(verdict.detail).toContain('checksum mismatch')
  })

  it('reports a byte-count mismatch when the stored byte length lies', () => {
    const sealed = sealCheckpoint(buildCheckpoint(fullInput(), NOW))
    const verdict = verifyCheckpointIntegrity({ ...sealed, integrity: { ...sealed.integrity!, bytes: sealed.integrity!.bytes + 1 } })
    expect(verdict.ok).toBe(false)
    expect(verdict.detail).toContain('byte count mismatch')
  })

  it('refuses to seal a payload above the size bound', () => {
    const huge: CheckpointInput = {
      run: { runId: 'r', objective: 'o', status: 'running' },
      plan: { source: 'caller', tasks: [{ id: 't1', title: 'T' }] },
      tasks: [{ id: 't1', title: 'T', status: 'failed', attempts: 1 }],
      evidence: Array.from({ length: CHECKPOINT_LIMITS.maxEvidence }, () => ({
        taskId: 't1',
        criterion: 'c'.repeat(CHECKPOINT_LIMITS.criterionChars),
        claim: 'x'.repeat(CHECKPOINT_LIMITS.claimChars),
        locator: `file://${'l'.repeat(CHECKPOINT_LIMITS.locatorChars - 7)}`,
      })),
    }
    expect(() => sealCheckpoint(buildCheckpoint(huge, NOW))).toThrow(CheckpointError)
    try {
      sealCheckpoint(buildCheckpoint(huge, NOW))
      expect.unreachable('seal must throw')
    } catch (error) {
      expect(error).toBeInstanceOf(CheckpointError)
      expect((error as CheckpointError).reason).toBe('too-large')
    }
  })
})

describe('schema validation', () => {
  it('accepts a sealed round trip unchanged', () => {
    const sealed = sealCheckpoint(buildCheckpoint(fullInput(), NOW))
    expect(assertCheckpoint(JSON.parse(canonicalJson(sealed)))).toEqual(sealed)
  })

  it('rejects a wrong version, an unknown status, and a non-integer timestamp', () => {
    const base = () => JSON.parse(canonicalJson(sealCheckpoint(buildCheckpoint(fullInput(), NOW)))) as Record<string, unknown>
    const wrongVersion = base()
    wrongVersion['version'] = 'other/v9'
    expect(() => assertCheckpoint(wrongVersion)).toThrow(/version/)
    const wrongStatus = base()
    ;(wrongStatus['run'] as Record<string, unknown>)['status'] = 'victorious'
    expect(() => assertCheckpoint(wrongStatus)).toThrow(/status/)
    const wrongTime = base()
    ;(wrongTime['time'] as Record<string, unknown>)['startedAtMs'] = 1.5
    expect(() => assertCheckpoint(wrongTime)).toThrow(/safe integer/)
  })

  it('rejects oversized fields, too many tasks, and a taskCount mismatch', () => {
    const overlong = buildCheckpoint(fullInput(), NOW)
    const broken = JSON.parse(canonicalJson(sealCheckpoint(overlong))) as Record<string, unknown>
    ;((broken['tasks'] as Record<string, unknown>[])[0] as Record<string, unknown>)['title'] = 'x'.repeat(CHECKPOINT_LIMITS.titleChars + 1)
    expect(() => assertCheckpoint(broken)).toThrow(/title/)

    const tooMany = buildCheckpoint(
      {
        run: { runId: 'r', objective: 'o', status: 'running' },
        plan: { source: 'caller', tasks: Array.from({ length: CHECKPOINT_LIMITS.maxTasks + 1 }, (_, index) => ({ id: `t${index}`, title: 'T' })) },
      },
      NOW,
    )
    expect(tooMany.plan.tasks).toHaveLength(CHECKPOINT_LIMITS.maxTasks)
    const mismatch = JSON.parse(canonicalJson(sealCheckpoint(tooMany))) as Record<string, unknown>
    ;(mismatch['plan'] as Record<string, unknown>)['taskCount'] = 0
    expect(() => assertCheckpoint(mismatch)).toThrow(/taskCount/)
  })

  it('rejects a missing section and a malformed integrity record', () => {
    const noGit = JSON.parse(canonicalJson(sealCheckpoint(buildCheckpoint(fullInput(), NOW)))) as Record<string, unknown>
    delete noGit['git']
    expect(() => assertCheckpoint(noGit)).toThrow(/git/)

    const badIntegrity = JSON.parse(canonicalJson(sealCheckpoint(buildCheckpoint(fullInput(), NOW)))) as Record<string, unknown>
    ;((badIntegrity['integrity'] as Record<string, unknown>)['checksum'] as string) = 'zz'
    expect(() => assertCheckpoint(badIntegrity)).toThrow(/checksum/)
  })

  it('rejects a malformed git head', () => {
    expect(() => buildCheckpoint({ ...fullInput(), git: { head: 'not-a-sha', dirty: false } }, NOW)).toThrow(/git\.head/)
  })
})

describe('engine hook limit contract', () => {
  it('pins the documented concurrency and retry bounds', () => {
    expect(ENGINE_HOOK_LIMITS).toEqual({ maxConcurrency: { default: 10, max: 100 }, maxRetries: { default: 1, max: 3 } })
  })

  it('reports what is outside the envelope, without blocking a read', () => {
    expect(limitContractViolations({ maxConcurrency: 3, maxRetries: 1 })).toEqual([])
    expect(limitContractViolations({ maxConcurrency: 101, maxRetries: 1 })).toEqual(['maxConcurrency 101 exceeds the documented maximum 100'])
    expect(limitContractViolations({ maxConcurrency: 4, maxRetries: 5 })).toEqual(['maxRetries 5 exceeds the documented maximum 3'])
    expect(limitContractViolations({ maxConcurrency: 100, maxRetries: 3 })).toEqual([])
  })

  it('derives the envelope from the config constants, so it cannot drift', () => {
    expect(ENGINE_HOOK_LIMITS).toEqual({
      maxConcurrency: { default: DEFAULT_MAX_CONCURRENCY, max: HARD_LIMITS.maxConcurrency },
      maxRetries: { default: FIXED_MAX_RETRIES, max: HARD_LIMITS.maxRetries },
    })
    expect(HARD_LIMITS.maxConcurrency).toBe(100)
    expect(HARD_LIMITS.maxRetries).toBe(3)
  })

  it('refuses a checkpoint whose limits leave the contract (B07)', () => {
    const overConcurrency = { ...fullInput(), limits: { ...fullInput().limits, maxConcurrency: 101 } }
    expect(() => buildCheckpoint(overConcurrency, NOW)).toThrow(/engine-hook contract/)
    expect(() => buildCheckpoint(overConcurrency, NOW)).toThrow(/maxConcurrency 101 exceeds the documented maximum 100/)
    const overRetries = { ...fullInput(), limits: { ...fullInput().limits, maxRetries: 4 } }
    expect(() => buildCheckpoint(overRetries, NOW)).toThrow(/maxRetries 4 exceeds the documented maximum 3/)
    expect(buildCheckpoint({ ...fullInput(), limits: { maxConcurrency: 100, maxRetries: 3, maxTasks: 1 } }, NOW).limits)
      .toEqual({ maxConcurrency: 100, maxRetries: 3, maxTasks: 1 })
  })

  it('records the contract defaults when the caller supplies no limits at all (B15)', () => {
    const bare = buildCheckpoint({
      run: { runId: 'r', objective: 'o', status: 'running' },
      plan: { source: 'caller', tasks: [] },
    }, NOW)
    expect(bare.limits).toEqual({ maxConcurrency: 10, maxRetries: 1, maxTasks: 10 })
    const partial = buildCheckpoint({
      run: { runId: 'r2', objective: 'o', status: 'running' },
      plan: { source: 'caller', tasks: [] },
      limits: { maxRetries: 2 },
    }, NOW)
    expect(partial.limits).toEqual({ maxConcurrency: 10, maxRetries: 2, maxTasks: 10 })
  })

  it('reads a legacy row that the writer would now refuse, and refuses a bad one on write', () => {
    const legacy = JSON.parse(canonicalJson(sealCheckpoint(buildCheckpoint(fullInput(), NOW)))) as Record<string, unknown>
    ;(legacy['limits'] as Record<string, unknown>)['maxConcurrency'] = 120
    const resealed = sealCheckpoint(legacy as never)
    expect(assertCheckpoint(JSON.parse(canonicalJson(resealed))).limits.maxConcurrency).toBe(120)
    expect(limitContractViolations(assertCheckpoint(JSON.parse(canonicalJson(resealed))).limits)).toEqual([
      'maxConcurrency 120 exceeds the documented maximum 100',
    ])
  })
})

describe('checkpoint file names', () => {
  it('sanitizes run ids into safe file names', () => {
    expect(checkpointFileName('run-42')).toBe('checkpoint-run-42-92234f8b.json')
    expect(checkpointFileName('../etc/passwd')).toBe('checkpoint-.._etc_passwd-7fef78f5.json')
    expect(checkpointFileName('')).toBe('checkpoint-run-e3b0c442.json')
    expect(checkpointFileName('..')).toBe('checkpoint-run-5ec1f7e7.json')
  })

  it('separates two ids that sanitize to the same name (B14)', () => {
    expect(checkpointFileName('run x/y')).toBe('checkpoint-run_x_y-12ff6c83.json')
    expect(checkpointFileName('run x_y')).toBe('checkpoint-run_x_y-3a2d945d.json')
    expect(checkpointFileName('run x/y')).not.toBe(checkpointFileName('run x_y'))
    const long = 'r'.repeat(CHECKPOINT_LIMITS.idChars)
    expect(checkpointFileName(long + '-a')).not.toBe(checkpointFileName(long + '-b'))
    expect(checkpointFileName('run-42')).toBe(checkpointFileName('run-42'))
    expect(checkpointFileName('run-42')).toMatch(/^[A-Za-z0-9._-]+\.json$/)
  })
})

describe('atomic writer', () => {
  let dir = ''

  beforeEach(async () => {
    dir = join(tmpdir(), `ckpt-spec-${process.pid}-${Math.random().toString(36).slice(2, 8)}`)
    await mkdir(dir, { recursive: true })
  })

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  const target = () => join(dir, 'checkpoint-run-42.json')

  it('writes via a temporary file and leaves no temporary residue', async () => {
    const result = await writeCheckpoint(target(), fullInput())
    expect(result.path).toBe(target())
    const info = await stat(target())
    expect(info.isFile()).toBe(true)
    const entries = await readdir(dir)
    expect(entries).toEqual(['checkpoint-run-42.json'])
    const onDisk = JSON.parse(await readFile(target(), 'utf8')) as Record<string, unknown>
    expect((onDisk['integrity'] as Record<string, unknown>)['algorithm']).toBe('sha256')
    expect(result.bytes).toBe(info.size)
  })

  it('round-trips through read with the integrity record verified', async () => {
    const built = buildCheckpoint(fullInput(), NOW)
    const result = await writeCheckpoint(target(), fullInput())
    const read = await readCheckpoint(target())
    expect(stripIntegrity(read)).toEqual(built)
    expect(read.integrity!.checksum).toBe(result.checksum)
    expect(verifyCheckpointIntegrity(read)).toEqual({ ok: true })
  })

  it('reads back a payload the writer accepted above the row-count ceiling', async () => {
    const rows = rowsAboveRowCeiling(CHECKPOINT_LIMITS.countCeiling + 1)
    const input = evidenceSizedInput(rows)
    const bytes = payloadBytesForRows(rows)
    expect(bytes).toBeGreaterThan(CHECKPOINT_LIMITS.countCeiling)
    expect(bytes).toBeLessThan(CHECKPOINT_LIMITS.maxBytes - 512)

    const sealed = sealCheckpoint(buildCheckpoint(input, NOW))
    expect(sealed.integrity!.bytes).toBe(bytes)
    expect(assertCheckpoint(JSON.parse(canonicalJson(sealed)))).toEqual(sealed)

    const result = await writeCheckpoint(target(), input)
    const read = await readCheckpoint(target())
    expect(read.integrity!.bytes).toBe(bytes)
    expect(read.integrity!.checksum).toBe(result.checksum)
    expect(verifyCheckpointIntegrity(read)).toEqual({ ok: true })
  })

  it('bounds the payload by the file bound minus the integrity record', async () => {
    const sample = sealCheckpoint(buildCheckpoint(inputOfPayloadBytes(4_000), NOW))
    const sampleBytes = sample.integrity!.bytes
    const fixed = Buffer.byteLength(canonicalJson(sample), 'utf8') - sampleBytes - String(sampleBytes).length
    expect(fixed).toBe(122)
    let cap: number = CHECKPOINT_LIMITS.maxBytes
    for (let digits = 1; digits <= 7; digits += 1) {
      const candidate = CHECKPOINT_LIMITS.maxBytes - fixed - digits
      if (String(candidate).length === digits) cap = candidate
    }
    expect(cap).toBe(1_048_447)

    const atCap = await writeCheckpoint(target(), inputOfPayloadBytes(cap))
    expect(atCap.bytes).toBe(CHECKPOINT_LIMITS.maxBytes)
    expect((await readCheckpoint(target())).integrity!.bytes).toBe(cap)

    await expect(writeCheckpoint(target(), inputOfPayloadBytes(cap + 1)))
      .rejects.toMatchObject({ reason: 'too-large' })
  })

  it('replaces an existing checkpoint atomically on a second write', async () => {
    await writeCheckpoint(target(), fullInput())
    const updated = fullInput()
    updated.run.status = 'completed'
    updated.tasks![0]!.status = 'verified'
    await writeCheckpoint(target(), updated)
    const read = await readCheckpoint(target())
    expect(read.run.status).toBe('completed')
    const entries = await readdir(dir)
    expect(entries).toEqual(['checkpoint-run-42.json'])
  })

  it('keeps the file byte-identical for identical input', async () => {
    await writeCheckpoint(target(), fullInput())
    const second = join(dir, 'copy.json')
    await writeCheckpoint(second, fullInput())
    expect(await readFile(target(), 'utf8')).toBe(await readFile(second, 'utf8'))
  })

  it('never writes a secret to disk', async () => {
    const secret = 'sk-proj-abcdefghijklmnopqrstuvwxyz0123456789'
    const input = fullInput()
    input.run.objective = `export ${secret}`
    await writeCheckpoint(target(), input)
    expect(await readFile(target(), 'utf8')).not.toContain(secret)
  })

  it('cleans up the temporary file when the rename fails', async () => {
    await mkdir(target())
    await expect(writeCheckpoint(target(), fullInput())).rejects.toMatchObject({ name: 'CheckpointError', reason: 'io' })
    const entries = await readdir(dir)
    expect(entries.filter(entry => entry.endsWith('.tmp'))).toEqual([])
  })

  it('reports an io error when a path component is not a directory', async () => {
    const blocker = join(dir, 'blocker.txt')
    await writeFile(blocker, 'file', 'utf8')
    await expect(writeCheckpoint(join(blocker, 'checkpoint.json'), fullInput())).rejects.toMatchObject({ reason: 'io' })
  })
})

describe('size bounds on read', () => {
  let dir = ''

  beforeEach(async () => {
    dir = join(tmpdir(), `ckpt-spec-read-${process.pid}-${Math.random().toString(36).slice(2, 8)}`)
    await mkdir(dir, { recursive: true })
  })

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('refuses an oversized file before parsing it', async () => {
    const path = join(dir, 'huge.json')
    await writeFile(path, 'x'.repeat(CHECKPOINT_LIMITS.maxBytes + 1), 'utf8')
    try {
      await readCheckpoint(path)
      expect.unreachable('read must refuse oversize files')
    } catch (error) {
      expect(error).toBeInstanceOf(CheckpointError)
      expect((error as CheckpointError).reason).toBe('too-large')
    }
  })

  it('refuses corrupt JSON and a file without an integrity record', async () => {
    const broken = join(dir, 'broken.json')
    await writeFile(broken, '{not json', 'utf8')
    try {
      await readCheckpoint(broken)
      expect.unreachable('read must refuse corrupt JSON')
    } catch (error) {
      expect((error as CheckpointError).reason).toBe('invalid')
    }
    const built = buildCheckpoint(fullInput(), NOW)
    const bare = join(dir, 'bare.json')
    await writeFile(bare, canonicalJson(built), 'utf8')
    try {
      await readCheckpoint(bare)
      expect.unreachable('read must refuse files without integrity')
    } catch (error) {
      expect((error as CheckpointError).reason).toBe('integrity')
    }
  })

  it('refuses a missing file with an io error', async () => {
    try {
      await readCheckpoint(join(dir, 'absent.json'))
      expect.unreachable('read must fail on a missing file')
    } catch (error) {
      expect((error as CheckpointError).reason).toBe('io')
    }
  })
})
