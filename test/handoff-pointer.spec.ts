/**
 * One evidence rule, two handoffs.
 *
 * The report-side contract (`src/handoff/contract.ts`) and the block desk's
 * second check (`src/supervisor/checks.ts`) now ask the same question of the
 * same string. This file pins that agreement from both ends: the shared rule's
 * answer for one string, the contract's verdict on that string, the desk's
 * verdict on a four-line handoff carrying it, and the close that proceeds
 * anyway.
 *
 * The desk's consequence is deliberately not the contract's: prose is
 * downgraded and annotated, never vetoed, and only an empty row fails. Those
 * are asserted as behaviour, not described.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { BLOCK_LEDGER_VERSION } from '../src/block/index.js'
import type { BlockEntry, BlockRow, BlockTaskRow } from '../src/block/index.js'
import { resolveConfig } from '../src/config.js'
import {
  HANDOFF_ERRORS,
  UNVERIFIED_EVIDENCE_MARKER,
  assertHandoffContract,
  judgeEvidenceLine,
  judgeEvidenceText,
} from '../src/handoff/index.js'
import { runDeterministicChecks } from '../src/supervisor/checks.js'
import { runBlockSupervisor } from '../src/supervisor/index.js'

/* ------------------------------------------------------------------ ledger -- */

let ledgerDir = ''

beforeAll(() => {
  const scratch = join(process.cwd(), '.tmp')
  mkdirSync(scratch, { recursive: true })
  ledgerDir = mkdtempSync(join(scratch, 'handoff-pointer-'))
})

afterAll(() => {
  try { rmSync(ledgerDir, { recursive: true, force: true }) } catch { /* already gone */ }
})

/* ------------------------------------------------------------------- rows -- */

const CRITERION = '证据行有判据'

function blockOf(overrides: Partial<BlockEntry> = {}): BlockEntry {
  return {
    id: 'blk-1',
    title: '改证据判据',
    objective: '让接单台也看证据能否指回去',
    deliverable: '一个共用判据',
    acceptance: [CRITERION],
    writesPaths: ['src/supervisor'],
    dependsOn: [],
    execution: 'workflow',
    status: 'open',
    tasks: [],
    ...overrides,
  }
}

function rowOf(block: BlockEntry): BlockRow {
  const at = '2026-01-01T00:00:00.000Z'
  return {
    v: BLOCK_LEDGER_VERSION,
    id: 'row-1',
    sessionId: 'sess-pointer',
    objective: '让接单台也看证据能否指回去',
    splitHash: 'b'.repeat(64),
    approval: { kind: 'user', quote: '确认', at },
    blocks: [block],
    version: 1,
    createdAt: at,
    updatedAt: at,
    rowHash: '',
  }
}

function tasks(): BlockTaskRow[] {
  return [{
    id: 'blk-1-t1',
    title: '改 checks',
    objective: '共用判据',
    acceptanceCriteria: [CRITERION],
    writesPaths: ['src/supervisor/checks.ts'],
  }]
}

/** The artifact seam: every declared path exists, so only the evidence row varies. */
const exists = (): boolean => true

/** A four-line handoff whose second row is the one under test. */
function handoffWith(evidence: string): string {
  return [
    '做了什么：把证据判据抽成共用函数，两侧都调它',
    evidence,
    '没做：没有跑整仓测试',
    '下一步：等主分支验收',
  ].join('\n')
}

/** The catalogue key the shared rule answers with, flattened for a table. */
function codeOf(text: string): string {
  const judged = judgeEvidenceText(text)
  return judged.verifiable ? `verifiable:${Object.keys(judged.pointer)[0]}` : judged.code
}

/** How the contract reads the same string: marked `unverified` or not. */
function contractMarks(text: string): boolean {
  const contract = assertHandoffContract({
    conclusion: '结论',
    evidence: [text],
    openQuestions: ['未决'],
    nextSteps: ['下一步'],
  })
  return contract.evidence[0]!.unverified !== undefined
}

/* ------------------------------------------------------- the shared rule -- */

