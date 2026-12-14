import { describe, expect, it } from 'vitest'
import { resolveConfig } from '../src/config.js'
import {
  HANDOFF_ERRORS,
  UNVERIFIED_EVIDENCE_MARKER,
  assertHandoffContract,
  handoffUnverifiedPointers,
  renderHandoff,
  renderHandoffSection,
} from '../src/handoff/index.js'
import type { HandoffContract } from '../src/handoff/index.js'
import { assertWorkflowReport, renderReport } from '../src/report.js'
import { maxTotalAgentsFor } from '../src/script.js'

const config = resolveConfig({ maxConcurrency: 2, maxTasks: 6 })
const OBJECTIVE = 'Ship the verified result'

/** A contract whose evidence is a plain pointer, so one field can be varied per test. */
function contractWith(evidence: unknown[]): Record<string, unknown> {
  return {
    conclusion: 'The handoff names something the next agent can open.',
    evidence,
    openQuestions: ['Does the next runner need the old checkpoint layout?'],
    nextSteps: ['Open the pointer, then continue the task.'],
  }
}

function degrade(evidence: unknown[]): HandoffContract['evidence'][number]['unverified'] {
  const contract = assertHandoffContract(contractWith(evidence))
  expect(contract.evidence).toHaveLength(1)
  return contract.evidence[0]!.unverified
}

function legacyContract(): HandoffContract {
  return {
    conclusion: 'The handoff contract renders and validates.',
    evidence: [{ path: 'checkpoints/run-1.json', checksum: 'abcdef1234567890' }],
    openQuestions: ['Does the next runner need the old checkpoint layout?'],
    nextSteps: ['Read the contract, then continue the task.'],
  }
}

function validReport(): Record<string, unknown> {
  return {
    schemaVersion: 'dsh-workflow/v1',
    status: 'completed',
    objective: OBJECTIVE,
    plan: {
      source: 'caller',
      tasks: [{
        id: 'a',
        title: 'Task a',
        objective: 'Do a',
        expectedOutput: 'Output a',
        acceptanceCriteria: ['a works'],
        context: '',
        constraints: [],
      }],
      error: '',
    },
    tasks: [{
      id: 'a',
      title: 'Task a',
      objective: 'Do a',
      expectedOutput: 'Output a',
      acceptanceCriteria: ['a works'],
      context: '',
      constraints: [],
      status: 'verified',
      attempts: [{
        attempt: 1,
        execution: {
          summary: 'done',
          status: 'completed',
          deliverables: [{ description: 'file', locator: 'file:///tmp/out' }],
          evidence: [{ claim: 'implemented', source: 'src/index.ts' }],
          testsRun: [{ command: 'npm test', status: 'passed', detail: 'ok' }],
          filesChanged: ['src/index.ts'],
          uncertainties: [],
        },
        verification: {
          verdict: 'pass',
          criteria: [{ criterion: 'a works', met: true, evidence: 'verified a works' }],
          checkedEvidence: [{ kind: 'file', locator: 'file:///tmp/out', finding: 'observed' }],
          commandsRun: [{ command: 'npm test', status: 'passed', detail: 'ok' }],
          issues: [],
          confidence: 'high',
        },
        passed: true,
        error: '',
      }],
      error: '',
    }],
    confirmed: [{ taskId: 'a', criterion: 'a works', evidence: 'verified a works' }],
    incomplete: [],
    errors: [],
    uncertainties: [],
    limits: {
      maxConcurrency: 2,
      maxRetries: 1,
      maxTasks: 6,
      maxTotalAgents: maxTotalAgentsFor(1, 1),
    },
  }
}

