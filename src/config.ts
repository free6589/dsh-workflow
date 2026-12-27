import z from '@deepseek-ai/schemastery'
import { MAX_LOOP_PROMPT_CHARS } from './loop.js'
import { CHILD_TIMEOUT_MAX_MS } from './timeout.js'
import type { WorkflowConfig, ModelRoute, ResolvedConfig, RoleName, SynthesisPolicy, VerificationLevel } from './types.js'

export const HARD_LIMITS = {
  historyTurns: 1_000_000,
  historyChars: 1_000_000,
  maxQueuedMessages: 8,
  maxConcurrency: 100,
  maxRetries: 3,
  maxTasks: 100,
  maxTotalAgents: 1000,
  chainLength: 50,
  routeChars: 120,
  childTimeoutMs: { min: 1_000, max: CHILD_TIMEOUT_MAX_MS },
  routeInFlight: { min: 1, max: 64 },
  deadRoute: { threshold: 2, routes: 16 },
  maxAttemptsPerTask: 1000,
  loopMaxRounds: 100,
  loopFailStreak: 20,
  loopIntervalMin: 10_080,
  iterateIntervalMin: 10_080,
  recordEntries: 256,
  synthesisSummaryChars: 2_000,
  synthesisDigestChars: 6_000,
} as const

export const LIMIT_CAPS = {
  maxConcurrency: HARD_LIMITS.maxConcurrency,
  maxTasks: HARD_LIMITS.maxTasks,
  loopMaxRounds: HARD_LIMITS.loopMaxRounds,
  loopFailStreak: HARD_LIMITS.loopFailStreak,
  loopIntervalMin: HARD_LIMITS.loopIntervalMin,
  iterateIntervalMin: HARD_LIMITS.iterateIntervalMin,
  childTimeoutMs: HARD_LIMITS.childTimeoutMs.max,
} as const

export type LimitField = keyof typeof LIMIT_CAPS

export const DEFAULT_TIMEOUT_MS = 0

export const DEFAULT_CHILD_TIMEOUT_MS = 7_200_000

export const FIXED_TIMEOUT_MS = DEFAULT_TIMEOUT_MS

export const MAX_TIMER_DELAY_MS = 2_147_483_647

export const FIXED_MAX_RETRIES = 1

export const DEFAULT_MAX_TASKS = 10

export const DEFAULT_REPLAN = true

export const DEFAULT_WARN_ON_CROSS_RUN_WRITE_OVERLAP = false

export const DEFAULT_SWITCH_ON_RATE_LIMIT = true

export const DEFAULT_VERIFICATION_LEVEL: VerificationLevel = 'evidence'

export const FIXED_SWITCH_ON_WITHOUT_RATE_LIMIT: Array<'server-error' | 'connection' | 'timeout' | 'model-unavailable' | 'format-error' | 'agent-start-failed'> = [
  'server-error',
  'connection',
  'timeout',
  'model-unavailable',
  'format-error',
  'agent-start-failed',
]

export const DEFAULT_LOOP_ENABLED = false
export const DEFAULT_BLOCK_INTAKE = true
export const DEFAULT_FORCE_TEAM_ROUTING = true
export const DEFAULT_SCHEDULE_VERIFIED_WORK = false
export const DEFAULT_LOOP_MAX_ROUNDS = 10
export const DEFAULT_LOOP_FAIL_STREAK = 3
export const DEFAULT_LOOP_INTERVAL_MIN = 0

export const DEFAULT_ITERATE_INTERVAL_MIN = 0

export const DEFAULT_ITERATE_TEMPLATE = [
  "# RSI heartbeat — self-iteration round",
  "",
  "Delivered by an Automation task (source.kind = \"schedule\"), not by the operator.",
  "Nobody answers inside this turn: do not ask, do not wait for approval. Decide,",
  "do one bounded round, record it, end the turn.",
  "",
  "## Pick the topic (two sources, POOL first)",
  "",
  "1. POOL first: read `.rsi/POOL.md` and take the highest-priority item that is not",
  "   DONE. Its anchors are the requirement; do not re-derive what it already names.",
  "2. Only when the POOL has nothing actionable, fall through in this order: open",
  "   TODO and FAIL rows in `.rsi/STATE.md` and `.rsi/LOG.md`, then open GitHub",
  "   issues, then research notes or papers that name a defect in this repository.",
  "",
  "At least one item lands per round. A round that lands nothing is a STOP, not an",
  "empty round: say why and end.",
  "",
  "## Size the change before starting",
  "",
  "- Small fix (one file, no public surface, no behavior change): implement it",
  "  directly. No research round, no new document.",
  "- Big change (new feature, cross-file behavior, public surface, or anything the",
  "  POOL has not approved): first record a RESEARCH entry in",
  "  `docs/knowledge/RESEARCH.md` with measured facts and file anchors, and get the",
  "  item approved in `.rsi/POOL.md`. Without that approval it is not this round's",
  "  work.",
  "- Never cite a paper, benchmark, issue or upstream commit you did not read. No",
  "  invented references, no invented numbers; an unverified claim is HYPOTHESIS.",
  "",
  "## Execute R1–R6",
  "",
  "R1 read AGENTS.md, PROTOCOL, STATE, LOG, HANDOFF and CHANGELOG.",
  "R2 update the pool, then pick exactly one theme by its priority order.",
  "R3 implement only that theme.",
  "R4 self-test: the change fails before and passes after; no test is weakened.",
  "R5 write the round report in `.rsi/ROUND.md` with evidence paths and NOT_RUN items.",
  "R6 do not commit, tag or publish on your own; the operator's release path does.",
  "",
  "## Triple review before calling the round done",
  "",
  "1. Self-review the diff against the round's theme: nothing unrelated, no secret,",
  "   no new runtime dependency without a recorded reason.",
  "2. `npm run ci` green and `npm run verify:lib` byte-identical.",
  "3. A live check on a copied profile (never the operator's profile), transcript",
  "   saved under `.rsi/evidence/round-NNN/` with credentials redacted.",
  "",
  "A review that cannot run is recorded as NOT_RUN with the reason. Never claim a",
  "live result that was not observed.",
  "",
  "## Four brakes (stop, do not negotiate)",
  "",
  "1. `.rsi/STOP` exists: stop, open nothing.",
  "2. The previous round is unclosed, or tracked files are dirty: do not open a new",
  "   round; say what is unclosed in one or two sentences and end the turn.",
  "3. Two consecutive rounds landed nothing: stop and report.",
  "4. The day's round or token budget is spent: stop; the next heartbeat decides again.",
  "",
  "## Forbidden zones",
  "",
  "- No API keys, tokens, cookies, passwords or private keys in source, tests, docs,",
  "  commits, logs or evidence; redact before saving.",
  "- No force-push, no moving or overwriting a published tag, no rewriting shared",
  "  history.",
  "- No changes to the DSH core repository or to another profile: this repository only.",
  "- No weakening of tests, CI or release checks to make a round pass.",
  "- No npm publish, release or repository-visibility change without explicit",
  "  authorization.",
].join('\n')

