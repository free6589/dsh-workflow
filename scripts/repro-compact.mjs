
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'


function installDir() {
  const candidates = [
    process.env.DSH_INSTALL_DIR,
    path.join(path.dirname(execFileSync('which', ['dsh']).toString().trim()), '..'),
  ].filter(Boolean)
  for (const candidate of candidates) {
    const resolved = path.resolve(candidate)
    if (existsSync(path.join(resolved, 'node_modules', '@deepseek-ai', 'dsh-token-meter', 'lib', 'index.js'))) {
      return resolved
    }
  }
  throw new Error('local DSH install not found: set DSH_INSTALL_DIR to the @deepseek-ai/dsh package directory')
}

const DSH = installDir()
const core = (pkg, sub = 'lib/index.js') => pathToFileURL(path.join(DSH, 'node_modules', '@deepseek-ai', pkg, sub)).href

const { default: TokenMeter } = await import(core('dsh-token-meter'))
const { ManualCompactionError } = await import(core('dsh-compaction'))
const { default: BasicCompactionEngine } = await import(core('dsh-compaction-basic'))
const compactCommand = await import(core('dsh-command-compact'))


const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const { Session } = await import(pathToFileURL(path.join(repo, 'node_modules/@deepseek-ai/dsh-session/lib/index.js')).href)
const { createUserMessage } = await import(pathToFileURL(path.join(repo, 'node_modules/@deepseek-ai/dsh-llm/lib/index.js')).href)
const records = await import(pathToFileURL(path.join(repo, 'lib/records.js')).href)
const { FIXED_INSTANT_RECEIPT } = await import(pathToFileURL(path.join(repo, 'lib/config.js')).href)

const keepOrphan = process.argv.includes('--keep-orphan')
const logger = { warn: () => {}, info: () => {} }

function sessionAtPreStep() {
  const session = Session.create('repro-compact')
  session.append('turn/start', { turn: 1 })
  session.append('user/message', createUserMessage({
    content: [{ type: 'text', text: 'run the workflow' }],
    source: { kind: 'user' },
  }), { surfaceOp: 'append' })
  return session
}

function meter() {
  const instance = Object.create(TokenMeter.prototype)
  instance.states = new WeakMap()
  instance.ctx = { get: () => undefined }
  return instance
}

function compaction(session) {
  const engine = Object.create(BasicCompactionEngine.prototype)
  engine.config = {}
  engine.ctx = { tokenMeter: meter(), get: () => undefined }
  engine.warnedPressureConfigTargets = new Set()
  engine.overflowRetries = new WeakMap()
  engine.overflowAgents = new WeakMap()
  const agent = {
    session,
    runMaintenance: async (operation) => operation(new AbortController().signal),
  }
  return { engine, agent }
}

async function compactText(session) {
  let definition
  const ctx = {
    commands: { register: (def) => { definition = def; return () => {} } },
    effect: (generator) => {
      const iterator = generator()
      for (let step = iterator.next(); step.done !== true; step = iterator.next());
    },
    compaction: {
      compactNow: (agent, signal, commandId) => compaction(session).engine.compactNow(agent, signal, commandId),
    },
  }
  compactCommand.apply(ctx)
  const { agent } = compaction(session)
  return definition.handler({
    agent,
    rawInput: '',
    signal: new AbortController().signal,
    commandId: undefined,
  })
}


const session = sessionAtPreStep()
let wrote
if (keepOrphan) {
  const { createAssistantMessage } = await import(pathToFileURL(path.join(repo, 'node_modules/@deepseek-ai/dsh-llm/lib/index.js')).href)
  session.append('assistant/message', {
    turn: 1,
    step: 0,
    message: createAssistantMessage({
      content: [{ type: 'text', text: '档位：团队档' }],
      source: { provider: 'dsh-workflow', model: 'workflow-receipt' },
    }),
    stream: [],
  }, { surfaceOp: 'append' })
  wrote = 'forced (--keep-orphan)'
} else {
  wrote = records.appendInstantReceipt(session, '档位：团队档', logger) ? 'appended' : 'refused'
}

const rows = session.ownEvents().map(event => ({
  seq: event.seq,
  type: event.type,
  turn: event.data?.turn,
  step: event.data?.step,
  source: event.data?.message?.source,
}))

let measureError = null
let measurement = null
try {
  measurement = meter().measure(session)
} catch (error) {
  measureError = error.message
}

let compactNowError = null
try {
  const { engine, agent } = compaction(session)
  await engine.compactNow(agent, new AbortController().signal)
} catch (error) {
  compactNowError = error instanceof ManualCompactionError ? `${error.code}: ${error.message}` : `raw: ${error.message}`
}

let answer
let commandError = null
try {
  answer = await compactText(session)
} catch (error) {
  commandError = error.message
  answer = { kind: 'threw', text: error.message }
}

console.log(JSON.stringify({
  receiptEnabled: FIXED_INSTANT_RECEIPT,
  writer: wrote,
  events: rows,
  measure: measureError === null
    ? { ok: true, totalTokens: measurement.totalTokens, nodes: measurement.nodes.length }
    : { ok: false, error: measureError },
  compactNow: compactNowError === null ? { ok: true } : { ok: false, error: compactNowError },
  slashCompact: { kind: answer.kind, text: answer.text, ...commandError === null ? {} : { rejected: true } },
}, null, 2))

process.exitCode = answer.kind === 'success' ? 0 : 1
