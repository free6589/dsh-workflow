# Changelog / 更新日志

Notable user-facing changes are recorded here in English and Simplified Chinese.
用户可见的功能和修复会在这里以英文和简体中文记录。

## [Unreleased]

Nothing yet / 暂无

## [2.0.1] - 2027-01-02

### Changed / 变更

- **后台运行号带上任务名 / Background run ids carry the task name** — 运行号从 `wfg-<n>` 改成 `workflow_<slug>_<seq>`。`slug` 优先取主工具新加的可选入参 `name`（例如 `fix_login`）；没给时从 `objective` 里提取英文词条，最多前 5 个词，用下划线连接，最长 40 字符；`objective` 里没有英文词条时退回 `workflow_<seq>`。同名任务靠末尾序号区分，序号仍按插件实例递增。 / Run ids change from `wfg-<n>` to `workflow_<slug>_<seq>`. The slug comes from the tool's new optional `name` parameter (for example `fix_login`); without it, English words are taken from `objective`, at most the first five, joined with underscores and cut at 40 characters, and an objective with no ASCII word falls back to `workflow_<seq>`. The trailing sequence keeps two runs of the same slug apart and still counts per plugin instance.

## [2.0.0] - 2026-12-27

### Changed / 变更

- **仅支持 DSH 0.4.0-rc.1 / DSH 0.4.0-rc.1 only** — 插件现在要求 DSH `^0.4.0-rc.1`；DSH 0.2 和 0.3 不再支持。 / The plugin now requires DSH `^0.4.0-rc.1`; DSH 0.2 and 0.3 are no longer supported.
- **新的 Node 范围 / New Node range** — 要求 Node `^24.22.3 || >=26.13.1`。 / The plugin now requires Node `^24.22.3 || >=26.13.1`.
- **自带进程内 workflow 引擎 / In-process workflow engine** — 插件改用自带的 `node:vm` workflow 引擎，不再使用 DSH 的 workflow 引擎；编排脚本由插件自己运行，子代理通过 DSH 0.4 的 subagent activation（`delivery: 'caller'`）启动。 / The plugin now uses its own in-process `node:vm` workflow engine instead of the DSH workflow engine; the plugin runs the orchestration script and starts child agents through DSH 0.4 subagent activation with `delivery: 'caller'`.
- **结构化结果改为 JSON 文本契约 / Structured results use a JSON text contract** — 子代理的结构化结果通过 JSON 文本传递。 / Child agents now return structured results as JSON text.
- **保留 workflow 事件与失败分类 / Workflow events and failure classification preserved** — `workflow/*` 事件和 `CHILD_DEATH` 失败分类保持不变。 / `workflow/*` events and the `CHILD_DEATH` failure classification are preserved.
- **CI 与文档同步 / CI and docs** — CI 使用 Node 24 和 Node 26，并加入 `check:comments`；README、架构文档、本地测试和对比文档已同步。 / CI now runs Node 24 and Node 26 and includes `check:comments`; the READMEs, architecture, local testing, and comparison docs are updated.

## [1.3.29] - 2026-12-15

### Changed / 变更

- **那一行的名字从「外部子代理」改成「子代理」 / That row is now called `子代理`, not `外部子代理`** — 它装的就是子代理，多出来的两个字只是让人多读一遍；英文同步改成 `Subagent`，家规那句提示跟着改（「{count} 个子代理绕开工作流干了活」）。旧会话里已经写下的记录不改写，仍显示当时的标签。 / It is a subagent; the extra word only made the line longer. English follows with `Subagent`, and the house-rule notice now reads "…subagent(s) did multi-step work without going through the workflow". Records already in old sessions are not rewritten and keep the label they were written with.
- **聊天里那张卡，现在写它到底在干什么 / The card in the chat now says what the work was** — 子代理自己的任务标题早就在记录里（`agent-title`），但聊天那张卡只认标签，于是卡头、阶段头、成员行三行是同一个词。现在成员行显示子代理自己的任务标题（例如 `查天气`），没有标题时回落到标签；与卡名相同的阶段头不再单独画一行。卡头保持标签——它说的是这张卡装了什么，而标题是事后才到的，追加记录改不了它。 / The child's own task title was already recorded (`agent-title`), but the chat card only read labels, so the header, the phase header and the member row carried the same word. The member row now carries the task title and falls back to the label when there is none, and a phase header that merely repeats the card title is no longer drawn. The card header keeps the label: it names what the block holds, and the title arrives after that record is written.

## [1.3.28] - 2026-12-14

### Fixed / 修复

- **只读的宿主从来没被发现 / A read-only Host was never noticed** — 页面查的是单个设置项上的「可写」标记，而宿主把它放在整个视图上，于是这个判断从来没生效：所有控件照旧能改，每次保存都被拒。现在按真正的位置判断，并且**把原因写出来**——过去这一页是死的，一句话都不给。 / The page tested `entry.writable`; the Host declares it on the view, so the test never fired and every save was refused. The page now reads it where it lives and says why it cannot be edited.
- **「没存上：有标红的地方，改完再点保存」说错了原因 / The refusal named a cause it cannot know** — 写入也可能因为「设置别处改过了」被拒，那时根本没有标红的地方。现在两种原因都说，并各自给出下一步。 / A refused write can also mean the document moved while the reader was editing; the sentence now names both.
- **超限提示让你保存，可页面根本存不了 / The overrun banner promised a save the page could not make** — 提示说「在这里保存上限值这条就没了」，但页面显示的是已经钳制过的合法值，没有可改的东西，保存按钮是灰的：一份存着超限数值的旧配置，在这一页永远修不好。现在只要「超限」是唯一的待办，那条合法的写入会作为待保存操作提供给读者。 / The draft already shows the clamped value, so there was nothing to change and Save stayed disabled. The write the banner describes is now offered when an overrun is the only reason left to save.

## [1.3.27] - 2026-12-14

### Fixed / 修复

- **图例说的标记，和图里画的不是一回事 / The legend named marks the figure does not draw** — 「小方块：执行、检查、复核」其实是横格，而且卡片只画它真走过的步子（调过一次的卡就只有一格）；「亮线：走过的线／暗线：没走的线」说的其实是点选后高亮：和点中那一步不相连的线才变暗，两步都走过的线也会暗；「暗点是还没跑到」只说对了一半——运行已经结束的，暗是因为记录没来，不会再来。三句连同卡片上那条横格的提示都改成图里真实的样子，两种语言同步。 / Three of the manual's five sentences described something else: the marks are bars (and a card draws only the legs it walked), the dim/lit pair is a click trace rather than a history, and "not run yet" is only half of what a dark mark means.

## [1.3.26] - 2026-12-14

### Fixed / 修复

- **进度图说「还剩约 0 秒」，而活还在干 / "About 0s left" above work still running** — 估时按 5 秒一档取整，半数不到 2.5 秒的快任务就被抹平成 0，页面上于是写着还剩 0 秒。现在算出来不足 1 档就干脆不显示估时——这正是它自己文档里写的规则。 / The estimate rounds in 5s steps, so anything under 2.5s per level landed on 0 and the page promised zero seconds left.
- **已经结束的运行里，还有格子写着「运行中」/ A call still drawn as working inside a stopped run** — 结束记录没带结果的调用，在一个已经停下的运行里继续画成「运行中」。现在读作「受阻」，和这一页其它地方用词一致。 / A row whose outcome was never reported kept spinning in a run that had ended.
- **被取消的运行，把没做完的卡片说成「受阻」/ A cancelled run called its unfinished card blocked** — 那是取消，不是被卡住。任务卡、它的小进度条和计划框现在都跟着运行自己的说法走；聊天里那张流程图同步改了，两边不会再打架。 / A cancelled run's unfinished card read `blocked`; it now takes the run's own word, in the tab and in the chat flow alike.

## [1.3.25] - 2026-12-14

### Fixed / 修复

- **聊天里那块运行记录，结束后仍在说「运行中」/ The chat run block described finished work as still running** — 一个根因，两种表现：结束记录里没写原因时，跑完的运行仍显示「运行中」；没等到自己结束记录的成员，也会在已经结束的运行里显示「运行中」。现在运行是否结束单独记录，结束但没写原因的读作「已中断」，取消/中断的运行让未完成的成员跟着读同一个词，其余情况读「状态未知」（不敢替没见过结束的成员断言成功或失败）。 / A run whose end record carried no reason kept saying Running, and a member that never reported its end said Running inside a run that had already ended.
- **同一个阶段里已完成的成员被吞掉了 / A phase hid its finished members** — 2 个已完成 + 1 个运行中的阶段，摘要只写「运行中 1」，而旁边那块牌子写着「3 个成员」。现在已完成的排在前面一起写出来。 / A phase of three summarised itself as "Running 1" beside its own "3 members" chip.

## [1.3.24] - 2026-12-14

### Fixed / 修复

- **已经是最新版本时，卡片还在给你一条重装同一个版本的命令 / The card offered an upgrade it had already made** — 过去「无新版本」状态下仍印着 `升级命令：dsh plugin … #v1.3.23`（就是已装的版本），下面紧跟着「你已在最新版本」；旁边还有一个复制按钮，复制的是那条已经不显示的命令。现在没有可升级的东西时，命令行、「粘到终端」提示和复制按钮一起消失，正文改为「无需升级」。 / In the up-to-date state the body still printed an upgrade command pinned to the installed version, under a verdict saying there was nothing to upgrade, with a copy button for it. All three now disappear together.
- **「检查新版本」按钮在答出「已是最新」后就变灰了 / The check button went dead after answering "latest"** — 那之后如果发布了新版本，打开着的页面永远发现不了，只能靠刷新。现在它任何时候都能再查一次。 / Once the Host answered "nothing newer" the button was disabled, so a page left open could never notice a later release. It stays a live check button.

## [1.3.23] - 2026-12-14

### Fixed / 修复

- **验收表里的数字停在很早以前 / The acceptance table's numbers had drifted an order of magnitude** — 单元测试那行写「264 条 / 18 个文件」，实际是 2715 条通过、5 条跳过，共 159 个文件；另外三处单文件用例数也各差一点（脱敏 6→47、加载器 2→3、可靠性 18→19）。现在每个数字都标上「量在哪个提交上」。 / The suite row said 264 tests over 18 files; it is 2715 passed + 5 skipped over 159. Three per-file counts were restated too, and each number now carries the commit it was measured on.
- **CI 那一行不再拿很久以前的绿色运行当证据 / The CI row no longer offers old runs as evidence** — 过去列了十四个早期的运行编号，它们确实全绿，但验的是早就消失的提交。现在运行编号和它验证的提交一起写，并写明规矩：一次绿色运行只对它评估的那个提交算数。 / Fourteen old run ids were listed with no commit attached; they evaluated commits that are long gone. The row now names the run with the commit it verified.

## [1.3.22] - 2026-12-14

### Fixed / 修复

- **架构文档里四句话描述的设置已经不存在了 / Four sentences in the architecture doc described settings that no longer exist** — `maxRetries` 被写成「默认 1，上限 3」，读起来像可以自己调；实际上它固定为 1，存了 2 或 3 会被忽略。另有 `enforceGate`、`switchOn`、`answerStrategy` 三个已退休的键仍被当作可用的开关写在那里。现在四句都改成代码的真实行为，并新增一个测试盯住这一类。 / `maxRetries` was described as a range up to 3 while the resolver fixes it at 1, and three retired keys (`enforceGate`, `switchOn`, `answerStrategy`) were still named as live settings.

## [1.3.21] - 2026-12-14

### Fixed / 修复

- **`(s)` 这种「括号凑语法」的写法，从给人看的句子里清掉了 / The `(s)` hedge leaves the sentences the operator reads** — 报告第一行 `1 task(s)`、报告最后一行 `1 finding(s)`、审计记录 `1 subagent(s) terminated`、`/workflow status` 的守卫行、交接摘要里的 `+1 more item(s)` 与 `[1 earlier round(s) omitted]`，以及卸载通知里 `1 subagent call(s) in flight (1 were still open)`（动词也跟着复数走）。现在由 `countOf()` 统一处理单复数；中文没有单复数，原文不变。 / Every count that can be one now reads as one, through `src/plural.ts`. One site keeps the hedge on purpose: `src/replan.ts`'s `task(s)` lives inside the guest source string emitted into the workflow script, where a host import would throw.

## [1.3.20] - 2026-12-14

### Fixed / 修复

- **数量为 1 时不再写成复数 / A count of one stops reading as a plural** — 英文文案里三处：角色卡写 `1/3 backups`、循环开关写 `at most 1 rounds`、停下说明写 `All 1 item(s) were finished`。最后这句错了两遍：用 `(s)` 代替语法，**动词也跟着复数走了**。现在单数各有一句，动词跟着数走（`was`/`were`）。 / Three English strings read as plurals at one: the role row's `1/3 backups`, the loop switch's `at most 1 rounds`, and the stop message's `All 1 item(s) were finished` — the last wrong twice, since the verb agreed with the plural too.

## [1.3.19] - 2026-12-14

### Fixed / 修复

- **卡住的运行不再承诺「还剩约 N 分钟」/ A held run stops promising time left** — 进度面板顶上过去写「第 5 步，共 7 步 · 还剩约 1 分 20 秒」，两行下面却写「卡在第 5 步：汇总的第 1 稿没通过」。一句话说还有时间，另一句话说不走了。现在只要运行已经结束或卡住，就不给估算。 / The headline promised a remainder while the sentence below said the run was held. The estimate is only built while the run is still moving.
- **单任务运行不再写「1 tasks」/ A one-task run does not say "1 tasks"** — 英文文案在只有 1 个任务时印 `1 tasks in the figure`，就在估算提示的正上方。现在单独有一条单数句。 / Plural shapes got a singular one: `tasks` and the estimate's basis both.

## [1.3.18] - 2026-12-14

### Fixed / 修复

- **打开时的回执说少了 / The ON receipt understated what the switch does** — 过去写「模型**可以**委托」；实际上打开之后，每一条消息都会带上家规，要求必须走工作流。「可以」是许可，「每轮都要过自查并照做」是要求，两者不是一回事。 / It said the model *may* commission work; the house rules injected from the next turn make routing a requirement.
- **关闭时的回执说错了产品 / The OFF receipt described a different product** — 过去只写「正常聊天」，可从这个版本起工具在关掉的会话里是**拒绝**的。现在写明「这里会被拒绝，以及怎么打开回来」。 / It said "normal chat" while the tool refuses in that session; it now says so, with the way back.
- **并发写入不再被读成「开关没变」/ A concurrent writer is no longer a false failure** — 回读过去要求「值 + 写入者 + 轮次」三项都对；另一个标签页的开关恰好写下同一个值时，命令会说「开关没变」，其实状态正是你要的。现在判据是那句 `toggleApplied`：值才是承诺，写入者只是出处。 / The read-back demanded our own `setBy`/`turn` too, so a second writer landing over the same value produced "toggle not changed" while the state was right.

## [1.3.17] - 2026-12-14

### Fixed / 修复

- **失败报告不再解释一个根本不存在的计划 / The failure report stops explaining a plan that does not exist** — 规划失败时，报告一边写「没有计划；共 0 个任务」，一边写「单线执行，因为这件事本身无法再拆」——再说一次，那是关于「怎么拆」的判断，可这一次根本没有计划。现在没有任务就没有这句话。 / A planning failure printed `Plan: no plan; 0 task(s)` and then "Single wave because the objective is one indivisible unit". No plan, no sentence.
- **合成没给文字时，不再留一个空标题 / A blank summary says so** — 模型合成返回空白时，报告会印一个「最终答案：」后面跟一行空白，而这次运行的状态是「已完成」。现在写明「（合成没有给出任何文字）」。 / A whitespace summary left `Final answer:` over an empty line on a COMPLETED report; the absence is stated now.
- **失败报告里的「可用代理上限」不再是 0 / The failure report quotes a real ceiling** — 审计记录里写的是 `maxTotalAgents=0`，像是这次运行只允许零个代理。现在按和其它报告同一条公式算出来。 / `failureReport` wrote `maxTotalAgents: 0`; it now comes from the same formula every other report uses.

## [1.3.16] - 2026-12-14

### Fixed / 修复

- **失败的任务不再用「本该产出什么」当失败原因 / A failed row stops quoting the plan as the reason** — 过去任务失败且没写错误时，报告会把**计划里说它应该产出什么**印成失败原因：`incomplete: a table of prices`。现在先看任务自己的错误，再看清单里已经记下的原因（同一个问题只给一个答案），两者都没有才写「（没有记录失败原因）」。 / An empty `error` fell back to `expectedOutput`, so the row described a failure by quoting the thing it failed to do. The reason now comes from the row, then the ledger, and only then says none was recorded.
- **「单线原因」不再替你的计划编一个没发生过的判断 / The wave reason names who made the plan** — 计划是你直接给的，或规划失败后的降级计划时，过去一律说「规划时找不到既独立又诚实的拆法」——并没有任何规划跑过。现在分别写成「这一波的任务是调用方直接给的」「这是规划失败后的降级计划，不是量出来的拆法」。 / It said "the planner found no honest independent split" for a caller-supplied plan and for a fallback alike — no planner ran. Each source now gets its own sentence.

## [1.3.15] - 2026-12-14

### Added / 新增

- **`/workflow status` 现在会说「有心跳正自己开着」/ The status answer names an armed heartbeat** — 心跳是唯一一种**你不用打字也会开跑**的运行方式，而这条回答过去从不提。忘了自己开过续跑的人，只能从额度账单上发现。现在每个开着的心跳一行：哪个开关、间隔多少分钟、最多几轮，以及**停止标记该放在哪个文件**。 / A heartbeat is the only run that starts without the user typing, and the answer never mentioned one. Each armed beat now gets a line: which switch, the cadence read back from the stored rule, the cap, and where to create the stop marker.

### Fixed / 修复

- **停止说明不再是命令行的黑话 / The stop instruction is not shell jargon** — 过去写 `touch <路径>`；现在写「创建这个文件：<路径>」。看这行的人不是程序员。 / It said `touch <path>`; it says "create this file: <path>" now.
- **没有会话时不问调度器 / No scheduler call without a session** — 否则会拿空 id 去问，再把它的拒绝显示成一句吓人的「未知」。现在直接跳过，并有测试钉住。 / An empty id produced a refusal dressed up as a gap; the call is skipped and a test pins it.

## [1.3.14] - 2026-12-14

### Fixed / 修复

- **改了自迭代模板，跑着的循环其实不会换 / An edited template lands only at the next open** — 模板是在**打开开关那一刻**写进定时任务里的。开关已经打开时改模板，什么都不会变，而界面上一个字都不说，看起来就像已经生效了。现在开关会多一句「模板已改——关掉再打开才会生效」，模板那一栏的说明也写清了这一点。 / The template is armed into the Schedule row at open time; editing it while a heartbeat runs changes nothing until the switch is turned off and on. The switch now says so, and so does the field's hint.
- **两条由这次改动自己带出来的问题，同一轮修掉 / Two hardenings of that new read** — 一是模板读不出来时（配置坏了）不再把开关整条答案带崩；二是比较改成忽略首尾空白，编辑器补一个换行不会一直提示「模板已改」。 / The read is guarded so a broken configuration cannot take the switch's answer down, and the comparison is trimmed so an editor's trailing newline is not announced as an edit.

## [1.3.13] - 2026-12-14

### Fixed / 修复

- **停止标记现在会在你干活的目录里找 / The stop brake reads the directory the operator works in** — 文档让人在项目里放 `.rsi/STOP`，而守护检查只看**启动 DSH 的那个目录**。这台机器实测：DSH 的当前目录是 `/home/fish`，工作区在挂载盘上——你在项目里放标记，它根本不读，续跑照跑、照烧额度。现在先看会话自己的目录，再看进程目录；`DSH_WORKFLOW_STOP_FILE` 仍然只认你指定的那一个路径。 / The brake looked beside `process.cwd()` only; the Host's cwd here is `/home/fish` while the workspace is a mounted project, so the marker was never read. Stashing the fix proves it: `expected 'continue' to be 'stop'`.
- **刹车说的话对得上它读的路径 / The stop explanation names the path that fired** — 过去它重新算一遍「默认路径」,在会话目录命中时会指向一个根本没读过的文件。 / It used to recompute the default path, which could point at a file it never read.
- **两个开关都不再说「还剩几轮」/ Neither switch claims a remaining count** — 目录里存的是规则的**上限**，不是剩余，第一次心跳之后这个数字就是假的。改成「最多 N 轮」。 / The catalog holds the rule's `COUNT`, not what remains, so "N rounds left" was stale after the first beat. Both switches say "at most N rounds" now.

## [1.3.12] - 2026-12-14

### Fixed / 修复

- **「已关闭」终于真的关闭了工作流 / The switch's "Disabled" now disables the workflow** — 输入框的开关和 `/workflow off` 会往会话里写一条 `enabled: false`。接单台六件工具、家规、团队路由、子代理都已经听它的话，**唯独 `dsh_workflow` 这个工具本身照开**——而它正是这个开关名字里说的那个东西。反证：把会话设成关，工具仍然返回了 `wfg-1`（一次真的开跑了）。现在明确拒绝并告诉你怎么开回来。 / The block tools, the house rules, the force-team route and delegated children all honoured the record; `dsh_workflow` itself started a run anyway. With the fix stashed the call resolved with a run id.
- **「没有设置」不等于「关」/ Unset is not off** — 只有**明确写成 `enabled: false`** 才拒绝；从没碰过开关的会话是「没做决定」，仍然由部署默认值决定。否则所有没开过开关的人都会突然没有这个工具。 / Only an explicit `false` refuses. A session that never touched the switch has decided nothing, so `workflowDefault` still governs it.
- **状态行与被拒的开关都说清「默认值在起作用」/ Both places say which default governs** — `/workflow status` 现在写「本会话没有设置过，运行按这个部署的默认值（开/关）决定」，读不到就说 `unknown`，不猜；输入框那句「尚未设置」也补上了同样的意思。 / The status line names the deployment default (or says `unknown` rather than guessing), and the switch copy says runs follow it.

## [1.3.11] - 2026-12-14

### Fixed / 修复

- **一个什么都决定不了的开关，现在说清楚了 / A settings switch that decides nothing now says so** — 「默认自动续跑」是个真的 On/Off 开关，可是**没有任何宿主代码读它**（代码注释里写着它是留给未来的自动驱动）。页面上过去只有标题和开关，看起来是能用的。现在写明：值会保存、每次加载都校验，但目前没有任何东西会自动开续跑，真正开始续跑的是输入框里那个开关。 / `loopEnabled` renders as a working toggle and no host code reads it. The page now says the value is stored and validated, nothing opens a loop automatically yet, and the composer switch is what starts one.
- **崩溃之后读到的那一行不再用毫秒说话 / No raw milliseconds in the answer a user reads after a crash** — `/workflow status` 过去会打印「the checkpoint was written 3000 ms ago (below 7200000 ms)」，这是给日志用的形状。现在说「3 秒」「2 小时」。 / The reason was written for a log line and printed raw milliseconds under `- Why not:`. It says "3 seconds" / "2 hours" now.
- **存档点的原因是人话，不是代码里的词 / The checkpoint's cause in words** — 过去是 `- Why it stopped: unloaded`，而上一行已经是人话。现在是「插件在它跑的时候被卸载了」「有人主动停了它」「它超时了」。 / The run's internal token (`cancelled` / `unloaded` / `timeout`) printed raw on the one line that answered a user's question. It has its own three-word vocabulary now.

## [1.3.10] - 2026-12-14

### Fixed / 修复

- **`/workflow status` 不再把「续跑」说成一定会发生的事 / The status line asks what a resume would actually do** — 它过去给每个存档点都贴「Resumable」，末尾还说「再发一次同样的请求，下次运行会从这个存档点接着跑」。而真正决定续跑的那段逻辑对三种情况是拒绝的：**已完成的运行**（重跑会把已验证的活重做一遍）、**刚刚写下的存档点**（写它的进程可能还活着）、**被本人取消的运行**（会把一个人主动停下的事重开）。于是用户在「下一步该干什么」这一行得到的是一个不会发生的承诺。 / Every checkpoint was labelled "Resumable" and followed by "send the same request again; the next run starts from this checkpoint" — while the resume decision refuses a completed run, a checkpoint whose writer may still be alive, and a run its caller cancelled.
- **续跑到底是什么，现在说清楚了 / What a resume really is** — 引擎不做任务级续跑（它不记账）。真正发生的是：新运行**带着**存档点里的进度摘要去**重新规划**，把已经验证过的活绕过去。原来那句「从这个存档点接着跑」说大了。 / The engine journals nothing, so the new run carries the checkpoint's progress digest into a new plan. "Starts from this checkpoint" overstated it.
- **三种结论各自给出理由与下一步 / Each verdict carries its reason and its next step** — 可续跑 / 暂不可续跑 / 不必续跑，运行的状态词仍然保留在同一行，没有丢信息。 / Resumable / not yet / not a resume point, each with its reason; the run's status word stays on the line.

## [1.3.9] - 2026-12-14

### Fixed / 修复

- **判停把「JSON 文本」当成没回答，于是杀掉本该留下的子代理 / A verdict written as JSON text is a verdict** — 判停的提示要求回 `{"verdict":"wait"}`，正常走结构化输出的子代理回的是对象；可网关把它**拍平成文本**时回的是一模一样的 JSON 字符串，带代码块的也一样。这两种过去都算「读不出来」，而读不出来一律按**杀**处理——于是刚判完「还在跑」就把那个子代理杀了，正好是最贵的那个方向。现在依次尝试精确形式、文本里的 JSON、以及**开头**的词（只认开头，免得理由里出现 kill 就被读成 kill）。 / The adjudicator asks for JSON; a flattened gateway returns the same JSON as text, and a fenced block arrives fenced. Both parsed as unreadable, and unreadable is a kill — so the guardian killed the child it had just decided to keep.
- **生成脚本里那份解析器只是「同名」被锁住 / The mirror is now checked, not just named** — 真正在运行时决定的是脚本里那一份拷贝，而两份过去只按函数**名字**对齐。这正是「一边说 wait、一边说 kill」能悄悄出现的原因。现在测试直接把脚本里的函数取出来，和 host 那份逐例对比。 / The script's copy decides at runtime, and the two were pinned by function name only. The test now evaluates the script's function against the host's on the same table.
- **短预算被四舍五入成大数字 / A short budget is no longer rounded up** — 子代理预算最低可设 1 秒，而 30 秒的预算过去会被说成「1 minute」；多分钟又写成「120 minute」。现在是 `30-second` / `120-minute`。 / A 30-second bound read as "1 minute", and multi-minute budgets read "120 minute". One label function now serves both copies.

## [1.3.8] - 2026-12-14

### Fixed / 修复

- **等待超时后，运行结束的通知不再被吞掉 / A timed-out wait stops holding the settlement** — `wait_ms` 会先「占住」这次运行的结束通知（免得同一件事说两遍），可这个占用是**一次设置就再也不清**的布尔值。于是等待到时限先说「还在跑」，运行稍后结束，通知却被当成「已经交付过」压掉——**谁都没被告知它跑完了**，会话记录里写的是 `notice: none`。现在改成计数，超时与结束都会归还；两个调用同时等仍然只送一次。 / The `watched` mark was a boolean set once and never cleared, so a wait that expired first left the settlement suppressed: the caller had been told "still running", and nobody was told the run finished. It is a live count now.
- **回答里说明「等待已经结束」/ The answer says what happened to the wait** — 光说「还在跑」，对刚在调用里等了十分钟的人像是「卡住了」，对要求等一小时的人像是「刚起步」。现在写明等满多久，以及**你要的数字被砍到上限**这件事。 / "Still running" alone reads as *stuck* to a caller that just waited ten minutes, and as *it just started* to one that asked for an hour. The answer now names the wait and says when the requested number was cut to the cap.
- **`wait_ms` 超过上限不再悄悄砍 / An out-of-range wait is cut out loud** — 一次最多等 10 分钟；过去传 1 小时会静静变 10 分钟，调用方以为等了 1 小时。 / A caller asking for an hour silently got ten minutes and read "still running" as an hour of evidence. It is told now.

## [1.3.7] - 2026-12-14

### Fixed / 修复

- **派单时不再对「两块写同一个文件」闭嘴 / The preview warns about the plan's own collisions** — 出单预览过去只逐块挑毛病（没写验收、没写范围、依赖不存在的块），凡是「有了第二块才存在」的问题一律不报。实测：两块都写 `src/report.ts`、一块写 `src/` 另一块写 `src/report.ts`、两块同名、两块互相依赖——**全都只出一条「块数接近上限」**。而「没声明写范围」那条早就写了「并行时可能和别人撞文件」：声明了还撞，是更具体的一种。 / The preview only warned about each block in isolation. Two blocks writing `src/report.ts`, a directory containing another block's file, two blocks with the same title, two blocks depending on each other — all produced only the block-count note. The empty-scope warning already said a collision was possible; a declared collision is the same risk, one step more specific.
- **依赖成环会在派单时就点出来 / A dependency cycle is named at order time** — 甲依赖乙、乙又依赖甲时，两块都永远等对方先被接受，**谁都关不了单**，而每次拒绝只说眼前这一块。现在预览直接画出环路 `甲 → 乙 → 甲`，自依赖也算。 / With 甲 depending on 乙 and 乙 on 甲, neither can ever close, and each refusal names only the block in front of it. The preview now prints the cycle and counts self-dependency as one.
- **同名块会提示「依赖会指错块」/ Duplicate titles are called out** — 依赖是按标题匹配的，两块同名时这个匹配会指到先来的那一块。 / Dependencies match by title, so a duplicate title makes that match point at whichever came first.

## [1.3.6] - 2026-12-14

### Fixed / 修复

- **说「先别确认」也曾被当成点头 / A negated quote is no longer a nod** — 审批闸门之前只问「这条消息里有没有这几个字」，可是「先别确认」「不确认」「我不确认」「别开工」「不要开工」「not confirmed」「don't proceed」里都有那几个字，于是**全被放行开工**。这是整个插件里后果最重的一处：判错的 `true` 会启动用户刚拒绝的工作。现在 quote 必须是这条消息自己的断言——进入 quote 的那个小句里不能有否定，紧跟其后不能是问句；「没问题，确认」和「确认。还要我做别的吗？」照旧通过。 / The gate asked whether the message contains the words, so 「先别确认」「不确认」「别开工」「not confirmed」「don't proceed」 all passed and **started the work the user had just refused**. The quote now has to be the message's own assertion: no negation in the clause leading into it, no question right after it. Genuine nods still pass.
- **带问号的回答不再算同意 / A question is not a commitment** — `isApproveAnswer` 会先抹掉标点再比对，于是「确认？」「确认?」「ok?」「yes?」都被抹成了「确认」「ok」「yes」而当成了点头。现在带问号的一律不算。 / `isApproveAnswer` stripped punctuation before matching, so `确认？`, `ok?` and `yes?` reduced to a nod. A question mark now makes it not an approval.
- **旧判决不会盖过「现在」的检查 / A replayed verdict must still be true** — 证据 hash 覆盖的是文字和计划，不是磁盘。实测：一块因为写了某个文件而过审，之后那个文件被删掉，再关一次仍然返回「通过」并说「同一份证据」——把已经不再成立的判决重放了一遍。现在只有当下的确定性检查与旧判决一致时才会重放。 / The evidence hash covers the words and the plan, not the filesystem: a block that passed and then lost a declared artifact kept answering `pass`. An earlier verdict is replayed only when today's deterministic checks agree with it.

## [1.3.5] - 2026-12-14

### Fixed / 修复

- **交接必须真的是四行，否则证据会被判错行 / The four rows are counted now** — 证据检查是按位置取第二行的，而行数从来没人管。实测：只写三行的交接（把「证据」那一行整行删掉）照样通过——因为挪上来的那一行如果是路径，就被当成了证据。架构文档里早就把「四行非空」列为六道判据之一，代码里却没有。现在行数不对就是一条独立的失败（`交接行数`）。 / The evidence check reads the second row by position and nothing counted the rows: a three-row handoff could drop the evidence row entirely and still pass, because the row that moved up — a path — was read as the evidence. The architecture document already listed the four-line check; the code did not have it. A wrong count is now a failure of its own.
- **超限的字段不再被说成「缺少」/ An over-limit field is no longer called missing** — 33 条证据会得到「交接契约缺少“证据指针”……至少需要一条可复验的证据指针」——让调用方去补它已经太多的东西。结论超长、未决问题与下一步超条数同样如此。现在各自有话说（`TOO_MANY_ITEMS` / `TOO_LONG_TEXT`），并且保留具体上限。 / 33 evidence pointers produced `证据指针… 至少需要一条`, telling the caller to add more of what is already too much. Over-long conclusions and over-count lists said the same. Each case now has its own message, with the exact bound kept in the detail.
- **调用方写进交接的「未验证理由」现在有长度上限 / A caller-written reason is bounded** — 契约里每个字符串都有上限，唯独 `unverified.reason.zh/en` 没有任何限制，一份交接就能把一整段无界文字塞进判决记录。现在和邻居一样按 `itemChars` 截断。 / Every other string in the contract is bounded; `unverified.reason.zh/en` was not, so one handoff could push an unbounded paragraph into the verdict record. It is bounded like its neighbours now.

## [1.3.4] - 2026-12-14

### Fixed / 修复

- **指定了卡号时，`tag` 和 `id_prefix` 不再被忽略 / The filters are honoured on a named list** — 工具描述写着「只有带这个标签的卡才会被考虑」，但调用方同时给了 `card_ids` 时这两个过滤条件被跳过：实测 `card_ids: ['a']` 加 `tag: 'y'`，卡 a 带的是 x 不是 y，照样被接了。现在两条路用同一套判断，被排除的卡会写明原因。 / The tool description promises that only cards carrying the tag are considered, but with `card_ids` given, both filters were skipped: `card_ids: ['a']` plus `tag: 'y'` took card `a` even though it carries `x`. Both branches now judge the same way, and an excluded card is skipped with its reason.
- **不是字符串的卡号不再被说成「空的」/ An unusable id is named, not called empty** — `['a', 5]` 过去会得到一条「the id is empty」且卡号为空白的跳过记录；5 不是空的，是类型不对。现在写明「it is 5」。 / `['a', 5]` used to produce a skip row reading "the id is empty" with a blank card id. 5 is not empty, it is the wrong type; the row names it now.
- **目标不会再从「字段标签」里凑出来 / An objective is never invented from a field label** — 卡片描述里没有目标时，读取会退到提示词第一段，而第一段可能是别的东西：实测有卡被赋予 `Expected output: e`、`Every item below must be satisfied…`、`Write only these paths: src/`，甚至是本插件自己写的来源说明块。这和「凭空造验收标准」是同一类错误——任务会被按一句没人给它写过的话来验收。现在以字段标签开头（含导出器自己的尾句、导入侧来源块、项目符号、验收标题）的段落一律不当目标；实在没有就按名字跳过。 / With no objective in the description, the reader fell back to the prompt's first paragraph whatever it was: cards were handed `Expected output: e`, the criteria header, `Write only these paths: src/`, or this plugin's own provenance block. That is the same failure as inventing a criterion — the task is held to a sentence nobody wrote for it. A paragraph opening with a field label is never read as an objective now, and a card with nothing else is skipped by name.

## [1.3.3] - 2026-12-14

### Fixed / 修复

- **进度视图不再把已归档/隐藏的卡算成待接 / Cards the board does not show are no longer counted as waiting** — 导入侧早就写明了「归档或隐藏的卡不在板上」，进度视图却照样把它们算进「待接」。实测：板上只有一张已归档的 todo 卡时，视图报「待接 1 张」。现在单独计数并说一句「另有 N 张已归档或隐藏（不在板上）」，不静默丢弃。 / The import side already stated that an archived or hidden card is not on the board; the overview counted it anyway, so a board with one archived todo card reported `待接 1 张`. Such cards are now counted apart and named in the text.
- **被取消的运行不再和失败长得一样 / A cancelled run no longer reads like a failed one** — 注册表分得清「插件被卸载」和「这次工作失败」，视图却把 `cancelled`、`error`、`warnings` 三个字段丢掉了，于是两种情况的文字和 JSON 都只说「未通过」。现在这三项都保留，文字行会写「已取消」或失败原因。 / The registry separates a plugin unload from a failure, but the projection dropped `cancelled`, `error` and `warnings`, so both cases read `未通过` in the text and the JSON. All three are kept now, and the row says `已取消` or the reason.
- **运行这一栏也按八行截断 / The run column is bounded too** — 卡片那一栏早就只列八张并写明还剩多少，运行栏没有上限：实测 50 路运行会打印 52 行，而这个工具存在的意义就是「一眼看完」。两栏现在都按八行截断并说出剩余数量。 / The card column already stopped at eight rows and said how many were left; the run column had no bound, so 50 retained runs made a 52-line answer to a question about brevity. Both stop at eight now and both state the remainder.

## [1.3.2] - 2026-12-14

### Fixed / 修复

- **证据行不再把日期和数字当成 checkpoint / A date is not an id, and a number is not a pointer** — 接单台把证据行当句子读，于是句中每一个「像标识」的片段都成了候选：`证据：117 tests passed` 被当成 checkpoint `117`，`证据：2026-12-14 的日志` 被当成 checkpoint `2026-12-14`。这两个都指不回去。现在标识必须同时含数字与分隔符，或者足够长；纯日期一律拒绝。`run-7`、`wf-12`、`12ab0ee9cb9d50`、`deadbeef`、`v1.3.0` 照旧合格。 / The desk reads its evidence row as a sentence, so every id-shaped piece of it was a candidate: `117 tests passed` became checkpoint `117` and `2026-12-14 的日志` became checkpoint `2026-12-14`. Neither leads anywhere. An identifier now needs a digit and a separator, or to be long enough, and a bare day is refused; `run-7`, `wf-12`, `12ab0ee9cb9d50`, `deadbeef` and `v1.3.0` still pass.
- **「提到」验收标准不再被当成「列出」/ A mention of the acceptance criteria is not a list of them** — 卡片提示词里只要出现「acceptance criteria」这几个词，紧跟其后的项目符号列表就会被当成验收标准——那是在替这张卡编造「什么算做完」。现在标题行必须以冒号结尾（中英文的真实标题本来都这样）。 / A prompt that merely says "The acceptance criteria are described in the run report." had the bullet list underneath taken as its definition of done, which invents work. A header line now has to end with a colon, as every real header already did.

### Changed / 变更

- **lint 现在也检查 `scripts/`** — 之前漏掉 7 个脚本（263 → 270 个文件），补上后查出两处并已修：一个冒烟脚本里没用的 `createRequire`，一处看起来像多余展开、实际是「先快照再遍历」的防御性拷贝（改成 `Array.from` 让意图可读）。 / The lint target now covers `scripts/` (263 → 270 files). It surfaced two findings, both fixed: a dead `createRequire` in a smoke script, and a defensive copy that looked like a useless spread (now `Array.from`, which states the intent).

## [1.3.1] - 2026-12-14

### Fixed / 修复

- **卡片装不下全部验收标准时，现在会说出来 / A card that cannot carry every criterion says so** — 任务板拒收超过 8 KiB 的 freeze 字段，而一个任务可能带二十条上千字的标准：摘要过去整段照抄，结果是整张卡被板拒掉，那个任务什么都导不出来。摘要现在按整条截到 2000 字符并写明少了几条；提示词里过去是「切到第 6000 个字符」，会把最后一条标准切成半句——半句标准读起来像标准却没法判，接到它的运行会只验一部分还报通过。现在按整条丢弃并标注数量。导入侧两种标注都读：摘要被截就额外去提示词里取，并在这条任务上写明「还有 N 条只在运行报告里，这里通过不算覆盖」。 / The board refuses a freeze field over 8 KiB and a task can carry twenty criteria of a thousand characters each: the summary was copied whole, so a run with a great deal to say exported a card the board then refused — nothing at all for that task. It is cut at 2000 characters now, whole items only, naming how many were left out. The prompt used to be clipped at 6000 characters wherever the cut fell, turning the last criterion into half a sentence that reads like a criterion and cannot be judged; criteria are dropped as whole items and the cut names its count. The importer reads both markers and records "N more criteria are only in the run report, so passing here does not cover them".
- **视觉验收不再因为清理临时目录而变成红 / The visual job no longer fails while cleaning up** — 浏览器退出时还在往临时 profile 里写，删除会撞上 ENOTEMPTY，于是所有用例都过了却整个 job 挂掉。改成带重试的删除。 / Chromium keeps writing into its throwaway profile while it shuts down, so the delete hit ENOTEMPTY and failed a job whose every case had passed. The removal now retries.
- **两个 lint 警告清掉 / The last two lint warnings are gone** — `src/handoff/pointer.ts` 里字符类内多余的转义，`test/fixtures/rsi/tools/iterate-plan.mjs` 里两个空展开兜底。现在 `npm run lint` 是 0 警告 0 错误。 / An unnecessary escape inside a character class and two no-op spread fallbacks. `npm run lint` is now zero warnings and zero errors.

### Added / 新增

- **文档补上四个工具 / The README now documents the tools** — `status`、`overview`、`export_cards`、`run_cards` 之前在任何用户会看的地方都没写过，1.3.0 发出去的三张面等于没人知道。中英两份 README 都补了一节，写明各自的限制（一次最多接几张卡、导出默认几张）。 / `status`, `overview`, `export_cards` and `run_cards` were documented nowhere a user would look, so the three surfaces shipped in 1.3.0 were effectively invisible. Both READMEs now carry a section listing them with their real limits.

## [1.3.0] - 2026-12-14

### Added / 新增

- **两套交接现在共用一条判据 / The two handoffs now share one rule** — 报告侧的交接与接单台 `dsh_close_block` 的四行交接，判据过去是两份：前者要求指得回去，后者只数第二行够不够长。规则抽到 `src/handoff/pointer.ts` 后两侧共用——文件路径（可带行号或校验位）、命令、checkpoint 标识三选一。接单台的散文证据**不挡关单**：判决照过，回复的 `warnings` 里多一条 `unverified evidence pointer:` 原文加原因；空证据行仍然直接失败。 / The report-side handoff and the desk's four-line `dsh_close_block` handoff used to be judged twice — the first wanted a pointer that leads somewhere, the second only counted whether the second line was long enough. The rule now lives once in `src/handoff/pointer.ts` and both sides call it: a file path with an optional line or checksum, a command, or a checkpoint id. Prose evidence on the desk does not block the close: the verdict settles and the answer's `warnings` gain one `unverified evidence pointer:` with the original text and the reason. An empty evidence row still fails outright.
- **设置页现在能看到两个新开关 / Two of the new switches are on the settings page** — `verificationLevel`（验收证据要多严，默认「叙述」）与 `warnOnCrossRunWriteOverlap`（两次运行写同一处时提醒，默认关）进了自绘设置页，中英双语标签与说明，页面可见字段从 15 条变 17 条。`scheduleVerifiedWork` **故意不上页面**：它不是加载期以外的可热改键，页面只读投影值，若列出来，任何一次无关保存都会把档案里已有的 `true` 静默写成 `false`，而开关还永远显示「关」。 / `verificationLevel` (how strict the evidence must be, default the narrative tier) and `warnOnCrossRunWriteOverlap` (warn when two runs write the same folder, off by default) are now on the plugin's own settings page with labels and explanations in both languages, taking the visible fields from 15 to 17. `scheduleVerifiedWork` is deliberately kept off it: it is not a key the page can safely edit, and listing it would let any unrelated save write `false` over a stored `true` while the switch still read as off.

- **运行跑完了，现在会告诉调用方，不用一直问 / A finished run tells its caller instead of waiting to be asked** — 结算时发一条 `plugin:dsh-workflow/run-settled` 记录（run id、结论、耗时、报告在哪），并叫醒空闲的调用方；调用方正忙就排到它下一步，不再额外买一轮。已经用有界等待拿到结果的调用方不会收到重复通知，被卸载取消的运行不通知（插件都要走了）。轮询一个字没改，仍是兜底；通知给的是指针不是报告本体，模型侧仍要读一次。 / A settlement writes one `plugin:dsh-workflow/run-settled` record (run id, verdict, elapsed, where the report is) and wakes an idle caller; a busy caller gets it on its next step rather than paying for an extra turn. A caller that already took the result through a bounded wait is not told twice, and a run cancelled by unload is not announced. Polling is untouched and still works; the notice is a pointer rather than the report itself, so one read remains.
- **定时投递能被要求产出带验证的结果 / A scheduled delivery can be told to produce a verified result** — 新配置键 `scheduleVerifiedWork`（默认关）。开启后，调度器投递的那一轮会被追加一段固定指令：以投递原文为目标走 `<toolName>`，每条结果配可检验的验收，用该次运行的报告作答。必须说清这是什么：它是**指令**，不是机制——调度投递根本不经过这个插件，模型不照做就照常聊天。宿主没挂 Schedule 时不注入。 / New `scheduleVerifiedWork` (off by default). Switched on, the turn a scheduler delivers gains one fixed instruction: run `<toolName>` with the delivery as its objective, give every result checkable acceptance, and answer from that run's report. What it is has to be said plainly: an instruction, not a mechanism — a scheduled delivery never passes through this plugin, so a model that ignores it simply chats. Nothing is injected on a host that composes no Schedule.

- **一眼看清在跑什么、牌上还压着什么 / One read-only view of what is running and what is waiting** — 新增 `<toolName>_overview`：把插件自己登记的后台运行与宿主任务板上的卡片放在同一份只读视图里，两半各自分组各自计数，绝不把「几路在跑」和「几张待接」加到一起。板没挂、板挂了但读不出清单、板读得到但确实没卡，这三种情况各有各的措辞——读不出绝不写成「0 张」。只读：不启动运行、不改状态、不建卡。 / Adds `<toolName>_overview`, one read-only view that shows the plugin's own background runs beside the host board's cards, each half grouped and counted on its own and never summed. A board that is not mounted, a board that cannot be read, and a board that really holds no card each say so in their own words — an unreadable board is never rendered as zero cards. The tool starts nothing, changes nothing and creates nothing.
- **牌上待跑的卡，接回来跑成一次带验证的运行 / Cards waiting on the board can be run back as one verified run** — 新增 `<toolName>_run_cards`：读宿主任务板的快照，挑出 `todo` 的卡，每张卡转成一个任务（验收标准只从卡自己的 `freeze.next` 与 prompt 的验收段里解析），再走与 `<toolName>` 完全相同的受理路径发起一次后台运行——不另造执行引擎。接不走的卡逐张给理由；解析不出验收标准的卡进跳过名单，绝不替它编一条标准。本次不做跑完回写卡片。 / Adds `<toolName>_run_cards`: it reads the host board's snapshot, takes the cards in `todo`, turns each into one task (acceptance criteria parsed only from the card's own `freeze.next` and the criteria section of its prompt) and starts one background run through the exact admission path `<toolName>` uses — no second engine. Every card left behind comes with a reason, and a card whose criteria cannot be parsed is skipped rather than given an invented criterion. Writing the result back onto the card is not part of this change.
- **两次运行同时写同一片目录，现在能被指出来 / Two runs writing the same paths can now be pointed out** — 新配置键 `warnOnCrossRunWriteOverlap`（默认关）。单次运行内部早就按 `writesPaths` 串行化，跨运行没有任何机制知道对方存在。开启后，受理一次新运行时会与仍未结束的运行比对声明的写路径，重叠就在日志与运行视图里写一行，点名双方与重叠路径；没有声明写路径的运行不参与比对（`null` 不当「什么都写」）。默认关，所以关着的时候行为与今天一字不变。 / New `warnOnCrossRunWriteOverlap` (off by default). A single run has always serialized tasks whose `writesPaths` overlap; across runs nothing knew the other existed. Switched on, admitting a run compares its declared write paths with those of runs still live and records one line naming both sides and the overlapping paths; a run that declared nothing takes part in neither side (`null` is not read as writing everything). Off by default, so behaviour is byte-identical to today while it stays off.

- **报告里没干完的活，现在能直接变成任务卡 / A settled report can put its unfinished work on the task board** — 新增 `src/card-export/`：`cards.ts` 把报告里 blocked 与 failed 的任务投影成卡片（未完成理由、未满足的验收项原文及其上次证据——从没被验证过的验收项按声明原文列出——已确认的证据、声明的写入范围都随卡带走），`board.ts` 只负责把卡片交给宿主的 `taskBoard` 服务。卡片 id 由运行 id 与任务 id 推导，重复导出会先读任务板的卡片清单，已有的记作「已有」、不再建第二张（板不提供清单时退回任务板自己的重复 id 报错，同样归到「已有」）；板没挂时退回草稿并说明没建卡，而不是报错；卡片不带 `permission` / `mode` / `model` / `workspaceId`，执行面仍由接卡者的默认值决定。模型面新增 `<toolName>_export_cards`（参数 `run_id`、可选的 `max_cards`），从内存里的运行视图读报告；`completed` 且没有未完成项时导出 0 张。`test/card-export.spec.ts` 用假板钉住映射、上限、去重、降级与「板里没有这些键」这几条。 / Adds `src/card-export/`: `cards.ts` projects the report's blocked and failed tasks into cards — the incomplete reason, every unmet criterion verbatim with its last evidence (a criterion nothing has judged yet is carried as declared), confirmed evidence and the declared write paths all travel with the card — and `board.ts` is the only module that hands them to the host's `taskBoard` service. Card ids derive from the run id and task id, so re-exporting the same report reads the board's own card list first and reports what it already holds instead of creating a second card (a board without that read falls back to its duplicate-id refusal, classified the same way); a profile without the board falls back to drafts and says nothing was created instead of failing; cards carry no `permission`, `mode`, `model` or `workspaceId`, so the board's defaults still decide the execution surface. The model surface gains `<toolName>_export_cards` (`run_id`, optional `max_cards`), reading the report from the in-memory run view; a completed run with no unfinished task exports zero cards. `test/card-export.spec.ts` pins the mapping, the cap, de-duplication, the no-board fallback and the absent keys with a fake board.

- **验收要多硬的证据，现在由运行声明 / How strict the evidence must be is now declared per run** — 新增配置键 `verificationLevel`，默认 `evidence`（等于今天的行为，一字不变）。`structural` 允许用「验证者自己跑过、退出码 0 的一条命令」顶替某条标准缺的叙述：一条命令只顶一条标准，证据只能来自验证者自己的 `commandsRun`，执行者的自述永远不算。两档都不关验证——`verdict`、逐条 `met`、至少一条 `checkedEvidence`、执行必须 completed 依旧缺一不可。报告里这类记录的 `evidence` 以 `[structural] ` 开头并写明命令，任务另有一条 `uncertainties` 说明有几条标准是这么过的；`evidence` 档的报告一字不变。 / A new `verificationLevel` key (default `evidence`, i.e. today's behaviour byte for byte) declares the tier a run is held to. Under `structural`, a criterion the verifier could not inspect may be backed by one distinct command it actually ran (status `passed`, i.e. exited 0); one command backs one criterion, the source is the verifier's own `commandsRun` and never the worker's self-report, and neither tier switches verification off — a pass verdict, per-criterion `met`, at least one checked-evidence item and a completed execution are still required. Such records carry `[structural] ` plus the command, and the task adds one `uncertainties` line counting them; an `evidence`-level report is unchanged.

- **一次靠守卫救回来的运行，现在读得出这件事 / A run that needed rescuing now says so** — 报告新增可选字段 `guardian.findings`，逐条记录守卫观测到的事件（哪个子代理、哪种信号、它做了什么、为什么）；`src/report-audit.ts` 在审计尾巴里单开一节打印。三条契约不变：发现不进 `errors`、不改 `status`、不改默认渲染文本（干净运行与旧报告的字段形状一字不变，字段不存在而不是空数组）。 / The report gains an optional `guardian.findings` field naming every liveness finding — which child, which signal, what the guardian did and why — and `src/report-audit.ts` prints them under their own section. Three contracts hold: a finding is never an entry in `errors`, never changes `status`, and never changes the default rendered text; a clean run keeps the exact shape it had, with the field absent rather than empty.

### Fixed / 修复

- **取消的来源现在一定留在产物里 / Every cancel now leaves its source in the artifact** — 启动窗口里被卸载的运行过去直接抛错：没有报告、没有 `stop.cause`，和「被调用方取消」只剩同一个词可看。现在这条路和其他取消出口一样返回报告并写明来源（`report.stop.cause` 为 `unloaded` / `caller` / `deadline` / `engine`）：审计尾巴单列一行 `Stop cause:`，普通视图那句停止说明也用日常话点名是谁停的。状态语义没动——`cancelled` 仍是同一个失败类别——跨轮摘要解析的每一行逐字不变，这几条由 `test/report-cancel-source.spec.ts` 钉住。 / A run unloaded inside the startup window used to throw: no report and no `stop.cause`, so it read exactly like a caller stop. That path now returns a report like every other stop and records the source — `report.stop.cause` is `unloaded`, `caller`, `deadline`, or `engine` — which the audit tail prints as its own `Stop cause:` row and which the answer's stop sentence names in plain words. Status semantics are unchanged (`cancelled` stays one failure category), and every line the cross-round digest parses is byte-identical; `test/report-cancel-source.spec.ts` pins both.

### Changed / 变更

- **交接里的证据指针现在要指得回去 / A handoff evidence pointer has to lead somewhere** — 报告侧交接的「证据」一行过去只要能指回一个目标就算合格，散文也混得过去。现在按结构判定：文件路径（可带行号或校验位）、命令、或 checkpoint 标识，三者之一；写得出来但指不回去的（「我跑过了」「已验证」「117 tests passed」）会被标注 `unverified evidence pointer:` 并原样保留——降级而不是整份交接作废，因为下一个 agent 更需要看到这行没有证据。证据行缺失或为空**仍然直接失败**。 / The report-side handoff's evidence row used to accept anything that named a target, prose included. It is now judged structurally: a file path with an optional line or checksum, a command, or a checkpoint id — one of the three. A row that reads like evidence but leads nowhere ('I ran it', 'verified', '117 tests passed') is marked `unverified evidence pointer:` and kept, because the next agent needs to see that the row has no evidence more than it needs the handoff thrown away. A missing or empty evidence row still fails outright.
- **角色里写小队名会被点名拒绝 / A squad named in a role is refused by name** — 宿主的 squad 只有工具与 HTTP 路由、没有可被插件读到的服务，成员清单拿不到，所以「让角色指向小队」做不到。能给的是别让人以为做到了：`roles.worker[0].squad` 与 `roles.worker: { squad: … }` 两种写法现在都被拒，消息点名这个键并给出可选的路由键。路由语义一字未改。 / The host's squads expose tools and HTTP routes but no service a plugin can read, so the member list is not available and pointing a role at a squad cannot be done. What can be done is not letting anyone think it was: both `roles.worker[0].squad` and `roles.worker: { squad: … }` are refused, naming the key and the route keys that are accepted. Route semantics are unchanged.

- **验证者与执行者指向同一个模型时，加载时会说一声 / A verifier routed at the executor's own model now says so at load** — 角色链解析完之后，如果 `roles.verifier` 与 `roles.worker` 的有效链相同、或者一侧没配而另一侧配了（单模型 profile 上核验就落回执行者那个模型），配置告警里会出现一行，说明「核验通过只是同一个模型同意自己」，并指出该改哪个键。只是告警：不拒载，`routes.errors` 永远不含这一条——拒载会把这些配置用户挡在设置页外面，而那正是他们唯一能改它的地方。 / Once the role chains resolve, a `roles.verifier` chain identical to `roles.worker`'s — or one side configured while the other inherits the run's own route, which on a single-model profile is the executor's model — produces one configuration warning saying that a passed check is that model agreeing with itself, and which key to change. It only warns: it never refuses to load and never appears in `routes.errors`, because refusing would lock those users out of the settings page that is the only place they can fix it.
- **`verificationLevel` 的文档缺口补齐 / The `verificationLevel` documentation gap is closed** — 上一轮新增的配置键进了 schema 与设置页，却漏在 README（两语）、`docs/LOCAL-TESTING.md` 与配置键计数钉子里，`docs-config-keys` 与 `reliability` 两条契约测试因此是红的。现在四处都写上了。 / The key added last round reached the schema and the settings page but was missing from both READMEs, `docs/LOCAL-TESTING.md` and the config-key count pins, which left the `docs-config-keys` and `reliability` contracts red. All four now name it.

- **并发不再假装能超过共享子代理池 / Concurrency stops pretending it can exceed the shared subagent pool** — 插件的 `maxConcurrency` 只约束自己的波浪池；子代理池是宿主的，按子代理树计活跃子代理，满了是**拒绝**（`ACTIVATION_LIMIT_REACHED`）而不是排队，所以开得比池子宽只会换来判断失败的 `agent()`，不是「慢一点」。现在每次运行在拼请求前读一次池子上限（`src/team-engine.ts` 的 `subagentPoolCapacity`，经注入引擎的上下文读 `capacityOf`），脚本取两者较小值作为有效宽度；池子更宽、或宿主根本没有发布上限时，请求与行为与之前一字不变（连新字段都不出现）。报告在 `limits` 里同时给出 `poolCapacity` 与 `effectiveConcurrency`，`maxConcurrency` 仍是配置值（宿主对配置的等值审计不变），审计尾巴打印 `pool=` / `effective=`。代价：钳制是按树读的一次快照，不是预留——同一根树下的两个运行仍共用一个池子，它去掉的是「比池子开得宽」的浪费，不保证额度；没有新增配置键。 / The plugin's `maxConcurrency` only ever bounded its own wave pool; the subagent pool belongs to the host, meters live children per subagent tree and **refuses** a start past its limit (`ACTIVATION_LIMIT_REACHED`) rather than queueing it, so a wider fan-out bought failed `agent()` calls, not merely slower ones. Each run now reads the ceiling once before the request is built (`subagentPoolCapacity` in `src/team-engine.ts`, which reads `capacityOf` through the injected engine's context) and the script takes the smaller of the two as its effective width; when the pool is wider, or the host publishes no ceiling at all, the request and the behaviour are byte-for-byte what they were (not even a new key appears). The report carries `poolCapacity` and `effectiveConcurrency` beside the unchanged configured `maxConcurrency` (the host's equality audit on the configured value is untouched), and the audit tail prints `pool=` / `effective=`. The cost: the clamp is a per-run snapshot, not a reservation — two runs under one root still share one pool — so it removes wasted width rather than guaranteeing capacity, and no config key was added.

- **不可达的块状态 `vetoed` 退休 / The unreachable `vetoed` block status is retired** — 类型与写入路径现在只接受 `open` / `accepted`，写入一行 `vetoed` 会被直接拒绝并报「必须是 open / accepted」；读路径仍然解析旧行，这类块计在 `progress.legacy` 而不是被计入一个永远为 0 的 `vetoed` 计数。 / The type and the write path now accept only `open` and `accepted`; writing a `vetoed` line is refused with "must be open / accepted". The read path still parses a legacy line and counts it under `progress.legacy` instead of an always-zero `vetoed` counter.

- **账本文件数不再自相矛盾 / The ledger file count no longer contradicts itself** — 接单台的账是 `blocks.jsonl` 与 `verdicts.jsonl` 两个行文件，加上观察者的 `heartbeats.jsonl` 共三个；`heartbeats-listen.jsonl` 是窄心跳监听器自己的第四个文件，同目录不同账。模块注释与 `docs/ARCHITECTURE.md` 现在都写全四个并说明归属，另加一条测试把该目录恰好四个 jsonl 钉住。 / The intake's own ledger is three files — `blocks.jsonl`, `verdicts.jsonl`, and the observer's `heartbeats.jsonl`; `heartbeats-listen.jsonl` is the narrow listener's fourth file, in the same directory but a different ledger. The module comments and `docs/ARCHITECTURE.md` now name all four and say who owns each, and a test pins the directory at exactly those four names.

### Fixed / 修复

- **主动取消的运行不再自己回来 / A run the caller cancelled no longer comes back on its own** — `resumeDecision` 原先只看 `run.status`，于是被调用方取消的运行（与「插件被卸载」「超时」一样只留一个 `cancelled`）在下一轮仍被当成故障重新驱动，把一个人已经决定停下的工作又跑一遍。现在它读已经落盘的 `run.cause`：值为 `cancelled`（调用方主动停止）时回答「不重驱」，并在理由里说清还剩几个任务没做完；`unloaded`、`timeout` 这类环境事故照旧可重驱，因为下一次机会可能就成。旧存档没有这个字段，缺 `cause` 时行为与今天一致（照旧重驱）——缺字段证明不了「有人按了停止」，宁可重驱，也不该悄悄埋掉没做完的活。 / `resumeDecision` used to look only at `run.status`, so a run the caller stopped — which leaves the same single `cancelled` as a plugin unload or a timeout — was driven again on the next round as if it were a fault, repeating work someone had already decided to end. It now reads the recorded `run.cause` and answers `none` when that value is `cancelled`, naming the unfinished count in the reason; environment accidents (`unloaded`, `timeout`) keep their re-drive, because the next attempt can succeed. Checkpoints written before the field existed carry no `cause`, and a missing cause keeps today's answer (`resume`): absence cannot prove that anyone pressed stop, so the conservative direction is the one that still re-drives instead of quietly burying unfinished work.

### Removed / 删除

- **没有调用方的恢复模块被删掉，文档不再暗示它能用 / The callerless resume tree is gone, and the docs stop implying it runs** — `src/resume/`（validator、restore policy、truncation、continuation、bridge）在生产路径上没有任何调用方：`src/` 里没有一处 import 它，只有四个测试和一个夹具 import。真正在用的恢复是 `findResumableCheckpoint → resumeDecision → resumeCarryover`（`src/checkpoint/wiring.ts`）：新 run 背着上一轮的 seed 重跑未完成任务，不是引擎级恢复。现在删掉整棵 `src/resume/`、`lib/resume/` 生成物、四个只测它的 spec 与 `test/fixtures/recovery/worker.mjs`，并把 `docs/ARCHITECTURE.md` 里相关段落改成今天的事实（含六个被删文件各自的一句话用途）。 / `src/resume/` — validator, restore policy, truncation, continuation and bridge — had no caller in the production path: no file under `src/` imported it and only four specs plus one fixture did. The resume that actually runs is `findResumableCheckpoint → resumeDecision → resumeCarryover` (`src/checkpoint/wiring.ts`): a new run starts with the previous run's seed and re-drives the unfinished tasks; there is no engine-level restore. The tree, its generated `lib/resume/` files, the four specs that only tested it and `test/fixtures/recovery/worker.mjs` are deleted, and the related `docs/ARCHITECTURE.md` sections now describe what the code does, including one line of purpose per deleted file.

## [1.2.6] - 2026-12-13

### Added / 新增

- **一页把两套协作机制的边界讲清楚 / One page that draws the boundary against the built-in team surface** — 新增 [docs/COMPARISON-AGENT-TEAMS.md](docs/COMPARISON-AGENT-TEAMS.md)：`dsh_workflow` 与 DSH 会话里的团队能力（共享任务、任务板、小队、子代理/workflow/ralph/schedule/goal）逐项对照，写明各自的强项、三处会互相打架的地方（家规禁走名单、共用同一个子代理并发池、两本账没有桥），以及按代价排序的改进项与可加的功能。每条结论带 `文件:行号`；本版真机跑过的一次运行与团队侧实测数据都记在文里，没测到的单列一节，不拿推断冒充实测。 / A new page, [docs/COMPARISON-AGENT-TEAMS.md](docs/COMPARISON-AGENT-TEAMS.md), compares `dsh_workflow` with the team surface a DSH session exposes — shared tasks, the task board, squads, and the `subagent`/`workflow`/`ralph`/`schedule`/goal primitives. It names where each is stronger, the three places they collide (the house-rule forbidden list, one shared subagent pool, two ledgers with no bridge), and lists improvements and candidate features ordered by what they cost a user. Every claim carries a `file:line` pointer; one real run and the live team-side probe are recorded in the page, and what was not measured is listed as not measured rather than inferred.

### 升级须知 / Upgrade notes

- 不用准备任何东西：没有配置键、schema、默认值或已存记录变化。 / Nothing to prepare: no config key, schema, default or stored record changes.

## [1.2.5] - 2026-12-13

### Fixed / 修复

- **升级卡不再冒充它读不到的结论 / The upgrade card stops claiming what it cannot read** — 宿主读不到发布列表时，卡片原先仍会印「最新发布 X」、把内部相位说成 `latest`、并列出安装命令与「贴到终端才算装好」。现在这一路只显示「已装版本 + 宿主这次没读到发布列表」，不出现任何编造的版本号、判定句、安装命令与刷新提示。 / When the Host cannot read the release list, the card used to print a "latest release" it had never been told, report the `latest` phase, and show an install command for an upgrade that does not exist. That path now shows the installed version and says the list was unread — no invented number, no verdict, no install order, no refresh note.

- **「刷新以激活新构建」只在真的装完之后出现 / The refresh note only follows a real install** — 这句原先只要相位是 `latest` 就显示，包括「宿主说你已是最新」这条什么都没装的路。 / The note used to appear whenever the phase was `latest`, including the path where the Host simply said you are on the newest release and nothing was installed.

- **发布包里不再带无关的天气模块 / An unrelated weather module no longer ships** — `lib/weather/nycweatherservice.*` 没有对应源文件、与本插件无关，却因 `files` 通配被带进 tarball。 / `lib/weather/nycweatherservice.*` had no source and nothing to do with this plugin, but the `files` glob shipped it anyway.

- **`lib/` 的校验现在真能抓到孤儿产物 / The `lib/` check now catches orphans** — 校验脚本原先在含 HEAD 产物的目录里构建，导致「提交里有、构建不产出」这条检查永远为空；现在构建前先清空该目录。 / The check used to build inside a tree that already held HEAD's `lib/`, so "present in HEAD's lib/ but not emitted" could never fire; the build directory is now cleared first.

- **文档与注释不再描述已删除的网关 / Docs and comments stop describing a deleted gate** — `docs/task-prompt-template.md`、`docs/ARCHITECTURE.md` 与 `src/intake.ts` 里关于「超长提示词会被拒绝」的说法改成了今天的事实（消息原样送达，预算只在派工时生效），并删掉两个零调用方的拒绝构造函数。 / The claims that an over-long prompt is refused are gone from the prompt-template page, the architecture page and `src/intake.ts`: a message reaches the model unchanged, and the budget bites where work is commissioned. Two refusals with no caller were deleted with them.

### Changed / 变更

- **安装说明给出可照抄的固定版本命令 / The install section gives a copy-paste pinned command** — README 现在同时给出跟随 `#main` 与固定 `#v1.2.5` 的两条 `dsh plugin add` 命令，并去掉了「等 PR 合并/等新 Release」这类已经过期的条件句。 / Both READMEs now show `dsh plugin add` for `#main` and for the pinned `#v1.2.5`, and the stale "once the PR lands / once a release is published" conditions are gone.

### 升级须知 / Upgrade notes

- 不用准备任何东西：没有配置键、schema、默认值或已存记录变化。 / Nothing to prepare: no config key, schema, default or stored record changes.

## [1.2.4] - 2026-12-13

### Fixed / 修复

- **子代理的标题、图片与真实结局重新写进进度页 / Foreign children get their title, pictures and real outcome again** — 1.2.3 的标题修复在真机上不生效：桥把自己的 `agent-start` 写进父会话后，宿主又把它当作事件回灌，于是桥把该子代理标成「已认领」；之后这个子代理的每一条事件（标题来源的 `subagent/catalog`、任务消息、图片、`turn/end`）都被这道检查挡掉，标题永远写不进去，行还经常被「会话销毁」路径收尾成失败。现在认领只用来挡住「别人家的孩子」：已经有自己行的子代理继续被翻译，catalog 也不再受认领状态影响。测试夹具改成和真机一样回灌插件自己写的记录，并新增一条按真机事件顺序（先把行建好、再收到 catalog 与任务消息）跑的回归测试——撤掉修复它立刻变红。 / The 1.2.3 title fix never fired on a real machine: after the bridge appended its own `agent-start` row, the host published that record back on the feed, which marked the child as claimed; every later event of that child (the parent's `subagent/catalog` that carries the label, its task message, its pictures, its `turn/end`) was then dropped by that check, so no title was written and rows were often settled as failed by the disposal path. Claiming now only skips someone else's child: a child that has a row of ours keeps being translated, and the catalog no longer consults the claim set. The test fixture now publishes the plugin's own records the way a real host does, and a regression test replays the real event order (row first, then catalog and task message) — it fails as soon as the fix is reverted.

## [1.2.3] - 2026-12-13

### Fixed / 修复

- **子代理在进度页显示真实任务标题 / Standalone subagent rows now show their real task titles** — 没跑工作流的会话，进度页的值班表以前全是「未命名任务」：子代理行建起来了，但标题记录一条都没写进去。两个原因：子会话的任务消息是三块拼起来的（`Agent lead sent a message: ` 前缀 + 真任务 + `Your final answer…` 后缀），旧抓取取到的是前缀；父会话自己记的 `subagent/catalog` 里明明有真短标题，桥却没读。现在主路读父会话的 `subagent/catalog`，任务消息只做兜底且先剔掉前后缀再取第一行；标题早到（行还没建）会先收下、行建好再补。旧会话当时就没写标题记录，升级后仍是旧样子，新起的子代理才会显示真标题。 / On sessions that never ran a workflow, the duty roster showed every foreign child as “Untitled task”: the rows were recorded but no title record ever landed. Two causes: a `subagent` child's incoming task message is wrapped in three blocks (an `Agent lead sent a message: ` lead-in, the real task, a `Your final answer…` trailer) and the old extractor returned the lead-in; and the parent session's own `subagent/catalog` already carries the child's short label, which the bridge never read. The bridge now reads the parent-side catalog first, falls back to the task message with the envelope stripped, and buffers an early title until its row exists. Sessions recorded before the upgrade keep their old rows; newly spawned children show real titles.

### Changed / 变更

- **Agent 协作说明展开为完整版本 / Agent instructions expanded to the full version** — AGENTS.md 从精简版展开为覆盖会话启动、仓库边界、云端 CI 优先、架构约束、安全红线、发版流程与收尾清单的完整版本，执行口径不变（仓库只跟代码、本地记忆不进 Git、CI 为准）。 / AGENTS.md expands from the pruned edition to the full version covering session startup, repository boundaries, cloud-CI-first verification, architecture invariants, security, release flow and the closing checklist; the working rules are unchanged (code only in Git, local memory stays local, CI is authoritative).

## [1.2.2] - 2026-12-08

### Changed / 变更

- **Agent instructions pruned to what checks cannot catch / 精简给 Agent 的说明，只留检查覆盖不到的** — 通过 18 次钉模盲测验证：小任务上多余的启动必读和复述 CI/配置的段落零加成。根说明从近 6.8k 压到约 4.2k，删掉的部分由 CI 与测试接管；上限数字改指源码，发布流程改指专门的发布文档。 / Verified by 18 pinned-model blinded runs: extra startup reading and prose restating CI/config bought nothing on small tasks. Root instructions shrink from ~6.8k to ~4.2k bytes, with CI and tests taking over the deleted parts; limit numbers now point at the source, release flow at the release guide.

## [1.2.1] - 2026-12-08

### Fixed / 修复

- **Migration guide bundle name corrected and pinned / 迁移指南包名修正并钉死** — the copy-paste YAML block told users to write the display title (`name: DSH Workflow`) into the slot the installer resolves as a package name, repeating the v1.0.1 activation breakage. The guide now shows the machine-readable name (`name: dsh-workflow`), and a new test fails if any YAML `name:` row in the guide ever drifts from `cordis.patch.yml` again. / 迁移指南里那段复制即用的配置让人把展示用的名字填进装机要认的位置（`name: DSH Workflow`），和 v1.0.1 那次装不上的毛病一模一样。指南已改回机器能认的名字（`name: dsh-workflow`），并新增一条测试：以后指南里任何 YAML `name:` 行再和 `cordis.patch.yml` 对不上，CI 直接变红。

## [1.2.0] - 2026-12-06

### Added / 新增

- **Configurable planner title language / 任务名称语言可配置** — choose to follow the active WebUI language, detect the dominant language in the user's request, or pin Simplified Chinese / English. Browser-derived locale is synchronized over the authenticated Host route without being written into the profile. Planner-generated titles are prompted to stay concise, and progress graph labels wrap to two lines while retaining the complete title for inspection. / 可选择跟随当前 WebUI 语言、按用户输入中的主要语言判断，或固定中文、英文。浏览器自动识别出的语言通过认证接口同步给宿主，但不会写入 profile。规划器会被要求生成简短任务名称；进度图标题最多显示两行，完整名称仍可查看。

## [1.1.0] - 2026-12-06

### Changed / 变更

- **三个会话开关挪进模型菜单 / The three session switches now live in the model menu** — 「自动续跑」「自动迭代」「启用workflow」以前画在输入框下面那条工具条上，现在改成模型菜单里的三行：点开输入框里的模型名，这三行就排在模型与推理选项之后、生活台账那一项之后，每行都带一句自己的状态（如「已关闭」或「已启用 · 每 60 分钟 · 还剩 10 轮」）。输入框工具条上的旧入口已经删掉，不是两个地方各画一份；会话标题菜单里的同一组开关保留，作为第二条路，改的仍是同一份会话设置。 / “Auto-continue”, “Auto-iterate” and “Enable workflow” used to be drawn in the strip under the message box. They are now three rows of the model menu: open that menu from the model name in the message box and the rows follow the model and reasoning controls, after the life-ledger item, each with its own state line (for example `Disabled`, or `Enabled · every 60 min · 10 rounds left`). The old entry in the composer strip is gone rather than duplicated, and the same three switches stay in the Session Header menu as a second way in, over the same session settings.

## [1.0.3] - 2026-12-05

### Added / 新增

- **进度页有了真实浏览器的排版验收 / The progress tab now has real-browser layout acceptance** — 以前只检查页面生成了什么字形和样式规则，看不出真实浏览器里有没有空白、文字溢出、卡片互相压住。现在 CI 会真的开一个无头浏览器，按手机、平板、桌面三种宽度，浅色和深色两种主题，等待、运行中、全部完成、失败、密集长标题、展开详情六种状态，共渲染 36 次并逐张截图，检查页面和流程图都在、状态文字和预期一致、页面没有横向溢出、流程卡片没有互相重叠。截图作为构建产物保留 7 天，可以直接下载来看。 / Earlier checks only inspected the markup and the CSS rules, so a blank area, overflowing text, or overlapping cards in a real browser went unnoticed. CI now starts a real headless browser and renders 36 combinations — phone, tablet and desktop widths; light and dark themes; waiting, running, completed, failed, a dense long-title workflow, and expanded task details — taking one screenshot per combination and checking that the page and graph render, the status text matches the fixture, the page does not overflow sideways, and no workflow card overlaps another. The screenshots are kept as a CI artifact for seven days. This is browser layout inside an isolated harness; it does not start DSH or load a profile, and a live DSH check remains a separate step.

## [1.0.2] - 2026-12-05

### Fixed / 修复

- **进度页不再一片空白 / The progress tab no longer stays empty** — 之前「进度」页对这个会话永远显示「这次会话还没有工作流进度」，哪怕工作流其实跑得好好的。原因是插件向界面注册进度数据用的名字，和界面把数据交给组件时用的名字差了一个大写字母：系统给的是 `useWorkflowProgress`，插件读的是 `useworkflowProgress`，于是每次都读空、退回空状态。现在按系统的命名读，进度页会照常画出任务卡、执行与检查的每一步。 / The “进度” tab always showed “这次会话还没有工作流进度” even while a workflow was running, because the name the plugin registered its progress source under and the name the renderer hands that source to a component differed by one capital letter: the host delivers `useWorkflowProgress`, the tab read `useworkflowProgress`, so every render fell back to the empty snapshot. It now reads the name the renderer derives, and the tab draws the task cards and each execute/check step again.

### Changed / 变更

- **测试改用宿主真实的名字 / Tests now use the host's real prop name** — 之前所有夹具都手写了那个小写属性，等于自己模拟了一个宿主不会给的接口，所以 CI 一直是通过的。夹具已改成真实名字，并新增一条测试，把「注册名 → 宿主给的名字」这条规则钉死；以后任何一侧改名都会让测试变红。 / Every fixture passed the lower-case prop in by hand, which simulated an interface the host never provides — that is why CI stayed green. The fixtures use the real name now, and a new test pins the registration-to-prop rule so renaming either half fails.

## [1.0.1] - 2026-12-05

### Fixed / 修复

- **重新启用不再报装不上 / Re-enabling no longer reports a failed install** — 之前那一版把展示用的名字写进了装机要认的位置，系统按那个名字去找包所以找不到，点启用就会失败。现在装机认的位置改回机器能认的名字，展示用的名字不动，你在页面上看到的还是原来的中文/英文名。 / The previous release wrote the display title into the slot the installer resolves as a package name, so activation looked for a package under that title, found nothing, and refused to enable. The installer slot now uses the machine-readable package name again; the visible title is unchanged.

## [1.0.0] - 2026-12-05

### Added / 新增

- **三个会话开关也能从菜单操作 / The three session switches are also available from the menu** — 「自动接着跑」「自迭代」「工作流开关」现在既能从输入框工具条操作，也能从会话菜单操作；两处控制同一组会话设置。 / “Auto-continue”, “Self-iterate” and “Workflow mode” can now be controlled from both the composer toolbar and the session menu; both entry points operate on the same session settings.
- **正式切换为 DSH Workflow 品牌 / Officially renamed to DSH Workflow** — 插件包名、插件身份与运行时标识统一为 DSH Workflow。旧安装需要按迁移指南切换插件配置、环境变量与本地 checkpoint/taskboard 目录；不要同时启用新旧两份插件。 / The package name, plugin identity and runtime identifiers now use DSH Workflow consistently. Existing installations must follow the migration guide for plugin configuration, environment variables and local checkpoint/taskboard directories; do not enable both old and new plugin entries at once. See `docs/MIGRATING-TO-DSH-WORKFLOW.md`.

- **The repository tracks code only; the local development memory stays local / 仓库只跟踪代码，本地开发记忆留在本机** —
  `.rsi/`, `docs/knowledge/` and `.cache/` left Git tracking: 3,208 files / 103.5 MiB of local development
  memory, run logs, screenshots and caches are kept on disk, ignored by Git, and archived outside the
  repository with a SHA256 manifest. `src/`, `lib/`, `test/`, `scripts/`, the build configuration and the
  user documents stay, and the release contract is unchanged. The three documents the tests read from the
  removed trees moved to `docs/TESTING.md`, `docs/DESIGN-progress-tab.md` and
  `docs/ACCEPTANCE-THREE-FRAMES.md`; the fixtures they need live under `test/fixtures/`. Changelog
  sections older than 0.13.0 are kept as an index; the full text stays in each GitHub Release and in the
  local archive.
  / `.rsi/`、`docs/knowledge/` 与 `.cache/` 退出 Git 跟踪：3,208 个文件、103.5 MiB 的本地开发记忆、
  运行日志、截图与缓存留在本机（已被忽略），并在仓库外保存了带 SHA256 清单的完整归档。`src/`、
  `lib/`、`test/`、`scripts/`、构建配置与用户文档全部保留，发布契约不变。测试原先从被移除目录读取的
  三份文档移到 `docs/TESTING.md`、`docs/DESIGN-progress-tab.md` 与 `docs/ACCEPTANCE-THREE-FRAMES.md`，
  所需夹具放在 `test/fixtures/`。0.13.0 之前的更新日志压缩成索引，完整正文留在对应的 GitHub Release
  与本地归档里。
- **结果和回执跟着界面语言走 / The result and its receipts follow the interface language** —
  进度页早就是中文了，可一次运行跑完之后，你拿到的结果却是英文的：最上面一行状态、`Objective:`、`Confirmed evidence:`、任务那几行、
  「还在跑」的提示，一直到整份技术记录，全都是一套只写了一种语言的模板。现在它们跟着界面语言出中英两版：中文界面下，状态是「部分完成」，
  任务是「已验证」/「未通过」，审计记录的标题和说明也是中文；任务编号、路由名、命令、路径和 `check=pass verify=pass` 这类机器记号
  两种语言下都原样保留，因为翻译过的命令就是错的命令。英文版逐字节和以前完全一样，所以旧会话的跨轮记忆照旧读得回来。
  / The progress page has been Chinese for a while, but what you got back after a run was English: the status line, `Objective:`,
  `Confirmed evidence:`, the task rows, the "still running" receipt, and the whole technical record — every one a template written for
  a single language. They now come in both, picked from the interface language: on a Chinese page the status reads 部分完成, the tasks
  read 已验证 / 未通过, and the audit trail's headings and labels are Chinese. Task ids, route names, commands, paths and machine markers
  like `check=pass verify=pass` stay verbatim in both, because a translated command is a wrong command. The English variant is
  byte-for-byte what it was, so cross-round memory in existing sessions keeps reading the reports it already holds.
- **子会话的开关不再吐英文 / A child session's switch no longer answers in English** —
  点进一个已经跑完的子会话、或者重新打开的历史会话，底部工作流开关以前报「模式服务没有回应：no live session <会话号>」：
  前半是中文模板，后半是宿主自己的英文诊断。现在这两种情况各自有一句中文——会话没在运行，所以开关读不到——会话号只留在宿主日志里。
  服务端同时把「请求里没带会话号」和「这个会话不在运行」分成两个错误码，客户端据此选文案，不再把宿主的诊断原串塞进中文句子。
  / A finished child session, and any session reopened from history, used to make the workflow switch print
  「模式服务没有回应：no live session <id>」 — a Chinese template around the Host's English diagnostic. Each case now has its own
  sentence in the reader's language, and the id stays in the Host log. The route separates a missing `sessionId` from a session that
  is not live, and the composer picks copy by that code instead of pasting the Host's message into a Chinese line.
- **`/workflow status` 不再印出本机的绝对路径 / `/workflow status` no longer prints this machine's absolute path** —
  状态答案里那个「可以接着跑」的文件，以前写的是完整路径（`/home/…`），等于把你的账号名和目录结构一起说出去，
  而这条答案又常被贴进反馈里。现在家目录写成 `~`，家目录以外的位置只留文件名，文件叫什么、能接着跑，都还看得见。
  / The resumable file in the status answer used to be printed as its full path, which handed out the account name and the
  directory layout in an answer that gets pasted into reports. It now reads `~` under home and only the file name anywhere else;
  the file, and the fact that the run can be resumed, are still visible.
- **还没开新会话时敲 `/workflow` 也会得到一句人话 / `/workflow` before a session exists now answers in plain words** —
  落地页还没有会话，`/workflow on` 以前只回一句「会话存不下插件记录」这种读者没法照着做的原因；现在直接说还没有会话、
  先发一句话再敲，并说清它要的是 on 还是 off。`/workflow status` 同理：以前在没有会话时会去扫全局存档，
  可能报出**别的会话**那一轮（还带着它的路径）；现在只说没有会话可报。
  / On the landing page there is no session yet, and `/workflow on` used to answer with a reason the reader cannot act on ("the
  session cannot persist plugin records"). It now says there is no session yet, to send a message first, and which direction it
  was asked for. `/workflow status` likewise: with no session it used to scan the global checkpoint directory and could report
  **another session's** run (with its path); it now says there is no session to report.
- **家规不再写进你的原话 / The house rules no longer go inside your own message** —
  开关打开后，那九行家规以前是接在你发的那句话后面一起交给模型的，所以你自己的提问在存档和会话记录里也带着它。
  现在家规走系统提示通道：模型照样每一轮都看得到三条自查和禁走名单，而你说的话原封不动，存下来也是原话。
  / With the switch on, the nine rule lines used to ride along with the message you sent, so your own words carried them into the
  model and into the saved conversation. The rule now travels through the system prompt: the model still sees the three
  self-checks and the forbidden list on every turn, and what you typed stays exactly as you typed it — in the request and on disk.
- 旧读新跳过 progress.flow.visit（旧版本读到新记录里不认识的行会跳过该行，不会整页失败；不要指望降级后新功能还能用）。
  / Old builds skip unknown new record rows (progress.flow.visit) instead of failing the read; do not expect new features to work after a downgrade.

## [0.13.73] - 2026-12-01

### Fixed / 修复

- **计划被打回时会说清是哪一项不合格 / A rejected plan now says which field broke** —
  以前规划出的任务只要有一处不合规，整份计划就被打回，理由只有一句「不是合法任务」，看不出是哪一项、也看不出为什么。
  现在报错直接点名字段和原因，还带着任务位置，例如 `wave 2 task 1: acceptanceCriteria is empty`、`task 3: title is longer than 120 characters`，
  拿到就能照着改。缺字段、写太长、列表里哪一项不合格，这几种情况分开说，因为改法不一样。
  / A refused plan used to come back with nothing but "not a valid task", so the message named neither the field nor the reason. The refusal
  now names the field and the reason and keeps the task position in front — `wave 2 task 1: acceptanceCriteria is empty`,
  `task 3: title is longer than 120 characters` — so the plan can be fixed instead of guessed at. A missing field, an over-long one, and a
  bad list entry stay distinct because each asks for a different repair.
- **代码检查警告清零 / The lint gate is back to zero warnings** —
  积压的代码检查警告这一版全部清掉（未使用的导入与变量、多余的展开、无必要的转义），只是把检查器一直提醒的东西收拾干净，行为没有任何变化。
  / The outstanding lint warnings are gone this release — unused imports and variables, redundant spreads, needless escapes. Nothing but
  cleanup the linter had been pointing at; behaviour is unchanged.

**升级须知：不用迁移任何东西。** / **Upgrade note: nothing to migrate.**

## [0.13.72] - 2026-12-01

### Fixed / 修复

- **活儿多的时候不再被"名额超上限"挡在门外 / Large runs no longer rejected for over-budgeting children** —
  以前任务一多，插件按最坏情况算出的代理名额会超过引擎硬上限，整轮活儿还没开始就被拒。
  现在名额自动封顶在引擎上限以内，活儿能正常跑起来。
  / The child-agent budget is now capped at the engine's own ceiling, so a big plan starts instead of being
  refused before it begins.
- **多任务的每一波各自把关，不互相踩 / Each wave is now gated on its own before the next one starts** —
  分批推进的活儿，每一波都要先把执行、验证、复核过完，才允许下一波动手，避免两波同时改同一处。
  / Every wave now finishes its execution, verification and review before the next wave begins.
- **进度页里带图的行，刷新后图不再丢 / A picture row no longer loses its image on the next update** —
  以前带图片的调用行在下一批事件重放时会丢掉图，现在图片跟着记录一起保住。
  / A call row that carries a picture kept losing it when the next batch of events replayed; the image now
  survives the update.

**升级须知：不用迁移任何东西。** / **Upgrade note: nothing to migrate.**

## [0.13.71] - 2026-12-01

### Fixed / 修复

- **会话面板的折叠按钮终于和它控制的内容连上了 / The session-panel disclosure buttons now point at the panels they control** —
  Run 和阶段的两个折叠按钮早就有「展开/收起」状态，却没有 `aria-controls`，读屏软件按下去只能听到状态变了，找不到改变的是哪一块。
  现在每个 Run 和每个阶段都有一份固定的 DOM id，按钮指向它，收起时目标容器仍然留在页面上、只是隐藏，指向不会落空。
  / The Run and phase disclosure buttons already announced expanded/collapsed but carried no `aria-controls`, so a screen reader
  could hear the state change without being able to reach the region that changed. Every run and every phase now owns a stable
  DOM id, the button points at it, and a collapsed target stays in the DOM as hidden so the reference never dangles.
- **成员状态不再被按钮名字盖掉 / A member's status is no longer swallowed by the button name** —
  成员行是一个带显式名称的按钮，「打开某某成员」这句名字覆盖了按钮里的文字，于是旁边那个「已完成/失败」读不出来。现在状态文字有自己的 id，用
  `aria-describedby` 挂到按钮描述上，按钮名字和视觉布局都不变。
  / A member row is a button with an explicit name, and that name overrode the button's own text, so the visible finished/failed
  state was never announced. The status text now has its own id and rides on the button as `aria-describedby`, leaving both the
  name and the layout as they were.
- **键盘用户能把焦点放到流程图上并横向滚动 / Keyboard users can focus the flow diagram and scroll it sideways** —
  窄屏下流程图靠横向滚动，但容器本身不能 Tab 聚焦，键盘用户进不去。现在外层滚动容器是 `role=region`、有可读名称、可聚焦，并带一条独立的焦点框；
  中英文名称都已补上。
  / On a narrow window the diagram scrolls sideways, but the container could not take keyboard focus, so keyboard users could not
  scroll it. The scrolling container is now a `role=region` with a readable name, `tabIndex=0` and its own focus ring in both
  languages.
- **会话面板的按钮有了看得见的键盘焦点 / Session-panel buttons now show a visible keyboard focus ring** —
  这三个按钮原来只有内联样式，宿主的重置样式可能把键盘焦点吃掉。现在面板根节点注入一条严格限定在面板内 button 的 `:focus-visible` 轮廓，
  面板外的控件不受影响。
  / Those buttons carried only inline styles, so the host reset could swallow the focus indicator. The panel root now injects a
  `:focus-visible` outline scoped to buttons inside the panel; controls outside it are untouched.
- **窄屏设置页的路由行不再挤成一团 / Settings route rows no longer crush together on a narrow screen** —
  一条路由行里有序号、Provider、Model、并发上限和删除按钮，窄屏下全挤在一行，输入框被压得很窄。560px 以下现在允许换行：Provider 和 Model 各占半行，
  并发上限与删除按钮落到下一行。
  / A route row holds an index, Provider, Model, a concurrency cap and a remove button; on a narrow window they were squeezed into
  one line and the inputs shrank. Below 560px the row wraps: Provider and Model keep half a row each, and the cap and remove
  button move to the next line.
- **设置页的无效输入现在会告诉辅助技术「这个字段不对」 / Invalid settings inputs now tell assistive technology they are invalid** —
  模型为空、并发上限越界时输入框会变红，但没有 `aria-invalid`，读屏只知道红了看不见。现在模型控件与并发控件在自身无效或所属路由被标记为无效时都带上
  `aria-invalid`。
  / An empty model or an out-of-range cap turned the field red without `aria-invalid`, so the colour was the only signal. The model
  and concurrency controls now carry `aria-invalid` when the field itself is bad or its route is marked invalid.
- **设置页的开关变化会被主动播报 / Settings switches now announce their effect** —
  顶部的会话默认状态会随开关实时更新，但只是一段普通文字，读屏不会主动说。现在它是 `role=status` 的温和播报区，颜色与排版不变。
  / The session-default status at the top of the settings page updates as switches move but was plain text, so nothing was
  announced. It is now a polite `role=status` live region with the same colour and typography.
- **进度服务出问题会被立刻播报 / Progress-service failures are announced immediately** —
  进度服务没提供或启动失败时页面会提醒，但普通段落不会主动播报。现在服务失败用 `role=alert` 的强播报，服务不可用用温和播报，两种都整段更新。
  / When the progress service is missing or failed, the settings page showed a notice that a screen reader never announced. A
  service failure is now an assertive `role=alert`; an unavailable service is a polite status. Both update atomically.
- **流程图按钮的名字带上了节点状态 / Progress node buttons name their state** —
  节点状态原来只挂在外层列表项上，真正可聚焦的按钮读不出「等待/执行/完成」。现在节点名称、徽标和状态合成一份可访问名称，同时放在列表项和按钮上。
  / The node's state used to live on the outer list item only, so the focusable button could announce the label and badge but not
  whether the node was waiting, running or done. Label, badge and state now form one accessible name carried by both the row and
  the button.
- **当前正在跑的节点被标成当前步骤 / The running node is marked as the current step** —
  只有一个运行中的节点会带 `aria-current="step"`，其余节点不带，读屏能直接跳到进度所在的位置。
  / Exactly the one active progress node now carries `aria-current="step"`; every other node omits it, so a screen reader can jump
  straight to where the run currently stands.
- **设置页的无障碍与主题一致性修了一轮 / A round of settings accessibility and theme-consistency fixes** —
  常规设置字段用真实 label 关联，开关、数字输入、模板文本框和枚举控件都有稳定的可访问名称；Provider / Model / 并发上限带上了角色、行号和字段上下文，
  增删按钮的名字不再重复；路由行改用组件层稳定身份，删掉中间一行不会重建后续行，身份也不会写进配置；设置页颜色改用语义 token，路由控件与文本框补齐
  悬停、键盘焦点和禁用样式。
  / Ordinary settings fields are tied to real labels; switches, number inputs, template boxes and enum controls have stable
  accessible names; Provider / Model / cap carry role, row number and field context, and add/remove names no longer repeat; route
  rows use a component-level stable identity so removing a middle row does not remount the rows after it and the identity never
  reaches the config; settings colours use semantic tokens, and route controls and text boxes gain hover, focus and disabled states.
- **会话面板的长名字可以用鼠标看全 / Long session-panel labels are readable on hover** —
  Run 标题、阶段名、阶段任务数、阶段状态、成员名、成员状态和 Run 状态都带上了完整的 `title` 文本；单行省略和面板尺寸不变，DOM 文本仍然完整。
  / Run title, phase name, member count, phase status, member name, member status and run status all carry the full text as a
  `title`. The single-line ellipsis and panel size are unchanged, and the DOM text stays complete.
- **进度页的浏览器折叠改成索引查找 / Progress folding in the browser now uses indexed lookups** —
  重复成员检查、图片行查找、完成查找和结算对账不再反复扫成员数组，而是按序号索引和去重集合查。这是第一块性能改动，不是全仓库重写；
  没有跑前后基准，因此不声称提速 2 倍。新增 512 个成员的逐事件回归测试。
  / Duplicate member checks, image-row lookup, completion lookup and settlement reconciliation no longer rescan the member array;
  they use a sequence index and a dedupe set. This is a first performance slice, not a repository-wide rewrite; no benchmark was
  run, so no speedup is claimed. A 512-member event-by-event regression test covers it.
- **进度更新改为逐事件增量应用 / Progress updates are applied incrementally per event** —
  实时更新处理器不再重建历史再整段重放，而是逐事件改一份写时复制的状态：成员表、结算表和违规去重集合各就各位，Guardian、计划更新、图片、总结与结束都直接处理。
  已有快照不会被后续事件改写。新增增量与批量折叠的一致性对照，以及防止整段重放回到更新处理器的源码守卫。
  / The live update handler no longer rebuilds history and replays a full fold; it applies each event to copy-on-write state with a
  member map, a settlement map and a violation set, handling Guardian, plan updates, images, summary and run-end directly.
  Already-published snapshots are never mutated by later events. Per-event parity against the batch fold and a source guard
  against full replay returning are both in the tests.
- **同时安装两个插件不会再互相踩 / Two concurrent installs no longer trample each other** —
  安装的「读状态→装→回读→回滚」整段事务现在按插件管理器串行化，读不出已装状态时的失败关闭守卫保留。新增一个确定性的并发安装回归测试。
  / The whole read / install / read-back / rollback transaction is now serialized per plugin-manager instance, keeping the
  fail-closed guard for an unreadable installed state. A deterministic concurrent-install regression test covers it.

### Changed / 变更

- **新增一份 UI 专项审查记录 / A UI audit record is added** —
  设置页、会话任务面板、流程图与样式的 12 项问题被逐条记到 `docs/knowledge/evidence/ui-audit-2026-12-01/`，上面大部分修复都对着这份清单做。
  / Twelve settings, session-panel and visual issues are recorded under `docs/knowledge/evidence/ui-audit-2026-12-01/`;
  most of the fixes above work from that list.

## [0.13.70] - 2026-12-01

### Fixed / 修复

- **后台受理回执不再让首次响应崩掉 / A background-run admission receipt no longer breaks the first response** —
  主工具现在一接到后台运行申请就先回一张「受理回执」，渲染器却还按旧格式等一份完整报告，读到回执里没有的字段就当场失败。
  现在回执按运行状态渲染；运行落定没有报告时给安全兜底，带报告时照常渲染已验证报告。
  / The primary tool now answers a background admission with an immediate receipt, but its renderer still expected a full
  workflow report and crashed on fields the receipt does not have. The receipt now renders as a run status; a run that
  settles without a report shows a safe fallback, and a validated report still renders when the view carries one.
- **/workflow status 不再看错检查点 / /workflow status no longer reads the wrong checkpoint** —
  状态读法以前先按目录顺序切出前 24 条再按修改时间排，新写的检查点可能刚好被切在外面，于是报出旧状态；
  会话过滤时还可能接受没有会话号的旧检查点，把别的会话的状态算进当前会话；两个运行同时写时，
  状态行还可能把运行 A 的检查点配到运行 B 的名字和任务上。现在检查点查找按最新修改时间扫描，
  会话过滤拒绝无会话号的旧检查点，并且绑定到日志里最新运行的运行号。
  / The status reader used to slice the first 24 directory entries before sorting by time, so a fresh checkpoint could
  fall outside the slice and stale state got reported; a session filter could also accept a legacy checkpoint with no
  session id and count another chat's state; and with two runs writing at once, a status line could pair run A's
  checkpoint with run B's name and tasks. Checkpoint lookup now scans newest-first by mtime, rejects session-less legacy
  checkpoints under a session filter, and binds to the journal's latest run id.
- **已装版本读不出来时，更新失败关闭 / Update fails closed when the installed version cannot be read** —
  更新接口以前把「读不出已装清单」当成「没装」，于是还会继续去装，可能顶掉一个版本其实查不出来的旧安装。
  现在读不出时直接回 503 update/current，不再调安装；清单能读且确实为空时照常允许首装。
  / The update route used to treat an unreadable installed-bundle list as "not installed" and still reach install,
  racing or replacing an install whose current version could not be verified. It now fails closed with 503
  update/current when the list cannot be read; a readable empty list still allows a genuine first install.
- **超过 Node 计时上限的期限照样到点执行 / Deadlines past Node's timer ceiling still fire on time** —
  运行期限是任意非负安全整数，但只要比 Node 的一次性计时上限（2^31−1 毫秒）大一点点，代码就把它当成不限时，
  于是配置的期限被悄悄违反。现在期限拆成合法计时片照常执行；0 仍然明确表示不限时。
  / A run deadline is any non-negative safe integer, but the runner only armed it up to Node's 2^31−1 timer ceiling;
  just above that it silently treated the deadline as unlimited. The deadline is now split into legal timer slices and
  still enforced at the requested time; 0 remains explicitly unlimited.
- **恢复检查点经过一次存档不再自己变坏 / A resume checkpoint no longer fails its own check after a save** —
  检查点摘要以前把值为 undefined 的字段也计入，这些字段落盘时会消失，于是没改过的检查点经过一次 JSON 往返
  就可能过不了自检，被报成损坏。规范化器现在按 JSON 语义跳过 undefined 字段，与任务板和实际存档表示一致。
  / The checkpoint digest used to include object fields whose value was undefined, which vanish when the file is written,
  so an unchanged checkpoint could fail its own integrity check after a JSON round-trip and be reported corrupted.
  The canonicalizer now follows JSON semantics and omits undefined fields, matching the taskboard canonicalizer and
  the stored form.
- **引擎登记窗口里完成的外来子代理不再从进度里消失 / A foreign child finishing inside the engine-claim window no longer vanishes** —
  子代理桥以前在父运行有引擎登记进行中时，把未知子代理的每个事件都丢弃，以免和引擎自己的认领撞车；
  可要是某个真正外来的子代理整个生命周期（开始→图片/工具结果→结束）都落在这个窗口里，它就从父进度视图里彻底消失。
  现在窗口开着时只缓冲必要的生命周期和图片事件，窗口一关：被引擎认领的照常丢弃，真正外来的按正常桥路径回放，
  已销毁的缓冲子代理退役不再冒成幽灵行；缓冲区按单个子代理和总数量都有上限，不是转写缓存。
  / The foreign-child bridge used to drop every event from an unknown child while the parent had an engine claim in
  flight, to avoid racing the engine's own claim; but a genuinely foreign child whose whole lifecycle
  (start → image/tool result → end) happened inside that window vanished from the parent progress view. The bridge now
  buffers only the essential lifecycle and image events while the window is open; when it closes, engine-claimed
  children are dropped safely, genuinely foreign children are replayed through the normal path, and disposed buffered
  children are retired so they cannot reappear as ghost rows. The buffer is bounded per child and by child count, so it
  is not a transcript cache.
- **任务板不再抢走还活着的写者锁 / The taskboard no longer steals a live writer's lock** —
  任务板锁以前只看 mtime 年龄就认定写者已崩；一次合法的「读→改→写」若超过 lockStaleMs，就可能被另一进程当成被抛弃，
  删掉活锁去抢写，和第一个进程的整体重写赛跑，造成丢失更新。锁文件本来就带属主 PID，现在过时判定先查这个 PID
  是否还活着，活着就保留锁，哪怕 mtime 很旧。
  / The taskboard lock used mtime age alone to declare a writer crashed; a legitimate read→mutate→persist longer than
  lockStaleMs could be treated as abandoned, and another process would delete the live lock and race the first writer's
  whole-file rewrite, losing updates. The lock already stores the owner PID, and the stale check now verifies that PID
  is still alive before reclaiming; a live PID keeps the lock even with an old mtime.
- **重载后旧循环不再偷听会话事件 / A stale loop no longer listens after reload** —
  循环启动时直接在宿主上挂 session-stop 和 session-archived 两个监听，却丢掉了返回的取消器；插件重载后旧循环实例
  可能还订阅着，于是会话停止/归档时新实例之外又跑一遍过期清理。现在两个监听装进 effect，effect 释放时两个取消器都会被调用。
  / installLoop attached session-stop and session-archived listeners straight to the host but discarded the disposers;
  after a reload the old loop instance could stay subscribed and run stale cleanup alongside the new one. Both listeners
  now install inside an effect, and both disposers are called when it is disposed.

## [0.13.69] - 2026-11-30

### Fixed / 修复

- **子代理满员时，正在跑的那行不再被挤掉 / A full roster no longer evicts a child that is still running** —
  以前「子代理」的行数一到上限，就把最早的那行顶掉，哪怕它还在跑，它的图、它的收尾也跟着断了。
  现在只有已经收工或已经结束的行才让位；正在跑的保住位置，新来的等有空位再由它后来的事件补进来。
  / The roster used to push out its oldest row at the cap even when that child was still working, which cut off
  its pictures and its ending. Only a settled or finished row is retired now; running children keep their
  place, and a newcomer is admitted once a slot frees up.
- **块预览跨会话也有总数上限，内存不再一直涨 / Block previews are now capped across sessions** —
  单个会话里的预览早就有上限，但会话一多，总数没有天花板，越开越占内存。现在全机最多留 256 条，
  超出就按最早的一条让位；过期没用的预览照旧留到这一刻，所以「预览已过期」的提示还在，
  真被让位的那些才会变成「找不到预览」。
  / Previews were capped per session but not in total, so many sessions kept growing the process-wide map.
  A global cap of 256 now retires the oldest entry; expired previews are still kept until then, so
  "preview expired" still reports as before, while evicted ones report as not found.
- **已经判为卡住的任务，重复下令不会再被派一次 / An already blocked task is no longer blocked a second time** —
  同一个任务已经停在「卡住」，再对它下同样的令不再被默默接受，而是当场说明它已经卡住了、
  想重试得先把它重新指派回待办。以前这条令会悄无声息地通过，看着像处理过，其实还卡在原处。
  / Sending the same order at a task that already sits at blocked is refused outright instead of silently
  passing; the refusal says to reassign it back to pending before another attempt.
- **缓存吃紧时，正在跑的那场运行不会从记录里掉出去 / A live run no longer falls out of the record cache** —
  翻译层按最近使用记住每个会话的运行状态，缓存满了就按最旧淘汰，被淘汰的可能正是你正在看的那场。
  现在只有已经收工的会话才当牺牲品；还有活跑着的会话被钉住，晚到的子代理仍然归到那场父运行下面，
  不会另起一条孤零零的行。
  / The translation layer caches recent conversation state by recency and used to evict the oldest even when
  a run was still live there. Finished conversations are the only ones sacrificed now; a conversation with
  work in flight is pinned, so a late foreign child still lands under its parent run, not on its own row.

- 旧读新跳过 progress.flow.visit（旧版本读到新记录里不认识的行会跳过该行，不会整页失败；不要指望降级后新功能还能用）。
  / Old builds skip unknown new record rows (progress.flow.visit) instead of failing the read; do not expect new features to work after a downgrade.

## [0.13.68] - 2026-11-29

### Fixed / 修复

- **调用不再占会话：工作流只许后台跑 / Workflow runs now run in the background only** —
  调一下立刻返回运行号，活儿在插件后台接着跑，主会话马上空出来随时能聊；进度页照常实时看，
  新增一个查询口按运行号看状态和结果。插件卸载时把还在跑的后台活儿取消干净，不留无主工作。
  / Calling the workflow tool now returns a run id immediately while the work continues in the
  plugin's own background; the conversation stays free. A status query reads state and report by
  run id, and unloading the plugin cancels active runs so nothing is left ownerless.
  **升级须知：不用迁移任何东西。** / **Upgrade note: nothing to migrate.**
- **外面开的子代理不再记成两行 / A child started outside the engine is no longer recorded twice** —
  引擎登记自己的工人后，翻译层不再给它另写一行翻版；真正外来的子代理照常成行。
  / Once the engine claims its own worker, the translation layer no longer writes a duplicate row;
  genuinely external children still get their row.
- **失败的任务重跑，卡立刻变蓝 / A retried task turns blue the moment its retry starts** —
  以前任务失败变黄后，重跑开始了卡片还黄着，看不出在重跑；现在重跑一开工就变回蓝色"在干"。
  / A failed card stayed yellow through its retry; now it turns doing-blue as soon as the retry starts.
- **进度页实时上屏 / The progress page updates live** —
  子任务开工、完成、没过、重跑，页面马上跟上，不用手动刷新；插件侧增量化路径与全量重放逐事件零分歧。
  / State changes reach the page immediately without a manual reload; the incremental live path and
  full replay agree on every event.
- **没跑插件的会话不套插件骨架 / Sessions that never ran the plugin no longer get its skeleton** —
  起点/规划/汇总/验收/终点、步数、验收三格、"未通过"裁定只在插件真跑过时画；没跑过就只画值班表——
  每个子代理一行，在干/干完/没过三种状态，图与调用点开可看。
  / The workflow skeleton, step counters, acceptance grid and verdicts render only for plugin runs;
  other sessions show a plain duty roster of external children with running / done / failed.

### Added / 新增

- **工作流开关=家规 / The workflow switch is now a house rule** —
  开关打开，插件往会话挂长期规矩：动东西、超一步、要验收的活儿必须走本插件（后台跑）；
  一句话问答、闲聊、顺手小改不走；自带团队协作、共享任务板、裸子代理在禁走名单上。
  开关还带事后查岗：家规开着却绕开工作流干多步活，进度页记违规亮出。关了就回到点名才用。
  / With the switch on, the plugin mounts a standing rule: multi-step work that touches things,
  spans steps or needs acceptance must run through this plugin in the background; one-line answers,
  chat and tiny fixes don't. The built-in team tools are on the forbidden list, and bypassing the
  workflow while the rule is on is flagged as a violation on the progress page. Switch off returns
  to opt-in usage.

- **同一个子代理只显示一行：修掉引擎和外部翻译层的双记竞态 / One row per subagent: fixed the double-record race between the engine and the external bridge** —
  子代理抢在引擎登记之前说出第一句话时，过去会同时出现一条自己的工作行和一条「子代理」失败行。现在引擎开口期间翻译层会等登记落地，真正外来的子代理照常显示。
  / When a subagent's first event beat the engine's own claim, the panel used to show both the engine's row and a
  failed "external subagent" row. The bridge now holds unknown children while an engine spawn is in flight; genuinely
  foreign subagents still get their row.

- **dsh_workflow 只后台跑：调用立刻返回运行号，跑完用 dsh_workflow_status 取结果 / dsh_workflow now runs only in the background** —
  以前调一次要把整轮跑完（实测 12 分半），会话被占住没法说话。现在调用立刻返回一个运行号（`wfg-…`），
  活儿在插件自己的后台继续跑，主会话马上空闲；进度页照常实时显示。跑完用新工具 `dsh_workflow_status`
  （带运行号；可选用 `wait_ms` 等一会儿）读状态与报告。取消只跟插件走：卸载/停用会取消活跃后台运行并清掉记录，
  不再有前台/后台两种模式。
  / A call used to own the whole run (12½ minutes measured) and kept the conversation busy. It now returns a run id
  (`wfg-…`) immediately; the work continues in the plugin's own background, the conversation is free, and the progress
  panel stays live. Read the state and report afterwards with the new `dsh_workflow_status` tool (pass the run id; an
  optional `wait_ms` waits a bounded time). Cancellation follows the plugin only: unloading it cancels the live runs and
  drops their records. There is no foreground mode any more.

- 旧读新跳过 progress.flow.visit（旧版本读到新记录里不认识的行会跳过该行，不会整页失败；不要指望降级后新功能还能用）。
  / Old builds skip unknown new record rows (progress.flow.visit) instead of failing the read; do not expect new features to work after a downgrade.

## [0.13.67] - 2026-11-29

### Fixed / 修复

- **汇总不再提前亮 / The summary no longer lights before it ran** —
  还没有任何汇总/收工记录时，汇总、验收、终点都停在「未开始」；读者站位留在真正在跑的那张任务卡上。
  别的入口开的子代理那一行（`子代理`）照画，但不再替任何格子着色、不再抢站位、不再触发卡住句。
  / With no summary or close record yet, 汇总 / 验收 / 终点 stay 「未开始」 and the reader's place stays on the
  task that is actually running. A foreign child's row is still drawn, but no longer colours a box, takes the
  reader's place, or raises the stuck line.
- **点节点不再把页面顶跑，调用在流程图下方展开 / Opening a node no longer scrolls the page** —
  以前点规划或子任务，页面会被滚到调用栏顶上、流程图被顶出屏幕。现在点击不动页面：调用栏就在流程图下面按内容自己展开，
  读者的位置和流程图都留在原处。
  / Tapping 规划 or a task used to scroll the page onto the calls sheet and push the figure off screen.
  Now a click never scrolls: the calls sheet opens below the figure at its own height, and both the
  reader's place and the figure stay where they were.

- 旧读新跳过 progress.flow.visit（旧版本读到新记录里不认识的行会跳过该行，不会整页失败；不要指望降级后新功能还能用）。
  / Old builds skip unknown new record rows (progress.flow.visit) instead of failing the read; do not expect new features to work after a downgrade.

## [0.13.66] - 2026-11-29

### Fixed / 修复

- **守卫收成右上角一个正方形，不弹窗不压任务 / The Guardian is now one square in the header's top right** —
  守卫的整个脸就是右上角一个 14px 正方形（无棱角，圆角 0），脸的颜色就是状态：看着是绿色，
  取消是琥珀色，没设超时守卫是灰色。它是标记不是按钮，点它页面一字不变；底部不再撑大长条压任务卡。
  / The monitor's whole visible surface is one 14px square with no radius and no border; its face is the
  state colour. It is a mark, not a button — no click opens a block and nothing presses on the task cards.
  **升级须知：不用迁移任何东西。** / **Upgrade note: nothing to migrate.**
- **说明书默认收起，只留一个问号 / The legend now folds away behind one question mark** —
  点开节点后底下那五句（亮线/暗线/进度/验收/暗点）默认不再摊开，只露一个「?」；想看再点开。
  / The five-sentence legend is a folded box by default; only the "?" shows until opened.

### Added / 新增

- **验收拆成三格：账面验+真机验+用户视角验，真机不过不发版 / Acceptance is now three checks with a real-machine gate** —
  验收卡原来五颗匿名灯改成三格带名点：账面验（检查+复核+对账折一起）、真机验、用户视角验。
  真机格红了，验收整体就是红的，哪怕运行自己已经做完。
  / Acceptance was five anonymous lights; now three named checks (ledger / real-machine / user-perspective).
  A failed real-machine check fails acceptance even when the run itself completed.

### Added / 新增

- **进度页也能看到别的入口开的子代理，以及它出的图 / The progress page now shows subagents opened by other entrances, with the pictures they made** —
  A child started by the `subagent` tool, an agent team, or a skill's headless run used to live only in
  its own session, so the page stayed empty while work was running. A translation layer now listens to
  the global session feed and turns that child's start, pictures and end into one "子代理" row in
  the parent conversation: joined into the workflow run the reader is already watching when there is
  one, otherwise its own small run. The pictures it rendered are drawn as thumbnails under that call
  row. Children this plugin's own engine opened are skipped, so one call never shows twice, and a
  conversation with no such child keeps exactly the page it had.
  / 别的入口（`subagent` 工具、Agent Teams、技能里的无头 agent）开的子代理，以前只活在它自己的会话里，
  页面看着空、其实活儿在跑。现在加了一层翻译：监听全局会话事件，把这个子代理的开工、出图、收工，译成父会话
  进度页里的一行「子代理」——父会话有正在跑的工作流就并进去当一行，没有就给它自己开一小段；它出的图以
  缩略图挂在那条调用行下面。本插件引擎自己开的子代理会被跳过，不会重复成两行；没有这类子代理的旧会话，页面
  跟原来一模一样。

- 旧读新跳过 progress.flow.visit（旧版本读到新记录里不认识的行会跳过该行，不会整页失败；不要指望降级后新功能还能用）。
  / Old builds skip unknown new record rows (progress.flow.visit) instead of failing the read; do not expect new features to work after a downgrade.

### Changed / 变化

- **每张任务卡换成三步进度条，任务做完就满格 / Each task card now carries a three-step bar that reads full when the task ends** —
  The six dots (plan / execute / check / review / accept / summarize) are gone from the card: it
  now draws one small block per step the task really walked (执行 → 检查 → 复核), green when that
  step finished, blue while it runs, grey before it starts. A step the task never walked is not
  drawn once the task settles, so a finished card is full instead of half-lit — the operator's
  2026-11-29 report. 规划 / 验收 / 汇总 keep their own boxes on the page; 验收 keeps its five checks.
  / 任务卡不再画六盏灯，改成用户要的三步小方块进度条（执行→检查→复核）：一步绿一步、进行中蓝色、没开始灰色；
  任务结束后不再画它没走过的步，所以做完就是满格，不会永远半亮。规划／验收／汇总仍各有自己的盒子，验收仍带五验。
- **点规划列出全部子任务进度，点子任务同时看进度和调用 / Tapping the plan lists every task's progress, and a task opens its progress with its calls** —
  The 规划 capsule opens a list of every task card — its name, its state word and the same bar the
  card draws — instead of only its own calls. Tapping a task card opens that task's bar and its
  calls together. / 点规划不再只开它自己的调用，而是列出全部任务卡的进度（名字、状态词、同一条进度条）；
  点子任务时进度条和调用一起展开。
- **调用栏拉高到输入框上沿 / The calls bar now reaches the input box's top edge** —
  The opened calls are measured to the visible column above the composer and scrolled so their
  bottom edge rests on the composer's top edge (0 px gap measured at 390 and 1440), instead of
  the old 240 px cap. / 摊开的调用按“输入框以上的可见栏高”测量并滚动到位，底边正好压在输入框上沿
  （390 与 1440 实测间距 0），不再卡在旧的 240 px。

## [0.13.65] - 2026-11-29

### Fixed / 修复

- **进度页不再整页变色闪烁 / Progress page no longer flashes full-page color** —
  之前整页铺蓝一闪一闪、任务做完又整页变绿盖住字，是状态颜色从小块里“跑”出来染了整页。现在颜色收回各自的小块：守卫颜色只在右上角小方块里，任务颜色只在任务卡上，整页保持白底。
  守卫平时只在右上角小方块（绿=看着呢），点开才看详情；底部不再有常驻大块。
  / Status colors escaped their badges and painted the whole page (blue flash, green cover). Now each color stays inside its own badge: Guardian color in the corner badge, task color on the task card, page stays white. Guardian rests as a corner badge, click for details, no bottom block.
  **升级须知：不用迁移任何东西。** / **Upgrade note: nothing to migrate.**

### Added / 新增

- **Progress panel shows the whole task list up front, status as lights / 进度面板开局即列出全部任务，状态收进灯光** —
  The run announces its plan once before the first worker starts, so every planned
  task gets a card immediately (pending grey) instead of appearing only when its
  worker runs. Execute / check / review steps no longer open branch rows; they
  light the six status dots on their own task card (blue doing, green done, grey
  pending). Old sessions without an announcement render exactly as before.
  / 任务开跑前先宣布一次完整计划，每个计划任务立刻有卡（灰色待办），不再等到
  轮到它才出现。执行／检查／复核不再展开分支行，只点亮各自任务卡上的六灯
  （蓝=进行中，绿=已完成，灰=待办）。没有宣布记录的旧会话保持原样。

### Changed / 变化

- **Progress event whitelist grows from 9 to 10 (plan-announce) / 进度事件白名单由 9 项增至 10 项** —
  `PROGRESS_EVENT_TYPES` gains `plugin:dsh-workflow/progress/plan-announce`
  (typed side, client mirror, and the two frozen pin lists). Requires explicit
  sign-off; the two freeze specs go red until their pin lists are extended.
  / 白名单新增计划宣布事件（类型侧、客户端镜像、两处冻结钉子同步加一项），
  需显式批准；冻结测试在钉子同步前会变红。

## [0.13.64] - 2026-11-28

### Added / 新增

- **Interrupted child runs are detected and re-driven on resume / 断流的子任务可被识别并在续传时重跑** —
  Resume now detects three truncation classes when a child run was cut off mid-stream —
  an error-closed turn with partial output (`turn-error`),
  a repeated or reversed reasoning-stream index (`reasoning-index-anomaly`),
  and a `completed` stop word over a visibly incomplete payload
  (`stop-false-normal`: missing required structured result, explicit truncation
  marker, unclosed code fence, or unclosed JSON container) —
  and re-drives the cut task (`interrupted` + `redrive`, artifacts kept, never replanned).
  A `completed` mark proven cut counts as a false normal; a `gated` task is immune.
  Detection is pure, synchronous and bounded (4k-char tail window, 400-event window).
  / 续传现在能识别子任务被中途切断的三种情形——报错结束但已有部分产出、推理流序号重复或倒退、
  报完成但载荷明显半截（缺结构化结果、截断标记、未闭代码围栏或 JSON 容器）——
  并把被切断的任务重跑（记为中断＋重跑，保留已有产出，不重新规划）。
  被证明半截的"已完成"记为误报完成；人工门控任务不受影响。检测是纯同步有界扫描。

## [0.13.63] - 2026-11-28

### Changed / 变化

- **守卫提示搬进右上角小方块，进度页更清爽 / Guardian badge moves to the corner, progress page breathes** —
  以前进度页底下有一大排守卫信息，占地方。现在它搬到右上角，变成一个 14 像素的小方块：平时只显示一个颜色（绿=看着呢），点一下才展开看详情（存活判断、处置记录都在）。任务列表能多看两三行，不用来回翻。
  以前的大块代码按功能拆成了小块，修显示不用碰流程，修流程不用碰显示，以后改起来更稳。
  **升级须知：不用迁移任何东西——没有设置、存储格式或默认值变化；变的只是守卫信息摆在哪、代码分了几个文件装。**
  / The Guardian monitor used to sit at the bottom of the progress page as a big block. Now it lives in the top-right corner as a small 14px badge: just a color at rest (green = watching), click to expand for details (liveness budget, disposition records). The task list shows two or three more rows without scrolling.
  The client bundle and workflow script were also split into smaller files by feature, so display fixes no longer touch flow logic and vice versa.
  **Upgrade note: nothing to migrate — no setting, stored format or default changed; only where the Guardian info sits and how the code is filed.**

## [0.13.62] - 2026-11-27

### Fixed / 修复

- **Progress records travel on the plugin channel, sessions reopen / 进度记录走插件通道，会话重开不再中毒** —
  The nine progress and Guardian facts now move as `plugin:dsh-workflow/progress/*` plugin records
  (ignorable) instead of `tool-workflow/*` session events; the harness refuses a log with an
  unknown non-ignorable type, which poisoned two real sessions so they could not reopen.
  Readers accept both names, so old logs still fold and new runs never re-poison.
  **Upgrade note: nothing to migrate — no setting, stored format or default changed; only which channel
  a progress fact travels on.**
  / 九条进度与 Guardian 事实改走 `plugin:dsh-workflow/progress/*` 插件记录（可忽略），不再走 `tool-workflow/*`
  会话事件；宿主拒绝含未知不可忽略类型的日志，两份真实会话因此中毒打不开。读取器同时认旧名，
  旧日志照常折叠，新运行不再中毒。
  **升级须知：不用迁移任何东西——没有设置、存储格式或默认值变化；变的只是进度事实走哪条通道。**

- **Carry-over locators keep office deliverable file names / 回执定位器保留办公交付物文件名** —
  Locators quoted by a round's rows now also match bare deliverable file names ending in
  `pdf`, `docx`, `xlsx` or `pptx`,
  so a 3/3 round whose evidence row lists office deliverable file names still counts all its hits
  at the same granularity as the deliverables line; the delivery-side machine-detail strip uses
  the same extension table, so an office file name is never read back as prose.
  **Upgrade note: nothing to migrate — no setting, stored format or default changed; only which locator
  pattern a round matches.**
  / 每轮行内引用的定位器现在也认以 `pdf`、`docx`、`xlsx`、`pptx` 结尾的裸交付物文件名（含中文名），
  证据行写办公交付物文件名的 3/3 回执也能按交付物行同一口径命中三处；交付侧的机器细节剥离用同一张扩展名表，
  办公文件名不会再被读回成正文。
  **升级须知：不用迁移任何东西——没有设置、存储格式或默认值变化；变的只是每轮匹配哪一种定位器。**

- **Delivery strip removes a line-head CJK bare file name / 交付剥离行首 CJK 裸文件名** —
  The delivery-side machine-detail strip now removes a line-head bare file name containing CJK
  characters (hiragana, katakana, CJK extensions, and hangul) even when it is not a deliverable,
  so a `报告.ts` the run did not produce no longer reaches the human reader as prose;
  deliverables on the keep list are still preserved, and `1.2.3` / `版本v1.2.3` still do not match.
  **Upgrade note: nothing to migrate — no setting, stored format or default changed; only which names
  the strip removes.**
  / 交付侧机器细节剥离现在连非交付物的行首 CJK 裸文件名（含平假名、片假名、汉字扩展与谚文）也剥掉，
  本轮没产出的 `报告.ts` 不会再作为正文递给读者；keep 名单里的交付物照常保留，`1.2.3` / `版本v1.2.3`
  依然不命中。
  **升级须知：不用迁移任何东西——没有设置、存储格式或默认值变化；变的只是剥离器删掉哪些名字。**

## [0.13.61] - 2026-11-27

### Fixed / 修复

- **Carry-over locators keep CJK deliverable file names / 回执定位器保留中文交付物文件名** —
  Locators quoted by a round's rows now also match bare deliverable file names containing CJK
  characters (hiragana, katakana, CJK extensions, and hangul),
  so a 3/3 round whose evidence row lists Chinese file names still counts all its hits
  at the same granularity as the deliverables line; the delivery-side machine-detail strip uses
  the same extended ranges, so a CJK file name is never read back as prose.
  **Upgrade note: nothing to migrate — no setting, stored format or default changed; only which locator
  pattern a round matches.**
  / 每轮行内引用的定位器现在也认含 CJK 字符的裸交付物文件名（含平假名、片假名、汉字扩展与谚文），证据行写中文文件名的 3/3 回执也能按交付物行同一口径命中三处；交付侧的机器细节剥离用同一套扩展范围，中文文件名不会再被读回成正文。
  **升级须知：不用迁移任何东西——没有设置、存储格式或默认值变化；变的只是每轮匹配哪一种定位器。**

- **390 entry pinned to order 5 with a versioned host snapshot / 390 入口钉在 order 5，另带一份带版本号的宿主快照** —
  The progress entry keeps view order 5 (between the two stock views) and the registered slot order 5;
  a versioned STOCK snapshot (chat 0 / trajectory 10, v1) pins the host strip it joins, so a host-added
  view turns the spec red instead of folding the entry silently, and the 390 strip keeps two visible
  entries with the third rank folded into the overflow menu.
  **Upgrade note: nothing to migrate — no setting, stored format or default changed; only where the entry
  is allowed to mount and how drift is detected.**
  / 进度入口保持视图顺序 5（两宿主视图之间）与注册槽顺序 5；一份带版本号的 STOCK 快照（chat 0 / trajectory 10，v1）
  钉住它加入的那条宿主条，宿主加视图会让用例变红、而不是悄悄把入口挤掉，390 那条保持两个可见入口、第三顺位折进溢出菜单。
  **升级须知：不用迁移任何东西——没有设置、存储格式或默认值变化；变的只是入口允许挂在哪、漂移怎么被发现。**

## [0.13.60] - 2026-11-27

### Fixed / 修复

- **notrun-shots evidence lives in one place only / 未跑截图证据只留一份** —
  The notrun-shots snapshots are written to `.rsi/evidence/notrun-shots` only; the spec
  guards that no `evidence/notrun-shots` duplicate appears at the repo root, so the same
  shots stop being collected twice under two paths.
  **Upgrade note: nothing to migrate — no setting, stored format or default changed; only where the snapshots are written.**
  / 未跑截图快照只写 `.rsi/evidence/notrun-shots` 一处；用例守住仓库根下不再出现
  `evidence/notrun-shots` 重复目录，同一批截图不再被两条路径各收一份。
  **升级须知：不用迁移任何东西——没有设置、存储格式或默认值变化；变的只是快照写到哪里。**

- **Task count keeps the step line's look, on one clipped line / 任务计数沿用步骤行样式，单行收起** —
  The task count sentence keeps the step sentence's 12px secondary tabular figures but holds
  one line and clips (`nowrap` + ellipsis) instead of wrapping, so on a narrow phone a count
  stops reading as two facts; the narrow sheet keeps this one-line rule.
  **Upgrade note: nothing to migrate — no setting, stored format or default changed; only the count line's wrapping.**
  / 任务计数句沿用步骤句的 12px 次级等宽数字，只是不再换行、超出收起（`nowrap` + 省略号），窄屏手机上一个计数不再被读成两条；窄屏样式保持这条单行规则。
  **升级须知：不用迁移任何东西——没有设置、存储格式或默认值变化；变的只是计数行的换行方式。**

- **Dimmed legend dot survives a missing idle token / 暗点图例缺描边变量不断圈** —
  The dimmed legend dot's ring now falls back through `var(--dsw-alias-state-idle-primary,
  var(--dsw-alias-label-primary, Canvas))`, so a theme without the idle token still draws a
  ring ending in a system colour instead of `transparent`; the spec pins all three tokens.
  **Upgrade note: nothing to migrate — no setting, stored format or default changed; only the legend ring's fallback.**
  / 暗点图例的描边圈现在按 `var(--dsw-alias-state-idle-primary, var(--dsw-alias-label-primary, Canvas))`
  逐层兜底，缺 idle 变量的主题仍能画出落到系统色的圈、不会断成 `transparent`；用例钉住三段变量。
  **升级须知：不用迁移任何东西——没有设置、存储格式或默认值变化；变的只是图例圈的兜底写法。**

## [0.13.59] - 2026-11-27

### Fixed / 修复

- **Carry-over locators keep bare deliverable file names / 回执定位器保留裸文件名** —
  Locators quoted by a round's rows now also match bare deliverable file names (`a.ts`, `report.json`),
  so a 3/3 round whose evidence row lists `a.ts, b.ts and c.ts` still counts all three hits at the same
  granularity as the deliverables line the operator summarizes from.
  **Upgrade note: nothing to migrate — no setting, stored format or default changed; only which locator
  pattern a round matches.**
  / 每轮行内引用的定位器现在也认裸交付文件名（`a.ts`、`report.json`），证据行写
  `a.ts, b.ts and c.ts` 的 3/3 回执也能按交付物行同一口径命中三处。
  **升级须知：不用迁移任何东西——没有设置、存储格式或默认值变化；变的只是每轮匹配哪一种定位器。**

- **Trajectory legend gains a fifth sentence: dim means not run yet, never failed / 轨迹图例加第五句：暗点是还没跑到，不是没过** —
  The progress legend now ships five keys (both dictionaries): a dimmed dot only ever says the event stream
  has not reached that stage yet, never that it failed, so an unvisited stage stops looking like a failure.
  **Upgrade note: nothing to migrate — no setting, stored format or default changed; only the added legend copy.**
  / 进度图例现在是五个键（两本字典都有）：暗点只表示事件流还没跑到那一步，从不表示没过，没跑的阶段从此不再像挂了。
  **升级须知：不用迁移任何东西——没有设置、存储格式或默认值变化；变的只是多了这句图例文案。**

## [0.13.58] - 2026-11-27

### Fixed / 修复

- **Firefox tri-state evidence pinned by a guard, no product change / 火狐三态证据钉死，产品零改动** —
  Three Firefox screenshots (waiting / running / done) plus their readings are pinned by
  `test/browser-tri-states.spec.ts`: chips, dock button and a zero-error console are asserted as bytes,
  so a future change cannot silently move them.
  **Upgrade note: nothing to migrate — no setting, stored format or default changed; only test guards, no shipped
  behavior changed.** Safari/WebKit stays recorded as NOT_RUN (no local engine), not verified.
  / 火狐三态截图（等待 / 进行中 / 已完成）连同读数被 `test/browser-tri-states.spec.ts` 钉死：牌子、dock 按钮与零报错控制台都按字节断言，以后谁也动不了它们还不被发现。
  **升级须知：不用迁移任何东西——没有设置、存储格式或默认值变化；这只是测试钉子，已发布的行为没变。** Safari/WebKit 记为 NOT_RUN（本机无引擎），没写成已验证。

- **Screen reader walks the progress page in reading order / 读屏按阅读顺序走完进度页** —
  Header, figure, sheet, list and the stuck line now carry `aria-label` / `role="region"` /
  `aria-atomic` announcements pinned red-first by `test/progress-screen-walk.spec.ts` (5 failed before,
  5 passed after): attributes only, no copy, behavior or CSS change.
  **Upgrade note: nothing to migrate — no setting, stored format or default changed; only added announcements.**
  / 标题、任务图、面板、调用列表与卡住句现在带 `aria-label` / `role="region"` / `aria-atomic` 播报，
  由 `test/progress-screen-walk.spec.ts` 红先绿后钉死（先 5 挂、后 5 过）：只加属性，文案、行为、样式都没动。
  **升级须知：不用迁移任何东西——没有设置、存储格式或默认值变化；变的只是多了这些播报。**

- **Stale snapshots collected, eleven root leftovers dropped / 快照收编、根目录十一处清理** —
  Not-run screenshots are collected under `.rsi/evidence/` and eleven stale root leftovers are removed
  (keeping `progress-now`), so the tree root stays clean.
  **Upgrade note: nothing to migrate — no setting, stored format or default changed; housekeeping only.**
  / 未跑截图收编进 `.rsi/evidence/`，根目录十一处过期残留删除（保留 `progress-now`），根目录保持干净。
  **升级须知：不用迁移任何东西——没有设置、存储格式或默认值变化；只是内务清理。**

## [0.13.57] - 2026-11-27

### Fixed / 修复

- **Step line and task count no longer share one number / 步句与任务数解耦** —
  The step sentence now names the process layer it sits on, and the task count renders as its own
  element backed by a `taskCount` model key, so the two numbers can no longer be confused with each other.
  **Upgrade note: nothing to migrate — no setting, stored format or default changed; only which number each
  line reports.**
  / 步句只报它所在的那一层，任务数另起一行、背后有 `taskCount` 模型键顶着，两个数字从此各说各的、不会再混。
  **升级须知：不用迁移任何东西——没有设置、存储格式或默认值变化；变的只是每行报哪一个数。**

- **Narrow screens get a progress entry at 390px / 390 窄屏有了进度入口** —
  The progress entry chip now mounts within the two-slot budget at 390px wide, so the progress view stays
  reachable on a phone without moving its neighbours.
  **Upgrade note: nothing to migrate — no setting, stored format or default changed; only where the entry
  chip is allowed to mount.**
  / 进度入口小牌现在能在 390 宽度两坑位预算里挂住，手机上点得进进度页，隔壁的东西不会被挤走。
  **升级须知：不用迁移任何东西——没有设置、存储格式或默认值变化；变的只是入口小牌允许挂在哪。**

- **Trajectory legend explains the trace at a glance / 轨迹图例一眼看懂** —
  The progress view now ships a bilingual legend (four keys, both dictionaries) that mounts only when a node
  is opened, so the trace lines stop being a guessing game.
  **Upgrade note: nothing to migrate — no setting, stored format or default changed; only the added legend copy.**
  / 进度页多了中英双语图例（四个键、两本字典都有），只在点开节点时才挂出来，轨迹线从此不用猜。
  **升级须知：不用迁移任何东西——没有设置、存储格式或默认值变化；变的只是多了这份图例文案。**

- **Skipped and not-run states each get a pinned reading / 跳过与未跑各有钉住的读数** —
  Four snapshot guards pin the waiting / cancelled / skipped / retry readings: a skipped run lands in the ledger
  verdict row instead of borrowing another chip, so every not-run state has a reading of its own.
  **Upgrade note: nothing to migrate — no setting, stored format or default changed; only test guards, no shipped
  behavior changed.**
  / 四颗快照钉子把等待 / 已取消 / 跳过 / 重试四种读数钉住：跳过只进台账 verdict 行、不再借别的牌子，每个没跑的状态都有自己的读数。
  **升级须知：不用迁移任何东西——没有设置、存储格式或默认值变化；这只是测试钉子，已发布的行为没变。**

## [0.13.56] - 2026-11-27

### Added / 新增

- **Real-device gap guards landed in one pass / 真机缺口一次补齐** —
  Seventeen soak-gap regression guards now pin the Wave2 real-device gaps in a single run:
  responsive sheets, retry/backoff copy, and the failing-workflow states that used to slip
  through between passes. A failed soak now fails the gate instead of leaking into the next wave.
  **Upgrade note: nothing to migrate — no setting, stored format or default changed; the guards only
  lock in behavior the release already shipped.**
  / 17 条真机缺口回归守卫一次跑完：把过去会在两波之间漏过去的响应式表、重试退避文案、失败工作流
  状态一次性钉住。真机 soak 挂了就直接拦门，不会再漏进下一波。
  **升级须知：不用迁移任何东西——没有设置、存储格式或默认值变化；守卫只是把本就该有的行为锁住。**

## [0.13.55] - 2026-11-27

### Fixed / 修复

- **The stuck line and the top line now count the same step (reader's position) / 卡住句与顶上句用同一个步号（读者站位）** —
  The top line's step number is the reader's position (it counts the branch layer), but the stuck line used to count
  from the task cards only, so one screen could show two different step numbers. The failure state is still read from
  the whole card (so a retry that replaced an earlier failure stays visible), but the number it reports now uses the
  reader-position layer; blocked / rejected states use the branch-first position directly.
  **Upgrade note: nothing to migrate — no setting, stored format or default changed; only which step number the stuck
  line reports.**
  / 顶上句的步号是读者站位（含分支层），卡住句过去只从任务卡读数，同一屏会出现两个步号。失败态仍从整卡读
  （要看到被替代的重试），但报数改用读者站位那一层的步号；blocked / rejected 直接用分支优先的站位。
  **升级须知：不用迁移任何东西——没有设置、存储格式或默认值变化；变的只是卡住句报哪一个步号。**

- **The ETA tooltip now names the unit its number rests on ("levels") / 剩余时间悬停提示按「已完成层」报数，不再叫「步骤」** —
  The `basis` behind the "about X left" estimate counts measured level spans (one per finished column), not finished
  calls or tasks, but the tooltip used to say "steps". Both dictionaries now say "levels" so the copy names the unit
  the number was actually computed from.
  **Upgrade note: nothing to migrate — no setting, stored format or default changed; only the tooltip wording.**
  / 「还剩约……」那个估算背后的 `basis` 数的是已完成层的实测耗时（一列一层），不是调了几次或做了几个任务，
  但悬停提示过去写的是「步骤」。两本字典现在都改成「层」，让文案与数字真正的底座一致。
  **升级须知：不用迁移任何东西——没有设置、存储格式或默认值变化；变的只是悬停提示的措辞。**

- **Wide screens reuse the narrow sheet: an opened list can only push the page down, and every overlap note names what it measured / 宽屏复用窄屏那张表：摊开的列表只能把页面往下推，重叠读数逐条正名** —
  At any width, an opened node's call list now lives in the panel's own column under the figure: it can only push the
  page down, so it can never land on a neighbouring card, and nodes draw no floating box. The JS breakpoint that chose
  the sheet is retired (the layout answers the question now, not a number in JS). Expired overlap lines are assert-only,
  and every remaining overlap reading is pinned to what it measured (calls / trace / dim) instead of a misnamed label.
  **Upgrade note: nothing to prepare — no setting, stored format or default changed; only where the opened list is
  placed and what the readings are called.**
  / 任何宽度下，点开的调用列表都落在图下面板自己那一列里：它只能把页面往下推，压不到隔壁任何一张卡，节点也不再画
  浮层。选表的那行 JS 断点退场（现在由布局回答这个问题，而不是 JS 里一个数字）。过期的重叠行只做断言保留，
  剩下的每条重叠读数都按它实际量的东西正名（调用数 / 轨迹 / 变暗数），不再挂错名。
  **升级须知：不用准备任何东西——没有设置、存储格式或默认值变化；变的只是摊开列表摆在哪儿、读数叫什么。**

- **Retired the dead `progress.flow.visit` key, marked every unnumbered branch with its `u1` card / 删掉已无人读的 `progress.flow.visit`，无号分支一律标出它属于 `u1` 那张卡** —
  The visit badge left with the old edition and no code reads this key anymore, so both dictionaries drop it.
  A run with work but no plan number shares one card (`u1`); its branches now carry `data-task="u1"`, so the markup
  still says whose call each branch is.
  **Upgrade note: nothing to migrate — records written before this version still read as they did; an old build
  reading a new record skips the row it does not know (旧读新跳过) instead of failing the whole read, so no
  downgrade is promised.**
  / 访问号角标随旧版退场后，已没有任何代码再读这一键，两本字典一起删掉。没有任务号的工作共用 `u1` 一张卡，
  它的分支现在都带 `data-task="u1"`，读标记的人仍能分清每条分支属于谁。
  **升级须知：不用迁移任何东西——这个版本之前写下的记录照样读得出；旧构建读到新记录里不认识的行会跳过那一行
  （旧读新跳过），而不是整单失败，所以不承诺降级。**

## [0.13.54] - 2026-11-27

### Changed / 变更

- **The progress tab is one horizontal fork now, with six lights on every task and five on the run / 进度页现在是一张横排分叉图，每张任务卡六盏灯、每轮五盏验** —
  The picture reads left to right: start, the plan, one card per plan task, one branch per call that task made, the
  summary, the acceptance, the end — seven columns in that order, whether the run is still waiting, still moving or
  already over (a column with nothing recorded simply draws no box). Every card carries the six stages — plan,
  execute, check, review, accept, summarize — and the acceptance column carries the five verifications — remote
  machine, model review, isolated real machine, human review, ledger reconciliation. **The lights are folds of what
  the run actually reported**: a failure a later retry replaced is green, and a verification nobody ran stays dark —
  the page never ticks a check the stream did not report. The figure is derived from the run's own event rows on
  every render, so a replanned run gains the task it really walked, its branches and their wires, and changes
  nothing else. The Mermaid text the page lays itself out from is now a `flowchart LR`.
  **Removed:** the vertical step tree, its per-visit badges, the retry dots on a card, and the "accept this version"
  button in the dock — the acceptance is a place on the figure now, so there is nothing left to click. The dock keeps
  its one "start" button, and its only other words are the filled-in-box line.
  **Upgrade note: nothing to prepare — no setting, stored format or default changed; only the way this tab is drawn.**
  / 这张图从左往右读：起点、规划、每张计划任务一张卡、那张任务调过的每一次各成一条分支、汇合、验收、终点——
  七列按这个顺序都在，不管你这一轮还在等着点头、还在跑、还是已经收工（没有记录的那一列就不画盒子）。每张卡带六盏灯（规划、执行、检查、复核、验收、
  汇总），验收那一列带五盏验（机器远端、模型复核、真机隔离、人验、对账）。**灯只照着这一轮真报过的事折**：
  后来重试补上的那次失败是绿的，没人跑过的验是暗的——页面不会替事件流勾选任何一道验。
  图是每次渲染都从这一轮自己的事件行推出来的，所以重规划之后，图自己长出它真走过的那张任务、那几条分支和线，
  别的什么都不变。页面据以自排的 Mermaid 文本改成 `flowchart LR`。
  **退场的**：竖排步骤树、每颗节点上的访问号角标、卡片上那排重试圆点，以及底下那颗「收下这版」——
  验收现在只是图上的一个地方，没有要点的东西了。dock 只留「开工」那一颗，另一句依旧是「已填进输入框」。
  **升级提示：什么都不用准备——没有设置、存档格式或默认值变化，只是这一页画法变了。**


- **A hand-in with the judge switched off is now recorded as "not judged" instead of "passed" / 关掉监工交的活，现在记成「没有判过」，不再记成「通过」** —
  When a block was ordered with the independent judge switched off, closing it used to write the same `pass` as a block the judge
  had really cleared. The record now carries a third outcome, `skipped`: neither a pass nor a veto, because no judgement was made.
  The acceptance lines are kept exactly as written (marked met, with the note that the judge was skipped), and the answer plus
  every later read now say plainly that this close was never judged — the block still settles, the record just stops calling it a
  pass. Read back, a block also counts how many of its closes were never judged.
  **A refusal over the approved scope now says which folder the check used, and spells both sides in full** — so a "that file is
  outside the approved scope" can be checked by whoever reads it instead of being taken on faith.
  **Upgrade note: nothing to migrate — records written before this version still read as they did, and no stored byte is rewritten.**
  / 当一块活是在「关掉独立监工」的情况下开的，交工时它过去会写成和真的被监工放行的块一样的「通过」。现在记录里有第三种结局
  `skipped`：既不判过也不否决，因为根本没有人判过。验收行照旧留着（标成满足，并附上「跳过监工」那句话），而交工的答复和
  之后每一次读回，都会明说这一次没有判过——块照样收下，只是记录不再管这叫通过。读回一块时，也会数出它有多少次交工是没有判过的。
  **因为批准范围被拒的交工，现在会写明核对时用的是哪个文件夹，并把两边的路径都写全**——这样「这个文件不在批准范围里」这句话，
  看记录的人能自己核对，不用凭信。
  **升级须知：不用迁移任何东西——这个版本之前写下的记录照样读得出，已经落盘的字节一个都不改。**

### Fixed / 修复

- **On a phone, the calls you open now come out of the figure and stand in a block of their own under it, instead of landing on the card next door / 手机上摊开的调用不再压在隔壁那张卡上，而是落到图下面属于面板自己的一整块里，还能收起来** —
  Tapping a task node on the progress tab opens the calls that step made. At a phone's width that list used to float up
  from under the node, straight on top of the card beside it, so one step's numbers were written across another step's
  name. Now, at phone and tablet widths, the list leaves the figure and becomes one block in the panel's own column,
  directly under the diagram: it can only push the page down, so it cannot land on a card, and the button at the bottom
  stays clear of it. It holds exactly what it held before — the same rows, still with their time column even on the
  narrowest screens, and the name of the card each list belongs to written above it, so it reads correctly after you
  scroll down to it. It also comes to rest in the middle of the screen rather than against the very bottom edge, so it is
  in view the moment you tap a card — there is nothing to scroll down to find it. Tapping the node again still closes the
  list and drops the lit wires, and a "Hide" control in that block puts everything away at once.
  **On a wide screen nothing changed** — the list still opens from under its node, the way it always has.
  **Upgrade note: nothing to prepare — no setting, stored format or default changed; this is only about where that list
  is placed on a phone.**
  / 在进度页点一颗任务节点，会摊开这一步调过的调用。手机的宽度下，这个列表原来是从节点下面浮出来的，正好压在旁边
  那张卡上——一步的数字写在另一步的名字上。现在在手机和平板的宽度下，这个列表从图里搬出来，变成图下面的一整块，落在
  面板自己的那一列里：它只能把页面往下推，所以压不到任何一张卡，底下那颗按钮也不会被它盖住。它装的东西一件没少——
  同样的行、最窄的屏幕上照样带着那一列时刻，而且每组开头写着这张列表属于哪张卡，滚下去也读得明白。
  它还落在屏幕中间，不是贴着最底边——点完抬眼就在，不用再滚一下去找。
  再点一次那颗节点仍然是收起、并熄灭点亮的线；这一块里还有一个「收起」，一下把所有摊开的都收起来。
  **宽屏上什么都没变**——列表仍旧从节点下面浮出来，跟以前一样。
  **升级须知：不用准备任何东西——没有设置、存储格式或默认值变化；变的只是手机上这个列表摆在哪儿。**


## [0.13.53] - 2026-11-26

### Changed / 变更

- **The progress tab is one task panel now: a sentence on top, a branch tree in the middle, and a sentence at the bottom only while the run is really held up / 进度页现在是一块任务面板：上面一句话，中间一张分支树，底下一句只在真的卡住时才出现** —
  The top line says which step the run is on and how many steps there are, and adds how much time is left when that can be measured
  from the run's own timings. The middle draws the whole run as one flow chart: every step, and under each step the plan tasks it
  walked, each as a branch of its own — one dot per attempt, and a failed try joined to the next one by a short dashed line. The
  bottom line appears only while the run really is held up: a try that has not passed, a step that never reported back, or a gate that
  turned every draft back. When nothing is holding the run, nothing is drawn there.
  **Click a node** and it opens the calls it made; **click a branch** and its wires light up while the rest of the figure steps back;
  a second click, or a click on the empty background, clears that.
  **No number is invented.** There is no percentage and no pass rate anywhere on the page. The one estimate — the "about X left"
  clause — is the mean of the steps that already finished, multiplied by the steps still ahead, and its tooltip says exactly that;
  with nothing measured yet, the clause is simply absent.
  **The diagram is generated from standard Mermaid text**: an ordinary `flowchart TD` document, carried on the page instead of shown as
  a block, so the picture and the text cannot disagree — and it can be copied into any Mermaid renderer as it stands. No drawing
  library was added; the page lays that text out itself.
  **Removed with the old layout:** the equal-width step strip, the phone two-column grid, the round "open" chevrons on the steps, and
  the "N steps left" line — the one sentence on top replaces that line.
  **Upgrade note: nothing to prepare — no setting, stored format or default changed; only the way this tab is drawn.**
  / 最上面那一句说这一轮走到第几步、一共几步；当这一轮自己的耗时量得出来时，再补一句还剩多久。中间把整轮画成一张流程图：
  每一步一颗节点，每一步下面挂着它走过的那些计划任务，各自成一条分支——每一次尝试一颗小圆点，没过的那一次和下一次之间
  连一小段虚线。最下面那一句只在真的卡住时出现：有一次没过、有一步一直没回报、或者守门把所有稿子都退回来了。
  没有卡住的时候，那里什么都不画。
  **点一颗节点**，它会摊开这一步调过谁；**点一条分支**，跟它有关的线亮起来、其余退到后面；再点一次、或者点图上的空白处，
  就取消掉。
  **一个数字都不编。** 页面上没有百分比，也没有通过率。唯一的估算——「还剩约……那半句」——是已经跑完的步骤的平均耗时
  乘上还剩几步，它的悬停提示就是这么写的；一步都还没量到的时候，这半句干脆不出现。
  **这张图是从标准 Mermaid 文本生成的**：就是一份普通的 `flowchart TD` 文档，带在页面上而不是摊成一块可见内容，
  所以图和文字不会各说各话；这份文本原样贴进任何 Mermaid 渲染器都能画。**没有为此新增画图库**，页面自己把这行文本排出来。
  **跟着旧版一起退场的**：等宽步骤条、手机上的两列网格、步骤上那个圆形的「展开」小箭头，以及「还剩 N 步」那一行——
  这一行由顶上那一句话接替。
  **升级须知：不用准备任何东西——没有设置、存储格式或默认值变化；变的只是这个页签怎么画。**

## [0.13.52] - 2026-11-26

### Changed / 变更

- **A block opened by tapping a question card now says so in its record: the approval is kept as `question-reply` instead of
  a typed "yes" / 点问题卡片开的块，记录里现在写明「这是点卡片点的」：批准的来源记成 `question-reply`，不再和打字确认混在一起** —
  Answering a question card is a nod, and it has counted as one since the earlier fix — but the record it left behind was
  indistinguishable from a typed reply, so nobody reading the record later could tell a card from a sentence. The record now
  names the card as its own kind, keeps your own words as the quote (the label you ticked or the text you typed, never the
  question the model asked), and still only counts a card for a question that was asked after the preview it approves.
  A typed turn is still recorded as `user`, and a caller that declared another source keeps what it declared.
  **Upgrade note: nothing to migrate — records written before this version still read, validate and display exactly as they
  did, and no stored byte is rewritten.**
  / 回答一张问题卡片就是点头，这一点在上一版就已经算数了；但它留下的记录和打字回一句分不开，事后看记录的人没法
  分辨这是点的卡片还是打的一句话。现在记录里把卡片单独标成一种来源，原话仍然只记你自己说的话（你勾的那个选项、
  或你打的字，绝不是模型问的那句话），而且仍然只认「这张卡问在预览之后」的那一次。
  打字回一句仍然记成 `user`；调用方自己声明的其它来源，就按它声明的记。
  **升级须知：不用迁移任何东西——这个版本之前写下的记录照样读得出、验得过、显示得跟以前一样，已经落盘的字节一个都不改。**

## [0.13.51] - 2026-11-26

### Changed / 变更

- **Closing a block now looks for its files in the folder the work was approved in — even from another session, or after a restart / 关单现在去「当初批准这块活时所在的文件夹」里核对文件——换一个会话、甚至重启之后也一样** —
  When you approve a block, the plugin now remembers which folder you approved it in, and a hand-in checks the reported
  files there instead of in whatever folder the plugin itself happened to be started from. Before this, a hand-in could be
  refused with "that file does not exist" for a file that really was sitting there — and the same folder reached by a
  shortcut (a link) could be read as a different place, so a perfectly correct hand-in was called out of scope.
  Since the folder is written into the record, the answer no longer depends on where you hand the block in: the same
  session, another session, or a session after a restart all get the same answer.
  **A hand-in that reports no task breakdown is now refused instead of being waved through** — no tasks means nothing to
  check against, so it is turned back at the door rather than passed on.
  **Upgrade note: nothing to prepare — no setting, stored format or default changed, and blocks approved before this
  version simply behave the way they always did.**
  / 你批准一块活的时候，插件会记住你是在哪个文件夹里批准的；这块活交工时，它就去那个文件夹里核对报上来的文件，
  而不是去插件自己被启动时碰巧站着的地方找。在这之前，文件明明就在那儿，交工却会被判「这个文件不存在」；
  同一个文件夹换条近路走（用链接绕过去）还会被判成别的地方，于是交得好好的也被说成超出了批准范围。
  因为这个文件夹被写进了记录，答案就不再取决你在哪儿交工：同一个会话、换一个会话、重启之后的会话，得到的都是同一个答案。
  **交工时一条任务都没拆的，现在会被直接退回，不再放过去**——没有任务就没有东西可核对，所以它在门口就被拦下，而不是往下传。
  **升级须知：不用准备任何东西——没有设置、存储格式或默认值变化；这个版本之前批准的块，行为就是它一直以来的样子。**

## [0.13.50] - 2026-11-26

### Changed / 变更

- **On a phone the progress figure is a tree now: one leg per line, its tasks on two rails, and names wrap instead of being cut / 手机上进度图变成一棵树：一条腿一整行，任务挂在两条轨上，任务名折行而不是被截断** —
  Below 720 px the progress page stops squeezing the lane matrix into a phone: each leg takes a full-width line of its own, and
  the plan tasks that leg walked hang under it on two rails — left for the first, third, fifth, right for the second, fourth,
  and one task alone under its head spans both. Task cards grow and wrap (`height: auto`, `white-space: normal`,
  `overflow-wrap: anywhere`), and the task name gets a whole line of its own under the row that holds the attempt dots, the
  `第 N 遍` badge and the expand control, so a name is never chewed by a badge again (measured at 360 px: no card cut, no leg
  word cut, `scrollWidth === clientWidth`). The wires draw the topology instead of a chain: a leg's head forks once into each
  of its own cards and every card merges once into the next leg's head, so three parallel tasks read as three branches that
  come back together rather than one stroke down the middle; a leg that walked no task keeps its one straight line, and a
  wire that could only reach its target through a card is left out rather than drawn over it. **Above 720 px nothing changes**:
  the matrix (one column per leg, one row per task number) is the same figure it was, down to the measured row alignment.
  **Nothing in the data model changed** — no session event, no counter, no typed API; the phone layout is a media query plus
  one attribute that the desktop matrix never reads.
  **Upgrade note: nothing to prepare — no key, schema, default or stored record changed.**
  / 窄于 720 px 时，进度页不再把泳道矩阵硬塞进手机：一条腿占一整行，这条腿走过的计划任务挂在它下面**两条轨**上——
  第一、三、五个走左轨，第二、四、六个走右轨，腿下只有一张卡时那张卡跨两轨。任务卡会长高并折行
  （`height: auto`、`white-space: normal`、`overflow-wrap: anywhere`），任务名独占整行，排在「尝试点 + `第 N 遍` 角标 +
  展开箭头」那一行下面，所以名字不再被角标啃掉（360 px 实测：被截的卡 0 张、被截的腿词 0 个、`scrollWidth === clientWidth`）。
  连线画的是**拓扑**而不是一条链：腿头分叉出去、每张卡各收回一次到下一张腿头，所以三个并行任务读起来是三条分支再汇合，
  而不是中间一根竖线；没有走过任务的腿保留它那一根直线，一根只能穿过卡片才够得着目标的线**不画**，而不是压在卡上画。
  **宽于 720 px 一个字没变**：矩阵（一列一条腿、一行一个任务号）还是原来那张图，连逐行对齐的实测极差都一样。
  **数据模型没动**：没有新的会话事件、没有新的计数、类型侧一个 API 都没改；手机排版就是一段 media query
  加一个桌面矩阵从不读的属性。
  **升级须知：不用准备任何东西——没有键、schema、默认值或已存记录变化。**

## [0.13.49] - 2026-11-26

### Added / 新增

- **Saying "form a team" now comes with a hard instruction on that turn — and that is all it does / 你说「开团」时，那一轮会多一句硬指令——仅此而已** —
  When a message asks for a team — Chinese `开团` / `组队` / `分工`, or English `form a team` / `split the work` / `delegate`
  (whole words; `delegated` does not match) — and workflow mode is on, one fixed instruction is appended to the user message
  handed to the model. Your own words are untouched: it is the same message, with one extra block at its end.
  **It does show in the UI.** The instruction is part of the message the model is handed, so it appears in the transcript
  and inside the message bubble (the sidebar title is truncated). An earlier draft of this note promised "nothing extra in
  the UI"; that was measured false on a real machine and is not repeated here.
  **If the model ignores it, the turn answers normally — no refusal, no dead turn.** This version carries no gate: real-machine
  rounds showed the old refusal ended turns with no answer at all, so that half was deleted rather than retuned.
  **And nothing enforces the split**, because the plugin never gets told that a turn ended: the instruction is a lever,
  not a rule.
  At most one instruction per matched message, `/workflow off` disables it, and `forceTeamRouting` (default on) is the switch.
  **Upgrade note: nothing to prepare — it is on by default, and no existing key, default or stored record changes.**
  / 当一句话是在要团队——中文 `开团` / `组队` / `分工`，或英文 `form a team` / `split the work` / `delegate`（整词命中，
  `delegated` 不算）——并且 workflow 模式开着时，插件会往交给模型的那条用户消息尾部追加一句固定硬指令。
  你写的字原样保留：还是同一条消息，只是末尾多一个文本块。
  **界面上是看得见的。** 这句指令属于交给模型的那条消息，所以它会出现在记录里，也会出现在消息气泡里（侧栏标题会被截断）。
  这份说明早先写过「界面上不会多出任何东西」，真机实测是错的，不再这么写。
  **模型如果无视它，这一轮就照常作答——不拒绝，也不会出现没有答案的一轮。** 这个版本里没有闸：真机几轮测下来，
  原来那半会把回合终止成「没有答案」，所以那半是删掉的，不是调软的。
  **而且没有任何东西强制执行拆活**，因为插件根本收不到「这一轮结束」的消息：这句指令是一根杠杆，不是一条规则。
  每条命中的消息最多一句指令，`/workflow off` 会关掉它，开关是 `forceTeamRouting`（默认开）。
  **升级须知：不用准备任何东西——它默认开启，而且现有的键、默认值与已存记录都不变。**

### Upgrade note / 升级须知

- **Nothing to prepare — upgrade whenever you like / 这次升级前不用准备任何东西，想升就升** —
  This version adds one routing switch, `forceTeamRouting`, and it ships **on**. No key, no setting, no default and no
  stored record changes: there is nothing to add, delete or reconfigure before upgrading, and no migration step. A profile
  that already runs 0.13.48 gets the feature the moment it loads this version, with no config edit — a message that asks
  for a team carries the instruction from the first turn after the upgrade — which helps only if the model obeys it, and
  nothing forces that. If you want the old behaviour back, turn the switch off or use `/workflow off`; either way nothing you
  had stored is rewritten.
  / 这个版本只多了一个路由开关 `forceTeamRouting`，而且是**默认开**。没有任何键、设置、默认值或已经存下来的记录发生变化：
  升级前没有东西要加、要删、要重配，也没有迁移步骤。已经在跑 0.13.48 的档案，装载这个版本的那一刻就有了新功能，不用改任何配置——
  升级之后第一句要团队的话就会带上那句指令——但它只在模型听话时有用，没有任何东西强制模型照做。如果你想回到旧行为，
  把这个开关关掉，或者用 `/workflow off` 关掉它；两种做法都不会改写你已经存下的任何东西。

## [0.13.48] - 2026-11-26

### Changed / 变更

- **Every plan task is now a cell under the leg that ran it, and a retried task shows how many tries it took / 进度页把每个计划任务画成一格挂在执行/检查/复核下面，失败重试也画出来，第几遍、重看线、还剩几步一目了然** —
  The progress figure is a lane matrix: one column per leg (`起点 / 规划 / 执行 / 检查 / 复核 / 汇总 / 终点`) and, under the
  three work legs, one 26px cell per plan task. The cells are always on the figure, so "任务 1..N" no longer hides behind a
  toggle, and the same task number sits on the same horizontal line in every leg that walked it (measured: 0.00 px spread
  across three columns on a real run at 1500 px). A task that failed once and passed on the second try keeps its cell green
  but shows **two dots — amber then green — a `第 2 遍` badge, and a dashed re-read line** between the two attempts, so
  "it was retried" is visible instead of being smoothed away by the recovery rule; the footer still counts steps only
  (`还剩 N 步 / 共 M 步`), and the whole-run failed page and the cancelled page use the same figure. Wires are directed
  with an arrow head and, when the columns wrap, drawn as three-segment elbows instead of being dropped. Under 720 px the
  columns wrap and nothing scrolls sideways. **Nothing in the data model changed**: the grouping lives only in the browser
  bundle, so the typed half of the page, every session event and every counter are byte-for-byte what they were.
  **Upgrade note: nothing to prepare — no key, schema, default or stored record changed.**
  / 进度图画成泳道矩阵：一条腿一列（`起点 / 规划 / 执行 / 检查 / 复核 / 汇总 / 终点`），三条工作腿下面各挂一排 26 px 的格子，
  一个计划任务一格。格子**常显**，所以「任务 1..N」不用点开；同一个任务号在走过它的每一列里落在**同一条水平线**上
  （真机 1500 px、三列实测极差 **0.00 px**）。失败过一次、第二次才过的任务，格子仍是绿的，但它会显示**两颗点——先琥珀后绿——
  一个 `第 2 遍` 角标，以及两次尝试之间一条虚线重看线**，于是「重试过」看得见，而不是被恢复规则抹平；页脚仍只数步数
  （`还剩 N 步 / 共 M 步`），整轮失败页与被取消页用的是同一张图。连线有箭头，列折行时画三段肘弯而不是不画。
  窄于 720 px 时列折行、不出现横向滚动。**数据模型一个字没动**：分组只活在浏览器包里，所以页面的类型侧、
  会话事件与所有计数都逐字不变。
  **升级须知：不用准备任何东西——没有键、schema、默认值或已存记录变化。**

## [0.13.47] - 2026-11-26

### Changed / 变更

- **The three failure states are photographed on a real machine, and both dock buttons only fill the composer / 三种失败页面在真机上拍了照，两颗按钮也确实只把字填进输入框** —
  Three page states that only component tests and CSS had ever covered now have real-machine captures: the amber summary node
  a run shows when every summary draft was refused, the whole-run `未通过` page, and the `已取消` page. In the first, the capsule
  still reads `已完成` — the run finished and the draft it handed in was refused — while the third summary node is amber with
  `aria-label="汇总 第 3 稿 没过"`, expanding to `第 3 稿全被退回` / `卡在检查` / `最后不过：the polish uses a list instead of plain prose`; the
  two earlier nodes stay green `过了`, so the node to read is the one carrying the verdict, not the first. The failed page reads
  `未通过` with `检查` and `终点` amber and no buttons; the cancelled page reads `已取消` with `规划 没做` and `终点 没做` amber. Both dock
  buttons — `开工` and `收下这版` — fill `确认` into the composer and never send it, and the accept button's status line reads
  `已填进输入框，按发送`; `开工`'s own status line was not readable, since that window closes in under a second, so only the text it
  filled is recorded. Every state ships a 1500-wide screenshot plus the verbatim text and hook readings taken at that moment,
  and `rig/` replays all three against a local proxy, so a reader can re-run the captures instead of trusting the prose.
  Reading the three states found no product defect, so no plugin behaviour changed: this release lands evidence.
  **Upgrade note: nothing to prepare — no key, schema, default or stored record changed.**
  / 一直只有组件用例和 CSS 保着的三张页面，现在有真机读数了：一次运行的汇总稿全被闸门退回时那颗琥珀汇总节点、整轮的 `未通过` 页、
  以及 `已取消` 页。第一张里胶囊仍读 `已完成`——整轮是跑完的，被退的是它交上去的那一稿——第三颗汇总节点是琥珀色，
  `aria-label="汇总 第 3 稿 没过"`，展开三行读作 `第 3 稿全被退回` / `卡在检查` /
  `最后不过：the polish uses a list instead of plain prose`；前两颗仍是绿的 `过了`，所以要读的是带判词那颗，不是第一颗。
  失败页胶囊读 `未通过`，`检查` 与 `终点` 是琥珀色，没有按钮；被取消页胶囊读 `已取消`，`规划 没做` 与 `终点 没做` 是琥珀色，
  同样没有按钮。两颗按钮——`开工` 与 `收下这版`——都只把 `确认` 填进输入框、从不代发，收下那颗的状态行读作
  `已填进输入框，按发送`；`开工` 自己那行状态字没读到，因为那个窗口活不到一秒，所以只记下了它填进去的字。三态各自带一张
  1500 宽的截图，加当时逐字的文本与钩子读数；`rig/` 能让三张页面对着本机小代理重放，读者可以自己重跑，不必只信文字。
  三态逐字读下来没有发现产品缺陷，所以插件行为没有变化，这一版只把证据收进仓库。
  **升级须知：不用准备任何东西——没有键、schema、默认值或已存记录变化。**

## [0.13.46] - 2026-11-26

### Fixed / 修复

- **The README gate numbers now match the suite, and the judge leg's refusal soak is in the repo / README 的门禁数字换成了套件真跑出来的数，判腿被拒的真机读数也进了仓库** —
  Both READMEs told a reader that `npm run ci` runs 98 test files and 1850 deterministic tests. The suite had grown past that
  and neither number was ever revisited, so anyone sizing the gate from the README undercounted it by five files and 98 tests.
  Both now read **103 test files / 1948 deterministic tests**, the count a full `vitest run` on this machine printed and the
  same one the 0.13.45 release gate reported, so the number a reader plans around is the number the suite runs. The same merge
  brings the judge leg's real-machine evidence for the 0.13.44 key-refusal re-ask into the repo under
  `.rsi/evidence/judge-leg-soak-2026-11-26/`: the full gate output those two counts were read from, plus two soak runs that
  point only the verifier route at a proxy answering the first call with 401. The green run re-asked the same route inside the
  same attempt, ran the worker leg once, finished `completed`, and never wrote the refused route down as dead; the red one, a
  proxy refusing every call, prints the audit trail's literal `judge re-fired` and leaves every routing row on chain 0. What the
  user sees: a suite size they can plan around, and a 0.13.44 claim they can check against the run that produced it. No plugin
  behaviour changed: this release corrects documentation and lands evidence.
  **Upgrade note: nothing to prepare — no key, schema, default or stored record changed.**
  / 两份 README 以前都说 `npm run ci` 跑 98 个测试文件、1850 条确定性测试。套件早长过这个数，两个数字一直没人回头改，照着
  README 估门禁规模的人会少算五个文件、98 条测试。现在两份都写着 **103 个测试文件 / 1948 条确定性测试**：这是本机完整跑一次
  `vitest run` 打印出来的数，也是 0.13.45 发版门禁报出的同一个数，所以读者拿来规划的正是套件真实的量。同一次合并还把判腿针对
  0.13.44「钥匙被拒就在同一条路由上再问一次」的真机证据放进了仓库，在 `.rsi/evidence/judge-leg-soak-2026-11-26/` 下：
  既有读那两个数所用的完整门禁输出，也有两次真机 soak，只把裁判那条腿指到一个「第一次调用回 401」的小代理上。绿的那一跑
  在同一次尝试里又问了同一条路由，干活那条腿只跑一遍，整轮收在 `completed`，被拒的路由没有被记成死路；红的那一跑小代理
  每次都回 401，报告的技术审计尾逐字打出 `judge re-fired`，路由台账每一行仍停在 chain 0。用户看到的：估测试规模时可以直接
  照 README 的数，0.13.44 的那句承诺也能对着跑出它的那次运行去核。插件行为没有变化，这一版只订正文档、补上证据。
  **升级须知：不用准备任何东西——没有键、schema、默认值或已存记录变化。**

## [0.13.45] - 2026-11-26

### Fixed / 修复

- **The boundary planner now sees what already settled, with each verdict and title / 波边界那个规划子现在真的看得到已经沉淀的任务，连判决和标题一起** —
  A run that reaches a wave boundary asks the same planner to fold any new demand into the waves that have not started, and the prompt hands it
  the settled half of the plan as a list. That list was built from a bare id → status map while the prompt printed each row's verdict and title,
  so on a live machine every settled line read `- count-agents [undefined] `: the boundary child could not tell which tasks had passed, what they
  were called, or what they produced evidence for. It now receives the settlement rows themselves, so every settled line reads
  `- count-agents [verified] Count the agents` — the verdict and the title the plan gave the task. What the user sees: a demand added while a run
  is working is judged against a plan whose finished half is visible to the planner instead of a blank, so it is less likely to be merged onto a
  settled task or to miss a dependency on one. **Upgrade note: nothing to prepare — no key, schema, default or stored record changed.**
  / 一次运行走到波边界时，会请同一位规划子把新要求并进还没开始的波，提示词里把计划已经沉淀的那一半列出来。这一列以前由「编号 → 状态」
  的纯字符串表拼出来，而提示词读的是每一行的判决与标题，于是在真机上每一行都读作 `- count-agents [undefined] `：边界子看不出哪些任务过了、
  它们叫什么、为哪些内容留下过证据。现在传的是结算行本身，所以每一行读作 `- count-agents [verified] Count the agents`——判决和计划给它的标题都在。
  用户看到的：跑中加进来的要求，是拿一份「做完的那一半看得见」的计划来判的，而不是对着空白判，因此更不容易被并到已沉淀的任务上、
  也不会漏掉对它们的依赖。**升级须知：不用准备任何东西——没有键、schema、默认值或已存记录变化。**

## [0.13.44] - 2026-11-26

### Fixed / 修复

- **A refused key is asked once more on the same route before the run pays for it / 钥匙被拒时，运行会先在同一条路由上再问一次** —
  A provider that answers 401/403 — a refused key, an expired virtual key, a gateway that mints its own upstream credential — used to end the
  call for good: the judging leg recorded "no judgement" and the whole attempt was retried, which re-ran the worker for a verdict nobody made,
  and the planning leg degraded to the fallback split, which can never report the objective as completed. The refusal is often about one
  request rather than the route, so a refused call is now repeated once, on that same route, before anything more expensive is spent: the two
  judging legs re-ask the judge inside the same attempt, and the planning leg re-asks the plan once, aimed at the route that refused and never
  a walk down the chain (at most one extra child call). The route itself is still never written down as dead — a second failure cannot supply
  what a key needs — so the dead-route table keeps counting only timeouts, dropped connections, 5xx and the 429 the operator's switch keeps on
  its route. What the user sees: a run whose gateway refuses the first call with a key error finishes instead of falling back or re-running
  work it had already done. **Upgrade note: nothing to prepare — no key, schema, default or stored record changed.**
  / 供应商回 401/403（钥匙被拒、虚拟密钥过期、网关自己换上游凭据）以前会把这通调用彻底结束：判腿记成「没有判」，于是整轮重试、连干活的那条腿
  也重跑一遍，只为拿一个谁都没做过的判决；规划腿则退到兜底切分，而兜底计划永远报不出「已完成」。拒往往只针对这一次请求、不是这条路，
  所以被拒的调用现在会在同一条路由上先重发一次，再谈别的开销：两条判腿在同一次尝试里把裁判再问一遍，规划腿把计划再问一次
  （对准拒的那条路由，绝不顺着链再走一遍，最多一次额外的子调用）。这条路本身仍然不会被记成「死路」——第二次失败也变不出一把钥匙，
  所以死路表仍然只数超时、掉线、5xx 和操作员开关留在原路由上的 429。用户看到的：网关第一次用钥匙错误拒掉调用的那种运行，会照常跑完，
  而不是退到兜底或把已经干完的活重跑一遍。**升级须知：不用准备任何东西——没有键、schema、默认值或已存记录变化。**

## [0.13.43] - 2026-11-26

### Fixed / 修复

- **A demand added while a run is working now joins the plan instead of being refused over how it was written / 跑中加进来的要求现在真的会并进计划，不再因为写法被拒** —
  The boundary planner is asked to change the plan through one structured answer, and that answer's shape was, until now, one undifferentiated
  object: nothing said where a task's own fields go, so a live boundary on 2026-11-26 wrote `id`, `title` and `objective` beside `action`
  instead of inside `task`, left out the expected output and the acceptance criteria entirely, and pointed its dependency at a name it had
  invented. The plan did not move, and the demand the run had correctly understood was spent for nothing. Two things changed, and they answer
  two different faults. **What the answer should look like is now spelled out**: the answer's schema describes each of the three edits
  separately (add / update / remove), says that every task field belongs inside `task`, names the fields an added task must carry, and the
  prompt carries one complete worked example instead of a shape summary. **And the nesting level itself is no longer a reason to refuse**:
  a task body written beside `action` is lifted before the merge reads it, on both sides of the boundary, so an edit that says what the task
  is gets merged. What a lift does *not* do is invent content — an added task still has to carry a title, an objective, an expected output and
  at least one acceptance criterion, because a task without them cannot be verified, and the refusal now names exactly which of them is
  missing. A dependency still has to be a task id the plan actually has: an invented one is refused and named rather than quietly dropped,
  since dropping it would let the new task run before the work it needs. **Upgrade note: nothing to prepare — no key, schema, default or
  stored record changed; an existing plan or report reads exactly as before.**
  / 波边界那个规划子代理只能靠一条结构化回答改计划，而这条回答的形状以前是一团没有任何说明的对象：没有任何地方说清一个任务自己的字段该写在哪，
  于是 2026-11-26 真机上的边界子把 `id`、`title`、`objective` 写在 `action` 旁边而不是 `task` 里面，`expectedOutput` 与验收标准干脆没写，
  依赖还指向一个它自己编的名字。计划没动，那条运行其实已经读懂的要求就这么白花了。这次改了两件事，对应两种不同的毛病。
  **回答该长什么样，现在写清楚了**：回答的 schema 把三种编辑（加 / 改 / 删）分别描述，说明任务自己的每个字段都属于 `task` 里面，
  点名一条新增任务必须带的字段；提示词里也给了一个完整的例子，而不是只描述形状。**而嵌套层级本身不再是被拒的理由**：
  写在 `action` 旁边的一整套任务字段，会在合并读到它之前被提到 `task` 里，两侧（脚本与合并器）都如此，所以一条说清了任务是什么的编辑会被并进去。
  提上来**不会**做的是编内容——新增任务仍然必须带标题、目标、预期产出与至少一条验收标准，因为缺了这些就没法验收；拒绝时会点名缺的是哪一个。
  依赖仍然必须是计划里真有的任务编号：编出来的会被拒绝并点名，而不是悄悄丢掉，因为丢掉它会让新任务在它需要的工作之前就跑起来。
  **升级须知：不用准备任何东西——没有键、schema、默认值或已存记录变化；已有的计划与报告读起来和以前一字不差。**

## [0.13.42] - 2026-11-26

### Fixed / 修复

- **A message typed while a run is working now joins that run / 跑中发出的那句话现在真的会并进正在跑的计划** —
  Until now the channel was open and nobody could reach it: `dsh_workflow` occupies the turn that calls it, so the next message in
  that conversation waited for the turn to end, and `dsh_steer` therefore always answered "this block has no workflow running".
  The plugin now reads the Host's own inbox event — every message that enters a live conversation is announced the moment it is
  spliced in, which is *while* the tool call is still running — and queues the text for the working run in that conversation. The
  boundary planner then receives it with `workflow_replan_intents` and merges it into the waves that have not run yet, so settled work
  is not redone. Only a person's own prompt counts: scheduled beats, card answers, injected context, child-agent prompts and
  anything this build does not recognise are ignored, and a conversation with no run working in it ignores the message completely.
  **A merged message is still an ordinary message**: it stays in the conversation and is answered on its own round as well, so the
  user sees both the plan absorbing the demand and a reply to it. Nothing else changed: the `replan` switch still decides whether a
  channel exists at all, the queue is bounded as before, and a demand that arrives after the last boundary is counted in the log.
  **Upgrade note: nothing to prepare — no key, schema, default or stored record changed.**
  / 以前通道是开着的，却没有人够得着它：`dsh_workflow` 占着发起它的那一轮，所以同一段对话里的下一条消息要等这一轮结束，
  `dsh_steer` 也就总回答「这一块现在没有在跑的 workflow」。现在插件读宿主自己的收信箱事件——任何一条进入活对话的消息在被放进去的那一刻
  就会宣布，而那一刻工具调用还跑着——并把正文排进这段对话里正在跑的那一轮。波边界那个规划子代理随后用 `workflow_replan_intents` 取走它，
  并进还没跑的波次，已验证的成果不重做。只有真人自己的一句话算数：定时心跳、卡片答复、注入的上下文、子代理的提示词，以及这个版本不认识的
  任何来源，一律不理；这段对话里没有在跑的东西，消息就完全不理。**并进去的那句话仍然是一条普通消息**：它留在对话里，还会另有自己的一轮回复，
  所以用户既看到计划把它吸收进去、也看到对它的回答。其余没变：`replan` 开关仍然决定有没有通道，队列上限照旧，
  最后一道边界之后才到的要求照样在日志里记个数。**升级须知：不用准备任何东西——没有键、schema、默认值或已存记录变化。**

## [0.13.41] - 2026-11-26

### Fixed / 修复

- **A demand sent while a run is working reaches that run again / 跑中插话又能送进正在跑的那一轮** —
  Every run now opens its own live channel when it starts: the conversation it belongs to is what a mid-run demand is looked up by,
  the boundary planner child is handed the run's token, and the queue is closed when the run settles, so a message can never be
  promised a channel that belongs to a run that already ended. A demand queued with `dsh_steer` while the run works is merged into
  the remaining plan at the next wave boundary — settled work is not redone — and a demand that arrives after the last boundary is
  counted in the log instead of vanishing. Since 0.13.35 nothing opened that queue, so `dsh_steer` always answered "this block has
  no workflow running" and a mid-run demand could not be merged at all. The `replan` switch still decides whether a channel exists:
  off means every message is its own round, exactly as before, and a run that is given no conversation has no channel.
  **Upgrade note: nothing to prepare — no key, schema, default or stored record changed.** The one thing a reader should expect is
  the cost the switch always described: a run with several waves spends one planner-route call per boundary (at most four per run),
  because "nothing was queued" is only knowable by asking.
  / 现在每一轮跑起来时都会给自己开一条活通道：跑中插话按「哪个会话」找到它，波边界那个规划子代理会拿到这一轮的口令，
  运行结束时队列随之关闭，所以一条消息不会被许诺一条已经结束的运行还开着的通道。跑中经 `dsh_steer` 排进来的要求，
  会在下个波边界并进还没跑的计划——已验证的成果不重做；最后一道边界之后才到的要求会在日志里记个数，不会凭空消失。
  从 0.13.35 起没有任何东西开过这个队列，所以 `dsh_steer` 总是回答「这一块现在没有在跑的 workflow」，跑中的要求根本并不进来。
  `replan` 开关仍然决定有没有通道：关掉就是每条消息另起一轮、与以前一致；没有告诉它会话的运行也不开通道。
  **升级须知：不用准备任何东西——没有键、schema、默认值或已存记录变化。** 该预期的一件事是这颗开关一直写着的代价：
  多波的运行每道边界花一次规划路由调用（一轮最多四次），因为「队列是不是空的」只有问了才知道。

## [0.13.40] - 2026-11-26

### Changed / 变更

- **The progress page is one flow chart: every step a node, where it got to lit, what is left counted / 进度页就是一张流程图：每一步一个节点，走到哪一盏亮着，还剩几步写在一行里** —
  The page used to ask a reader to assemble the run out of four neighbouring answers — a 「现在」 headline, an equal-segment bar, a
  step list, a history — with the guardian in a second column. It is one figure now. From 起点 to 终点 each leg the run actually
  recorded is a node (规划 / 执行 / 检查 / 复核 / 汇总), a leg it visited twice keeps one node per visit and says which visit it was,
  the steps already passed are green, the one being worked on is lit, the ones still ahead are grey and dashed, and a leg that broke
  is amber. Each node carries its own calls underneath, closed until you press it, one line each: the moment, the gate, what came
  back, and the way into that child session. The line under the figure is the whole count — 还剩 N 步 / 共 M 步 — and there is no
  explanatory sentence anywhere on the page. Under 720 px the figure stacks into one column. What went away with the four zones: the
  「现在」 headline, the segment bar, the amber bar, 「后面还有」, the step list, the 「经过」 log and its fold, the 「交卷」 card, the
  two columns, and the two hint lines under the dock. What stayed, word for word: the run name with its five-state chip, the
  guardian panel, and the dock's two buttons that only fill the box. See D-159 and D-160. **Upgrade note: nothing to prepare — no
  key, schema, default or stored record changed.**
  / 这一页以前要读者从四个相邻的答案里自己拼出这次运行——「现在」主标题、一条等分分段条、一份步骤清单、一段「经过」——Guardian 还另占一列。
  现在只有一张图：从「起点」到「终点」，这次运行真的记录过的每一条腿都是一个节点（规划 / 执行 / 检查 / 复核 / 汇总），去过的腿每去一次各占一个
  节点并写明是第几次，已经过的是绿的，正在做的那颗亮着，还没到的灰着、虚线，断过的腿是琥珀色。每个节点下面挂它自己的那些调用，按一下才展开，
  一行一条：时刻、哪道门、回来的结果、进那个子会话的入口。图下面那一行就是全部计数——「还剩 N 步 / 共 M 步」——页面上没有任何一句说明文字。
  720 像素以下，图竖起来排成一列。跟着四区一起退场的：「现在」主标题、分段条、琥珀条、「后面还有」、步骤清单、「经过」及其折叠、「交卷」卡、
  两栏、dock 下面那两句提示。一字未动保住的：运行名与五态胶囊、Guardian 那一块、dock 上只填框不代发的两颗按钮。见 D-159 与 D-160。
  **升级须知：不用准备任何东西——没有键、schema、默认值或已存记录变化。**

- **The summary node says why nothing was handed in / 「汇总」节点会说清「为什么没交卷」** —
  When every summary draft is rejected, the 「汇总」 node on the flow chart turns amber, and how many drafts were turned back and which
  gate the last one failed at are written in the calls that node opens — one line each, in the run's own words. A run that did hand a
  draft in looks exactly as it did before, and the page still carries no new always-on explanatory sentence. The rejection is also
  recorded as its own progress event, which is what lets the page say it at all. See D-158.
  / 汇总的每一稿都被退回时，流程图上的「汇总」节点转琥珀，退回了几稿、最后卡在哪道门，都写在点开该节点后展开的调用行里——一行一条，
  用运行自己那句话；交过稿的运行看起来与以前完全一样，页面上也仍然没有新的常显说明文字。这条结论同时作为独立的进度事件记录下来，
  页面才说得出这句话。见 D-158。

### Upgrade note / 升级须知

- **Nothing to prepare — upgrade whenever you like / 这次升级前不用准备任何东西，想升就升** —
  This version changes only what the progress page draws: a run is one flow chart, every step its own node (green behind you,
  lit where you are, grey and dashed ahead, amber where a leg broke), pressing a node opens that leg's own calls, and the only
  line under the figure is 「还剩 N 步 / 共 M 步」. When every summary draft is turned back, the 「汇总」 node turns amber and the
  calls it opens say how many drafts came back and which gate stopped the last one, in the run's own words, with no 「交卷」
  card and no new always-on sentence; a run that did hand a draft in looks exactly as before. No profile key, no setting, no
  default and no stored record changes, so there is nothing to delete, add or reconfigure before upgrading, and a profile that
  already runs 0.13.39 needs no preparation at all.
  / 这个版本只改了进度页画什么：一次运行就是一张流程图，每一步各占一个节点（走过的绿、正在做的亮着、还没到的灰虚线、断过的琥珀），
  按一下节点就展开这一条腿自己的调用，图下只有一行「还剩 N 步 / 共 M 步」。汇总的每一稿都被退回时，「汇总」节点转琥珀，点开它写着的
  调用行里会说明退回了几稿、最后卡在哪道门，用的是运行自己那句话，不再有「交卷」卡片，也没有新增常显说明文字；交过稿的运行看起来与以前
  完全一样。档案里的键、设置、默认值和已经存下来的记录都没有改动，所以升级前没有任何东西要删、要加、要重配；已经在跑 0.13.39 的档案
  什么都不用准备。

## [0.13.39] - 2026-11-25

### Changed / 变更

- **The progress tab is one page now: where you are, what is left, and what came back / 进度页变成一页：你在哪一步、还剩什么、交回来的是什么** —
  The old tab drew a fixed six-stage spine (start, plan, execute, verify, summarize, end) with a percentage, a settle bar and a
  task band hanging off it, so a run with many plan tasks squeezed every stage name into an ellipsis and two parallel calls looked
  exactly like two sequential ones. It is replaced by a single page: the run's own name and a five-state chip at the top, a
  「现在」 headline naming the step being worked on with one line of context under it, one segment per declared step (green done,
  blue running, amber not passed, grey not started), an amber flag when the current step is being redone, a 「后面还有」 line, the
  step list with each task's 执行 → 检查 → 复核 chain, a 「经过」 log with one line per call and its time, and a 「交卷」 card naming
  the draft that shipped. The percentage, the settle bar and the spine are gone: they answered questions the page now answers in
  words, and the spine is what hid the plan. See D-156.
  / 旧进度页画的是一条固定六段脊椎（起点、规划、执行、检查、汇总、终点），旁边挂百分比、结算条和任务带；计划任务一多，每个阶段名都被压成省略号，
  两条并行调用和两条串行调用看起来完全一样。现在换成单页：顶部是 run 自己的名字与五态胶囊，下面是「现在」主标题（正在做哪一步）加一行小字，
  再下面一步一段的分段条（绿=做完、蓝=在做、琥珀=没过、灰=没开始）、当前步在重做时的琥珀提示条、「后面还有」一行、带每步 执行 → 检查 → 复核
  链的步骤清单、「经过」逐行日志（每行一条调用与它的时间），以及写明交的哪一稿的「交卷」卡。百分比、结算条和脊椎都删掉了：它们回答的问题，
  这一页现在用话说清楚；而脊椎正是把计划挡住的那个东西。见 D-156。
- **Failure is amber, never red / 失败用琥珀，不用红** —
  A task that did not pass used to paint the card, the stage segment, the settle bar and the vertical wire red — including wire
  segments that pointed at tasks that had not run yet. Now only the line that actually failed is amber, and a failure that a later
  attempt recovered stops tinting anything. The chat task card speaks the same five-state vocabulary as the tab it summarizes.
  / 没过关的任务以前会把卡片、阶段段、结算条和纵向连线一起染红——连指向还没跑的任务的线也红。现在只有真正失败的那一行是琥珀色，
  后面一次尝试已经翻案的失败不再给任何东西上色。聊天里的任务卡片与它汇总的那个 Tab 用同一套五态词。
- **The button fills the box; it never sends for you / 按钮只填输入框，不替你发送** —
  「开工」 and 「收下这版」 put the approval word (`确认` / `yes`) into the composer and stop there. Sending stays your action, and the
  word is one the workflow's own approval check accepts, so one Enter is all it takes. A composition without the conversation service
  gets no button at all rather than a button that would do nothing.
  / 「开工」和「收下这版」把批准词（`确认` / `yes`）填进输入框就停住。发送仍然是你自己的动作，而这个词正是工作流自己的批准检查认的那一个，
  所以按一下回车就行。组合里没有 conversation 服务时，页面不渲染按钮，而不是渲染一颗按了没反应的按钮。

### Upgrade note / 升级须知

- **Nothing to prepare — upgrade whenever you like / 这次升级前不用准备任何东西，想升就升** —
  This version changes only what the progress tab draws and the words it uses: the tab is one page instead of a six-stage
  spine, a failure is amber instead of red, and the two approval buttons fill the composer without sending it. No profile
  key, no setting, no default and no stored record changes, so there is nothing to delete, add or reconfigure before
  upgrading, and a profile that already runs 0.13.38 needs no preparation at all.
  / 这个版本只改了进度页画什么、以及页面上写的字：进度页从一条六段脊椎变成一页，失败用琥珀色而不是红色，两个批准按钮只把批准词填进输入框、
  不替你发送。档案里的键、设置、默认值和已经存下来的记录都没有改动，所以升级前没有任何东西要删、要加、要重配；
  已经在跑 0.13.38 的档案什么都不用准备。

## [0.13.38] - 2026-11-25

### Changed / 变更

- **An old key left in your profile no longer switches the workflow off / 档案里留着旧键，不再把工作流关掉** —
  Upgrading used to have one nasty edge: if your profile still carried a line the plugin had deleted (`mode: triage` was the
  common one), the plugin refused to activate that row, and the workflow simply disappeared from the interface. It now loads
  normally. The leftover line is ignored — it changes nothing — and you are told which one it was, once in the load log and
  again as a short notice on the plugin's settings page (a yellow line right under the upgrade card, naming the key: delete it
  whenever you feel like it, or leave it, it does nothing either way). A line the plugin never knew, such as a misspelling, is
  still refused with a suggested correct spelling, because that kind of mistake would otherwise look like a setting that does
  nothing. See D-155.
  / 以前升级有一个坑：如果你的档案里还留着插件已经删掉的一行（最常见是 `mode: triage`），插件会拒绝激活那一行，工作流就从界面上
  消失了。现在会正常载入：残留的那一行被忽略、什么都不改，同时会告诉你它是哪一个——载入日志里说一次，插件设置页上也提示一次
  （升级卡片下面一条黄色提示，点名是哪个键；想删就随手删掉，不删也行，它什么都不做）。插件从来不认识的行（比如拼错了）还是会被拒绝，
  并给出正确的写法，因为那种错误不拦下来，就会变成一个「设了也不生效」的开关。见 D-155。
- **Allowed and removed keys are now two different things, in the docs and in the code / 文档和代码里，「接受的键」和「删掉的键」终于分开了** —
  Both READMEs, the architecture note and the upgrade note used to describe a leftover removed key as "rejected as an unknown
  key"; that sentence is gone, because it is no longer true. The behaviour now documented is the behaviour that runs: ignored,
  named, and safe to delete.
  / 两个 README、架构说明和升级须知以前都把残留的旧键说成「被当未知键拒绝」；这句话已经删掉，因为它不再成立。现在写的就是实际
  行为：忽略、点名、随手可删。

### Upgrade note / 升级须知

- **Nothing to prepare this time — upgrade whenever you like / 这次升级前不用准备任何东西，想升就升** —
  If your profile's patch file still carries a `mode:` line or a `legacyGate:` line under the `dsh-workflow` entry, that is now
  fine: the row activates normally, both lines are ignored, and the plugin names each leftover key once in its load log and
  once in a short yellow notice on its settings page (Settings → Workflow), so you know exactly which line to delete. Delete it when convenient, or don't — nothing breaks and
  nothing is lost either way. (Before this version those two leftovers refused the row, which is why the previous note asked you
  to delete them first.) If neither line is present, there is nothing to do either.
  / 如果你的档案补丁文件里，`dsh-workflow` 那一行下面还写着 `mode:` 或 `legacyGate:`，现在没关系了：这一行会正常激活，两行都被
  忽略，插件会在载入日志里说一次、在设置页（设置 → Workflow）上一条黄色提示里点名是哪一行，所以你知道该删哪个。方便时删掉就行，不删也可以——不会坏，
  也不会丢东西。（在这个版本之前，这两行会让那一行拒绝激活，所以上一条升级须知才让你先删掉。）如果这两行本来就没有，同样什么都不用做。

## [0.13.37] - 2026-11-25

### Fixed / 修复

- **A session that never ran `/workflow` no longer shows the switch as on / 没打过 `/workflow` 的新会话，开关不再显示「开」** —
  The route folds your configured default into what it answers for a session with no record, but the block intake reads the session's own record, so that session showed a green "On" and refused every block with `mode-off`. The switch now says `Not on · not set yet` in that state, with an unlit pill and a hollow lamp, and one click turns the session on for real (it writes `enabled: true`). The route, `/workflow status` and the settings page still answer the effective value — the two are meant to differ, see D-154.
  / 对于没有任何记录的会话，路由会把你配置的默认值折进答复里，但接单台只认会话自己的记录，于是那种会话的开关显示绿色「开」、接单却全被拒成 `mode-off`。现在这种状态下开关显示「未开 · 还没设过」、灰胶囊、空心指示灯，点一下才真正打开（写的是 `enabled: true`）。路由、`/workflow status` 和设置页照旧报有效值——两边本来就该不一样，见 D-154。
- **The rate-limit (429) switch finally has a control on the settings page / 设置页里那个限流（429）开关终于有控件了** — `switchOnRateLimit` was the one declared field out of fourteen that had a label, a hint and a schema entry in both languages and no control at all: you could read that it existed and still not change it. It now has a real row in the "Who does what" card, right after the guardian and before the five role chains: a switch, its on/off state word, and the hint underneath. The default is still on and nothing about the behaviour changed — a 429 still advances the chain and switching it off still leaves the 429 on its route for the task retry. No schema change, no new copy keys, no change to the defaults.
  / `switchOnRateLimit` 曾是 14 个声明字段里唯一一个「中英都有 label 和提示、schema 里也有、页面上就是没有控件」的字段：读者能看到它存在，却改不了它。现在它在「谁来干」那张卡里有了一行真的控件，位置在守卫之后、五条角色链之前：一个开关、它的开/关状态词，下面一行提示。默认值仍然是开，行为一个字没改——限流（429）仍然换到链上的下一个模型，关掉之后 429 仍然留在原路由交给任务重试。不改 schema、不加文案键、不动默认值。
- **`/workflow on` now says what it really does / `/workflow on` 现在说的是实话** — The command used to answer that every message would run the full plan→execute→verify workflow, which nothing has done since `0.13.35`. It now says the truth in two short sentences: turning it on lets the model commission reviewed blocks of work in that session, and messages themselves are not turned into a workflow. The off answer, the stored record and the intake's own admission rule are unchanged.
  / 以前 `/workflow on` 会回答「每条消息现在都跑完整的 plan→execute→verify 工作流」，而从 `0.13.35` 起没有任何东西会这么做。现在它用两句短话说实话：打开之后，这个会话里模型可以把工作拆成可复核的块来下单；消息本身不会被变成一次工作流。关闭时的回答、存下来的记录，以及接单台自己的准入规则都没有改。
- **The settings page and both READMEs now say what the switch really does / 设置页与两个 README 现在说的是实话** — The first group on the settings page was titled "Master switch" with the field "Work hard by default", and the status line promised "the workflow tool is available" — none of which has been true since `0.13.35`. The group is now "Session default", the field "Default before /workflow", and the status line says what a session with no `/workflow` record reports, adding that opening a reviewed block still needs that session to run `/workflow` itself. The `/workflow on` receipt gained the same missing premise: the intake's tools only exist while the block intake is switched on. Both READMEs drop the deleted `auto`/`full` mode selector and describe the five groups the page really renders, including the one-line hints on the two budget fields and the upgrade card at the bottom.
  / 设置页第 1 组以前叫「总开关」，字段叫「默认下大力气」，状态行写着「工作流工具可用」——从 `0.13.35` 起这些都不再成立。现在这组叫「会话默认」，字段叫「没打 `/workflow` 时的默认」，状态行说的是「还没打过 `/workflow` 的会话报什么」，并补上那句缺了的前提：要在这个会话里开可复核的块，还得这个会话自己打一句 `/workflow`。`/workflow on` 的回执也补上了同一个前提：接单台的工具只在它打开时才存在。两个 README 删掉了早就删除的 `auto`/`full` 模式选择器，改成页面真正渲染的五组，包括两个预算字段各自的一行说明和最底下那张升级卡片。

### Upgrade note / 升级须知

- **Delete the leftover `mode:` and `legacyGate:` lines from your profile before you upgrade / 升级前先把档案里 `mode:` 与 `legacyGate:` 那两行都删掉** —
  If your profile's patch file still carries a `mode:` line or a `legacyGate:` line under the `dsh-workflow` entry, the plugin will refuse to
  activate that row after the upgrade and the workflow simply disappears from the interface. Either line on its own is enough to do it, so
  deleting only one of them still leaves the row refusing to activate. Nothing is lost — your settings and records are untouched — but you have
  to restart with both lines gone for the plugin to come back. So: **before** upgrading, open `<your profile directory>/cordis.patch.yml`, find
  the `dsh-workflow` entry, delete the leftover `mode:` line **and** the leftover `legacyGate:` line beneath it, save, then upgrade. Both keys
  were removed together with the old front desk, so a stored value is rejected as an unknown key. If neither line is present in your file, there
  is nothing to do. We have not edited anybody's profile for you.
  / 如果你的档案补丁文件里，`dsh-workflow` 那一行下面还写着 `mode:` 或 `legacyGate:`，升级之后这一行会**拒绝激活**，症状就是工作流从界面上消失。
  这两个键留下任何一个都会这样，只删掉其中一个，那一行仍然拒绝激活；什么都没丢——设置和记录都还在——但必须把两行都删掉再起，插件才会回来。
  做法：**升级之前**打开 `<你的档案目录>/cordis.patch.yml`，找到 `dsh-workflow` 那一行，把它下面写着 `mode:` 的那一行**整行删掉**，
  再把写着 `legacyGate:` 的那一行也**整行删掉**，保存，然后升级。这两个键在 0.13.35 就随旧前台一起删了，存着值会被当未知键拒绝。
  如果你的文件里这两行都没有，什么都不用做。我们**没有**替你改过任何档案。

## [0.13.36] - 2026-11-25

### Fixed / 修复

- **Turning the workflow off by typing `/workflow off` now moves the switch at the bottom of the message box by itself / 打字关掉工作流，对话框底部那个开关现在会自己跟着变** —
  The command was always writing the truth: it really did turn the workflow off for that session. What lagged was the screen. The switch had read the
  session once when the page loaded and never looked again, so after `/workflow off` it kept saying on until you reloaded the page or clicked it. Now it is
  told when the session's record is written and asks once more, so it flips in about half a second — no reload, no click, and nothing running on a
  timer in the background. `/workflow on` behaves the same way. If that second read fails, the switch keeps the state it was already showing instead of
  reporting an error you did nothing to cause.
  / 以前用 `/workflow off` 关掉工作流，记录其实一直写对了——工作流真的关了，慢的是屏幕。那个开关只在页面加载时读了一次会话，之后不再看，所以打完
  `/workflow off` 它还写着「开」，得刷新页面或者点它一下才对。现在只要这条记录被写入，按钮就会被告知，并自己再问一次，半秒左右就跟着变：不用刷新、
  不用点，后台也没有任何东西在定时跑。`/workflow on` 同理。万一这次重读失败，开关保持它已经显示的状态，不会弹出一条你没做错什么却要看的错误。

### Upgrade note / 升级须知

- **Delete the leftover `mode:` and `legacyGate:` lines from your profile before you upgrade / 升级前先把档案里 `mode:` 与 `legacyGate:` 那两行都删掉** —
  If your profile's patch file still carries a `mode:` line or a `legacyGate:` line under the `dsh-workflow` entry, the plugin will refuse to
  activate that row after the upgrade and the workflow simply disappears from the interface. Either line on its own is enough to do it, so
  deleting only one of them still leaves the row refusing to activate. Nothing is lost — your settings and records are untouched — but you have
  to restart with both lines gone for the plugin to come back. So: **before** upgrading, open `<your profile directory>/cordis.patch.yml`, find
  the `dsh-workflow` entry, delete the leftover `mode:` line **and** the leftover `legacyGate:` line beneath it, save, then upgrade. Both keys
  were removed together with the old front desk, so a stored value is rejected as an unknown key. If neither line is present in your file, there
  is nothing to do. We have not edited anybody's profile for you.
  / 如果你的档案补丁文件里，`dsh-workflow` 那一行下面还写着 `mode:` 或 `legacyGate:`，升级之后这一行会**拒绝激活**，症状就是工作流从界面上消失。
  这两个键留下任何一个都会这样，只删掉其中一个，那一行仍然拒绝激活；什么都没丢——设置和记录都还在——但必须把两行都删掉再起，插件才会回来。
  做法：**升级之前**打开 `<你的档案目录>/cordis.patch.yml`，找到 `dsh-workflow` 那一行，把它下面写着 `mode:` 的那一行**整行删掉**，
  再把写着 `legacyGate:` 的那一行也**整行删掉**，保存，然后升级。这两个键在 0.13.35 就随旧前台一起删了，存着值会被当未知键拒绝。
  如果你的文件里这两行都没有，什么都不用做。我们**没有**替你改过任何档案。

### Changed / 变更

- **The switch at the bottom of the message box is now called the workflow switch, and says only on or off / 对话框底部那个开关现在就叫「工作流开关」，只说是开还是关** —
  Its label read `Workflow` in English and `workflow总开关` in Chinese, and its on-state read `On · full crew` / `开 · 全员模式` — the name of a mode that no longer
  exists, because the old front desk was deleted in 0.13.35. The label is now `Workflow switch` / `工作流开关` and the state is just `On` / `开`, set against
  `Off` / `关`. Nothing else moves: the same session record, the same request, the same click, the same three ways of saying off. Only the words on screen.
  / 标签原来是英文 `Workflow`、中文 `workflow总开关`，开着的时候读 `On · full crew` / `开 · 全员模式`——那个「全员模式」在 0.13.35 删掉旧前台之后就不存在了，
  屏幕上却还写着。现在标签统一叫 `Workflow switch` / `工作流开关`，状态只有 `开`，与 `关` 相对。别的都没动：同一条会话记录、同一个请求、同一次点击、
  同样那三种说法表示关。变的只是屏幕上那几个字。

### Removed / 移除

- **Dead code, not features: the last unused exports left by the 0.13.35 deletion are gone / 删掉的是死代码，不是功能：0.13.35 那次删除留下的最后一批没人用的导出已经清掉** —
  Nothing you can do produces a different result. The text renderer that relayed a report into the turn, and the front desk's
  single-call path, lost their last callers when the old front desk was deleted in 0.13.35; this version removes them, together with
  the private constants and record types only they read, and rewrites the twelve test files that still reached for them. Nineteen
  checks went with them, each one measuring a mechanism that no longer exists; everything else in those files is unchanged and still
  runs. No configuration key, tool, message wording or settings-page field moves, and nothing installs or upgrades differently.
  / 你能做的事，没有一件结果会变。把报告转述进这一轮的那段文字渲染，和旧前台那条单次调用路径，在 0.13.35 删掉旧前台时就失去了最后
  一个调用者；这一版把它们删掉，连同只有它们在读的私有常量与记录类型，并把仍然够到它们的十二个测试文件改写过来。十九条检查项随之
  删除，每一条量的都是一个已经不存在的机制；这些文件里其余的用例一字未改，照旧在跑。配置键、工具、消息措辞、设置页上的字段一个都没动，
  安装与升级的步骤也没有任何不同。

## [0.13.35] - 2026-11-25

### Added / 新增

- **The workflow settings are also a `Workflow` entry in the Host's Settings panel / 工作流设置同时成为宿主设置面板左列的「Workflow」一项** —
  The same settings page that the Plugins card opens is now registered a second time in the Settings panel's left column, as a peer of
  通用设置 / 模型 / 内置插件. One component, one data face, no page changes; the entry is named by the single word `Workflow` in both
  languages, with no description line, and the Plugins card stays — one page, two ways in. / 插件卡片打开的那个设置页，现在同时注册到
  宿主设置面板的左列，与「通用设置 / 模型 / 内置插件」平级。同一个组件、同一份数据面，页面本身没有改动；入口名两个语言都只有一个词
  `Workflow`，不带说明文字；插件页的卡片保留——一个页面，两条进来。
- **A heartbeat listener that can stand on its own / 一个能独立接管的心跳监听** — The plugin's own listener is what reviews the brakes and
  can stop a beat by itself: one listener owns them on every load, installed even with the block intake switched off. It keeps its own
  small record of a beat — what became of that beat — and never writes over the intake's record, which says which blocks still owe work.
  It is installed when the plugin loads, not a live toggle.
  / 复核刹车、能自己停掉一拍的是插件自己的那个监听：每次载入都只有这一个，接单台关着时也照样装上。它自己留一小行记录——这一拍
  怎么了——绝不覆盖接单台那行「还欠哪几个块」。它在插件载入时安装，不是热开关。

### Changed / 变更

- **The role that splits a block is now called the dispatcher / 「包工头」改叫「调度」** — The delegated agent that splits one block into
  subagents, accepts their results and writes no code is now named the dispatcher, in the tool descriptions, the preview line and the
  refusal messages alike. Nothing else moved: a block row still records `execution: "foreman"`, and the L1 dispatcher on the task board
  keeps its own name. / 把一块活拆给子代理、收结果、自己不写代码的那个角色，现在叫「调度」，工具说明、预览那一行和拒绝消息里都改了。
  其余没动：块账本里照样记 `execution: "foreman"`，任务板那一层的 L1 大管家还是它自己的名字。
- **Your messages are no longer intercepted by default / 默认不再有人拦你的消息** — An ordinary message goes straight to the model: no
  front-desk reply is inserted, and what you typed reaches the model word for word. The old front desk is gone, not merely switched off —
  no profile can bring it back. / 普通一句话直接到模型：中间不再插一条前台的转述，你打的字逐字到达模型。旧前台是删掉了，不是改成
  关着——没有档案能把它装回来。
- **The block tools refuse a session that has not turned workflow mode on / 没开 workflow 模式的会话，块工具会拒绝** — Ordering a block in a
  session that never turned the mode on is now refused, with the reason and the next step in the refusal itself, instead of going ahead.
  Turn the mode on first. / 在没打开 workflow 模式的会话里开块，现在会被拒绝，拒绝里就写着原因和下一步，而不是先干起来。
  先打开模式再开块。
- **One listener owns the heartbeat brakes on every load / 每次载入都只有一个监听管刹车** — The listener that reviews the brakes and can
  stop a beat is installed even when the block intake is switched off, so a scheduled loop the brakes have stopped stays stopped instead of
  running on with nobody left to stop it. / 复核刹车、能停掉一拍的监听，接单台关着时也会装上：被刹车停过的定时循环还是停着，
  不会变成没人管、接着跑。

### Removed / 移除

- **The old front desk is gone, together with the two keys that configured it — delete those keys before you upgrade, or the row will
  not activate / 旧前台连同配置它的两个键一起删掉了——升级前先把那两个键删掉，不然那一行不会激活** — **Before installing this version,
  open every `cordis.patch.yml` you carry and delete the `mode:` line and the `legacyGate:` line from the `dsh-workflow` entry.** A
  patch may carry only one of the two — many carry just `mode: triage`. If you do not, the plugin refuses to activate that row: it names
  the key it found (`removed configuration key "mode": it was removed in an earlier release and is no longer accepted; delete it from
  your patch`) and logs `1 entry did not activate`, so the symptom is "after upgrading, the workflow row did not activate" — the
  workflow looks like it disappeared. The front desk (and the classifier, captain, channel and history modules behind it) no longer
  exists: no profile can register it, and `legacyGate` / `mode` are removed keys, so no patch can turn it back on. With the desk gone the
  intake is on by default (`blockIntake` defaults to `true`), so the six block tools appear on a default load; the config surface is
  nineteen keys (sixteen on the settings page). The specs that covered the desk went with it — fourteen files, since their subject no
  longer exists — and what replaces them is a byte-level pin: a default load leaves eight message shapes untouched, including an
  over-long prompt, which is now handed on unchanged instead of being refused with a notice appended.
  / **安装这个版本之前，把你手上的每一个 `cordis.patch.yml` 打开，删掉 `dsh-workflow` 那一行下的 `mode:` 与 `legacyGate:`。**
  补丁里可能只有其中一个——很多只写了 `mode: triage`。不删的话，插件会拒绝激活那一行：它点名找到的那个键
  （`removed configuration key "mode": it was removed in an earlier release and is no longer accepted; delete it from your patch`），
  日志写 `1 entry did not activate`，症状就是「升级之后工作流那一行没激活」——看起来像工作流不见了。旧前台（以及它背后的分流、
  队长、通道、历史四个模块）整个删掉了：没有档案能再把它装回来，`legacyGate` 与 `mode` 成了移除键，也没有补丁能把它打开。
  前台没了之后接单台默认就是开着的（`blockIntake` 缺省 `true`），六个块工具在默认载入里就会出现；配置面是十九个键
  （设置页上十六个）。原先覆盖前台的测试跟着它一起走了——十四个文件，因为它们测的主题已经不存在——替代它的是一个逐字节的钉子：
  默认载入对八种消息形状一个字都不改，其中包括一条超长提示词，现在它原样交出去，不再被拒绝、也不再被追加一段通告。

### Fixed / 修复

- **While a question is open, your next vague message carries the earlier request / 问题还开着时，你下一句含糊的话会带上先前那条请求** —
  When the plugin has asked you which gear to use and you answer with something vague, it could previously satisfy that reply from what it
  already had on hand and quietly drop the request you were being asked about. Now the open question wins: the look-up still runs, but
  while a question is waiting it cannot answer in your place, so this turn asks again and carries both requests, and the answer you finally
  give answers both. / 插件问过你要用哪一档、而你回了一句含糊的话时，它以前可能拿手上已有的东西直接答这句，把刚才那条还没答的请求
  悄悄丢掉。现在开着的问句优先：查找照旧会做，但只要还有问题等着你回答，它就不能替你把这句话答掉——这一轮会再问一次、把两条请求
  一起带上，你最后给的那个答案同时回答两条。
- **Saying yes through a question card now counts as your approval / 点问题卡片说「确认」现在算你批准了** — When a
  block is ordered, you can approve it by clicking a question card instead of typing the word. The Host delivers that
  answer as a different kind of message, and both the block start and the gate only looked for a typed turn: the start
  refused with "no message after the preview contains the approval word" even though you had just clicked yes, and the
  gate logged your answer as an unrecognised source with nothing naming it. Both now share one definition of "the
  user's own words": a card answer counts for a block only when the question it answers was asked after the preview (a
  reply to an older question, or to a call that was never asked, approves nothing), and only the labels you picked are
  read — never the model's own question text that travels in the same payload. This applies where the Host's ask tool runs
  in its timed mode, which is what makes a card answer arrive as a message of yours at all; in the default blocking mode
  the answer is a tool result inside the same turn and never becomes a message. A card answer still does **not** start a
  turn by itself; that is unchanged and is a product decision, not an oversight. / 开一单活时，你可以点问题卡片说「确认」
  而不用自己打字。宿主把这种回答当成另一种消息送进来，而开工检查和门禁都只认「用户亲手打的那句话」：于是哪怕你刚点过
  确认，开工还是被拒成「预览之后没有一条消息包含确认词」；门禁则把你的回答记成认不出来的来源，一个字都没说明它是什么。
  现在两边共用同一个「用户自己说的话」的定义：卡片答案只有在**它回答的那个问题是在预览之后问的**才算数（答的是更早
  的问题、或者那个调用根本没问过，都不算），而且只读你选中的标签——绝不读同一份数据里模型自己写的问题
  文字。这条只在宿主的提问工具跑在**限时模式**时成立（只有那种模式才会让卡片答案变成一条「你的消息」）；默认的
  阻塞模式下，答案是同一回合里的工具结果，永远不会变成消息。卡片答案仍然**不会**自己开启一轮对话；这一点没变，
  它是产品决定，不是漏掉。

## [0.13.34] - 2026-11-25

### Added / 新增

- **A block intake: the split you approve is written down, and handing it in is judged / 接单台子：你点头的那份切分会被
  写下来，交工时有人判** — Off by default. When `blockIntake` is on, a task can be ordered as one approved split of up
  to three blocks. The split is shown to you first (titles, objectives, deliverables, acceptance items, write scopes,
  dependencies) and nothing is written until a user message repeats the approval word you were asked for; a start
  carrying a different split, or one whose approval word never appears in a message, is refused with the reason instead
  of starting work. An approved split becomes a ledger row under `$DSH_HOME/taskboards/dsh-workflow/` and every later
  change is a new appended version of the same row, never an edit — the file itself is the record of who accepted what,
  and when. Six tools drive it: order a block, claim one, hand one in, read one back, steer it, stop it. Handing a block
  in runs six deterministic checks first (every acceptance item answered by a task, real evidence text, declared
  artifacts present, every written path inside the approved scope, no dangling dependency, a four-line handoff) and only
  then asks an independent supervisor for a per-criterion verdict; the verdict is `pass` or `veto` with named reasons,
  written to its own append-only ledger, and re-submitting the same evidence returns the verdict already on file instead
  of writing a second one. A heartbeat that reaches a session still holding an open block is recorded as an observation
  in a third file — never as a verdict, and never as a version of a block. With the switch off, not one tool and not one
  listener is registered, so a profile that leaves it off keeps exactly the surface and the delivery decisions it had.
  / 默认关闭。打开 `blockIntake` 之后，一个任务可以按「一份你批准过的切分」下成最多三块。切分先给你看（标题、目标、
  交付物、验收条目、写范围、依赖），在你发出一条逐字包含确认词的消息之前什么都不写；提交时切分变了、或者确认词压根
  没在消息里出现，都会被连原因一起拒掉，而不是先干起来。批准过的切分落成 `$DSH_HOME/taskboards/dsh-workflow/`
  下的一行账本，之后每次变化都是同一行的**新追加版本**、绝不就地改——文件本身就是「谁在什么时候批了什么」的记录。
  驱动它的是六个工具：出单、认领、交工、回读、改方向、停下。交工时先跑六条确定性检查（每条验收都有任务认领、证据
  是真文字、声明的产物确实在、写过的路径都在批准范围内、没有悬空依赖、交接正好四行），全过之后才问一位独立监工逐条
  判断；判决只有 `pass` 或 `veto`，附具名理由，写进自己的只追加账本，同一份证据重交会回已有判决而不是再写一条。
  送到「还欠着活」的会话的心跳，记在第三个文件里当观测——既不当判决，也不占块的一个版本。开关关掉时一个工具都不
  注册、一个监听都不装，没要这个功能的档案保持原有工具面与原有投递决策。

### Changed / 变更

- **The configuration surface grows from nineteen keys to twenty / 配置面从十九个键变成二十个** — The new key is
  `blockIntake`, default `false`. It is a load-time switch, not a live one: the tools and the listener are registered
  once, when the plugin loads, so it is deliberately not projected onto the settings page — editing it there would
  promise an immediate effect that only a reload can deliver. Set it in the profile's `cordis.patch.yml`; a patch
  carrying it on an older build is refused at load with the accepted-key list, which now ends `… iterateTemplate,
  blockIntake, configVersion`. Everything else about the configuration surface is unchanged: the same nineteen keys
  keep their names, defaults and limits.
  / 新键是 `blockIntake`，默认 `false`。它是**载入期**开关、不是实时开关：工具与监听在插件载入时注册一次，所以它
  故意不投影到设置页——在那儿改会承诺一个只有重载才生效的「立即生效」。请在 profile 的 `cordis.patch.yml` 里写它；
  带着这个键的旧构建补丁会在载入时被连可接受键列表一起拒掉，那个列表现在以 `… iterateTemplate, blockIntake,
  configVersion` 结尾。配置面其余部分不变：原来那十九个键的名字、默认值与上限照旧。

## [0.13.33] - 2026-11-24

### Added / 新增

- **A run that did not finish now comes back with its complete machine record attached / 没跑完的一轮，
  回来时会带着完整的机器记录** — The report a caller receives has always been the readable answer: status,
  objective, what was confirmed, what was left open, and the final answer. Everything else the run captured —
  which plan it used and how it split the work, the wave partition, every attempt with its outcome, the
  verifier's per-criterion judgments and the evidence it looked at, the test commands that ran, the full
  trail of child calls and the routes they used, the dead routes, the limits in force and the chains
  configured for all five roles — was in the structured record but never in the text a reader ends up
  holding. Now it is: when a run ends `partial` or `failed`, the answer is followed by a section titled
  "Technical audit trail" that prints that record in full, and ends with "Audit trail complete." so a
  reader can tell a whole record from a cut one. A run that completes is unchanged, byte for byte — the
  trail is an addition for the reader who has something to investigate, not a new shape for every answer.
  The trail is a bounded copy, never the record itself: the structured result stays canonical, and a
  record too large for one message ends with a line naming the bound and pointing at that result instead
  of stopping silently. Nothing is stored twice and nothing new is written anywhere.
  / 调用方收到的那份报告一直是「人能读的答案」：状态、目标、确认了什么、还有什么没做完、以及最终答复。
  这一轮跑出来的其余东西——用的是哪种计划、怎么切的活、分了几波、每一次尝试的结果、核验者对每条验收
  条件的判断和它看的证据、跑过的测试命令、完整的子调用轨迹与所用路由、失效路由、生效的上限、五个角色
  各自配置的链路——都在结构化记录里，却从来不在读者手上那份文字里。现在有了：一轮以 `partial` 或
  `failed` 结束时，答案后面会跟一段标题为「Technical audit trail」的内容，把这份记录完整印出来，并以
  「Audit trail complete.」收尾，读的人能分清「完整」和「被截断」。跑完的一轮，一个字节都不变——这段
  记录是给「有东西要查」的人加的，不是给每个答案换形状。它始终是有界的副本，不是记录本身：结构化结果
  仍是权威，记录大到一条消息装不下时，结尾那行会写清上限并指向那份结构化结果，而不是无声地断掉。
  没有任何东西被存第二遍，也没有任何位置被新写。

### Changed / 变更

- **`/workflow on` no longer sends a greeting through the whole team / `/workflow on` 不再让一句问候走整套团队** —
  Turning `/workflow on` used to mean every message paid for the whole plan → execute → verify run, so
  "今天天气怎么样？" or "你好呀" came back as a receipt saying the message had been accepted, with the
  actual words arriving later. Small talk and a single question now get an answer in the turn itself:
  small talk is answered outright and nothing is started, and one question is answered by a single cheap
  worker rather than a team. Real work still gets the team.
  / 打开完整流程以前等于每条消息都付一整套「拆解 → 执行 → 核验」的钱，所以一句「今天天气怎么样？」或「你好呀」拿到的是
  「已接单」回执，真正的话要等后面那条。现在闲聊与单个问题都在这一回合里直接给答案：闲聊由模板直答、什么都不启动，
  单个问题交给一个轻量工人代答、不开团队。真活仍然开团队。


- **A real task is split out loud first and only runs once you agree / 真任务先把拆法报出来，你点头才开跑** —
  With `/workflow on`, a real task now comes back as the captain's split: what will be delivered,
  item by item, plus what to reply if you want a different split. Nothing runs until you answer
  「确认」 or 「开干」; changing the split is just as good an answer, and until then the only thing spent
  is the split preview.
  / 完整流程之下，真任务现在先回一份队长的拆法：逐条说明会交付什么，以及想换拆法时该怎么回。你不回「确认」或「开干」
  就什么都不跑；直接改拆法也一样算答复，而在你答复之前，花掉的只有这一次拆法预览。


- **The first turn answers in one or two sentences, and the team verifies behind it / 第一回合先给一两句人答，
  团队在它背后核验** — A run no longer leaves the turn holding a "working on it" template: the sentence you
  read first is a real first answer, written from your request, and the team works behind that turn. The
  conclusion arrives later as its own message and may correct what the first answer said — the receipt
  says so in plain words, along with the fact that anything you type meanwhile starts its own run behind
  this one instead of being swallowed.
  / 开跑之后，这一回合不再只挂着「正在跑」的模板：你最先读到的那一两句是真正的首答，是按你的原话写的，团队在它背后干活。
  结论稍后作为单独一条消息送达，并且**可能纠正**首答的说法——回执会用平常话把这点讲清楚，也会说明你在这期间继续发消息
  不会被吞，而是排在这次之后各自开工。


- **A profile that runs the whole workflow for every message keeps doing exactly that / 部署级就设定「每条消息都跑完整流程」的配置完全不受影响** —
  Only the `/workflow on` switch is affected. A profile configured to run the full workflow for every message,
  with no `/workflow on` to turn it on or off, keeps its old behaviour exactly: every message still runs to
  completion inside its own turn.
  / 受影响的只有 `/workflow on` 这个开关。如果整个部署就被设定成「每条消息都跑完整流程」、没有 `/workflow on` 可以开关，那行为
  逐字节照旧：每条消息仍然在它自己那一回合里跑完。

- **A repeated call now says which one it is: `规划（第1次）`, `汇总·第2稿`, and `（定稿）` on the draft that shipped /
  重复的调用现在会说明是第几次：`规划（第1次）`、`汇总·第2稿`，以及真正交卷那一稿的「（定稿）」** —
  The progress board used to give every planning call and every summary draft the same name, so a run that
  planned once at the start and again at a wave boundary showed two identical "规划助手" rows, and a summary
  the reviewer sent back for a rewrite showed two identical "汇总助手" rows. Each call now carries its own
  number — the opening plan is `规划（第1次）` and a boundary replan continues `规划（第2次）`, `规划（第3次）` —
  and each draft is `汇总·第1稿`, `汇总·第2稿`; a resubmit of the same call keeps the same number, because it is
  the same call. Once the summary check and the independent review have accepted a draft, that one row is
  marked `（定稿）` so a reader can tell the draft the answer came from from the drafts that were rejected; a
  run that never passed a draft, and a run that fell back to the plain built-in narrative, carry no mark at
  all. The report's summary line names the same draft (`final: draft 2`) without changing the machine string
  the plugin reads, and the names are still written in both languages from the one table.
  / 进度板以前给每一次规划、每一稿汇总同一个名字：开场规划一次、波边界再规划一次，板上就是两条一模一样的
  「规划助手」；汇总被审查打回重写，也是两条一模一样的「汇总助手」。现在每次调用带自己的编号——开场是
  `规划（第1次）`，边界再规划接着 `规划（第2次）`、`规划（第3次）`；每一稿是 `汇总·第1稿`、`汇总·第2稿`。同一次
  调用的补交仍用同一个号，因为它就是同一次。某一稿真的通过了汇总检查与独立复核，那一行才标「（定稿）」，读者
  因此能分清「交卷的那一稿」和被退回的稿子；一稿都没通过、或退回内置确定性结语的运行，一律不标。报告的摘要行
  会写同一个稿号（`final: draft 2`），插件读的机器串一个字没改，两种语言仍出自同一张表。

### Fixed / 修复

- **A mid-run replan can no longer be lost to a wording trap / 中途改计划不会再因为一句话白费** —
  The boundary replan prompt used to end with "Answer with the structured result only", while this runtime
  records a structured result only when the child calls the result tool. A child that read the sentence
  literally answered in prose, nothing was recorded, the boundary was counted as refused, and the new demand
  it had just folded in was thrown away with the plan left untouched. The prompt now says outright that the
  tool call is what counts and gives the shape to submit; and if a boundary call still comes back without a
  structured result, the same boundary asks once more for the decision it already made — the same rescue the
  worker and the summary draft already had — without spending a retry or opening a new boundary. If that
  second ask comes back empty too, the merge is refused exactly as before and the plan is untouched.
  / 边界再规划的提示词以前最后一句是「只回答结构化结果」，而这套运行时只有在子代理真的调用结果工具时才记录
  结构化结果。照着这句话理解的子代理就只用正文回答，什么也没被记录，这个边界被算成「拒绝」，它刚刚并进计划的
  新需求随计划一起被丢掉，计划原样不动。现在提示词直说「要调用工具提交」并给出提交的形状；万一某个边界调用还是
  只回了正文，同一个边界会再问一次、要它把已经做出的决定交上来——执行代理和汇总稿早就有这条补交通道——既不花
  重试额度，也不开新边界。补交也交不上，就照旧拒绝，计划一行不动。


## [0.13.32] - 2026-11-24

### Added / 新增

- **The settings page can now check and install the newest release itself / 设置页现在能自己检查并安装最新版本** —
  The version card used to name the newest release and then hand the reader a command to paste into a
  terminal; it could not act on its own answer. It now can: one button checks, and if a strictly newer
  published release exists and this plugin host is able to install, the same button installs it in place,
  through the plugin manager's own channel. The card has four states — checking, installing, up to date,
  and failed — and a failed install shows what failed and offers to read again rather than repeating the
  same request blindly. The installation is pinned to the release's exact tag (never `latest`, a branch,
  or a range), the version shown afterwards is the one read back from the profile rather than the one that
  was requested, and an install that fails or lands on a different version is rolled back to what was
  there before, with the answer saying only what a second read-back proves. The page cannot name the
  package it installs and cannot install anything that is not a published release of this repository:
  only a release tag this repository actually publishes, strictly newer than what is installed, is
  accepted. Nothing installs by itself — no check and no install runs when the page opens — and nothing
  reloads: the card says outright that a refresh is what activates the new build, and the copyable command
  stays there for anyone who would rather run it by hand, following the host's reading of the newest
  release rather than a version frozen into the shipped page.
  / 版本卡以前只会说出最新版本，再给一条命令让你自己贴进终端——它没法按自己给的答案动手。现在可以了：一个按钮做检查，
  如果确实有更新的已发布版本、且这台宿主能装，同一个按钮就地在插件管理器自己的通道里装上。卡片有四个状态——检查中、
  安装中、已是最新、失败——装失败会写清失败原因并给「重新读取」，而不是盲目重发同一个请求。安装钉在那一版的发布标签上
  （不用 `latest`、不用分支、不用范围），装完显示的版本是从 profile 里读回来的那一个，不是请求里写的那个；装失败、或
  装成了别的版本，会回滚到装之前的样子，回执只说第二次读盘能证明的事。页面既不能自己指定要装哪个包，也装不了不是本仓库
  发布版的东西：只接受本仓库真的发布过、且严格新于当前已装版本的发布标签。它不会自己装——页面打开时既不检查也不安装
  ——也不会自己刷新：卡片会直说「刷新页面新版本才生效」，可复制的命令仍然留在那儿给愿意手跑的人，并且跟随宿主读到的最新
  版本，不再跟着页面里写死的那一版走。

## [0.13.31] - 2026-11-24

### Fixed / 修复

- **Two workers can no longer both claim the same task / 同一个任务不会再被两个 worker 同时认领** —
  The durable board rewrote `store.jsonl` from memory on every mutation, so two handles that read
  version *n* and both claimed the same row both "succeeded" and the last write silently kept one
  owner; concurrent claims on different rows could also drop each other. Every mutation now takes
  the board's exclusive lock file, re-reads the store, checks the compare-and-swap guard against
  the file, applies, and persists — exactly one claimer wins, the loser gets a version conflict
  naming both versions, and no row is lost. A writer killed while holding the lock leaves it
  behind; a lock older than the stale window (5 s) is treated as abandoned and removed, so a
  crash never wedges the board.
  / 任务板以前每次改动都按内存整份重写 `store.jsonl`：两个句柄读到同一版本后各自认领同一行，两边都"成功"，
  后写的静默覆盖前一个归属；两个 worker 同时认领不同行也会互相冲掉。现在每次改动都先拿任务板的独占锁文件、
  重读账本、按磁盘上的版本做比较交换、再落盘——认领只有一个赢家，输的一方拿到带两个版本号的冲突错误，
  也不会有行被吞。持锁进程被杀会留下锁文件；超过失效窗口（5 秒）的锁按废弃处理并被清掉，崩溃不会把板卡死。

### Added / 新增

- **The task board's file location is now explicit and documented / 任务板的落盘位置变成显式且可查的** —
  `taskboardDir()`/`taskboardFile()` resolve the board directory as explicit `dir` →
  `DSH_WORKFLOW_TASKBOARD_DIR` → `$DSH_HOME` (else `~/.dsh`) + `taskboards/dsh-workflow`, the
  same three-step rule the checkpoint recorder uses, and `store.jsonl` is the single file inside
  it. The architecture document now states the path, the row schema, the claim protocol and the
  crash-recovery rules in one place.
  / `taskboardDir()`/`taskboardFile()` 按「调用方显式目录 → `DSH_WORKFLOW_TASKBOARD_DIR` →
  `$DSH_HOME`（否则 `~/.dsh`）+ `taskboards/dsh-workflow`」三级规则定位任务板目录，跟存档记录器同一套
  规则，目录里只有一个 `store.jsonl`。架构文档把路径、行格式、认领协议与崩溃恢复规则集中写清。

- **The pending queue keeps its order across a restart / 待办队列的顺序跨重启保留** —
  Rows are written sorted by id, so reopening a board used to hand back the queue in id order: `task-10` ahead of
  `task-9`, `b` ahead of `a`. Every row now carries its own arrival number, assigned under the claim lock and
  persisted with the row, so a restarted dispatcher lists pending work in the order it was created. A store
  written before the field existed opens unchanged and takes the numbers from its file order — no reordering,
  no lost rows.
  / 落盘时行是按 id 排序写的，所以重开一个板会把队列按 id 序交回来：`task-10` 排在 `task-9` 前面、`b` 排在 `a`
  前面。现在每一行自带到达号，在认领锁内分配并随行落盘，重启后的大管家仍按创建顺序交出待办。更早写的账本没有这个
  字段也能直接打开，按文件序补上编号——不重排、不丢行。

## [0.13.30] - 2026-11-24

### Fixed / 修复

- **One report's two diagnostics views now say the same thing / 同一份报告的两个诊断视图现在说同一句话** —
  Ops opens two machine views of one report while diagnosing: the diagnostics block the tool surface prints, and the machine ledger a delivery carries when that switch is on. They had drifted apart. The ledger showed no dead routes and no per-call child budget at all, it merged this run's own full lane with another run's busy hint under one heading, and the same error read as two different rows because only one view kept the failure category. The ledger now renders the report's own blocks: a dead-route block naming the route, the transport family and the streak; the child-budget line, so a hung child can be told apart from the run's own deadline; two separate overflow headings, one for this run's cap and one for another live run's approximate hint; and error rows that keep the category and the same message bound in both views. A routing entry that recorded only a wait and named no lane is no longer printed as `no lane named`: the report never showed it, and the ledger no longer invents a row for it. The ledger's own length clamp also stopped eating its tail: the closing lines (why the run stopped, and what the watchdog saw) are reserved before an overlong body is cut, so they survive the truncation instead of being the first thing lost. Both new labels are scrubbed from the human answer like every other ledger label.
  / 诊断一份报告时，运维会同时打开两个机器视图：工具界面打印的诊断块，以及交付里打开开关后带的机器台账。这两个视图跑偏了——台账里根本没有死路由，也没有每次子调用的预算，还把「这一轮自己满载」和「另一个 run 说这条忙」并成一个标题，同一条错误在两边读出来是两行不同的字（只有一边留着失败类别）。现在台账渲染的就是报告自己的块：死路由块（写明哪条路、死于哪类传输故障、连续几次）、子调用预算行（这样「子代理挂住」和「整轮时限到了」才区分得开）、两个分开的溢出标题（一个是这一轮自己的上限，一个是另一个在跑的 run 给的大致提示）、以及两边都保留类别和同样长度上限的错误行。只记了等待时间、没点名任何道的路由条目不再印成 `no lane named`：报告从来不显示它，台账也不再为它编一行。台账自己的长度上限也不再吃掉尾巴：收尾那两行（为什么停的、守卫看到了什么）在切掉超长正文之前就预留好了，所以它们不会被截断吞掉。这两个新标签和人话答案里其它台账标签一样会被清理掉。

### Verification and gate / 验证与门禁

- **The release gate stopped failing on a busy machine / 发版门禁不再因为机器忙就红** —
  Two gate cases failed intermittently under load: both asserted the moment the background round *started*, while the gate keeps that session's message channel open until the report is actually delivered — so a message arriving inside that window joined the running round instead of being answered by the front desk, and the case failed with a receipt a user would read as a product bug. Both now wait for the round to *land* (report in, channel gone) through a helper that holds its own timer and fails by name after 15 seconds, instead of the 1-second default that was the real fault. Measured before: 15 of 15 runs red on a loaded machine, 10 of 10 for the second case; after: 0 of 10 and 0 of 6 at comparable load. No assertion, timeout, skip or configuration changed, and no plugin behaviour changed — this is the gate, not the product.
  / 门禁里有两条用例在机器有负载时是间歇性红的：两条都在后台轮「刚开始」的时候就断言，而闸门为整轮留着这条会话的插话通道、直到报告真的投递之后才关——落在这段窗口里的消息不会走前台，会被并进正在跑的那一轮，于是用例红出来一句用户会读成产品故障的回执。现在两条都等这一轮「落地」（报告已到、通道已消失），用的帮助函数自己持钟、超 15 秒报具名失败，而不是原来那个 1 秒默认值——那个默认值才是病根。修前实测：负载下 15 次跑 15 次红，第二条用例 10 次跑 10 次红；修后在可比负载下 0 红（10 次、6 次）。断言、超时、跳过、配置一律没动，插件行为一点没变——动的是门禁，不是产品。

- **Measured on a real run: a route that hangs costs one call, and later tasks never pay for it again / 真机复核：挂住的路只按次数付钱，后面的事不再为它买单** —
  Before shipping, a five-task run was measured on an isolated home against a route that accepts the request and then never answers, placed ahead of two live routes. The hung route was called three times in the whole run: twice by the first task (its own two attempts), and never again by tasks two through five, which all landed on a live route. Every hung call was settled by the run's own 45-second child budget (44.65–44.93 s at the endpoint, the remainder being the child's own startup) — never left open, never closed by another watchdog. The third call is the transport layer re-sending the first attempt's orphaned request 300 s later, byte-for-byte the same body: that is the provider's client asking again, not this plugin. Two independent rounds produced the same shape. Evidence: `.rsi/evidence/soak-hang-shape-2026-11-24/`.
  / 发版前在一个隔离的家里跑了五个任务的真实轮次，把一条「收下请求就永远不答」的路排在两条活路前面。整轮里那条挂死路只被调用了三次：第一次是任务 1 自己的两次尝试，任务 2 到 5 一次都没打它、全部落在活路；每次挂死的调用都由这一轮自己的 45 秒子调用预算结算（端点侧 44.65–44.93 秒，差额是子代理自己的启动开销），不是永不结算、也不是被别的看门狗收掉。第三次是传输层在 300 秒后把任务 1 那次尝试遗留的孤儿请求原样重发了一次（请求体字节数完全相同）——再问一次的是服务商那边的客户端，不是本插件。两轮独立复现，形状完全一致。证据在 `.rsi/evidence/soak-hang-shape-2026-11-24/`。

## [0.13.29] - 2026-11-24

### Fixed / 修复

- **A plan is asked for again instead of being given up on / 计划不再因为一次格式错或一次 503 就降级** —
  A planning call that came back without a usable plan used to end the run's split immediately: the run degraded to the structural fallback, which can never report the objective as completed, so a child that answered with prose instead of a structured result, or a planning route that refused or hung, cost the whole round its plan. Planning now asks twice more, and neither ask is a retry. A form gap (no structured result, or a plan the shape gate rejects) is re-asked once in the same planning call — the rule the worker and the verifier already followed — with the rejection named in the prompt. A transport death (timeout, dropped connection, a 5xx, a 429 the switch does not keep on its route) re-fires the plan once, on a route this call has not paid for yet: the route that hung is not waited on twice, and with nothing left to try a refusal is repeated once while a hang goes straight to the fallback. The child-call budget now counts those two rescue calls, so a rescued run cannot be aborted at the moment it recovers.
  / 规划调用没有可用计划时，过去整个计划当场作废：整轮退化成结构性兜底，而兜底计划永远不可能报告目标已完成——所以子代理答完只说了话、计划过不了形状闸门、或者规划那条路由拒绝/挂死，代价都是整轮没有计划。现在规划会多问两次，两次都不算重试：格式错（没有结构化结果，或计划过不了形状闸门）在同一次规划调用里重交一次（执行与检查两条腿早就这么做），提示词里写明被拒原因；传输死（超时、连接断开、服务商 5xx、勾选框没留住的 429）换路重打一次，只落在这一腿还没付过的路由上——挂死的那条不会被等第二次，路都试完了遇到拒绝会原路再打一次，遇到挂死才直接落兜底。子调用预算把这两次补救也算进去了，所以被救回的一轮不会在最关键的时刻因为预算上限被掐断。

- **A judge that died of a bad route no longer makes the worker do the job again / 判定那一步死于坏路时，不再让干活的那一步重做一遍** —
  When the verifier (or the supervisor) never answered because the route carrying it timed out, dropped the connection, answered 5xx, or answered a 429 that the switch policy moves off, the attempt used to fail and the retry re-ran the WORKER — the expensive leg — even though the work was still there and only the verdict was missing. The run now asks that same judging leg once more inside the same attempt, with the executor result unchanged, so a verdict that never arrived costs one judge call instead of a full redo: no retry is spent, no extra attempt row appears, and the worker's result stays. The gate is the run's own "this route is dead" evidence; a missing structured result keeps its one free form resubmit and is not treated as a death, a judge that actually said "fail" is an answer and is never re-asked, a setup fault still stops the attempt, and a 429 counts only when the switch policy says a rate-limited route should move on — a 429 the switch keeps on its route means "busy now" and stays a plain retry. The attempt row now records when this rescue happened, and the child-call ceiling pays for the extra walk (a worker at most 2 calls per attempt, each judging leg at most 3), with the load-time backstop raised from 600 to 1000 calls per task so every legal chain combination still loads.
  / 检查者（或监督者）那条路超时、连接被断开、回 5xx，或者回了一个「按勾选框策略该换人」的 429 时，它根本没给出判定；过去这一次尝试就算失败，重试会把**干活的那一步**（最贵的那一步）整个重跑一遍——而活是好的，缺的只是一个判定。现在这一轮会在同一次尝试里，把同一个判定步骤再问一次，执行结果原样不动：一个没到手的判定只花一次判定调用，而不是一次全量重做——不消耗重试次数、不多出一条尝试记录、干活的结果留着。闸门用的是这一轮自己的「这条路死了」证据；「没交结构化结果」仍然保留它那一次免费补交、不算死亡；真的判了「不通过」的那是答案、不会再问；配置/预算类的硬故障仍然直接停；429 只在勾选框说「限流就换人」时才算——勾选框把这条件路留着时，429 的意思是「现在忙」，仍然只是普通重试。尝试记录里会写明发生过这条救援，子代理调用上限也把多出来的一趟算进去了（干活的最多 2 趟、每个判定最多 3 趟），载入期的总闸从 600 抬到 1000，所以任何合法链路组合都仍然装得上。

- **A refused key is reported as a refused key, and no longer pays a pointless resend / 密钥被拒就写成密钥被拒，不再白补交一次** —
  When the gateway refused a child with 401 or 403, the run recorded it as a formatting mistake and the report only corrected that wording after the last call — and before that, the task had already paid one same-attempt resubmit that the same key was going to refuse again. A refusal (401/403, an unknown model) now travels to the running workflow the same way a transport death does, carrying the provider's own words, so the attempt ends where it should: the task moves on with the real cause on the row, and there is no resend. It still never marks the route as down — a refused key needs a key, not a different route, so the dead-route table keeps its four transport families and this class is deliberately not one of them. A cancellation and a real format gap are untouched: they keep their one free resubmit.
  / 网关用 401 或 403 拒绝子代理时，这一轮过去把它写成「格式不对」，而且报告要等最后一次调用之后才把措辞改回来——在那之前，任务已经为它白付了一次同次补交，而同一个密钥照样会被再拒一次。现在这类拒绝（401/403、模型不存在）和传输层死因走同一条路回到正在跑的工作流，并带着服务商自己的原话，于是这次尝试停在该停的地方：任务换路往下走，失败行写的是真因，也不会再补交。它仍然不会把那条路由记成「这条路挂了」——密钥被拒要的是换 key，不是换路，所以死路由表仍然只收四个传输族，这一类是故意不收的。被取消和真正的格式错一点没动：它们仍然保留那一次免费补交。

## [0.13.28] - 2026-11-24


> `v0.13.27` is tagged but published no release: its test gate failed on the runner (a timing-sensitive assertion in the new dead-route case), so the fix is test-only and ships here.
> `v0.13.27` 有标签但没发布：它的门禁在远端跑挂了（新增死路由用例里有一条对时序敏感的断言），所以修的是用例，随这一版一起发。

### Changed / 变更

- **A route that keeps failing is tried last, so a task stops paying for a road that is down / 一直失败的那条路排到最后，不再让每件事都为它付一次钱** —
  When a model route failed the same kind of transport failure twice in a row — timeout, dropped connection, a 5xx from the provider, or a 429 — the run kept placing calls on it for every later task, spending one child call (and, on a route that hangs instead of refusing, one whole child-call stall) before falling through to a route that worked. The run now remembers those two failures and moves that route behind every live route for the rest of the run; it is never removed from the chain, it is still tried when nothing else is left, and the row disappears the moment it answers again. Only transport families count: a refused key (401/403), a child that never submitted a structured result, and an engine that never started a child say nothing about the route, so they are not evidence. A 429 counts only when the 429 switch says a rate-limited route advances to the next model — with the switch off the route is kept and the task retries on it, so a 429 is "busy now", not "down". When every live route is already at its in-flight cap, a dead route with room takes the call instead of the run waiting for a lane to drain. Each call row in the report now also names the task it was placed for, so a failure row can be read without counting attempts, and the diagnostics ledger gains a `Dead routes` block naming the route, the family that killed it and how many failures in a row it took. Two things had to change for this to hold on a real run, and both are part of this entry: a call that *hangs* counts toward the table even though a hang still does not make the task switch models (it retries with new wording, but the route that hung is demoted for the rest of the run), and a provider death — a 5xx, a dropped connection, a 429 — now reaches the run carrying the cause the child's own session recorded instead of arriving as one anonymous format error that no path could count. A refused key, a genuine format gap and a cancelled run keep that format error, because none of them is evidence about the route.
  / 一条模型路由连续两次栽在同一类传输故障上（超时、连接被断开、服务商 5xx、或 429）时，过去这一轮里后面每件事都还会继续往它身上打电话，先付一次子调用（如果它是挂住而不是直接拒绝，还要付一次完整的子调用等待）才落到能用的路上。现在这一轮会记住这两次失败，把它排到所有活着的路后面；它不会被从链里删掉，别的路都试过之后仍然会试它，而且它一旦答上来这行记录就消失。只有传输类的失败算证据：密钥被拒（401/403）、子代理没交结构化结果、引擎根本没把子代理启动起来，这些都不说明这条路有问题，所以不计数。429 只在「429 勾选框说限流就换人」的时候才算——勾选框关掉时这条路会留着、由任务重试它，那时的 429 意思是「现在忙」，不是「挂了」。当所有活着的路都到并发上限、只剩一条死路由有空位时，这一次调用就直接落到死路由上，而不是干等一条道空出来。报告里每条调用现在还会写明它是为哪件事打的，所以一行失败不用数尝试次数也能读；诊断台账多一块 `Dead routes`，写明是哪条路、死于哪类故障、连续失败了几次。要让这条在真机上也成立，还有两件事一起改了，都算在这一条里：**挂死**的那次调用也计数，尽管挂死仍然不会让任务换模型（任务还是改写措辞重试，但那条挂过的路在本轮剩下的时间里被降级）；服务商那边的死因——5xx、连接被断开、429——现在带着子代理自己会话里记下的原因回到这一轮，不再以一个谁也认不出的「格式不对」出现。密钥被拒、真正的格式错、被取消的 run 仍然保留那个格式错，因为它们都不说明这条路有问题。

## [0.13.26] - 2026-11-24

### Fixed / 修复

- **A child that died is no longer reported as a formatting mistake / 子代理死掉不再被写成"格式不对"** —
  When a child agent timed out, hit a refused key or was cancelled, the report used to record it as a format error and say the child "returned no valid structured result", which reads as "send it again" — the workflow engine hands the script the same empty value for a dead child as for a child that answered without submitting. Measured: 530 transport, auth and timeout deaths were filed as format errors against 25 real ones. The plugin now records what each child actually ended as and rewrites only the rows whose evidence is unambiguous: a death is named as a death with the cause the provider gave, in the provider's own words, and a child that genuinely finished without submitting keeps its format error and its one free resubmit, which is the case that rescue path exists for. A run whose children died of different causes keeps each child's own cause — measured on a live run: four workers killed by a refused key were named as such while a planner that really did fail to format its result kept its format error. Where nothing was recorded the report says the child ended abnormally and that the cause is unknown, instead of inventing a missing form. The delivered answer's "still incomplete" lines are rebuilt from the repaired rows, so the sentence a user reads names the same cause as the report. The memory archive names the cause too, instead of only saying the transcript was empty. The cause is read from the child's own session log, which is where it actually lives: the engine's in-process subagent result has no provider diagnostic field at all, and reading the prompt out of the wrong spec shape had left the whole repair inactive on every real run.
  / 子代理超时、密钥被拒、或者被取消时，报告过去一律写成"格式不对"，理由是"子代理没有返回有效的结构化结果"——这句话读起来像"再发一次就好"，而引擎交给脚本的其实对"死掉的子代理"和"答了但没提交的子代理"是同一个空值。实测：530 次传输、鉴权、超时被写成格式错，真正的格式错只有 25 次。现在插件会记下每个子代理真实的结束状态，只改写证据没有歧义的那些行：死掉就写成死掉，并带上服务商给的原因、用它自己的原话；真的"答完了但没提交"的子代理仍然保留格式错，也仍然保留那一次免费补交——那条救援路本来就是为它准备的。一个 run 里子代理死因各不相同的话，每个子代理各按自己的死因写——真机实测过：四个被拒密钥打死的执行子代理如实写成鉴权失败，而一个确实没把结果格式写对的规划子代理仍然保留格式错。什么都没记下来的时候，报告说"子代理异常结束、原因未知"，不再编一个"少交了表格"的理由。交付给你看的那句「仍未完成」也跟着按修好的行重建，所以你读到的句子和报告说的是同一个原因。记忆归档同样会写死因，不再只说"它的对话记录是空的"。死因是从子代理自己的会话记录里读出来的——它本来就只在那里：引擎在本机进程内跑子代理时交回的结果里根本没有服务商的失败原文，而原先又把提示词读错了形状，于是这套修复在真机上一直等于没装。

## [0.13.25] - 2026-11-24

### Fixed / 修复

- **One stray quote in a verdict no longer costs the whole task / 一个跑偏的引号不再让整件事重做** —
  When a verifier or a supervisor wrote an unescaped English double quote inside its structured result, the host could not parse it and handed the workflow an empty value, so a judgement that was really "pass" was discarded and the task was redone from the start — a measured 19.5 minutes burned for one character. Both judging roles now get the same one-shot, same-attempt resubmit the worker already had: the same verdict and the same evidence re-sent in a form that parses, without spending a retry. The prompts and the result schema now ask for quote-safe, short prose (English double quotes written as 「」 or single quotes; every evidence and finding item under 800 characters), an empty structured result names the role that lost it and the channel, and the host's JSON wording (`structured_output`, `Expected ','...`) is classified as a format error instead of an unknown provider fault. The child-call ceiling counts the resubmit, so the rescue can never trip the budget instead of recovering the verdict.
  / 检查者或监督者交回的结论里只要有一个没转义的英文双引号，宿主就解析失败、把空值交给工作流，于是一个本来是"通过"的判定被丢掉，整件事从头再做一遍——实测一个字符烧掉 19.5 分钟。现在这两个判定角色和干活的子代理一样，在同一次尝试内可以补交一次：同样的判定、同样的证据，用能解析的写法重发，不消耗重试次数。提示词和结果结构现在要求短句、安全引号（英文双引号写成「」或单引号，每条证据和发现 800 字内）；空的结构结果会点名是哪个角色、哪个通道丢的；宿主那句 JSON 原话（`structured_output`、`Expected ','` 等）算作格式错误，不再当成来源故障。子代理调用上限把补交算进去了，所以这条救援路不会被预算卡死。

### Changed / 变更

- **The final answer is written for you, not read off the ledger / 结论是写给你看的，不是把台账念一遍** —
  A finished run used to arrive as a 200-character status strip and only its first sentence, with `答案：` / `下一步：` labels and the same paragraph mirrored in Chinese and English. The delivery now carries the run's whole summary, names what was achieved and where the deliverable is (its path is no longer stripped out of the block), and asks the answering model to rewrite that material against the question you actually asked — in your language only. A failed run still hands over its wording verbatim: a paraphrase is free to soften, and a failure that reads like an answer is worse than no answer.
  / 以前跑完收到的是一条 200 字左右的台账摘要，而且只有第一句，外面还套着「答案：」「下一步：」这些标签，同一段话中英各来一遍。现在交出去的原料是整个结论、做成了什么、以及东西放在哪里（交付物路径不再被当成机器细节删掉），并要求作答的模型按你真正问的问题把这份原料重写成一句话说得清的回答——只用你说的一种语言。失败仍然是逐字转达：改写有软化的自由，而一个读起来像答案的失败比没有答案更糟。

- **The synthesizer may write 结果 / 怎么用 / 注意, and it rewrites the caveats itself / 汇总可以写「结果/怎么用/注意」三段，注意事项由它自己写** —
  The narrative was capped at 200 characters with no headings and no lists, and the report's open questions were pasted under it word for word — so the answer read like a status line followed by the machine's own notes. It may now use those three sections (no other headings, no lists, no markdown), the narrative bound follows the answer's size, and the open items are rewritten in its own words under the caveat section. The gate's requirement changed with it: a narrative with open items and no caveat section is rejected, while one that says them in its own words is no longer rejected for not quoting the report. When no draft passes, the deterministic summary still states the caveats plainly.
  / 以前结语被限死在 200 字、不许标题不许列表，而报告里那几条待确认事项又被原样贴在它下面——于是答案读起来像一行状态栏加机器的批注。现在可以用「结果：」「怎么用：」「注意：」这三段（别的标题、列表、Markdown 仍然不行），长度上限跟着答案的大小走，待确认事项由它用自己的话写进注意段。门卫的要求也跟着换了：有待确认事项却少了注意段会被打回，但用自己的话说明白、没有照抄报告原文的，不再被判错。所有草稿都没过时，确定性摘要仍会把注意事项老实写出来。

## [0.13.24] - 2026-11-24

### Fixed / 修复

- **The first message of a session is visible while the team works / 第一句话不用等整轮就能看见** —
  On a fresh session the gate could not publish the message ahead of the run (writing it before the host's first surface node would brick the stored log), and the workflow held the turn open, so the whole round carried no message at all: the composer looked broken and a reload lost what was typed. A first-turn message in the full shape now goes in immediately — the words open the step, the team runs behind them — and the report arrives as its own message, exactly like every other deferred answer. Nothing is written ahead of the host head, so the position-0 rule is unchanged.
  / 新会话的第一句话以前只能等整轮跑完才出现：门卫不能抢在宿主第一行之前把消息写进日志（那样会把存档写坏），而工作流又一直占着这一轮，于是一整轮里一条消息都没有——输入框像坏了，刷新一下刚打的字也没了。现在完整形状下的第一句话会立刻进对话：原话先把这一轮开起来，团队在后面跑，结论作为单独一条消息送到，和其它延后回答完全一致。仍然不抢宿主第一行的位置，防砖规则一字未改。

- **A split confirmation is answered once, and never after it expired / 拆法确认只答一次，过期了不会照跑** —
  Three ways one confirmation could go wrong are closed: an expired question could still dispatch the plan it named, a full per-session queue left a record claiming a background run that never happened, and on the full shape the answer word itself ("确认") could become the objective of a whole run while the plan it answered was dropped. The confirmation is now consumed once, with its ten-minute lifetime, before any path reads it; a message that is not an answer voids it and is routed on its own; and it is queued before it is recorded, so no accounting describes work that did not start.
  / 一个确认以前有三处会走歪：过期的确认照样能把它点的计划派出去；每会话队列满时留下了"已在后台跑"的假账；完整形状下这次回答的字（"确认"）本身可能变成一整轮的目标，而它确认的计划被丢了。现在确认只在任何路径读取之前被取走一次、带十分钟时限；不是回答的消息就作废它并按新消息单独分流；先排队成功再记账，于是没有一笔账在描述没开始的活。

- **An approval runs the split you read, not a new one / 你确认的那套拆法就是真正跑的那套** —
  The confirmation said the split was stated before any work was dispatched, and then the run received only the bare original request, so the planner was free to re-split it: you approved one split and paid for another. The dispatched request now carries the split you read as a bound beside the original words ("plan the tasks it names instead of re-splitting the request"), and a request that changes the split still goes through the amendment path. When the preview call failed there is no split to keep, so the request goes unchanged — nothing was shown, so nothing is claimed as approved. A stack of polite words ("好，可以" / "确认。开干") now answers the question too, while a sentence with content ("行，那你先看看这个文件") is still not an answer.
  / 确认环节说的是"先报拆法、再派活"，可真正派出去的只有原话，规划器仍可随意重拆：你确认了一套，付钱的是另一套。现在派发的请求会把你看过的那套拆法作为约束附在原话后面（"按它点名的任务规划，不要重拆"），而明确要改拆法的消息仍走修改那条路。预览调用失败时没有拆法可留，就原样派发——什么都没报出来，就不能声称你确认过什么。一串客气话（「好，可以」「确认。开干」）现在也算确认，但带内容的话（「行，那你先看看这个文件」）依然不算回答。

## [0.13.23] - 2026-11-23

### Added / 新增

- **The captain asks before it dispatches / 队长先报拆法，确认后才派活** —
  In the front-desk (triage) mode a team message now gets one confirmation round: the captain states the split it intends to use, in a short preview, and the work is dispatched only after you approve. Replying "confirm" runs the plan as stated; saying what to change ("改成先写测试") runs the original request with your change folded in; any other message voids the confirmation and is routed on its own. `/workflow` (full shape) and the answer to the front desk's own quick-or-team question skip the round. Mid-run messages still join the live plan through the existing channel.
  / 前台（分流）模式下，团队档消息现在多一轮确认：队长先把准备采用的拆法简要报出来，你确认后才派活。回「确认」就按报的拆法跑；直接说要改什么（例如「改成先写测试」），就在原请求上带着你的改动跑；其它消息则作废这次确认，按新消息单独分流。`/workflow`（完整形状）和"前台问完你选团队"那一条不重复问。跑中插话仍然走现有通道并入活计划。

- **The captain remembers three sheets / 队长记忆三叠纸** —
  Beside the durable round ledger the plugin now keeps a long-term user profile (`profile.md`) and one retrospective line per round (`experience.md`), and the captain reads all three (profile, experience, recent progress) before planning. A round's retrospective is written when the round settles, exactly once. The same sheets are readable and the profile writable from the memory CLI (`captain`, `profile`, `profile add <text>`, `experience`). Nothing is written into a live home by the plugin itself beyond that ledger directory, and no credential is ever stored (every line is redacted before it is written).
  / 在原有的轮次台账旁边，插件现在多记两页纸：长期用户画像（`profile.md`）和每轮一条复盘（`experience.md`）。队长规划前会把三叠一起读——画像、经验、最近的进度。每轮结束自动写一条复盘，恰好一条。同一套纸可以用记忆命令行读取，画像还可以追加（`captain`、`profile`、`profile add <text>`、`experience`）。除了这个台账目录，插件不往任何在用家目录里写东西；任何一行落盘前都先脱敏，不存凭据。

### Changed / 变更

- **The model decides the split, the order and whether to keep going / 拆几个、什么顺序、失败后停不停，由模型现场定** —
  The planner prompt no longer prescribes decomposition ("split into at most N", "return exactly one task when you cannot split"); it is a captain charter: the model decides how many tasks the objective honestly needs, their order, and whether continuing after a failed task is worth it. The shape limits (task count, sizes, wave ceiling) stay exactly where they were — they are the gate, not the plan. A plan may now carry `onFailure: "stop"`: the wave after a failed task is not dispatched, and every task that did not run is reported as a stopped row with the reason. Unset or unreadable values keep the old "keep going" behaviour, so no existing plan changes meaning.
  / 规划提示词不再规定怎么拆（"最多拆 N 个""拆不动就返回恰好一个任务"），改成一份队长宪章：拆几个任务、什么顺序、某项没过验收后还值不值得继续，都由模型现场决定。形状上限（任务数、各字段长度、波次上限）原样保留——那是门卫，不是计划。现在计划可以带 `onFailure: "stop"`：某波有任务没过验收，下一波就不发车，没跑的任务会以"队长叫停"的 blocked 行如实上报。不填或填了看不懂的值，仍是旧的"继续跑"，既有计划的含义不变。

- **A reload waits for the child call it was about to kill / 重载不再秒杀正在跑的子代理** —
  Disabling or upgrading the plugin used to cancel every live run on the disposer's first line, so a ten-minute child call died 200 ms before it would have reported. The unload now closes the door, waits while any subagent call is still open (up to 45 s, and it needs 1.5 s of quiet before it believes nothing is left), and only then cancels what is still running. A run that finishes inside that window keeps its own result instead of being stamped cancelled, the session notice says how long it waited and what was still open, and a shutdown signal skips the window entirely.
  / 关掉插件或升级它时，以前在收尾第一行就把所有在跑的活儿取消，于是跑十分钟的子代理在差 200 毫秒就交结果时被杀掉。现在卸载先关门、再有子代理在跑就等（最多 45 秒，且要静默 1.5 秒才认为真没活儿了），最后只取消还活着的。窗口内自己跑完的轮次保留自己的结果，不再被盖成"已取消"；会话里的通知会写等了几秒、还剩几个没交；进程收到关停信号则完全跳过这段等待。

- **A cut run keeps the body of what ran / 被砍断的轮次不再交白卷** —
  A run cut before any report existed (unload, deadline, refused result) wrote no task rows and no subagent rows, so the file said nothing about the children that had plainly run, and the next run was told there was nothing to re-drive. Those calls are now recorded as the engine announced them — child id, the task name the call carried, the role and attempt its own label names — and never as anything stronger than the outcome supports: a call that merely completed is not marked verified, so it stays on the re-drive list instead of being skipped.
  / 任何报告都还没产出就被砍断的轮次（卸载、超时、结果被拒），以前不写任务行也不写子代理行，等于对明明跑过的子代理一言不发，下一轮被告知"没有可接着做的事"。现在这些调用按引擎当时播报的样子记下来——子代理 id、这次调用自带的阶段名、它自己的标签点名的角色与第几次尝试——并且绝不写得比结果更硬：只是"完成"的调用不会被标成已验收，因此留在重跑清单里，而不是被跳过。

- **`/workflow status` answers "what happened to my run" / `/workflow status` 回答"我那轮到底怎样了"** —
  A new switch word on the existing command: `/workflow status` writes nothing and reports the last run — its state and why it stopped, what the guard saw, whether a checkpoint can be resumed (with its path), and which tasks are unfinished. It reads the session's own journal plus the newest readable checkpoint file, so it still answers after the process that ran the work is gone. `/workflow [on|off]` behaves exactly as before.
  / 原有命令多了一个词：`/workflow status` 什么都不写，只报最近一轮——现在什么状态、为什么停下、守卫看到了什么、有没有能接着跑的恢复点（带路径）、哪些任务没做完。它读的是会话自己的日志加上最新的可读恢复点文件，所以干活的那个进程早没了也答得上来。`/workflow [on|off]` 行为一字未变。

- **The guard's verdict is in the answer, not only in the panel / 守卫结论进了答案正文** —
  The liveness guard watches child calls and never cancels the workflow, and until now its findings only reached the progress panel, so a reader could not tell a watched run from an unwatched one. Every delivered block, the machine ledger and the rendered report now end with one fixed line: the findings, that no subagent was terminated, and who ended the round — including "nobody cancelled this round" when it finished on its own.
  / 守卫一直盯着子代理、从不取消工作流，但它的发现只出现在进度面板，于是读者分不清"有人看着"和"没人看着"。现在交付块、机器台账、渲染报告都以一行固定结论收尾：几条发现、没有终止任何子代理、这一轮是谁取消的——自己跑完的就说"本轮无人取消"。

- **A checkpoint names the calls it cut / 恢复点记下被砍断时还在跑的调用** —
  The unload checkpoint only listed settled subagent calls, so "what was running and where had it got to" lived and died with the process. The file now carries an `inFlight` section (call number, child id, the last step the host actually observed), and `/workflow status` prints it. Left out entirely when nothing was in flight, so an ordinary run's file is unchanged.
  / 卸载时写的恢复点以前只列已经收尾的子代理，"当时在跑什么、跑到哪一步"跟着进程一起消失。现在文件里多一节 `inFlight`（第几次调用、子代理 id、宿主真实看到的最后一步），`/workflow status` 会把它念出来。没有在跑的就不写这一节，普通轮次的文件因此一字未变。

- **The round ledger can be corrected without rewriting it / 轮次台账可以更正，但不必改旧账** —
  A round that dies cancelled stayed on the ledger as the latest verdict on that work even after a later round finished it. Writing a correction used to mean editing the old row, which an append-only ledger must not do. A round that carries earlier unfinished work through now appends one `superseded: A was carried through by B` entry, and both `memory recent` and the digest mark the old round with `superseded by: B`. A failed round supersedes nothing — it repeats it.
  / 一轮以"取消"收场，后来另一轮把活干完了，台账里那条旧的仍然是"最新结论"。想更正就得改旧行，可只增不改的台账不能这么干。现在把旧活接着做完的那一轮会追加一条 `superseded: A 被 B 接过`，`memory recent` 和摘要都会在旧行上标 `superseded by: B`。失败的一轮不算接过——它只是重来一遍。

### Fixed / 修复

- **A stopped run no longer calls "zero tasks" a clean sweep / 停下的一轮不再把"零个任务"说成全部做完** —
  A run cut before the plan produced anything said "已经做完 0 项，没有剩下的。" / "All 0 item(s) were finished, with nothing left over.", which reads as success over no work at all. Found by the isolated soak: the tally now has three cases, and zero is its own — nothing had produced a result yet. The same sentence also ran its English clauses together ("…not a manual stop.All 1 item(s)…"), so the parts are now separated. Both are pinned by tests.
  / 计划还没产出任何东西就被砍断的一轮，会说"已经做完 0 项，没有剩下的。"——读起来像零活儿全过。这是隔离真机 soak 发现的：战果统计现在分三种情况，零个就是零个，说"还没跑出任何一项任务的结果"。同一句英文的三个分句以前连在一起（"…not a manual stop.All 1 item(s)…"），现在分开了。两条都补了用例钉住。

## [0.13.22] - 2026-11-24

### Fixed / 修复

- **The workflow switch opens again in the composer / 工作流总开关又能打开了** —
  Every request from the settings-page switch answered as a server error — the red "the mode service did not answer: cannot get property sessions without inject" line — so the switch could not be turned on at all. The route asks the Host for the live-session store on each request (so a store that mounts later still answers), but it asked by reading a property the composition never injects, and the runtime refuses that read by throwing rather than returning nothing; the refusal escaped before the fallback lookup and was reported as an internal error. The route now falls back to the runtime's own service lookup when the direct read is refused, the same way the settings page and the team engine already do. Covered by a regression test that reproduces the runtime's refusal instead of a plain stand-in.
  / 设置页那个开关每次请求都回一个服务器错误——也就是红字"模式服务没有回应：cannot get property sessions without inject"——结果开关根本打不开。这条路由每次请求都去问宿主"会话仓库"在哪（这样晚一步挂载的仓库也照样能应答），但它用的是"直接读属性"的姿势，而运行时对这种没注入的服务不是返回空、而是直接报错；报错在备用查询之前就抛出，于是被兜底成一个内部错误。现在直读被拒时会退到运行时自己的服务查询，跟设置页、任务引擎早已采用的做法一致。补了一条回归测试，用"会真的报错"的替身复现运行时的拒绝，而不是用普通对象蒙混过去。

## [0.13.21] - 2026-11-23

### Fixed / 修复

- **A fallback run that verified everything names its degraded plan / 降级跑完全部验证会自报降级** —
  A partial run with every task verified used to say "0 not done", which read as a clean run while the status said partial. It now says all items are usable but the plan ran degraded, so the reader knows why the status is not completed.
  / 以前部分完成但全验过会说"0 项没做成"，读着像全过了，可状态却是部分完成。现在明说"全可用、但计划是降级后跑完的"，读者知道为啥不是完成。

- **The plugin source marker lives in one place / 插件来源标记只剩一处定义** —
  Three files hardcoded the same marker string while one constant already owned it, so renaming the marker would have silently split the gate, the history filter and the carry-over filter. All three now reference the constant, which is pinned by a test.
  / 三个文件各写一遍同样的标记字符串，明明已有常量拥有它；改名会悄悄拆散门禁、历史过滤和摘要过滤。现在三处都引用常量，常量被测试钉死。

- **A digest that drops rows inside a round now says so / 摘要轮内丢行会自报** —
  Only wholly dropped rounds were named; lines dropped inside a kept round vanished silently, so a reader mistook a budgeted digest for a complete one. Each kept round now ends with its own `+N more` marker when rows were cut, with the same overflow accounting as the round-level marker.
  / 以前只有整轮被丢才点名，轮内被吞的行悄悄没了，读摘要的人会把"预算内"当"完整"。现在每轮末尾自报吞了几行，记账方式和整轮标记一致。

- **A removed key now says it was removed / 已删的键会自报"删了"** —
  A patch carrying a removed key only heard "unknown", with no hint the key once existed and was deleted. Removed keys now refuse with their name and the fix (delete it from the patch); genuine typos still get the did-you-mean hint.
  / 带着已删键的补丁以前只听到"未知"，不知道这个键曾经存在还被删了。现在已删键自报名并给解法（从补丁里删掉）；真拼错的还是给纠错提示。

- **The READMEs stop listing removed keys as settable / 说明书不再把已删的键写成可配值** —
  Both READMEs listed `switchOn=[]` and the gate switch as fixed values; all five keys were removed and a stored value is now rejected as unknown. The row now names each removed key with its removal noted, so nobody copies a dead value into a patch.
  / 两份说明书都把 `switchOn=[]` 和闸门开关写成固定值，但这五个键早删了，存了会被当未知键拒绝。现在改成点名已删，照抄也不会抄到死值。

- **Two stale comments now tell the truth about the gate / 两处过期注释改说实话** —
  Two comments still described the removed gate switch (`returns false`, `decide whether the gate exists`); the gate always runs since round-54 and a hookless runtime fails the load. Comments corrected; no behavior changes.
  / 两处注释还写着已删除的开关（"返回否"、"决定门在不在"）；门从 round-54 起常开，无钩子就加载报错。注释改对；行为不变。

- **Stopping the steward clears the floor / 管家打烊即清场** —
  Stopping only flipped the switch while reads still served stale rows (plus overlay patches) from the dropped handle. Stop now drops the overlay and the board handle, so reads after stop are empty and a restart reloads persisted truth through resume.
  / 打烊以前只关开关，读数还摆着旧货。打烊现在连货架带贴纸一起撤，停后读数为空，重启走 resume 读持久真相。

- **The steward session now runs on the durable board / 管家会话换上持久板** —
  The session kept its own memory map plus a home-made JSON file; it now holds the durable board and reads it through the adapter, with one unified file format. Truth (`id`/title-on-create/status/owner/detail) lives on the board; the two fields the board has no column for ride along in memory and are documented as such. Nothing is silently dropped.
  / 会话以前自带内存表加自制 JSON 文件，现在换上持久板、经转接头读写，文件格式统一成一种。真相字段落板，板上没列的两字段放内存随行并写明，不悄悄丢字段。

- **The board plugs into the dispatcher through a small read adapter / 板子通过小转接头插进调度** —
  The adapter turns the store's not-found throw into an empty read and translates the two status words the dispatcher never had (`in_progress` → started, `failed` → stuck with its reason); every other store error keeps throwing. The session still owns its own board — swapping it onto the durable store is the next step.
  / 转接头把板子的"查无"抛错翻成空读，并翻译调度原来没有的两个状态（进行中→已开始，失败→卡住且带上原因）；其它板错照样抛。会话暂时还管自己的板，换持久板是下一步。

- **The task board answers presence checks and the docking note tells the truth / 任务板支持存在检查，对接注释不再撒谎** —
  The docking note claimed the store already satisfied the reader (`get`/`has`), but the board had no `has` and its `get` throws instead of returning empty. The board now answers `has` without throwing, and the note states the remaining gap honestly: pointing the session at the store still needs a small adapter that turns the not-found throw into an empty read (next round's work).
  / 对接注释说板子已经满足读数器，但板子连 `has` 都没有，`get` 还是抛错而非返回空。现在板子支持不抛错的存在检查，注释也说实话：把会话指过去还差一个把抛错转成空读的小适配器（下轮做）。

- **A runtime without the pre-step hook fails the load instead of degrading silently / 没有前置钩子的环境加载即报错，不再悄悄降级** —
  The gate claimed to fail closed but a runtime without `agent/pre-step` only warned and let the main model answer directly. The missing hook now fails the load loudly with its reason, so a broken composition surfaces at install time instead of running unguarded.
  / 门上写着"关不住就拦"，但没钩子的环境只警告一句就放行，主模型直接作答。现在缺钩子就加载报错点名原因，坏编排在装机时就暴露，不会裸奔。

- **The guardian route refuses blanks, wrong types and unknown fields / 守护路由拒收空白、错类型与未知字段** —
  A blank model loaded as configured, a non-string field was stringified silently, and an extra field was read past and dropped. Like the role chains, non-string fields are now refused with their shape named, both fields are trimmed, a model that trims to empty means unconfigured, and an unknown field names itself with the accepted keys.
  / 空白模型会被当成已配置、非字符串字段被悄悄转字符串、多余字段读过就丢。现在和角色链一样：非字符串直接拒收并点名类型，两字段都去空格，空格模型视为未配置，未知字段自报名并给出合法键。

- **Flat cookie credentials are redacted too / 扁平 Cookie 凭证也脱敏** —
  Only the `Cookie:` header form was redacted; the JSON key form (`{"cookie":"…"}`) and the bare form (`cookie=…`) leaked verbatim, even though a cookie value is a session credential by itself. The key tables now name `cookie` next to `session`, so all three shapes redact; ordinary prose about cookies is untouched.
  / 以前只有 `Cookie:` 头形会脱敏，JSON 键形和裸 `cookie=` 会原样漏掉——Cookie 值本身就是会话凭证。现在键表里加上 `cookie`，三种形状都脱敏；聊 Cookie 的普通文字不受影响。

- **The stale ten-minute timeout constant is gone / 过期的十分钟超时常量已删除** —
  The 600,000 ms constant no longer bounds anything (every live path uses the 7,200,000 ms default); only its doc link and a test import still named it. The dead export is deleted and the docs point at the live default. No behavior changes.
  / 60 万毫秒那个常量早就不起作用了（所有活路都走 720 万默认值），只剩文档链接和测试 import 还念着它。现在删掉死导出，文档指向活的默认值；行为不变。

- **The single-wave reason uses the same path rule as the scheduler / 单波原因与调度用同一套路径规则** —
  The report side lowercased nothing and never resolved `..`, so `SRC/A` vs `src/a` read as independent and `a/../b` vs `b` read as independent, while the scheduler serialized the first pair and merged the second. The report now normalizes through the scheduler's own rule, so the sentence names the same cause the run acted on.
  / 报告侧原来不分大小写也不消 `..`，`SRC/A` 对 `src/a` 判成独立、`a/../b` 对 `b` 判成独立，而调度侧一个串行一个合并。现在报告走调度同一套归一，写出来的原因和实际跑的一致。

- **One guardian sweep reads each heartbeat once and judges independent of order / 守护单轮扫描只读一次心跳，判定不再随顺序翻转** —
  One sweep read every file heartbeat twice and judged children in insertion order while progressively raising the run-silence baseline, so an early child never saw a later child's fresh beat and the signal flipped with order. The sweep now snapshots every beat and the global baseline first, then judges without calling any reader; each source is read once per child.
  / 以前单轮扫描把每个文件心跳读两遍，还边判边抬基线，先判的孩子看不到后孩子的 fresh 心跳，结论随插入顺序翻转。现在先把所有心跳和全局基线快照好，再统一判定不再调读数器；每种心跳每轮每孩子只读一次。

- **A hung child can no longer wedge the wave when the realm has no timer / 无定时器环境下 hung 子调用不再卡死整波** —
  Without `setTimeout` or `Atomics.waitAsync` the child race awaited bare, so a hung child wedged the wave and every replan boundary after it. The no-timer path now watches settlement on the host clock within the run/child budget and rejects with the same timeout prefix, so the task retries instead of wedging. With no readable clock or no budget the call stays bare rather than hanging on an unreadable deadline.
  / 没有定时器时子调用是裸等的，一个 hung 住的子调用会卡死整波和后面的重规划边界。现在无定时器路径在运行/子预算内盯着宿主时钟看，超时用同一前缀判停走重试；实在没时钟或没预算才保持裸等，不拿读不出的期限去挂死环境。

- **Restored evidence no longer aliases the checkpoint / 恢复的证据不再与检查点串改** —
  The restore plan shallow-copied the evidence array but shared its items, so editing a restored citation rewrote the validated checkpoint behind it. Evidence items are now copied per item; outputs/files stay as they were (plain strings need no deeper copy).
  / 恢复计划只拷了证据数组没拷里面的条目，改恢复后的引用会串改已校验的检查点。现在每条证据单独拷一份；输出和文件本来就是纯文字，保持原样。

## [0.13.20] - 2026-11-23

### Fixed / 修复

- **A ledger that cannot render says so instead of vanishing / 账本画不出时会直说，不再悄悄消失** —
  A report whose routing carries a dirty chain still refuses inside the ledger renderer, but both the direct delivery and the relay path dropped the ledger silently, which read as a healthy run with no routes. The ledger now stays present as an explicit unavailable marker pointing at the canonical structured result; the human answer is untouched and nothing is thrown.
  / 路由里带脏数据的报告在账本渲染器里照旧拒绝，但直接交付和转交两条路都把账本悄悄丢掉，读起来像"本来就没路由的健康轮次"。现在账本会留下一句明确的"不可用"标记并指向结构化正本；人话答案不受影响，也不抛错。

## [0.13.19] - 2026-11-23

### Fixed / 修复

- **An overlong machine ledger ends at a whole line with the shared marker / 超长机器台账在整行处收尾并用统一标记** —
  The ledger tail was a bare UTF-16 slice at exactly 8,000 characters with a one-character marker the canonical report never uses: the cut could land mid-line, and a cut inside an emoji left a replacement box. The ledger now ends at the last line boundary inside the budget, fences the cut through the surrogate-safe cutter, and carries the same truncation marker the canonical report uses.
  / 机器台账超长时原来是裸切 8000 字加一个省略号，正式报告从不用这个标记：切口可落在行中，切进 emoji 会留下乱码框。现在台账在预算内最后一个整行处收尾，切口走防乱码切割，并带上与正式报告同一句截断标记。

- **Truncated report rows say how many more / 报告截断处写明还剩几行** —
  Both report dialects silently dropped every confirmed/incomplete row past the first 12, so a reader mistook a cut list for a complete one. The first 12 rows still render, followed by one `- … +N more` marker line naming the remainder.
  / 两版报告超过 12 条的已确认/未完成行会静默丢失，读者会把砍过的清单当成完整的。现在前 12 条照常显示，后面加一行 `- … +N more` 写明还剩几行。

- **The machine ledger keeps the blocked task's reason / 机器台账不再丢 blocked 任务的原因** —
  `renderReport` printed the `incomplete` reason for both failed and blocked tasks, but the machine ledger only printed it for failed ones, so the durable copy lost "did not run" and the upstream cause for every blocked task. The ledger now prints the same line for blocked tasks, with no invented category.
  / 正式报告对失败和被堵住的任务都会写 `incomplete` 原因行，但机器台账只给失败任务写，被堵住的任务在存档里丢了"没跑成"和上游原因。现在台账对被堵住的任务写同一行，不编造分类。

- **Slack token redaction covers every token family / Slack 令牌脱敏覆盖全系前缀** —
  The `slack-token` rule only matched five prefixes (`xoxb/p/a/r/s`), so newer families such as `xoxc`/`xoxd`/`xoxo` leaked verbatim into reports and prompts. It now matches any single lowercase letter after `xox`. Ordinary prose without a token shape is untouched.
  / `slack-token` 规则原来只认五个前缀（`xoxb/p/a/r/s`），`xoxc`/`xoxd`/`xoxo` 等新前缀会原样漏进报告和提示词。现在 `xox` 后面任何一个小写字母都认，没有令牌形状的普通文字不受影响。

### Fixed / 修复

- **The workflow switch answers over GET, and a store that arrives late no longer blanks it / 总开关改用 GET 也答，晚到的会话服务不再把开关变空白** —
  Two more causes of the reported `HTTP 405` are closed on the plugin side. The route used to require `webServer` + `connection` + `sessions` all at mount time; a composition that reaches the live-session store later (or only through `ctx.get('sessions')`) mounted nothing, so the browser's POST fell through to the Host and came back as an empty-body 405 with no plugin sentence attached. The store is now resolved per request, a composition with no store answers `503 mode/unavailable` instead of a misleading missing-session 404, a read is also accepted over `GET ?action=status&sessionId=…` (a write over GET is refused with 405), and a refused method is logged with the method and URL that produced it. The switch retries one refused read over GET and names the refused method instead of reporting the route as silent, so a proxy that only allows GET costs a round-trip instead of the button's state.
  / 报过的 `HTTP 405` 又在插件侧关掉两个成因。以前路由挂载时必须同时具备 `webServer` + `connection` + `sessions` 三个服务：某些编排里会话服务晚到或只能通过 `ctx.get('sessions')` 拿到，于是路由根本没挂上，浏览器的 POST 落到宿主 fallback，回一个空包体 405、不带任何插件侧说明。现在会话服务改成按请求现取；确实没有会话服务时回 `503 mode/unavailable`，不再误报"没有这个会话"的 404；读取也可以用 `GET ?action=status&sessionId=…`（用 GET 写会被 405 拒绝）；被拒的方法会连方法和 URL 一起写进日志。开关遇到读取被拒会自动改用 GET 重试一次，并在彻底失败时点名"方法被拒"，不再只说"服务没回应"——只放行 GET 的代理从此只多花一次往返，不会让开关一直空着。

### Added / 新增

- **The progress page draws one rail instead of one cross-stage run per stage / 进度页跨阶段的线合并成一根** —
  On the 2026-11-21 request ("too many cross-stage lines, merge them into one"), the band's wires now share a single elbow lane and a single channel: every owner still drops from its own ring and keeps its own card stubs, but the vertical run is drawn once as one rail that reaches the deepest card, instead of one lane plus one channel per owner. The band's top margin follows the one lane, so the cards keep their left edge and the gutter width is unchanged.
  / 按 2026-11-21 的诉求（"跨阶段的线太多，合并成一根"），进度带里的连线现在共用一条弯道和一条竖槽：每个环节照旧从自己的圆点往下接、照旧保留各自的卡片短线，但竖线只画一次、成为一根连到最深那张卡的公共轨，不再每个环节各占一条弯道加一条竖槽。带子的上边距跟着这一条弯道走，卡片的左边距和整条槽宽都没变。

## [0.13.18] - 2026-11-23

### Fixed / 修复

- **Cancel-path progress test no longer races startup IO / 取消路径的进度测试不再跟启动 IO 赛跑** —
  The `closes the node as cancelled` test aborted on a fixed 10 ms sleep, but the resume scan added ~12 ms of startup IO: on a slow runner the abort lands before the engine starts, which takes a no-events path and the assertion reads `undefined.type`. The test now polls for the worker's first child call (up to 10 s) and only then aborts, so the cancel always lands mid-run. No production code changed.
  / "调用方取消即关节点"用例原来睡死 10 毫秒就取消，但续跑扫描给启动加了约 12 毫秒 IO：慢机器上取消落在引擎启动之前，走无事件路径，断言读到 `undefined.type`。现在用例轮询等到第一个子调用出现（至多 10 秒）再取消，取消永远落在运行中。生产代码未动。

## [0.13.17] - 2026-11-23

### Added / 新增

- **Persistent team dispatch layer: taskboard + dispatcher + handoff contract / 常驻团队调度层：任务板 + 大管家 + 交接契约** —
  The plugin grows the first half of a long-running team manager on top of the existing plan → execute → verify → retry → synthesize chain (which keeps working unchanged). `src/taskboard/` persists the scheduling truth (globally unique task ids, CAS claims, status/owner/dependency/version, atomic jsonl store, restart recovery). `src/dispatcher/` is the resident L1 steward: it only records, dispatches and reclaims — four whitelisted ops (create / update-pending / reassign / mark-blocked) and three hard refusals (editing completed or running tasks, writing the verifier's verdict). `src/handoff/` fixes the four-line contract (conclusion / evidence pointers / open questions / next steps), rejects bare-text self-reports, and renders it into the report in both languages.
  / 插件在现有主链（规划→执行→核验→重试→汇总，原样可用）之上长出常驻团队管理的上半身。`src/taskboard/` 落盘调度真相（任务 id 全局唯一、CAS 认领、状态/归属/依赖/版本、原子 jsonl 存储、重启可恢复）。`src/dispatcher/` 是常驻大管家：只记事分派回收——四项白名单（新增/改未开始/重派/标阻塞）+ 三项硬拒绝（改已完成、改正在跑、改核验结论）。`src/handoff/` 固定四行交接契约（结论/证据指针/未决问题/下一步），拒绝裸文字自述，并双语渲染进报告。

## [0.13.16] - 2026-11-23

### Added / 新增

- **A missing workflow-switch route now warns instead of failing silently / 总开关路由没挂上时给出告警不再静默** —
  The 405 root cause: the settings-page switch only sends `POST /dsh-workflow/mode`, the plugin only answers POST on that exact route, but when the Host composition lacks the `webServer` service the route is never mounted and the browser hits the Host fallback (empty-body 405) instead. The mount now logs a warning naming the missing service, so the next "the mode route answered HTTP 405" can be told apart from a real method mismatch; the `mode-surface` suite pins the warning alongside the 20 passing handler tests.
  / 405 的根因：设置页开关只发 `POST /dsh-workflow/mode`，插件也只在这个精确路由上收 POST，但宿主编排里缺 `webServer` 服务时路由根本没挂上，浏览器打到的是宿主 fallback（空包体 405）。现在挂载失败会打一条点名缺失服务的 warn，下次再看到"the mode route answered HTTP 405"就能分清是路由没挂还是真的方法不对；`mode-surface` 套件在 20 个 handler 测试之外把这条 warn 也钉住了。

- **A crashed run now resumes from its checkpoint / 崩掉的活现在能从存档接上** —
  The plugin wrote a checkpoint file for every run but never asked it whether to re-drive unfinished work (`RESUME_DECISION_WIRING.wired` was `false` with no production caller). On startup `runWorkflow` now scans the run's checkpoint directory for a file that answers `resume` — newest first, torn or foreign files skipped, `completed` / possibly-live `running` files ignored — and only for the same session, so one chat's crash never seeds another chat's run. A hit travels as the new run's carry-over context (the interrupted run's digest plus its unfinished task ids), so the planner sees what was done and which tasks are still open; an explicit caller `carryover` still wins, and a missing or unusable checkpoint simply starts fresh. No engine-level resume is claimed: the engine still journals nothing, the new run re-drives rather than restores.
  / 插件以前每轮都写 checkpoint 文件，却从没问过它"要不要把没干完的活捡起来"（`RESUME_DECISION_WIRING.wired` 是 `false`、没有生产调用方）。现在 `runWorkflow` 启动时会扫一遍 checkpoint 目录找答 `resume` 的文件——按最新优先、坏文件和陌生文件跳过、`completed`/可能还活着的 `running` 不碰——而且只认**同一个会话**的，别人的崩溃不会串进你的新活。命中后把中断那轮的摘要和没干完的任务 id 拼成新轮的 carry-over 上下文，规划器一眼看到哪些已做、哪些还开着；调用方显式传的 `carryover` 照样优先，没文件或文件不可用就照常新开。这不是引擎级恢复：引擎依然什么都不记，新轮是重跑而不是复活。

- **Mid-run replan has a visible settings switch (still off by default) / 跑中并入活计划有了设置页可见开关（默认仍关闭）** —
  `replan` was already an accepted key but had no schema declaration and no settings-page row, so a saved value behaved differently from what the page showed. The key is now a declared volatile boolean with a bilingual description, and the settings page's *Repeat runs* group shows a switch for it (Chinese: 跑中并入活计划), shaped exactly like the repeat-run switch. The default stays `false`: an unset run still answers a mid-run message in its own round, and joining a run at a wave boundary stays opt-in because every boundary spends one planner-route call (at most `min(waves, 4)` per run). A stored `true` travels through the schema and `resolveConfig` unchanged; a non-boolean is refused at load.
  / `replan` 以前是"认但不显示"的键：配置面接受它，但 schema 里没声明、设置页上也没这一行，存了值跟页面显示的不一致。现在它是声明过的 volatile 布尔键（带中英双语说明），设置页"自动接着干"分组里有同形状的可见开关（中文名"跑中并入活计划"）。默认值仍是 `false`：不填时跑中消息照旧另起一轮；下个波边界并入活计划仍是手动 opt-in，因为每个边界要花一次规划调用（每轮至多 `min(波数, 4)` 次）。存过的 `true` 会原样经过 schema 与 `resolveConfig` 生效；非布尔值在加载时拒绝。

### Changed / 变更

- **The progress page drops the permanently empty "Answer" cell / 进度页删掉永远空着的"回答"格** —
  The progress spine listed an `回答` / `Answer` stage that no workflow event can ever fill: the track only folds `tool-workflow/*` child-call events, while the final answer is delivered by the gate (`relayText`) in the turn's own message — the script emits `phase('plan' | 'execute' | 'synthesize')` but never an answer child call. The cell therefore read `pending` on every run, including completed ones, which looked like unfinished work. The spine now ends at `汇总` / `Synthesize`; the six cells are `起点 → 规划 → 执行 → 检查 → 汇总 → 终点`. A `回答`-labelled event arriving from another bundle still renders as its own node instead of being silently dropped.
  / 进度条上一直有个"回答"格，但没有任何工作流事件能填满它：轨道只折叠 `tool-workflow/*` 子调用事件，而最终答案是门禁在回合消息里直接发的（`relayText`）——脚本只发 `phase('规划'|'执行'|'汇总')`，从没有"回答"子调用。所以这个格子每轮都是"待开始"，连跑完的轮次也像没干完。现在脊柱止于"汇总"，六个格是"起点 → 规划 → 执行 → 检查 → 汇总 → 终点"。若别的 bundle 发来带"回答"标签的事件，仍会照常独立成节点，不会吞掉。

- **The run deadline now defaults to unlimited / 运行死线默认改为不限时** —
  `timeoutMs` previously defaulted to `3_600_000` (60 minutes): an unset run armed a one-hour timer and was cancelled at the deadline. The default is now `0` (no timer is armed), so a run has no deadline unless the caller sets one — the settings page shows `0` with "unlimited" wording in both languages, and the `0` = unlimited behaviour everywhere else (waiting, guardian budget, checkpoint omission, report line) is unchanged. Set `timeoutMs` explicitly to restore a bound.
  / `timeoutMs` 过去默认 `3_600_000`（60 分钟）：不填就自带一小时计时、到点取消。现在默认改为 `0`（不设 timer），不填就是不限时——设置页显示 `0` 并用中英两语写明"不限时"，其余各处的 `0` = 不限时语义（等待、守卫预算、checkpoint 省略、报告行）保持不变。需要设限就显式填写 `timeoutMs`.

## [0.13.15] - 2026-11-23

### Fixed / 修复

- **The summarizer no longer dies on a prose-only answer / 汇总不再因一句话没交表就死** —
  The synthesizer child sometimes answered in prose without calling the structured result tool, and the run recorded `format-error: child returned no valid structured result` with no retry: the narrative was written but never submitted. Both Polish prompts now demand the tool call (`{"summary": "<narrative>"}` exactly once), and the script resubmits once on the same attempt when the first call carries no structured value — borrowing the worker's resubmit pattern, so a child that already holds the narrative only pays one short submit call instead of losing the whole polish. A resubmit that still misses keeps the original error.
  / 汇总子代理有时只回正文、没调交稿工具，整轮就记一笔格式错、连重交机会都不给：稿子写好了但没交上来。两套润色提示词现在都写明必须调一次交稿工具（`{"summary": "<稿子>"}`），第一下没交上时脚本在同轮内再叫一次——跟工人的重交一个路数，稿子已经在手里，只补一次交表，不重写、不花重试次数。重交还没交上就保留原错。

## [0.13.14] - 2026-11-22

### Fixed / 修复

- **Sessions no longer corrupt on restart when the plugin is installed / 装了插件的会话重启不再损坏** —
  Any session the plugin touched used to fail to reopen after a DSH restart with `stored session … is corrupt: system/message requires a protected first surface head`. The gate wrote the user's message to the surface before the host's own system head on fresh sessions, so the stored log was poisoned from the first turn and every later reopen threw. The gate now publishes only onto an established surface; on a headless first turn the message rides the normal enter path and lands after the head, exactly once. Cancelled turns follow the same rule, so a cancelled first turn can no longer poison a later turn either. Sessions already corrupted by the old build cannot be repaired by this update; new sessions stay clean.
  / 凡是插件碰过的会话，DSH 重启后都打不开（`stored session … is corrupt: system/message requires a protected first surface head`）。根因是插件在新会话首轮抢在宿主系统头之前先写了用户消息，存档从第一轮就被写坏，之后每次重开必炸。现在插件只在已立稳的 surface 上预发布；无头首轮的消息走正常进场流程、落在系统头之后，且只出现一次。取消走同一规则，首轮取消也不会再污染后续轮次。旧版本已写坏的会话本版修不了；新会话不再写坏。

## [0.13.13] - 2026-11-22

### Fixed / 修复

- **A numbered plan task keeps its own card even when its title mentions a stage word / 带编号的计划任务即使标题含阶段词也独立成卡** —
  A plan task whose title contains a stage word (e.g. `任务 7 · 合并为干净可并发执行计划` carries `执行`) used to be swallowed by the spine's `执行` segment and rendered as a stage row under `规划` instead of its own `任务 7` card. Numbered phases (`任务 N · …` / `Task N · …`) now always win over stage tokens: they render as their own task-band card, and the spine only keeps genuine stage rows.
  / 标题里带阶段词的计划任务（例如 `任务 7 · 合并为干净可并发执行计划` 里带了"执行"）过去会被脊柱的"执行"段收走，在"规划"下面显示成一行阶段行，而不是独立的"任务 7"卡片。现在带编号的 phase（`任务 N · …` / `Task N · …`）永远优先于阶段关键词：它们在任务带里独立成卡，脊柱只保留真正的阶段行。

## [0.13.12] - 2026-11-22

### Added / 新增

- **The main session stays a chat channel while a run works / 跑中主会话仍是可对话的渠道** —
  With `replan` on, a message sent while a run is working is answered at once instead of after the run: the receipt says the demand joined the live plan, that the next wave boundary folds it into the tasks that have not started, that verified work is not redone, and how to stop (`停` / `stop`). Nothing already running is interrupted, and the decision returns before the workflow settles, so the conversation never waits for a run. The demand reaches the planner with a bounded snapshot of the conversation attached, because a short "改成 C" is unanswerable at the boundary on its own. A bare `停` / `stop` / `取消` is the only message that cancels a run; with nothing running it is answered instead of being admitted as a task. A demand still queued when the run settles opens the next round from `previous objective + demand` rather than being dropped.
  / 打开 `replan` 后，跑中发来的消息立刻得到回执，而不是等整轮结束：回执说明这条要求已并入正在跑的计划、下一个波边界把它合进还没开始的任务、已验证的成果不会重做，并给出叫停方式（`停` / `stop`）。已在跑的任务不会被打断，决定在整轮结算前就返回，所以对话不必等工作流跑完。要求会带着一段有边界的对话快照交给规划器——只有一句"改成 C"在边界上是无法解释的。只有裸的 `停` / `stop` / `取消` 才会取消整轮；没有在跑的任务时这句话会被直接回答，而不是被当成任务派工。整轮结束时还没被取用的要求，会用"上一轮目标 + 新要求"开启下一轮，不会丢失。

- **Mid-run demands merge into the live plan at wave boundaries / 跑中需求在波边界并入活计划** —
  With `replan` on, each wave boundary spends at most one planner-route call (at most `min(waves, 4)` per run) to fold queued demands into the tasks that have not started yet: add, update, remove or re-order unstarted tasks and waves. Settled tasks (`verified` / `failed` / `blocked`) are read-only and never re-executed; edits naming a running task are refused and the run keeps its plan. Every merge is recorded in the report (`plan.version` plus a per-boundary ledger row), so a reader sees which version ran and what each merge changed.
  / 打开 `replan` 后，每个波边界最多花一次规划调用（每轮至多 `min(波数, 4)` 次），把排队的要求并进还没开始的任务：新增、修改、删除或重排未启动的任务与波。已结算的任务（`verified` / `failed` / `blocked`）只读、不重跑；点名正在跑的任务的改动会被拒绝，整轮按原计划继续。每次合并都记进报告（`plan.version` + 逐边界台账），读者能看到跑的是第几版计划、每次合并改了什么。

- **The summary passes a draft-check-verify gate, never a single pass / 汇总走起草-检查-复核三步，不过不发** —
  The final narrative is written in at most three drafts (the first plus two rewrites): a deterministic check validates the composed candidate against the report (verdict stated as the report has it, open tasks named, uncertainties kept, command/test ledger carried), then an independent verification re-walks the raw task results with its own walker and recomputed counts. A draft that fails either step goes back to the writer with the finding; only a draft that passes both is delivered. When no draft passes, the deterministic narrative — itself gated — is the answer, and the report says why.
  / 最终结语最多写三稿（首稿 + 两次重写）：确定性检查先按报告验一遍（结论与报告一致、未完成任务点名、不确定性保留、命令/测试台账带上），再由独立复核用自己的走法重走一遍原始任务结果、重算计数。任一步不过就带着原因打回重写；两步都过才发。没有一稿通过时，用同样过审的确定性回退顶上，报告里写明原因。

### Fixed / 修复

- **Red means "still broken now": recovered history clears the aggregate, the failed row keeps its mark, wires stay neutral / 红色只表示"现在还坏着"：恢复后聚合消红、行留痕、线中性** —
  A task that failed one attempt and verified on a retry used to dye its card, its stage, the settle bar and the connecting wire red. Now a failure replaced by a later completed attempt of the same call no longer colours the aggregate (card, segment, settle bar): the badge counts only unrecovered failures, and the connecting wires carry no state colour at all. The failed row itself keeps its red mark, so "it failed once and is fine now" stays visible instead of reading as "the whole round is red".
  / 任务某次失败、重试后通过，过去会把整张卡、整个阶段、结算条和连接线都染红。现在同一调用被后续通过覆盖的失败不再染聚合（卡片、段、结算条）：徽标只数"现在还坏着"的行，连接线彻底不带状态色。失败的那行自己照样留红——"出过一次错、现在全好了"看得见，而不是"整轮都是红的"。

## [0.13.11] - 2026-11-22

### Fixed / 修复

- **Guardian stall budget always follows the per-call budget, default 120 minutes / 守卫判停预算永远跟随单次调用预算，默认 120 分钟** —
  The host Guardian previously fell back to the old 10-minute cap when no guardian route was configured (`guardianModel` empty), so the progress page still showed "600 seconds" even after the per-call budget became 120 minutes. The budget now always follows `childTimeoutMs` (default 120 minutes); a configured route only buys adjudication slices, never changes the budget. The settings hint says so in both languages.
  / 之前没配判停路由（`guardianModel` 为空）时，宿主守卫会退回旧的 10 分钟上限，所以单次调用预算改成 120 分钟后进度页仍显示"600 秒"。现在预算永远跟随 `childTimeoutMs`（默认 120 分钟）；配路由只决定卡住时是否多等两轮裁决，不改变预算。设置页中英提示已写明这一点。

## [0.13.10] - 2026-11-22

### Added / 新增

- **Configurable per-call stall budget, default 120 minutes / 单次调用预算可配置，默认 120 分钟** —
  New `childTimeoutMs` key (settings page shows minutes, 1–120; stored in milliseconds): one `agent()` call runs this long before the run stops waiting on it, while the run deadline still caps the whole run. The old 10-minute default killed healthy slow children; the new 120-minute default always loads, and any stored overrun clamps to it.
  / 新增 `childTimeoutMs` 配置（设置页按分钟编辑 1–120，存毫秒）：一次 `agent()` 调用最多跑这么久，超时只算该次失败走任务重试，整轮仍受运行死线约束。旧的 10 分钟默认会误杀正常慢任务；新的 120 分钟默认直接生效，超限存值钳制到它。

## [0.13.9] - 2026-11-22

### Fixed / 修复

- **An `observe` Guardian finding no longer renders as a run cancellation / `observe` 处置不再显示为整轮取消** —
  The pure fold (`src/progress-tab.ts`) kept the pre-0.13.9 mapping `rescue → rescue, else cancel-run`, so a finding the host records as `observe` (stall seen, workflow deliberately left running) rendered as `已触发整轮取消` / `data-action="cancel-run"`. The fold now follows the bundle's own rule (`rescue → rescue`, `cancel-run → cancel-run`, else `observe`), and the fact type admits all three actions.
  / 纯折叠函数仍沿用 0.13.9 之前的映射（非 `rescue` 一律按 `cancel-run`），宿主记为 `observe`（看到停滞、刻意让工作流继续跑）的处置会被画成"已触发整轮取消"。现已与 bundle 同规则，并补了 `observe` 的回归测试。

- **Guardian recovery no longer interrupts an active child or cancels the parent run / Guardian 自动恢复不再打断正在执行的子代理，也不再取消整个工作流** —
  A liveness timeout now queues one bounded recovery instruction to the affected child session when available, asking it to inspect its current command, checkpoint its progress, and continue the original task. If no rescue channel is available, Guardian records the observation and leaves the workflow running. The configured workflow deadline remains the outer limit.
  / 子代理疑似停滞时，Guardian 会在恢复通道可用的情况下向对应会话排队发送一次有边界的恢复指令，让子代理检查当前命令、保存检查点并继续原任务；恢复通道不可用时只记录异常，不擅自中止工作流。原有工作流总期限仍然是最终边界。

- **Guardian progress monitoring survives incremental view updates / 增量更新时 Guardian 进度监控栏保持正常显示** —
  Preserve the Guardian lifecycle state while the conversation view receives incremental updates.
  / 对话视图增量更新时保留 Guardian 生命周期状态，避免进度页监控栏异常消失。

- **The host watchdog allows the Guardian adjudication window to finish / 宿主看门狗为 Guardian 裁决等待窗口留出时间** —
  Extend the host watchdog budget to cover the script's adjudication and wait window without racing a healthy slow child, while keeping the workflow deadline as the cap.
  / 扩展宿主看门狗预算，使判停裁决和等待窗口能够完成，避免与正常但执行较慢的子代理争抢；预算仍受工作流总期限约束。

## [0.13.8] - 2026-11-22

### Added / 新增

- **A live Guardian lane in the Progress tab / 进度页新增 Guardian 监控侧栏** —
  The tab now records and displays the Guardian's real lifecycle, liveness budget,
  and rescue/cancellation findings. The side lane is separate from task verification:
  a liveness intervention is not a task-quality verdict. The overview and task cards
  use soft mint/sky tints mixed from DSH semantic theme tokens, preserving dark-mode
  and contrast behaviour.
  / 进度页现在会记录并展示 Guardian 的真实生命周期、子任务存活判断预算，以及救援/
  取消处置。监控侧栏与任务核验分开，存活处置不等于任务质量结论。总览和任务卡使用
  DSH 语义主题变量混合出浅薄荷绿与浅青蓝，不固定浅色背景，保留暗色和高对比主题适配。

## [0.13.7] - 2026-11-22

### Fixed / 修复

- **Plan-task cards step in, sort by number, and always show the three gates / 任务卡缩进、按编号排序、三关常显** —
  Cards of the `执行` group step in 16px from the band's edge (the guardian card
  keeps the edge), so the band reads as a hierarchy instead of a flat list. Cards
  sort by the task number their phase header names (`任务 10` after `任务 2`,
  not before it); the guardian card stays after the numbered ones. Every card
  shows the fixed `执行 → 检查 → 复核` chain: a gate no row reached renders as a
  dashed `pending` capsule ("this gate has not run yet") instead of vanishing, so
  "the check never ran" stays visible. Routes, states and behavior are unchanged —
  only order, indent and chain display moved.
  / `执行` 组下的任务卡统一缩进 16px（守卫卡贴边不动），带子有了层级不再是平铺。
  卡片按标题里的任务编号排序（`任务 10` 排在 `任务 2` 后面，不再按事件到达顺序）。
  每张卡固定显示 `执行 → 检查 → 复核` 三关：没跑到的显示为虚线 `pending` 胶囊
  （"这一关还没跑"），而不是直接消失——"检查没跑"这个事实看得见。路由、状态、
  行为都没动，只改了顺序、缩进和链的显示。

## [0.13.6] - 2026-11-22

### Fixed / 修复

- **A stalled child can now be steered instead of killed / 卡住的子任务现在可以被拉回来而不是杀掉** —
  The guardian used to know only one move: cancel the whole run. Now the stall
  adjudicator may answer `rescue` with a guidance line; the script broadcasts it
  on the log channel, and the host interrupts that child and delivers the
  guidance — the child's context is preserved, so it wakes with new instructions
  instead of being retried from scratch. Each rescue is recorded as a `rescue`
  finding, so the spend is auditable. Unlimited by operator decision; a rescue
  that cannot be delivered (unknown child, settled child, missing executor) is
  a contained no-op, never the run.
  / 守卫以前只会一招：整轮取消。现在判停模型可以回答 `rescue` 并附一句引导语；
  脚本在 log 通道广播，宿主打断那个孩子并把引导语递进去——孩子的上下文保留，
  醒来带着新指示继续干而不是从头重试。每次重救记一条 `rescue` finding，
  花了多少有数。按操作员决定不限次数；递不进去的重救（孩子未知/已结算/
  无执行器）是无害空操作，不影响 run。

### Changed / 变更

- **The guardian checks every 10 seconds instead of every second / 守卫从每秒扫一遍改为每 10 秒扫一遍** —
  The sweep only compares in-memory timestamps, so the saving is scheduling, not
  CPU; heartbeats stay event-driven (a phase/log/file/session event refreshes
  liveness immediately), and a stall is discovered at most 10 s later — noise
  against a 10-minute budget.
  / 轮询只比内存时间戳，省的是调度不是 CPU；心跳仍是事件驱动（phase/log/
  文件/会话事件立刻刷新存活），发现卡死最多晚 10 秒——在 10 分钟预算面前是噪音。

- **The guardian asks the child's own session whether it is still talking / 守卫会问孩子自己的会话还在不在说话** —
  Before firing, the guardian reads the child's `subagentTiming` projection
  (`active.through`): a turn that moved within budget means the child is alive,
  no matter what the files say. Only the timestamp travels, never message
  content. Stale or unreadable degrades to the older signals, never to a false
  alive. This also covers planner-built plans, which have no caller plan to map
  write paths back to.
  / 开火前守卫读孩子自己会话的 `subagentTiming` 投影（`active.through`）：预算内
  有动静就是活着，不管文件动没动。只取时间戳不看内容。stale 或读不到退回
  老信号，不做假保活。这也覆盖了 planner 现场编的计划（宿主无 caller plan 可
  反查写路径）。

## [0.13.5] - 2026-11-22

### Fixed / 修复

- **The three composer switches sit left of the model selector / 三个开关搬到模型选择器左边** —
  Auto-continue, self-iterate and the workflow switch lived in the ambient strip
  under the composer (`conversation.composer.dock`), whose render gate hides it in
  a new session's hero composer — so the switches vanished exactly when a user
  most needed them. All three now register in the tool row's own `list` slot
  (`conversation.input.right`), rendered immediately before the model selector; the
  row's gate is the selector's own (`sessionId !== undefined`), so the switches
  appear in new sessions too. Routes, state and behavior are byte-identical —
  only the mount point moved.
  / 自动接着跑、自迭代、workflow 总开关原来挂在对话框下面的环境条
  （`conversation.composer.dock`），新会话时那条不渲染，开关正好在最需要的时候
  看不见。现在三个都改挂工具行自己的 `list` 位（`conversation.input.right`），
  紧贴模型选择器左边；工具行的显示条件就是选择器自己的（有 session 就显示），
  新会话也有。路由、状态、行为逐字节没变，只换了挂载点。

## [0.13.4] - 2026-11-22

### Fixed / 修复

- **A working child is no longer killed as stalled / 正在干活的子任务不再被当成卡死杀掉** —
  The resident guardian judged liveness only from `agent-start`/`agent-end`, so a child doing
  real slow work (a long build, a broad test sweep, writing evidence files) looked identical to
  a wedged one and the whole run was cancelled at the 10-minute budget. Three signals now feed
  the verdict: (1) the run's own `phase`/`log` narration counts as run-level liveness, so a quiet
  child beside a narrating run is its own lone stall, not a silent run; (2) a task's declared
  `writesPaths` are watched for mtime movement — fresh file activity keeps that child alive past
  the budget; (3) the stall-adjudication prompt carries the task's declared paths, so the judge
  knows what files a living child should be touching. Children of planner-built plans (no
  caller plan to map phases back to) keep the old budget-only rule — never a false alive.
  / 宿主守卫原来只看 `agent-start`/`agent-end` 判存活，干慢活的孩子（长构建、大测试扫、写证据文件）
  和真卡死的长得一模一样，到 10 分钟预算整轮被杀。现在三个信号一起判：(1) run 自己的
  `phase`/`log` 叙述算 run 级存活，run 在说话时安静的孩子只是自己的 stall，不是整轮沉默；
  (2) 盯着任务声明的 `writesPaths` 看 mtime，文件在动就保活；(3) 判停 prompt 里带上该任务的
  声明路径，裁决者知道活着的孩子应该在碰哪些文件。planner 现场编的 plan（宿主没有 caller
  plan 可反查）走旧规则——不做假保活。

## [0.13.3] - 2026-11-22

### Fixed / 修复

- **`Authorization` headers are redacted whatever the scheme / 任意 scheme 的 `Authorization` 头都会被脱敏** —
  The rule list knew only `Bearer` and `Basic`, so `Authorization: Token …`, `ApiKey …`, `Digest …`,
  `OAuth …` and a bare opaque value passed verbatim into report bodies, history text, gate answers,
  records and memory archives. One added rule (`authorization-other-scheme`, `src/redact.ts`) covers
  every other scheme and the scheme-less case as a header line and as the JSON key form, keeps the
  header name so the redacted line still says what leaked, and leaves `Authorization: none` /
  `required` / `[REDACTED]` and prose about the header untouched. No existing rule was weakened.
  / 规则表原来只认 `Bearer` 和 `Basic`，`Authorization: Token …`、`ApiKey …`、`Digest …`、`OAuth …`
  以及不带 scheme 的裸值会原样进入报告正文、历史文本、gate 应答、记录和记忆归档。新增一条规则
  （`authorization-other-scheme`，`src/redact.ts`）覆盖其他所有 scheme 与无 scheme 的情况，行内头和
  JSON 键值两种写法都管，并保留头名让脱敏后的行仍说明漏了什么；`Authorization: none` / `required` /
  `[REDACTED]` 与正文里提到该头的句子不受影响。未削弱任何既有规则。

- **A failure row uses the block's own separator / 失败行分隔符跟随该块的语言** —
  `Not done:` rows were built with a hard-coded full-width colon, so an English reader saw
  `- Hotel price：the source refused the request` — two punctuation systems in one sentence. The
  separator now comes from the same `zh` flag the rest of the human block uses (`：` / `: `); the
  Chinese block is byte-for-byte unchanged.
  / `Not done:` 的行原来写死全角冒号，英文读者会看到 `- Hotel price：the source refused…`，
  一句话里两套标点。分隔符现在取自人话块本来就有的 `zh` 标志（`：` / `: `）；中文块逐字节不变。

- **The machine ledger names the synthesis mode under its own label / 机器台账用独立标签写明合成方式** —
  A run whose model narrative failed printed `Synthesis: model narrative unavailable (…)` and then
  `Synthesis: deterministic`: one label, two facts, so a reader or a parser had to guess which line
  said what. The mode line is now `Synthesis mode: <mode>` and joined `LEDGER_LABELS`, so the human
  block scrubs it like every other field label; the failure note keeps `Synthesis:`.
  / 模型叙述失败的一轮会先打 `Synthesis: model narrative unavailable (…)`，再打
  `Synthesis: deterministic`：一个标签两种事实，读的人或解析器得猜每行说的是什么。方式行改为
  `Synthesis mode: <mode>` 并加入 `LEDGER_LABELS`，人话块像其他字段标签一样把它擦掉；失败说明继续用
  `Synthesis:`。

### Tests / 测试

- **Recovered RSI regression coverage / 补回 RSI 回归覆盖** — Four load-time and delivery invariants
  that `main` had implemented but never pinned now have tests: an unknown provider in `roles.supervisor`
  fails the load (and an all-blank supervisor chain notes it), `resolveConfig` refuses an unknown
  `workflowDefault` on the direct-construction path, and a checkpoint records a `durationMs` past the
  16-minute mark instead of dropping it.
  / `main` 已实现但一直没有测试钉住四条不变量，现在补上：`roles.supervisor` 里未知 provider 会在加载时
  报错（全空 supervisor 链给提示）、`resolveConfig` 在直接构造路径上拒绝未知 `workflowDefault`、
  checkpoint 会记录超过 16 分钟标记的 `durationMs` 而不是丢弃。

## [0.13.2] - 2026-11-22

### Fixed / 修复

- **A stalled child is judged before it is killed / 判停先判后杀：慢子任务不再被误杀** —
  When a guardian route is configured, the host-side watchdog budget now covers the script's
  child budget plus the full Q8 adjudication window (`GUARDIAN_MAX_WAITS × GUARDIAN_WAIT_MS`),
  still capped at 10 minutes and the run deadline. A healthy-but-slow child is no longer cancelled
  as "no progress" while the script is still inside its wait-or-kill adjudication; the script's
  own verdict lands first, and only then does the host cancel the run.
  / 配了守卫路由时，宿主侧看门狗预算现在覆盖脚本子预算 + 完整的 Q8 判停窗口
  （`GUARDIAN_MAX_WAITS × GUARDIAN_WAIT_MS`），仍受 10 分钟上限与运行死线约束。
  干活慢但健康的子任务，不会再在脚本还在走 wait-or-kill 裁决时被当成"无进展"杀掉；
  脚本自己的裁决先落，宿主只在脚本也放弃后才杀整轮。

- **The progress task band no longer shifts with the current stage / 进度任务带不再随当前环节右移** —
  The band's left indent is now a constant 40px gutter instead of a measured value derived from
  the owning stage's ring centre; attribution comes from the elbow wire (ring → lane under the
  spine → gutter channel → card stub with a right-pointing arrow), not from how far a card is
  indented. Cards starting at the same x whatever stage owns them; wires hidden and the band back
  to 12px under 480px; `data-owner` / `data-gw-progress-wire` / arrowheads / the seven-stage spine
  / card contents all unchanged.
  / 任务带的左缩进从"按所属环节圆环中心量出来"改成常量 40px 左栏；归属靠折线表达
  （圆环 → 脊下车道 → 左栏通道 → 卡片 stub 右向箭头），不靠缩进表达。无论哪个环节拥有卡片，
  卡片都从同一个 x 起步；480px 以下连线隐藏、带子回到 12px；`data-owner` /
  `data-gw-progress-wire` / 箭头 / 七段脊 / 卡片内容全部未动。

### Removed / 删除

- **Delete stale `lib/panel.*` build artifacts / 删除陈旧的 `lib/panel.*` 构建产物** —
  `src/panel.ts` was deleted in `56e701d` (RSI round 32) but its four compiled outputs stayed in
  `lib/`. Zero references in `src/` / `lib/` / `scripts/` / `test/`; not in `package.json` exports;
  superseded by `src/progress-tab.ts` + `src/client/index.js`. Verified: rebuild emits no `panel.*`,
  165 files in `lib/`, module resolution clean, full suite green.
  / `src/panel.ts` 已在 `56e701d`（RSI round 32）删除，但 4 个编译产物留在 `lib/` 里。
  `src/` / `lib/` / `scripts/` / `test/` 零引用；不在 `package.json` exports 内；
  已被 `src/progress-tab.ts` + `src/client/index.js` 取代。已验证：重建不再产出 `panel.*`，
  `lib/` 165 文件，模块解析干净，全量测试绿灯。

- **Remove the duplicated t55 workspace-isolation rule / 删除重复的 t55 工作区隔离规则** —
  `docs/knowledge/evidence/t55/workspace-isolation-rule.md` overlaps `docs/knowledge/TESTING.md`
  at 0.82 (6-gram coverage); the canonical rule lives in TESTING.md.
  / `docs/knowledge/evidence/t55/workspace-isolation-rule.md` 与 `docs/knowledge/TESTING.md`
  的 6-gram 覆盖率 0.82；以 TESTING.md 中的正文为准。

## [0.13.1] - 2026-11-22

### Fixed / 修复

- **Timeout tests pass on Node 22 as well as Node 24 / 超时测试在 Node 22 与 Node 24 下都通过** —
  The script's cooperative timeout is unchanged; only the test's hung child got a 30 s backstop so
  sequential `vm` runs no longer drop the Node 22 runner on teardown.
  / 超时机制本身没动，只给测试里的挂起子调用加了 30 秒兜底，连续 `vm` 运行不再把 Node 22 的
  runner 在收尾时带崩。

## [0.13.0] - 2026-11-22

### Added / 新增

- **Plans run as waves, and a single-wave report says why / 计划按波执行，单波报告写明原因** —
  A plan task may declare `dependsOn`; the longest dependency path decides which wave the task
  belongs to, and a plan is rejected as a whole when it declares more than eight waves
  (`WAVE_LIMIT` in `src/waves.ts`), a dependency that points at its own wave or a later one, an
  unknown id, itself, or a cycle. Every report that ran as one wave now carries a `Wave reason:`
  line (`single-task`, `dependency-chain`, `write-overlap` or `planned`), because "1 wave" alone
  cannot tell a one-line job from a plan whose tasks could not run together.
  / 计划任务可以声明 `dependsOn`，最长的依赖链决定该任务落在哪一波；声明超过八波（`src/waves.ts`
  的 `WAVE_LIMIT`）、依赖指向本波或更晚的波、指向未知 id、指向自己、或成环，整份计划被拒。只跑了
  一波的报告现在会带一行 `Wave reason:`（`single-task`/`dependency-chain`/`write-overlap`/
  `planned`）——只说「1 波」看不出是一行活，还是本该并行却挤成了一波。

- **A downstream task receives what its verified upstream produced / 下游任务拿到上游已验证的产出** —
  A task that declares `dependsOn` gets a bounded digest of what each dependency actually produced
  (2000 characters per dependency, with a cap on the whole block), rendered into the child prompt by
  `upstreamDigestSource()` in `src/upstream.ts`. A dependency that verified with only a prose summary
  produced no artifact — a child's self-report is not verification — so its dependents are failed
  instead of being run against nothing.
  / 声明了 `dependsOn` 的任务会收到每个依赖实际产出的摘要块（单个依赖 2000 字符，整块另有上限），由
  `src/upstream.ts` 的 `upstreamDigestSource()` 渲染进子代理提示词。只留下散文总结、没有产出任何
  凭证的依赖不算交付（子代理的自述不是核验），它的下游任务直接判失败，而不是空着手去跑。

- **A hung child call is settled as a timeout instead of running to the deadline / 卡住的子调用按超时结算** —
  Every `agent()` call now races a timer inside the generated script: a call that loses the race is
  settled as a `timeout` failure, which the existing bounded retry already knows how to continue, so
  one stalled child no longer holds the run until the deadline. The tiers are 120 s for a single
  shell command (stated in the child's own prompt), 600000 ms per task call
  (`CHILD_TIMEOUT_MS` in `src/timeout.ts`), and the configured `timeoutMs` for the whole run —
  unchanged, still the only deadline an operator sets.
  / 生成脚本里的每次 `agent()` 调用现在都和一个计时器赛跑：输掉的一方按 `timeout` 失败结算，交给
  已有的有界重试续跑，一个卡住的子代理不再把整次运行拖到死线。三档是：单条 shell 命令 120 秒
  （写在子代理自己的提示词里）、单次任务调用 600000 毫秒（`src/timeout.ts` 的 `CHILD_TIMEOUT_MS`）、
  以及整次运行沿用配置的 `timeoutMs`——这一档没变，仍是操作者唯一要设的死线。

- **`guardianModel`: a stalled child is judged before it is killed / 判停单路由：先取证再判停** —
  New configuration key, a single route (`{provider?, model?}`, not a chain) for the resident
  guardian: when a child call outlives its task timeout, the judge is asked first, and a `wait`
  verdict extends that call by 300000 ms (`GUARDIAN_WAIT_MS`), at most twice, never past the run
  deadline. Left empty the judge is off and a timed-out call goes straight to the task's bounded
  retry. The configuration surface is sixteen keys from this section on.
  / 新配置键，单条路由（`{provider?, model?}`，不是链）交给常驻监护：子调用超过任务超时后先问判官，
  判 `wait` 就把这次调用延长 300000 毫秒（`GUARDIAN_WAIT_MS`），最多两次，且不越过运行死线。留空
  即不判停，超时直接进任务的有界重试。从本节起配置面是十六个键。

- **Reopening a run inherits what the last round verified / 重开一轮继承上轮已验证的产出** —
  A steering round no longer redoes finished work: it reads the previous round's report back out of
  the transcript and carries a bounded inheritance digest (8000 characters, verified rows first,
  details dropped before the list) into the new plan. A task the last round verified is `retain`ed,
  a task it failed or left `blocked` is `redriven`; cancelling a run keeps `blocked` rows as
  `blocked` instead of rewriting them as failures. Inheritance is a prompt-level constraint — a
  planner that ignores it and redoes retained work is a planner defect, not a silent merge.
  / 转向重开不再重做已验证的工作：新一轮从对话记录里读回上一轮的报告，带一份有界的继承摘要（8000
  字符，已验证清单优先、细节先砍）进新计划。上轮已验证的任务 `retain` 不重跑，上轮失败或 `blocked`
  的任务 `redrive` 重跑；取消整轮时 `blocked` 行保持 `blocked`，不改写成失败。继承是提示词级约束——
  planner 无视它重做了保留工作，那是 planner 缺陷，不会静默合并。

### Changed / 变更

- **Display wording: review, deadline in minutes, task titles in full / 显示层：复核改名、分钟制死线、标题全留** —
  `supervisor` renders as `复核` / `Reviewer` everywhere a reader sees it (internal keys unchanged);
  the run deadline is edited in minutes and stored in milliseconds (`0` = unlimited, default 60 min);
  a plan-task group header shows the whole title (no truncation; the run title keeps its bound) and a
  worker prompt opens with `角色 · 任务标题`; the relay ships the human block by default and only
  attaches the machine ledger when `showDiagnostics` is on, cutting at sentence boundaries.
  / `supervisor` 在读者可见处一律写作`复核` / `Reviewer`（内部键不动）；运行死线按分钟编辑、按毫秒
  存储（`0` = 不限时，默认 60 分钟）；计划任务组标题显示全名不再截断（运行标题仍有上限），子代理
  提示词首行统一 `角色 · 任务标题`；转交默认只给人话块，`showDiagnostics` 开才附机器台账，截断按
  句子边界不断词。


> Releases before 0.13.0 are kept here as an index: version, date, a one-line summary, and the GitHub Release link. The full text lives in that Release and in the local development archive.
> 0.13.0 之前的版本只保留索引：版本号、日期、一行摘要与 GitHub Release 链接；完整正文在该 Release 与本地开发归档里。

## [0.12.19] - 2026-11-21

- **The Progress tab is the mockup's two tracks: a fixed seven-stage spine and a vertical task band / 进度页改成效果图的双带：固定七段脊 + 竖向任务带** —

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.12.19

## [0.12.18] - 2026-11-21

- **The Progress tab no longer opens a detail card; member pills jump straight to the child session / 进度页不再弹详情卡，成员胶囊直达子会话** —

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.12.18

## [0.12.16] - 2026-11-21

- **The composer dock gains a workflow master switch next to auto-continue and self-iterate / 对话框底部在「自动接着跑」「自迭代」旁新增 workflow 总开关** —

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.12.16

## [0.12.15] - 2026-11-21

- **A bilingual delivery no longer loses the second language's verdict at the 4800-character cap / 双语交付在 4800 字符上限处不再丢掉第二种语言的结论** —

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.12.15

## [0.12.14] - 2026-11-20

- **`/compact` no longer fails on a session this plugin wrote a receipt into / 插件写过回执的会话里 `/compact` 不再报错** —

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.12.14

## [0.12.13] - 2026-11-20

- **A non-string `model`/`provider` is refused with its path and shape instead of a bare `TypeError` / 非字符串的 `model`/`provider` 会报出完整路径与类型，不再是裸 `TypeError`** —

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.12.13

## [0.12.12] - 2026-11-20

- **An over-budget human block keeps its verdict line instead of cutting it / 超长的中文结论不再把结论行截掉** —

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.12.12

## [0.12.11] - 2026-11-20

- **Release repair: two never-green narrow-fold assertions removed so CI is green again / 发版修复：删掉两个从没绿过的窄折行断言，CI 恢复绿色** —

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.12.11

## [0.12.10] - 2026-11-20

- **An unknown configuration key one level down is refused instead of dropped / 配置里深一层的未知键不再被静默丢弃** —

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.12.10

## [0.12.9] - 2026-11-20

- **A double-escaped folded base64 key is redacted instead of leaking verbatim / 双重转义的折行 base64 密钥不再原文落进报告** —

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.12.9

## [0.12.8] - 2026-11-20

- **A hand-folded base64 private key is redacted instead of being printed verbatim / 手工折行的 base64 私钥不再原样落进报告** —

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.12.8

## [0.12.7] - 2026-11-20

- **Deleted the unused panel projection module (`src/panel.ts`) / 删除了从未被生产调用的面板投影模块** —

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.12.7

## [0.12.6] - 2026-11-20

- **A base64-wrapped GnuPG private key is redacted instead of being printed verbatim / base64 包裹的 GnuPG 私钥不再原样落进报告** —

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.12.6

## [0.12.5] - 2026-11-20

- **A base64-wrapped private key is redacted instead of being printed verbatim / base64 包裹的私钥不再原样落进报告** —

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.12.5

## [0.12.4] - 2026-11-20

- **A cancelled turn no longer wears the packaging of a finished run / 被取消的轮次不再套着跑完的包装** —

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.12.4

## [0.12.3] - 2026-11-20

- **A checkpoint the writer accepted no longer reads back as `invalid` / 写得进去的检查点不再一读就报 `invalid`** —

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.12.3

## [0.12.2] - 2026-11-20

- **A direct `resolveConfig` call with a bad `workflowDefault` is refused instead of silently disabling the workflow / 直接调 `resolveConfig` 传错 `workflowDefault` 会被拒绝，不再静默关掉工作流** —

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.12.2

## [0.12.1] - 2026-11-20

- **The self-iteration heartbeat ships the repository's own round prompt as its default…

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.12.1

## [0.12.0] - 2026-11-20

- **A second composer-dock switch arms the self-iteration heartbeat, and its prompt template…

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.12.0

## [0.11.21] - 2026-11-19

- **The composer "auto-continue" switch is clickable again / 输入框旁的「自动接着跑」开关又能点了** —

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.11.21

## [0.11.20] - 2026-11-19

- **A long run's checkpoint records its own duration instead of dropping it…

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.11.20

## [0.11.19] - 2026-11-19

- **The machine ledger names the supervisor chain instead of silently dropping it…

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.11.19

## [0.11.18] - 2026-11-19

- **A broken supervisor route is refused at load, not after a task's work is paid for…

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.11.18

## [0.11.17] - 2026-11-19

- **Supervision is now resident and parallel, not just a serial stage…

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.11.17

## [0.11.16] - 2026-11-19

- **A delivered heartbeat is recognised inside DSH's own delivery framing / 投递到的心跳在 DSH 自己的投递包装里也能被认出来** — DSH wraps every scheduled prompt as `[SCHEDULE REMINDER] … reminder_prompt_json: "<the stored prompt>"`, so the `[dsh-workflow loop]` marker this plugin writes never leads the text the gate se…

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.11.16

## [0.11.15] - 2026-11-19

- **`v0.11.14` was tagged but never released; `0.11.15` is the release that actually…

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.11.15

## [0.11.14] - 2026-11-18

- **Repeat runs: a loop heartbeat the Host schedules, not a timer in the plugin…

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.11.14

## [0.11.13] - 2026-11-18

- **READMEs no longer quote a stale test count / README 不再引用过时的测试数** —

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.11.13

## [0.11.12] - 2026-11-18

- **Warn-path logs and forwarded history no longer risk leaking credentials…

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.11.12

## [0.11.11] - 2026-11-18

- **A parity guard for the two dictionaries in the browser bundle / 浏览器 bundle 里两本词典的键齐全性守卫** —

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.11.11

## [0.11.10] - 2026-11-18

- **`docs/ARCHITECTURE.md` states version statuses as `since X.Y.Z` instead of "in this release" / `docs/ARCHITECTURE.md` 的版本状态改为 `since X.Y.Z`，不再写「in this release」** —

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.11.10

## [0.11.9] - 2026-11-18

- **Progress tab: `执行` and `检查` are no longer reported as "not reported" / 进度页不再把「执行」「检查」显示成「事件中没有报告」** —

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.11.9

## [0.11.8] - 2026-11-18

- **DSH `0.2.2-rc.3` is now verified for install, activation and settings projection / DSH `0.2.2-rc.3` 的安装、激活与设置面已有实测** —

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.11.8

## [0.11.7] - 2026-11-18

- **The tag inventory is now audited, and the one non-release tag is named / 标签清单已对账，唯一的非发布标签已写明** —

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.11.7

## [0.11.6] - 2026-11-18

- **The local-testing guide named tarballs this release never produced / 本地测试指南指向本版本从未产出的压缩包** —

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.11.6

## [0.11.5] - 2026-11-18

- **Redaction missed four credential shapes and rewrote non-secret code / 脱敏漏掉四类凭据形状，还会改写非敏感代码** —

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.11.5

## [0.11.4] - 2026-11-18

- **Settings-page scalar count said seven, the code enforces eight / 设置页标量数写成七个，代码实际是八个** —

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.11.4

## [0.11.3] - 2026-11-18

- **Two configuration keys the loader rejects were missing from the READMEs' list of…

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.11.3

## [0.11.2] - 2026-11-18

- **The v0.9.0 release notes were filed under v0.9.1, so v0.9.0 had no changelog entry…

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.11.2

## [0.11.1] - 2026-11-18

- **The READMEs no longer advertise a release from three versions ago /…

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.11.1

## [0.11.0] - 2026-11-18

- **The run deadline is a setting now: `timeoutMs` / 运行死线变成配置项：`timeoutMs`** —

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.11.0

## [0.10.2] - 2026-11-17

- **Settings page no longer crashes on dirty stored data / 设置页不再被脏存量整页崩掉** —

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.10.2

## [0.10.1] - 2026-11-17

- **Settings page: save-blocking bugs fixed, professional rewrite / 设置页：修好存不上，又重画了一遍** —

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.10.1

## [0.10.0] - 2026-11-17

- **Fifth role `supervisor`: one supervision call per task attempt / 第五角色`监督`：每任务每尝试一次监督调用** —

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.10.0

## [0.9.4] - 2026-11-16

- **A missing structured result gets one same-attempt resubmit before any retry…

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.9.4

## [0.9.3] - 2026-11-16

- **The Progress tab is now a seven-segment spine with one expanding branch…

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.9.3

## [0.9.2] - 2026-11-15

- **The answer you read opens with the plain-language block, and the machine ledger is no longer part of it…

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.9.2

## [0.9.1] - 2026-11-15

- **Stored `maxConcurrency` / `maxRetries` over the hard maximum no longer disables the whole plugin…

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.9.1

## [0.9.0] - 2026-11-15

- **A third tab shows what the workflow is doing, folded from the events it records…

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.9.0

## [0.8.0] - 2026-11-13

- **The human conclusion now has its own delivery layer — the reader contract is unchanged…

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.8.0

## [0.7.0] - 2026-11-08

- **`/workflow on` speaks plainly, and the ledger is opt-in / `/workflow on` 也说人话，机器台账改为按需显示** —

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.7.0

## [0.6.0] - 2026-11-07

- **Empty-cap heads-up and single-run scope docs for route caps / 空 Cap 提醒与单 run 作用域说明** —

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.6.0

## [0.5.1] - 2026-11-07

- **The quick worker now gets the context it was already being classified against /…

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.5.1

## [0.5.0] - 2026-11-06

- **Look it up before asking / 先回捞，后提问** —

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.5.0

## [0.4.0] - 2026-11-06

- **History-aware follow-up triage / 追问可接上文，不再掉进寒暄** —

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.4.0

## [0.3.0] - 2026-11-03

- **Synthesis/synthesizer mismatch warns and repairs instead of deactivating / 合成配置不一致改为告警并修复，不再直接停用** —

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.3.0

## [0.2.7] - 2026-11-03

- **Per-route concurrency cap with overflow to the next route / 每条路由的并发上限，打满就溢出到下一条** —

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.2.7

## [0.2.6] - 2026-11-02

- **Settings page visual polish, three live-screenshot passes / 设置页三轮视觉打磨，均有真机截图** —

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.2.6

## [0.2.5] - 2026-11-01

The novice settings page: the Settings → Plugins → `DSH Workflow` page now speaks one language at a time — exactly the language DSH is set to — with plain words instead of field keys and jargon.

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.2.5

## [0.2.4] - 2026-11-01

The opt-in release: the workflow no longer hijacks every message — a session is plain chat until you turn the workflow on with `/workflow`.

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.2.4

## [0.2.3] - 2026-10-28

The front desk release: every user message now passes a front desk that states its tier in public.

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.2.3

## [0.2.2] - 2026-10-28

Incremental release on top of the published `0.2.1`: the deadline became a real bound, model routing became visible in every report, and a verified task stopped being failed for the verifier's prose.

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.2.2

## [0.2.1] - 2026-10-27

Incremental release on top of the published `0.2.0`: everything below is **new since** that tag — nothing in this section restates a change that `0.2.0` already shipped.

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.2.1

## [0.2.0] - 2026-10-26

- **Mandatory entry (the gate).** The plugin now claims every user message…

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.2.0

## [0.1.0] - 2026-10-25

- Initial version of DSH Workflow for DSH, an external DSH bundle exposing the `dsh_workflow` tool.

Full release notes: https://github.com/free6589/dsh-workflow/releases/tag/v0.1.0
