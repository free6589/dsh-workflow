# 交付说明：`integration` → `main` / Delivery notes: `integration` → `main`

来源 / Source：LayerFS 项目 `work/dsh-plan`，`integration` 分支 `1266afd459c499` 对比 `main` 分支 `3284bd3f89a316`。
本文只写实际跑过、实际看到的东西；没跑的在第 6 节点名。写这份说明的一轮没有改 `lib/`，也没有改 `CHANGELOG.md`——补丁里那部分改动是 `integration` 上早就写好的。
Everything below was actually run or observed; what was not run is named in section 6. The pass that wrote this file changed neither `lib/` nor `CHANGELOG.md`; their changes in the patch were already on `integration`.

## 1. 规模 / Size

| 类别 Kind | 新增 New | 修改 Modified | 删除 Deleted |
| --- | --- | --- | --- |
| `src/` | 9 | 25 | 6 |
| `lib/` | 36 | 89 | 24 |
| `test/` | 11 | 13 | 5 |
| `docs/` | 0 | 4 | 0 |
| 根目录 root（`CHANGELOG.md`、`README.md`、`README.zh-CN.md`） | 0 | 3 | 0 |
| **合计 total** | **56** | **134** | **35** |

225 个文件，+11,925 / −5,213 行，补丁 2.1 MB（`git diff --no-index --binary` 格式，`-p2` 落地）。`deliver` 比 `integration` 只多这一个说明文件，相对 `main` 的完整补丁是 226 个文件、2,119,647 字节，同样通过 `git apply --check`。
`package.json` 与 `package-lock.json` 一格没动：本轮不加也不升依赖。
225 files, +11,925 / −5,213 lines, 2.1 MB patch (`git diff --no-index --binary`, lands with `-p2`). Neither `package.json` nor `package-lock.json` changes: no dependency is added or upgraded.

## 2. 改了什么（按主题）/ What changed, by theme

**运行结算会告诉调用方 / A settled run tells its caller** — `src/records.ts`、`src/background.ts`、`src/index.ts`：结算写一条 `plugin:dsh-workflow/run-settled` 记录（run id、结论、耗时、报告位置）并叫醒空闲的调用方，忙的排到下一步；已经用有界等待拿到结果的不重复通知，被卸载取消的不通知。轮询一个字没改，仍是兜底。
One `plugin:dsh-workflow/run-settled` record (run id, verdict, elapsed, report pointer) plus a wake-up for an idle caller; a busy caller gets it on its next step, a caller that already took the result through a bounded wait is not told twice, and an unload-cancelled run is not announced. Polling is untouched.

**定时投递可被要求带验证 / A scheduled delivery can be told to verify** — 新增 `src/schedule-verified.ts`，配置键 `scheduleVerifiedWork`（默认关）。注入的是一段固定**指令**：调度投递不经过本插件，模型不照做就照常聊天；宿主没挂 Schedule 时不注入。
New `src/schedule-verified.ts` and the `scheduleVerifiedWork` key (off by default). What is injected is one fixed instruction — a scheduled delivery never passes through this plugin, so a model that ignores it simply chats; nothing is injected when the host composes no Schedule.