export const DEFAULT_MAX_CONCURRENCY = 10

export const FIXED_MAX_ACTIVE_RUNS = 2
export const FIXED_MAX_ACTIVE_RUNS_TOTAL = 8
export const FIXED_HISTORY_TURNS = 20
export const FIXED_HISTORY_CHARS = 20_000
export const FIXED_RECORD_LIMIT = 256
export const FIXED_HUMAN_SUMMARY = true
export const FIXED_SHOW_DIAGNOSTICS = false
export const FIXED_ANSWER_STRATEGY = 'in-turn' as const
export const FIXED_TRIAGE_CLASSIFIER = 'rules' as const
export const FIXED_RECORD_RUNS = true
export const FIXED_SHOW_PROGRESS = true
export const FIXED_SWITCH_ON: Array<'rate-limit' | 'server-error' | 'connection' | 'timeout' | 'model-unavailable' | 'format-error' | 'agent-start-failed'> = []
export const FIXED_UNLOAD_DRAIN_MS = 45_000
export const FIXED_UNLOAD_DRAIN_QUIET_MS = 1_500
export const FIXED_UNLOAD_DRAIN_STEP_MS = 250

export const DEFAULT_MAX_ACTIVE_RUNS = 2

export const DEFAULT_MAX_ACTIVE_RUNS_TOTAL = 8

export const CONFIG_VERSION = 2

export const CONFIG_KEYS = [
  'toolName',
  'workflowDefault',
  'taskTitleLanguage',
  'roles',
  'guardianModel',
  'synthesis',
  'maxConcurrency',
  'maxTasks',
  'timeoutMs',
  'childTimeoutMs',
  'replan',
  'warnOnCrossRunWriteOverlap',
  'switchOnRateLimit',
  'verificationLevel',
  'loopEnabled',
  'loopMaxRounds',
  'loopFailStreak',
  'loopIntervalMin',
  'iterateIntervalMin',
  'iterateTemplate',
  'blockIntake',
  'forceTeamRouting',
  'scheduleVerifiedWork',
  'configVersion',
] as const

export const ROLE_KEYS = ['planner', 'worker', 'verifier', 'synthesizer', 'supervisor'] as const

export const ROUTE_KEYS = ['provider', 'model', 'maxInFlight'] as const

const GUARDIAN_MODEL_KEYS = ['provider', 'model'] as const

export const REMOVED_CONFIG_KEYS = [
  'enforceGate',
  'gateRequired',
  'gateScope',
  'gatePreset',
  'answerStrategy',
  'triageAsk',
  'triageModel',
  'triageClassifier',
  'triageFollowupAsFast',
  'instantReceipt',
  'humanSummary',
  'showDiagnostics',
  'historyTurns',
  'historyChars',
  'maxQueuedMessages',
  'maxRetries',
  'maxActiveRuns',
  'maxActiveRunsTotal',
  'subagentProvider',
  'switchOn',
  'recordRuns',
  'recordLimit',
  'showProgress',
  'mode',
  'grokDefault',
  'legacyGate',
] as const

const TOOL_NAME = /^[a-z][a-z0-9_]{1,40}$/

const recordedRemovedKeys = new Set<string>()

export function takeRemovedKeys(): string[] {
  const out = [...recordedRemovedKeys]
  recordedRemovedKeys.clear()
  return out
}

export function removedKeyWarning(key: string): string {
  return `configuration key "${key}" was removed in an earlier release: its stored value is ignored, ` +
    `and the rest of the row loads normally (delete that line when convenient). ` +
    `已忽略已删除的配置键 "${key}"：存的值不生效，这一行其余配置照常载入，方便时可把那一行删掉`
}

export interface LimitOverrun {
  field: LimitField
  stored: number
  cap: number
}

const recordedOverruns = new Map<string, LimitOverrun>()

export function takeLimitOverruns(): LimitOverrun[] {
  const out = [...recordedOverruns.values()]
  recordedOverruns.clear()
  return out
}

function recordOverrun(field: LimitField, stored: number): void {
  recordedOverruns.set(`${field}:${stored}`, { field, stored, cap: LIMIT_CAPS[field] })
}

export function limitOverrunWarning({ field, stored, cap }: LimitOverrun): string {
  return `${field} is ${stored}, over the hard maximum ${cap}: it now takes effect as ${cap} (repaired). `
    + `已按 ${cap} 生效（原值 ${stored} 超过上限 ${cap}），请在设置页确认`
}

function clampedLimit(field: LimitField, min: number) {
  const cap = LIMIT_CAPS[field]
  return z.transform(z.natural().min(min), (value: number): number => {
    if (!(value > cap)) return value
    recordOverrun(field, value)
    return cap
  }).extra('max', cap)
}

