# DSH Workflow

<p align="center"><img src="docs/images/banner.svg" alt="DSH Workflow：规划、执行、核验和汇报" width="100%"></p>
<p align="center"><strong>给 DSH 增加一套可拆分、可并行、可检查的任务工作流。</strong><br>让模型把复杂目标拆成任务，分波执行，逐项核验，再如实汇报。</p>
<p align="center"><a href="README.md">English</a> · <a href="https://github.com/free6589/dsh-workflow/releases/latest">发布版本</a> · <a href="docs/LOCAL-TESTING.md">安装与排错</a></p>
<p align="center"><a href="https://github.com/free6589/dsh-workflow/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/free6589/dsh-workflow/actions/workflows/ci.yml/badge.svg?branch=main"></a> <img alt="Node.js 24.22.3+" src="https://img.shields.io/badge/Node.js-24.22.3%2B-339933?logo=node.js&logoColor=white"> <img alt="DSH 0.4.0-rc.1" src="https://img.shields.io/badge/DSH-0.4.0--rc.1-536DFE"> <a href="https://github.com/free6589/dsh-workflow/releases/latest"><img alt="最新发布版" src="https://img.shields.io/github/v/release/free6589/dsh-workflow"></a> <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/License-MIT-blue.svg"></a></p>

## 它是什么？

**DSH Workflow 是一个给 DSH 增加多步骤任务处理能力的插件。** 当你提出一件需要多个步骤才能完成的事情时，模型可以调用 `dsh_workflow`，把目标拆成任务、执行任务、检查结果，最后返回一份带证据的汇总。

DSH 本身提供 Agent 运行环境、工具和子代理服务。插件自带一个进程内工作流引擎：它运行生成的 JavaScript 编排脚本，并通过 DSH 的子代理激活接口启动每个子代理。插件在此基础上补上任务拆分、依赖波次、阶段检查、有限重试和结果汇报。你不用写工作流脚本，插件也不会替换 DSH。

**普通消息不会被插件拦截或改写。** 你输入的内容会原样交给模型，由模型决定是否调用 `dsh_workflow`。简单问答不需要走这套流程。

## 它能帮你做什么？

<p align="center"><img src="docs/images/features-overview.zh-CN.svg" alt="核心功能" width="100%"></p>

| 能力 | 用普通话解释 |
|---|---|
| 拆分复杂目标 | 把大任务拆成有验收标准的小任务。 |
| 按依赖排顺序 | 后面的任务要等上游通过检查后才启动。 |
| 并行执行 | 同一波里互不冲突的任务可以同时执行。 |
| 分阶段检查 | 先完成这一波的全部执行，再完成全部验证，最后才做可选复核。 |
| 独立验收 | 由另一个验证 Agent 对照标准和证据检查结果。 |
| 有限重试 | 失败任务可以返工，但不会无限循环。 |
| 如实汇报 | 最终标记为 `completed`、`partial` 或 `failed`，并列出证据和未完成事项。 |

## 工作流程

<p align="center"><img src="docs/images/workflow-overview.zh-CN.svg" alt="任务波次和阶段屏障流程图" width="100%"></p>

一个计划可以拆成多个依赖波次。后面的任务必须等上游任务通过验证后才能启动。如果上游没有通过，依赖它的任务会被标记为阻塞，不会拿着缺失的结果继续做。

每个波次内部有明确的阶段顺序：

1. **执行：** 这一波里的所有执行任务先结束。
2. **检查：** 独立验证者逐项对照验收标准和证据。
3. **复核：** 如果配置了监督角色，再统一复核。监督角色可以判定某次尝试不通过，但不能把验证失败改成通过。

一个波次全部结束后，才会进入下一波。失败任务可以进入有限的下一轮尝试。运行过程中收到的新要求，可以在波次边界并入尚未开始的任务；已经完成的工作会保留。

默认并发数为 10，最多可配置为 100。任务声明的写入路径如果互相重叠，执行阶段会串行处理。这是调度保护，不是文件系统隔离：所有子代理仍共享 DSH 会话的工作目录。

