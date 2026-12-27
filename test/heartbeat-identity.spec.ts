import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { UserMessage } from '@deepseek-ai/dsh-llm'
import { describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { resolveConfig } from '../src/config.js'
import { installHeartbeatListen } from '../src/heartbeat-listen.js'
import {
  ITERATE_TASK_TITLE,
  LOOP_PROMPT_PREFIX,
  LOOP_ROUTE_PATH,
  LOOP_TASK_TITLE,
  LOOP_TOOL_NAME,
  createLoopService,
  defaultLoopPrompt,
  isLoopHeartbeat,
  isLoopSlot,
  isLoopTask,
} from '../src/loop.js'
import type { LoopScheduleCreate, LoopScheduleEdit, LoopScheduleLike, LoopScheduleTask } from '../src/loop.js'

const HEARTBEAT_TEMPLATE = fileURLToPath(new URL('./fixtures/rsi/HEARTBEAT.md', import.meta.url))

function iterateHeartbeatPrompt(): string {
  const template = readFileSync(HEARTBEAT_TEMPLATE, 'utf8')
  const between = /<!-- heartbeat-template:start -->([\s\S]*?)<!-- heartbeat-template:end -->/.exec(template)
  if (between === null) throw new Error('.rsi/HEARTBEAT.md has no heartbeat template between its markers')
  return (between[1] ?? '')
    .replaceAll('{{NEXT_ROUND}}', '23')
    .replaceAll('{{LAST_ROUND_SUMMARY}}', 'round 22 — checkpoint durationMs (OK)')
}

function delivery(prompt: string): UserMessage {
  return createUserMessage({
    content: [{
      type: 'text',
      text: '[SCHEDULE REMINDER]\nThis is a scheduled message from the user\n' +
        'schedule_id_json: "schedule-identity"\noccurrence_at: 2026-11-19T01:07:01.365Z\n' +
        `reminder_prompt_json: ${JSON.stringify(prompt)}`,
    }],
    source: { kind: 'schedule' } as never,
  }) as unknown as UserMessage
}

function agentOf(sessionId = 'session-a'): unknown {
  return { session: { id: sessionId, header: {} } }
}

function brakePort(verdict: { kind: 'continue' } | { kind: 'stop'; code: string; detail: string } = { kind: 'continue' }) {
  return {
    review: vi.fn(() => verdict as never),
    admit: vi.fn(),
    stop: vi.fn(async () => {}),
  }
}

async function throughWaterfall(
  loop: unknown,
  messages: UserMessage[],
): Promise<{ decision: unknown, nextCalls: number }> {
  const ctx = new Context()
  installHeartbeatListen({
    ctx: ctx as never,
    logger: { warn: () => {} },
    enabled: true,
    loop: loop as never,
    config: resolveConfig({ workflowDefault: 'on' }),
    options: { dir: mkdtempSync(join(tmpdir(), 'heartbeat-identity-wf-')) },
  })
  let nextCalls = 0
  try {
    const decision = await ctx.waterfall(
      'agent/pre-step',
      { agent: agentOf(), messages, turn: 1, step: 1, signal: new AbortController().signal } as never,
      async () => { nextCalls += 1; return { kind: 'enter', messages } },
    )
    return { decision, nextCalls }
  } finally {
    await ctx.fiber.dispose()
  }
}

function row(over: Partial<LoopScheduleTask> & { id: string }): LoopScheduleTask {
  return {
    title: LOOP_TASK_TITLE,
    prompt: `${LOOP_PROMPT_PREFIX} Loop heartbeat: continue`,
    kind: 'rrule',
    rrule: 'RRULE:FREQ=MINUTELY;INTERVAL=60;COUNT=3',
    scheduledAt: '2026-11-19T01:00:00.000Z',
    status: 'active',
    target: { kind: 'session', sessionId: 'session-a' },
    ...over,
  }
}

function iterateRow(): LoopScheduleTask {
  return row({
    id: 'task-iterate',
    title: ITERATE_TASK_TITLE,
    prompt: '# RSI heartbeat — round 23\n\nThis message was delivered by an Automation task',
  })
}

class RecordingSchedule implements LoopScheduleLike {
  constructor(public rows: LoopScheduleTask[]) {}
  readonly edits: LoopScheduleEdit[] = []
  readonly creates: LoopScheduleCreate[] = []

  async create(request: LoopScheduleCreate): Promise<LoopScheduleTask> {
    this.creates.push(request)
    const task = row({
      id: `task-created-${this.creates.length}`,
      title: request.title,
      prompt: request.prompt,
      rrule: request.timing.rrule,
      target: request.target,
    })
    this.rows = [...this.rows, task]
    return task
  }

  async catalog(): Promise<LoopScheduleTask[]> {
    return this.rows.map(entry => ({ ...entry }))
  }

  async edit(request: LoopScheduleEdit): Promise<unknown> {
    this.edits.push(request)
    const found = this.rows.find(entry => entry.id === request.id)
    if (request.action === 'delete') {
      this.rows = this.rows.filter(entry => entry.id !== request.id)
      return { id: request.id, action: 'delete' }
    }
    return found === undefined ? undefined : { ...found }
  }
}

describe('the two heartbeats have identities that cannot be confused', () => {
  it('gives the Loop heartbeat its own name, marker, route and tool', () => {
    expect(LOOP_TASK_TITLE).toBe('Loop heartbeat')
    expect(LOOP_PROMPT_PREFIX).toBe('[dsh-workflow loop]')
    expect(LOOP_ROUTE_PATH).toBe('/dsh-workflow/loop')
    expect(LOOP_TOOL_NAME).toBe('dsh_loop')
  })

  it('gives the Iterate heartbeat a prompt that carries none of the Loop identity', () => {
    const iterate = iterateHeartbeatPrompt()
    expect(iterate.trimStart().startsWith('# RSI heartbeat — round 23')).toBe(true)
    expect(iterate.includes(LOOP_PROMPT_PREFIX)).toBe(false)
    expect(iterate.includes('dsh-workflow loop')).toBe(false)
    expect(iterate.includes(LOOP_TASK_TITLE)).toBe(false)
    const loop = defaultLoopPrompt(3)
    expect(loop.includes('RSI heartbeat')).toBe(false)
    expect(loop.trimStart().startsWith('# RSI heartbeat')).toBe(false)
  })

  it('reads each prompt as exactly one identity, and the Iterate one as the plugin\'s none', () => {
    const iterate = iterateHeartbeatPrompt()
    expect(isLoopHeartbeat(defaultLoopPrompt(3))).toBe(true)
    expect(isLoopHeartbeat(
      'reminder_prompt_json: ' + JSON.stringify(defaultLoopPrompt(3)),
    )).toBe(true)
    expect(isLoopHeartbeat(iterate)).toBe(false)
    const framedIterate = '[SCHEDULE REMINDER]\nThis is a scheduled message from the user\n' +
      'schedule_id_json: "schedule-identity"\noccurrence_at: 2026-11-19T01:07:01.365Z\n' +
      `reminder_prompt_json: ${JSON.stringify(iterate)}`
    expect(isLoopHeartbeat(framedIterate)).toBe(false)
  })
})

describe('the narrow listener is the dispatcher, and it reads identity rather than text', () => {
  it('passes an Iterate delivery through without consulting a brake', async () => {
    const loop = brakePort()
    const message = delivery(iterateHeartbeatPrompt())
    const { decision, nextCalls } = await throughWaterfall(loop, [message])
    expect(decision).toEqual({ kind: 'enter', messages: [message] })
    expect(nextCalls).toBe(1)
    expect(loop.review).not.toHaveBeenCalled()
    expect(loop.stop).not.toHaveBeenCalled()
  })

  it('reviews a Loop delivery and lets the turn continue', async () => {
    const loop = brakePort({ kind: 'continue' })
    const message = delivery(defaultLoopPrompt(3))
    const { decision, nextCalls } = await throughWaterfall(loop, [message])
    expect(decision).toEqual({ kind: 'enter', messages: [message] })
    expect(nextCalls).toBe(1)
    expect(loop.review).toHaveBeenCalledTimes(1)
    expect(loop.stop).not.toHaveBeenCalled()
  })

  it('treats a user message that pastes the Loop marker as an ordinary turn', async () => {
    const loop = brakePort()
    const pasted = createUserMessage({
      content: [{ type: 'text', text: `${LOOP_PROMPT_PREFIX} Loop heartbeat: continue` }],
      source: { kind: 'user' } as never,
    }) as unknown as UserMessage
    const { decision, nextCalls } = await throughWaterfall(loop, [pasted])
    expect(decision).toEqual({ kind: 'enter', messages: [pasted] })
    expect(nextCalls).toBe(1)
    expect(loop.review).not.toHaveBeenCalled()
  })

  it('stops a Loop delivery, and never a delivery that only looks like one', async () => {
    const loop = brakePort({ kind: 'stop', code: 'loop/stop-file', detail: 'stop marker exists' })

    const iterate = delivery(iterateHeartbeatPrompt())
    expect(await throughWaterfall(loop, [iterate])).toEqual({ decision: { kind: 'enter', messages: [iterate] }, nextCalls: 1 })
    expect(loop.review).not.toHaveBeenCalled()
    expect(loop.stop).not.toHaveBeenCalled()

    const beat = delivery(defaultLoopPrompt(3))
    expect(await throughWaterfall(loop, [beat])).toEqual({ decision: { kind: 'reject' }, nextCalls: 0 })
    expect(loop.review).toHaveBeenCalledTimes(1)
    expect(loop.stop).toHaveBeenCalledWith({ sessionId: 'session-a', code: 'loop/stop-file', detail: 'stop marker exists' })
  })
})

describe('the Loop service never adopts, charges or deletes the Iterate task', () => {
  it('ignores an Iterate row when it reads the switch state', async () => {
    const schedule = new RecordingSchedule([iterateRow()])
    const service = createLoopService({ schedule: () => schedule, logger: { warn: vi.fn() } })
    expect(await service.status({ sessionId: 'session-a' })).toEqual({ open: false, sessionId: 'session-a' })
    expect(isLoopSlot(iterateRow())).toBe(false)
    expect(isLoopTask(iterateRow())).toBe(false)
  })

  it('leaves the Iterate row stored when the loop is closed, archived, or unloaded', async () => {
    const schedule = new RecordingSchedule([row({ id: 'task-loop' }), iterateRow()])
    const service = createLoopService({ schedule: () => schedule, logger: { warn: vi.fn() } })
    expect(await service.close({ sessionId: 'session-a' })).toEqual({ open: false, sessionId: 'session-a' })
    expect(schedule.rows.map(entry => entry.id)).toEqual(['task-iterate'])
    expect(await service.forgetSession('session-a')).toBe(0)
    expect(await service.stopAll('plugin unload')).toBe(0)
    expect(schedule.rows.map(entry => entry.id)).toEqual(['task-iterate'])
    expect(schedule.edits).toEqual([{ id: 'task-loop', action: 'delete' }])
  })
})

function iterateService(schedule: LoopScheduleLike) {
  return createLoopService({
    schedule: () => schedule,
    logger: { warn: vi.fn() },
    identity: { title: ITERATE_TASK_TITLE, defaultPrompt: () => '# RSI heartbeat — self-iteration round' },
  })
}

describe('the Iterate service never adopts, charges or deletes the Loop task', () => {
  it('reads its own row only, never the loop\'s', async () => {
    const schedule = new RecordingSchedule([row({ id: 'task-loop' })])
    const service = iterateService(schedule)
    expect(await service.status({ sessionId: 'session-a' })).toEqual({ open: false, sessionId: 'session-a' })
    expect(schedule.rows.map(entry => entry.id)).toEqual(['task-loop'])
  })

  it('closes its own row and leaves the loop\'s', async () => {
    const schedule = new RecordingSchedule([row({ id: 'task-loop' }), iterateRow()])
    const service = iterateService(schedule)
    expect(await service.close({ sessionId: 'session-a' })).toEqual({ open: false, sessionId: 'session-a' })
    expect(schedule.rows.map(entry => entry.id)).toEqual(['task-loop'])
    expect(schedule.edits).toEqual([{ id: 'task-iterate', action: 'delete' }])
  })

  it('sweeps its own row only on archive and on unload', async () => {
    const schedule = new RecordingSchedule([row({ id: 'task-loop' }), iterateRow()])
    const service = iterateService(schedule)
    expect(await service.forgetSession('session-a')).toBe(1)
    expect(schedule.rows.map(entry => entry.id)).toEqual(['task-loop'])
    expect(await service.stopAll('plugin unload')).toBe(0)
    expect(schedule.rows.map(entry => entry.id)).toEqual(['task-loop'])
  })

  it('drops a duplicate RSI row on open instead of delivering twice', async () => {
    const schedule = new RecordingSchedule([
      row({ id: 'task-loop' }),
      iterateRow(),
      row({ id: 'task-iterate-2', title: ITERATE_TASK_TITLE, prompt: '# RSI heartbeat — round 22' }),
    ])
    const service = iterateService(schedule)
    await service.open({ sessionId: 'session-a' })
    expect(schedule.rows.map(entry => entry.id)).toEqual(['task-loop', 'task-iterate'])
  })

  it('opens the RSI slot with an unmarked prompt and leaves the loop\'s row alone', async () => {
    const schedule = new RecordingSchedule([row({ id: 'task-loop' })])
    const service = iterateService(schedule)
    const opened = await service.open({ sessionId: 'session-a' })
    expect(opened.open).toBe(true)
    const created = schedule.creates[0]!
    expect(created.title).toBe(ITERATE_TASK_TITLE)
    expect(created.prompt.startsWith(LOOP_PROMPT_PREFIX)).toBe(false)
    expect(isLoopHeartbeat(created.prompt)).toBe(false)
    expect(schedule.rows.map(entry => entry.title)).toEqual([LOOP_TASK_TITLE, ITERATE_TASK_TITLE])
  })
})

describe('the reserved name is a slot, and the marker is the routing identity', () => {
  it('treats a row named Loop heartbeat without the marker as this plugin\'s slot, not as a heartbeat', () => {
    const edited = row({ id: 'task-edited', prompt: 'a prompt the operator rewrote' })
    expect(isLoopSlot(edited)).toBe(true)
    expect(isLoopTask(edited)).toBe(false)
    expect(isLoopHeartbeat(edited.prompt)).toBe(false)
  })

  it('stays out of every other task, whatever its prompt says', () => {
    expect(isLoopSlot(row({ id: 'x', title: 'Someone else task' }))).toBe(false)
    expect(isLoopSlot(row({ id: 'x', kind: 'every' }))).toBe(false)
    expect(isLoopSlot(row({ id: 'x' }), 'session-b')).toBe(false)
    expect(isLoopSlot(row({ id: 'x', title: 'RSI heartbeat', prompt: '# RSI heartbeat — round 23' }))).toBe(false)
  })
})
