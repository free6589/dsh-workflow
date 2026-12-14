/**
 * Report → task-board cards, pinned offline.
 *
 * What the projection promises:
 *
 * 1. Only unfinished work becomes a card — a verified task is not work, and a
 *    `completed` report with nothing incomplete exports nothing at all.
 * 2. A blocked task comes before a failed one, and both card ids are derived from
 *    (run, task), so exporting the same run twice lands on the board's own
 *    de-duplication instead of creating the work twice.
 * 3. The card says what the report said: the incomplete reason, every unmet
 *    criterion verbatim, and the evidence a verifier already confirmed.
 * 4. A profile without the board degrades to drafts: `boardOf` answers `undefined`
 *    rather than throwing, an already-existing card is not a failure, and one
 *    refused card does not stop the rest.
 *
 * Boundaries: every case here is a pure function or a fake board. No DSH context is
 * mounted, no engine runs, and no file is touched.
 */
import type { Context } from '@deepseek-ai/cordis'
import { describe, expect, it } from 'vitest'
import { boardOf, buildHandoffCards, createCards, CRITERIA_OMITTED_MARKER, DEFAULT_MAX_CARDS, FREEZE_MAX, HARD_MAX_CARDS } from '../src/card-export/index.js'
import type { TaskBoardFace } from '../src/card-export/index.js'
import type {
  AttemptReport,
  ConfirmedEvidence,
  CriterionVerification,
  IncompleteItem,
  TaskReport,
  VerificationResult,
  WorkflowReport,
} from '../src/types.js'

/** One verifier row: one acceptance criterion, whether it was met, and its evidence. */
function criterion(text: string, met: boolean, evidence = 'checked: ' + text): CriterionVerification {
  return { criterion: text, met, evidence }
}

/** The verifier's structured result for one attempt. */
function verification(criteria: CriterionVerification[], passed: boolean): VerificationResult {
  return {
    verdict: passed ? 'pass' : 'fail',
    criteria,
    checkedEvidence: [],
    commandsRun: [],
    issues: passed ? [] : criteria.filter(row => !row.met).map(row => row.evidence),
    confidence: 'high',
  }
}

/**
 * One task as the report carries it.
 *
 * A blocked task never ran, so it has no attempt; every other task carries exactly one,
 * because the card reads its unmet criteria from the last attempt.
 */
function taskReport(
  id: string,
  status: TaskReport['status'],
  criteria: CriterionVerification[],
  passed = status === 'verified',
): TaskReport {
  const attempt: AttemptReport = {
    attempt: 1,
    execution: null,
    verification: verification(criteria, passed),
    passed,
  }
  return {
    id,
    title: 'Task ' + id,
    objective: 'Do ' + id,
    expectedOutput: 'Output ' + id,
    acceptanceCriteria: criteria.map(row => row.criterion),
    context: '',
    constraints: [],
    writesPaths: null,
    status,
    attempts: status === 'blocked' ? [] : [attempt],
  }
}

/** A minimal legal `WorkflowReport`; only the fields the projection reads are varied. */
function report(parts: {
  status?: WorkflowReport['status']
  tasks?: TaskReport[]
  confirmed?: ConfirmedEvidence[]
  incomplete?: IncompleteItem[]
} = {}): WorkflowReport {
  return {
    schemaVersion: 'dsh-workflow/v1',
    status: parts.status ?? 'partial',
    objective: 'objective',
    plan: { source: 'caller', tasks: [] },
    tasks: parts.tasks ?? [],
    confirmed: parts.confirmed ?? [],
    incomplete: parts.incomplete ?? [],
    errors: [],
    uncertainties: [],
    routes: [],
    routing: { planner: [], worker: [], verifier: [], synthesizer: [], supervisor: [] },
    synthesis: { mode: 'deterministic' },
    limits: { maxConcurrency: 1, maxRetries: 1, maxTasks: 4, maxTotalAgents: 4 },
  }
}

/** One failed task that is back for rework, with the reason the report recorded. */
function failedTask(id: string, reason = id + ' did not pass'): TaskReport {
  return taskReport(id, 'failed', [criterion(id + ' works', false, reason)])
}

/** The report the board cases share: one failed task `a`. */
function oneFailed(): WorkflowReport {
  return report({
    tasks: [failedTask('a')],
    incomplete: [{ taskId: 'a', reason: 'a did not pass' }],
  })
}

