# Architecture

## Goal

`dsh-workflow` adds one thing to DSH, using only documented capabilities:
a model-facing tool, `dsh_workflow`, that turns a complex objective into a
bounded, verifiable multi-subagent workflow, plus a block intake that lets the
model commission that work in reviewed pieces. It does not implement a new agent
loop, model adapter, sandbox, or subagent runtime, and since M3.3 it no longer
puts anything in front of a user message: the entry gate that used to intercept
every message was deleted with the front desk it belonged to.

## Reused DSH capabilities

| Capability | DSH package/service | How this plugin uses it |
|---|---|---|
| Workflow execution | In-process engine (`src/workflow-engine.ts`), wired by `src/team-engine.ts` | Starts a generated plain-JavaScript orchestration script in a `node:vm` context; awaits `run.result`; always disposes. `teamWorkflowEngine()` returns a host-supplied `workflowEngine` service with `start()` when one exists (a compatibility seam) and otherwise a local `createWorkflowEngine` bound to `ctx.subagents`. |
| Script execution and child fan-out | `node:vm` (`src/workflow-engine.ts`) and `ctx.subagents.startActivation` (`@deepseek-ai/dsh-subagent`) | Executes the script with frozen `agent`, `parallel`, `pipeline`, `phase`, `log`, and `args` globals; `agent()` starts a child through a flat activation spec and awaits the activation result. |
| Subagent lifecycle | `ctx.subagents` (`@deepseek-ai/dsh-subagent`) | Provides child admission, cancellation, and teardown through the engine. Child output is text; a call with a `schema` gets a JSON text contract in the prompt and a validated object, or `null`. |
| Tool registration | `ctx.tools` (`@deepseek-ai/dsh-tools`) | Registers `dsh_workflow` with typed parameters and a JSON canonical result. |
| Prompt guidance | `ctx.systemPrompt` | Adds a short usage section explaining when the tool applies. |
| Plugin lifecycle | Cordis effects and `ctx.effect()` | Unregisters the tool/prompt and disposes active workflow runs on unload. |
| Profile installation | DSH bundle/profile patch layers | The bundle inserts one plugin row; disabling/removing the bundle removes the plugin. |

## Borrowed Grok Build strategy

Grok Build's deep-research workflow establishes a useful pattern:

1. **Plan** a small set of independent questions, bounded by breadth.
2. **Execute** structured research jobs in parallel.
3. **Verify** claims independently, validating exact IDs and rejecting malformed
   verifier output.
4. **Synthesize** a report whose status is partial when coverage or verification
   is incomplete.

This plugin adopts the strategy and the fail-closed evidence discipline, not
the implementation. Grok Build's Rhai scripts, Rust manager, journal, budget
leases, and pause/resume statuses are not ported. The plugin's own in-process
engine provides the bounded script execution: a `node:vm` context, a total
child cap, cancellation, and teardown. On top of that the plugin adds the
domain-specific plan/verify/retry/report policy.

## Execution design

```text
dsh_workflow tool call
        |
        v
validate objective + optional caller-supplied tasks
        |
        v
build a static JS workflow script + args JSON
        |
        v
teamWorkflowEngine(ctx).start({ script, meta, args, parent, signal, maxTotalAgents })
        |
        +--> Plan: planner agent (if no tasks supplied) with JSON schema
        |
        +--> Execute by dependency wave:
        |       later waves wait for verified upstream tasks
        |       inside each wave, three barriers:
        |         1. all workers settle
        |         2. all verifiers settle
        |         3. all configured supervisors settle
        |       failed tasks retry only after the current round crosses its barriers
        |       overlapping declared write paths are serialized during execution
        |
        +--> Resident parallel supervision (host side, `src/guardian.ts`):
        |       one `RunGuardian` per run, created before the engine starts and
        |       adopted with the live run. It observes only
        |       `workflow/agent-start` / `workflow/agent-end` / `workflow/end`,
        |       judges liveness (never quality), and on a stall records a
        |       bounded `Guardian` finding. When the recovery channel is available,
        |       it queues guidance to that child session without interrupting its
        |       active turn or cancelling the workflow. It never calls the engine's
        |       `agent()` hook: zero model calls, no new agent role.
        |       See the archived design notes (A29, D-074).
        |
        +--> Synthesize: deterministic host/script report
        |
        v
redact credentials recursively -> tool canonical JSON -> text render
```

The script is static; the objective, caller tasks, and limits cross the engine
boundary as `args` JSON data. No user text is interpolated into code.

### In-process workflow engine (`src/workflow-engine.ts`)

The engine is self-contained and imports only `node:crypto`, `node:os`, and
`node:vm`. It exports its own types instead of importing any DSH workflow
package: `WorkflowMeta`, `WorkflowStartRequest`, `WorkflowResult`, `WorkflowRun`,
`WorkflowError`, `WorkflowEngine`, and the factory `createWorkflowEngine`.

- **Script execution.** `vm.Script` compiles `(async () => { <script> })()` and
  `vm.createContext` exposes frozen `agent`, `parallel`, `pipeline`, `phase`,
  `log`, and `args` globals. `agent()` accepts only `label`, `phase`, `schema`,
  `provider`, and `model`; any other option fails with `UNSUPPORTED_OPTION` or
  `INVALID_ARGUMENT`. The first synchronous slice is bounded by `syncTimeoutMs`
  (default 5000 ms). Values returned to the host are materialized into plain
  JSON; an unserializable value ends the run with `RESULT_UNSERIALIZABLE`.
- **Limits and cancellation.** `maxTotalAgents` backs the script's own pool with
  `AGENT_CAP`, and `parallel()` / `pipeline()` lists have a per-call item cap
  (`maxItemsPerCall`, default 4096). `maxConcurrentAgents` slots queue `agent()`
  calls; an omitted value (or `0`) uses `min(16, max(1, availableParallelism() - 2))`.
  `run.cancel()` aborts the internal signal, disposes every live activation,
  ends in-flight children as `cancelled`, and settles `result` with
  `stopReason: 'cancelled'` and `value: null`. `result` never rejects.
- **Events.** The engine emits `workflow/start`, `workflow/phase`, `workflow/log`,
  `workflow/agent-start`, `workflow/agent-end`, and `workflow/end` through
  `ctx.emit`, with the `info = { id, meta }` and member payload shapes the
  guardian, checkpoints, and run records already consume.
- **Child activation.** `agent()` builds a flat DSH 0.4 activation spec:
  `{ provider, label, prompt: [{ type: 'text', text }], parent, signal,
  delivery: 'caller', agentOptions? }`. The provider defaults to `spawn`, and
  `agentOptions` carries `provider` / `model` only when the call names them.
  The engine awaits `activation.result`, reads the concatenated `type === 'text'`
  blocks, disposes the activation on every path, and maps a start failure to
  `AGENT_START` and a rejected result to `AGENT_RESULT`.
- **Structured output is a text contract.** DSH 0.4 subagents return text, not
  structured objects. When a call passes a `schema`, the engine appends an
  `OUTPUT FORMAT` instruction and the schema JSON to the child prompt, extracts
  JSON from the final text (the whole text, a fenced JSON block, or the first
  balanced object), and validates it against the supported schema subset
  (object root; `type`, `oneOf`, `properties`, `required`,
  `additionalProperties`, `items`, `enum`, `const`). A valid answer becomes the
  object the script receives. A missing or invalid answer, or any stop reason
  other than `completed`, emits `agent-end` with outcome `failed` and returns
  `null`, so the script's resubmit and `format-error` paths take over. Without
  a schema, a completed child returns its concatenated text.
- **Compatibility seam and child-death receipts.** `teamWorkflowEngine(ctx)`
  returns a ctx-supplied `workflowEngine` service (or `ctx.get('workflowEngine')`)
  when it has `start()`; otherwise it caches one local engine per ctx. Its
  `startActivation` wrapper turns a child failure in the death families
  (`timeout`, `connection`, `server-error`, `rate-limit`, `model-unavailable`)
  into a rejected result carrying `CHILD_DEATH: <class>: …`, so a child that
  died without an answer is not mistaken for one that answered badly.

### Plan

The plan is the captain's call (round-071): the planner prompt states the shape
limits (task count, field sizes, wave ceiling) as a gate and leaves the split, the
order and the continue/stop policy to the model. A plan may carry
`onFailure: "continue" | "stop"`; `stop` ends the run after a wave with an
unverified task, reporting every task that did not run as a stopped row. Unset or
unknown values read as `continue`, which is the pre-round-071 behaviour. Mid-run
plan changes go through the existing boundary channel (`src/replan.ts`,
`src/steering.ts`), which is on by default (`replan`).

The planner returns object-rooted structured output:

- `id`, `title`, `objective`, `expectedOutput`
- `acceptanceCriteria` (non-empty list)
- `context`, `constraints`
- optional `dependsOn` names tasks in an earlier wave. Dependencies may only
  point to earlier waves; an unverified upstream blocks its dependent tasks.

Host/script validation enforces unique IDs, non-empty required fields, at most
`maxTasks` tasks, valid earlier-wave dependency references, a **32,000-character workflow objective**,
and a 48,000-character aggregate serialized task budget. Each task's own
`objective`, `expectedOutput`, and `context` stay capped at 4,000 characters
(`taskTextChars`) — those task-level limits are unchanged. A planner failure or invalid plan falls back to segmented tasks covering the original objective verbatim: the objective is split into contiguous segments of at most 4,000 characters (`taskTextChars`), as close to equal as the bound allows and cut on a nearby paragraph, sentence or word break, concatenating the segment objectives reproduces the original byte for byte, every segment carries the same `origin_goal_id`, and the segment count follows the splitter (`src/shards.ts`) rather than `maxTasks`; the report records `planning.source: "fallback"` and cannot claim fully clean completion.

`acceptanceCriteria` is a non-empty list whose entries must stay distinct under
the comparison used to match a verifier's answer: trailing sentence punctuation,
collapsed whitespace, and letter case are ignored. A task whose criteria collide
after that normalization is rejected (host input validation and planner output
alike) because two criteria that compare equal cannot each be confirmed by
exactly one verifier entry. This makes some inputs that were previously accepted
invalid, for example `["Do X.", "do x"]` or `["alpha works", "alpha works!"]`;
write each requirement once, with distinct wording.

### Execute

Tasks run through a bounded worker pool implemented in the script. The pool size
is `maxConcurrency` (default 10, hard maximum 100). Within each dependency wave,
the execution stage settles in full before verification begins; verification then
settles in full before the optional supervisor stage begins. Failed tasks enter a
new attempt round only after the current round crosses its stage barriers. The next
dependency wave starts only after the current wave settles. The script calls
`agent()` only from a pool worker, so at most that many child agents are in flight.
`maxTotalAgents` is also passed to the engine as a second backstop.

The pool's width is the smaller of `maxConcurrency` and the ceiling the host's
shared subagent pool publishes for this run's subagent tree. That pool is the
host's, not the plugin's: it meters live children per tree
(`SubagentRuntime.capacityOf`, `@deepseek-ai/dsh-subagent`), it is shared by
every child in the tree, and it **refuses** a start past its limit
(`ACTIVATION_LIMIT_REACHED`) rather than queueing it. Each run reads the ceiling
once, before the request is built (`subagentPoolCapacity` in
`src/team-engine.ts`), and the script clamps its own width to it
(`effectiveMaxConcurrency` in `src/script-parts/params.ts`). When the host
publishes no ceiling — or publishes one at or above the configured value — the
run behaves exactly as it did before that key existed. When the pool binds, the
report's `limits` carry `poolCapacity` and `effectiveConcurrency` beside the
unchanged configured `maxConcurrency`, so "the host narrowed this run" never
reads as "this run chose to be narrow". The clamp is a per-run snapshot, not a
reservation: two runs under the same root still share one pool, so it removes
wasted width rather than guaranteeing capacity.

### Write-path isolation inside a run, and the warning across runs (P1-8)

Every child of a run shares one working directory (the engine has no per-child
cwd), so two tasks that write one file could corrupt each other. A task may
declare `writesPaths`; the generated pool `mapLimitIsolated`
(`src/script-parts/waves.ts`) never starts a task whose declared paths overlap a
task still running, and leaves every other pair parallel. The rule is the
three-state one from `src/paths.ts` (the host mirror of the script's
`normalizeWritePath` / `writePathOverlap` / `writesConflict`): a list means
exactly those paths, `[]` means "writes nothing", and an absent or invalid
declaration means unknown, which conflicts with everything. A plan that declares
nothing anywhere keeps the ordinary concurrency rule, because serializing
everything on no information is a pure slowdown.

That rule is scoped to one run. Two runs admitted at the same time — two
`dsh_workflow` calls — shared only the working directory, and nothing host-side
looked at the other run's plan, so two writes to one file could race with neither
run knowing. The registry in `src/background.ts` is the one structure that holds a
record per run beyond a single admission, so the comparison lives there and stays
an observation. The `warnOnCrossRunWriteOverlap` key (default `false`) decides
whether the admission path (`src/index.ts`) hands the registry its caller plan's
declared write paths at all: off, nothing is recorded and nothing is compared, and
a run view is byte-identical to the one before the key existed. On, an admission
is compared — against the runs still in progress, before it joins them, so it is
never matched against itself — and an overlap produces one warning line naming
both run ids and the paths involved (bounded at three other runs and three paths
per line). The line appears in the admission's `warnings[]` and in the plugin log,
and it says what did not happen: nothing is blocked, queued or delayed, because
the plugin's only serialization is the in-run pool, and a queue would change who
gets to work while reading as a stuck run to whoever is waiting.

