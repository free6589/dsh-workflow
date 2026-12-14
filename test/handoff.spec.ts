import { describe, expect, it } from 'vitest'
import { resolveConfig } from '../src/config.js'
import {
  HANDOFF_ERRORS,
  HandoffContractError,
  assertHandoffContract,
  isHandoffContract,
  renderHandoff,
  renderHandoffSection,
} from '../src/handoff/index.js'
import { quoteIsAssertion } from '../src/block/approval.js'
import type { HandoffContract } from '../src/handoff/index.js'
import { assertWorkflowReport, renderReport } from '../src/report.js'
import { maxTotalAgentsFor } from '../src/script.js'

const config = resolveConfig({ maxConcurrency: 2, maxTasks: 6 })
const OBJECTIVE = 'Ship the verified result'

function validContract(): HandoffContract {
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

describe('handoff contract: four lines pass', () => {
  it('accepts a complete contract with checksum evidence', () => {
    const contract = assertHandoffContract(validContract())
    expect(contract.conclusion).toBe('The handoff contract renders and validates.')
    expect(contract.evidence).toHaveLength(1)
  })

  it('accepts a line-number-only evidence pointer', () => {
    const contract = assertHandoffContract({
      ...validContract(),
      evidence: [{ path: 'src/report.ts', line: 911 }],
    })
    expect(contract.evidence[0]!.line).toBe(911)
  })

  it('accepts a checkpoint path with checksum and line', () => {
    expect(isHandoffContract({
      ...validContract(),
      evidence: [{ path: '/tmp/checkpoints/run-7.json', checksum: '0123456789abcdef', line: 12 }],
    })).toBe(true)
  })
})

describe('handoff contract: missing rows are rejected', () => {
  it('rejects a missing conclusion with a bilingual error', () => {
    try {
      assertHandoffContract({ ...validContract(), conclusion: '   ' })
      expect.unreachable('missing conclusion must fail closed')
    } catch (error) {
      expect(error).toBeInstanceOf(HandoffContractError)
      const contractError = error as HandoffContractError
      expect(contractError.field).toBe('handoff.conclusion')
      expect(contractError.zh).toContain('结论')
      expect(contractError.en).toContain('conclusion')
      expect(contractError.message).toContain(HANDOFF_ERRORS.MISSING_CONCLUSION.zh)
      expect(contractError.message).toContain(HANDOFF_ERRORS.MISSING_CONCLUSION.en)
    }
  })

  it('rejects missing evidence with a bilingual error', () => {
    try {
      assertHandoffContract({ ...validContract(), evidence: [] })
      expect.unreachable('missing evidence must fail closed')
    } catch (error) {
      expect(error).toBeInstanceOf(HandoffContractError)
      const contractError = error as HandoffContractError
      expect(contractError.field).toBe('handoff.evidence')
      expect(contractError.message).toContain(HANDOFF_ERRORS.MISSING_EVIDENCE.zh)
      expect(contractError.message).toContain(HANDOFF_ERRORS.MISSING_EVIDENCE.en)
    }
  })

  it('rejects missing open questions with a bilingual error', () => {
    try {
      assertHandoffContract({ ...validContract(), openQuestions: [] })
      expect.unreachable('missing open questions must fail closed')
    } catch (error) {
      expect(error).toBeInstanceOf(HandoffContractError)
      expect((error as HandoffContractError).field).toBe('handoff.openQuestions')
      expect((error as Error).message).toContain(HANDOFF_ERRORS.MISSING_OPEN_QUESTIONS.zh)
      expect((error as Error).message).toContain(HANDOFF_ERRORS.MISSING_OPEN_QUESTIONS.en)
    }
  })

  it('rejects missing next steps with a bilingual error', () => {
    try {
      assertHandoffContract({ ...validContract(), nextSteps: [] })
      expect.unreachable('missing next steps must fail closed')
    } catch (error) {
      expect(error).toBeInstanceOf(HandoffContractError)
      expect((error as HandoffContractError).field).toBe('handoff.nextSteps')
      expect((error as Error).message).toContain(HANDOFF_ERRORS.MISSING_NEXT_STEPS.zh)
      expect((error as Error).message).toContain(HANDOFF_ERRORS.MISSING_NEXT_STEPS.en)
    }
  })
})

describe('handoff contract: unverifiable evidence is marked, not dropped', () => {
  it('keeps bare prose and marks it unverified', () => {
    const contract = assertHandoffContract({
      ...validContract(),
      evidence: [{ path: 'somebody said it works' }],
    })
    expect(contract.evidence).toHaveLength(1)
    const pointer = contract.evidence[0]!
    expect(pointer.path).toBeUndefined()
    expect(pointer.unverified).toBeDefined()
    expect(pointer.unverified!.raw).toBe('path=somebody said it works')
    expect(pointer.unverified!.reason.zh).toBe(HANDOFF_ERRORS.EVIDENCE_NOT_VERIFIABLE.zh)
    expect(pointer.unverified!.reason.en).toBe(HANDOFF_ERRORS.EVIDENCE_NOT_VERIFIABLE.en)
  })

  it('accepts a file path without checksum or line as a pointer', () => {
    const contract = assertHandoffContract({
      ...validContract(),
      evidence: [{ path: 'src/report.ts' }],
    })
    expect(contract.evidence[0]!.path).toBe('src/report.ts')
    expect(contract.evidence[0]!.unverified).toBeUndefined()
  })

  it('marks a malformed checksum unverified instead of failing the contract', () => {
    const contract = assertHandoffContract({
      ...validContract(),
      evidence: [{ path: 'src/report.ts', checksum: 'not-hex!!' }],
    })
    expect(contract.evidence[0]!.unverified!.reason.zh).toBe(HANDOFF_ERRORS.EVIDENCE_CHECKSUM_MALFORMED.zh)
    expect(isHandoffContract(contract)).toBe(true)
  })
})

describe('handoff render: fixed four lines, bilingual', () => {
  it('renders four labelled lines in order (zh)', () => {
    const lines = renderHandoff(validContract(), 'zh').split('\n')
    expect(lines).toHaveLength(4)
    expect(lines[0]).toMatch(/^结论：/)
    expect(lines[1]).toMatch(/^证据指针：/)
    expect(lines[2]).toMatch(/^未决问题：/)
    expect(lines[3]).toMatch(/^下一步：/)
  })

  it('renders four labelled lines in order (en)', () => {
    const lines = renderHandoff(validContract(), 'en').split('\n')
    expect(lines).toHaveLength(4)
    expect(lines[0]).toMatch(/^Conclusion:/)
    expect(lines[1]).toMatch(/^Evidence:/)
    expect(lines[2]).toMatch(/^Open questions:/)
    expect(lines[3]).toMatch(/^Next steps:/)
  })

  it('renders the section wrapper with the contract lines', () => {
    const section = renderHandoffSection(validContract(), 'zh')
    expect(section).toContain('交接契约：')
    expect(section).toContain('结论：')
    expect(section).toContain('checkpoints/run-1.json')
  })
})

describe('report: handoff block is appended without changing the main flow', () => {
  it('renders all four handoff rows (zh and en)', () => {
    const report = assertWorkflowReport(validReport(), OBJECTIVE, config)
    const contract = validContract()
    const text = renderReport(report, { handoff: contract, handoffEn: contract })
    expect(text).toContain('DSH Workflow: COMPLETED')
    expect(text).toContain('交接契约：')
    expect(text).toContain('结论：')
    expect(text).toContain('证据指针：')
    expect(text).toContain('未决问题：')
    expect(text).toContain('下一步：')
    expect(text).toContain('Handoff:')
    expect(text).toContain('Conclusion:')
  })

  it('renders no handoff block when no contract is attached', () => {
    const report = assertWorkflowReport(validReport(), OBJECTIVE, config)
    const text = renderReport(report)
    expect(text).toContain('DSH Workflow: COMPLETED')
    expect(text).not.toContain('交接契约：')
    expect(text).not.toContain('Handoff:')
  })
})

describe('an over-limit field is not called missing', () => {
  it('says the evidence list is too long, not that it is absent', () => {
    let caught: unknown
    try {
      assertHandoffContract({
        ...validContract(),
        evidence: Array.from({ length: 33 }, (_, index) => 'src/a' + String(index) + '.ts:1'),
      })
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(HandoffContractError)
    const failure = caught as HandoffContractError
    expect(failure.zh).toContain(HANDOFF_ERRORS.TOO_MANY_ITEMS.zh)
    expect(failure.zh).not.toContain(HANDOFF_ERRORS.MISSING_EVIDENCE.zh)
    expect(failure.field).toBe('handoff.evidence')
  })

  it('says a conclusion is too long, not that it is absent', () => {
    let caught: unknown
    try {
      assertHandoffContract({ ...validContract(), conclusion: 'x'.repeat(4001) })
    } catch (error) {
      caught = error
    }
    const failure = caught as HandoffContractError
    expect(failure.zh).toContain(HANDOFF_ERRORS.TOO_LONG_TEXT.zh)
    expect(failure.zh).not.toContain(HANDOFF_ERRORS.MISSING_CONCLUSION.zh)
  })

  it('bounds a reason a caller wrote, the way it bounds every other string', () => {
    const contract = assertHandoffContract({
      ...validContract(),
      evidence: [{ unverified: { raw: 'whatever', reason: { zh: '很'.repeat(5000), en: 'x'.repeat(5000) } } }],
    })
    const first = contract.evidence[0]
    expect(first).toBeDefined()
    const carried = (first as { unverified: { reason: { zh: string, en: string } } }).unverified
    expect(carried.reason.zh.length).toBeLessThanOrEqual(601)
    expect(carried.reason.en.length).toBeLessThanOrEqual(601)
  })
})

describe('a quote has to be said, not merely contained', () => {
  it('refuses a negation that merely contains the approval word', () => {
    for (const [message, quote] of [
      ['先别确认', '确认'],
      ['不确认', '确认'],
      ['我不确认', '确认'],
      ['不要开工', '开工'],
      ['我不会确认', '确认'],
      ["don't proceed", 'proceed'],
    ] as const) {
      expect(quoteIsAssertion(message, quote), message).toBe(false)
    }
  })

  it('refuses a question that contains it', () => {
    expect(quoteIsAssertion('你确认过了吗？', '确认')).toBe(false)
    expect(quoteIsAssertion('确认？', '确认')).toBe(false)
  })

  it('still reads a real nod, including one with a question after it', () => {
    expect(quoteIsAssertion('确认', '确认')).toBe(true)
    expect(quoteIsAssertion('没问题，确认', '确认')).toBe(true)
    expect(quoteIsAssertion('确认。还要我做别的吗？', '确认')).toBe(true)
    expect(quoteIsAssertion('好的，开工', '好的，开工')).toBe(true)
  })
})
