
import { createHash, randomBytes } from 'node:crypto'
import { lstat, mkdir, open, readdir, readFile, rename, rm, stat } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import {
  assertCheckpoint,
  buildCheckpoint,
  canonicalJson,
  CheckpointError,
  CHECKPOINT_LIMITS,
  sealCheckpoint,
  verifyCheckpointIntegrity,
  type CheckpointInput,
  type WorkflowCheckpoint,
} from './schema.js'

export interface CheckpointWriteResult {
  path: string
  bytes: number
  checksum: string
}

export function checkpointFileName(runId: string): string {
  const safe = runId.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, CHECKPOINT_LIMITS.idChars)
  const prefix = safe === '' || safe === '.' || safe === '..' ? 'run' : safe
  const digest = createHash('sha256').update(runId, 'utf8').digest('hex').slice(0, 8)
  return `checkpoint-${prefix}-${digest}.json`
}

export async function writeCheckpoint(filePath: string, input: CheckpointInput): Promise<CheckpointWriteResult> {
  const sealed = sealCheckpoint(buildCheckpoint(input))
  const file = canonicalJson(sealed)
  const fileBytes = Buffer.byteLength(file, 'utf8')
  if (fileBytes > CHECKPOINT_LIMITS.maxBytes) {
    throw new CheckpointError('too-large', `checkpoint file would be ${fileBytes} bytes, above the ${CHECKPOINT_LIMITS.maxBytes} bound`)
  }
  const dir = dirname(filePath)
  const tmp = join(dir, `.${basename(filePath)}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`)
  try {
    await mkdir(dir, { recursive: true })
    const handle = await open(tmp, 'w')
    try {
      await handle.writeFile(file, 'utf8')
      await handle.sync()
    } finally {
      await handle.close()
    }
  } catch (error) {
    await rm(tmp, { force: true }).catch(() => undefined)
    throw new CheckpointError('io', `temporary checkpoint write failed: ${describe(error)}`)
  }
  try {
    await rename(tmp, filePath)
  } catch (error) {
    await rm(tmp, { force: true }).catch(() => undefined)
    throw new CheckpointError('io', `checkpoint rename failed: ${describe(error)}`)
  }
  try {
    const dirHandle = await open(dir, 'r')
    try {
      await dirHandle.sync()
    } finally {
      await dirHandle.close()
    }
  } catch {
  }
  const integrity = sealed.integrity
  if (integrity === undefined) throw new CheckpointError('invalid', 'sealed checkpoint carries no integrity record')
  return { path: filePath, bytes: fileBytes, checksum: integrity.checksum }
}

export async function readCheckpoint(filePath: string): Promise<WorkflowCheckpoint> {
  let info
  try {
    info = await stat(filePath)
  } catch (error) {
    throw new CheckpointError('io', `checkpoint stat failed: ${describe(error)}`)
  }
  if (!info.isFile()) throw new CheckpointError('io', `checkpoint path is not a regular file: ${filePath}`)
  if (info.size > CHECKPOINT_LIMITS.maxBytes) {
    throw new CheckpointError('too-large', `checkpoint file is ${info.size} bytes, above the ${CHECKPOINT_LIMITS.maxBytes} bound`)
  }
  let text: string
  try {
    text = await readFile(filePath, 'utf8')
  } catch (error) {
    throw new CheckpointError('io', `checkpoint read failed: ${describe(error)}`)
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    throw new CheckpointError('invalid', `checkpoint is not valid JSON: ${describe(error)}`)
  }
  const checkpoint = assertCheckpoint(parsed)
  const verdict = verifyCheckpointIntegrity(checkpoint)
  if (!verdict.ok) throw new CheckpointError('integrity', verdict.detail ?? 'checkpoint integrity verification failed')
  return checkpoint
}


export const CHECKPOINT_PRUNE_LIMITS = {
  retainMs: { default: 30 * 24 * 60 * 60 * 1000, min: 60_000 },
  resumeAgeMs: { default: 604_800_000 },
  minAgeMs: { default: 60 * 60 * 1000, min: 0 },
  maxFiles: { default: 128, min: 1 },
  maxScanEntries: 4_096,
} as const

