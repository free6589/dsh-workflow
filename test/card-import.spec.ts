/**
 * Task board → one run, pinned offline.
 *
 * What the projection promises:
 *
 * 1. Only `todo` cards are taken, in a stable order: the board's own order for a scan and
 *    the caller's order for a named list. Every card left out gets a line and a reason —
 *    another column, a filter, the cap.
 * 2. Acceptance criteria are read out of the card and never invented: `freeze.next` first,
 *    then a criteria section in the prompt. A card with neither is skipped, and the reason
 *    says which two places were looked in.
 * 3. The projection is the inverse of the export where the card was exported by this
 *    plugin: `Objective:`, `Expected output:`, the criteria bullets, `Constraints:` and
 *    `Write only these paths:` are read back, and the exporter's "Why it is back" tail
 *    does not become part of the objective.
 * 4. An empty board is an empty answer, not an error; a snapshot that cannot be read says
 *    so instead of throwing.
 *
 * Boundaries: pure functions over fake snapshots. No board service, no DSH context, no run.
 */
import { describe, expect, it } from 'vitest'
import { DEFAULT_CARD_RUN_LIMIT, criteriaFromNext, criteriaFromPrompt, planCardRun, selectCards } from '../src/card-import/index.js'
import type { BoardCard } from '../src/card-import/index.js'

/** A card as the board's snapshot carries it: only the fields this projection reads. */
function boardCard(id: string, extra: Partial<BoardCard> = {}): BoardCard {
  return {
    id,
    title: 'Card ' + id,
    description: 'Do the thing for ' + id + '.',
    prompt: 'Do the thing for ' + id + '.',
    status: 'todo',
    ...extra,
  }
}

/** A snapshot as `taskBoard.snapshot()` answers it: a revision and the task list. */
function snapshot(tasks: unknown[]): unknown {
  return { schemaVersion: 1, revision: 7, tasks }
}

const ID_A = 'a1b2c3d4-0000-4000-8000-00000000000a'
const ID_B = 'a1b2c3d4-0000-4000-8000-00000000000b'
const ID_C = 'a1b2c3d4-0000-4000-8000-00000000000c'

describe('selectCards', () => {
  it('takes only todo cards, in board order, and names the rest with a reason', () => {
    const selection = selectCards(snapshot([
      boardCard(ID_A),
      boardCard(ID_B, { status: 'done' }),
      boardCard(ID_C),
      boardCard('a1b2c3d4-0000-4000-8000-00000000000d', { status: 'running' }),
    ]))
    expect(selection.unreadable).toBeUndefined()
    expect(selection.cards.map(card => card.id)).toEqual([ID_A, ID_C])
    expect(selection.skipped).toHaveLength(2)
    expect(selection.skipped[0]).toMatchObject({ cardId: ID_B, why: 'its status is done, not todo' })
    expect(selection.skipped[1]).toMatchObject({ why: 'its status is running, not todo' })
  })

  it('leaves an archived or hidden todo card off the board and says which', () => {
    const selection = selectCards(snapshot([
      boardCard(ID_A, { archivedAt: 1 }),
      boardCard(ID_B, { hidden: true }),
      boardCard(ID_C),
    ]))
    expect(selection.cards.map(card => card.id)).toEqual([ID_C])
    expect(selection.skipped.map(skip => skip.why)).toEqual(['the card is archived', 'the card is hidden off the board'])
  })

  it('keeps the caller order for a named list, and refuses what it cannot take', () => {
    const selection = selectCards(snapshot([
      boardCard(ID_A),
      boardCard(ID_B, { status: 'failed' }),
      boardCard(ID_C),
    ]), { cardIds: [ID_C, 'ghost-id', ID_B, ID_A, ID_C] })
    expect(selection.cards.map(card => card.id)).toEqual([ID_C, ID_A])
    expect(selection.skipped).toEqual([
      { cardId: 'ghost-id', title: '', why: 'the board holds no card with this id' },
      { cardId: ID_B, title: 'Card ' + ID_B, why: 'its status is failed, not todo' },
      { cardId: ID_C, title: 'Card ' + ID_C, why: 'named twice; one run takes it once' },
    ])
  })

  it('applies the cap and reports the cards it dropped because of it', () => {
    const selection = selectCards(snapshot([
      boardCard(ID_A),
      boardCard(ID_B),
      boardCard(ID_C),
    ]), { limit: 2 })
    expect(selection.cards.map(card => card.id)).toEqual([ID_A, ID_B])
    expect(selection.skipped).toEqual([
      { cardId: ID_C, title: 'Card ' + ID_C, why: 'over the 2-card cap for one run' },
    ])
  })

  it('filters on a tag and on an id prefix, naming the todo cards it did not match', () => {
    const tagged = selectCards(snapshot([
      boardCard(ID_A, { tags: [{ name: 'dsh-workflow' }] }),
      boardCard(ID_B, { tags: [{ name: 'other' }] }),
    ]), { tag: 'dsh-workflow' })
    expect(tagged.cards.map(card => card.id)).toEqual([ID_A])
    expect(tagged.skipped).toEqual([
      { cardId: ID_B, title: 'Card ' + ID_B, why: 'it does not carry the tag dsh-workflow' },
    ])
    const prefixed = selectCards(snapshot([boardCard(ID_A), boardCard('wf-2')]), { idPrefix: 'wf-' })
    expect(prefixed.cards.map(card => card.id)).toEqual(['wf-2'])
    expect(prefixed.skipped).toEqual([
      { cardId: ID_A, title: 'Card ' + ID_A, why: 'its id does not start with wf-' },
    ])
  })

  it('answers an empty board with an empty selection rather than an error', () => {
    expect(selectCards(snapshot([]))).toEqual({ cards: [], skipped: [] })
  })

  it('says the snapshot cannot be read instead of throwing', () => {
    expect(selectCards({}).unreadable).toBe('the board snapshot carries no task array')
    expect(selectCards(null).unreadable).toBe('the board snapshot carries no task array')
    expect(selectCards({ tasks: [] }).unreadable).toBeUndefined()
  })
})