## 历史截图归档

2026-11-26 拍摄的真实 DSH 截图已保留在 docs/images/archive/，其中显示的是旧工具名称，不能代表当前 DSH Workflow 界面。只有在新版本上真实运行并重新截图后，才会作为当前界面示例展示。

## 安装

**安装要求：** Node.js `^24.22.3` 或 `>=26.13.1`；DSH `^0.4.0-rc.1`；profile 中有 `subagents` 服务和子代理提供方（默认 `spawn`；标准 base / headless 套件已包含）。

先检查版本：

~~~sh
node --version
dsh --version
~~~

还没有专门的 profile，可以先创建：

~~~sh
dsh --profile dsh-workflow-dev --from-default-profile headless --dump-config
~~~

安装插件——`main` 跟随最新代码，标签固定当前发布版本：

~~~sh
# 跟随最新代码
dsh plugin --profile dsh-workflow-dev add github:free6589/dsh-workflow#main
# 固定到当前发布版本
dsh plugin --profile dsh-workflow-dev add github:free6589/dsh-workflow#v2.0.0
~~~

启动或重启该 profile：

~~~sh
dsh --profile dsh-workflow-dev
~~~

安装后不要再次执行创建 profile 的命令，否则可能覆盖配置并移除插件行。

检查 bundle 配置：

~~~sh
dsh --profile dsh-workflow-dev --dump-config | grep -A4 'dsh-workflow'
~~~

应能看到 `id: dsh-workflow` 和 `name: DSH Workflow`。profile 还需成功组合 `subagents` 服务；进入真实会话后，确认模型可用工具列表中出现 `dsh_workflow`。

### DSH Web 用户

DSH Web profile 不需要额外配置。旧版 DSH 自带一个默认禁用的 `workflow-ptc` 提供方行，只有启用它才会有工作流引擎；DSH 0.4 已移除这个提供方，本插件也不再依赖它。如果你以前启用过该行，可以从 `<profile>/cordis.patch.yml` 中删掉。完整步骤见[本地测试文档](docs/LOCAL-TESTING.md)。

## 第一次使用

启动 DSH 后，直接提出一个多步骤任务。例如：

> 检查这个仓库，找出三个互相独立的问题，说明每个问题的影响，逐项对照当前文件验证，并给出证据以及仍然无法确认的部分。不要修改文件。

模型会自行判断是否需要调用 `dsh_workflow`。结果会在同一轮对话里返回。不需要创建工作流文件，也不用执行专门的 shell 命令。

## 可选命令

分块接单功能与主工作流工具是两回事：

| 命令 | 作用 |
|---|---|
| `/workflow on` | 允许当前会话使用分块接单工具。 |
| `/workflow off` | 关闭当前会话的分块接单。 |
| `/workflow status` | 查看上一次运行状态、停止原因、Guardian 发现、恢复点信息和未完成任务。 |

**使用主工作流工具 `dsh_workflow` 不需要先执行 `/workflow on`。**

### 相关的几个工具

主工具旁边还有几个以读为主的工具。它们各自的名字能在宿主的工具名长度限制内才会注册，且都不会改变一次运行的判决：

| 工具 | 作用 |
|---|---|
| `<toolName>_status` | 读一次后台运行：状态、报告、任务。可选的 `wait_ms` 用有界等待代替反复轮询。 |
| `<toolName>_overview` | 一个只读视图：插件自己的运行和任务板上等待的卡片，两半分开计数、绝不相加。不启动、不修改任何东西。 |
| `<toolName>_export_cards` | 把一次已经结束的运行的未完成工作落成任务卡——阻塞的在前、失败的在后。重复导出同一次运行会命中任务板自己的去重，不会建出第二张卡。 |
| `<toolName>_run_cards` | 反过来：把任务板上 `todo` 的卡接回来跑成一次带验证的工作流。读不出验收标准的卡会留在板上并写明原因，不会替它编一条。 |

