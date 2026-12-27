import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_MAX_CONCURRENCY,
  FIXED_MAX_RETRIES,
  HARD_LIMITS,
} from '../src/config.js'
import {
  DEFAULT_LOOP_INTERVAL_MINUTES,
  ITERATE_TASK_TITLE,
  MAX_LOOP_PROMPT_CHARS,
  loopPolicyFromConfig,
  loopRrule,
} from '../src/loop.js'
import {
  DEFAULT_HARNESS,
  INVARIANT_ENVELOPE,
  armSizes,
  buildArmSpec,
  buildPlan,
  loadHarness,
  parseArmRule,
  readLoopState,
  readPool,
  readScheduleStore,
  renderText,
  rruleFor,
  run,
  validateHarness,
  verifyArm,
} from './fixtures/rsi/tools/iterate-plan.mjs'


const toolPath = fileURLToPath(new URL('./fixtures/rsi/tools/iterate-plan.mjs', import.meta.url))
const armPrompt = readFileSync(fileURLToPath(new URL('./fixtures/rsi/HEARTBEAT-PROMPT.md', import.meta.url)), 'utf8')
const guardPath = fileURLToPath(new URL('./fixtures/rsi/tools/heartbeat-guard.sh', import.meta.url))

function ledgerLine(round: number): string {
  return JSON.stringify({
    round,
    theme: `theme ${round}`,
    status: 'OK',
    tag: '',
    ci: 'npm run ci exit 0 · 1 test files passed · 1 tests passed',
    evidence: `.rsi/evidence/round-${String(round).padStart(3, '0')}/`,
    at: '2026-11-20T00:00+0800',
    commit: `c${round}`,
  })
}

function fixtureRepo(options: {
  rounds?: number[]
  roundSections?: boolean
  harness?: unknown
  pool?: string[]
  prompt?: string
} = {}): string {
  const root = mkdtempSync(join(tmpdir(), 'iterate-plan-'))
  const init = spawnSync('git', ['init', '-q'], { cwd: root, encoding: 'utf8' })
  expect(init.status, init.stderr).toBe(0)
  const rsi = join(root, '.rsi')
  mkdirSync(rsi, { recursive: true })
  const rounds = options.rounds ?? []
  if (rounds.length > 0 && options.roundSections !== false) {
    writeFileSync(
      join(rsi, 'ROUND.md'),
      rounds.map(round => `## Round ${round} — theme ${round}\n\n- **status:** OK\n`).join('\n'),
    )
    writeFileSync(join(rsi, 'ledger.jsonl'), `${rounds.map(ledgerLine).join('\n')}\n`)
  }
  if (options.harness !== undefined) {
    writeFileSync(join(rsi, 'harness.json'), typeof options.harness === 'string' ? options.harness : JSON.stringify(options.harness))
  }
  if (options.pool !== undefined) writeFileSync(join(rsi, 'POOL.md'), `${options.pool.join('\n')}\n`)
  if (options.prompt !== undefined) writeFileSync(join(rsi, 'HEARTBEAT-PROMPT.md'), options.prompt)
  return root
}

function scheduleStore(rows: Array<{ id?: string; title: string; rrule: string; deliveries?: number }>): string {
  const path = join(mkdtempSync(join(tmpdir(), 'schedule-store-')), 'schedule.json')
  const tasks: Record<string, unknown> = {}
  rows.forEach((row, index) => {
    const id = row.id ?? `schedule-fixture-${index}`
    tasks[id] = {
      record: { title: row.title, rrule: row.rrule, scheduledAt: '2026-11-20T06:00:00.000Z', prompt: 'p'.repeat(120) },
      deliveryHistory: { records: Array.from({ length: row.deliveries ?? 0 }, () => ({})) },
    }
  })
  writeFileSync(path, JSON.stringify({ unit: 'schedule', global: {}, tables: { tasks } }))
  return path
}