describe('criteria extraction', () => {
  it('reads the bullet list a card freeze carries', () => {
    expect(criteriaFromNext('- every criterion has evidence\n- the report is written')).toEqual([
      'every criterion has evidence',
      'the report is written',
    ])
  })

  it('does not read the exporter\u2019s "nothing is known yet" sentence as a criterion', () => {
    expect(criteriaFromNext('No criterion was verified for the last attempt; treat the whole objective as open.')).toEqual([])
    expect(criteriaFromNext('Every criterion in the last attempt was marked met, yet the task was not accepted.')).toEqual([])
  })

  it('reads one criterion per line when the next step is a plain list without markers', () => {
    expect(criteriaFromNext('first thing\nsecond thing')).toEqual(['first thing', 'second thing'])
  })

  it('reads a criteria section out of the prompt and stops at the next paragraph', () => {
    const prompt = [
      'Objective: do it',
      '',
      'Every item below must be satisfied with evidence of its own:',
      '- criterion one',
      '- criterion two',
      '',
      'Already verified in that run — do not redo:',
      '- not a criterion',
    ].join('\n')
    expect(criteriaFromPrompt(prompt)).toEqual(['criterion one', 'criterion two'])
  })

  it('reads a Chinese criteria section', () => {
    const prompt = ['目标：做完', '', '必须逐条满足：', '1. 第一项', '2. 第二项', '', '其它说明'].join('\n')
    expect(criteriaFromPrompt(prompt)).toEqual(['第一项', '第二项'])
  })

  it('finds no criteria in prose that has no criteria section', () => {
    expect(criteriaFromPrompt('Do the thing.\n\n- a random bullet')).toEqual([])
  })
})