`<toolName>` 就是配置里的 `toolName`，不改的话是 `dsh_workflow`。另有两处更窄的限制：`_run_cards` 一次接的卡不会超过配置的 `maxTasks`；`_export_cards` 默认最多导出八张，调用方顶多要到十六张。

## 架构示意图

<p align="center"><img src="docs/images/architecture-overview.zh-CN.svg" alt="DSH、插件、工作流 Agent、Guardian 和结果报告之间的关系" width="100%"></p>

插件把 `dsh_workflow` 注册到 DSH，在自带的进程内引擎里运行生成的 JavaScript 编排脚本，再通过 DSH 的子代理激活接口启动子代理。脚本要求子代理返回结构化结果时，JSON Schema 会写进子代理的提示词，子代理用 JSON 文本作答；引擎解析并校验这段文本，不合格就记为一次失败尝试。结果返回前会检查报告结构，并对疑似敏感值做脱敏处理。

## 基础配置

多数用户可以先使用默认设置。需要调整任务数、并发数和运行时限时，可以在 profile 的 `cordis.patch.yml` 中加入：

```yaml
- id: dsh-workflow
  config:
    maxConcurrency: 10
    maxTasks: 10
    timeoutMs: 0
```

`timeoutMs: 0` 表示整次工作流不设运行时限。设为大于 0 的数字时，单位是毫秒。

<details>
<summary><strong>高级配置参考（全部二十四个有效配置项）</strong></summary>

配置写在 `dsh-workflow` bundle 行下。本插件实际接受的配置键正好二十四个。未知或拼错的键会被拒绝并给出建议。已经移除的旧键会被忽略，载入日志和设置页会点名提醒。

| 配置键 | 默认值 | 限制 | 用途 |
|---|---|---|---|
| `toolName` | 见下文 | 当前配置面 | 插件实际接受的设置项。 |
| `workflowDefault` | `off` | `on` / `off` | `/workflow` 前的默认工作流模式。 |
| `taskTitleLanguage` | `follow` | `follow` / `input` / `zh` / `en` | 仅决定规划器自动生成的任务名称使用哪种语言。 |
| `roles` | 见下文 | 当前配置面 | 插件实际接受的设置项。 |
| `guardianModel` | 见下文 | 当前配置面 | 插件实际接受的设置项。 |
| `synthesis` | 见下文 | 当前配置面 | 插件实际接受的设置项。 |
| `maxConcurrency` | 见下文 | 当前配置面 | 插件实际接受的设置项。 |
| `maxTasks` | 见下文 | 当前配置面 | 插件实际接受的设置项。 |
| `timeoutMs` | `0`（不限时） | 非负整数 | 整次运行的毫秒级时限。 |
| `childTimeoutMs` | 见下文 | 当前配置面 | 插件实际接受的设置项。 |
| `replan` | 见下文 | 当前配置面 | 插件实际接受的设置项。 |
| `warnOnCrossRunWriteOverlap` | `false` | `true` / `false` | 新运行的声明写入路径与仍在跑的运行重叠时，在运行视图与日志里点名告警；不阻塞、不排队。 |
| `switchOnRateLimit` | 见下文 | 当前配置面 | 插件实际接受的设置项。 |
| `verificationLevel` | `evidence` | `evidence` / `structural` | 验收标准要多硬的证据；`structural` 允许用验证者自己跑过、退出码 0 的一条命令顶替它无法检视的那条叙述。两档都不会关掉验证。 |
| `loopEnabled` | 见下文 | 当前配置面 | 插件实际接受的设置项。 |
| `loopMaxRounds` | 见下文 | 当前配置面 | 插件实际接受的设置项。 |
| `loopFailStreak` | 见下文 | 当前配置面 | 插件实际接受的设置项。 |
| `loopIntervalMin` | 见下文 | 当前配置面 | 插件实际接受的设置项。 |
| `iterateIntervalMin` | 见下文 | 当前配置面 | 插件实际接受的设置项。 |
| `iterateTemplate` | 见下文 | 当前配置面 | 插件实际接受的设置项。 |
| `blockIntake` | 见下文 | 当前配置面 | 插件实际接受的设置项。 |
| `forceTeamRouting` | 见下文 | 当前配置面 | 插件实际接受的设置项。 |
| `scheduleVerifiedWork` | `false` | `true` / `false` | 定时触发的一轮会在提示词尾部追加一段固定指令，要求把它要做的事当成带验证的工作流来跑，并按条给出证据。没有任何东西强制执行：模型无视它就照常作答。 |
| `configVersion` | 见下文 | 当前配置面 | 插件实际接受的设置项。 |

