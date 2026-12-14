import { describe, expect, it } from 'vitest'
import { BackgroundRuns, CROSS_RUN_WARNING_LIMIT, declaredWritePaths } from '../src/background.js'

/**
 * Cross-run write isolation (P1-8), at the registry.
 *
 * The script's pool (`mapLimitIsolated` in `src/script-parts/waves.ts`) serializes
 * tasks whose declared write paths overlap **inside one run**. Two runs share the
 * same working directory and, before this, nothing host-side looked at the other
 * run's plan: two `dsh_workflow` calls could write one file at the same time with
 * neither knowing the other existed.
 *
 * The registry is the one place in the plugin that already holds a record per live
 * run, so the comparison lives there and stays a warning: no run is blocked,
 * queued or delayed, because a queue would change who gets to work and would read
 * as "stuck" to the person waiting. What is pinned here:
 *
 * 1. a new admission is compared against the runs still going, never against
 *    itself and never against a settled one;
 * 2. a run that declared no write paths is never compared, in either direction —
 *    silence is not "writes everything";
 * 3. an empty declaration (`[]`) means "writes nothing" and is not a comparison
 *    source either;
 * 4. the number of warning lines is bounded.
 */

/** A run that never settles: the run itself is irrelevant to the admission. */
const never = (): Promise<never> => new Promise<never>(() => {})

/** A run that settles at once, so its record is no longer live. */
const settles = (): Promise<never> => Promise.resolve({ report: { status: 'completed' } } as never)

describe('declaredWritePaths', () => {
  it('is undefined when the caller plan declared nothing at all', () => {
    // No caller plan: the planner builds the plan inside the run, so the host never
    // sees its paths. Nothing to compare, and nothing is guessed from the silence.
    expect(declaredWritePaths(undefined)).toBeUndefined()
    expect(declaredWritePaths([])).toBeUndefined()
    expect(declaredWritePaths([{ writesPaths: null }, {}])).toBeUndefined()
    expect(declaredWritePaths([{ writesPaths: [] }, { writesPaths: [] }])).toBeUndefined()
  })

  it('unions the declared paths and drops repeats', () => {
    expect(declaredWritePaths([
      { writesPaths: ['src/a.ts'] },
      { writesPaths: ['src/a.ts', 'docs/b.md'] },
      { writesPaths: null },
      { writesPaths: [] },
    ])).toEqual(['src/a.ts', 'docs/b.md'])
  })
})

describe('cross-run write overlap at admission', () => {
  it('warns when a new run overlaps a run that is still going', () => {
    const runs = new BackgroundRuns()
    const first = runs.admit({ sessionId: 's1', objective: 'first', writesPaths: ['src/a.ts'] }, never)
    const second = runs.admit({ sessionId: 's2', objective: 'second', writesPaths: ['src'] }, never)
    // The first run had nothing to overlap with, so its view carries no field at all.
    expect(first.warnings).toBeUndefined()
    expect(second.warnings).toHaveLength(1)
    const line = second.warnings![0]!
    expect(line).toContain(second.runId)
    expect(line).toContain(first.runId)
    // A directory declaration overlaps the file inside it: the same prefix rule the
    // in-run scheduler uses.
    expect(line).toContain('src')
    // The line says what did *not* happen, so it cannot be read as a queue.
    expect(line).toContain('nothing was blocked')
    // It travels with the record: a later query of the same run still has it.
    expect(runs.view(second.runId)?.warnings).toEqual(second.warnings)
  })

  it('never compares a run that declared no write paths, in either direction', () => {
    const first = new BackgroundRuns()
    first.admit({ sessionId: 's1', objective: 'declared', writesPaths: ['src/a.ts'] }, never)
    const silent = first.admit({ sessionId: 's2', objective: 'silent' }, never)
    expect(silent.warnings).toBeUndefined()
    const second = new BackgroundRuns()
    second.admit({ sessionId: 's1', objective: 'silent' }, never)
    const declared = second.admit({ sessionId: 's2', objective: 'declared', writesPaths: ['src/a.ts'] }, never)
    expect(declared.warnings).toBeUndefined()
  })

  it('treats a declared empty list as "writes nothing" on both sides', () => {
    const runs = new BackgroundRuns()
    runs.admit({ sessionId: 's1', objective: 'nothing', writesPaths: [] }, never)
    const second = runs.admit({ sessionId: 's2', objective: 'something', writesPaths: ['src/a.ts'] }, never)
    expect(second.warnings).toBeUndefined()
    const empty = runs.admit({ sessionId: 's3', objective: 'nothing again', writesPaths: [] }, never)
    expect(empty.warnings).toBeUndefined()
  })

  it('does not compare against a run that has already settled', async () => {
    const runs = new BackgroundRuns()
    const first = runs.admit({ sessionId: 's1', objective: 'done', writesPaths: ['src/a.ts'] }, settles)
    await runs.wait(first.runId, 1_000)
    expect(runs.view(first.runId)?.status).toBe('completed')
    const second = runs.admit({ sessionId: 's2', objective: 'next', writesPaths: ['src/a.ts'] }, never)
    expect(second.warnings).toBeUndefined()
  })

  it('warns about at most CROSS_RUN_WARNING_LIMIT live runs', () => {
    const runs = new BackgroundRuns()
    for (let index = 0; index <= CROSS_RUN_WARNING_LIMIT; index += 1) {
      runs.admit({ sessionId: `s${index}`, objective: `run ${index}`, writesPaths: ['src/a.ts'] }, never)
    }
    const late = runs.admit({ sessionId: 'late', objective: 'late', writesPaths: ['src/a.ts'] }, never)
    expect(late.warnings).toHaveLength(CROSS_RUN_WARNING_LIMIT)
  })

  it('says nothing when the declared paths do not overlap', () => {
    const runs = new BackgroundRuns()
    runs.admit({ sessionId: 's1', objective: 'a', writesPaths: ['src/a.ts'] }, never)
    const second = runs.admit({ sessionId: 's2', objective: 'b', writesPaths: ['docs/b.md'] }, never)
    expect(second.warnings).toBeUndefined()
    expect(runs.list().every(view => view.warnings === undefined)).toBe(true)
  })
})