describe('the harness configuration is the plugin\'s own bounds', () => {
  it('pins every documented number against the constant it comes from', () => {
    expect(DEFAULT_HARNESS.intervalMinutes).toBe(DEFAULT_LOOP_INTERVAL_MINUTES)
    expect(DEFAULT_HARNESS.armCapRounds).toBe(HARD_LIMITS.loopMaxRounds)
    expect(DEFAULT_HARNESS.envelope.maxConcurrency).toBe(DEFAULT_MAX_CONCURRENCY)
    expect(DEFAULT_HARNESS.envelope.hardMaxConcurrency).toBe(HARD_LIMITS.maxConcurrency)
    expect(DEFAULT_HARNESS.envelope.retries).toBe(FIXED_MAX_RETRIES)
    expect(DEFAULT_HARNESS.envelope.hardMaxRetries).toBe(HARD_LIMITS.maxRetries)
    expect(DEFAULT_MAX_CONCURRENCY).toBe(10)
    expect(HARD_LIMITS.maxConcurrency).toBe(100)
    expect(FIXED_MAX_RETRIES).toBe(1)
    expect(HARD_LIMITS.maxRetries).toBe(3)
    expect(INVARIANT_ENVELOPE).toEqual({ maxConcurrency: 100, maxRetries: 3 })
  })

  it('takes the row maximum from the policy clamp, not from the rrule formatter', () => {
    expect(loopRrule(DEFAULT_LOOP_INTERVAL_MINUTES, 5000, 0)).toMatch(/COUNT=5000$/)
    expect(loopPolicyFromConfig(0, DEFAULT_LOOP_INTERVAL_MINUTES, 5000, 3).rounds)
      .toBe(DEFAULT_HARNESS.rowMaxRounds)
    expect(DEFAULT_HARNESS.rowMaxRounds).toBe(1000)
    expect(HARD_LIMITS.loopMaxRounds).toBe(DEFAULT_HARNESS.armCapRounds)
    expect(HARD_LIMITS.loopMaxRounds).toBeLessThan(DEFAULT_HARNESS.rowMaxRounds)
  })

  it('builds a rule byte-identical to the plugin\'s for the same inputs', () => {
    const nows = [0, 1_700_000_000_123, Date.parse('2026-11-20T13:01:34Z'), 1_700_000_000_999]
    for (const now of nows) {
      for (const interval of [60, 90, 1440]) {
        for (const rounds of [1, 100, 965, 1000]) {
          expect(rruleFor(interval, rounds, now)).toBe(loopRrule(interval, rounds, now))
        }
      }
    }
  })

  it('refuses a budget or envelope outside the documented bounds', () => {
    const base = structuredClone(DEFAULT_HARNESS)
    const bad = (patch: Record<string, unknown>) => validateHarness({ ...base, ...patch } as unknown as typeof base)
    expect(() => bad({ intervalMinutes: 59 })).toThrow(/intervalMinutes must be a whole number in 60\.\.10080/)
    expect(() => bad({ intervalMinutes: 10081 })).toThrow(/intervalMinutes/)
    expect(() => bad({ totalRounds: 0 })).toThrow(/totalRounds/)
    expect(() => bad({ rowMaxRounds: 1001 })).toThrow(/rowMaxRounds/)
    expect(() => bad({ armCapRounds: 1001 })).toThrow(/armCapRounds/)
    expect(() => bad({ shape: 'forever' })).toThrow(/shape must be one of single, chain/)
    expect(() => bad({ envelope: { ...base.envelope, maxConcurrency: 101 } }))
      .toThrow(/envelope\.maxConcurrency must be a whole number in 1\.\.100/)
    expect(() => bad({ envelope: { ...base.envelope, hardMaxConcurrency: 101 } }))
      .toThrow(/envelope\.hardMaxConcurrency/)
    expect(() => bad({ envelope: { ...base.envelope, retries: 4 } }))
      .toThrow(/envelope\.retries must be a whole number in 1\.\.3/)
    expect(() => bad({ envelope: { ...base.envelope, hardMaxRetries: 4 } }))
      .toThrow(/envelope\.hardMaxRetries/)
    expect(() => bad({ stop: { ...base.stop, roundCap: 1001 } }))
      .toThrow(/stop\.roundCap must not exceed totalRounds/)
    expect(() => bad({ stop: { ...base.stop, blockedStreak: 0 } })).toThrow(/stop\.blockedStreak/)
  })

  it('refuses a harness file it cannot read instead of defaulting it silently', () => {
    expect(() => loadHarness(fixtureRepo({ harness: '{ not json' }))).toThrow(/harness\.json is not valid JSON/)
    expect(() => loadHarness(fixtureRepo({ harness: '[]' }))).toThrow(/harness\.json must hold one JSON object/)
    expect(loadHarness(fixtureRepo()).totalRounds).toBe(DEFAULT_HARNESS.totalRounds)
  })
})