describe('the shared rule: what counts as evidence', () => {
  it('accepts a path, a command and a checkpoint id, and nothing else', () => {
    expect(codeOf('src/supervisor/checks.ts')).toBe('verifiable:path')
    expect(codeOf('src/supervisor/checks.ts:234')).toBe('verifiable:path')
    expect(codeOf('docs/ARCHITECTURE.md#L383-L434')).toBe('verifiable:path')
    expect(codeOf('npm test')).toBe('verifiable:command')
    expect(codeOf('git show HEAD:src/a.ts')).toBe('verifiable:command')
    expect(codeOf('run-9f3a2')).toBe('verifiable:checkpoint')
  })

  it('reads the same three prose claims as prose', () => {
    expect(codeOf('我跑过了')).toBe('EVIDENCE_NOT_VERIFIABLE')
    expect(codeOf('已验证')).toBe('EVIDENCE_NOT_VERIFIABLE')
    expect(codeOf('测试通过')).toBe('EVIDENCE_NOT_VERIFIABLE')
    expect(codeOf('')).toBe('EVIDENCE_EMPTY')
  })

  it('gives a path with an inline line its line number', () => {
    const judged = judgeEvidenceText('src/supervisor/checks.ts:234')
    expect(judged.verifiable).toBe(true)
    if (!judged.verifiable) return
    expect(judged.pointer.path).toBe('src/supervisor/checks.ts')
    expect(judged.pointer.line).toBe(234)
  })
})

/* ----------------------------------------------------------- contract side -- */

describe('the contract reads a string through the same rule', () => {
  it('marks exactly the strings the shared rule rejects', () => {
    const probes = [
      'src/supervisor/checks.ts',
      'npm test',
      'run-9f3a2',
      '我跑过了',
      '已验证',
      '测试通过',
    ]
    for (const probe of probes) {
      const rejected = codeOf(probe) === 'EVIDENCE_NOT_VERIFIABLE' || codeOf(probe) === 'EVIDENCE_EMPTY'
      expect(contractMarks(probe), probe).toBe(rejected)
    }
  })

  it('carries the shared reason, not a second copy of it', () => {
    const contract = assertHandoffContract({
      conclusion: '结论',
      evidence: ['我跑过了'],
      openQuestions: ['未决'],
      nextSteps: ['下一步'],
    })
    expect(contract.evidence[0]!.unverified!.reason.zh).toBe(HANDOFF_ERRORS.EVIDENCE_NOT_VERIFIABLE.zh)
  })
})

/* --------------------------------------------------------------- line side -- */

describe('the desk reads a whole evidence row', () => {
  it('takes a pointer that sits inside a sentence', () => {
    expect(judgeEvidenceLine('证据：src/supervisor/checks.ts:234 加了这条判据').verifiable).toBe(true)
    expect(judgeEvidenceLine('证据：npm test').verifiable).toBe(true)
    expect(judgeEvidenceLine('证据：读完了 blocks.jsonl，有一行；结论：接单台子可以用了').verifiable).toBe(true)
    expect(judgeEvidenceLine('Evidence: git show HEAD:src/a.ts').verifiable).toBe(true)
  })

  it('does not take a bare English word as a checkpoint id', () => {
    expect(judgeEvidenceLine('证据：我跑过了 unit test').verifiable).toBe(false)
    expect(judgeEvidenceLine('证据：已验证').verifiable).toBe(false)
    expect(judgeEvidenceLine('证据：测试通过').verifiable).toBe(false)
  })

  it('still takes a checkpoint id that looks like one', () => {
    const judged = judgeEvidenceLine('证据：run-9f3a2')
    expect(judged.verifiable).toBe(true)
    if (!judged.verifiable) return
    expect(judged.pointer.checkpoint).toBe('run-9f3a2')
  })
})

/* --------------------------------------------------------------- desk side -- */

describe('check 2 on the desk: downgrade, not veto', () => {
  it('passes a row that points back at something, silently', () => {
    const result = runDeterministicChecks({
      row: rowOf(blockOf()),
      block: blockOf(),
      handoff: handoffWith('证据：src/supervisor/checks.ts:239 是这条新判据'),
      tasks: tasks(),
      exists,
    })
    expect(result.failures).toEqual([])
    expect(result.ok).toBe(true)
    expect(result.warnings).toEqual([])
  })

  it('downgrades prose with the marker and the shared reason, and still passes', () => {
    const result = runDeterministicChecks({
      row: rowOf(blockOf()),
      block: blockOf(),
      handoff: handoffWith('证据：我跑过了整个测试集'),
      tasks: tasks(),
      exists,
    })
    expect(result.ok).toBe(true)
    expect(result.failures).toEqual([])
    expect(result.warnings).toHaveLength(1)
    const note = result.warnings[0]!
    expect(note).toContain(UNVERIFIED_EVIDENCE_MARKER)
    expect(note).toContain('我跑过了整个测试集')
    expect(note).toContain(HANDOFF_ERRORS.EVIDENCE_NOT_VERIFIABLE.zh)
    expect(note).not.toContain('\n')
  })

  it('still fails an empty evidence row', () => {
    const result = runDeterministicChecks({
      row: rowOf(blockOf()),
      block: blockOf(),
      handoff: handoffWith('证据：x'),
      tasks: tasks(),
      exists,
    })
    expect(result.ok).toBe(false)
    expect(result.failures.map(failure => failure.criterion)).toContain('证据')
    expect(result.warnings.filter(note => note.includes(UNVERIFIED_EVIDENCE_MARKER))).toEqual([])
  })

  it('leaves an old length-only handoff passing, with exactly one annotation', () => {
    // A four-line handoff written before the rule existed: real text, no pointer.
    const result = runDeterministicChecks({
      row: rowOf(blockOf()),
      block: blockOf(),
      handoff: [
        '做了什么：读完了账本，结论写出来了',
        '证据：读完了账本，有一行记录可以看',
        '没做：没有跑真机 soak',
        '下一步：等调度验收',
      ].join('\n'),
      tasks: tasks(),
      exists,
    })
    expect(result.ok).toBe(true)
    expect(result.failures).toEqual([])
    expect(result.warnings).toHaveLength(1)
    expect(result.warnings[0]).toContain(UNVERIFIED_EVIDENCE_MARKER)
    expect(result.warnings[0]).toContain('读完了账本，有一行记录可以看')
  })
})

