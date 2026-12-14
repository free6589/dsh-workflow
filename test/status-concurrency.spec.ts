import { mkdtemp, rm, utimes } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, describe, expect, it } from 'vitest'
import { Session, appendPluginRecord } from '@deepseek-ai/dsh-session'
import { PROGRESS_RUN_START } from '../src/records.js'
import { workflowStatusText } from '../src/command.js'
import { checkpointFile, readLatestCheckpointSync } from '../src/checkpoint/wiring.js'
import { writeCheckpoint } from '../src/checkpoint/writer.js'

const scratch: string[] = []

afterEach(async () => {
  await Promise.all(scratch.splice(0).map(dir => rm(dir, { recursive: true, force: true })))
})

async function checkpoint(dir: string, runId: string, taskId: string, sessionId: string): Promise<string> {
  const path = checkpointFile(runId, { dir })
  await writeCheckpoint(path, {
    run: { runId, objective: runId, status: 'cancelled', sessionId },
    plan: { source: 'planner', tasks: [] },
    tasks: [{ id: taskId, title: taskId, status: 'pending', attempts: 1 }],
    time: { startedAtMs: 1, updatedAtMs: 1 },
    minContext: { objective: runId, digest: runId + '-digest' },
  })
  return path
}

describe('/workflow status and concurrent runs', () => {
  it('does not combine the latest journal run with another run\'s newer checkpoint write', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'workflow-status-concurrent-'))
    scratch.push(dir)
    const session = Session.create('sess-status-concurrent' as never)

    appendPluginRecord(session, PROGRESS_RUN_START, { runId: 'run-old', name: '旧 run' } as never)
    appendPluginRecord(session, PROGRESS_RUN_START, { runId: 'run-new', name: '新 run' } as never)

    const oldCheckpoint = await checkpoint(dir, 'run-old', 'old-task', session.id)
    const newCheckpoint = await checkpoint(dir, 'run-new', 'new-task', session.id)

    const now = Date.now()
    await utimes(newCheckpoint, new Date(now - 1_000), new Date(now - 1_000))
    await utimes(oldCheckpoint, new Date(now), new Date(now))

    expect(readLatestCheckpointSync({ dir, sessionId: session.id, runId: 'run-new' })?.checkpoint.run.runId).toBe('run-new')

    const text = workflowStatusText(session, dir)
    expect(text).toContain('Last run: 新 run (run-new)')
    expect(text).toContain('new-task')
    expect(text).not.toContain('old-task')
  })
})

describe('/workflow status on a page with no session yet', () => {
  it('answers without borrowing another session\'s run or its path', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'workflow-status-nosession-'))
    scratch.push(dir)
    const other = Session.create('sess-status-other' as never)
    await checkpoint(dir, 'run-other', 'other-task', other.id)

    const text = workflowStatusText(undefined, dir)
    expect(text).toContain('no session yet')
    expect(text).not.toContain('run-other')
    expect(text).not.toContain('other-task')
    expect(text).not.toContain(dir)
  })
})

describe('/workflow status never prints this machine\'s layout', () => {
  it('names the checkpoint file without the absolute directory', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'workflow-status-redact-'))
    scratch.push(dir)
    const session = Session.create('sess-status-redact' as never)
    appendPluginRecord(session, PROGRESS_RUN_START, { runId: 'run-redact', name: 'redact run' } as never)
    const path = await checkpoint(dir, 'run-redact', 'task-a', session.id)

    const text = workflowStatusText(session, dir)
    expect(text).toContain('Checkpoint:')
    expect(text).toContain(basename(path))
    // Under home the answer says `~/…`, elsewhere `…/name`; either way the
    // directory the reader resolved is not in the text.
    expect(text).toMatch(/\((?:~|…)\//)
    expect(text).not.toContain(dir)
  })
})

