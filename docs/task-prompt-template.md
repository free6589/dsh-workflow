# Task prompt template — what a pasted team task must look like

Status: **since `[Unreleased]`**. Measured on DSH `0.2.1-rc.2` (the installed
runtime this repository is developed against).

This is the default template for a task a reader pastes into a session that runs
`dsh-workflow`. It is the intake contract: `src/intake.ts` supplies the refusal
texts and the predicate that picks between them, and `test/intake.spec.ts`
assembles this template and checks it against those rules. Of the rules below,
only the command-layer refusal is code that reaches a reader today.

## Why this file exists

A stored team task prompt was pasted into a fresh session and the session did
nothing. The prompt was **not** too long: it was 2 041 characters (3 697 bytes)
in one session and 2 032 characters (3 688 bytes) in another, against a
**32000**-character objective budget. Nothing was truncated and nothing was
cut.

The prompt's first line began with `/workflow`:

```text
/workflow 团队任务：实现「自我迭代」功能（…）
```

The host parses the first line of a message as a slash command and hands
everything after the command name to the handler as its argument
(`@deepseek-ai/dsh-commands` `parseCommand`, regex
`/^\/([a-z][a-z0-9_-]*)(?=$|[\t\n\r ])/u`). `/workflow` accepts only `on`, `off` and
the empty argument, so a whole prompt that follows it settles as a one-line
usage error and is never sent as a message: the transcript records
`command/done` with `kind: "error"` and no `user/message`, no `agent/pre-step`
and no workflow run. That is the stall.

Two consequences; only the first is enforced in code now:

- a non-toggle argument is refused **explicitly** — the argument that is a
  prompt gets the measured, bilingual refusal from `src/intake.ts`, naming the
  characters that were discarded (`src/command.ts`);
- the second is not enforced anywhere: nothing in this plugin refuses or
  shortens a long message on its way to the model. The 32,000-character budget
  (`TASK_LIMITS.objectiveChars`, `src/index.ts`) applies only where work is
  actually commissioned, so if your prompt runs longer than that, split it
  yourself before sending — a `dsh_workflow` call carrying more than 32,000
  characters is rejected with `objective must be at most 32000 characters`.

## Template

Use exactly this shape. Start with the task line, never with a slash command.

```task-prompt
# 团队任务：<一句话写清要做什么>

【背景】
仓库 <path>，分支 <branch>，当前 <version>。
<为什么做这件事，一两句，够派工即可。>

【要求】
1. <可验收的交付物一>
2. <可验收的交付物二>
3. 每处改动有改前失败、改后通过的测试；npm run ci 通过。

【边界】
<不许动的路径、不许改的开关、必须保留的行为。>

【收工】
工作树干净，CHANGELOG 记下改动，下一轮接手者能从证据接着干。
```

The headings `【…】` are the assembly sections: `assembleTaskPrompt` renders one
prompt from `heading` + `body` pairs and measures it against the budget, so the
test can prove the template itself fits.

## Rules the code enforces

1. **No leading slash command.** If the session needs the workflow switched on,
   send `/workflow on` as its own message, wait for the toggle to settle, and send
   the task prompt as the next message. Never put the two in one line: the
   whole line is parsed as a command and the prompt is discarded.
2. **Budget: 32000 characters.** `TASK_LIMITS.objectiveChars`
   (`src/input.ts`) is the largest objective the workflow can be handed, and the
   intake limit is that same number — one limit, one meaning. A message over it
   is neither refused nor truncated: it reaches the model unchanged. The error
   comes later, where work is actually commissioned — a `dsh_workflow` call over
   the budget is rejected with `objective must be at most 32000 characters`.
3. **Nothing is silently shortened.** Oversize and malformed prompts are
   never truncated into a run: a malformed prompt is refused, and a refusal keeps
   the message routable so the corrected message can still be sent; an oversize
   prompt arrives whole, and rule 2 says where the bound does bite.
4. **Malformed prompts** — a prompt the commands layer swallowed (this file's
   stall) — answer with an explicit refusal text. That is the only intake refusal
   a reader can reach today: an empty message and an oversize one get no refusal
   text from this plugin. Silence is treated as a defect: an empty turn is what
   made the original report impossible to diagnose.

## Evidence

- Session `session-042dfe19`: `command/run` name `workflow`, `args` 2 041
  characters (3 697 bytes), followed by `command/done` `kind: "error"`, text
  `Usage: /workflow [on|off]`; no `user/message`, no `agent/pre-step`, no run.
- Session `session-b7be2bd2`: the same shape twice (2 032 characters, 3 688
  bytes) at `command/done` seq 2945 and 2954, each after a `command/run` whose
  argument is the whole prompt.
- Limits cited: `src/input.ts` (`TASK_LIMITS.objectiveChars: 32_000`),
  `src/index.ts` (the tool description states 32000), `src/intake.ts`
  (`INTAKE_LIMITS.promptChars`).