详细默认值：`toolName` = `dsh_workflow`；`workflowDefault` = `off`；`taskTitleLanguage` = `follow`；`roles` = 空链；`guardianModel` = 空；`synthesis` = `layered`；`maxConcurrency` = 10（硬上限 100）；`maxTasks` = 10（硬上限 100）；`timeoutMs` = 0（不限时）；`childTimeoutMs` = 7200000（120 分钟）；`replan` = true；`warnOnCrossRunWriteOverlap` = false；`switchOnRateLimit` = true；`verificationLevel` = evidence；`loopEnabled` = false；`loopMaxRounds` = 10；`loopFailStreak` = 3；`loopIntervalMin` = 0；`iterateIntervalMin` = 0；`iterateTemplate` = 内置模板；`blockIntake` = true；`forceTeamRouting` = true；`scheduleVerifiedWork` = false；`configVersion` = 2。

`taskTitleLanguage` 有四种模式：`follow` 跟随当前 WebUI 语言，`input` 根据本次用户输入中的中英文占比判断，`zh` 固定中文，`en` 固定英文。它只影响规划器生成的任务标题，不翻译调用者自己提供的任务标题，也不改变执行语言。

角色路由使用 `{ provider, model }`，还可以可选设置 `maxInFlight`（1–64）限制同一路由同时处理的调用数。每个角色最多可设置 50 条有序备用路由。

### 固定上限（不是配置项）

| 上限 | 默认值 | 硬上限 |
|---|---:|---:|
| 并行任务数 | 10 | 100 |
| 每个任务的重试次数 | 1 | 3 |
| 每次运行的任务数 | 10 | 100 |
| 每会话活动工作流数 | 2 | 2 |
| 每进程活动工作流数 | 8 | 8 |
| 每角色链路由数 | 0（继承） | 50 |
| 每次运行的报告台账条数 | 256 | 256 |

其它固定内部值包括 `maxRetries=1`、`maxActiveRuns=2`（每会话）、`maxActiveRunsTotal=8`（每进程）、`historyTurns=20`、`historyChars=20000` 和 `recordLimit=256`。这些值不能通过用户配置修改。

### 已移除的旧配置键

旧 profile 中可能还留着下面这些配置。插件会忽略它们，并在载入日志和设置页中指出具体名称：

`enforceGate`、`gateRequired`、`gateScope`、`gatePreset`、`answerStrategy`、`triageAsk`、`triageModel`、`triageClassifier`、`triageFollowupAsFast`、`instantReceipt`、`humanSummary`、`showDiagnostics`、`historyTurns`、`historyChars`、`maxQueuedMessages`、`maxRetries`、`maxActiveRuns`、`maxActiveRunsTotal`、`subagentProvider`、`switchOn`、`recordRuns`、`recordLimit`、`showProgress`、`mode`、`grokDefault`、`legacyGate`

</details>

## 常见问题