Two limits are deliberate. A run that declares no write paths is never compared,
in either direction: silence is not "writes everything", and treating it that way
would warn on every run. That limit bites in the common case, and the arithmetic
is worth stating: the only write paths the host can know at admission are the
caller plan's — a run whose plan the script's planner builds (no `tasks` argument)
has paths the host never sees before the run starts. `writesPathsForPhase` in
`src/run.ts` can rebuild one task's paths afterwards from a phase header, which is
enough for the file heartbeat and not for an admission-time comparison, because a
warning that arrives after both runs are already writing is not a warning. The
second limit is that the comparison lives on the tool's admission: `runWorkflow`
called directly — an embedder, a test, a future caller — bypasses the registry
entirely. Nothing under `src/` does that today; the tool admission is the only
production caller.

### Per-route concurrency: overflow, not fallback

Each route in a role's chain may carry an optional `maxInFlight` (1–64, blank =
unlimited). The counter is per route **inside one workflow run**: while a capped route is full,
a new call overflows to the next untried route in chain order instead of waiting
on the full one. Only when every untried route is full does the call wait for a
drain, and the wait is recorded as `queuedMs`. Counters live in the generated
script's per-run state and are never shared across runs, so a `Route overflows …`
entry can only ever describe yielding inside the run that produced it. Blank =
unlimited = never yields: a chain whose routes are all blank can never overflow.

A full lane is never a failure: it advances no fallback, costs no retry attempt,
and leaves the failure policy (`switchOnRateLimit`) untouched. The distinction is visible
where it matters — the child's trail entry carries `skippedBusy` (which lanes
were yielded) and `queuedMs`, rendered as `Route overflows …` (separate from
`Route switches:`) and kept in the routing ledger — so "used route B because
route A was full" never reads as "route A failed".

### Verify

Every worker result is followed by a fresh verifier agent that receives the
task and the worker's structured result. The verifier must:

- inspect actual files/commands/sources rather than accept the worker summary;
- return one criterion result per acceptance criterion with non-empty evidence
  (at the `structural` level a command it ran may stand in — see below);
- return at least one concrete checked-evidence item;
- mark `pass` only when every criterion is met.

The host validates these conditions. A malformed or evidence-free `pass` is
converted to a failed verification and triggers a bounded retry.

### Verification independence / 验证独立性

Execution and verification must be different models — an invariant of this
repository (`AGENTS.md` §5.4) that nothing used to read. `verifierSameRouteWarning()`
in `src/config.ts` is the one reader: `validateRoutes()` (`src/settings.ts`) calls
it at load and reports one note through the channel `apply()` already logs at
`warn` (`src/index.ts`), so a same-route verifier costs a line in the log and
nothing else. A configuration whose two chains genuinely differ produces no note.

Three shapes are reported, each one a way for "the check" to be "the work":

| Shape | Why it is one model |
|---|---|
| `roles.verifier` repeats `roles.worker` exactly | The same list of `provider/model` routes. `maxInFlight` is ignored — the lane ceiling is how many calls a route takes, not which model answers. Chain order is *not* ignored: a reversed chain starts the verifier on a different route than the worker, so it is not reported. |
| both chains empty | An empty chain is not "no route". `resolveChain()` keeps it empty and the script calls that child with no `provider`/`model`, so it rides the run's own route — the same single route for both roles. This is the untouched settings page, i.e. the most self-checking profile there is. |
| one chain configured, the other empty | The unpinned role rides the run's own route. Whether that route is the pinned model depends on the route the run was started with, which the plugin cannot read, so it cannot be *shown* different; on a single-model profile it is exactly that model. Reported in both directions, because picking only the likely one would be a guess about which side the user pinned on purpose. |

The identity check reports and never refuses a load. A configuration like this
runs today, and refusing it would take away the settings page its owner would fix
it on — the deadlock `repairLimitOverruns()` and `repairSynthesisInconsistency()`
exist to avoid. `test/route-independence.spec.ts` pins the three shapes, the
silence on genuinely different chains, the lane-ceiling and chain-order boundary,
and that `errors` stays empty in every one of them.

验证者与执行者解析到同一条路由时，加载日志会告警一行，不拒绝启动：空链不是“没配”，
它沿用 run 自己的路由，所以“两侧都空”和“一侧配了链、另一侧空”都算同一个模型在核验自己。

### Verification levels / 验证等级

How much evidence a criterion needs is declared, not assumed (P1-7). The setting
is `verificationLevel` in the plugin configuration, and it reaches the script as
`args.verificationLevel`. `DEFAULT_VERIFICATION_LEVEL` is `evidence`, so an unset
key, an older profile and a caller that predates the key all keep the rule every
run has been held to.

| Level | What backs a criterion |
|---|---|
| `evidence` (default) | One narrative evidence string per criterion, written by the verifier after inspecting the result. This is the historical rule; its behaviour is unchanged byte for byte. |
| `structural` | A criterion with no such narrative may be backed by **one distinct command the verifier itself ran** (`commandsRun`, status `passed` — it ran and exited 0). The run writes `[structural] <command> — status passed (exit 0): <detail>` in as that criterion's evidence. |

Hard rules, identical at both levels (`src/script-parts/schemas.ts`:
`withStructuralEvidence`, `checkVerification`):

- a completed execution, a `pass` verdict, at least one `checkedEvidence` item
  and exactly one `met` entry per criterion are still required;
- structural evidence comes only from the verification's own `commandsRun`,
  never from the executor's `testsRun`, so a worker's self-report can never back
  its own criterion;
- one passing command backs one criterion, never two;
- there is no level that switches verification off. The choice is only about
  what may count as evidence.

The report says which level produced each record: a structurally backed
criterion's `confirmed.evidence` starts with `[structural] ` and names the
command, and its task contributes one `uncertainties` line counting them. An
`evidence`-level run adds neither, so its report is byte-identical to the one it
produced before this key existed.

中文：验收标准要多硬的证据，现在由运行声明，而不是全局一刀切。配置项
`verificationLevel` 默认 `evidence`，等于今天的行为，一字不变；`structural`
允许「验证者自己跑过、退出码 0 的一条命令」顶替某条标准缺的叙述，一条命令只顶
一条标准。两档都不动闸门本身：`verdict`、逐条 `met`、至少一条
`checkedEvidence`、执行必须 completed，缺一不可；structural 的证据只能来自验证者
自己的 `commandsRun`，执行者的自述永远不算。报告里这类记录的 `evidence` 以
`[structural] ` 开头并写明命令，任务另有一条 `uncertainties` 说明有几条标准是这么
过的；`evidence` 档不添任何字段。

### Supervise (two layers, orthogonal)

Supervision answers two different questions in two different places:

- **Serial supervisor (quality):** after verification and before synthesis, one
  `supervisor` agent call per task attempt — but only when a supervisor chain
  is configured. It can only fail an attempt, never pass one: a verifier
  failure stands even when supervision passes. This is the D-056 semantic and
  it is unchanged.
- **Resident parallel guardian (liveness):** one `RunGuardian` per run, alive
  from before the engine starts until the run settles (`src/guardian.ts`). It
  observes workflow lifecycle and activity signals, judges whether children are
  still making progress (never whether their work is correct), and records a
  bounded `Guardian` finding when a stall is detected. When the recovery channel
  is available, it queues guidance to the affected child session without
  interrupting the child's active turn or cancelling the workflow. Its monitoring
  budget is derived from the run deadline, `childTimeoutMs`, and the bounded
  adjudication window; `timeoutMs: 0` disarms periodic guardian monitoring
  (`guardianChildBudgetMs()` in `src/guardian.ts`). It never calls the engine's
  `agent()` hook: zero model calls, no new agent role, no second scheduler. Plugin
  unload disposes every live guardian with the runs it watches, so no timer,
  listener, or registry entry outlives the unload. See `RESEARCH.md` A29 and
  `DECISIONS.md` D-074.

One sentence: the supervisor answers "is the work right", the guardian
answers "is the work still alive".

### Retry

Each task has at most one retry after the initial attempt: `maxRetries` is fixed at 1
(`FIXED_MAX_RETRIES` in `src/config.ts`) and a stored value is ignored — the key is retired,
and the load log names it. Retry attempts receive the prior result and verifier issues.
Attempt counts are reported; failures are never collapsed into success.

### Synthesize

The final report contains:

- `status`: `completed`, `partial`, or `failed`
- original objective and plan (source + tasks)
- per-task execution, verification, attempts, and errors
- confirmed findings/evidence
- incomplete items, errors, and uncertainties
- applied limits

Status rules:

- `completed` only when every planned task is verified and no planning fallback
  or unresolved failure exists. A fallback or unavailable plan can never be
  `completed`.
- `partial` when at least one task is verified but the workflow is not fully
  clean, or when planning degraded to fallback. A fallback plan whose shards
  verify successfully is still `partial`; the report keeps the fallback
  provenance and the planning error. For non-fallback plans, `partial` requires
  a mix of verified and failed tasks.
- `failed` when no task is verified.

## Report view: answer by default, full record on demand

`renderReport` (`src/report.ts`) renders the concise, reader-facing view. The
complete machine record lives in the validated report object itself; the display
layer prints all of it only when asked.

- **One module, one entry point.** `renderAuditTrail(report)`
  (`src/report-audit.ts`) is the only renderer of the full record: plan
  provenance and splits, the wave partition, the boundary ledger, limits and all
  five chains, every recorded child call, synthesis (mode, summary, error,
  review), stop cause and guard settlement, then per task every attempt with its
  executor payload (deliverables, evidence, tests, files, uncertainties) and its
  verifier payload (criteria, checked evidence, commands, issues), and finally
  dead routes, confirmed evidence, incomplete items, errors and uncertainties.
- **Attached, not duplicated.** `renderReport(report, { auditTrail: true })`
  appends that text as the report's tail, after the guard line; the tool entry
  (`src/index.ts`) asks for it exactly when `report.status !== 'completed'`, so a
  completed run's text is byte-identical to what it always was.
- **Two independent bounds.** The answer keeps `MAX_RENDER_CHARS`; the trail
  keeps `AUDIT_MAX_CHARS` and, when it fires, ends with a line naming the bound
  and pointing at the structured result instead of cutting silently.
- **Pure read.** Rendering never mutates the record and never writes a second
  copy: the structured result stays canonical (see D-132).
- **Carry-over safe by shape.** The trail never emits a line matching the
  prefixes `src/carryover.ts` parses (`DSH Workflow: …`, `Objective:`,
  `Confirmed evidence:`, `Incomplete:`, `Uncertainties:`, `Final answer:`, and
  `- id: status (N attempts) — title`), so appending it cannot fabricate a
  section or a task row in the cross-round digest.
- **The report envelope is history, not a protocol.** The
  `<<<workflow-WORKFLOW-REPORT>>>` markers this pipeline once wrapped the answer in
  have no producer in the current build; `parseReportRound` reads sections by
  their signatures (the prefixes above), and `test/carryover.spec.ts` keeps a
  literal envelope case, so tolerance for one stays pinned without a constant.

## Handoff contract: what counts as evidence (`src/handoff/`)

A handoff to the next agent is four rows, in a fixed order: 结论 / 证据指针 /
未决问题 / 下一步. `src/handoff/contract.ts` validates that shape and
`src/handoff/render.ts` appends it to a report (`renderReport(report, { handoff,
handoffEn })`); the four headings are the contract, so no renderer reorders or
merges them.

### A pointer must lead back / 指针必须指得回去

The evidence row is not prose. Each entry is one of three targets, exactly one
per pointer:

| kind | shape | why it is a pointer |
| --- | --- | --- |
| `path` | a file path: absolute, `file://`, or a relative path with a separator or extension; `line` and `checksum` narrow it | the next agent can open it |
| `command` | `npm test`, `git show HEAD:src/a.ts` | the next agent can run it again |
| `checkpoint` | one ASCII identifier, such as a run id | the next agent can look the record up |

`path:12`, `path:12-30`, `path#L12` and `path#L12-L30` are read as a path plus a
line — the spellings `src/supervisor/checks.ts` already accepts. A checksum is
7-128 hex characters. Anything else, `已验证` and `测试通过` included, names no
target and is not evidence.

### A weak pointer is marked, not dropped / 不达标是降级，不是作废

A missing row fails closed: `assertHandoffContract` throws a
`HandoffContractError` carrying both languages. A weak *pointer* does not fail
the contract. It is kept verbatim, and every render prints
`unverified evidence pointer: <what was written> (<why>)` **inside** the
evidence row, so the four-row shape and the rows that did hold up survive the
downgrade. Throwing would delete a good conclusion, open questions and next
steps at the moment the next agent needs them most; passing silently would call
prose evidence. `handoffUnverifiedPointers(contract)` is how a caller counts the
downgrade.

A contract written before the annotation existed validates and renders byte for
byte as it did, and a contract whose evidence holds up never grows a marker.
Re-validating a validated contract is a no-op, marked rows included.

### Two handoffs, one rule / 两套交接，一条判据

Two handoffs exist, and only one of them carries production traffic:

| side | entry | who writes it | who reads it |
| --- | --- | --- | --- |
| report | `renderReport(report, { handoff })` | the plugin's own report | a person, or another agent's context |
| desk | `dsh_close_block` → `src/supervisor/checks.ts` check 2 | the closing model, four lines | the next agent, and the judge |

The question "does this evidence row point back at something" is written once,
in `src/handoff/pointer.ts`: `judgeEvidenceText` judges one pointer and
`judgeEvidenceLine` judges a whole row — label, prose and pointer inside it. The
report-side contract calls the first (`assertHandoffContract`), the desk's check
2 calls the second, so one string cannot be evidence on one side and prose on
the other.

Only the consequence differs, not the rule. The desk downgrades: a row that
names no file, command or checkpoint is kept, marked with
`unverified evidence pointer: <what was written> (<why>)` in the close answer's
`warnings`, and the close proceeds — the three rows around it still hold up, and
the next agent is told exactly what did not. An empty evidence row still fails,
because it claims nothing at all. A four-line handoff written before this rule
existed still passes; it gains one annotation when its row is prose and none
when it carries a pointer. Before this, the desk checked the row's length only,
so `我跑过了` passed as evidence.

The report side is the one with no production caller: `renderReport`'s `handoff`
option is written by nothing in the plugin's own flow. It is kept because it is
the place a report gains a handoff block, and because the desk now depends on
its rule rather than on a second copy of it.

### Structural only / 只做结构判断

The judgement never reads the filesystem. The report travels — into a
conversation, a carry-over digest, another agent's context — so an existence
check made here would be a claim about this machine at this second: the reader
cannot re-run it, and it goes stale as soon as an artifact is rebuilt. What the
block says instead is what was written, which the reader can act on. The
consequence is stated rather than hidden: an ASCII two-word phrase
(`tests passed`) has the same shape as a command (`npm test`) and is read as
one; a declarer who means the claim points at where it came from.

## Run settlement: told, not polled (P1-4)

A background run hands back a run number and keeps working after the turn ends, so
the result used to be reachable one way only: ask again. One measured run
(13m 34s) was read three times. A settlement is now announced on the two channels
that already existed, and polling is untouched.

- **The record.** `announceSettledRun` (`src/records.ts`) writes exactly one
  `plugin:dsh-workflow/run-settled` record per settled run: `runId`, `status`
  (never `running` — that is not a settlement), `startedAt`, `elapsedMs`, the
  redacted objective, whether a report exists, that report's `{ total, verified }`
  tally, the error when there is no report, and `notice` — how the caller was
  told (`wake` / `step` / `none`). It is an ignorable plugin record like the
  progress events, so it survives fork and resume, never enters the model-visible
  surface, and a reader that has never heard of it skips it instead of refusing
  the log. The report itself is not copied into it: the record says where to read.
- **The notice.** The host already gives a plugin a way to reach the caller's live
  agent — it is how the host's own background-job tool announces its settlements
  (`dsh-tool-jobs/src/index.ts:377`, `:400-412`). The agent arrives on the tool
  call (`ToolRunContext.agent`, `dsh-tools/src/contracts.ts:191`) and its runtime
  face carries `followup` — queue a follow-up turn **and wake the driver**
  (`dsh-agent/src/runtime-types.ts:252`, implemented at `dsh-agent-loop/src/agent.ts:176`)
  — and `inject` — queue for the next pre-step without waking
  (`dsh-agent/src/runtime-types.ts:271`, `dsh-agent-loop/src/agent.ts:184`).
  `ctx.agents` (`dsh-agent/src/index.ts:257`) is the same registry by session id;
  this plugin uses the agent it was handed instead, which needs no lookup and no
  service the profile might not mount. The interface it uses is declared
  structurally with every member optional and checked at the call site, so a host
  without that face costs the notice, never the run.
- **Idle is woken, busy is queued.** An idle caller is woken with `followup`: a
  completion the model never learns about is exactly the problem this change
  exists to remove. A caller that is mid-turn gets the notice queued for its next
  step with `inject` — that step happens anyway, and buying an extra turn would
  be the plugin's spend, not the caller's.
- **One settlement, one delivery.** `BackgroundRuns.wait` marks a run `watched`
  when a bounded read (`wait_ms`) parks on it, and the announcement is suppressed
  for that run: the caller's own tool result already carries the settlement. The
  record is still written, with `notice: 'none'`, so a log reader still learns the
  run ended and why nobody was called.
- **Every admission path, one function.** The workflow tool and the task-board
  card run (`src/index.ts`) both hand their admission the same listener, so a run
  started from a card cannot settle silently either.
- **Nothing here can fail a run.** The announcement runs in the registry's
  `finally` (`src/background.ts`), inside `try`/`catch`, after the view is final
  and before finished records are pruned. A refusing session, an absent agent, a
  delivery the runtime rejects: each costs only its own half and is logged.
- **Polling stays, and stays first-class.** `dsh_workflow_status` answers exactly
  as before, with or without `wait_ms`; the admission receipt still names the run
  id; an unknown id is still refused with the ids still retained.
- **Honest boundary.** The notice is a pointer, not the report: the model still
  makes one read to obtain the result (`dsh_workflow_status` with the run id), and
  the report is never pasted into a turn by the plugin. What is gone is the
  polling loop, not the read. Three cases stay silent by design: a run cancelled
  by an unload (`BackgroundRuns.shutdown` announces nothing — the plugin is going
  away; its interruption is still recorded as `plugin:dsh-workflow/dispose`); a
  run a caller was already parked on with `wait_ms` (its own tool result carries
  the settlement); and a notice queued with `inject` whose turn ends before the
  step that would claim it — the inbox holds it and it rides the next turn's first
  step, so the completion is learned late rather than never. The record is the
  half that never depends on the notice arriving.

## Lifecycle and cancellation

- The tool passes `exec.signal` to the workflow engine and also maps a
  configurable deadline to `run.cancel()`.
- Every `execute` path awaits `run.result` and calls `run.dispose()` in
  `finally`; partial output is never presented as success.
- The plugin tracks live runs in a `Set`. A plugin-level `ctx.effect()` aborts
  its controller and disposes every live run during unload, then returns after
  cleanup settles.
- Tool and prompt registrations are Cordis effects, so unload removes them.
- The resident guardian owns one `unref()`ed 1-second interval per live run
  plus its three engine-event listeners and its instance-registry entry; all
  three are released on `finish()`/`dispose()`, and `disposeActiveState`
  disposes every live guardian with the runs it watches.
- There are no other plugin-owned timers, sockets, or listeners beyond the effect
  cleanup and the deadline timer, which is cleared on every path.

### Who stopped the run

A cancelled run is one word in the record — `cancelled` in `errors[]` and
`incomplete[]`, `failed` or `partial` as the status — but it is three different
events, and the artifact keeps them apart:

- **The plugin was unloaded underneath the run.** `disposeActiveState`
  (`src/run.ts:472`) marks `state.disposed` and `state.unloadedAt` before it
  aborts the controller (`:609`) and cancels each live run (`:619`); the reason it
  hands the engine names the unload (`:1736`).
- **The caller stopped it on purpose.** An abort on one of the caller-supplied
  `signals` (`src/run.ts:1139`, resolved at `:1148`), reason
  `workflow cancelled by its caller` (`:1740`). No shipped caller passes one
  today: the background tool deliberately does not (`src/index.ts:383`), because
  the run belongs to the plugin lifetime rather than to the turn that started it.
  The two sources a user actually meets are therefore the unload and the deadline.
- **The deadline fired.** The armed timer aborts its own controller
  (`src/run.ts:1132`) and the deadline branch wins the race against a caller stop
  (`:1812`, `:1817`).

Each exit passes its cause to `settle()` (`src/run.ts:1243`), which writes
`report.stop.cause` — `unloaded`, `caller`, `deadline`, or `engine` when the
execution engine itself failed (`src/types.ts:665`, validated at
`src/report.ts:841`). Two renderers read it: the audit trail prints a
`Stop cause: …` row (`src/report-audit.ts:267`), and the answer's own stop
sentence names the same cause in everyday words (`src/report.ts:1053`). The
source is therefore data a later reader can branch on — an environment accident
(re-drive it) reads differently from a deliberate stop (do not) — rather than
prose it has to classify. Only that one answer sentence differs between two such
runs; every line `src/carryover.ts` parses stays byte-identical, which
`test/report-cancel-source.spec.ts` pins.

## Registration and composition

The bundle patch inserts one row:

```yaml
- insert:
    - id: dsh-workflow
      name: dsh-workflow
```

The plugin exports `name`, `inject`, `Config`, and `apply`. Its inject list is
`['tools', 'systemPrompt', 'subagents']`; the DSH base/web/headless compositions
provide the subagent service and the `spawn` and `fork` providers. Its system
prompt section (`tool:dsh-workflow`) takes the `TOOL_SUBAGENT` section order
(`ctx.systemPrompt.getSectionOrder('TOOL_SUBAGENT')`), so it sits beside the
host's subagent guidance. If a required service is absent, the plugin remains
pending/fails loudly rather than silently degrading.

### Settings surface

The exported `Config` schema is the settings surface. DSH's `ctx.settings`
(`SettingsForms`) projects every Loader entry's own schema into a form keyed by
the entry id (`dsh-workflow`), reports `applies: 'live'` and `autoGenerate`
(default true), and writes edits through `update`/`replace`/`mutate` with a
revision check (`SETTINGS_CONFLICT`) into the profile patch file. The plugin
declares `ctx.settings.configure({ auto: true })` in `apply()` (soft failure on
runtimes without the hook) and validates its own configuration at load:
unknown keys are refused at every level the reader accepts — the top level, a
role name under `roles`, and a field of a route object (`assertKnownNestedKeys()`,
`ROLE_KEYS` / `ROUTE_KEYS`; the exported schema passes unknown *nested* keys
through to `apply()` unchanged, measured in RESEARCH A39, so the reader is where
that refusal has to happen) —, `configVersion` is bounded, and every configured
route — all five routed roles, `supervisor` included, since its route is read
from the same table and it runs per task after that task's verifier — is checked
against `llm.listProviders()` plus, where the provider enumerates them, its
declared model ids. Nothing here is decorative: the
generated fields are the fields `resolveConfig()` reads. A bespoke chain editor
with model dropdowns would be a client-half package (`dsh.client`), not a core
change (see ROADMAP §9.2).

### Recoverable vs irrecoverable configuration (P1)

Only two configuration shapes are **recoverable** — a `synthesis` /
`roles.synthesizer` mismatch whose intent is unambiguous:

| # | Raw shape | Effective value | Log |
|---|---|---|---|
| (a) | synthesizer chain non-empty + `synthesis: deterministic` | `model` | `warn` names `model` + `已按 model 生效，请在设置页确认` |
| (b) | `synthesis: model` + empty synthesizer chain | `deterministic` | `warn` names `deterministic` + `已按 deterministic 生效，请在设置页确认` |

Mechanism: `repairSynthesisInconsistency(raw)` in `src/config.ts` is a pure
function — it returns `{ repaired, warnings[] }`, mutates nothing, validates
nothing, and matches only the two shapes above (anything else returns
unchanged with no warnings). `apply()` in `src/index.ts` calls
`reader.read()` at load as before; only when that throws does it snapshot the
raw config, run the repair, and re-resolve the repaired shape. The repaired
shape must itself resolve cleanly before any warning is emitted — so a second,
non-repairable defect behind the mismatch still fails hard. A repaired config
activates normally (tool, intake and settings surface all start) and carries
`synthesisRepaired: true`, which `describeResolvedConfig()` renders as
`synthesis=<mode> (repaired)` so the load log is self-proving. The same
fallback runs on every later `readConfig()`, so a bad settings save repairs
the same way.

Everything else is **irrecoverable** and still fails hard at load (R-06):
unknown keys (including misspellings, with a closest-key suggestion),
`configVersion` out of range, out-of-range numbers, malformed/duplicated/over-long chains,
unknown providers, models the provider enumerates but does not declare,
and budget-backstop violations. R-06 no longer covers a **removed** key: see
D-155 below. The settings page
mirrors the recoverable pair client-side (`src/client/index.js` `validate()`):
chain non-empty + deterministic, or `model` + empty chain, is a red
`error.synthesisChainUnused` / `error.synthesisChainMissing` finding (both
languages) that disables Save; only a legal combination may be written.

### Removed keys are ignored and named, not fatal (D-155)

A key in `REMOVED_CONFIG_KEYS` (twenty-five: the T4 slim-down's twenty-three plus
`mode` and `legacyGate` from M3.3) is **not** a load failure any more. The row
activates, the stored value reaches nothing, and the leftover is named twice:

| Half | Where | What a reader sees |
|---|---|---|
| Load log | `assertKnownKeys()` records the key in a module buffer; `apply()`'s `readConfig()` drains it through `takeRemovedKeys()` and logs `removedKeyWarning(key)` once per key per load | `configuration key "mode" was removed in an earlier release: its stored value is ignored, and the rest of the row loads normally (delete that line when convenient).` |
| Settings page | `GET /dsh-workflow/config-notices` (`src/config-notices-surface.ts`, read-only, registered in `child.effect`, absent without a `webServer`) answers `{ok:true,notices:[{key,message}]}` from the same per-load set — read, never drained, so the log's one-line-per-key announcement is untouched. `src/client/index.js` reads it once on mount and renders one line per leftover key in a `data-warn="removed"` banner; an empty list or a failed request renders nothing | `warn.removed.title` / `warn.removed.detail`, both languages, key named in the sentence |

