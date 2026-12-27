import { describe, expect, it } from 'vitest'
import { FIXED_MAX_ACTIVE_RUNS, FIXED_MAX_ACTIVE_RUNS_TOTAL, HARD_LIMITS } from '../src/config.js'

describe('issue #86 stage 2: HARD_LIMITS carries no dead active-run entries', () => {
  it('has no maxActiveRuns / maxActiveRunsTotal keys', () => {
    expect('maxActiveRuns' in HARD_LIMITS).toBe(false)
    expect('maxActiveRunsTotal' in HARD_LIMITS).toBe(false)
  })

  it('keeps the real caps where they live: the FIXED_* constants', () => {
    expect(FIXED_MAX_ACTIVE_RUNS).toBe(2)
    expect(FIXED_MAX_ACTIVE_RUNS_TOTAL).toBe(8)
  })

  it('still pins the documented engine-hook envelope (D-003)', () => {
    expect(HARD_LIMITS.maxConcurrency).toBe(100)
    expect(HARD_LIMITS.maxRetries).toBe(3)
    expect(HARD_LIMITS.maxTasks).toBe(100)
    expect(HARD_LIMITS.maxTotalAgents).toBe(1000)
  })
})