| 遇到的情况 | 检查方法 |
|---|---|
| 找不到 `dsh_workflow` 工具 | 重启正确的 profile，确认 bundle 行存在，并检查 DSH 是否成功组合 `subagents` 服务且已注册提供方。 |
| 运行启动子代理失败 | 确认 profile 注册了子代理提供方，比如 `spawn`（`@deepseek-ai/dsh-subagent-spawn-in-process`）；报错会写 `no subagent provider registered`。 |
| 模型调用或某条路由失败 | 检查 provider ID 和模型 ID 是否存在，并查看报告中的失败类别与路由记录。 |
| 任务没有通过验证 | 查看失败的验收标准和证据。未验证的任务不会被当成完成，最终状态会是 `partial` 或 `failed`。 |
| 任务看起来卡住 | 检查 `timeoutMs` 和 `childTimeoutMs`。Guardian 必要时最多发送一次恢复提示；不会打断子代理正在运行的轮次，也不会取消整个工作流。 |
| 多个任务修改了相同文件 | 声明 `writesPaths`，重叠路径就会在执行阶段串行；写入密集时可把 `maxConcurrency` 设为 `1`。这不是沙箱。 |
| 配置被拒绝 | 检查键名和嵌套层级。未知键会被拒绝；上面列出的旧键会被忽略并提醒。 |

## 项目目录

| 路径 | 用途 |
|---|---|
| `src/index.ts` | 插件入口和服务注册。 |
| `src/workflow-engine.ts` | 进程内工作流引擎：在 `node:vm` 上下文里跑编排脚本，经 DSH 子代理启动子代理。 |
| `src/team-engine.ts` | 把引擎接到 DSH 子代理上；宿主提供旧式 `workflowEngine` 服务时优先用它。 |
| `src/script-parts/` | 工作流规划、波次、路由、提示词和汇总。 |
| `src/run.ts` | 运行生命周期、结果交付和资源清理。 |
| `src/report.ts` | 报告校验和最终状态。 |
| `src/guardian.ts` | 不打断任务的子代理进度监测。 |
| `src/block/` | 可选分块接单工具和审批流程。 |
| `src/client/` | DSH Web 进度面板和设置页。 |
| `test/` | 单元、契约、回归和集成测试。 |
| `docs/` | 架构、安装、验收和发布文档。 |

`.rsi/`（本地迭代记录）与 `docs/knowledge/`（本地设计与证据笔记）是不进 Git 的开发记忆：
它们留在本机，克隆、安装、构建和测试这个仓库都不需要它们。

## 进一步了解