export const Config = z.object({
  toolName: z.string().default('dsh_workflow'),
  workflowDefault: z.union([z.const('on'), z.const('off')]).default('off').volatile(),
  taskTitleLanguage: z.union([z.const('follow'), z.const('input'), z.const('zh'), z.const('en')])
    .default('follow').description('Language for planner-generated task titles: follow the WebUI, detect the request language, or use Chinese/English. 自动生成的任务名称语言：跟随 WebUI、按用户输入判断，或固定中文/英文')
    .volatile(),
  maxConcurrency: clampedLimit('maxConcurrency', 1).default(DEFAULT_MAX_CONCURRENCY).volatile(),
  maxTasks: clampedLimit('maxTasks', 1).default(DEFAULT_MAX_TASKS).volatile(),
  timeoutMs: z.natural().min(0).max(Number.MAX_SAFE_INTEGER).default(DEFAULT_TIMEOUT_MS).volatile(),
  childTimeoutMs: clampedLimit('childTimeoutMs', HARD_LIMITS.childTimeoutMs.min).default(DEFAULT_CHILD_TIMEOUT_MS)
    .description('Per child-call stall budget in milliseconds, 1000-7200000 (default 120 minutes). One agent() call runs this long before the run stops waiting on it; the run deadline still caps the whole run. 单次子调用能跑多久，毫秒，1000-7200000（默认 120 分钟）；单次调用超时只重试该任务，运行死线仍是整轮上限')
    .volatile(),
  replan: z.boolean().default(DEFAULT_REPLAN)
    .description('On by default: a message sent while a run is working is answered at once and joins the live plan at the next wave boundary (settled work is never redone); off, it starts its own round. 默认打开：跑中发来的消息立刻回执并在下个波边界并入活计划（已验证的成果不重跑）；关掉后另起一轮')
    .volatile(),
  warnOnCrossRunWriteOverlap: z.boolean().default(DEFAULT_WARN_ON_CROSS_RUN_WRITE_OVERLAP)
    .description('Off by default: on, a run whose declared write paths overlap a run still in progress says so in its run view and the plugin log — nothing is blocked or queued, and a run that declares no write paths is never compared. 默认关闭：打开后，新运行的声明写入路径与仍在跑的运行重叠时，在运行视图和插件日志里点名说明；不阻塞、不排队；没有声明写入路径的运行不参与比对')
    .volatile(),
  switchOnRateLimit: z.boolean().default(DEFAULT_SWITCH_ON_RATE_LIMIT)
    .description('On by default: a rate-limited (429) route advances to the next model in the chain. Off: only the other failure classes advance, and a 429 keeps the route for the task retry. 默认打开：限流（429）时换下一个模型；关掉后只有其它失败类别换人，429 留在原路由交给任务重试')
    .volatile(),
  verificationLevel: z.union([z.const('evidence'), z.const('structural')]).default(DEFAULT_VERIFICATION_LEVEL)
    .description('How strictly acceptance criteria must be evidenced. "evidence" (default): every criterion needs its own verifier evidence. "structural": a criterion the verifier could not inspect may be backed by one distinct passing command (exit 0) it ran instead. Neither turns verification off. \u9a8c\u6536\u6807\u51c6\u7684\u8bc1\u636e\u7ea7\u522b\uff1a"evidence"\uff08\u9ed8\u8ba4\uff09\u6bcf\u6761\u90fd\u8981\u72ec\u7acb\u8bc1\u636e\uff1b"structural"\u5141\u8bb8\u7528\u201c\u9a8c\u8bc1\u8005\u81ea\u5df1\u8dd1\u8fc7\u4e14\u9000\u51fa\u7801 0 \u7684\u4e00\u6761\u547d\u4ee4\u201d\u9876\u66ff\u53d9\u8ff0\uff0c\u4e00\u6761\u547d\u4ee4\u53ea\u80fd\u9876\u4e00\u6761\u3002\u4e24\u6863\u90fd\u4e0d\u4f1a\u5173\u6389\u9a8c\u8bc1')
    .volatile(),
  loopEnabled: z.boolean().default(DEFAULT_LOOP_ENABLED)
    .description('Off by default: a run repeats only while this is on. 默认关闭：打开后才会按同一目标续跑')
    .volatile(),
  loopMaxRounds: clampedLimit('loopMaxRounds', 1).default(DEFAULT_LOOP_MAX_ROUNDS)
    .description('Rounds at most, 1-100 (above 100 takes effect as 100). 最多跑几轮，1-100（超过 100 按 100 生效）')
    .volatile(),
  loopFailStreak: clampedLimit('loopFailStreak', 1).default(DEFAULT_LOOP_FAIL_STREAK)
    .description('Stop the loop after this many consecutive failed rounds, 1-20. 连续失败几轮就停，1-20')
    .volatile(),
  loopIntervalMin: clampedLimit('loopIntervalMin', 0).default(DEFAULT_LOOP_INTERVAL_MIN)
    .description('Minutes between rounds, 0-10080; 0 asks for the loop floor (at least 60), not "start now". 两轮之间隔几分钟，0-10080；0 表示用下限（至少 60 分钟），不是立刻开始')
    .volatile(),
  iterateIntervalMin: clampedLimit('iterateIntervalMin', 0).default(DEFAULT_ITERATE_INTERVAL_MIN)
    .description('Minutes between self-iteration heartbeats, 0-10080; 0 asks for the floor (at least 60), not "start now". 自迭代心跳间隔几分钟，0-10080；0 表示用下限（至少 60 分钟），不是立刻开始')
    .volatile(),
  iterateTemplate: z.string().default(DEFAULT_ITERATE_TEMPLATE)
    .description('Prompt template stored in the self-iteration heartbeat task; whitespace-only falls back to the built-in default, at most 4000 characters. 自迭代心跳任务存储的提示词模板；纯空白回退到内置默认，最多 4000 字符')
    .volatile(),
  blockIntake: z.boolean().default(DEFAULT_BLOCK_INTAKE)
    .description('On by default: the block intake (its six tools and its supervisor) is registered on a default load; off registers none of them. 默认开启：接单台的六个工具与监工随默认加载注册；关掉才一个都不注册'),
  forceTeamRouting: z.boolean().default(DEFAULT_FORCE_TEAM_ROUTING)
    .description('On by default: a message that asks for a team gets one fixed instruction appended to the prompt it is sent with. Nothing enforces the split: a model that ignores it answers normally. Off registers nothing. 默认开启：命中团队关键词的消息会在提示词尾部追加一段硬指令；没有任何东西强制执行，模型无视它就照常作答；关掉则什么都不注册'),
  scheduleVerifiedWork: z.boolean().default(DEFAULT_SCHEDULE_VERIFIED_WORK)
    .description('Off by default: a scheduler-triggered turn carries one fixed instruction to run its work as a verified workflow and report per-criterion evidence. Nothing enforces it; a model that ignores it answers as chat. On costs several child calls per beat. 默认关闭：定时触发的一轮会带一段固定指令，要求把它要做的事当成带验证的工作流来跑，并按条给证据；没有任何东西强制执行，模型无视就照常作答；开启后每个心跳要多花几次子调用'),
  roles: z.object({
    planner: z.array(z.object({ provider: z.string().default(''), model: z.string(), maxInFlight: z.natural().min(HARD_LIMITS.routeInFlight.min).max(HARD_LIMITS.routeInFlight.max) })).default([]),
    worker: z.array(z.object({ provider: z.string().default(''), model: z.string(), maxInFlight: z.natural().min(HARD_LIMITS.routeInFlight.min).max(HARD_LIMITS.routeInFlight.max) })).default([]),
    verifier: z.array(z.object({ provider: z.string().default(''), model: z.string(), maxInFlight: z.natural().min(HARD_LIMITS.routeInFlight.min).max(HARD_LIMITS.routeInFlight.max) })).default([]),
    synthesizer: z.array(z.object({ provider: z.string().default(''), model: z.string(), maxInFlight: z.natural().min(HARD_LIMITS.routeInFlight.min).max(HARD_LIMITS.routeInFlight.max) })).default([]),
    supervisor: z.array(z.object({ provider: z.string().default(''), model: z.string(), maxInFlight: z.natural().min(HARD_LIMITS.routeInFlight.min).max(HARD_LIMITS.routeInFlight.max) })).default([]),
  }).default({ planner: [], worker: [], verifier: [], synthesizer: [], supervisor: [] }).volatile(),
  guardianModel: z.object({
    provider: z.string().default(''),
    model: z.string().default(''),
  }).default({ provider: '', model: '' })
    .description('Single model that judges a stalled child (wait extends 5 min at most twice, never past the run deadline; empty disables adjudication). 判停的单个模型：子代理卡死先取证再判，判 wait 最多延长 5 分钟×2 且不越过运行死线；留空 = 不判停')
    .volatile(),
  synthesis: z.union([z.const('layered'), z.const('model')]).default('layered').volatile(),
  configVersion: z.natural().default(CONFIG_VERSION),
})