The page cannot read this from the settings document: `settings/describe` publishes `user` **projected through the namespace's schema** (`projectForm` walks the schema's `dict`), and a removed key is by definition not in that schema — a `entry.user` scan is correct code over data that never exists. The plugin is the only party that still sees the leftover (in the raw config the Host hands `apply()`), which is why the list travels over its own route, the same mechanism `src/mode-surface.ts` and `src/update-surface.ts` use.

Mechanism notes, because both halves have a trap:

- **Record, then announce.** The check runs inside `resolveConfig`, which the host
  may reach before `apply()` and which has no logger; a read happens per message.
  So the buffer is the announcement channel (same shape as the limit-overrun
  buffer, B04), and `apply()` keeps a per-load `Set` so a patch that keeps the line
  warns once, not once per message. `resolveConfig`'s result carries nothing for a
  removed key: `resolveConfig({ mode: 'triage' })` deep-equals `resolveConfig({})`.
- **The page cannot import the list.** `src/client/index.js` is a browser bundle
  served verbatim, so it ships `DSH_WORKFLOW_REMOVED_KEYS`; `test/client.spec.ts`
  pins it equal to `REMOVED_CONFIG_KEYS` in both directions.

Nothing else about R-06 moved: a key this build never knew still fails the load
with `unknown configuration key "…" (did you mean "…"?)`, and the nested levels
(`roles.<unknown>`, `roles.<role>[i].<wrong field>`, `guardianModel.<wrong field>`)
still throw with their full path. A removed key written *inside* a route object is
a nested unknown and still throws.

### Role routes are `{provider, model}` chains, not squads

`roles.<role>` accepts a chain of `{provider, model}` routes (plus the bare-model-id
shorthand) and an optional per-route `maxInFlight`. It does not accept a Host agent
squad, and the refusal is deliberate rather than a gap: the Host's squads
(`squads_*`, written and read by `@linxin666/dsh-agents`) are a private ledger behind
those tools and one HTTP route. No cordis service serves a squad's member list, so a
plugin cannot expand "worker runs as squad X" into the member routes the engine
needs, and reading another plugin's private file is not an interface.

Two document shapes name a squad, and both fail the load with the key spelled out:

| Written | Refusal |
|---|---|
| `roles.worker: [{squad: team-a}]` | `unknown configuration key "roles.worker[0].squad": a squad cannot fill a route here; ... accepted route keys: provider, model, maxInFlight` |
| `roles.worker: {squad: team-a}` | `unknown configuration key "roles.worker.squad": a role cannot point at a squad here; ... write roles.worker as an array of {provider, model} routes` |

A bare id (`roles.worker: ['team-a']`) is still read as a model id: nothing in a
string distinguishes a squad's name from a model's, and guessing would turn a real
model id into a spurious refusal. Write the route pair instead. Default behaviour is
unchanged: a configuration without a `squad` key resolves and validates exactly as
before, and `validateRoutes()` never sees a squad.

## Message entry (the front desk was deleted in M3.3)

Status (since **0.13.35**): the `agent/pre-step` chain carries no admission decision at all.
The old front desk is gone — `src/gate.ts` with its classifier, plus `src/triage.ts`,
`src/captain.ts`, `src/channel.ts` and `src/history.ts` — and with it the two configuration
keys that used to select its shape, `mode` and `legacyGate` (both are now removed keys).

What a user message meets on that chain:

- **the narrow heartbeat listener** (`src/heartbeat-listen.ts`): it acts only on a
  `source.kind === 'schedule'` delivery that also carries the Loop marker, and every other
  batch goes straight to `next()`;
- **the scheduler-verified-work route** (`src/schedule-verified.ts`), off by default
  (`scheduleVerifiedWork`): a `source.kind === 'schedule'` delivery — this plugin's own
  heartbeat, or any row the operator armed against the session — gets one fixed instruction
  appended to the text the model reads, telling the turn to run the delivery's work through
  `dsh_workflow` and answer with that run's per-criterion evidence. It starts no run itself
  (see "Scheduler-triggered work" below, which states the chain), it refuses nothing, and
  off registers no listener at all;
- **the forced-team route** (`src/force-team.ts`), the one listener that does change a user
  batch, and only when the message asks for a team (开团 / 组队 / 分工, or the English
  `form a team` / `split the work` / `delegate` as whole words) in a session whose workflow mode
  is on: it appends one fixed instruction block to the model-facing text — the user's own
  words stay a byte-identical prefix and the message keeps its identity — and that append is
  the only change it can make. It refuses nothing: the refusal half was deleted in **0.13.49**
  (D-169) after real-machine rounds showed it ended turns with no answer at all, so a model
  that ignores the instruction answers the turn normally, and nothing enforces the split. Off
  (`forceTeamRouting: false`) registers no listener at all;
- **the intake's own observer** (`installHeartbeatBrakes`), which records a beat *after* the
  decision and never changes it.