describe('an unset toggle says what it means for runs', () => {
  it('names the deployment default, because that is what decides', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'workflow-status-toggle-'))
    scratch.push(dir)
    const session = Session.create('sess-status-toggle' as never)
    const on = workflowStatusText(session, dir, () => 'on')
    expect(on).toContain("never set in this session, so runs follow this deployment's default (on)")
    const off = workflowStatusText(session, dir, () => 'off')
    expect(off).toContain("(off)")
    // No reader means "unknown", never a guess.
    expect(workflowStatusText(session, dir)).toContain('(unknown)')
  })

  it('says an explicit off refuses runs, and an on does not need the reminder', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'workflow-status-toggle-'))
    scratch.push(dir)
    const session = Session.create('sess-status-toggle-on' as never)
    const { setMode } = await import('../src/mode.js')
    setMode(session, { v: 1, enabled: false, turn: 1, setBy: 'command:/workflow off' } as never)
    const text = workflowStatusText(session, dir, () => 'on')
    expect(text).toContain('- Toggle: off (runs are refused here until it is turned back on)')
  })
})

describe('the status line follows the same resume decision the next run makes', () => {
  async function report(
    run: { runId: string, objective: string, status: string, sessionId: string, cause?: string },
    tasks: { id: string, title: string, status: string, attempts: number }[],
    updatedAtMs = 1,
  ): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), 'workflow-status-resume-'))
    scratch.push(dir)
    const session = Session.create('sess-status-resume' as never)
    appendPluginRecord(session, PROGRESS_RUN_START, { runId: run.runId, name: run.runId } as never)
    await writeCheckpoint(checkpointFile(run.runId, { dir }), {
      run: run as never,
      plan: { source: 'planner', tasks: [] } as never,
      tasks: tasks as never,
      time: { startedAtMs: 1, updatedAtMs },
      minContext: { objective: run.objective, digest: run.runId + '-digest' },
    })
    return workflowStatusText(session, dir)
  }

  it('does not call a completed run a resume point', async () => {
    const text = await report(
      { runId: 'run-done', objective: 'done', status: 'completed', sessionId: 'sess-status-resume' },
      [{ id: 't1', title: 't1', status: 'verified', attempts: 1 }],
    )
    expect(text).toContain('— not a resume point')
    expect(text).toContain('already completed')
    expect(text).not.toContain('send the same request again')
  })

  it('does not call a fresh checkpoint resumable while its writer may be alive', async () => {
    const text = await report(
      { runId: 'run-live', objective: 'live', status: 'running', sessionId: 'sess-status-resume' },
      [{ id: 't1', title: 't1', status: 'pending', attempts: 1 }],
      Date.now(),
    )
    expect(text).toContain('— not resumable yet')
    expect(text).toContain('may still be alive')
    expect(text).not.toContain('send the same request again')
  })

  it('says the wait in units a reader can picture, not raw milliseconds', async () => {
    const text = await report(
      { runId: 'run-live', objective: 'live', status: 'running', sessionId: 'sess-status-resume' },
      [{ id: 't1', title: 't1', status: 'pending', attempts: 1 }],
      Date.now(),
    )
    expect(text).not.toMatch(/\d+ ms\b/)
    expect(text).toMatch(/\d+ seconds?/)
  })

  it('speaks the checkpoint cause in words instead of the run\'s own token', async () => {
    const text = await report(
      { runId: 'run-stop', objective: 'stop', status: 'failed', sessionId: 'sess-status-resume', cause: 'unloaded' },
      [{ id: 't1', title: 't1', status: 'pending', attempts: 1 }],
    )
    expect(text).toContain('- Why it stopped (checkpoint): the plugin was unloaded while it was running')
  })

  it('says what a resume really does: re-plan around verified work, not continue it', async () => {
    const text = await report(
      { runId: 'run-open', objective: 'open', status: 'failed', sessionId: 'sess-status-resume' },
      [{ id: 't1', title: 't1', status: 'verified', attempts: 1 }, { id: 't2', title: 't2', status: 'pending', attempts: 1 }],
    )
    expect(text).toContain('— resumable')
    expect(text).toContain('re-planned around what is already verified, not continued mid-task')
    expect(text).toContain('- Unfinished (1): t2')
  })
})