- [安装与 profile 检查](docs/LOCAL-TESTING.md)
- [架构说明](docs/ARCHITECTURE.md)
- [验收清单](docs/ACCEPTANCE.md)
- [与自带团队协作的对比](docs/COMPARISON-AGENT-TEAMS.md)
- [更新日志](CHANGELOG.md)
- [提交问题](https://github.com/free6589/dsh-workflow/issues)

<details>
<summary><strong>版本信息与已发布标签</strong></summary>

最新 DSH Workflow 版本的 package.json 已声明版本 `2.0.0`，`v1.2.4` GitHub Release 让没跑工作流会话的值班表显示真任务标题。已有的 [`v0.13.73` Release](https://github.com/free6589/dsh-workflow/releases/tag/v0.13.73) 发布于本次改名前，上传的安装包仍叫 `dsh-grok-workflow-0.13.73.tgz`。不要用这个标签安装 DSH Workflow。想跟最新代码，用 `dsh plugin --profile dsh-workflow-dev add github:free6589/dsh-workflow#main` 从 `main` 安装；需要固定版本时使用已发布的 `v2.0.0` 标签。

历史发布版本（当时使用旧包名）：`v0.1.0`、`v0.2.0`、`v0.2.1`、`v0.2.2`、`v0.2.3`、`v0.2.4`、`v0.2.5`、`v0.2.6`、`v0.2.7`、`v0.3.0`、`v0.4.0`、`v0.5.0`、`v0.5.1`、`v0.6.0`、`v0.7.0`、`v0.8.0`、`v0.9.0`、`v0.9.1`、`v0.9.2`、`v0.9.3`、`v0.9.4`、`v0.10.0`、`v0.10.1`、`v0.10.2`、`v0.11.0`、`v0.11.1`、`v0.11.2`、`v0.11.3`、`v0.11.4`、`v0.11.5`、`v0.11.6`、`v0.11.7`、`v0.11.8`、`v0.11.9`、`v0.11.10`、`v0.11.11`、`v0.11.12`、`v0.11.13`、`v0.11.14`、`v0.11.15`、`v0.11.16`、`v0.11.17`、`v0.11.18`、`v0.11.19`、`v0.11.20`、`v0.11.21`、`v0.12.0`、`v0.12.1`、`v0.12.2`、`v0.12.3`、`v0.12.4`、`v0.12.5`、`v0.12.6`、`v0.12.7`、`v0.12.8`、`v0.12.9`、`v0.12.10`、`v0.12.11`、`v0.12.12`、`v0.12.13`、`v0.12.14`、`v0.12.15`、`v0.12.16`、`v0.12.18`、`v0.12.19`、`v0.13.0`、`v0.13.1`、`v0.13.2`、`v0.13.3`、`v0.13.4`、`v0.13.5`、`v0.13.6`、`v0.13.7`、`v0.13.8`、`v0.13.9`、`v0.13.10`、`v0.13.11`、`v0.13.12`、`v0.13.13`、`v0.13.14`、`v0.13.15`、`v0.13.16`、`v0.13.17`、`v0.13.18`、`v0.13.19`、`v0.13.20`、`v0.13.21`、`v0.13.22`、`v0.13.23`、`v0.13.24`、`v0.13.25`、`v0.13.26`、`v0.13.28`、`v0.13.29`、`v0.13.30`、`v0.13.31`、`v0.13.32`、`v0.13.33`、`v0.13.34`、`v0.13.35`、`v0.13.36`、`v0.13.37`、`v0.13.38`、`v0.13.39`、`v0.13.40`、`v0.13.41`、`v0.13.42`、`v0.13.43`、`v0.13.44`、`v0.13.45`、`v0.13.46`、`v0.13.47`、`v0.13.48`、`v0.13.49`、`v0.13.50`、`v0.13.51`、`v0.13.52`、`v0.13.53`、`v0.13.54`、`v0.13.55`、`v0.13.56`、`v0.13.57`、`v0.13.58`、`v0.13.59`、`v0.13.60`、`v0.13.61`、`v0.13.63`、`v0.13.68`、`v0.13.69`、`v0.13.70`、`v0.13.72`、`v0.13.73`。未固定版本的命令跟随 `main`。GitHub 上的 `v0.2.0-rc.1` 不是正式发布版本，因为它早于发布流程，包内仍声明 `0.1.0`。`v0.13.27` 因测试门禁失败而没有发布，同一改动随 `v0.13.28` 发布。`v0.11.14` 因提交中的 `lib/` 与 `src/` 构建不一致而没有发布；需要回到这段历史时使用 `v0.11.15`。

</details>

## 安全与兼容性

- 包声明的兼容范围是 `engines.dsh: "^0.4.0-rc.1"` 和 `engines.node: "^24.22.3 || >=26.13.1"`。
- 插件复用 DSH 的工具策略和子代理运行时。编排脚本在插件自带的进程内 `node:vm` 上下文里运行，不在 DSH 沙箱里。插件不绕过 DSH 审批，也不会自动获得额外权限。
- 子代理继承父会话可用的工具和权限。验证者是独立检查，不是形式证明，也不是只读沙箱。
- 凭据脱敏属于尽力而为。不要把密钥写进任务目标、提示词或日志。
- 项目使用 MIT 许可证，见 [LICENSE](LICENSE)。

脱敏规则覆盖 PRIVATE KEY 和 PGP 私钥块、JWT、Bearer 和 Basic 授权头、Cookie 与 Set-Cookie、AWS X-Amz-Signature、Google X-Goog-Signature、URL userinfo，以及 base64 编码的密钥材料。脱敏是尽力而为，不保证识别所有密钥格式。
