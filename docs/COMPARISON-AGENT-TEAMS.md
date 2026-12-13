# DSH Workflow vs the built-in team surface

> Status: measured on DSH **0.2.3-alpha.3** and this plugin at **1.2.5**
> (`release/1.2.5`, `f8d08f73`), 2026-12-13. Every claim below carries a
> `file:line` pointer or a live-call transcript. Claims we could not measure
> are listed in [What we did not verify](#what-we-did-not-verify).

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

**1. The plugin's own house rules ban the team surface.** When a session's
workflow switch is on, the injected rule block ends with a forbidden list:

> 禁走名单：自带团队协作、共享任务板、裸子代理，一律不许走；
> 多步活儿只有 `dsh_workflow` 一条路。
> (`src/house-rules.ts:70-82`)

That is a deliberate policy, but it means the two mechanisms are not
alternatives the model may weigh — with the switch on, one of them is
forbidden by instruction. Users who want the board and the workflow together
should know this is a prompt-level ban, not a technical one: setting
`workflowDefault: off`, or leaving the session mode alone, removes it.

**2. They share one subagent pool.** Both `dsh_workflow` children and built-in
`workflow`/`subagent` children are started through
`ctx.subagents.startActivation`, and capacity is counted per root tree
(`@deepseek-ai/dsh-subagent/lib/types/activation.js:20-28`). The plugin's
`maxConcurrency` (10 default, 100 cap) is a *self-imposed* wave limit; the
host's pool is the real ceiling (8 by default, 80 in this profile). A wide
wave can therefore starve a teammate that is only trying to delegate one
child.

**3. Two ledgers, no bridge.** A workflow run's evidence, incomplete items and
errors never reach a board card, and a card's acceptance notes never reach a
workflow. Today the only join is a human reading both.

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
5. **Reserve capacity instead of racing for it.** `maxConcurrency` is a
   self-limit; the shared pool is the real one. A wave of 10 in a profile
   whose pool is 8 means the workflow and a teammate's single child compete
   for the same slots. Either read the pool size at plan time and clamp, or
   admit the run only when the pool has room.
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

9. **`src/resume/*` has no production caller.** The wired path is
   `findResumableCheckpoint` → `resumeCarryover` (`src/checkpoint/wiring.ts:358-370`);
   the standalone validator/policy tree is imported only by tests. A reader who
   finds "resume" in the tree will over-trust it. Delete it or wire it.
10. **A block status that cannot happen.** `BlockStatus` includes `vetoed`
    (`src/block/types.ts:85`) and no code writes it — a veto writes a verdict
    row and leaves the block `open` (`src/block/tools.ts:799-810`).
11. **Documentation says three ledger files, the code writes four.**
    `heartbeats-listen.jsonl` is a fourth writer
    (`src/heartbeat-listen.ts:36`) beside the three the docs name.
12. **Guardian findings never reach the report's error list**
    (`src/guardian.ts:83-90`), so a run that needed rescuing reads as clean.

## Features worth adding

**A. Squad-aware roles.** `roles.worker` takes `{provider, model}` routes
only. Let a route name a squad member, so a team that already encodes shared
working style becomes the workflow's worker pool instead of being re-declared.

**B. Scheduler-triggered verified work.** `loop` and `iterate` already ride
the host schedule (`src/loop.ts:1-26`). The missing piece is a scheduled
entry point that starts a *verified* run rather than an unverified chat turn —
the natural home for "every morning, check these five things and tell me what
broke".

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
- **Whether `src/resume/*` is dead by intent or by neglect.** The absence of
  a caller is measured; the reason is not.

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
子代理共用同一个并发池，插件的 `maxConcurrency` 只是自我限制，池子才是天花板；
③ 两本账，没有任何桥。

**最该先做的四件事：** ① 一次没跑完的 run 能自动把未完成任务落成卡片（它已经知道
哪些失败、为什么、缺什么证据）；② 反过来，把一批卡片跑成一次带验证的波次；
③ 完成时主动通知，而不是让调用方轮询（一次 13 分 34 秒的跑动被查了三次）；
④ 把「禁止走自带团队」改成路由规则：跨天的持久活走看板，单个有界目标走工作流。

**本轮真机实测：** `wfg-2` 两个任务、13 分 34 秒、其中一个第 1 遍没过第 2 遍过、
守卫 0 条发现，结论 `completed`，验证者的不确定被如实带进报告。团队侧实测：建卡建
任务建小队都不开会话、不烧额度；`write_scopes` 只吐警告、不拦任何操作。
