import { describe, expect, it } from 'vitest'
import { BackgroundRuns, CROSS_RUN_WARNING_LIMIT, declaredWritePaths } from '../src/background.js'


const never = (): Promise<never> => new Promise<never>(() => {})

const settles = (): Promise<never> => Promise.resolve({ report: { status: 'completed' } } as never)

describe('declaredWritePaths', () => {
  it('is undefined when the caller plan declared nothing at all', () => {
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
    expect(first.warnings).toBeUndefined()
    expect(second.warnings).toHaveLength(1)
    const line = second.warnings![0]!
    expect(line).toContain(second.runId)
    expect(line).toContain(first.runId)
    expect(line).toContain('src')
    expect(line).toContain('nothing was blocked')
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