**任务板三张面 / Three board surfaces** — `src/overview/` 的 `<toolName>_overview` 把插件自己的后台运行与板上的卡放在同一份只读视图里，两半分开分组、分开计数，绝不求和；板没挂、读不出、确实没卡三种情况各有措辞。`src/card-import/` 的 `<toolName>_run_cards` 读板快照，取 `todo` 卡转成任务（验收只从卡自身的 `freeze.next` 与 prompt 验收段解析），走与 `<toolName>` 相同的受理路径发起运行；接不走的卡逐张给理由，解析不出验收的进跳过名单而不是替它编一条。`src/card-export/` 的 `<toolName>_export_cards` 把报告里 blocked/failed 的任务投影成卡，卡 id 由 run id 与 task id 推导，重复导出记作「已有」；板没挂时退回草稿并说明没建卡。三个工具名由 `toolName` 派生，注册前检查长度与字符集，超限只记一条告警、不注册该工具、也不拦加载。
`<toolName>_overview` joins the plugin's own runs with the board's cards, each half grouped and counted on its own and never summed, with distinct wording for "no board", "board unreadable" and "board holds no card". `<toolName>_run_cards` takes `todo` cards, turns each into a task from the card's own text, and starts a run through the same admission path as `<toolName>`; cards left behind carry a reason and a card without parseable criteria is skipped, never given an invented one. `<toolName>_export_cards` projects blocked/failed tasks into cards with ids derived from run and task, treating a repeat export as already present and falling back to drafts when no board is mounted. All three names derive from `toolName`; an over-long name logs one warning and skips that tool instead of failing the load.

**跨运行写路径重叠 / Cross-run write overlap** — 配置键 `warnOnCrossRunWriteOverlap`（默认关）。开启后受理新运行时与仍未结束的运行比对声明的写路径，重叠就在运行视图与插件日志里写一行；不阻塞、不排队；没有声明写路径的运行不参与比对。
The `warnOnCrossRunWriteOverlap` key (off by default) compares a new run's declared write paths with runs still live and records one line when they overlap; nothing is blocked or queued, and a run that declared nothing takes part in neither side.

**验收证据级别 / Evidence tier per run** — 配置键 `verificationLevel`（默认 `evidence`，与今天的行为一字不变）。`structural` 允许验证者用「自己跑过、退出码 0 的一条命令」顶替某条标准缺的叙述：一条命令只顶一条标准，证据只来自验证者自己的 `commandsRun`，执行者的自述永远不算；两档都不关验证。
`verificationLevel` (default `evidence`, byte-identical to today) allows `structural`, where a criterion the verifier could not inspect may be backed by one distinct command it ran and that exited 0; one command backs one criterion, the source is never the worker's self-report, and neither tier switches verification off.

**守卫发现进报告 / Guardian findings in the report** — 报告新增可选字段 `guardian.findings`，逐条记子代理、信号、动作与原因；不进 `errors`、不改 `status`、不改默认渲染文本（字段不存在而不是空数组）。
An optional `guardian.findings` field names each liveness event with its signal, action and reason; it never enters `errors`, changes `status` or alters the default rendered text, and it is absent rather than an empty array on a clean run.

**取消来源留在产物里 / Every cancel keeps its source** — 启动窗口里被卸载的运行过去直接抛错、没有报告；现在和其他取消出口一样返回报告并写明 `report.stop.cause`（`unloaded` / `caller` / `deadline` / `engine`），审计尾巴有 `Stop cause:` 一行。`cancelled` 这个状态类别没动。
A run cancelled inside the startup window used to throw with no report; it now returns one and states `report.stop.cause`, with a `Stop cause:` line in the audit tail. The `cancelled` status class is unchanged.

**主动取消的运行不再自己回来 / A cancelled run is not resumed** — `resumeDecision` 现在读落盘的 `run.cause`：`cancelled`（调用方主动停止）回答「不重驱」并说明还剩几个任务；`unloaded`、`timeout` 这类环境事故照旧可重驱。旧存档没有该字段，行为与旧版一致。
`resumeDecision` reads the persisted `run.cause`: a caller cancellation answers "do not resume" and says how many tasks are left, while environment accidents stay resumable. Older archives without the field behave as before.

**交接证据指针按结构判定 / A handoff evidence pointer must lead somewhere** — 文件路径（可带行号或校验位）、命令、checkpoint 标识三者之一才算数；指不回去的（「我跑过了」「117 tests passed」）标注 `unverified evidence pointer:` 并原样保留——降级而不是整份交接作废；证据行缺失或为空仍然直接失败。
Only a file path, a command or a checkpoint id counts; anything that cannot lead back is prefixed `unverified evidence pointer:` and kept verbatim, a downgrade rather than a failed handoff. A missing or empty evidence line still fails outright.

