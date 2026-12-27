# DSH Workflow vs the built-in team surface

> Status: measured on DSH **0.2.3-alpha.3** and this plugin at **1.2.5**
> (`release/1.2.5`, `f8d08f73`), 2026-12-13. Every claim below carries a
> `file:line` pointer or a live-call transcript. Claims we could not measure
> are listed in [What we did not verify](#what-we-did-not-verify).
>
> Architecture note (2026-12-27, plugin **2.0.0** / DSH **0.4.0-rc.1**): the
> comparison below describes plugin **1.2.5** on DSH **0.2.3-alpha.3**. The
> plugin no longer uses the DSH `workflowEngine` service; since 2.0.0 it runs
> its own in-process engine and starts children through
> `ctx.subagents.startActivation`. The measurements and pointers below are kept
> as the record of that comparison.

This page answers two questions a user actually asks: **which of the two
should I use**, and **what is missing from each**. It is not a feature
scoreboard — the two things solve different problems, and the interesting
part is where they overlap, because that is where they can fight.

## The comparison is not two-cornered

The surface DSH shows as "agent teams" is three layers with three owners.
Getting this wrong makes every other conclusion wrong, so it comes first.

| Layer | Tools | Owner | Where it lives |
|---|---|---|---|
| Team tasks | `team_task_*` (4 tools) | **DSH built-in** (`@deepseek-ai/dsh-agent-team`) | mounted by `dsh-base/cordis.patch.yml:378-384` |
| Task board + squads | `task_board_*` (17), `squads_*`, `squad_member_*` | **third-party** `@linxin666/*` plugins | `~/.dsh/profiles/web/package.json:7-16`, bundles at `:58-67` |
| Orchestration primitives | `subagent`, `subagent_fork`, `workflow`, `ralph`, `schedule_*`, goal tools | **DSH built-in** | `dsh-tool-subagent`, `dsh-tool-workflow`, `dsh-tool-ralph`, `dsh-tool-schedule`, `dsh-tool-goal` |

`dsh-workflow` (this plugin) is a fourth thing: it adds `dsh_workflow` on top
of the same `workflowEngine` service the built-in `workflow` tool uses
(`src/index.ts:67`, `@deepseek-ai/dsh-workflow/lib/index.js:61-64`), and adds
a planning/verification/report policy the engine does not have.

One consequence worth stating plainly: **a "team" in this session is partly
third-party code**. When something looks wrong in the board or in squads, the
first question is which package owns it.

## What each one is for, in one sentence

- **`dsh_workflow`** — one bounded run over one objective: plan, execute,
  independently verify each task against its own acceptance criteria, retry
  within a fixed limit, report `completed` / `partial` / `failed` with
  evidence. It ends when the run settles.
- **The team surface** — durable coordination: a ledger that outlives the
  turn, cards a human creates and schedules, tasks other agents claim and
  hand back, reusable rosters. Nothing in it verifies work quality.

## At a glance

| Dimension | `dsh_workflow` | Team surface |
|---|---|---|
| Entry | the model decides to call a tool | a human creates a card, or an agent claims a shared task |
| Persistence | checkpoint JSON per run (1 MiB cap) + block ledger | board ledger on disk; team tasks in the Lead **session log**; squads ledger |
| Independent verification | yes — a second agent, evidence-gated host validation | **no** — "The turn is the ONLY verdict" (`host-runner.ts:997`) |
| Retry | fixed at 1, hard cap 3 (`src/config.ts:159`) | none; a rerun is a new turn |
| Concurrency | wave pool, default 10, cap 100 | shared subagent pool: default 8, **this profile sets 80** |
| Human approval | quote-of-the-user's-own-words before a block starts | board permission gate, browser-only |
| Scheduling | no scheduler of its own | board schedules; `schedule_*` / loop heartbeats |
| Observability | progress panel + audit trail in the report | board columns, run history, team task revisions |
| Conflict handling | `writesPaths` serialization (advisory, same cwd) | `write_scopes` warnings (advisory, no lock) |

## Where `dsh_workflow` is stronger

**1. Verification is real and it is enforced in three places.** The verifier
must return one entry per acceptance criterion, each with non-empty evidence,
plus at least one concrete `checkedEvidence` item
(`src/script-parts/schemas.ts:230-259`). A `pass` without evidence is
converted into a failure (`:256`), and the host re-checks the same invariants
so a malformed script cannot smuggle a pass through
(`src/report.ts:609-637`). The team surface has nothing comparable — board
success is defined by the turn ending.

**2. `completed` cannot be faked.** It requires every task verified, no
fallback planning, no incomplete items, and one confirmed evidence row per
criterion (`src/report.ts:711-748`). A planning failure degrades to a shard
plan that is *structurally* unable to report `completed`
(`src/script-parts/prompts.ts:19` + `src/script-parts/main.ts:836-839`).

**3. Stage barriers keep verification honest.** All workers settle before any
verifier starts; all verifiers settle before supervision
(`src/script-parts/main.ts:47-52`). The cost is wall-clock: a wave is
execute + verify + supervise, never overlapped.

**4. Supervision is one-directional.** A supervisor can fail an attempt, never
pass one — enforced by a single line,
`passed = Boolean(state.verification) && state.verifyError === ''`
(`src/script-parts/main.ts:564`), plus a guard that skips supervision when
verification already failed (`:442`).

**5. Liveness and quality are separated.** `RunGuardian` judges only whether
children still settle, never whether their work is right, costs zero model
calls on the monitoring path, and cannot change the report's status
(`src/guardian.ts:1-13`, `:83-90`).

**6. Requested-but-unavailable routes do not silently degrade.** A route at
its `maxInFlight` *overflows* to the next lane instead of reading as a
failure (`src/script-parts/plan-norm.ts:113-143`), and the report renders
overflow separately from failure.

## Where the team surface is stronger

**1. It survives the turn.** Board cards and their run history live in a
single host ledger (`~/.dsh/task-board/ledger-v2.json`); squads have their own
ledger with atomic replace; goal phase and round live in the session log. A
`dsh_workflow` run ends and its record ages out of the in-memory registry
after 20 runs (`src/background.ts:35`, `:147-154`).

**2. A human can act on it.** Cards can be created, scheduled, paused, moved,
and linked to GitHub issues; an issue only closes when its PR is really
merged. `dsh_workflow` exposes no human-facing queue — you start it by asking
the model.

**3. Readiness is a hard gate.** Claiming a shared task whose dependency is
unfinished is refused with an explicit error, and completion is
compare-and-set on a revision. Measured live, this refused correctly:

```
claim task-8 while task-7 open →
  Error: team task "task-8" has unfinished dependencies; complete them before claiming
claim task-9 with expected_revision=1 when at 2 →
  Error: stale team task "task-9" revision 1; current revision is 2
```

**4. It has a scheduler.** `schedule_*` owns the only real timer in the
system (`@deepseek-ai/dsh-schedule/src/time-source.ts:34-43`), and the board
can arm cron or one-shot runs. The plugin's loop/iterate heartbeats are
*implemented on top of* that schedule service, not beside it
(`src/loop.ts:10-19`).

**5. It can be steered mid-flight by a person.** A card can be edited, a task
released, a squad member added — no equivalent exists for a running workflow
run beyond `dsh_steer`, which acts only at a wave boundary.

## Where they collide

Three collisions are worth knowing before choosing.

**1. The plugin's house rules used to ban the team surface outright.** The
rule block ended with a forbidden list that named the built-in team
collaboration, the shared task board and bare subagents as off-limits. That was
a prompt-level ban, not a technical one, and it had a consequence nobody had
thought through: a card the workflow exported could not be picked up by the very
model the rule was talking to. It is now a routing rule instead — work that needs
independent verification goes through `dsh_workflow`, and picking up a card the
workflow itself exported is downstream of that work rather than a way around it
(`src/house-rules.ts`, and the exception is pinned by `test/house-rules.spec.ts`).

**2. They share one subagent pool.** Both `dsh_workflow` children and built-in
`workflow`/`subagent` children are started through
`ctx.subagents.startActivation`, and capacity is counted per root tree
(`@deepseek-ai/dsh-subagent/lib/types/activation.js:20-28`). The plugin's
`maxConcurrency` (10 default, 100 cap) is a *self-imposed* wave limit; the
host's pool is the real ceiling (8 by default, 80 in this profile). Passing that
ceiling does not slow a run down: the pool **refuses** the start
(`ACTIVATION_LIMIT_REACHED`), so a wave wider than the pool returns failed
`agent()` calls. A run now reads the ceiling once and takes the smaller width,
and the report says which of the two decided it.

**3. Two ledgers — the bridge now exists in both directions.** A settled run
puts its unfinished work on the board as cards (`dsh_workflow_export_cards`,
`src/card-export/`), and cards can be read back into one verified run
(`src/card-import/`). What is still missing is a shared identity: a card knows
which run exported it, but neither ledger reads the other's state, so "this card
was born from a run that has since been superseded" is not something either side
can answer.

## Measured in this revision

**Real run.** `dsh_workflow` was invoked once from the root agent with two
caller-supplied tasks (verify two *docs/ACCEPTANCE.md* claims against the
current tests):

```
wfg-2  completed  13m34s   2 tasks, 2 verified
  f4-concurrency   verified (attempt 2)   — one retry after a failed first pass
  f6-verifier      verified (attempt 1)
  guardian: 0 findings, no child terminated
  report: completed, with both doubts recorded as doubts
```

Three things this run demonstrates that no test does: the tool refuses
invocation from a subagent (`src/index.ts:344-346`) so a workflow cannot nest;
a two-task run with verification costs on the order of ten minutes; and the
report carried the verifier's uncertainty forward instead of flattening it.

**Live configuration.** The running profile exercises per-role routing, which
the team surface has no equivalent for (`~/.dsh/profiles/web/cordis.patch.yml:922`):

```yaml
- id: dsh-workflow
  config:
    maxConcurrency: 20
    roles:      # planner / worker / verifier / synthesizer / supervisor
      worker:   [{ provider: agent2api, model: deepseek-v4.1-flash }]
      verifier: [{ provider: agent2api, model: deepseek-v4.1-flash }]
      ...
    guardianModel: { provider: agent2api, model: deepseek-v4.1-flash }
```

**Team surface, live.** Creating a card, a shared task and a squad produced no
session and no model call (`runningSessions: 0`, `armedSchedules: 0`); the real
cost sits entirely in `task_board_run` and `squads_run_*`. `write_scopes`
overlap produced a warning and blocked nothing:

```
task-9 created with the same scope as in-flight task-7 →
  writeScopeWarnings: ["write scopes overlap with task-7"]   ← then claim succeeded
```

## What to improve

Ordered by what it costs a user today. Each item names the thing that is
missing, not a wish.

### P0 — the two halves should be able to hand work over

1. **A report-to-card exporter.** A `partial` or `failed` run already knows
   exactly which tasks failed, why, and what evidence was missing
   (`src/report.ts:772-788`). Nothing carries that into the board, so the
   follow-up work is re-typed by a human. One tool that files each incomplete
   task as a card, with the failed criteria as acceptance, closes the loop.
2. **A card-to-run importer.** The inverse: take the `todo` cards of one
   label and run them as one verified wave. Today this requires a human to
   paste prompts.
3. **Tell the model the two exist side by side.** The house-rule ban
   (`src/house-rules.ts:70-82`) is the only place the plugin acknowledges the
   team surface, and it forbids it. Either drop the ban, or make it a routing
   rule: durable multi-day work → board, single bounded objective → workflow.

### P1 — close the gaps each side leaves open

4. **Completion should push, not be polled.** A background run returns a run
   id and the caller must poll `dsh_workflow_status` (`src/index.ts:405-475`).
   The 13m34s run above was read by three polls. The host already delivers
   plugin records that the progress panel consumes (`src/records.ts`); a
   settle event the model can be woken by removes the polling loop.
5. **Reserve capacity instead of racing for it — done, and the premise was
   wrong.** `maxConcurrency` is a self-limit over a pool that belongs to the
   host, and that pool meters live children **per subagent tree**: two runs under
   one root share it, two separate sessions do not. Exceeding it does not slow a
   run down — it returns failed `agent()` calls (`ACTIVATION_LIMIT_REACHED`), so a
   wider fan-out bought errors, not patience. A run now reads the ceiling once,
   takes the smaller width, and the report names which of the two decided it
   (`subagentPoolCapacity` in `src/team-engine.ts`; `limits.poolCapacity` and
   `limits.effectiveConcurrency`). Two runs under one root still share one pool:
   the clamp removes wasted width, it does not reserve slots.
6. **Say when a run was cancelled by unload versus by a caller.** After a
   cancellation the two are indistinguishable in the surviving report
   (`src/run.ts:1703-1707`), so "my run died when I reloaded" and "the caller
   stopped it" read the same.
7. **A real verification level.** The content gate is one size
   (`src/script-parts/schemas.ts:230-259`). Documentation work and a migration
   do not need the same bar; a strict/lenient switch on the task would let the
   cheap case stay cheap without lowering the default.
8. **Isolation for write-heavy work.** `writesPaths` serializes starts inside
   one script (`src/script-parts/waves.ts:7-75`); it is not a filesystem lock,
   and every child shares one working directory
   (`src/script-parts/plan-norm.ts:252-256`). A worktree-per-task option would
   make the promise real instead of an ordering convention.

### P2 — paper cuts that mislead a careful reader

9. **`src/resume/*` had no production caller, and is gone.** The wired path is
   `findResumableCheckpoint` → `resumeDecision` → `resumeCarryover`
   (`src/checkpoint/wiring.ts:567`, `:699`); the standalone validator/policy tree was
   imported only by tests and has been deleted, with its four specs and one fixture. The
   deletion is recorded in `docs/ARCHITECTURE.md` under "Deleted: `src/resume/`" so the
   knowledge does not vanish with the files.
10. **A block status that cannot happen — retired.** `BlockStatus` used to carry
    `vetoed` (`src/block/types.ts`) while no code ever wrote it: a veto writes a
    verdict row and leaves the block `open` (`src/block/tools.ts:799-810`). The
    value is now retired. The type and the write path accept only `open` and
    `accepted`; the read path still parses a legacy `vetoed` line, and such a block
    is counted under `progress.legacy` instead of being advertised as reachable.
11. **Ledger file count — fixed.** The docs said three files while the code writes
    four. `heartbeats-listen.jsonl` (`src/heartbeat-listen.ts:36`) is the narrow
    listener's own file and the intake ledger is the other three, so the correction
    is an ownership split, not a recount. The docs and the module comments now name
    all four and say which three are the intake's.
12. **Guardian findings now reach the record.** They used to live only in the
    progress journal (`src/guardian.ts:83-90`), so a run that finished only because
    the guardian steered a stalled child read exactly like a clean one. The report
    now carries `guardian.findings`, and `src/report-audit.ts` prints them under
    their own section. `status`, `errors` and the default rendered text are
    unchanged: a liveness observation is evidence, not a verdict.

## Features worth adding

**A. Squad-aware roles — not possible, and now refused by name.** `roles.worker`
takes `{provider, model}` routes only, so the obvious improvement was to let a
route name a squad member and turn a team that already encodes a shared working
style into the workflow's worker pool. It cannot be built: a squad in this build
is not a service. `@linxin666/dsh-agents` declares no `ctx.provide`, its host
class is a plain class over a private ledger (`$DSH_HOME/dsh-agents/ledger.json`),
and the only two ways out are an HTTP route and a set of `squads_*` tools — so a
plugin cannot read the member list without reading another plugin's private file.
What is left is honesty about the mistake: `roles.worker[0].squad` and
`roles.worker: { squad: … }` are now refused with a message that names the key
and lists the route keys that are accepted. If squads ever publish a service,
this becomes one line in `resolveChain`.

**B. Scheduler-triggered verified work — partly closed, and bounded.**
`loop` and `iterate` already ride the host schedule (`src/loop.ts:1-26`), but a
delivery reached no plugin-side admission: the only two `state.background.admit`
+ `runWorkflow` callers are model-invoked tools (`src/index.ts:510-535`,
`:914-928`), so a scheduled turn ran as chat unless the model chose otherwise.
`src/schedule-verified.ts` now appends one fixed instruction to a
`source.kind === 'schedule'` delivery telling it to run its work through
`dsh_workflow` and answer with that run's per-criterion evidence; the switch is
off by default because it costs several child calls per beat. What it still is
not: a guarantee. Nothing observes the turn after the step it rewrites, so a
model that ignores the block answers as before — the same lever-not-gate
boundary the forced-team route states. A scheduled entry point that *starts* a
run on its own — preempting the delivery's turn instead of instructing it —
remains unbuilt, and `docs/ARCHITECTURE.md` ("Scheduler-triggered work") records
why.

**C. One read-only progress view.** Workflow runs live in
`plugin:dsh-workflow/progress/*` records; board cards live in a host ledger;
team tasks live in the Lead's session log. Three surfaces, one question: what
is running right now. A single aggregation panel would need no change to any
of the three stores.

**D. Cross-provider verifier default.** Today a profile can point `worker`
and `verifier` at the same model — and this machine's profile does exactly
that. Defaulting the verifier to a different provider, or warning when it is
not, would make "independent" mean more than "a second call".

**E. Evidence-carrying handoff.** `dsh_close_block` already demands a
four-line handoff (做了什么 / 证据 / 没做 / 下一步,
`src/supervisor/checks.ts:323-338`). Reusing that shape as the board's card
template would let a block's verdict read as a card a human can finish.

## What we did not verify

- **Remote CI and a full local suite — `NOT_RUN`.** This page's own claims
  were checked by focused reading and one real run; the repository's policy
  is that CI is the authoritative gate.
- **Task board scheduling and subtask-depth refusal — `NOT_RUN`.** Arming a
  schedule or creating a nested card would have left state behind, so the
  probe stopped at creating a card.
- **`squads_run_member` cost and fail-closed behaviour — `NOT_RUN`.** It
  spends API quota; the probe created and read a squad without launching it.
- **Whether the subagent pool in other profiles is 8 or 80.** This machine
  overrides to 80 (`~/.dsh/profiles/web/cordis.patch.yml:565-569`); the
  source default is 8 (`@deepseek-ai/dsh-subagent/lib/types/index.js:79-82`).
  Both are stated above where used.
- **Whether `src/resume/*` was dead by intent or by neglect.** The absence of
  a caller was measured; the reason was not. It has since been deleted rather than wired,
  and the deletion is recorded in `docs/ARCHITECTURE.md`.

## 简体中文摘要

**两套东西不是一类东西。** `dsh_workflow` 是「一个目标跑一趟」：拆分、并行执行、
独立验证、有限重试，跑完出一份带证据的结论就结束。自带那套是「长期协作」：卡片、
共享任务、花名册，活得过这一轮。**自带那套没有任何质量验证** —— 看板判定成功的
原话是「回合是唯一的裁决」。

**先说一个容易被搞错的前提：** 会话里看到的「智能体团队」其实有三个来源。共享任务
`team_task_*` 是 DSH 自带；任务板 `task_board_*` 与小队 `squads_*` 是第三方插件
`@linxin666/*`，装在本机 profile 里；`subagent` / `workflow` / `ralph` /
`schedule` / goal 才是 DSH 自带的编排原语。

**插件强在哪：** 验证是真的（每条验收一条结果 + 非空证据，缺证据的「通过」会被翻成
失败，宿主再独立复核一遍）；`completed` 伪造不出来（计划降级过就永远只能是
`partial`）；督导只能否能不能放行；守卫只判「还活着」不判「对不对」。

**自带那套强在哪：** 活得过这一轮；人能建卡、排期、挂 GitHub；`blocked_by`
是硬闸门（实测认领被依赖的任务会被直接拒），revision 严格 CAS；有真定时器。

**它们会打架，三处：** ① 插件的家规在会话开关打开时明文禁止走自带团队；② 两边的
插件的 `maxConcurrency` 与宿主的子代理池各算各的——池子按子代理树计活跃子代理，满了是
拒绝（`ACTIVATION_LIMIT_REACHED`）而不是排队，所以开得比池子宽换来的只是判断失败的子调用
（已改为每次运行读一次上限、取较小值，并在报告里写明是谁决定的）；
③ 两本账，没有任何桥。

**最该先做的四件事：** ① 一次没跑完的 run 能自动把未完成任务落成卡片（它已经知道
哪些失败、为什么、缺什么证据）；② 反过来，把一批卡片跑成一次带验证的波次；
③ 完成时主动通知，而不是让调用方轮询（一次 13 分 34 秒的跑动被查了三次）；
④ 把「禁止走自带团队」改成路由规则：跨天的持久活走看板，单个有界目标走工作流。

**本轮真机实测：** `wfg-2` 两个任务、13 分 34 秒、其中一个第 1 遍没过第 2 遍过、
守卫 0 条发现，结论 `completed`，验证者的不确定被如实带进报告。团队侧实测：建卡建
任务建小队都不开会话、不烧额度；`write_scopes` 只吐警告、不拦任何操作。