describe('planCardRun', () => {
  it('turns a card into one task: card id, card title, card description', () => {
    const plan = planCardRun([boardCard(ID_A, {
      title: 'Fix the parser',
      description: 'The parser drops trailing commas.',
      prompt: 'Fix it.',
      freeze: { goal: 'parse', progress: 'attempts=1 last=not passed', next: '- commas survive\n- tests pass' },
    })])
    expect(plan.skipped).toEqual([])
    expect(plan.cards).toHaveLength(1)
    const planned = plan.cards[0]
    expect(planned?.cardId).toBe(ID_A)
    expect(planned?.criteriaFrom).toBe('freeze.next')
    expect(planned?.task).toMatchObject({
      id: ID_A,
      title: 'Fix the parser',
      objective: 'The parser drops trailing commas.',
      acceptanceCriteria: ['commas survive', 'tests pass'],
    })
    expect(planned?.task.expectedOutput).toBe('Fix it.')
    expect(planned?.task.context).toContain('From task-board card ' + ID_A)
    expect(planned?.task.context).toContain('Card progress: attempts=1 last=not passed')
  })

  it('reads an exported card back: objective without the tail, expected output, constraints, write scope', () => {
    const plan = planCardRun([boardCard(ID_B, {
      title: '[wf:wfg-2] Wire the tool',
      description: 'Wire the tool into the entry point.\n\nWhy it is back: the import was never registered',
      prompt: [
        'Exported by a dsh_workflow run: task t2 ("Wire the tool") did not pass acceptance.',
        '',
        'Objective: Wire the tool into the entry point.',
        'Expected output: the tool answers a run id.',
        'Why it did not pass last time: the import was never registered',
        '',
        'Every item below must be satisfied with evidence of its own:',
        '- the tool is registered',
        '',
        'Constraints:',
        '- do not touch lib',
        '',
        'Write only these paths: src/index.ts, src/tool.ts',
      ].join('\n'),
      freeze: { goal: 'wire it', progress: 'attempts=2 last=not passed', next: '- the tool is registered' },
    })])
    const planned = plan.cards[0]
    expect(planned?.task.objective).toBe('Wire the tool into the entry point.')
    expect(planned?.task.expectedOutput).toBe('the tool answers a run id.')
    expect(planned?.task.constraints).toEqual(['do not touch lib'])
    expect(planned?.task.writesPaths).toEqual(['src/index.ts', 'src/tool.ts'])
    expect(planned?.task.acceptanceCriteria).toEqual(['the tool is registered'])
    expect(planned?.task.context).toContain('Why the card is back: the import was never registered')
  })

  it('falls back to the prompt criteria section when freeze.next has none', () => {
    const plan = planCardRun([boardCard(ID_A, {
      prompt: 'Ship it.\n\nAcceptance criteria:\n- one\n- two',
      freeze: { goal: 'ship', progress: '', next: '' },
    })])
    expect(plan.cards[0]?.criteriaFrom).toBe('prompt')
    expect(plan.cards[0]?.task.acceptanceCriteria).toEqual(['one', 'two'])
  })

  it('skips a card with no readable acceptance criteria, naming both places it looked', () => {
    const plan = planCardRun([boardCard(ID_A, {
      description: 'Do the thing.',
      prompt: 'Do the thing, carefully.',
      freeze: { goal: 'thing', progress: 'none', next: 'no criterion was verified' },
    })])
    expect(plan.cards).toEqual([])
    expect(plan.skipped).toEqual([{
      cardId: ID_A,
      title: 'Card ' + ID_A,
      why: 'no parseable acceptance criteria: freeze.next carries none and the prompt has no criteria section',
    }])
  })

  it('keeps the first 20 criteria and says it dropped the rest', () => {
    const criteria = Array.from({ length: 25 }, (_, index) => 'criterion ' + String(index + 1))
    const plan = planCardRun([boardCard(ID_A, {
      freeze: { goal: 'g', progress: 'p', next: criteria.map(item => '- ' + item).join('\n') },
    })])
    expect(plan.cards[0]?.task.acceptanceCriteria).toHaveLength(20)
    expect(plan.cards[0]?.notes).toContain('kept the first 20 of 25 acceptance criteria')
  })

  it('drops a criterion that duplicates another after normalization', () => {
    const plan = planCardRun([boardCard(ID_A, {
      freeze: { goal: 'g', progress: 'p', next: '- Tests pass.\n- tests pass' },
    })])
    expect(plan.cards[0]?.task.acceptanceCriteria).toEqual(['Tests pass.'])
  })

  it('says a card states no objective when both description and prompt are empty', () => {
    const plan = planCardRun([boardCard(ID_A, { description: '', prompt: '', freeze: { next: '- one' } })])
    expect(plan.cards).toEqual([])
    expect(plan.skipped[0]?.why).toBe('the card states no objective in its description or prompt')
  })

  it('stops before the run aggregate budget and says which card would have exceeded it', () => {
    const big = Array.from({ length: 20 }, (_, index) => 'x'.repeat(900) + String(index))
    const cards = [boardCard(ID_A), boardCard(ID_B), boardCard(ID_C)].map(card => ({
      ...card,
      freeze: { goal: 'g', progress: 'p', next: big.map(item => '- ' + item).join('\n') },
    }))
    const plan = planCardRun(cards)
    expect(plan.cards).toHaveLength(2)
    expect(plan.skipped).toHaveLength(1)
    expect(plan.skipped[0]?.why).toContain('would exceed the 48000-character budget for one run')
  })
})