**配置与角色：把做不到的说清 / Config and roles: what cannot work is said** — 角色里写 `roles.worker[0].squad` 或 `roles.worker: { squad: … }` 现在都被点名拒绝并给出可用路由键（宿主的 squad 没有插件可读的服务）；`roles.verifier` 与 `roles.worker` 落到同一条有效链时加载时告警「核验只是同一个模型同意自己」，只告警、不拒载。
Both spellings of a squad inside a role are now refused by name with the usable routing keys offered, because the host's squads expose no service a plugin can read. A verifier that resolves to the executor's own chain produces a load-time warning only — never a refusal.

**并发不再假设能超过共享子代理池 / Concurrency stops pretending to exceed the shared pool** — 每次运行拼请求前读一次宿主的池子上限（`src/team-engine.ts` 的 `subagentPoolCapacity`，经注入引擎上下文读 `capacityOf`），脚本取两者较小值；池子满了是拒绝而不是排队。
Each run reads the host pool's ceiling before composing its request (`subagentPoolCapacity` in `src/team-engine.ts`) and the script takes the smaller of the two; a full pool refuses rather than queues.

**块状态与账本 / Block status and ledger** — `vetoed` 退休：写入只接受 `open` / `accepted`，写入 `vetoed` 会被拒并说明；旧行仍读得进、计在 `progress.legacy`。`docs/ARCHITECTURE.md` 写全账本目录的四个 jsonl（`blocks.jsonl`、`verdicts.jsonl`、`heartbeats.jsonl`、`heartbeats-listen.jsonl`）并说明归属，另加测试钉住「恰好四个」。
`vetoed` is retired from the write path (only `open` and `accepted` are accepted, a `vetoed` line is refused with a message) while old lines still parse and count under `progress.legacy`. `docs/ARCHITECTURE.md` now names all four jsonl files in the ledger directory and a test pins the count.

**删除无调用方的恢复树 / The callerless resume tree is gone** — `src/resume/`（validator、restore policy、truncation、continuation、bridge）在生产路径上没有任何 import，只有四个测试和一个夹具用它；二者一起删除。真正在用的恢复是 `findResumableCheckpoint → resumeDecision → resumeCarryover`（`src/checkpoint/wiring.ts`）。
`src/resume/` has no production importer — only four tests and one fixture — and goes away with them. The live path is `findResumableCheckpoint → resumeDecision → resumeCarryover`.

文档同步 / Docs kept in step：`docs/ARCHITECTURE.md`（+767 行）、`docs/COMPARISON-AGENT-TEAMS.md`、`docs/LOCAL-TESTING.md`、`docs/BRAND-RENAME-AUDIT.md`、两语 README 与 `CHANGELOG.md`。

## 3. 新增模块 / New modules

| 模块 Module | 源码 Source | 产物 Artifacts | 对外面 Surface |
| --- | --- | --- | --- |
| 总览 overview | `src/overview/{index,gather}.ts` | `lib/overview/` 8 个文件 | `<toolName>_overview` |
| 接卡 card-import | `src/card-import/{index,plan,select}.ts` | `lib/card-import/` 12 个文件 | `<toolName>_run_cards` |
| 导卡 card-export | `src/card-export/{index,cards,board}.ts` | `lib/card-export/` 12 个文件 | `<toolName>_export_cards` |
| 定时验证 schedule-verified | `src/schedule-verified.ts` | `lib/schedule-verified.{js,d.ts,js.map,d.ts.map}` | 配置键 `scheduleVerifiedWork` |

新增测试 11 个 / Eleven new tests：`test/{card-export,card-import,overview,run-settled,schedule-verified,verification-level,cross-run-write-overlap,handoff-evidence,report-cancel-source,pool-capacity,route-independence}.spec.ts`。