export type RouteInput = ModelRoute | string

function closestKey(key: string, accepted: readonly string[]): string | undefined {
  const lower = key.toLowerCase()
  return accepted.find(candidate => candidate.toLowerCase().startsWith(lower.slice(0, 4)))
    ?? accepted.find(candidate => lower.startsWith(candidate.toLowerCase().slice(0, 4)))
}

export function assertKnownKeys(config: Record<string, unknown>): void {
  const known = new Set<string>(CONFIG_KEYS)
  const removed = new Set<string>(REMOVED_CONFIG_KEYS)
  for (const key of Object.keys(config)) {
    if (known.has(key)) continue
    if (removed.has(key)) {
      recordedRemovedKeys.add(key)
      continue
    }
    const suggestion = closestKey(key, CONFIG_KEYS)
    throw new Error(
      `unknown configuration key "${key}"${suggestion === undefined ? '' : ` (did you mean "${suggestion}"?)`}; ` +
      `accepted keys: ${CONFIG_KEYS.join(', ')}`,
    )
  }
  const roles: unknown = config.roles
  if (roles !== undefined && (roles === null || typeof roles !== 'object' || Array.isArray(roles))) {
    throw new Error(
      `roles must be an object of role chains (${ROLE_KEYS.join(', ')}), got ${describeShape(roles)}; ` +
      'a value of the wrong shape reads as "every chain empty", which loads with no route configured',
    )
  }
  assertKnownNestedKeys(roles)
  assertKnownGuardianKeys(config.guardianModel)
}

function describeShape(value: unknown): string {
  if (value === null) return 'null'
  if (Array.isArray(value)) return `an array of ${value.length}`
  if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
    return `a ${typeof value}`
  }
  const text = JSON.stringify(value) ?? String(value)
  return `a ${typeof value} ${text.length > 40 ? `${text.slice(0, 40)}…` : text}`
}

const SQUAD_KEY = 'squad'

function isSquadValue(value: unknown): boolean {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value as Record<string, unknown>).includes(SQUAD_KEY)
}