describe('the round budget is cut into bounded arms', () => {
  it('sums to the remaining budget and never exceeds the cap', () => {
    expect(armSizes(965, 'single', 100, 1000)).toEqual([965])
    expect(armSizes(965, 'chain', 100, 1000)).toEqual([100, 100, 100, 100, 100, 100, 100, 100, 100, 65])
    expect(armSizes(1000, 'chain', 100, 1000)).toHaveLength(10)
    expect(armSizes(1, 'chain', 100, 1000)).toEqual([1])
    for (const remaining of [1, 99, 100, 101, 999, 1000]) {
      for (const shape of ['single', 'chain'] as const) {
        const sizes = armSizes(remaining, shape, 100, 1000)
        expect(sizes.reduce((sum, value) => sum + value, 0)).toBe(remaining)
        expect(Math.max(...sizes)).toBeLessThanOrEqual(1000)
      }
    }
  })

  it('plans one row for the whole budget when the shape is single', () => {
    const plan = buildPlan(validateHarness({ ...DEFAULT_HARNESS, shape: 'single' }), readLoopState(fixtureRepo()), 0)
    expect(plan.status).toBe('OPEN')
    expect(plan.used).toBe(0)
    expect(plan.remaining).toBe(1000)
    expect(plan.arms).toHaveLength(1)
    expect(plan.arms[0]!.rounds).toBe(1000)
    expect(plan.arms[0]!.firstRound).toBe(1)
    expect(plan.arms[0]!.lastRound).toBe(1000)
    expect(plan.arms[0]!.rrule).toBe(loopRrule(60, 1000, 0))
    expect(plan.stopCode).toBeNull()
    expect(plan.stop.map(rule => rule.code)).toEqual([
      'stop-file', 'round-cap', 'blocked-streak', 'stall-unclosed', 'budget-exhausted', 'protocol-stop',
    ])
  })

  it('advances from what the loop already spent, and names the round window', () => {
    const state = readLoopState(fixtureRepo({ rounds: Array.from({ length: 35 }, (_, index) => index + 1) }))
    const single = buildPlan(validateHarness({ ...DEFAULT_HARNESS, shape: 'single' }), state, 0)
    expect(single.used).toBe(35)
    expect(single.remaining).toBe(965)
    expect(single.arms).toHaveLength(1)
    expect(single.arms[0]!.firstRound).toBe(36)
    expect(single.arms[0]!.lastRound).toBe(1000)

    const chained = buildPlan(validateHarness({ ...DEFAULT_HARNESS, shape: 'chain' }), state, 0)
    expect(chained.arms).toHaveLength(10)
    expect(chained.arms[0]!.rounds).toBe(100)
    expect(chained.arms[0]!.firstRound).toBe(36)
    expect(chained.arms[0]!.lastRound).toBe(135)
    expect(chained.arms[9]!.rounds).toBe(65)
    expect(chained.arms[9]!.lastRound).toBe(1000)
    expect(chained.arms[0]!.rrule).toBe(loopRrule(60, 100, 0))
    expect(chained.arms.slice(1).every(arm => arm.rrule === null)).toBe(true)
    expect(chained.arms[1]!.rruleNote).toMatch(/armed when arm 1 ends; COUNT=100, INTERVAL=60/)
  })

  it('takes the higher of the two loop records, exactly as the guard does', () => {
    const root = fixtureRepo({ rounds: [1, 2, 3] })
    writeFileSync(
      join(root, '.rsi/ROUND.md'),
      ['## Round 1 — a', '## Round 2 — b', '## Round 3 — c', '## Round 4 — d'].join('\n\n- **status:** OK\n\n') + '\n\n- **status:** OK\n',
    )
    const state = readLoopState(root)
    expect(state).toEqual({ reportMax: 4, ledgerMax: 3, used: 4 })
  })

  it('stops at the ceiling instead of arming past it', () => {
    const spent = Array.from({ length: 1000 }, (_, index) => index + 1)
    const plan = buildPlan(validateHarness(DEFAULT_HARNESS), readLoopState(fixtureRepo({ rounds: spent })), 0)
    expect(plan.status).toBe('EXHAUSTED')
    expect(plan.stopCode).toBe('budget-exhausted')
    expect(plan.remaining).toBe(0)
    expect(plan.arms).toEqual([])
    expect(renderText(plan)).toMatch(/stop code=budget-exhausted: the ledger already accounts for 1000 rounds; open no round/)
    expect(renderText(plan)).not.toMatch(/arm 1\//)
  })
})

describe('the guard enforces the same ceiling the plan respects', () => {
  it('resumes at the last budgeted round and stops one above it', () => {
    const root = fixtureRepo({ rounds: [999, 1000] })
    const at = spawnSync('bash', [guardPath, '--root', root, '--round', '1000', '--max-rounds', '1000'], { encoding: 'utf8' })
    expect(at.status, at.stderr).toBe(0)
    expect(at.stdout).toMatch(/^RESUME code=none /)
    expect(at.stdout).toMatch(/max_rounds=1000/)

    const past = spawnSync('bash', [guardPath, '--root', root, '--round', '1001', '--max-rounds', '1000'], { encoding: 'utf8' })
    expect(past.status, past.stderr).toBe(20)
    expect(past.stdout).toMatch(/^STOP code=round-cap /)

    const uncapped = spawnSync('bash', [guardPath, '--root', root, '--round', '1001'], { encoding: 'utf8' })
    expect(uncapped.stdout).toMatch(/^RESUME /)
  })
})

describe('the plan CLI is read-only and refuses what it cannot honour', () => {
  it('prints text and JSON from the same plan without touching the repository', () => {
    const root = fixtureRepo({ rounds: [1, 2, 3, 4, 5] })
    const before = readdirSync(join(root, '.rsi')).sort()
    const text = run([], { defaultRoot: root, now: () => 0 })
    expect(text.code).toBe(0)
    expect(text.out).toMatch(/^plan shape=single total=1000 used=5 remaining=995/)
    expect(text.out).toMatch(/arms=1 interval=60 guard_args="--max-rounds 1000 --threshold 3" status=OPEN/)
    expect(text.out).toMatch(/arm 1\/1 rounds=995 rounds_window=6\.\.1000/)
    expect(text.out).toMatch(/rrule=DTSTART:\d{8}T\d{6}Z\\nRRULE:FREQ=MINUTELY;INTERVAL=60;COUNT=995/)
    expect(text.out).toMatch(/envelope maxConcurrency=10\/100 retries=1\/3/)

    const json = run(['--json'], { defaultRoot: root, now: () => 0 })
    expect(JSON.parse(json.out)).toMatchObject({
      kind: 'rsi-iteration-plan', shape: 'single', total: 1000, used: 5, remaining: 995, status: 'OPEN',
    })
    expect(readdirSync(join(root, '.rsi')).sort()).toEqual(before)
  })

  it('exits 20 when the budget is spent, 64 on a bad argument, 65 on a foreign root', () => {
    const spent = fixtureRepo({ rounds: Array.from({ length: 1000 }, (_, index) => index + 1) })
    expect(run([], { defaultRoot: spent, now: () => 0 }).code).toBe(20)
    expect(() => run(['--interval', '30'], { defaultRoot: spent })).toThrow(/intervalMinutes/)
    expect(() => run(['--interval', 'soon'], { defaultRoot: spent })).toThrow(/--interval must be a whole number/)
    expect(() => run(['--nope'], { defaultRoot: spent })).toThrow(/unknown argument --nope/)
    expect(() => run([], { defaultRoot: mkdtempSync(join(tmpdir(), 'iterate-plan-empty-')) })).toThrow(/--root must name the repository/)
    expect(run([], { defaultRoot: fixtureRepo({ rounds: [1, 2] }), now: () => 0 }).out)
      .toMatch(/shape=single[\s\S]*arms=1/)
    expect(run(['--shape', 'chain'], { defaultRoot: fixtureRepo({ rounds: [1, 2] }), now: () => 0 }).out)
      .toMatch(/shape=chain[\s\S]*arms=10/)
    expect(() => run(['--shape', 'forever'], { defaultRoot: spent })).toThrow(/shape must be one of/)
  })

  it('names the next POOL item without re-ranking the file', () => {
    const root = fixtureRepo({
      pool: [
        '# RSI Pool',
        '- R33 DONE · a folded base64 key',
        '- STALE (round 27) · re-checked, nothing left',
        '- P · roles that is not an object is read as five empty chains',
        '- P · a non-string model throws a bare TypeError',
        '- R35 DONE · unknown nested keys',
      ],
    })
    const pool = readPool(root)
    expect(pool.items).toHaveLength(5)
    expect(pool.open.map(item => item.marker)).toEqual(['P', 'P'])
    expect(pool.open[0]!.text).toMatch(/^P · roles that is not an object/)
    expect(pool.open[0]!.line).toBe(4)
    const out = run(['--pool'], { defaultRoot: root })
    expect(out.code).toBe(0)
    expect(out.out).toMatch(/pool open=2 total=5/)
    expect(out.out).toMatch(/top_next=line 4/)
    expect(JSON.parse(run(['--pool', '--json'], { defaultRoot: root }).out).topNext.line).toBe(4)
  })

  it('plans against the fixture repository without leaving the tree it planned on', () => {
    const repoRoot = fileURLToPath(new URL('./fixtures/iterate-repo', import.meta.url))
    const { status, stdout, stderr } = spawnSync(process.execPath, [toolPath, '--root', repoRoot, '--json'], { cwd: repoRoot, encoding: 'utf8' })
    expect(stderr).toBe('')
    expect(status).toBe(0)
    const plan = JSON.parse(stdout)
    expect(plan.total).toBe(1000)
    expect(plan.intervalMinutes).toBe(60)
    expect(plan.guardArgs).toBe('--max-rounds 1000 --threshold 3')
    expect(plan.arms.reduce((sum: number, arm: { rounds: number }) => sum + arm.rounds, 0)).toBe(plan.remaining)
    expect(plan.remaining + plan.used).toBe(1000)
    expect(readFileSync(toolPath, 'utf8')).not.toMatch(/setInterval|setTimeout|while \(true\)|for \(;;\)/)

    const spec = spawnSync(
      process.execPath,
      [toolPath, '--root', repoRoot, '--arm-spec', '--json', '--store', join(repoRoot, '.rsi/evidence/no-such-store.json')],
      { cwd: repoRoot, encoding: 'utf8' },
    )
    expect(spec.stderr).toBe('')
    expect(spec.status).toBe(0)
    const arm = JSON.parse(spec.stdout)
    expect(arm.title).toBe(ITERATE_TASK_TITLE)
    expect(arm.promptFits).toBe(true)
    expect(arm.promptChars).toBeGreaterThan(500)
    expect(arm.promptChars).toBeLessThanOrEqual(MAX_LOOP_PROMPT_CHARS)
    expect(arm.rrule).toMatch(/^DTSTART:\d{8}T\d{6}Z\nRRULE:FREQ=MINUTELY;INTERVAL=60;COUNT=\d+$/)
  })
})

describe('one arming action spends the budget, and the harness says whether it is armed', () => {
  const now = Date.parse('2026-11-20T05:00:00Z')

  it('names the slot title, the row to edit and a rule that covers every remaining round', () => {
    const root = fixtureRepo({ rounds: [1, 2, 3, 4, 5], prompt: armPrompt })
    const config = loadHarness(root)
    const plan = buildPlan(config, readLoopState(root), now)
    const store = readScheduleStore(scheduleStore([
      { id: 'schedule-live', title: 'RSI heartbeat', rrule: 'DTSTART:20261120T010150Z\nRRULE:FREQ=MINUTELY;INTERVAL=60;COUNT=10', deliveries: 5 },
    ]))
    const spec = buildArmSpec(root, config, plan, store)

    expect(spec.title).toBe(ITERATE_TASK_TITLE)
    expect(spec.mode).toBe('edit')
    expect(spec.id).toBe('schedule-live')
    expect(spec.rounds).toBe(995)
    expect(spec.roundsWindow).toBe('6..1000')
    expect(spec.rrule).toBe(plan.arms[0]!.rrule)
    expect(spec.rrule).toBe(loopRrule(60, 995, now))
    expect(config.promptMaxChars).toBe(MAX_LOOP_PROMPT_CHARS)
    expect(spec.promptLimit).toBe(MAX_LOOP_PROMPT_CHARS)
    expect(spec.promptFits).toBe(true)
    expect(spec.promptChars).toBeGreaterThan(500)
    expect(spec.promptChars).toBeLessThanOrEqual(MAX_LOOP_PROMPT_CHARS)
    expect(spec.promptText).toContain('heartbeat-guard.sh --round auto --max-rounds 1000 --record')
    expect(spec.promptText).not.toMatch(/\{\{/)
    expect(spec.note).toMatch(/edit its rrule to the one above/)

    const cli = run(['--arm-spec', '--store', store.path, '--json'], { defaultRoot: root, now: () => now })
    expect(cli.code).toBe(0)
    expect(JSON.parse(cli.out)).toMatchObject({ kind: 'rsi-arm-spec', mode: 'edit', rounds: 995, promptFits: true })
    const fresh = buildArmSpec(root, config, plan, readScheduleStore(scheduleStore([])))
    expect(fresh.mode).toBe('create')
    expect(fresh.id).toBeNull()
  })

  it('measures the armed state: a spent row is NOT_ARMED, a row that still owes the budget is ARMED', () => {
    const root = fixtureRepo({ rounds: [1, 2, 3, 4, 5] })
    const config = loadHarness(root)
    const plan = buildPlan(config, readLoopState(root), now)

    const spent = readScheduleStore(scheduleStore([
      { id: 'schedule-live', title: 'RSI heartbeat', rrule: 'DTSTART:20261120T010150Z\nRRULE:FREQ=MINUTELY;INTERVAL=60;COUNT=10', deliveries: 5 },
    ]))
    const spentSpec = buildArmSpec(root, config, plan, spent)
    const spentVerdict = verifyArm(spentSpec, spent, now)
    expect(spentVerdict.status).toBe('NOT_ARMED')
    expect(spentVerdict.covered).toBe(5)
    expect(spentVerdict.checks.find(check => check.name === 'covers-remaining-budget')?.ok).toBe(false)
    expect(spentVerdict.detail).toMatch(/does not cover the 995 rounds left/)
    expect(run(['--verify-row', '--store', spent.path], { defaultRoot: root, now: () => now }).code).toBe(21)

    const armed = readScheduleStore(scheduleStore([
      { id: 'schedule-live', title: 'RSI heartbeat', rrule: rruleFor(60, 995, now) },
    ]))
    const armedVerdict = verifyArm(buildArmSpec(root, config, plan, armed), armed, now)
    expect(armedVerdict.status).toBe('ARMED')
    expect(armedVerdict.covered).toBe(995)
    expect(armedVerdict.checks.every(check => check.ok)).toBe(true)
    expect(run(['--verify-row', '--store', armed.path], { defaultRoot: root, now: () => now }).code).toBe(0)

    const tooWide = readScheduleStore(scheduleStore([
      { id: 'schedule-live', title: 'RSI heartbeat', rrule: rruleFor(60, 1001, now) },
    ]))
    expect(verifyArm(buildArmSpec(root, config, plan, tooWide), tooWide, now).status).toBe('NOT_ARMED')
  })

  it('says UNKNOWN rather than guessing when the store is missing', () => {
    const root = fixtureRepo({ rounds: [1, 2, 3, 4, 5] })
    const config = loadHarness(root)
    const plan = buildPlan(config, readLoopState(root), now)
    const missing = join(mkdtempSync(join(tmpdir(), 'schedule-none-')), 'schedule.json')
    const store = readScheduleStore(missing)
    expect(store.status).toBe('absent')
    const verdict = verifyArm(buildArmSpec(root, config, plan, store), store, now)
    expect(verdict.status).toBe('UNKNOWN')
    expect(verdict.detail).toMatch(/armed state is unknown/)
    expect(run(['--verify-row', '--store', missing], { defaultRoot: root, now: () => now }).code).toBe(22)
  })

  it('reads a store without ever surfacing a row\'s prompt text', () => {
    const store = readScheduleStore(scheduleStore([
      { id: 'schedule-live', title: 'RSI heartbeat', rrule: 'DTSTART:20261120T010150Z\nRRULE:FREQ=MINUTELY;INTERVAL=60;COUNT=10', deliveries: 5 },
    ]))
    expect(store.status).toBe('ok')
    expect(store.rows[0]!.promptChars).toBe(120)
    expect(JSON.stringify(store)).not.toContain('p'.repeat(120))
    expect(JSON.stringify(store)).not.toContain('prompt"')
  })

  it('refuses a repository with no arm prompt instead of claiming it fits', () => {
    const root = fixtureRepo({ rounds: [1, 2, 3, 4, 5] })
    const config = loadHarness(root)
    const plan = buildPlan(config, readLoopState(root), now)
    const spec = buildArmSpec(root, config, plan, readScheduleStore(join(root, 'nowhere.json')))
    expect(spec.promptMissing).toBe(true)
    expect(spec.promptFits).toBe(false)
    expect(spec.promptChars).toBe(0)
  })

  it('parses only the rules it can actually account for', () => {
    expect(parseArmRule(rruleFor(60, 3, 0))).toMatchObject({ ok: true, count: 3, stepMinutes: 60 })
    expect(parseArmRule('DTSTART:20260101T000000Z\nRRULE:FREQ=MINUTELY;INTERVAL=60;COUNT=2'))
      .toMatchObject({ ok: true, count: 2, lastMs: Date.UTC(2026, 0, 1, 1, 0, 0) })
    expect(parseArmRule('')).toMatchObject({ ok: false })
    expect(parseArmRule('DTSTART:20260101T000000Z\nRRULE:FREQ=MINUTELY;INTERVAL=60')).toMatchObject({ ok: false })
    expect(parseArmRule('DTSTART:20260101T000000Z\nRRULE:FREQ=DAILY;COUNT=3')).toMatchObject({ ok: false })
    expect(parseArmRule('DTSTART;TZID=Asia/Singapore:20260101T000000\nRRULE:FREQ=MINUTELY;INTERVAL=60;COUNT=3'))
      .toMatchObject({ ok: false })
  })
})