describe('card run defaults', () => {
  it('takes fewer cards per run than the export side writes, because a card carries prose', () => {
    expect(DEFAULT_CARD_RUN_LIMIT).toBe(5)
  })
})

describe('a card whose summary was cut', () => {
  /** The card a long report produces: a partial `freeze.next` plus the full prompt list. */
  const cut = {
    id: 't-cut',
    title: 'Cut card',
    status: 'todo',
    description: 'Do the work',
    prompt: [
      'Objective: Do the work',
      'Expected output: something',
      '',
      'Every item below must be satisfied with evidence of its own:',
      '- first criterion',
      '- second criterion',
      '- third criterion',
      '',
      'Write only these paths: src/',
    ].join('\n'),
    freeze: { goal: 'Do the work', progress: 'attempts=1', next: '- first criterion\n- second criterion\n…1 more criteria were not listed here; this card\u2019s prompt carries them.' },
  }

  it('reads the prompt as well, so the task is not held to a subset', () => {
    const plan = planCardRun([cut])
    const task = plan.cards[0]?.task
    expect(task?.acceptanceCriteria).toEqual(['first criterion', 'second criterion', 'third criterion'])
    expect(plan.cards[0]?.criteriaFrom).toBe('freeze.next')
  })

  it('says in the task context that the summary was partial', () => {
    const plan = planCardRun([cut])
    expect(plan.cards[0]?.notes.join(' ')).toContain('read from the card')
  })

  it('takes the summary at its word when it is complete', () => {
    const whole = { ...cut, freeze: { ...cut.freeze, next: '- first criterion' } }
    const plan = planCardRun([whole])
    expect(plan.cards[0]?.task.acceptanceCriteria).toEqual(['first criterion'])
    expect(plan.cards[0]?.notes.join(' ')).not.toContain('read from the card')
  })
})

describe('a card that could not carry every criterion', () => {
  it('says how many are only in the report, so a pass is not read as full coverage', () => {
    const card = {
      id: 't-partial',
      title: 'Partial card',
      status: 'todo',
      description: 'Do the work',
      prompt: ['Objective: Do the work', 'Expected output: something', '', 'Every item below must be satisfied with evidence of its own:', '- first', '- second', '\u20267 more criteria were not listed here; the run report holds them.', '', 'Write only these paths: src/'].join('\n'),
      freeze: { goal: 'Do the work', progress: 'p', next: '- first\n- second' },
    }
    const plan = planCardRun([card])
    expect(plan.cards[0]?.task.acceptanceCriteria).toEqual(['first', 'second'])
    expect(plan.cards[0]?.notes.join(' ')).toContain('7 more criteria are only in the run report')
  })

  it('leaves a complete card free of that note', () => {
    const card = {
      id: 't-full', title: 'Full card', status: 'todo', description: 'Do the work',
      prompt: ['Objective: Do the work', 'Expected output: something', '', 'Every item below must be satisfied with evidence of its own:', '- only', '', 'Write only these paths: src/'].join('\n'),
      freeze: { goal: 'Do the work', progress: 'p', next: '- only' },
    }
    const plan = planCardRun([card])
    expect(plan.cards[0]?.notes.join(' ')).not.toContain('only in the run report')
  })
})