## 4. 怎么验证 / How to verify

```bash
# 1. 取两份树 / export both trees
layerfs project export work/dsh-plan /tmp/int  --branch integration --caller <you>
layerfs project export work/dsh-plan /tmp/base --branch main        --caller <you>

# 2. 重新生成补丁 / regenerate the patch
mkdir -p /tmp/dw && cp -a /tmp/base /tmp/dw/main && cp -a /tmp/int /tmp/dw/int
git -C /tmp/dw diff --no-index --binary main int > /tmp/integration.patch || true

# 3. 只检查能不能落，不写盘 / check only, nothing is written
git apply --check -p2 /tmp/integration.patch

# 4. 落进一份克隆，证明 lib 与源码同步 / land it in a clone and prove lib is in sync
git apply -p2 /tmp/integration.patch
npm ci
npm run typecheck
npm run build
git status --short lib     # 必须为空 / must be empty
npm run verify:lib
```

补丁头是 `1/main/… 2/int/…`，所以是 `-p2`；`-p1` 会找不到文件。
The patch headers read `1/main/… 2/int/…`, so `-p2` is required; `-p1` matches nothing.

## 5. 已经做过的检查 / Checks already run（LOCAL_CHECKED）

- 补丁对 `main` 导出的干净树：`git apply --check -p2` 退出码 **0**（基线在一次性仓库 `/tmp/applytest` 里建）。
- `deliver` 相对 `main` 的完整补丁（226 个文件、2,119,647 字节）：干净树与主机仓库两边 `git apply --check -p2` 都是退出码 **0**。
- 主机仓库 `/run/media/fish/data/projects_mine/dsh-grok-workflow`：`git status --short` 只有未跟踪的 `plan.md`；`git apply --check -p2` 退出码 **0**，跑完 `git status --short` 仍是那一行（没有落盘、没有 `git add`）。该仓库 `HEAD = 9c9ae59`，工作树与 `main` 导出树逐字节一致（`diff -rq --exclude=.git` 只列出本机忽略目录 `.rsi`、`docs/knowledge`、`node_modules`、`.tmp` 等）。

### 5.1 夹带 / Contraband

| 项 Item | 结论 Verdict | 依据 Evidence |
| --- | --- | --- |
| `.rsi/` | 无 none | 补丁与两份导出都没有该路径 |
| `docs/knowledge/` | 无 none | 同上 |
| `plan.md` | 无 none | 补丁不碰它；主机仓库那个未跟踪文件仍在原地 |
| `node_modules/` | 无 none | 未出现在导出树或补丁 |
| 日志 `*.log` | 无 none | — |
| `*.tgz` | 无 none | — |
| 临时文件（`.tmp/`、`.bak`、`.orig`、`*~`、`.DS_Store`） | 无 none | — |
| 可执行位 / executable bits | 无 none | 新增 56 个全是 `100644`，删除 35 个全是 `100644`，无 `100755` |
| 二进制文件 / binary hunks | 无 none | 补丁里没有 `Binary files` 段 |
| 密钥 secrets | 0 命中 | 只扫新增行：`sk-…`、`ghp_/gho_/ghu_/ghs_/ghr_/github_pat_`、`AKIA…`、`xox[baprs]-…`、`AIza…`、`-----BEGIN … PRIVATE KEY`、JWT `eyJ…`、≥32 位十六进制串、`password\|secret\|api_key\|access_token = "…"` 全部 0 |
| 绝对路径与邮箱 | 0 命中 | `/home/<user>/`、`/run/media/`、邮箱地址 全部 0 |

### 5.2 `lib` 与源码 / `lib` against `src`

