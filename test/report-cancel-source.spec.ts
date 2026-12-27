import { describe, expect, it } from 'vitest'
import { resolveConfig } from '../src/config.js'
import { renderAuditTrail } from '../src/report-audit.js'
import { failureReport, renderReport } from '../src/report.js'
import type { WorkflowReport } from '../src/types.js'

const OBJECTIVE = '把这一批接口的失败原因归类，并给出可执行的修复顺序'

const CONFIG = resolveConfig({
  maxConcurrency: 3,
  maxTasks: 8,
  timeoutMs: 900_000,
  childTimeoutMs: 120_000,
  roles: {
    planner: [{ model: 'p1' }],
    worker: [{ model: 'w1' }],
    verifier: [{ model: 'v1' }],
    supervisor: [{ model: 's1' }],
    synthesizer: [{ model: 'y1' }],
  },
})

function stopped(cause: 'unloaded' | 'caller'): WorkflowReport {
  const base = failureReport(
    OBJECTIVE,
    CONFIG,
    'Cancelled',
    'the run was stopped in the middle of its work',
    'cancelled',
  )
  return { ...base, stop: { cause } }
}

const PARSED_PREFIXES = ['DSH Workflow: ', 'Objective:', 'Confirmed evidence:', 'Incomplete:', 'Uncertainties:', 'Final answer:']
const TASK_ROW = /^- \S+: (verified|failed|blocked) \(\d+ attempts?\) — /

function parsedLines(text: string): string[] {
  return text
    .split('\n')
    .filter(line => PARSED_PREFIXES.some(prefix => line.startsWith(prefix)) || TASK_ROW.test(line))
}

describe('who stopped the run: the report says it, the parsed view does not move', () => {
  it('separates a plugin unload from a caller stop in the artifact', () => {
    const unloaded = stopped('unloaded')
    const caller = stopped('caller')

    expect(unloaded.stop?.cause).toBe('unloaded')
    expect(caller.stop?.cause).toBe('caller')

    const en = { unloaded: renderAuditTrail(unloaded), caller: renderAuditTrail(caller) }
    expect(en.unloaded).toContain('Stop cause: unloaded')
    expect(en.caller).toContain('Stop cause: caller')
    expect(en.unloaded).not.toContain('Stop cause: caller')
    expect(en.caller).not.toContain('Stop cause: unloaded')

    const zh = { unloaded: renderAuditTrail(unloaded, 'zh'), caller: renderAuditTrail(caller, 'zh') }
    expect(zh.unloaded).toContain('停下原因：插件被卸载')
    expect(zh.caller).toContain('停下原因：调用方取消')

    expect(unloaded.status).toBe('failed')
    expect(caller.status).toBe('failed')
    expect(unloaded.errors[0]?.category).toBe('cancelled')
    expect(caller.errors[0]?.category).toBe('cancelled')
  })

  it('changes exactly the stop sentence, and no line carry-over parses', () => {
    const unloadedText = renderReport(stopped('unloaded'))
    const callerText = renderReport(stopped('caller'))

    const unloadedLines = unloadedText.split('\n')
    const callerLines = callerText.split('\n')
    expect(callerLines).toHaveLength(unloadedLines.length)

    const differing = unloadedLines.filter((line, index) => line !== callerLines[index])
    expect(differing).toHaveLength(1)
    expect(differing[0]).toMatch(/^Stop: /)
    expect(parsedLines(callerText)).toEqual(parsedLines(unloadedText))
    expect(parsedLines(unloadedText).length).toBeGreaterThan(0)
  })
})