describe('a prompt that only mentions the words', () => {
  it('does not take the list after a sentence as acceptance criteria', () => {
    const card = {
      id: 't-prose', title: 'Prose card', status: 'todo', description: 'Do the work',
      prompt: ['Objective: Do the work', 'The acceptance criteria are described in the run report.', '- not a criterion', '', 'Write only these paths: src/'].join('\n'),
      freeze: { goal: 'Do the work', progress: 'p', next: '' },
    }
    const plan = planCardRun([card])
    expect(plan.cards).toHaveLength(0)
    expect(plan.skipped[0]?.why).toContain('no parseable acceptance criteria')
  })

  it('still takes a real header, in either language', () => {
    for (const prompt of [
      'Objective: x\n\nAcceptance criteria:\n- a\n- b\n\nWrite only these paths: src/',
      '目标：x\n\n验收标准：\n- 甲\n- 乙\n\nWrite only these paths: src/',
    ]) {
      const card = { id: 't-h', title: 'H', status: 'todo', description: 'Do it', prompt, freeze: { goal: 'g', progress: 'p', next: '' } }
      const plan = planCardRun([card])
      expect(plan.cards[0]?.task.acceptanceCriteria).toHaveLength(2)
    }
  })
})

describe('filters on a named list', () => {
  const card = (id: string, status: string, tags: { name: string }[] = []): Record<string, unknown> => ({
    id, title: 'Card ' + id, description: 'Do ' + id, prompt: 'p', status, tags,
  })
  const board = { tasks: [card('a', 'todo', [{ name: 'x' }]), card('b', 'todo', [{ name: 'y' }])] }

  it('honours a tag asked for by name instead of quietly running the card anyway', () => {
    const selection = selectCards(board, { cardIds: ['a'], tag: 'y' })
    expect(selection.cards).toHaveLength(0)
    expect(selection.skipped[0]?.why).toContain('it does not carry the tag y')
  })

  it('honours an id prefix the same way', () => {
    const selection = selectCards(board, { cardIds: ['a'], idPrefix: 'b' })
    expect(selection.cards).toHaveLength(0)
    expect(selection.skipped[0]?.why).toContain('its id does not start with b')
  })

  it('takes a matching card that is named and passes the filters', () => {
    const selection = selectCards(board, { cardIds: ['a'], tag: 'x', idPrefix: 'a' })
    expect(selection.cards.map(entry => entry.id)).toEqual(['a'])
  })

  it('names a value that is not a usable id instead of calling it empty', () => {
    const selection = selectCards(board, { cardIds: ['a', 5] as never })
    expect(selection.cards.map(entry => entry.id)).toEqual(['a'])
    expect(selection.skipped[0]?.why).toContain('it is 5')
  })
})

describe('an objective that is only a field label', () => {
  const criteria = '\n\nEvery item below must be satisfied with evidence of its own:\n- c1\n\nWrite only these paths: src/'
  const card = (description: string, prompt: string): BoardCard => ({
    id: 'c1', title: 'T', status: 'todo', description, prompt, freeze: { goal: 'g', progress: 'p', next: '- c1' },
  })

  it('refuses to take "Expected output:" as the objective', () => {
    const plan = planCardRun([card('Why it is back: 没达标', 'Expected output: e' + criteria)])
    expect(plan.cards).toHaveLength(0)
    expect(plan.skipped[0]?.why).toContain('no objective')
  })

  it('refuses to take the criteria header as the objective', () => {
    const plan = planCardRun([card('', 'Expected output: e\n\nEvery item below must be satisfied with evidence of its own:\n- c1')])
    expect(plan.cards).toHaveLength(0)
  })

  it('refuses to take its own provenance block as the objective', () => {
    const plan = planCardRun([card('From task-board card c1 (status todo).\nCard title: T\nWhy the card is back: y', 'Objective: the real one' + criteria)])
    expect(plan.cards[0]?.task.objective).toBe('the real one')
  })

  it('still reads a plain description as the objective', () => {
    const plan = planCardRun([card('把四个文件读出来', 'Objective: 把四个文件读出来' + criteria)])
    expect(plan.cards[0]?.task.objective).toBe('把四个文件读出来')
  })
})
