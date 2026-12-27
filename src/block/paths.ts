
import { homedir } from 'node:os'
import { join } from 'node:path'

export const BLOCK_LEDGER_DIR_ENV = 'DSH_WORKFLOW_BLOCK_LEDGER_DIR' as const

export const BLOCKS_FILE = 'blocks.jsonl' as const

export const VERDICTS_FILE = 'verdicts.jsonl' as const

export interface BlockLedgerOptions {
  dir?: string | undefined
}

export function blockLedgerDir(options: BlockLedgerOptions = {}): string {
  if (options.dir !== undefined && options.dir.trim() !== '') return options.dir
  const override = process.env[BLOCK_LEDGER_DIR_ENV]
  if (override !== undefined && override.trim() !== '') return override
  const home = process.env.DSH_HOME
  const base = home !== undefined && home.trim() !== '' ? home : join(homedir(), '.dsh')
  return join(base, 'taskboards', 'dsh-workflow')
}

export function blocksFile(options: BlockLedgerOptions = {}): string {
  return join(blockLedgerDir(options), BLOCKS_FILE)
}

export function verdictsFile(options: BlockLedgerOptions = {}): string {
  return join(blockLedgerDir(options), VERDICTS_FILE)
}