describe('handoff evidence: a pointer that leads back is accepted', () => {
  it('accepts a checkpoint path with a checksum', () => {
    const contract = assertHandoffContract(contractWith([
      { path: 'checkpoints/run-7.json', checksum: '0123456789abcdef' },
    ]))
    expect(contract.evidence[0]).toEqual({ path: 'checkpoints/run-7.json', checksum: '0123456789abcdef' })
    expect(handoffUnverifiedPointers(contract)).toEqual([])
  })

  it('accepts a bare artifact path: the next agent can open it', () => {
    const contract = assertHandoffContract(contractWith([{ path: 'src/report.ts' }]))
    expect(contract.evidence[0]).toEqual({ path: 'src/report.ts' })
  })

  it('reads the line out of the `path:12` and `path#L12` spellings this repo already uses', () => {
    const contract = assertHandoffContract(contractWith(['src/report.ts:911', 'src/report.ts#L911-L940']))
    expect(contract.evidence[0]).toEqual({ path: 'src/report.ts', line: 911 })
    expect(contract.evidence[1]).toEqual({ path: 'src/report.ts', line: 911 })
  })

  it('accepts a command that can be run again', () => {
    const contract = assertHandoffContract(contractWith([{ command: 'npm test' }, 'git show HEAD:src/report.ts']))
    expect(contract.evidence[0]).toEqual({ command: 'npm test' })
    expect(contract.evidence[1]).toEqual({ command: 'git show HEAD:src/report.ts' })
  })

  it('accepts a checkpoint identifier', () => {
    const contract = assertHandoffContract(contractWith([{ checkpoint: 'run-7' }, '12ab0ee9cb9d50']))
    expect(contract.evidence[0]).toEqual({ checkpoint: 'run-7' })
    expect(contract.evidence[1]).toEqual({ checkpoint: '12ab0ee9cb9d50' })
  })

  it('never reads the filesystem: a path that does not exist is still a pointer', () => {
    const contract = assertHandoffContract(contractWith([{ path: '/no/such/place/anywhere.json' }]))
    expect(contract.evidence[0]!.unverified).toBeUndefined()
  })
})

describe('handoff evidence: prose is marked, not counted', () => {
  it('marks a Chinese claim that points at nothing', () => {
    const note = degrade(['我跑过了'])
    expect(note).toBeDefined()
    expect(note!.raw).toBe('我跑过了')
    expect(note!.reason).toEqual(HANDOFF_ERRORS.EVIDENCE_NOT_VERIFIABLE)
  })

  it('marks “已验证” and a count claim: no path, no command, no checkpoint', () => {
    expect(degrade(['已验证'])!.reason.zh).toBe(HANDOFF_ERRORS.EVIDENCE_NOT_VERIFIABLE.zh)
    expect(degrade(['117 tests passed'])!.reason.zh).toBe(HANDOFF_ERRORS.EVIDENCE_NOT_VERIFIABLE.zh)
    expect(degrade(['测试通过'])!.reason.zh).toBe(HANDOFF_ERRORS.EVIDENCE_NOT_VERIFIABLE.zh)
  })

  it('reads an ASCII two-word phrase as a command: the structural boundary, stated', () => {
    // `tests passed` and `npm test` have the same shape: a program name and one word
    // after it. Structure cannot separate a claim from a command here, and this
    // judgement refuses to read the filesystem or carry a word list. The cost is
    // stated rather than hidden: a declarer who means the claim points at its source.
    expect(degrade(['tests passed'])).toBeUndefined()
    expect(degrade(['npm test'])).toBeUndefined()
  })

  it('marks prose written into the path field', () => {
    expect(degrade([{ path: 'somebody said it works' }])!.raw).toBe('path=somebody said it works')
  })

  it('marks a non-pointer entry of another type', () => {
    expect(degrade([42])!.reason.zh).toBe(HANDOFF_ERRORS.EVIDENCE_NOT_VERIFIABLE.zh)
  })

  it('marks an entry that names two targets', () => {
    expect(degrade([{ path: 'src/report.ts', command: 'npm test' }])!.reason.zh)
      .toBe(HANDOFF_ERRORS.EVIDENCE_MULTIPLE_TARGETS.zh)
  })

  it('marks a line number that locates nothing', () => {
    expect(degrade([{ path: 'src/report.ts', line: 0 }])!.reason.zh)
      .toBe(HANDOFF_ERRORS.EVIDENCE_LINE_MALFORMED.zh)
    expect(degrade([{ path: 'src/report.ts', line: 1.5 }])!.reason.zh)
      .toBe(HANDOFF_ERRORS.EVIDENCE_LINE_MALFORMED.zh)
  })

  it('marks an empty pointer', () => {
    expect(degrade([''])).toBeDefined()
    expect(degrade([''])!.reason.zh).toBe(HANDOFF_ERRORS.EVIDENCE_EMPTY.zh)
    expect(degrade([{}])!.reason.zh).toBe(HANDOFF_ERRORS.EVIDENCE_EMPTY.zh)
  })
})