/* ------------------------------------------------------------ close path -- */

describe('a downgraded row does not block the close', () => {
  it('settles the verdict instead of vetoing, and keeps the annotation in the answer', async () => {
    const block = blockOf()
    const outcome = await runBlockSupervisor({
      ctx: {} as never,
      config: resolveConfig({}),
      logger: { warn: () => {}, info: () => {} },
      agent: {} as never,
      row: rowOf(block),
      block,
      handoff: handoffWith('证据：我跑过了整个测试集'),
      tasks: tasks(),
      exists,
      // The judge is off for this case: what is under test is the deterministic
      // gate letting the close through, not the model's reading of it.
      judge: false,
      dir: ledgerDir,
    })
    expect(outcome.outcome).toBe('skipped')
    expect(outcome.verdict.outcome).not.toBe('veto')
    expect(outcome.warnings.join('\n')).toContain(UNVERIFIED_EVIDENCE_MARKER)
    const written = readFileSync(join(ledgerDir, 'verdicts.jsonl'), 'utf8')
      .split('\n')
      .filter(line => line.trim() !== '')
      .map(line => JSON.parse(line) as { outcome: string })
    expect(written).toHaveLength(1)
    expect(written[0]!.outcome).toBe('skipped')
  })
})

describe('a checkpoint id has to look like one', () => {
  it('does not take a bare word as an id', () => {
    // Two ASCII words are read as a command, which is the boundary this rule states
    // rather than hides; a single word is nobody's command and nobody's id.
    for (const line of ['证据：done', '证据：tests', '证据：passed']) {
      expect(judgeEvidenceLine(line).verifiable, line).toBe(false)
    }
  })

  it('does not take a bare number or a day as an id', () => {
    expect(judgeEvidenceLine('证据：117 tests passed').verifiable).toBe(false)
    expect(judgeEvidenceLine('证据：2026-12-14 的日志').verifiable).toBe(false)
    expect(judgeEvidenceLine('证据：2026-12-14').verifiable).toBe(false)
  })

  it('still takes the ids this repository actually writes', () => {
    for (const id of ['run-7', 'wf-12', '12ab0ee9cb9d50', 'deadbeef', 'v1.3.0']) {
      expect(judgeEvidenceLine('证据：' + id).verifiable, id).toBe(true)
    }
  })
})

describe('check 2 needs four rows to read', () => {
  const threeRows = ['做了什么：读完了账本', 'src/supervisor/checks.ts:239', '下一步：等调度验收'].join('\n')

  it('fails a handoff that dropped the evidence row, even when row two looks like a pointer', () => {
    const result = runDeterministicChecks({
      row: rowOf(blockOf()), block: blockOf(), handoff: threeRows, tasks: tasks(), exists,
    })
    expect(result.ok).toBe(false)
    expect(result.failures.map(failure => failure.criterion)).toContain('交接行数')
  })

  it('fails a handoff with an extra row for the same reason', () => {
    const result = runDeterministicChecks({
      row: rowOf(blockOf()), block: blockOf(),
      handoff: ['做了什么：读完了', '证据：src/supervisor/checks.ts:239', '没做：无', '下一步：等验收', '附注：多写一行'].join('\n'),
      tasks: tasks(), exists,
    })
    expect(result.ok).toBe(false)
    expect(result.failures.map(failure => failure.criterion)).toContain('交接行数')
  })

  it('still passes the four-row handoff it always passed', () => {
    const result = runDeterministicChecks({
      row: rowOf(blockOf()), block: blockOf(),
      handoff: ['做了什么：读完了', '证据：src/supervisor/checks.ts:239', '没做：无', '下一步：等验收'].join('\n'),
      tasks: tasks(), exists,
    })
    expect(result.failures.map(failure => failure.criterion)).not.toContain('交接行数')
  })
})
