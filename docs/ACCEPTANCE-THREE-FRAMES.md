# 验收三格与收起的说明书（2026-11-29，`fix/w5-accept-redo`）

> 需求原文：`.rsi/evidence/pending-requirements-2026-11-29.md` §5、§6（本地开发归档，不随仓库分发）。
> 本文件只说两件事：进度页那段说明书怎么收起，验收卡上的三格怎么判、真机格为什么是硬闸。

## 1. §5 说明书默认收起藏问号

点开任一节点后，图下方原本常驻一段五句图例（亮线 / 暗线 / 小方块 / 三点 / 暗点）。它现在收进一个
`<details>`，默认合着，页面上只露一个圆形问号按钮；点开才展开那五句。

- 结构：`ProgressPanelLegend` 返回 `details.gw-progress-legend-box[data-gw-progress-legend-box]`，
  里面先是一个 `summary.gw-progress-legend-help[data-gw-progress-legend-help]`（字面 `?`，`aria-label` /
  `title` 取 `progress.panel.legend.help`），再是原来的 `ul.gw-progress-legend[data-gw-progress-legend]`。
- 默认态：`details` 不带 `open`，浏览器因此合着；五句正文仍在 DOM 里，读屏与展开都拿得到。
- 图例文案键改回 `rings` / `checks`：`legend.rings` 说的是任务卡那三步小方块（执行·检查·复核），
  `legend.checks` 说的是验收的三格（账面·真机·用户视角），`legend.pending` 仍是「暗点＝没跑到，不是没过」，
  新增 `legend.help`（中文「说明」/ English `Legend`）。
- 旧的 `progress.panel.legend.steps`、`progress.panel.steps` 两个「三步」旧拼法退场；`panel.rings` 重新承担那排小方块的名字。

## 2. §6 验收拆三格

验收卡（`accept`）不再挂五颗匿名灯，改挂三个带名字的格子，按阅读顺序：

| # | 格 | 键 | 判什么 | 怎么亮 |
|---|---|---|---|---|
| A1 | 账面验（齐不齐） | `ledger` | 检查腿、复核腿、以及运行自报的对账行，折在一起 | 任一行没落地→`doing`；有未补回失败→`failed`；全部落地无失败→`done` |
| A2 | 真机验（装机跑一遍） | `isolated` | 标签或相位里写「真机 / 隔离 / soak / isolated」的行 | 同上折叠规则 |
| A3 | 用户视角验（认不认得） | `human` | 标签或相位里写「人验 / 人工 / human」的行 | 同上折叠规则 |

- 三格共用 `panelCheckState` 的折叠：**只认运行自己写下的行**，没跑过的格子保持 `pending`（暗），页面不替谁打勾。
- 格子标题用 `progress.verify.ledger/isolated/human`（中文：账面验 / 真机验 / 用户视角验），
  行本身 `aria-hidden`，卡片的读屏标签仍是那一句短句。
- 每个点另带 `data-gw-progress-accept-grid=<ledger|isolated|human>`，读 DOM 的人能一眼看出是哪一格。

## 3. 真机不过不发版（硬闸）

`derivePanelGraph` 折完 `checks` 后单独看 `isolated` 那一格：**只要它是 `failed`，验收节点的状态强制
`failed`，不管运行自己的 `stopReason` 是不是 `completed`**。理由：真机装一遍、跑一遍，是发版不能跳的那一关；
账面再齐、用户视角再顺，真机没过就不交这一版。这条只在 `isolated === 'failed'` 时生效，其余情况验收仍按运行自己的结局。

## 4. 代码与测试落点

- 面板：`src/client/progress-tab.js` —— `PANEL_CHECK_KEYS = ['ledger','isolated','human']`、
  `panelChecks`（账面折三源）、`acceptState`（真机硬闸）、`ProgressPanelChecks`（加 `accept-grid` 钩子）、
  `ProgressPanelLegend`（折进 `details`）与对应 CSS。
- 文案：`src/client/i18n.js`（中英两表同步改；`verify.machine/model` 与两个旧 `steps` 键删除）。
- 断言：`test/i18n-parity.spec.ts`（契约钉）、`test/progress-panel.spec.ts`（三格、折起、真机硬闸）、
  `test/progress-panel-model.spec.ts`（账面折三源、三格状态）、`test/progress-connector.spec.ts`（三格计数）、
  `test/client.spec.ts`（键集合）。
- 产物：`lib/client.js`（`npm run build` 从 `src/client/index.js` 逐字节照抄）与 `src/client/index.js`（手写源；九个 fragments 拼起来必须与它一字不差，不等时装配脚本拒绝写并以非零码退出，`node scripts/assemble-client.mjs --write` 才是生成）逐字节一致。