describe('buildHandoffCards: report → cards', () => {
  it('exports nothing from a completed run that has no incomplete item', () => {
    const plan = buildHandoffCards(report({
      status: 'completed',
      tasks: [taskReport('done', 'verified', [criterion('done works', true)])],
      confirmed: [{ taskId: 'done', criterion: 'done works', evidence: 'verified done works' }],
    }), { runId: 'r1' })

    expect(plan.cards).toEqual([])
    expect(plan.skipped).toEqual([])
  })

  it('exports the blocked task before the failed one, with derived literal ids', () => {
    const plan = buildHandoffCards(report({
      tasks: [
        taskReport('fail-1', 'failed', [criterion('fail-1 works', false, 'fail-1 missing')]),
        taskReport('block-1', 'blocked', [criterion('block-1 works', false, 'block-1 never ran')]),
      ],
      incomplete: [
        { taskId: 'fail-1', reason: 'the verifier found no evidence', category: 'quality' },
        { taskId: 'block-1', reason: 'the task it depends on failed' },
      ],
    }), { runId: 'r1' })

    expect(plan.cards.map(card => card.taskId)).toEqual(['block-1', 'fail-1'])
    expect(plan.cards.map(card => card.cardId)).toEqual(['wf-r1-block-1', 'wf-r1-fail-1'])
    expect(plan.cards.map(card => card.requestId)).toEqual(['wf-export:r1:block-1', 'wf-export:r1:fail-1'])
    expect(plan.skipped).toEqual([])

    // A blocked task never ran, so no verifier row exists for it; the card still has to
    // carry the definition of done, or the next agent has to guess it.
    expect(plan.cards[0]!.input.prompt).toContain('- block-1 works')
    expect(plan.cards[0]!.input.freeze!.next).toContain('- block-1 works')
    expect(plan.cards[0]!.input.freeze!.progress).toBe('attempts=0 last=no attempt')
  })

  it('carries every unmet criterion into the prompt verbatim', () => {
    const plan = buildHandoffCards(report({
      tasks: [taskReport('t', 'failed', [
        criterion('the export names the run', false, 'no run id in the file'),
        criterion('the receipt counts refused cards', false, 'receipt had no count'),
      ])],
      incomplete: [{ taskId: 't', reason: 'verifier failed the attempt' }],
    }), { runId: 'r1' })

    const prompt = plan.cards[0]!.input.prompt
    expect(prompt).toContain('- the export names the run')
    expect(prompt).toContain('- the receipt counts refused cards')
    expect(prompt).toContain('no run id in the file')
    expect(prompt).toContain('Why it did not pass last time: verifier failed the attempt')
  })

  it('does not claim every criterion failed when only the review did', () => {
    const plan = buildHandoffCards(report({
      // A supervisor's veto keeps the verifier's pass result and fails the attempt
      // anyway; the card must not tell the next agent that nothing passed.
      tasks: [taskReport('v', 'failed', [criterion('v works', true, 'verified v in file:///tmp/v')], false)],
      incomplete: [{ taskId: 'v', reason: 'supervisor vetoed the attempt' }],
    }), { runId: 'r1' })

    const next = plan.cards[0]!.input.freeze!.next
    expect(next).not.toContain('No criterion')
    expect(next).toContain('marked met')
  })

  it('stops at maxCards and says which task was left out, and why', () => {
    const plan = buildHandoffCards(report({
      tasks: [failedTask('a'), failedTask('b')],
      incomplete: [
        { taskId: 'a', reason: 'a did not pass' },
        { taskId: 'b', reason: 'b did not pass' },
      ],
    }), { runId: 'r1', maxCards: 1 })

    expect(plan.cards.map(card => card.taskId)).toEqual(['a'])
    expect(plan.skipped).toEqual([{ taskId: 'b', why: 'over the 1-card limit for one export' }])
  })

  it('keeps a ceiling when maxCards is not a usable number', () => {
    const tasks = Array.from({ length: HARD_MAX_CARDS + 1 }, (_unused, index) => failedTask('t' + String(index)))
    const incomplete = tasks.map(task => ({ taskId: task.id, reason: task.id + ' did not pass' }))

    const uncapped = buildHandoffCards(report({ tasks, incomplete }), { runId: 'r1', maxCards: Number.NaN })
    expect(uncapped.cards).toHaveLength(DEFAULT_MAX_CARDS)
    expect(uncapped.cards.length + uncapped.skipped.length).toBe(tasks.length)

    const floor = buildHandoffCards(report({ tasks, incomplete }), { runId: 'r1', maxCards: 0 })
    expect(floor.cards).toHaveLength(1)
  })
})