So a user message is never claimed, refusals are never spent on its length, and no notice is
ever appended to it: it reaches the model exactly as the loop claimed it, with one exception —
a message that asks for a team carries the instructed block described above. The gate's
over-long and empty-text refusals went with it, and the 32,000-character bound now applies
only where work is actually commissioned. The pass-through is pinned as bytes:
`test/block-flag-baseline.spec.ts` dumps the decision for eight payload shapes from a default
load, including a 32,001-character prompt that must arrive unchanged and with no notice
appended (none of the eight carries a team keyword, and the load's workflow mode is off).

A workflow starts only from an explicit `dsh_workflow` call (the model's, or the intake's).
That is the whole entry surface — a scheduler delivery included, which is why the verified
route below is an instruction and not a run of its own.

An explicit `off` closes that surface: the composer switch and `/workflow off` write an
`enabled: false` record for the session, and every entry — this tool, the six block tools,
the house rules and the force-team route — reads it and refuses. The distinction that
matters is *unset* versus *off*: a session that never touched the switch has decided
nothing, so `workflowDefault` governs it and the tool runs; `/workflow status` names that
default in words so the answer is never left to inference.

### Objective length boundary

The objective limit is defined once as `TASK_LIMITS.objectiveChars` (`32_000`)
in `src/input.ts`, mirrored by the generated script in `src/script.ts`, and
enforced on the two paths that commission work: the direct `dsh_workflow` tool
call (`src/index.ts`) and the fallback plan the script builds when planning
fails.

| Objective length | Direct tool call | Result |
|---|---|---|
| 4,000 characters | accept | run starts; the objective is kept whole |
| 4,001 characters | accept | run starts; the objective is kept whole |
| 32,000 characters | accept | run starts; the objective is exactly 32,000 characters |
| 32,001 characters | reject | no run starts; the refusal names the 32,000-character limit |

Every length from 4,001 through 32,000 characters is accepted; 32,001 is the
first rejected length. A user *message* of any length is still delivered to the
model untouched — the bound is on the objective a run is given, not on what a
person may type.

**Planner-failure fallback.** When planning fails, `fallbackPlan()` splits the
whole objective into contiguous segments of at most `taskTextChars` characters;
concatenating the segment objectives reproduces the original objective byte for
byte. The segments are as close to equal as the bound allows — a 4,001-character
objective becomes two ~2,000-character segments, never a 4,000-character one plus
a one-character stub — and a cut that lands near a paragraph break, a sentence end
or a word break is moved onto it, so a segment ends where the text already ends.
Every segment carries the same `origin_goal_id`, so the fallback is traceable to
the one original goal, and each segment's acceptance criterion names the segment
it covers, so a verifier confirms the piece it was handed and no shard stands in
for the whole objective. `src/shards.ts` is the single implementation of that
split: the generated script runs it, and host validation re-derives the expected
segments with it and rejects a fallback plan carrying anything else. The segment
count therefore follows the splitter — not `maxTasks`, and not
`ceil(objectiveChars / taskTextChars)` either, because a boundary that backs off a
surrogate pair adds a segment. Host validation accepts a fallback plan over the
configured task cap (a fallback must not be rejected a second time) while still
enforcing the per-task text bound, and it does not apply the authored-text
aggregate budget to the fallback: that budget bounds task text a planner or caller
wrote, and the fallback's text is the caller's own objective, whose JSON escaping
can inflate the serialized plan past the budget without adding a character of
work. The run reports `partial` with `planning.source: "fallback"` and the
planner error.

## Scheduler-triggered work (`src/schedule-verified.ts` / 定时触发的带验证运行)

Status (since **1.3.0**): a scheduler delivery can be *told* to run as verified work, behind
a switch that is **off by default** (`scheduleVerifiedWork`). What it is not — and the first
half of this section is the measurement that says so — is a plugin-side entry that starts a
run on its own.

### The entry, measured

A Schedule row is delivered to its target session as **one message** whose `source.kind` is
`'schedule'`; the session then runs one ordinary turn. There is no plugin-side door in that
path: `agent/pre-step` is the only admission point the Host gives a plugin
(`src/force-team.ts:5-10`), and the only two places that call `state.background.admit` +
`runWorkflow` are **model-invoked tools** — the workflow tool (`src/index.ts:510-535`) and
the board-run tool (`src/index.ts:914-928`). A delivery reaches neither unless its turn
calls one.

The chain a scheduled beat actually walks (file:line, in order):

1. **Delivery.** The Host writes the row's prompt into the session as a message with
   `source.kind === 'schedule'` — the field `src/heartbeat-listen.ts:160-165` reads before it
   looks for a marker.
2. **`agent/pre-step` — narrow heartbeat listener** (`src/heartbeat-listen.ts:355-379`):
   reviews the brakes for this session, charges the round, then `next()`; a tripped brake
   answers `{ kind: 'reject' }` without calling `next()` and deletes the row.
3. **`agent/pre-step` — forced-team route** (`src/force-team.ts:297-329`): it matches only
   `isUserAuthoredSource` text, so a delivery passes through untouched. (Installed before the
   route below, which is the registration order in `src/index.ts`.)
4. **`agent/pre-step` — scheduler-verified-work route**
   (`src/schedule-verified.ts:227-245`): off by default; on, it appends one fixed block to the
   delivery's message and nothing else — same id, same source, delivered text still a
   byte-identical prefix.
5. **The turn.** If the model follows the block it calls `dsh_workflow`, which is the ordinary
   admission (`src/index.ts:510` → `state.background.admit` → `runWorkflow`,
   `src/run.ts:1023`), and the answer is then that run's validated report — one result and
   non-empty evidence per acceptance criterion (see "Verify" above).
6. **`agent/pre-step` — intake observer** (`installHeartbeatBrakes`, `src/block/brakes.ts`):
   records the beat and changes nothing.

### What is guaranteed, and what is not

The guarantee is the **instruction**, not the run. Nothing observes the turn after the step it
rewrites, so a model that ignores the block answers the delivery as ordinary chat — the same
honest boundary the forced-team route states (`src/force-team.ts:33-40`), and the reason that
route's refusal half was deleted (D-169: a turn that ends with no answer at all). The listener
also does not start a run of its own: that would leave the delivery's own turn running beside
it, two runs for one question and two charges for it.

On is opt-in because it changes what a beat **costs**: a delivery told to run a verified
workflow spends several child calls where it used to spend one. Off is inert in the strong
sense — no listener is registered at all, so such a profile carries the pre-feature chain.

### No Schedule, no delivery

`src/index.ts` hands the listener the same probe the loop uses
(`scheduleServiceOf(ctx) !== undefined`, `src/loop.ts:679-687`). Where the composition has no
Schedule service nothing can produce a `source.kind === 'schedule'` message, so a message
claiming to be one is forged and is left alone; an unreadable probe answers "no" and warns.
Either way the ordinary path is untouched.

### Tests

`test/schedule-verified.spec.ts` pins the two halves: that a delivery is told to produce a run
report with per-criterion evidence (the tool name, the acceptance check, and "a pass without
evidence is not a pass" all appear in both languages), and that nothing else moves — a batch
without a delivery comes back as the same decision, a user's own message as the same object, a
downstream `reject` untouched, a child session's delivery alone, a Host without Schedule alone,
and no listener at all when the switch is off.

**Not verified.** A live DSH delivery with a real model following the block — `NOT_RUN`. The
claim bounded here is the shape of the instruction and the fact that the delivery still enters
the same turn; whether a given model obeys it is a model property, not an invariant of this
plugin.

## Block intake (接单台子)

`src/block/` and `src/supervisor/` implement an optional intake desk: one user-approved split
of an objective into 1–3 blocks, a ledger recording what was approved and what was judged,
and a narrow observer for the one clock a block has. It is on by default since M3.3
(`blockIntake: true`); `false` is the opt-out. It claims no message: the intake desk is a set
of tools the model calls, so no message is claimed, no run starts by itself, and no delivery
decision changes because this feature exists.

### Location

One directory and four append-only files. Three of them are the intake ledger; the fourth
belongs to the narrow heartbeat listener and is not part of the intake, so the table keeps the
two groups apart instead of folding them into one count. All four are resolved by the same
three-step rule as the task board and the checkpoint recorder (explicit `dir` →
`DSH_WORKFLOW_BLOCK_LEDGER_DIR` → `$DSH_HOME`, else `~/.dsh`, + `taskboards/dsh-workflow`):

| file | one line is | written by |
| --- | --- | --- |
| `blocks.jsonl` | one **version** of one intake row | `appendBlockRow` only |
| `verdicts.jsonl` | one supervisor verdict | `appendVerdictRow` only |
| `heartbeats.jsonl` | one observed heartbeat | the intake's `agent/pre-step` observer only |
| `heartbeats-listen.jsonl` | what one heartbeat did (`continued`, or `stopped` and the brake code) | the narrow heartbeat listener only |

The first three are the intake ledger. The fourth shares the directory but not the ledger: it
belongs to `src/heartbeat-listen.ts`, it exists with the intake switched off, and nothing in
`src/block/` resolves it. A reader who lists the directory therefore sees four files, and
"three files" is still the right answer to "how many files does the intake write".

Nothing rewrites a line. A row that changes is appended again with `version + 1`, and the
earlier versions stay byte-identical, so "who accepted what, when" survives every restart.
The writer owns the version (`previous + 1`) and refuses a caller that reports any other
number, which is what makes the 20-version cap a checkable bound instead of a convention.
`blocks.jsonl` and `verdicts.jsonl` are written through the task board's recipe — current
body plus the new line into a hidden `*.tmp`, `fsync`, then `rename` — so a reader never
sees a half-written file. The two heartbeat files take a single `writeFileSync` of the whole
body instead (`src/block/brakes.ts`, `src/heartbeat-listen.ts`); both of their readers skip a
line they cannot parse, so a torn beat costs that one line, never the file.

### Row shape

A `blocks.jsonl` line carries `v: 1`, a random row `id`, `sessionId`, `objective`,
`splitHash`, `approval` (`kind`, verbatim `quote`, `at`, optional `sourceMessageId`),
`blocks[]`, optional `verify`, `version`, `createdAt`, `updatedAt` and `rowHash`. Each block
holds `id` (`blk-1`.., unique inside the row only), `title`, `objective`, `deliverable`,
`acceptance[]`, `writesPaths[]`, `dependsOn[]` (sibling titles), `execution`
(`foreman` | `workflow`), optional `owner`, `status` (`open` | `accepted`; the reader also
accepts the retired `vetoed`, so a line written before it was retired still parses),
`tasks[]`, and the `planId` / `runId` / `checkpoint` ids the caller reported.

`splitHash` is the sha-256 of the canonical JSON of the **normalized** split (objective,
blocks, constraints, non-goals; trimmed text, no blank entries, write paths normalized), so
two previews of the same split hash identically and any real edit changes the hash. `verify`
is deliberately outside it: the hash answers "is this the work the user approved?", and the
supervisor switch is an execution policy. Folding it in would make "the user turned the
judge off" read as "the user changed the order", and `startBlock` would refuse a preview
nobody edited. The switch still survives on the row (`BlockRow.verify`), beside the
fingerprint rather than inside it.

`rowHash` is the sha-256 of the row's own canonical JSON without `rowHash`; the write path
validates it and the read path re-derives it, so a hand-edited or torn line is detectable.
Reads skip a bad line into `skipped` (line number, reason, first 200 characters) instead of
failing the whole ledger; writes refuse before a byte lands.

### Starting a block: idempotency first, then four checks

`dsh_open_block` has two modes. `preview` is pure: it computes the text the user reads,
remembers it in memory for `previewTtlMs` (ten minutes), and writes nothing — a preview is a
question, not a decision. `start` is the only writer here, and it looks the split up by
`(sessionId, splitHash)` **before** validating anything: a split already in the ledger is
returned with `reused: true` and appends no line, so a retry after a crash, after the
preview expired, or after the plugin restarted still hands back the block that exists.

Only for a split that is new do the four checks run, in this order, because the order is the
user's story:

| # | check | refusal code |
| --- | --- | --- |
| 1 | the preview exists in this session | `not-found` |
| 2 | it has not expired | `preview-expired` |
| 3 | the submitted `splitHash` is byte-identical to the preview's | `split-changed` |
| 4 | one message after the preview carries `approval.quote` as one contiguous run, whitespace aside | `approval-required` |

and then `approved === true`, else `not-approval`. "You never saw this" outranks "you saw it
but it changed", which outranks "you changed it but did not say yes", so a caller that gets
`approval-required` knows the words are missing rather than that the split moved underneath
it. Check 4 reads two kinds of message as the user's own words: a typed turn, and a
question-card answer — the card only when the `ask_user_question` call it names was logged
after the preview, and then only for the labels the user picked, never the model's question
text in the same payload (`src/user-source.ts`, D-137).

### Handing in: deterministic first, the model only for judgement

`dsh_close_block` runs six checks before the supervisor is asked anything
(`src/supervisor/checks.ts`), because a model asked these questions answers them plausibly
instead of correctly: every acceptance item is claimed by a task or a handoff line; the
evidence line is real text that points back at a file, a command or a checkpoint — an empty row is a veto, a prose row is downgraded and annotated (see the handoff section); declared artifacts exist and their pointers parse;
every written path is inside the approved scope; `dependsOn` names a sibling that is really
accepted; and the handoff carries its four non-empty lines (做了什么 / 证据 / 没做 / 下一步 —
four lines, not four labels on one line). That last one is a count, not an assumption: the
evidence check reads the second row by position, so a handoff with three or five rows used to
have its evidence judged against whatever sat second — a three-row handoff could drop the
evidence row and still pass, because the row that moved up looked like a pointer. The count
is now a failure of its own (`交接行数`). A failure here writes a `veto` with
`route: "deterministic"` and spends **zero** model calls.

The supervisor records one of three outcomes. `pass` and `veto` are judgements, with
per-criterion `met`/`evidence` and named reasons; a judge call that cannot be parsed after
two attempts becomes a `veto` that says so, never a silent pass, and the same evidence
resubmitted returns the verdict already on file instead of writing a second line. The third,
`skipped`, is not a judgement at all: a close told not to ask the judge
(`verify.blockSupervisor: false`) records that the judge was never asked, so the record says
neither "passed" nor "rejected". Because a criterion has only `met: true/false`, a skipped
row keeps `met: true` with the skip note as its evidence — that pair is the *absence* of a
judgement, and every reader goes through `outcome` (or the derived `judged` flag) rather than
through `met`. A skipped close with clean deterministic checks still settles the block as
`accepted`: the switch is the caller's order-time policy, and a skipped verdict is final for
its evidence (re-closing the same evidence returns that row), so refusing to settle would
leave the block unsettleable. The answer pairs `outcome: "skipped"`, `judged: false` and a
`not_judged` note, so no reader can take the settlement for a model pass.

A veto changes nothing but the verdict row; a pass or a skipped close appends a new block
version with the block `accepted`.

`override` is the one human escape hatch and it covers the scope criterion only: a veto is
overridable when *every* failing reason is `范围 ⊆ 批准`, and the overruling is recorded in
the verdict row (`who`, `why`). The other five checks and a model veto are not overridable —
a person can authorise a wider scope, not make a missing file exist.

### The heartbeat observer

A block outlives a turn, and the only clock the host gives this plugin is the heartbeat
delivery it already schedules. `installHeartbeatBrakes` observes that delivery and nothing
else:

- with the switch off it registers **no listener at all** — not one that returns early — so
  the `agent/pre-step` chain is exactly the chain the profile had before the module existed;
- the handler computes the decision first (`const decision = await next()`), then records the
  observation, then returns that same object. A failure in the observation is warned about
  and swallowed, so a full disk cannot refuse a turn. Returning `undefined` from a cordis
  waterfall handler would drop the whole chain's decision, which is why the order is not
  negotiable; `test/block-flag.spec.ts` pins the decision bytes against a load that never
  heard of the key;
- it appends to `heartbeats.jsonl` only — never a verdict (a heartbeat is not a judgement),
  never a `blocks.jsonl` version (20 version slots per block, and an hourly beat would retire
  a real block), and it stops at `HEARTBEAT_OBSERVATION_LIMIT` (200 lines) with one warning;
- it is installed *after* the narrow listener, so a beat the narrow listener stopped never
  reaches it, and that is intended — a stopped beat is recorded once, by the listener that
  stopped it.

#### One brake owner, and three registrations

Since M3.2 the narrow listener, `installHeartbeatListen` (`src/heartbeat-listen.ts`), is the
only thing that decides a heartbeat's fate, and `src/index.ts` installs it **unconditionally** —
outside the `blockIntake` switch. Tying it to the intake would leave a profile with the intake
off and no brake owner at all: a loop the brakes stopped would keep running with nobody left to
stop it. The registrations, in the order they go on the chain:

| registration | installed when | decides a heartbeat? | what it writes about one |
| --- | --- | --- | --- |
| the narrow heartbeat listener | always | yes — runs `reviewHeartbeat`, charges the round, or answers `reject` | `heartbeats-listen.jsonl`: `continued`, or `stopped` + the brake code |
| the intake's own observer (`installHeartbeatBrakes`) | `blockIntake: true` (the default) | no — it observes the beat after the decision | `heartbeats.jsonl`: which blocks this beat found open |

Two listeners, and since M3.3 no third. A default load carries both; `blockIntake: false`
leaves exactly one, the narrow listener, which is why turning the intake off can never take
the brake owner with it. Two properties make that hold by construction rather than by
convention:

- **One owner, installed outermost.** The narrow listener goes in before the intake observer,
  and it answers `reject` without calling `next()`. A beat it stops therefore never reaches the
  observer, and a second review cannot charge the same round twice.
- **One definition of the review.** `isHeartbeatMessage` and `reviewHeartbeat` live in
  `src/heartbeat-listen.ts`, and nothing else on the chain reviews a beat.
- **Two heartbeat files, one writer each.** `heartbeats.jsonl` answers "which blocks did this
  beat find open"; `heartbeats-listen.jsonl` answers "what did this beat do". One file would put
  two lines under one beat and make the count unanswerable, so each file has exactly one writer
  and neither writes the other's. These two are the heartbeat pair; the ledger's row files
  (`blocks.jsonl`, `verdicts.jsonl`) are a separate pair with their own writers.

`observed` is the third outcome the listener used to write in M3.1, when it only watched the
front desk. It is still read — `readHeartbeatListenObservations` returns those lines, so an
existing file stays readable — and it is never written again.

### What this desk does not do

- It takes no lock. The writer is one session's tool layer and the `(session, splitHash)`
  idempotency means a retry does not append; two processes appending at the same instant
  would race, and a multi-writer deployment needs the task board's lock rather than a second
  one invented here.
- It does not run the work. `dsh_accept_block` returns the split, the write scope and the
  plan id; sending a block to a dispatcher or to a workflow script is the caller's step, and the ledger
  records only the ids it was handed.
- It does not project onto the settings page. `blockIntake` is read at load time because both
  halves are registrations (six tools and one listener), and a registration cannot appear
  without a reload.

## Non-interference

When the bundle is not installed or its row is disabled:

- no tool is registered;
- no prompt section is added;
- no `agent/pre-step` listener exists, so no message is claimed;
- no workflow runs exist;
- ordinary DSH sessions behave exactly as before.

There is no switch that keeps the tool and drops the listener: `enforceGate` was retired
along with the rest of the front desk, and setting it does nothing (the load log names it).
The only ways to narrow the surface are `mode.enabled` for a session and `blockIntake` at load
time for the six block tools.

## CI versus local-only tests

CI can run:

- TypeScript typecheck, lint, unit tests with fake subagent and fake legacy
  workflow-engine boundaries;
- engine contract tests (`test/engine-contract.spec.ts`,
  `test/workflow-engine.spec.ts`) that run the generated script through the
  plugin's own in-process engine (`createWorkflowEngine`; `test/engine-harness.ts`
  provides a fake subagent host). No upstream workflow-engine package is
  involved; these fixtures come from the plugin's own source and a fake subagent
  host;
- entry-boundary tests (`test/block-flag-baseline.spec.ts`,
  `test/block-flag.spec.ts`, `test/house-rules.spec.ts`, `test/m3-intake.spec.ts`)
  that drive `agent/pre-step` through a fake agent boundary: the default load answers
  eight pinned payloads byte for byte with `enter`, an over-long prompt reaches the
  loop unchanged with no notice appended, neither the intake switch nor the mode
  record decides a user message, and a stopped heartbeat is the one thing that is
  answered `reject` — the mandatory-entry refusal paths were deleted with the gate
  in M3.3;
- composition tests (`test/composition.spec.ts`) that dispatch `agent/pre-step`
  through a **real cordis waterfall** shared with faithful reproductions of the
  in-tree listeners (provenance in `test/composition-listeners.ts`), so the
  ordering, `prepend` placement and veto semantics are the runtime's own;
- build and package-content checks;
- a Loader integration test using the real DSH Loader and real DSH tool
  registry, with only the subagent boundary faked.

CI cannot prove a real model-produced workflow, a real DSH UI session, or that the
in-tree reproductions still match the installed DSH; re-run the audit command in
the pre-step composition audit after a DSH upgrade.
Those must be run locally with a real DSH profile and are recorded separately
as local runtime evidence.

For the delivery path there is one local check worth running after any change to the
synthesis settings (`synthesis`) or the DSH version:

```bash
npm run build
E2E_MODEL_PATCH=scripts/e2e-model-patch.yml scripts/e2e-headless-in-turn.sh
```

It boots one real `dsh headless` turn with this plugin overlaid by file URL (nothing is
installed into a profile) and fails unless the validated report actually reaches the user
in that single turn. The delivery contract itself needs no model and is covered in CI by
`test/delivery.spec.ts`, `test/delivery-human-block.spec.ts` and
`test/final-answer-rewrite.spec.ts`.

The script still understands `E2E_EXPECT=refusal`, which inverted the assertion for the
gate's over-long-message refusal. Since M3.3 no message is refused, so that variant describes
a path the plugin no longer has: an over-long prompt is delivered to the model unchanged and
`E2E_EXPECT=refusal` would fail. The positive run is also the check that the real Loader hands
`.volatile()` configuration over as holders and the plugin unwraps them (DESIGN E-40).

## Checkpoint and resume (record + re-drive policy)

Status (since **0.8.0**): `src/checkpoint/` (schema, atomic writer,
engine wiring) ships since **0.8.0** and is exercised by `test/checkpoint-schema.spec.ts` and
`test/checkpoint-wiring.spec.ts`. `src/resume/` (validator, restore policy, truncation,
continuation, bridge) shipped in **0.8.0** and was deleted after **1.2.6**: no file under
`src/` imported it, and the only importers were four specs and one fixture.
The wiring *is* called: `src/run.ts` creates one recorder per
run, adopts it with the engine's run object and finalises it on the terminal path,
while `disposeActiveState` writes one `cancelled`
checkpoint per live run before it aborts. No user-visible surface changed — a run gains a JSON file on disk and, on
failure, a warning line. This section is the contract the code implements.

Boundary (D-013, measured on DSH **0.2.1-rc.2**; the install, activation and settings
projection of this bundle were re-verified on **0.2.2-rc.3** in RSI round 8, which did *not*
re-measure this journaling boundary): `resume` never means engine-level resume — the shipped
engine journals nothing and states it as a limitation. `resumeDecision` answers a host
question ("should a new run re-drive the unfinished tasks from this file?") and is reached in
production: `src/run.ts` calls `findResumableCheckpoint`, which calls it per candidate file.
(The restore tree `src/resume/` had no production caller and has been deleted.)
Recording never terminates a run: recording is best-effort and unload-bounded, and a refused
disk costs a warning line, never the report. There is no Command Watchdog and no Host Evidence
Collector as of **0.11.9** (NOT_DONE, no implementation in the tree) — those names must not
appear as shipped features in release notes.

### Location / 位置

- The writer never chooses a directory: `writeCheckpoint(filePath, input)` takes the final
  path from the caller and creates the parent directories (`src/checkpoint/writer.ts:71`).
- Filename policy is `checkpointFileName(runId)`: `checkpoint-<runId>.json`, every character
  outside `[A-Za-z0-9._-]` replaced by `_`, truncated to `CHECKPOINT_LIMITS.idChars` (120),
  and the degenerate `''` / `.` / `..` cases folded to `checkpoint-run.json`
  (`src/checkpoint/writer.ts:59`). Filename derivation is total: any run id yields exactly
  one safe name.
- Default directory (wiring): `checkpointDir()` resolves an explicit `options.dir`, then
  `DSH_WORKFLOW_CHECKPOINT_DIR`, then `$DSH_HOME` (else `~/.dsh`) +
  `checkpoints/dsh-workflow` (`src/checkpoint/wiring.ts:125`), and `checkpointFile(runId)`
  joins that with `checkpointFileName(runId)` (`:135`). The three-step shape is deliberately
  the one the incremental memory archive already uses (`src/memory/archive.ts:141`). There is
  **no setting** for it: the path is host state, not a display preference, so no configuration
  key selects a policy — an integration that wants a different directory passes `dir` (or the
  environment variable) at the call site.

### Version policy / 版本策略

One version ships and it is refused rather than migrated: the run document
`CHECKPOINT_VERSION = 'dsh-workflow.checkpoint/v1'` (`src/checkpoint/schema.ts:46`).

The validator accepts exactly the version it was built with. There is no migration path and no
"best effort" read: a checkpoint written by a newer build is refused by an older one, by
design. Bumping the number is a new document kind, not an in-place edit. The second number,
`RESUME_CHECKPOINT_VERSION = 1` for `dsh-workflow.resume-checkpoint`, belonged to the deleted
`src/resume/` tree; this build neither writes nor reads that document.

### Limits / 上限

Bounded at write time and re-checked at read time (`src/checkpoint/schema.ts:53`):

| Bound | Value |
|---|---|
| whole file (writer **and** reader) | 1,048,576 B |
| plan / task rows | 128 |
| agent rows | 512 |
| stage rows | 16 |
| evidence rows | 1,024 |
| recorded attempts per task | 0–16 |
| objective / min-context objective | 4,000 chars |
| task title, acceptance criterion | 600 chars |
| error / failure reason, evidence claim | 1,000 chars |
| evidence locator | 400 chars |
| min-context digest | 12,000 chars (64 rows per section) |
| run id, session id | 120 chars |
| route label, branch name | 200 chars |
| declared write paths per task | 16 items × 300 chars |
| structural numbers (counts, timeouts) | 1,000,000 |

Overflow is handled three ways and they must not be confused: free **text** is truncated
with an explicit ellipsis marker (so the file is always writable), a **count** above a
ceiling is a hard `invalid` refusal, and a **whole file** above 1 MiB is `too-large` in both
directions — the writer refuses before touching the disk and the reader `stat`s first, so a
hostile or torn file is never parsed (`src/checkpoint/writer.ts:75`, `:132`).

Limits *observed in a run* are recorded, not policed: the schema stores whatever `limits`
the run actually used, and `limitContractViolations` reports values outside the
configured engine-hook envelope (`src/checkpoint/schema.ts`). The current contract is
`maxConcurrency` default 10 / hard maximum 100 and `maxRetries` fixed at 1, with the limits
derived from `src/config.ts`; a checkpoint of a default run therefore
records no violation. The former wider defaults (`4` / `2`, caps `1_000_000` / `10`)
are why the read side stays lenient: a file written by an older build must still load,
and `limitContractViolations` is how a caller reports one that is out of envelope.

Two ceilings, deliberately different: `countCeiling` (1,000,000) bounds structural counts,
while `msCeiling` (604,800,000 = 7 days) bounds durations and timeouts so that any
`HARD_LIMITS.timeoutMs` the plugin accepts stays recordable (`src/checkpoint/schema.ts:95`,
`:101`; `src/config.ts:14`). A byte count is neither of those: `integrity.bytes` describes a
payload the *writer* already accepted, so both sides bound it by `maxBytes`
(`src/checkpoint/schema.ts:859`). The read side used `countCeiling` there until round 27, which
refused every legal payload between 1,000,000 and 1,048,576 bytes — sealed and written fine,
then read back as `invalid`. The wiring adds a second rule on top of that: a deadline above the
recording ceiling is **omitted, never clamped** — `deadlineMs: 1000000` for a week-long run
would be a number describing no real bound — and the same value gates `time.deadlineAtMs` and
the derived `watchdog.deadlineHit` (`src/checkpoint/wiring.ts:455`).

Wiring's own bounds are about *rate* and *retention*, never content
(`src/checkpoint/wiring.ts:76`): a periodic rewrite every 1–300 s (default 30 s, timer
`unref()`ed so a checkpoint never keeps the process alive), at most 3 consecutive failed
writes before that run's recorder stops retrying, at most 4 remembered run ids per recorder,
and a 3 s bound on the unload write (an abandoned write is dropped, never retried).

Cleanup may never mask the coded refusal: both `catch` blocks in `writeCheckpoint` swallow a
failing `rm` (`src/checkpoint/writer.ts:91`, `:97`), so a caller that hits a bad path receives
`CheckpointError('io')` rather than a raw filesystem error. That property regressed once during
this round (a bare `rm` replaced the coded error on the `ENOTDIR` path) and is now pinned by
`test/checkpoint-schema.spec.ts` — see the archived validation log, Round 38.

### Refusals / 拒绝语义

Run-document side — `CheckpointError.reason` is exactly one of
`invalid | too-large | integrity | io` (`src/checkpoint/schema.ts:296`):

- `invalid` — the object does not satisfy the schema (missing section, wrong type,
  `plan.taskCount` ≠ `plan.tasks.length`, count above a ceiling).
- `too-large` — the canonical payload or the file on disk exceeds 1 MiB.
- `integrity` — the recomputed sha-256 over the canonical payload (or its byte count) does
  not match the stored `integrity` record: the bytes were modified or torn after sealing.
- `io` — stat/read/write/rename failed, or the path is not a regular file.

There is no restore-document side: the `version-mismatch | corruption | conflict` validator
and the plan it gated were deleted with `src/resume/`, so this build never parses a
`dsh-workflow.resume-checkpoint` and cannot auto-restore one.

Recording never fails a run. Every write goes through `writeCheckpoint`, and a refusal
(`invalid` / `too-large` / `integrity` / `io`) is counted and logged as a warning, never
propagated into the work being recorded; after 3 consecutive failures the recorder stops
retrying that run, so a read-only or full disk costs one warning rather than one per tick
(`src/checkpoint/wiring.ts:47`, `:754`). The unload path bounds itself to 3 s and logs
`checkpoint unload hook failed: …` instead of blocking disposal (`src/run.ts:309`).

The live resume behaviour is one path and nothing else: `findResumableCheckpoint`
(`src/checkpoint/wiring.ts:567`) scans the directory at startup, asks `resumeDecision` about
each candidate (newest readable file first, `resume` only for an unfinished run inside the age
window), and `resumeCarryover` (`src/checkpoint/wiring.ts:699`) turns the answer into three
lines — the reason, the unfinished task ids and the seed digest — which `runWorkflow` passes
as the new run's carry-over context (`src/run.ts:1069`, `:1079`). Nothing is restored: the new
run re-drives the unfinished tasks from that context, which is why completed work is never
re-run and a crashed run does not continue itself.

One exception, landed after **1.2.6**: a run the **caller** cancelled is not re-driven
(`src/checkpoint/wiring.ts:440`). `run.cause` records how a run ended early — the terminal path
writes `src/run.ts`'s cause vocabulary (`cancelled`, `unloaded`, `timeout`, `engine-error`,
`report-invalid`), and the direct unload path writes a reason sentence — and only the `cancelled`
token means a person stopped it. That is a deliberate behaviour change: `unloaded` and `timeout`
are accidents of the environment where another attempt can succeed, while a caller's stop is a
decision, and re-driving it hands the user back work they had already ended. A checkpoint with
**no** `cause` — every file written before the field existed, and any run that ended without
recording one — keeps the old answer (`resume`): a missing field proves nothing about intent, and
the conservative direction is the one that still re-drives rather than silently burying
unfinished work. The decision table in full: `completed` → `none`; `running` inside the staleness
window → `wait`; a `cancelled` cause → `none`; no unfinished task rows → `none`; everything else →
`resume`. Two tests in `test/checkpoint-wiring.spec.ts` pin the new half and the unchanged half
("does not re-drive a run the caller cancelled", "keeps today's answer when the checkpoint records
no cause").

### What the user sees / 用户可见面

Since **0.8.0**: a run writes `checkpoint-<runId>.json` under
`~/.dsh/checkpoints/dsh-workflow` (or `$DSH_HOME` / `DSH_WORKFLOW_CHECKPOINT_DIR`) — one file
rewritten every 30 s, a terminal one at the end, and one `cancelled` shape on plugin unload.
There is **no restore UI, no resume button, no setting** and no line in a normal report: the
only trace a user could notice is a `logger.warn` line when a write fails. `resumeDecision`
answers a *host* question — "should a new run start from this file, and with which unfinished
tasks?" — in a reason string, and never claims engine-level resume: the shipped engine
journals nothing (stated limitation), so `resume` here means starting a new run that
re-drives the unfinished tasks from the recorded context. Two consequences belong in the same breath, because they are what a reader
will actually meet: **the directory gets pruned, but only of files that are provably dead**, and
**the files are read, never restored** — the startup scan reads one to build a seed, and no
code path puts engine state back. The first is not in a released version yet — it lands with the retention
change on `refactor/issue-86/stage-2-checkpoint-prune` (#91), so every release up to **0.13.73**
still keeps every checkpoint file forever, and that is what a reader on a shipped version observes.
Once it lands, the sweep is the first adopted run in a process, once per directory, off the run
path, and it can only remove something no reader would still want
(`src/checkpoint/wiring.ts:1507`, `pruneCheckpoints` at `src/checkpoint/writer.ts:290`):

- **Past 30 days it goes, whatever its status** (`retainMs`). Retention is deliberately wider
  than the resume window, so a file this old is one no resume scan would replay; that, not the
  file being idle, is what makes the deletion safe. A live run rewrites its file every 30 s, so a
  month-old checkpoint that still belongs to a run in flight means its writes have been failing
  for a month — and the recorder stops complaining long before that: after
  `maxConsecutiveFailures` (3) consecutive failures it gives up on that run, logs one
  `checkpoint writes for run … stopped after 3 consecutive failures` line, and stops periodic
  writes for the rest of the run (`:103` for the bound, `checkpoint write failed for run …` per
  attempt up to that point at `:1391`, the counter gate and its one-shot message at `:1476`,
  `:1483`). Only the terminal write at `finish`/`unload` is still attempted, and nothing stops the
  run itself, so the file on disk simply stops advancing: it becomes stale for as long as that run
  keeps working, and no per-tick line keeps saying so. That is why the sweep
  decides on age alone — "a month old" is the whole reason to delete the file, not an
  early-warning state some steady alarm was expected to have flagged.
- **Under 1 hour nothing goes, for any reason** (`minAgeMs`). This is the floor that keeps a
  sweep from racing a live writer or emptying a burst of fresh runs; it is also how old a
  leftover `*.tmp` must be before it is treated as abandoned rather than in flight.
- **The 128-file cap is soft and yields to the resume window** (`maxFiles`). Over the cap the
  oldest are dropped, but only checkpoints already *past* the 7-day resume window (`resumeAgeMs`,
  the same value the scan applies) — inside the window the window decides and the directory
  count never does, because deleting a seed that could still be replayed is the one thing
  retention must not do. A listing larger than the 4,096-entry scan bound disables the cap
  outright: an index cut over a partial listing could drop a recent file while keeping an
  ancient one, so age alone decides there.

A sweep never fails a run: a per-file failure is reported and the pass continues, an unreadable
directory is a warning, a missing one is "nothing to prune", and `prune: false` turns the whole
thing off for a recorder.

Checkpoints hold no secrets: every free-text field is redacted at build time through
`src/redact.ts` (`src/checkpoint/schema.ts:33`), which is also what makes a checkpoint safe to
attach to an Issue.

### Deleted: `src/resume/` / 已删除的恢复模块

The `src/resume/` tree was deleted because nothing under `src/` imported it; the only importers
were `test/resume-validator.spec.ts`, `test/resume-continuation.spec.ts`,
`test/recovery-artifacts.spec.ts`, `test/recovery-kill-restart.spec.ts` and the fixture
`test/fixtures/recovery/worker.mjs`. One line of purpose per deleted module, so the knowledge
does not vanish with the files:

- `validator.ts` — fail-closed validator for a sealed restore document
  (`dsh-workflow.resume-checkpoint`): envelope, version, digest, per-record shape and
  cross-record conflict.
- `policy.ts` — turned a validated restore document into a task-by-task plan
  (`retain` / `redrive` / `reverify` / `replan`), with a bare `success` never retained.
- `truncation.ts` — detected a child run cut off mid-stream (`turn-error`,
  `reasoning-index-anomaly`, `stop-false-normal`) over bounded windows.
- `continuation.ts` — joined the restore plan with truncation verdicts, so a cut task was
  re-driven rather than replanned.
- `bridge.ts` — mapped a run checkpoint (`src/checkpoint/schema.ts`) into the sealed restore
  document, filing a cut run as `interrupted`.
- `index.ts` — the barrel that re-exported the five modules above.

The generated `lib/resume/` files went with them. What remains is the path described above: a
run checkpoint is read by `findResumableCheckpoint`, turned into a seed by `resumeCarryover`,
and the new run re-drives the unfinished tasks. No restore document is written, parsed or
planned by this build.

## Task board (durable scheduling truth / 调度真相)

Status (since **0.13.18**): `src/taskboard/` is the durable truth layer for two-level team
management — the upper level (dispatcher/lead) creates rows with dependency wiring, workers move
them through the state machine, and the file on disk, never memory, decides who owns what. It is
additive: the main chain (plan → execute → verify → retry → synthesize) never reads the board and
is unchanged, and nothing opens a board unless a caller asks for one. The L1 dispatcher docks on it
through the `TaskReader` interface (`get`/`has`/`list`) that `board-reader.ts` adapts from a
`TaskBoard`; its session persists to the same `store.jsonl`, so there is one durable store rather
than two parallel board files (see the honest boundary below).

### Location / 位置

- One board is one directory holding exactly one store file: `store.jsonl`. Rows are one
  checksummed JSON object per line; there is no second file a reader has to know about.
- `taskboardDir()` (`src/taskboard/paths.ts`) resolves, in order: an explicit `dir` from the
  caller, `DSH_WORKFLOW_TASKBOARD_DIR`, then `$DSH_HOME` (else `~/.dsh`) +
  `taskboards/dsh-workflow`. `taskboardFile()` appends `store.jsonl`, and
  `openDefaultTaskboard()` opens that location. This is deliberately the same three-step shape
  as `checkpointDir()` and `archiveDir()`, so tests and e2e lanes redirect the board without a
  configuration key and never write into a real operator home.
- The claim lock is `<dir>/.store.jsonl.lock`: created with `O_EXCL` for the duration of one
  mutation and removed afterwards. It is host state, not configuration — there is no setting for
  either path.

### Row schema v1 / 行格式

`schema = dsh-workflow.taskboard/v1` (`TASKBOARD_SCHEMA`), rewritten as a whole on every
mutation. One row carries: `id` (unique on the board, enforced against the store at create
time), `title`, `status` (`pending` → `in_progress` → `completed` | `failed` | `blocked`),
`owner` (or `null`), `blocked_by` (predecessor ids), `version` (starts at 1, +1 per mutation),
`createdAt`, `updatedAt`, `detail`. `assertTaskRecord` refuses any other shape on read, and each
line carries a sha-256 over its canonical payload, so a forged or truncated row fails with
`TaskboardError('integrity')` instead of being loaded.

### Claim protocol / 认领协议

- Every mutation runs under the board lock: **re-read the store → check → apply → persist**. The
  CAS guard is therefore checked against the file, not against a stale in-memory copy. Two
  workers that both read version *n* cannot both win: one gets `version-conflict` carrying both
  versions. Claims on different rows cannot erase each other, which a whole-file rewrite without
  the lock would allow.
- `claim` moves `pending → in_progress` and assigns `owner`; it refuses while any `blocked_by`
  predecessor is missing or not `completed` (`dependency-blocked`, naming every unmet id).
  `assign` sets an owner without starting the row. `complete` requires `in_progress`.
  `failed`/`blocked` rows `requeue` to `pending` (owner cleared) and re-check dependencies on
  the next claim. A `completed` row is immutable and refuses every mutation.
- `get`/`list` serve the last loaded snapshot; a read-only observer calls `reload()` to see rows
  another handle wrote.

### Durability and crash recovery / 落盘与崩溃恢复

- Writes are atomic: the serialized board goes to a hidden `*.tmp` file in the board directory,
  is fsynced, and only then renamed over `store.jsonl`. A reader never sees a half-written store,
  and a failed write leaves the previous store intact.
- A process killed between the temp write and the rename leaves the previous store authoritative
  and one hidden temp file behind; no reader ever opens it, and it is inert forever after.
- A process killed while holding the lock leaves the lock behind. The next writer treats an
  unreleased lock older than `lockStaleMs` (default 5 s) as abandoned, removes it, and proceeds;
  a younger lock is respected and the mutation waits up to `lockTimeoutMs` (default 5 s) before
  failing with `io`. Both knobs are per-board `TaskboardOptions`, so a test can shorten them.
- A store whose line was torn by a non-atomic writer is refused (`integrity`) rather than
  silently dropping the row.

### Limits / 上限

| Bound | Value |
|---|---|
| whole store (writer **and** reader) | 1,048,576 B |
| tasks per board | 1,024 |
| task id / title / owner | 200 / 600 / 200 chars |
| dependency ids per task | 64 |
| failure/block detail | 2,000 chars |

### Proof / 证据

`test/taskboard.spec.ts` covers schema and CRUD, the full state machine, `completed`
immutability, duplicate ids, dependency gating, CAS conflicts with both versions reported, the
two-handle same-row race (exactly one winner), concurrent claims on different rows (no lost
update), restart recovery, and crash recovery: a real `node` child SIGKILLed mid-mutation
(`test/fixtures/taskboard/writer.mjs`), a worker killed while holding the lock, an abandoned lock
broken by the stale window, a fresh lock respected until the wait runs out, orphan `*.tmp` files,
a torn store, duplicate ids across a restart, and a stale CAS guard across a restart. The location
tests pin the three-step resolution and `store.jsonl` placement.

### Honest boundary / 已知边界

- Not wired: the engine does not read the board, and no run is driven from it. The L1 dispatcher
  does reach it (its session holds a `TaskBoard` through `boardReader`), so the docking is done
  for the dispatcher only; L3 and the engine remain out of scope.
- The lock is advisory within one filesystem. It does not defend against a hostile writer that
  ignores it, nor against a network filesystem whose `O_EXCL`/rename semantics differ; a
  multi-host board is out of scope.
- The post-rename directory fsync is best-effort (some platforms refuse to open a directory), so
  a power loss immediately after a successful mutation can still lose that last write.

## Report → task board cards (`src/card-export/`)

A settled run already knows which tasks did not pass and why: `src/report.ts` refuses to keep a
failed or blocked task without exactly one non-empty `incomplete` entry. The exporter turns that
known work into board cards, so a `partial` or `failed` run ends with something a scheduler can
pick up instead of a report a human has to read and retype.

Two modules, split by what they touch:

- `cards.ts` — a pure projection. `buildHandoffCards(report, {runId, maxCards?})` answers
  `{cards, skipped}`; no I/O, no board, no model call. `maxCards` defaults to
  `DEFAULT_MAX_CARDS` (8) and is clamped to `HARD_MAX_CARDS` (16); a value that is not a finite
  number means the default, never "no cap".
- `board.ts` — the only module that speaks to the board. `boardOf(ctx)` resolves the host's
  `taskBoard` Cordis service and answers `undefined` when it is not mounted;
  `createCards(board, cards, initiator?)` sends one `apply` per card and sorts the outcome into
  `created` / `already` / `refused`.

### Which tasks become cards / 哪些任务变成卡

Blocked tasks first (they never ran, so nothing about them is disproven yet), then failed tasks in
plan order. A verified task is not work and is never exported, so a `completed` report with an
empty `incomplete` list exports zero cards — and says so, rather than creating a card that asks for
nothing. A blocked task has no verifier row, so its card lists every declared acceptance criterion
as unmet: the definition of done travels with the card even when nothing was judged.

| Report field | Card field |
|---|---|
| `task.id` + run id | `cardId` = `wf-<runId>-<task.id>`; `requestId` = `wf-export:<runId>:<task.id>` |
| `task.title` | `input.title`, flattened and clipped to 120 chars, prefixed `[wf:<runId>]` |
| `task.objective`, the task's incomplete `reason`, its `category` | `input.description` |
| objective, expected output, reason, unmet criteria (with the last evidence where a verifier judged one), confirmed evidence, constraints, write paths | `input.prompt` |
| goal (clipped objective), attempt count and last verdict, the unmet criteria (or the all-met/veto sentence) | `input.freeze.{goal,progress,next}` |
| `confirmed[].evidence` for this task (at most 32) | `input.handover.references` |
| — | `input.tags` = `[{ name: 'dsh-workflow' }]` |

### Idempotency is the request id / 幂等靠 requestId

Both ids derive from (run, task), so exporting the same run twice computes the same `requestId` and
the board's own `apply` de-duplication answers instead of creating a second card. That board answers
a replayed request normally rather than refusing it, so the exporter reads `snapshot()` first and
reports a card it already holds as `already`; without that read a second export would claim to have
created the same cards again. A face without `snapshot` falls back to applying the card and
classifying the board's own duplicate-id refusal from its words. A later run legitimately makes new
cards, because its run id is a different one.

### A refused card does not stop the rest / 一张被拒不影响其余

`createCards` sends one `apply` per card and catches per card: a card the board's snapshot already
names is not applied at all, and is recorded in `already`; a message matching `already exists` /
`duplicate` is recorded there too (not a failure); any other error goes to `refused` with the
board's own words, and the remaining cards are still attempted. One task's rejection says nothing
about the others. The board's own freeze gate is one source of such a refusal: it caps each freeze
field at 8 KiB of UTF-8, and a pathological criterion list can exceed that in one card's
`freeze.next`. The refusal is reported with the board's words, and the prompt — which the gate does
not read — still carries the whole task, so the work is never lost with the card.

### No board: drafts, not an error / 板缺席时降级成草稿

The board is another plugin's Cordis service (`@linxin666/dsh-client-ui-task-board` provides it),
not this package's dependency. `boardOf` resolves it by name through `ctx.get`, checks that it
exposes `apply`, and answers `undefined` when the service is absent, the lookup throws, or the
object is not a board. The tool then answers the same cards as drafts — their ids and inputs, with
`board: false` — and says nothing was created. The face is described structurally for exactly this
reason: importing the board's package would pin this plugin to another plugin's version.

### What a card deliberately does not carry / 卡里刻意不写的东西

No `permission`, `mode`, `model` or `workspaceId`: the board's defaults decide those, and a card
created from a report must not hand its executor a wider (or narrower) execution surface than the
person who picks it up expects. `test/card-export.spec.ts` pins the absence.

### Model surface / 模型面

`<toolName>_export_cards` takes `run_id` and an optional `max_cards`, and reads
`state.background.view(runId)` — the report object only lived in the registry, so the model cannot
pass a report in. An unknown id is refused with the retained ids; a `running` run answers "nothing
to export yet"; a run that settled without a report answers the recorded cause; otherwise the tool
projects, creates what it can, and answers the counts plus the card ids. It is registered only when
`toolName` leaves room for the suffix (the status companion is mandatory and fails the load
instead), so a long name loses this surface with a logged warning rather than a broken profile.

## Unified progress view (`src/overview/`)

An operator asking "what is still going?" had two places to look: this plugin's own
background registry (`state.background.list()`, the same source `dsh_workflow_status`
reads) and the host task board's card columns. `src/overview/gather.ts` answers it in one
read-only call, and keeps the two apart.

- **Runs.** `runs.running` and `runs.finished`, in registry order, with `finishedCount`
  reporting how many settled runs the registry retains even when the rows are left out
  (`include_finished: false`). `completedCount` says how many of those settled cleanly, so
  the text can call them completed only when they did — a failed run is never reported as
  finished work. Retention is the registry's own bound (20 settled runs). A row also keeps
  `cancelled` (the plugin was unloaded, which is not the same as the work failing), `error`
  (why it ended without a report) and `warnings`, and the text says the first two out loud.
  The text lists at most eight rows and then says how many it left out — the same rule the
  card column already used; before it was applied to runs, a session with many retained
  runs printed one line per run on every call.
- **Cards.** `board.cards` — one row per card, carrying the board's own column word — plus
  counts per known column (`backlog`, `todo`, `running`, `done`, `failed`), `waiting` (the
  `todo` column), and `unknownColumns` for a column word this module does not know.
  `offBoard` counts the cards the board no longer shows: one carrying an `archivedAt`
  stamp, or one with `hidden: true`. They are counted apart rather than as waiting work,
  which is the same rule `src/card-import/select.ts` already enforced when it refused to
  take such a card — a view that counted them would report work on a board that shows
  none. Nothing is silently dropped: the count is in the JSON and the text names it.

### Two groups, never a total / 两组，不合并

No field is the sum of runs and cards, and no sentence in the text rendering reports one.
A run is not a card: a card can wait for days while a run settles in minutes, and adding
them answers a question nobody asked. The two halves are drawn side by side and counted
separately.

### The board answers three ways / 任务板有三种回答

`boardOf(ctx)` resolves the host's `taskBoard` service structurally, the same way
`src/card-export/board.ts` does (nothing here imports the board's package). Then:

| What the profile has | `present` | `readable` | What the text says |
|---|---|---|---|
| no board service | `false` | `false` | 任务板：板没挂，这一栏是空的。 |
| a board whose snapshot is missing, throws, or is shaped unlike a board | `true` | `false` | 任务板：板在，但这次读不出卡片清单，这一栏是空的。 |
| a readable snapshot | `true` | `true` | the counts, then the first waiting cards by title |

The middle row is the one worth stating: a board that cannot be read is not an empty
board, and the view never prints "0 cards" for it. The same rule decides a malformed
card: a row without a string id is skipped rather than listed under an invented id, and a
card whose column word this module does not know is counted under `unknownColumns`
instead of being folded into `todo` or `done`.

### Waiting means `todo` / 待接就是 todo

`waiting` is the board's `todo` column: cards that are ready to be picked up. `backlog`
is counted on its own and never added to it, because a parked card is not waiting for
anyone. A subtask is a card of its own — it counts in its own column and carries
`parentId` — so a reader can tell the two apart without the view guessing which subtask is
ready.

### Read-only, and only that / 只读

The surface is `<toolName>_overview`, with one optional parameter `include_finished`
(default `true`). It reads `state.background.list()` and one `snapshot()` of the board; it
does not call the board's `apply`, starts, cancels or moves nothing, and creates no card.
It is registered only when `toolName` leaves room for the suffix (at most 32 characters),
so a long name loses this surface with a logged warning instead of failing the load — the
same rule as the card export companion.

### Known boundary / 已知边界

The view is a snapshot of two registries read at call time, not a subscription: a card
moved or a run settled a second ago appears on the next call. It reads only what the two
owners already hold, so a run the registry has dropped (beyond its retention bound) and a
card the board does not list are both outside it. The text rendering clips an objective to
60 characters and lists at most 8 waiting cards; the JSON answer carries the whole record.
`test/overview.spec.ts` pins the five states — runs only, cards only, both, no board, and
nothing at all — plus the unreadable board, an unknown column word, the `include_finished`
switch, and that the tool never calls the board's write path.

## Task board cards → one run (`src/card-import/`)

`src/card-export/` turns a settled report into cards; this tree is the way back. A card sitting in
`todo` is work somebody already decided to do, so the board is a plan the run can take as it
stands — no planner round, no objective written from scratch. The projection is the inverse
of `src/card-export/` wherever the card was produced by it.

Two modules, split the same way as the export side:

- `select.ts` — a pure selection over the board's snapshot. `selectCards(snapshot, opts)`
  answers `{cards, skipped, unreadable?}`. Nothing is applied to the board here and the
  snapshot is read structurally: a shape without a task array answers `unreadable` instead
  of throwing, because a profile without the board must not take the caller's turn down.
- `plan.ts` — a pure projection from a card to one task. `planCardRun(cards)` answers
  `{cards, skipped}`; `DEFAULT_CARD_RUN_LIMIT` (5) and `AGGREGATE_BUDGET` (the run's own
  48 000-character plan budget) are the two caps it works inside.

### Which cards are taken / 哪些卡会被接走

Only `todo`, and only cards sitting on a column: an archived or hidden card is off the board
whatever its status says. A board scan takes the board's own order; a call that names card
ids takes the caller's order, because that order is the caller's statement about what to run
first. Every card the call leaves out is reported with a reason — another column, archived,
hidden, a tag or id-prefix filter it missed, the per-run cap — so a card nobody ran is never
something a reader has to discover for themselves afterwards. An empty board is an empty
selection, not an error.

### Card → task / 卡怎么变成任务

| Card field | Task field |
|---|---|
| `id` | `id` (unchanged when it already matches the run's task-id shape; otherwise a derived `card-…`, with the card id kept in the answer) |
| `title` | `title`, flattened and clipped to 160 chars |
| `description`, up to the exporter's `Why it is back:` line | `objective`, clipped to 4 000 chars |
| the prompt's `Expected output:` line, else the prompt's opening paragraph, else the description's | `expectedOutput` |
| `freeze.next` bullet list, else the prompt's criteria section | `acceptanceCriteria` |
| card id, title, the exporter's `Why it is back` tail, `freeze.goal`, `freeze.progress`, where the criteria came from | `context` (`constraints` and `writesPaths` are read back from the exporter's `Constraints:` block and `Write only these paths:` line when the card has them) |

### Nothing is invented / 不编

Acceptance criteria are the card's own words or nothing. `freeze.next` is read as a bullet
list when it is one and as one criterion per line when it is plain text; the exporter's own
"no criterion was verified" sentences are recognised and yield none. A prompt contributes
only a section introduced by a criteria header (`必须逐条满足`, `must be satisfied with
evidence`, `acceptance criteria`, …) and only its bullets: prose around the list is not a
definition of done, and a task built on it would let the verifier pass work nobody
specified. A card whose two sources are both empty is skipped with that reason, exactly like
a card with no objective or no expected output.

Two bounds are applied and announced in the card's `notes` rather than hidden: criteria are
clipped to the run's per-item limit and the list keeps its first 20 items, and a card whose
task would push the plan over `AGGREGATE_BUDGET` is dropped before the run starts (taking the
whole run down with a refused plan helps nobody). A declared write scope too large to read
back becomes "unknown" rather than a shortened list, because a narrowed write scope would let
two overlapping tasks run at once.

### Model surface / 模型面

`<toolName>_run_cards` takes optional `card_ids`, `limit` (default 5, never above the
configured `maxTasks`), `tag` and `id_prefix`. It reads `snapshot()` off the resolved
`taskBoard` face, selects, projects, and then starts **one ordinary background run** through
the same admission the workflow tool uses (`state.background.admit` + `runWorkflow` with
`callerTasks`) — the same run id, the same report, the same `<toolName>_status` query. It is
not a second execution engine, and it registers only when `toolName` leaves room for the
suffix.

Three answers start nothing and say why: no board mounted, a board whose snapshot cannot be
read, and a selection/projection that left no runnable task. `admitted: false` is a real
outcome, not a refusal to try.

### What this does not do / 这一轮没做的

Writing the settled run's result back onto the cards. A card that was run stays where it was,
with the board's own column untouched; reading the report and moving the card is the next
step, and `record-external-outcome` on the board is the face it would use. The receipt above
says the run id, which is what a write-back would need.

## Credential redaction (`src/redact.ts`)

One ordered rule table, applied to every model-facing report, diagnostic, checkpoint field,
and prompt-side worker output. `src/script.ts` renders the same table into the workflow
script (`redactionRulesSource`), so a rule added here protects both boundaries; the parity
test compares the two implementations over one corpus.

Covered shapes, in table order:

1. `PRIVATE KEY` blocks — PEM and PGP armor (`BEGIN PGP PRIVATE KEY BLOCK`, plus the legacy
   `SECRET KEY BLOCK` spelling) — replaced whole. The same block also when it is itself base64: a
   `base64 -w0`'d key file, or one sitting in a JSON field or a larger blob, carries no banner
   until it is decoded, so the rule matches either banner's *encoded* form at all three base64
   group alignments and replaces the whole blob. The PGP match reaches byte 17 of the banner,
   where `PRI`/`SEC` diverge from `PUB`, so a base64 public key is not caught by accident.
2. Provider tokens by prefix: JWT, `sk-`/`rk-`/`pk-`, `ghp_`/`github_pat_`, `glpat-`, `npm_`,
   `xox*`, `AKIA`/`ASIA`, `AIza`, `ya29.`, Telegram bot tokens, Slack webhooks.
3. `Cookie` / `Set-Cookie` header values — including the form written inside a quoted shell
   argument (`curl -H 'Cookie: …'`), where the header is not at the start of a line. The value
   stops at the closing quote so the rest of the command survives.
4. `Bearer` and `Basic` authorization, header or JSON form.
5. URL-borne credentials: `userinfo` in any scheme, and signature query parameters — `sig`,
   `signature`, `sharedaccesssignature`, `X-Amz-Signature`, `X-Goog-Signature`, `auth` — plus
   the `token`/`key`/`secret` query family. The signature alone grants access, so a presigned
   URL is a bearer credential.
6. Secret-named assignments (`token`, `password`, `SECRET_KEY`, `client_secret`, …) in JSON,
   env and quoted form. By name in `redactDeep`, whose key normalisation treats `x-api-key`
   and `accessToken` alike.

Two deliberate asymmetries:

- **Under-redaction is a leak, over-redaction is noise.** A value that continues into a call
  (`refreshToken()`), a comparison (`password == null`) or a code keyword (`await`) is not
  redacted at all: rewriting source costs more than the missed shape, because the rewrite is
  itself reported as fact.
- **A value ends at a token boundary** — whitespace, end of line, or one of `,;}&|<>})]`. An
  unterminated value used to swallow `;user=app` and `Path=/` from the same line.

Known gaps, and the rule behind each:

- **Footer bytes.** A wrapped base64 block is consumed line by line while a line is at least
  eight characters long, so a final line shorter than that — the end of the encoding, i.e. the
  armor's footer — survives: at most seven characters, five decoded bytes, and nothing decodable
  on its own, because the material it belongs to is gone. The threshold is the continuation
  floor, not a separate constant: one character more is a continuation line and is consumed
  with the block (`src/redact.ts` `BASE64_CONTINUATION`; pinned by `test/redact.spec.ts`
  "keeps exactly one footer line", both sides of 7/8).
- **Folds below that floor.** A blob folded to 1–7 columns has no line long enough to be a
  continuation line, so it is consumed as a *run*: two or more consecutive lines that are only
  base64 characters are read as one narrow fold. That is the shape a fold leaves, and it is
  also the only reading under which such a block is covered at all — before this rule a
  seven-column fold kept 244 of its 272 encoded characters, which decoded back to the banner and
  the key body (A41 in the archived research notes).
  The cost is stated rather than hidden: two consecutive one-word lines directly after a matched
  encoded banner are consumed with it, where a single one is not. What can remain of a
  sub-floor fold is at most its first line (≤4 characters, because the match starts where the
  banner's own base64 alignment starts), never the block.
- **Public material by design.** base64 `CERTIFICATE` blocks and base64 `PGP PUBLIC KEY BLOCK`
  blocks are left alone: the encoded windows reach byte 17 of the banner, where `PRI`/`SEC`
  separate from `PUB` (`D-086`), so a public blob cannot be caught by accident and a private one
  is not missed for it.
- No list of shapes is complete. Redaction is a safety net, not a guarantee (see the README
  security section).

## Known architecture limits (MVP)

- No pause/resume, journaling, or cross-process resume. Checkpoints are written (see above),
  but the engine journals nothing: `resumeDecision` is a host-side decision over a file, not an
  engine restart, and no code path re-enters a run from one.
- No background job mode; the tool runs in the foreground and uses `exec.signal`.
- Model routing is **script-level (L1) only**: each call passes
  `{ provider, model }` from the role's chain, but the plugin does not register
  `agent/request`/`agent/request-error` consumers, so host-level (L2) rerouting
  and any interaction with `dsh-llm-retry` stay out of scope (decision U-2).
- Dependencies are limited to earlier waves inside one workflow plan; there is
  no cross-run dependency scheduler.
- Verification is independent-agent plus evidence validation, not a formal
  proof of correctness.
- All child agents in one workflow share the DSH session `cwd`. Parallel
  workers/verifiers are not filesystem-isolated; concurrent writers can
  clobber each other and a verifier can see another task's partial state.
  Declaration-driven mitigation exists (`writesPaths`, DESIGN DD-8a): tasks whose
  declared paths overlap are serialized. It is a mitigation, not a sandbox —
  a task that writes outside its declaration is invisible to the scheduler, so
  keep write scopes disjoint or set `maxConcurrency: 1` for write-heavy work.