export interface CheckpointPruneOptions {
  dir: string
  now?: number
  retainMs?: number
  resumeAgeMs?: number
  minAgeMs?: number
  maxFiles?: number
  maxScanEntries?: number
  dryRun?: boolean
}

export interface CheckpointPruneResult {
  dir: string
  dryRun: boolean
  removed: string[]
  kept: number
  failed: { path: string, reason: string }[]
  truncated: boolean
  error?: string
}

const CHECKPOINT_FILE_NAME = /^checkpoint-.+\.json$/
const CHECKPOINT_TEMP_NAME = /^\.checkpoint-.+\.json\.\d+\.[0-9a-f]+\.tmp$/

export async function pruneCheckpoints(options: CheckpointPruneOptions): Promise<CheckpointPruneResult> {
  const now = options.now ?? Date.now()
  const retainMs = boundDuration(options.retainMs, CHECKPOINT_PRUNE_LIMITS.retainMs.default, CHECKPOINT_PRUNE_LIMITS.retainMs.min)
  const resumeAgeMs = boundDuration(options.resumeAgeMs, CHECKPOINT_PRUNE_LIMITS.resumeAgeMs.default, 0)
  const minAgeMs = boundDuration(options.minAgeMs, CHECKPOINT_PRUNE_LIMITS.minAgeMs.default, CHECKPOINT_PRUNE_LIMITS.minAgeMs.min)
  const maxFiles = Math.max(CHECKPOINT_PRUNE_LIMITS.maxFiles.min, Math.trunc(options.maxFiles ?? CHECKPOINT_PRUNE_LIMITS.maxFiles.default))
  const maxScanEntries = Math.max(1, Math.trunc(options.maxScanEntries ?? CHECKPOINT_PRUNE_LIMITS.maxScanEntries))
  const result: CheckpointPruneResult = {
    dir: options.dir,
    dryRun: options.dryRun === true,
    removed: [],
    kept: 0,
    failed: [],
    truncated: false,
  }

  let names: string[]
  try {
    names = await readdir(options.dir)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return result
    return { ...result, error: `checkpoint directory is unreadable: ${describe(error)}` }
  }
  if (names.length > maxScanEntries) {
    result.truncated = true
    names = names.slice(0, maxScanEntries)
  }

  const checkpoints: { name: string, path: string, mtimeMs: number }[] = []
  const abandoned: { name: string, path: string, mtimeMs: number }[] = []
  for (const name of names) {
    const kind = checkpointNameKind(name)
    if (kind === undefined) continue
    const path = join(options.dir, name)
    let info
    try {
      info = await lstat(path)
    } catch {
      continue
    }
    if (!info.isFile()) continue
    const entry = { name, path, mtimeMs: info.mtimeMs }
    if (kind === 'temporary') abandoned.push(entry)
    else checkpoints.push(entry)
  }

  const remove = async (path: string): Promise<void> => {
    if (result.dryRun) {
      result.removed.push(path)
      return
    }
    try {
      await rm(path, { force: true })
      result.removed.push(path)
    } catch (error) {
      result.failed.push({ path, reason: describe(error) })
    }
  }

  for (const temporary of abandoned) {
    if (now - temporary.mtimeMs < minAgeMs) continue
    await remove(temporary.path)
  }

  checkpoints.sort((left, right) =>
    right.mtimeMs - left.mtimeMs || (left.name < right.name ? -1 : left.name > right.name ? 1 : 0),
  )
  const capApplies = !result.truncated
  for (const [index, entry] of checkpoints.entries()) {
    const ageMs = now - entry.mtimeMs
    if (ageMs < minAgeMs) {
      result.kept += 1
      continue
    }
    if (ageMs > retainMs || (capApplies && index >= maxFiles && ageMs > resumeAgeMs)) {
      await remove(entry.path)
      continue
    }
    result.kept += 1
  }
  return result
}

type CheckpointNameKind = 'checkpoint' | 'temporary'

function checkpointNameKind(name: string): CheckpointNameKind | undefined {
  if (CHECKPOINT_FILE_NAME.test(name)) return 'checkpoint'
  if (CHECKPOINT_TEMP_NAME.test(name)) return 'temporary'
  return undefined
}

function boundDuration(value: number | undefined, fallback: number, min: number): number {
  if (value === undefined || !Number.isFinite(value)) return fallback
  return Math.max(min, Math.trunc(value))
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