describe('createCards: the board face', () => {
  it('creates each card with a derived id and no permission, mode, model or workspace', async () => {
    interface Call {
      requestId: string
      action: { kind: 'create'; id: string; input: unknown }
      initiator: string | undefined
    }
    const calls: Call[] = []
    const board: TaskBoardFace = {
      async apply(requestId, action, initiator) {
        calls.push({ requestId, action, initiator })
        return undefined
      },
    }

    const cards = buildHandoffCards(oneFailed(), { runId: 'r1' }).cards
    const again = buildHandoffCards(oneFailed(), { runId: 'r1' }).cards
    expect(again[0]!.cardId).toBe(cards[0]!.cardId)

    const delivery = await createCards(board, cards, 'session-7')
    expect(delivery).toEqual({ created: ['wf-r1-a'], already: [], refused: [] })

    const call = calls[0]!
    expect(call.requestId).toBe('wf-export:r1:a')
    expect(call.initiator).toBe('session-7')
    expect(call.action.kind).toBe('create')
    expect(call.action.id).toBe('wf-r1-a')
    const input = call.action.input as Record<string, unknown>
    for (const key of ['permission', 'mode', 'model', 'workspaceId']) {
      expect(key in input).toBe(false)
    }
  })

  it('counts a card that already exists as already there, not as a refusal', async () => {
    const board: TaskBoardFace = {
      async apply() {
        throw new Error('a card with this id already exists')
      },
    }

    const delivery = await createCards(board, buildHandoffCards(oneFailed(), { runId: 'r1' }).cards)
    expect(delivery).toEqual({ created: [], already: ['wf-r1-a'], refused: [] })
  })

  it('reports a card the board already holds without applying it again', async () => {
    const applied: string[] = []
    const board: TaskBoardFace = {
      snapshot: () => ({ tasks: [{ id: 'wf-r1-a' }] }),
      async apply(_requestId, action) {
        applied.push(action.id)
      },
    }

    const delivery = await createCards(board, buildHandoffCards(oneFailed(), { runId: 'r1' }).cards)
    expect(applied).toEqual([])
    expect(delivery).toEqual({ created: [], already: ['wf-r1-a'], refused: [] })

    // A snapshot shaped unlike a board is not trusted: the card is applied instead.
    const unreadable: TaskBoardFace = {
      snapshot: () => 'not a board',
      async apply(_requestId, action) {
        applied.push(action.id)
      },
    }
    expect(await createCards(unreadable, buildHandoffCards(oneFailed(), { runId: 'r1' }).cards))
      .toEqual({ created: ['wf-r1-a'], already: [], refused: [] })
    expect(applied).toEqual(['wf-r1-a'])
  })

  it('records a refusal and keeps going with the rest of the cards', async () => {
    const attempted: string[] = []
    const board: TaskBoardFace = {
      async apply(_requestId, action) {
        attempted.push(action.id)
        if (action.id === 'wf-r1-a') throw new Error('board is read-only')
      },
    }
    const cards = buildHandoffCards(report({
      tasks: [failedTask('a'), failedTask('b')],
      incomplete: [
        { taskId: 'a', reason: 'a did not pass' },
        { taskId: 'b', reason: 'b did not pass' },
      ],
    }), { runId: 'r1' }).cards

    const delivery = await createCards(board, cards)
    expect(attempted).toEqual(['wf-r1-a', 'wf-r1-b'])
    expect(delivery.created).toEqual(['wf-r1-b'])
    expect(delivery.refused).toEqual([{ cardId: 'wf-r1-a', message: 'board is read-only' }])
  })
})

describe('boardOf: resolve the host board, or nothing', () => {
  it('answers undefined where the service cannot be looked up, instead of throwing', () => {
    expect(boardOf({} as unknown as Context)).toBeUndefined()
    expect(boardOf({ get: () => undefined } as unknown as Context)).toBeUndefined()
    expect(boardOf({ get: () => null } as unknown as Context)).toBeUndefined()
    expect(boardOf({
      get: () => {
        throw new Error('no such service')
      },
    } as unknown as Context)).toBeUndefined()
    // A service that is there but is not the board this plugin knows how to use.
    expect(boardOf({ get: () => ({ read: async () => undefined }) } as unknown as Context)).toBeUndefined()
  })

  it('answers the face when the board service is mounted', () => {
    const service = { apply: async () => undefined }
    const ctx = { get: (name: string) => (name === 'taskBoard' ? service : undefined) } as unknown as Context
    expect(boardOf(ctx)).toBe(service)
  })
})

describe('a summary too long for the board', () => {
  /** One criterion long enough that twenty of them cannot fit in one freeze field. */
  const long = (n: number): string => 'criterion ' + String(n) + ': ' + 'check this and that '.repeat(60)

  it('cuts its own list instead of handing the board a card it will refuse', () => {
    const rows = Array.from({ length: 20 }, (_, index) => criterion(long(index + 1), false))
    const plan = buildHandoffCards(report({
      tasks: [taskReport('u1', 'failed', rows)],
      incomplete: [{ taskId: 'u1', reason: 'the verifier did not accept it', category: 'quality' }],
    }), { runId: 'wf-long' })
    const next = plan.cards[0]?.input.freeze?.next ?? ''
    expect(next.length).toBeLessThanOrEqual(FREEZE_MAX)
    // Whole criteria only, so nothing reads as a criterion that was really half of one.
    expect(next).toContain(CRITERIA_OMITTED_MARKER)
    expect(next).toMatch(/\d+ more criteria were not listed here/)
    expect(next).toContain('- ' + long(1))
  })

  it('leaves a list that fits exactly as it was', () => {
    const rows = [criterion('first', false), criterion('second', false)]
    const plan = buildHandoffCards(report({
      tasks: [taskReport('u1', 'failed', rows)],
      incomplete: [{ taskId: 'u1', reason: 'the verifier did not accept it', category: 'quality' }],
    }), { runId: 'wf-short' })
    const next = plan.cards[0]?.input.freeze?.next ?? ''
    expect(next).toBe('- first\n- second')
    expect(next).not.toContain(CRITERIA_OMITTED_MARKER)
  })
})