describe('handoff contract: the evidence row itself still fails closed', () => {
  it('rejects a missing or empty evidence row', () => {
    for (const evidence of [undefined, [], 'npm test']) {
      try {
        assertHandoffContract({ ...contractWith([{ path: 'src/report.ts' }]), evidence })
        expect.unreachable('an empty evidence row must fail closed')
      } catch (error) {
        expect((error as Error).message).toContain(HANDOFF_ERRORS.MISSING_EVIDENCE.zh)
        expect((error as Error).message).toContain(HANDOFF_ERRORS.MISSING_EVIDENCE.en)
      }
    }
  })
})

describe('handoff render: the downgrade is visible in the text', () => {
  it('prints the marker and the reason on the evidence line (zh)', () => {
    const contract = assertHandoffContract(contractWith([{ path: 'src/report.ts' }, '我跑过了']))
    const lines = renderHandoff(contract, 'zh').split('\n')
    expect(lines).toHaveLength(4)
    expect(lines[1]).toMatch(/^证据指针：/)
    expect(lines[1]).toContain('src/report.ts')
    expect(lines[1]).toContain(`${UNVERIFIED_EVIDENCE_MARKER} 我跑过了`)
    expect(lines[1]).toContain(HANDOFF_ERRORS.EVIDENCE_NOT_VERIFIABLE.zh)
  })

  it('prints the marker with the English reason (en)', () => {
    const contract = assertHandoffContract(contractWith(['我跑过了']))
    const lines = renderHandoff(contract, 'en').split('\n')
    expect(lines).toHaveLength(4)
    expect(lines[1]).toMatch(/^Evidence: /)
    expect(lines[1]).toContain(`${UNVERIFIED_EVIDENCE_MARKER} 我跑过了`)
    expect(lines[1]).toContain(HANDOFF_ERRORS.EVIDENCE_NOT_VERIFIABLE.en)
  })

  it('renders a command and a checkpoint id so they can be followed', () => {
    const contract = assertHandoffContract(contractWith([{ command: 'npm test' }, { checkpoint: 'run-7', checksum: 'abcdef1234' }]))
    const evidence = renderHandoff(contract, 'zh').split('\n')[1]!
    expect(evidence).toContain('$ npm test')
    expect(evidence).toContain('checkpoint run-7 — checksum abcdef1234')
    expect(evidence).not.toContain(UNVERIFIED_EVIDENCE_MARKER)
  })

  it('shows the marker in the section the report appends', () => {
    const contract = assertHandoffContract(contractWith(['已验证']))
    expect(renderHandoffSection(contract, 'zh')).toContain(UNVERIFIED_EVIDENCE_MARKER)
  })

  it('keeps a report with weak evidence readable and labelled', () => {
    const report = assertWorkflowReport(validReport(), OBJECTIVE, config)
    const contract = assertHandoffContract(contractWith(['已验证']))
    const text = renderReport(report, { handoff: contract, handoffEn: contract })
    expect(text).toContain('交接契约：')
    expect(text).toContain(UNVERIFIED_EVIDENCE_MARKER)
    expect(text).toContain('DSH Workflow: COMPLETED')
  })
})

describe('handoff: a contract written before the annotation existed still reads and renders', () => {
  it('validates the old shape unchanged', () => {
    const contract = assertHandoffContract(legacyContract())
    expect(contract).toEqual(legacyContract())
    expect(handoffUnverifiedPointers(contract)).toEqual([])
  })

  it('renders the old shape byte for byte: no marker appears', () => {
    const text = renderHandoff(legacyContract(), 'zh')
    expect(text).toBe([
      '结论：The handoff contract renders and validates.',
      '证据指针：checkpoints/run-1.json — checksum abcdef1234567890',
      '未决问题：Does the next runner need the old checkpoint layout?',
      '下一步：Read the contract, then continue the task.',
    ].join('\n'))
    expect(text).not.toContain(UNVERIFIED_EVIDENCE_MARKER)
  })

  it('is stable: validating a validated contract changes nothing', () => {
    const weak = assertHandoffContract(contractWith([{ path: 'somebody said it works' }, 'npm test']))
    expect(assertHandoffContract(weak)).toEqual(weak)
  })
})