function assertKnownNestedKeys(roles: unknown): void {
  if (roles === null || typeof roles !== 'object' || Array.isArray(roles)) return
  for (const [role, chain] of Object.entries(roles as Record<string, unknown>)) {
    if (!(ROLE_KEYS as readonly string[]).includes(role)) {
      throw new Error(
        `unknown configuration key "roles.${role}"; ` +
        `accepted roles: ${ROLE_KEYS.join(', ')}`,
      )
    }
    if (!Array.isArray(chain)) {
      if (isSquadValue(chain)) {
        throw new Error(
          `unknown configuration key "roles.${role}.squad": a role cannot point at a squad here; ` +
          'the Host serves squads only as tools over its own ledger, not as a service this plugin can read, ' +
          `so their members cannot be expanded into a chain; write roles.${role} as an array of {provider, model} routes`,
        )
      }
      continue
    }
    for (const [index, route] of chain.entries()) {
      if (route === null || typeof route !== 'object' || Array.isArray(route)) continue
      for (const key of Object.keys(route as Record<string, unknown>)) {
        if ((ROUTE_KEYS as readonly string[]).includes(key)) continue
        if (key === SQUAD_KEY) {
          throw new Error(
            `unknown configuration key "roles.${role}[${index}].squad": a squad cannot fill a route here; ` +
            'the Host serves squads only as tools over its own ledger, not as a service this plugin can read, ' +
            'so their members cannot be expanded into routes; write the route as {provider, model}. ' +
            `accepted route keys: ${ROUTE_KEYS.join(', ')}`,
          )
        }
        const suggestion = closestKey(key, ROUTE_KEYS)
        throw new Error(
          `unknown configuration key "roles.${role}[${index}].${key}"` +
          `${suggestion === undefined ? '' : ` (did you mean "${suggestion}"?)`}; ` +
          `accepted route keys: ${ROUTE_KEYS.join(', ')}`,
        )
      }
    }
  }
}

function assertKnownGuardianKeys(guardian: unknown): void {
  if (guardian === undefined || guardian === null) return
  if (typeof guardian !== 'object' || Array.isArray(guardian)) return
  for (const key of Object.keys(guardian as Record<string, unknown>)) {
    if ((GUARDIAN_MODEL_KEYS as readonly string[]).includes(key)) continue
    const suggestion = closestKey(key, GUARDIAN_MODEL_KEYS)
    throw new Error(
      `unknown configuration key "guardianModel.${key}"` +
      `${suggestion === undefined ? '' : ` (did you mean "${suggestion}"?)`}; ` +
      `accepted guardianModel keys: ${GUARDIAN_MODEL_KEYS.join(', ')}`,
    )
  }
}

function normalizeRoute(entry: RouteInput, path: string): ModelRoute {
  if (typeof entry === 'string') {
    const model = entry.trim()
    if (model === '') throw new Error(`${path} must name a model, not an empty string`)
    return { model }
  }
  if (entry === null || typeof entry !== 'object') throw new Error(`${path} must be a route object or a model id string`)
  return entry
}

function resolveChain(role: string, chain: Array<RouteInput> | undefined): ModelRoute[] {
  if (chain === undefined) return []
  if (!Array.isArray(chain)) throw new Error(`roles.${role} must be an array of routes`)
  if (chain.length === 0) return []
  if (chain.length > HARD_LIMITS.chainLength) {
    throw new Error(`roles.${role} has ${chain.length} routes; the maximum chain length is ${HARD_LIMITS.chainLength}`)
  }
  const seen = new Set<string>()
  const out: ModelRoute[] = []
  for (const [index, raw] of chain.entries()) {
    const entry = normalizeRoute(raw, `roles.${role}[${index}]`)
    const modelRaw: unknown = (entry as { model?: unknown }).model
    if (modelRaw !== undefined && typeof modelRaw !== 'string') {
      throw new Error(`roles.${role}[${index}].model must be a model id string, got ${typeof modelRaw}`)
    }
    const model = (modelRaw as string | undefined)?.trim() ?? ''
    if (model === '') throw new Error(`roles.${role}[${index}].model must be a non-empty model id`)
    if (model.length > HARD_LIMITS.routeChars) {
      throw new Error(`roles.${role}[${index}].model is longer than ${HARD_LIMITS.routeChars} characters`)
    }
    const providerRaw: unknown = (entry as { provider?: unknown }).provider
    if (providerRaw !== undefined && typeof providerRaw !== 'string') {
      throw new Error(`roles.${role}[${index}].provider must be a provider id string, got ${typeof providerRaw}`)
    }
    const provider = (providerRaw as string | undefined)?.trim() ?? ''
    if (provider.length > HARD_LIMITS.routeChars) {
      throw new Error(`roles.${role}[${index}].provider is longer than ${HARD_LIMITS.routeChars} characters`)
    }
    const maxInFlightRaw = (entry as { maxInFlight?: unknown }).maxInFlight
    let maxInFlight: number | undefined
    if (maxInFlightRaw !== undefined) {
      if (!Number.isInteger(maxInFlightRaw) || (maxInFlightRaw as number) < HARD_LIMITS.routeInFlight.min || (maxInFlightRaw as number) > HARD_LIMITS.routeInFlight.max) {
        throw new Error(`roles.${role}[${index}].maxInFlight must be an integer between ${HARD_LIMITS.routeInFlight.min} and ${HARD_LIMITS.routeInFlight.max}`)
      }
      maxInFlight = maxInFlightRaw as number
    }
    const key = `${provider}/${model}`
    if (seen.has(key)) throw new Error(`roles.${role} repeats the same route twice: ${key}`)
    seen.add(key)
    const route: ModelRoute = provider === '' ? { model } : { provider, model }
    if (maxInFlight !== undefined) route.maxInFlight = maxInFlight
    out.push(route)
  }
  return out
}