- 94 个 `src/**/*.ts` 全部有对应的 `lib/**/*.js` 与 `lib/**/*.d.ts`，缺 0。
- 新增模块的产物确实在：`lib/card-export/`（12 个文件）、`lib/card-import/`（12）、`lib/overview/`（8）、`lib/schedule-verified.{js,d.ts,js.map,d.ts.map}`（4）。
- 9 个新增 `src` 模块里每一个 `export` 出来的符号名，都能在对应 `.d.ts` 里找到（0 缺失）。
- 抽样本轮新增源码字符串 60 条，58 条在 `lib/**/*.js` 中逐字命中；另 2 条是带插值的片段（`'s Cordis service, not this package`、`'s own cap is applied by the run`），提取时被引号截断，不是真缺失。
- 新行为在产物里：`scheduleVerifiedWork` / `warnOnCrossRunWriteOverlap` / `verificationLevel` 在 `lib/config.js` 与 `lib/script-parts/*`，`plugin:dsh-workflow/run-settled`、`unverified evidence pointer`、`subagentPoolCapacity`、`Stop cause`、`vetoed` 各自在对应产物文件中命中。
- 10 个文件改了源码而 `lib/*.d.ts` 没变（`src/index.ts`、`src/run.ts`、`src/report.ts`、`src/report-audit.ts`、`src/block/tools.ts`、`src/settings.ts`、`src/script-parts/{params,prompts,schemas}.ts`、`src/types.ts`）。逐个看：前 9 个的增删行里没有一行改到 `export` 声明，公共类型面没变；`src/types.ts` 反过来只变了 `.d.ts`，而 `lib/types.js` 是 `export {};`（44 字节）本来就不变。**这是结构上讲得通，不等于字节相等——字节相等要靠第 4 步的 `npm run build` 与 `verify:lib`。**

## 6. 已知限制 / Known limitations（NOT_RUN）

- 没跑 `npm run build`、`npm run verify:lib`、`npm run typecheck`、`vitest`：本轮任务明确禁止在主机上跑这些，按仓库政策由 GitHub Actions 负责（`.github/workflows/ci.yml`，Node 22/24 矩阵）。
- 因此 **「`lib` 等于重新构建的产物」这件事没有在本地被证明**，只证明了结构一致与关键字符串存在；落地时 `git status --short lib` 为空是硬门槛，不空就说明分支带的 `lib` 是旧的。
- 没有做活体 DSH 集成测试（真模型跑一轮），也没跑 `scripts/e2e-headless-in-turn.sh`。
- 补丁是两棵导出树的比对，不是 git 历史：没有 rename 检测，`src/resume/*` 是 6 个整文件删除，`git log --follow` 接不上这段历史。
- `git apply --check` 是在主机 `HEAD = 9c9ae59` 的工作树上跑的；主机 `main` 一旦前进，这条检查要重跑。
- `docs/ARCHITECTURE.md`（+767 行）只做了「文件能读、路径对」的程度，没有逐段核对其中的技术描述与代码是否逐字相符。

## 7. 落地步骤 / Landing steps

1. 主机仓库开分支：`git -C <repo> switch -c release/<version> main`
2. `git apply -p2 /tmp/integration.patch`（先 `--check` 再真落；不要 `--index`）
3. `npm ci && npm run typecheck && npm run build`
4. `git status --short lib` 必须为空；不空说明 `lib` 与源码不同步，把重建结果一起提交（不要手改 `lib/`）
5. `npm run verify:lib`
6. 可选，本地只跑本轮相关的：`npx vitest run test/card-export.spec.ts test/card-import.spec.ts test/overview.spec.ts test/run-settled.spec.ts test/schedule-verified.spec.ts test/verification-level.spec.ts test/cross-run-write-overlap.spec.ts test/handoff-evidence.spec.ts test/report-cancel-source.spec.ts test/pool-capacity.spec.ts test/route-independence.spec.ts`
7. 提交时按文件名挑，别把未跟踪的 `plan.md` 带进去
8. 推分支、开 PR，等 CI 全绿再合；合并前不要动 `CHANGELOG.md` 的版本段
