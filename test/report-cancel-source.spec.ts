/**
 * 取消来源：谁按下的取消，产物里读得出来 / the artifact says who stopped the run.
 *
 * A cancelled run is one word — `cancelled` in `errors[]` / `incomplete[]`, a
 * `failed` or `partial` status — but it is three different events: the plugin was
 * unloaded under the run (an environment accident: re-drive it), the caller
 * stopped it on purpose (a decision: do not), or the deadline fired. The run
 * already separates them in `src/run.ts` (`state.disposed` / `state.unloadedAt` /
 * `timedOut`), and `settle()` writes the answer to `report.stop.cause`; this file
 * pins both halves of the contract that makes that separation usable:
 *
 * 1. **The source is readable from the artifact.** `report.stop.cause` carries it
 *    as data, and the audit tail — the layer attached for every non-completed run
 *    (`src/index.ts`) — prints it as its own row. A reader does not have to parse
 *    the stop sentence back into an enum.
 * 2. **Nothing else moves with it.** The distinction may not leak into the lines
 *    `src/carryover.ts` parses out of an earlier round, and it may not change the
 *    status: `cancelled` stays the single failure category it always was. The one
 *    line that does differ between the two records is the round-70 stop sentence
 *    (`src/report.ts:1053`), which names the cause in everyday words on purpose.
 *
 * Boundaries: the real `failureReport`, the real `renderReport`, the real
 * `renderAuditTrail`. No engine, no model, no clock, no filesystem.
 */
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

/**
 * One base record, so the two fixtures differ in exactly one field.
 *
 * `stop` is written by `src/run.ts` *after* validation (see `settle()`), which is
 * why it is added here rather than handed to `failureReport`. Keeping the message
 * and the phase identical is the point: whatever the test observes afterwards is
 * the carrier's doing, not a second wording change.
 */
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

/** The line prefixes `src/carryover.ts` reads an earlier round back by. */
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

    // 1. The structured record. This is the part a later reader — the read-only
    //    report tool, an exporter, a re-drive decision — can branch on.
    expect(unloaded.stop?.cause).toBe('unloaded')
    expect(caller.stop?.cause).toBe('caller')

    // 2. The audit tail, which is what a non-completed run actually shows. Two
    //    records that used to read the same now name different actors.
    const en = { unloaded: renderAuditTrail(unloaded), caller: renderAuditTrail(caller) }
    expect(en.unloaded).toContain('Stop cause: unloaded')
    expect(en.caller).toContain('Stop cause: caller')
    expect(en.unloaded).not.toContain('Stop cause: caller')
    expect(en.caller).not.toContain('Stop cause: unloaded')

    const zh = { unloaded: renderAuditTrail(unloaded, 'zh'), caller: renderAuditTrail(caller, 'zh') }
    expect(zh.unloaded).toContain('停下原因：插件被卸载')
    expect(zh.caller).toContain('停下原因：调用方取消')

    // 3. Status semantics are untouched: both are still one `cancelled` failure,
    //    and the run-level status is the same word for both.
    expect(unloaded.status).toBe('failed')
    expect(caller.status).toBe('failed')
    expect(unloaded.errors[0]?.category).toBe('cancelled')
    expect(caller.errors[0]?.category).toBe('cancelled')
  })

  it('changes exactly the stop sentence, and no line carry-over parses', () => {
    const unloadedText = renderReport(stopped('unloaded'))
    const callerText = renderReport(stopped('caller'))

    // The comparison is controlled: the two records differ in `stop.cause` alone.
    const unloadedLines = unloadedText.split('\n')
    const callerLines = callerText.split('\n')
    expect(callerLines).toHaveLength(unloadedLines.length)

    const differing = unloadedLines.filter((line, index) => line !== callerLines[index])
    expect(differing).toHaveLength(1)
    // That one line is the round-70 stop sentence, which exists to name the cause
    // in plain language. It is not an addition of this change and it is not
    // reachable by `src/carryover.ts`.
    expect(differing[0]).toMatch(/^Stop: /)
    expect(parsedLines(callerText)).toEqual(parsedLines(unloadedText))
    // The prefixes are really there, so the equality above is not two empty lists.
    expect(parsedLines(unloadedText).length).toBeGreaterThan(0)
  })
})