function integer(name: string, value: number, min: number, max: number): number {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}`)
  }
  return value
}

function timeoutInteger(name: string, value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > Number.MAX_SAFE_INTEGER) {
    throw new Error(`${name} must be a non-negative integer between 0 and ${Number.MAX_SAFE_INTEGER} (0 = unlimited)`)
  }
  return value
}

export function repairSynthesisInconsistency(raw: WorkflowConfig): { repaired: WorkflowConfig; warnings: string[] } {
  const synthesis = (raw as { synthesis?: unknown }).synthesis
  const chain = raw.roles?.synthesizer
  const length = Array.isArray(chain) ? chain.length : 0
  if (synthesis === 'deterministic') {
    return {
      repaired: { ...raw, synthesis: 'layered' },
      warnings: [
        'synthesis "deterministic" was removed: synthesis now takes effect as "layered" (repaired). 已按 layered 生效，请在设置页确认',
      ],
    }
  }
  if (length === 0 && synthesis === 'model') {
    return {
      repaired: { ...raw, synthesis: 'layered' },
      warnings: [
        'synthesis is "model" but the roles.synthesizer chain is empty: synthesis now takes effect as "layered" (repaired). 已按 layered 生效，请在设置页确认',
      ],
    }
  }
  void length
  return { repaired: raw, warnings: [] }
}

export function repairLimitOverruns(raw: WorkflowConfig): { repaired: WorkflowConfig; warnings: string[] } {
  const out: WorkflowConfig = { ...raw }
  const warnings: string[] = []
  for (const field of Object.keys(LIMIT_CAPS) as LimitField[]) {
    const cap = LIMIT_CAPS[field]
    const stored = (raw as Record<string, unknown>)[field]
    if (typeof stored !== 'number' || !(stored > cap)) continue
    ;(out as Record<string, unknown>)[field] = cap
    recordOverrun(field, stored)
    warnings.push(limitOverrunWarning({ field, stored, cap }))
  }
  return { repaired: warnings.length === 0 ? raw : out, warnings }
}

export function resolveConfig(config: WorkflowConfig = {}): ResolvedConfig {
  assertKnownKeys(config as Record<string, unknown>)
  const configVersion = integer('configVersion', config.configVersion ?? CONFIG_VERSION, 1, CONFIG_VERSION)
  const toolName = config.toolName ?? 'dsh_workflow'
  if (!TOOL_NAME.test(toolName)) {
    throw new Error(`toolName must match ${TOOL_NAME.source}`)
  }
  const roles = {
    planner: resolveChain('planner', config.roles?.planner),
    worker: resolveChain('worker', config.roles?.worker),
    verifier: resolveChain('verifier', config.roles?.verifier),
    synthesizer: resolveChain('synthesizer', config.roles?.synthesizer),
    supervisor: resolveChain('supervisor', config.roles?.supervisor),
  }
  const maxRetries = FIXED_MAX_RETRIES
  const callsPerAttempt = 2 * Math.max(1, roles.worker.length) + 3 * Math.max(1, roles.verifier.length) + 3 * roles.supervisor.length
  const attemptsPerTask = maxRetries + 1
  if (callsPerAttempt * attemptsPerTask > HARD_LIMITS.maxAttemptsPerTask) {
    throw new Error(
      `roles.worker + roles.verifier + roles.supervisor need ${callsPerAttempt} child calls per attempt; with maxRetries ${maxRetries} ` +
      `that is ${callsPerAttempt * attemptsPerTask} calls per task, over the ${HARD_LIMITS.maxAttemptsPerTask}-call ` +
      'backstop per task. Shorten the chains.',
    )
  }
  const guardianRaw: unknown = (config as { guardianModel?: unknown }).guardianModel
  let guardianModel: ModelRoute | undefined
  if (guardianRaw !== undefined && guardianRaw !== null) {
    if (typeof guardianRaw !== 'object' || Array.isArray(guardianRaw)) {
      throw new Error(`guardianModel must be a single route object {provider?, model}, got ${describeShape(guardianRaw)}`)
    }
    const route = guardianRaw as { provider?: unknown, model?: unknown }
    if (route.provider !== undefined && route.provider !== null && typeof route.provider !== 'string') {
      throw new Error(`guardianModel.provider must be a provider id string, got ${typeof route.provider}`)
    }
    if (route.model !== undefined && route.model !== null && typeof route.model !== 'string') {
      throw new Error(`guardianModel.model must be a model id string, got ${typeof route.model}`)
    }
    const provider = (route.provider as string | undefined ?? '').trim()
    const model = (route.model as string | undefined ?? '').trim()
    if (provider.length > HARD_LIMITS.routeChars || model.length > HARD_LIMITS.routeChars) {
      throw new Error(`guardianModel route fields are limited to ${HARD_LIMITS.routeChars} characters`)
    }
    if (model !== '') {
      guardianModel = provider === '' ? { model } : { provider, model }
    }
  }
  const workflowDefaultRaw: unknown = (config as { workflowDefault?: unknown }).workflowDefault
  if (workflowDefaultRaw !== undefined && workflowDefaultRaw !== 'on' && workflowDefaultRaw !== 'off') {
    throw new Error(`workflowDefault must be "on" or "off", got "${String(workflowDefaultRaw)}"`)
  }
  const workflowDefault = workflowDefaultRaw === undefined ? 'off' : workflowDefaultRaw
  const taskTitleLanguageRaw: unknown = (config as { taskTitleLanguage?: unknown }).taskTitleLanguage
  const taskTitleLanguage = taskTitleLanguageRaw === undefined ? 'follow' : taskTitleLanguageRaw
  if (taskTitleLanguage !== 'follow' && taskTitleLanguage !== 'input' && taskTitleLanguage !== 'zh' && taskTitleLanguage !== 'en') {
    throw new Error(`taskTitleLanguage must be "follow", "input", "zh", or "en", got "${String(taskTitleLanguageRaw)}"`)
  }
  const synthesisRaw: unknown = (config as { synthesis?: unknown }).synthesis
  if (synthesisRaw !== undefined && synthesisRaw !== 'model' && synthesisRaw !== 'layered') {
    throw new Error(`synthesis must be "model" or "layered", got "${String(synthesisRaw)}"`)
  }
  const synthesis = (synthesisRaw === undefined ? 'layered' : synthesisRaw) as SynthesisPolicy
  if (synthesis === 'model' && roles.synthesizer.length === 0) {
    throw new Error('synthesis "model" requires a non-empty roles.synthesizer chain')
  }
  const loopEnabledRaw: unknown = (config as { loopEnabled?: unknown }).loopEnabled
  const loopEnabled = loopEnabledRaw === undefined ? DEFAULT_LOOP_ENABLED : loopEnabledRaw
  if (typeof loopEnabled !== 'boolean') {
    throw new Error(`loopEnabled must be true or false, got "${String(loopEnabledRaw)}"`)
  }
  const blockIntakeRaw: unknown = (config as { blockIntake?: unknown }).blockIntake
  const blockIntake = blockIntakeRaw === undefined ? DEFAULT_BLOCK_INTAKE : blockIntakeRaw
  if (typeof blockIntake !== 'boolean') {
    throw new Error(`blockIntake must be true or false, got "${String(blockIntakeRaw)}"`)
  }
  const forceTeamRoutingRaw: unknown = (config as { forceTeamRouting?: unknown }).forceTeamRouting
  const forceTeamRouting = forceTeamRoutingRaw === undefined ? DEFAULT_FORCE_TEAM_ROUTING : forceTeamRoutingRaw
  if (typeof forceTeamRouting !== 'boolean') {
    throw new Error(`forceTeamRouting must be true or false, got "${String(forceTeamRoutingRaw)}"`)
  }
  const scheduleVerifiedWorkRaw: unknown = (config as { scheduleVerifiedWork?: unknown }).scheduleVerifiedWork
  const scheduleVerifiedWork = scheduleVerifiedWorkRaw === undefined ? DEFAULT_SCHEDULE_VERIFIED_WORK : scheduleVerifiedWorkRaw
  if (typeof scheduleVerifiedWork !== 'boolean') {
    throw new Error(`scheduleVerifiedWork must be true or false, got "${String(scheduleVerifiedWorkRaw)}"`)
  }
  const replanRaw: unknown = (config as { replan?: unknown }).replan
  const replan = replanRaw === undefined ? DEFAULT_REPLAN : replanRaw
  if (typeof replan !== 'boolean') {
    throw new Error(`replan must be true or false, got "${String(replanRaw)}"`)
  }
  const warnOnCrossRunWriteOverlapRaw: unknown = (config as { warnOnCrossRunWriteOverlap?: unknown }).warnOnCrossRunWriteOverlap
  const warnOnCrossRunWriteOverlap = warnOnCrossRunWriteOverlapRaw === undefined
    ? DEFAULT_WARN_ON_CROSS_RUN_WRITE_OVERLAP
    : warnOnCrossRunWriteOverlapRaw
  if (typeof warnOnCrossRunWriteOverlap !== 'boolean') {
    throw new Error(`warnOnCrossRunWriteOverlap must be true or false, got "${String(warnOnCrossRunWriteOverlapRaw)}"`)
  }
  const switchOnRateLimitRaw: unknown = (config as { switchOnRateLimit?: unknown }).switchOnRateLimit
  const switchOnRateLimit = switchOnRateLimitRaw === undefined ? DEFAULT_SWITCH_ON_RATE_LIMIT : switchOnRateLimitRaw
  if (typeof switchOnRateLimit !== 'boolean') {
    throw new Error(`switchOnRateLimit must be true or false, got "${String(switchOnRateLimitRaw)}"`)
  }
  const verificationLevelRaw: unknown = (config as { verificationLevel?: unknown }).verificationLevel
  const verificationLevel = verificationLevelRaw === undefined ? DEFAULT_VERIFICATION_LEVEL : verificationLevelRaw
  if (verificationLevel !== 'evidence' && verificationLevel !== 'structural') {
    throw new Error(`verificationLevel must be "evidence" or "structural", got "${String(verificationLevelRaw)}"`)
  }
  const iterateTemplateRaw: unknown = (config as { iterateTemplate?: unknown }).iterateTemplate
  const iterateTemplateInput = iterateTemplateRaw === undefined ? DEFAULT_ITERATE_TEMPLATE : iterateTemplateRaw
  if (typeof iterateTemplateInput !== 'string') {
    throw new Error(`iterateTemplate must be a string, got "${typeof iterateTemplateInput}"`)
  }
  if (iterateTemplateInput.length > MAX_LOOP_PROMPT_CHARS) {
    throw new Error(`iterateTemplate must be at most ${MAX_LOOP_PROMPT_CHARS} characters`)
  }
  const iterateTemplate = iterateTemplateInput
  return {
    toolName,
    roles,
    ...guardianModel === undefined ? {} : { guardianModel },
    synthesis,
    workflowDefault,
    taskTitleLanguage,
    maxConcurrency: integer('maxConcurrency', config.maxConcurrency ?? DEFAULT_MAX_CONCURRENCY, 1, HARD_LIMITS.maxConcurrency),
    maxRetries,
    maxTasks: integer('maxTasks', config.maxTasks ?? DEFAULT_MAX_TASKS, 1, HARD_LIMITS.maxTasks),
    timeoutMs: timeoutInteger('timeoutMs', config.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    childTimeoutMs: integer('childTimeoutMs', config.childTimeoutMs ?? DEFAULT_CHILD_TIMEOUT_MS, HARD_LIMITS.childTimeoutMs.min, HARD_LIMITS.childTimeoutMs.max),
    replan,
    warnOnCrossRunWriteOverlap,
    switchOnRateLimit,
    verificationLevel,
    loopEnabled,
    loopMaxRounds: integer('loopMaxRounds', config.loopMaxRounds ?? DEFAULT_LOOP_MAX_ROUNDS, 1, HARD_LIMITS.loopMaxRounds),
    loopFailStreak: integer('loopFailStreak', config.loopFailStreak ?? DEFAULT_LOOP_FAIL_STREAK, 1, HARD_LIMITS.loopFailStreak),
    loopIntervalMin: integer('loopIntervalMin', config.loopIntervalMin ?? DEFAULT_LOOP_INTERVAL_MIN, 0, HARD_LIMITS.loopIntervalMin),
    iterateIntervalMin: integer('iterateIntervalMin', config.iterateIntervalMin ?? DEFAULT_ITERATE_INTERVAL_MIN, 0, HARD_LIMITS.iterateIntervalMin),
    iterateTemplate,
    blockIntake,
    forceTeamRouting,
    scheduleVerifiedWork,
    configVersion,
  }
}

export interface ConfigHolder<T> { get(): T }

export type ConfigValue<T> = T | ConfigHolder<T>

function isHolder(value: unknown): value is ConfigHolder<unknown> {
  return value !== null
    && typeof value === 'object'
    && typeof (value as { get?: unknown }).get === 'function'
}

export function snapshotConfig(raw: WorkflowConfig | Record<string, unknown> | undefined): WorkflowConfig {
  if (raw === undefined || raw === null) return {}
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (value === undefined) continue
    if (isHolder(value)) {
      let unwrapped: unknown
      try {
        unwrapped = value.get()
      } catch {
        continue
      }
      if (unwrapped === undefined) continue
      out[key] = unwrapped
      continue
    }
    out[key] = value
  }
  return out as WorkflowConfig
}

export interface ConfigReader {
  read(): ResolvedConfig
}

export function describeResolvedConfig(config: ResolvedConfig): string {
  const routeLabel = (route: ModelRoute): string => {
    const base = route.provider === '' ? route.model : `${route.provider}/${route.model}`
    return route.maxInFlight === undefined ? base : `${base} (cap ${route.maxInFlight})`
  }
  const role = (name: RoleName): string => {
    const chain = config.roles[name]
    return chain.length === 0 ? 'inherit' : chain.map(routeLabel).join('→')
  }
  return [
    `timeoutMs=${config.timeoutMs}`,
    `childTimeoutMs=${config.childTimeoutMs}`,
    `maxTasks=${config.maxTasks}`,
    `maxConcurrency=${config.maxConcurrency}`,
    `maxRetries=${FIXED_MAX_RETRIES}`,
    `maxActiveRuns=${FIXED_MAX_ACTIVE_RUNS}/${FIXED_MAX_ACTIVE_RUNS_TOTAL}`,
    `workflowDefault=${config.workflowDefault}`,
    `verificationLevel=${config.verificationLevel}`,
    `synthesis=${config.synthesis}${config.synthesisRepaired === true ? ' (repaired)' : ''}`,
    `blockIntake=${config.blockIntake === true ? 'on' : 'off'}`,
    `forceTeamRouting=${config.forceTeamRouting === true ? 'on' : 'off'}`,
    `scheduleVerifiedWork=${config.scheduleVerifiedWork === true ? 'on' : 'off'}`,
    `roles=planner:${role('planner')} worker:${role('worker')} verifier:${role('verifier')} synthesizer:${role('synthesizer')} supervisor:${role('supervisor')}`,
  ].join(' ')
}

function routeIdentity(route: ModelRoute): string {
  return route.provider === '' ? route.model : `${route.provider}/${route.model}`
}

export function verifierSameRouteWarning(config: ResolvedConfig): string | undefined {
  const worker = config.roles.worker.map(routeIdentity)
  const verifier = config.roles.verifier.map(routeIdentity)
  const identical = worker.length === verifier.length && worker.every((label, index) => label === verifier[index])
  if (identical) {
    if (worker.length === 0) {
      return 'roles.worker and roles.verifier are both unconfigured, so both run on the run\'s own route: '
        + 'the work and its check are the same model, and a passed verification is that model agreeing with '
        + 'itself rather than an independent check. Give roles.verifier a provider and model. '
        + '执行者与验证者都没配路由，两者都沿用 run 自己的路由：执行和核验是同一个模型，'
        + '核验通过只是它自己同意自己，不是独立核验；请给 roles.verifier 配一个 provider 和 model'
    }
    const chain = worker.join(' → ')
    return `roles.verifier repeats roles.worker's chain exactly (${chain}): the check runs on the same model as the `
      + 'work, so a passed verification is that model agreeing with itself rather than an independent check. '
      + 'Give roles.verifier a different provider or model. '
      + `验证者的链与执行者的链完全相同（${chain}）：核验与执行是同一个模型，`
      + '核验通过只是它自己同意自己，不是独立核验；请给 roles.verifier 配一个不同的 provider 或 model'
  }
  if (verifier.length === 0) {
    const chain = worker.join(' → ')
    return 'roles.verifier is unconfigured, so the check rides the run\'s own route while roles.worker names '
      + `${chain}: if the run route is that same model — every single-model profile — the check is the worker `
      + 'model judging its own work, not an independent check. Pin roles.verifier to a different provider or model. '
      + `验证者没配路由，核验沿用 run 自己的路由，而执行指名 ${chain}：`
      + '只要 run 自己的路由就是同一个模型（单模型配置都是这样），核验就是执行者在判自己的活，不是独立核验；'
      + '请把 roles.verifier 固定到另一个 provider 或 model'
  }
  if (worker.length === 0) {
    const chain = verifier.join(' → ')
    return 'roles.worker is unconfigured, so the work rides the run\'s own route while roles.verifier names '
      + `${chain}: if the run route is that same model — every single-model profile — the check is that same `
      + 'model confirming work it did. Route roles.worker, or give roles.verifier one that differs from the '
      + 'route runs start on. '
      + `执行者没配路由，执行沿用 run 自己的路由，而核验指名 ${chain}：`
      + '只要 run 自己的路由就是同一个模型（单模型配置都是这样），核验就是同一个模型在确认自己做的活；'
      + '请给 roles.worker 配路由，或让 roles.verifier 与 run 启动用的路由不同'
  }
  return undefined
}

export function createConfigReader(
  raw: WorkflowConfig | Record<string, unknown> | undefined,
): ConfigReader {
  return {
    read(): ResolvedConfig {
      const next = resolveConfig(snapshotConfig(raw))
      return next
    },
  }
}
