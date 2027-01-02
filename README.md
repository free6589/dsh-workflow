# DSH Workflow

<p align="center"><img src="docs/images/banner.svg" alt="DSH Workflow" width="100%"></p>
<p align="center"><strong>A multi-step workflow plugin for DeepSeek Harness (DSH).</strong><br>Turn a complex goal into planned tasks, checked work, and an honest final report.</p>
<p align="center"><a href="README.zh-CN.md">简体中文</a> · <a href="https://github.com/free6589/dsh-workflow/releases/latest">Releases</a> · <a href="docs/LOCAL-TESTING.md">Install and troubleshooting</a></p>
<p align="center"><a href="https://github.com/free6589/dsh-workflow/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/free6589/dsh-workflow/actions/workflows/ci.yml/badge.svg?branch=main"></a> <img alt="Node.js 24.22.3+" src="https://img.shields.io/badge/Node.js-24.22.3%2B-339933?logo=node.js&logoColor=white"> <img alt="DSH 0.4.0-rc.1" src="https://img.shields.io/badge/DSH-0.4.0--rc.1-536DFE"> <a href="https://github.com/free6589/dsh-workflow/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/free6589/dsh-workflow"></a> <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/License-MIT-blue.svg"></a></p>

## What is it?

**DSH Workflow adds a multi-step work tool to DSH.** Give the model a complex goal. When it decides orchestration is useful, it calls `dsh_workflow` to split the goal into tasks, run them, check their results, and return a report.

DSH provides the agent runtime, tools, and subagent services. The plugin ships its own in-process workflow engine: it runs a generated JavaScript orchestration script and starts each child agent through DSH's subagent activation API. On top of that it adds task planning, dependency waves, stage-by-stage checks, bounded retries, and structured reporting. You do not write workflow scripts, and the plugin does not replace DSH.

**Ordinary messages are not intercepted or rewritten.** Your message reaches the model as written. The model decides whether to call `dsh_workflow`, so simple questions do not need a workflow.

## What it can do

<p align="center"><img src="docs/images/features-overview.svg" alt="Core features" width="100%"></p>

| Capability | In plain language |
|---|---|
| Split goals into tasks | Turn a large request into smaller tasks with acceptance criteria. |
| Respect dependencies | Later tasks wait until their upstream work is verified. |
| Run in parallel | Independent tasks in one wave can run together. |
| Check in stages | All workers finish before verification; all verifiers finish before optional review. |
| Verify with evidence | An independent verifier checks task criteria and records evidence. |
| Retry with a limit | Failed tasks can be retried, but never endlessly. |
| Report honestly | The result is `completed`, `partial`, or `failed` with evidence and unfinished work. |

## How it works

<p align="center"><img src="docs/images/workflow-overview.svg" alt="Task waves and stage barriers" width="100%"></p>

A plan can contain multiple dependency waves. A later task starts only after its upstream tasks pass verification. If an upstream task does not pass, dependent work is marked blocked instead of being run against missing results.

Each wave has three stage barriers:

1. **Execute:** all worker tasks in the wave settle.
2. **Verify:** independent verifiers check each task against its acceptance criteria and evidence.
3. **Review:** configured supervisors inspect the results. A supervisor may fail an attempt, but cannot turn a failed verification into a pass.

The next wave starts only after the current wave settles. Failed tasks may enter another bounded attempt round. New instructions received during a run can be considered at a wave boundary; settled work is preserved.

The worker pool has default concurrency 10 and is configurable up to 100. Tasks that declare overlapping write paths are serialized during execution. This is a scheduling safeguard, not filesystem isolation: all child agents share the DSH session working directory.

## Historical screenshot archive

The real DSH screenshots captured on 2026-11-26 are retained under docs/images/archive/. They show the previous tool name and are not current DSH Workflow UI examples. New screenshots will be added only after a real run on the renamed build has been captured.

## Install

**Requirements:** Node.js `^24.22.3` or `>=26.13.1`; DSH `^0.4.0-rc.1`; and a profile with the `subagents` service and a subagent provider (`spawn` is the default; the standard base and headless bundles include both).

Check versions:

~~~sh
node --version
dsh --version
~~~

Create a dedicated profile if needed:

~~~sh
dsh --profile dsh-workflow-dev --from-default-profile headless --dump-config
~~~

Install the plugin — `main` follows the moving tip, the tag pins the current release:

~~~sh
# moving tip
dsh plugin --profile dsh-workflow-dev add github:free6589/dsh-workflow#main
# pinned to the current release
dsh plugin --profile dsh-workflow-dev add github:free6589/dsh-workflow#v2.0.1
~~~

Start or restart the profile:

~~~sh
dsh --profile dsh-workflow-dev
~~~

Do not recreate the profile after installing the plugin; doing so can replace its configuration and remove the plugin row.

Confirm the bundle row:

~~~sh
dsh --profile dsh-workflow-dev --dump-config | grep -A4 'dsh-workflow'
~~~

Look for `id: dsh-workflow` and `name: DSH Workflow`. The profile must compose the `subagents` service, and `dsh_workflow` must appear in the live model tool list.

### DSH Web users

No extra Web profile setup is needed. Earlier DSH versions shipped a disabled `workflow-ptc` provider row that had to be enabled for a workflow engine to exist; DSH 0.4 removed that provider, and this plugin no longer depends on it. If you enabled such a row before, remove it from `<profile>/cordis.patch.yml`. See [Local testing](docs/LOCAL-TESTING.md) for detailed activation checks.

## First task

Once DSH is running, try this:

> Inspect this repository. Find three independent issues, explain why each matters, verify every finding against the current files, and report the evidence and anything you could not confirm. Do not modify files.

The model decides whether to use `dsh_workflow`. You do not need to write a workflow file or run a special command.

## Optional commands

Block intake is separate from the main `dsh_workflow` tool:

| Command | What it does |
|---|---|
| `/workflow on` | Allow optional block-intake tools to accept work in this session. |
| `/workflow off` | Turn off block intake for this session. |
| `/workflow status` | Show the last run's status, stop reason, Guardian findings, recovery-point information, and unfinished tasks. |

You do **not** need `/workflow on` to use the main workflow tool.

### Related tools

Three read-mostly tools sit beside the main one. Each is registered only when its own
name fits the host's tool-name limit, and none of them changes a run's verdict:

| Tool | What it does |
|---|---|
| `<toolName>_status` | Read one background run: status, report, tasks. Optional `wait_ms` blocks for a bounded time instead of polling. |
| `<toolName>_overview` | One read-only view of what is running and what is waiting: this plugin's runs and the task board's cards, counted separately and never summed. Starts nothing, changes nothing. |
| `<toolName>_export_cards` | Put a settled run's unfinished work on the task board as cards — blocked tasks first, then failed ones. Re-exporting the same run lands on the board's own de-duplication instead of making a second card. |
| `<toolName>_run_cards` | The inverse: take `todo` cards off the board and run them as one verified workflow. A card whose acceptance criteria cannot be read is left on the board with the reason; nothing is invented for it. |

`<toolName>` is the configured `toolName`, `dsh_workflow` unless you changed it. Two narrower
surfaces exist for the same reason: `_run_cards` refuses more cards than the configured
`maxTasks`, and `_export_cards` stops at eight cards unless the caller asks for up to sixteen.

## Architecture

<p align="center"><img src="docs/images/architecture-overview.svg" alt="DSH Workflow architecture" width="100%"></p>

The plugin registers its tool with DSH, runs a generated JavaScript orchestration script in its own in-process engine, and starts child agents through DSH's subagent activation API. When a script asks a child for structured output, the JSON Schema travels in the child's prompt and the child answers with JSON text; the engine parses and validates that text and treats an invalid answer as a failed attempt. Before returning the result, the plugin validates the report structure and redacts sensitive-looking values.

## Basic configuration

Most users can start with defaults. To set a few basic limits in `cordis.patch.yml`:

```yaml
- id: dsh-workflow
  config:
    maxConcurrency: 10
    maxTasks: 10
    timeoutMs: 0
```

`timeoutMs: 0` means the whole run has no run-level deadline. A positive value sets the deadline in milliseconds.

<details>
<summary><strong>Advanced configuration reference — all twenty-four accepted keys</strong></summary>

Configuration belongs under the `dsh-workflow` bundle row. The schema accepts exactly twenty-four keys. Unknown keys or misspellings are rejected with a suggestion. Older keys no longer used by the plugin are ignored and named in the load log and settings page.

| Key | Default | Limit | Meaning |
|---|---|---|---|
| `toolName` | See defaults below | Current schema | Accepted plugin setting. |
| `workflowDefault` | `off` | `on` / `off` | Default workflow mode before `/workflow`. |
| `taskTitleLanguage` | `follow` | `follow` / `input` / `zh` / `en` | Language for planner-generated task titles only. |
| `roles` | See defaults below | Current schema | Accepted plugin setting. |
| `guardianModel` | See defaults below | Current schema | Accepted plugin setting. |
| `synthesis` | See defaults below | Current schema | Accepted plugin setting. |
| `maxConcurrency` | See defaults below | Current schema | Accepted plugin setting. |
| `maxTasks` | See defaults below | Current schema | Accepted plugin setting. |
| `timeoutMs` | `0` (unlimited) | non-negative integer | Run deadline in milliseconds. |
| `childTimeoutMs` | See defaults below | Current schema | Accepted plugin setting. |
| `replan` | See defaults below | Current schema | Accepted plugin setting. |
| `warnOnCrossRunWriteOverlap` | `false` | `true` / `false` | Warn when a run's declared write paths overlap a run still in progress; nothing is blocked or queued. |
| `switchOnRateLimit` | See defaults below | Current schema | Accepted plugin setting. |
| `verificationLevel` | `evidence` | `evidence` / `structural` | How strictly a criterion needs evidence; `structural` lets one distinct passing command the verifier ran stand in for a narrative it could not inspect. Neither value turns verification off. |
| `loopEnabled` | See defaults below | Current schema | Accepted plugin setting. |
| `loopMaxRounds` | See defaults below | Current schema | Accepted plugin setting. |
| `loopFailStreak` | See defaults below | Current schema | Accepted plugin setting. |
| `loopIntervalMin` | See defaults below | Current schema | Accepted plugin setting. |
| `iterateIntervalMin` | See defaults below | Current schema | Accepted plugin setting. |
| `iterateTemplate` | See defaults below | Current schema | Accepted plugin setting. |
| `blockIntake` | See defaults below | Current schema | Accepted plugin setting. |
| `forceTeamRouting` | See defaults below | Current schema | Accepted plugin setting. |
| `scheduleVerifiedWork` | `false` | `true` / `false` | On a scheduler-triggered turn, append one fixed instruction telling it to run its work through the verified workflow and answer with that run's per-criterion evidence. Nothing enforces it: a model that ignores it answers as chat. |
| `configVersion` | See defaults below | Current schema | Accepted plugin setting. |

Defaults: `toolName` = `dsh_workflow`; `workflowDefault` = `off`; `taskTitleLanguage` = `follow`; `roles` = empty chains; `guardianModel` = empty; `synthesis` = `layered`; `maxConcurrency` = 10 (hard maximum 100); `maxTasks` = 10 (hard maximum 100); `timeoutMs` = 0 (unlimited); `childTimeoutMs` = 7200000 (120 min); `replan` = true; `warnOnCrossRunWriteOverlap` = false; `switchOnRateLimit` = true; `verificationLevel` = evidence; `loopEnabled` = false; `loopMaxRounds` = 10; `loopFailStreak` = 3; `loopIntervalMin` = 0; `iterateIntervalMin` = 0; `iterateTemplate` = built-in template; `blockIntake` = true; `forceTeamRouting` = true; `scheduleVerifiedWork` = false; `configVersion` = 2.

A role route uses `{ provider, model }` and may set `maxInFlight` (1–64). Each role can have an ordered fallback chain of up to 50 routes.

### Fixed limits (not configuration keys)

| Limit | Default | Hard maximum |
|---|---:|---:|
| Worker concurrency | 10 | 100 |
| Retries per task | 1 | 3 |
| Tasks per run | 10 | 100 |
| Active runs per session | 2 | 2 |
| Active runs per process | 8 | 8 |
| Routes per role chain | 0 (inherit) | 50 |
| Report ledger entries | 256 | 256 |

Other fixed values include `maxRetries=1`, `maxActiveRuns=2` per session, `maxActiveRunsTotal=8` per process, `historyTurns=20`, `historyChars=20000`, and `recordLimit=256`. These are not user-editable settings.

### Older configuration keys

A patch may still contain these old keys. They are ignored; the load log and settings page identify them so you can remove stale lines:

`enforceGate`, `gateRequired`, `gateScope`, `gatePreset`, `answerStrategy`, `triageAsk`, `triageModel`, `triageClassifier`, `triageFollowupAsFast`, `instantReceipt`, `humanSummary`, `showDiagnostics`, `historyTurns`, `historyChars`, `maxQueuedMessages`, `maxRetries`, `maxActiveRuns`, `maxActiveRunsTotal`, `subagentProvider`, `switchOn`, `recordRuns`, `recordLimit`, `showProgress`, `mode`, `grokDefault`, `legacyGate`

</details>

## Troubleshooting

| Problem | What to check |
|---|---|
| `dsh_workflow` does not appear | Restart the correct profile; confirm the bundle row and that DSH composes the `subagents` service with a registered provider. |
| A run fails to start a child | Confirm the profile registers a subagent provider such as `spawn` (`@deepseek-ai/dsh-subagent-spawn-in-process`); the error names `no subagent provider registered`. |
| Model or route call fails | Confirm provider and model IDs exist in this DSH runtime; inspect the report's failure category and route trail. |
| A task fails verification | Read the failed criteria and evidence. Unverified work is reported as `partial` or `failed`. |
| A run appears stuck | Check `timeoutMs` and `childTimeoutMs`. Guardian may queue one recovery hint without interrupting its active turn or cancelling the workflow. |
| Two tasks edit the same files | Declare `writesPaths` so overlapping paths serialize, or set `maxConcurrency: 1` for write-heavy work. This is not a sandbox. |
| A config value is rejected | Check spelling and nesting. Unknown keys are rejected; old keys listed above are ignored and reported. |

## Project structure

| Path | Purpose |
|---|---|
| `src/index.ts` | Plugin entry point and service registration. |
| `src/workflow-engine.ts` | In-process workflow engine: runs the orchestration script in a `node:vm` context and starts child agents through DSH subagents. |
| `src/team-engine.ts` | Binds the engine to DSH subagents; falls back to a host-supplied `workflowEngine` service when one exists. |
| `src/script-parts/` | Planning, waves, routing, prompts, and synthesis. |
| `src/run.ts` | Run lifecycle, reporting, and cleanup. |
| `src/report.ts` | Report validation and final status. |
| `src/guardian.ts` | Non-destructive child-liveness monitoring. |
| `src/block/` | Optional block-intake tools and approval flow. |
| `src/client/` | DSH Web progress panel and settings UI. |
| `test/` | Unit, contract, regression, and integration tests. |
| `docs/` | Architecture, installation, acceptance, and release documents. |

`.rsi/` (local iteration records) and `docs/knowledge/` (local design and evidence notes) are
development memory kept outside Git tracking: they stay on the machine and are not needed to
clone, install, build, or test this repository.

## Further reading

- [Install and live-profile checks](docs/LOCAL-TESTING.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Acceptance checklist](docs/ACCEPTANCE.md)
- [Compared with the built-in team surface](docs/COMPARISON-AGENT-TEAMS.md)
- [Release notes](CHANGELOG.md)
- [Issue tracker](https://github.com/free6589/dsh-workflow/issues)

<details>
<summary><strong>Version history and published tags</strong></summary>

The package manifest for the latest DSH Workflow release declares `2.0.1`, and the `v1.2.4` GitHub Release shows real standalone subagent task titles on the progress page's duty roster. The existing [`v0.13.73` release](https://github.com/free6589/dsh-workflow/releases/tag/v0.13.73) predates this rename and its uploaded asset is `dsh-grok-workflow-0.13.73.tgz`. Do not use that tag to install DSH Workflow. To follow the moving tip, install from `main` with `dsh plugin --profile dsh-workflow-dev add github:free6589/dsh-workflow#main`; to pin a released version, use the `v2.0.1` tag.

Historical releases (published under the former package name): `v0.1.0`, `v0.2.0`, `v0.2.1`, `v0.2.2`, `v0.2.3`, `v0.2.4`, `v0.2.5`, `v0.2.6`, `v0.2.7`, `v0.3.0`, `v0.4.0`, `v0.5.0`, `v0.5.1`, `v0.6.0`, `v0.7.0`, `v0.8.0`, `v0.9.0`, `v0.9.1`, `v0.9.2`, `v0.9.3`, `v0.9.4`, `v0.10.0`, `v0.10.1`, `v0.10.2`, `v0.11.0`, `v0.11.1`, `v0.11.2`, `v0.11.3`, `v0.11.4`, `v0.11.5`, `v0.11.6`, `v0.11.7`, `v0.11.8`, `v0.11.9`, `v0.11.10`, `v0.11.11`, `v0.11.12`, `v0.11.13`, `v0.11.14`, `v0.11.15`, `v0.11.16`, `v0.11.17`, `v0.11.18`, `v0.11.19`, `v0.11.20`, `v0.11.21`, `v0.12.0`, `v0.12.1`, `v0.12.2`, `v0.12.3`, `v0.12.4`, `v0.12.5`, `v0.12.6`, `v0.12.7`, `v0.12.8`, `v0.12.9`, `v0.12.10`, `v0.12.11`, `v0.12.12`, `v0.12.13`, `v0.12.14`, `v0.12.15`, `v0.12.16`, `v0.12.18`, `v0.12.19`, `v0.13.0`, `v0.13.1`, `v0.13.2`, `v0.13.3`, `v0.13.4`, `v0.13.5`, `v0.13.6`, `v0.13.7`, `v0.13.8`, `v0.13.9`, `v0.13.10`, `v0.13.11`, `v0.13.12`, `v0.13.13`, `v0.13.14`, `v0.13.15`, `v0.13.16`, `v0.13.17`, `v0.13.18`, `v0.13.19`, `v0.13.20`, `v0.13.21`, `v0.13.22`, `v0.13.23`, `v0.13.24`, `v0.13.25`, `v0.13.26`, `v0.13.28`, `v0.13.29`, `v0.13.30`, `v0.13.31`, `v0.13.32`, `v0.13.33`, `v0.13.34`, `v0.13.35`, `v0.13.36`, `v0.13.37`, `v0.13.38`, `v0.13.39`, `v0.13.40`, `v0.13.41`, `v0.13.42`, `v0.13.43`, `v0.13.44`, `v0.13.45`, `v0.13.46`, `v0.13.47`, `v0.13.48`, `v0.13.49`, `v0.13.50`, `v0.13.51`, `v0.13.52`, `v0.13.53`, `v0.13.54`, `v0.13.55`, `v0.13.56`, `v0.13.57`, `v0.13.58`, `v0.13.59`, `v0.13.60`, `v0.13.61`, `v0.13.63`, `v0.13.68`, `v0.13.69`, `v0.13.70`, `v0.13.72` and `v0.13.73`.

The unpinned command follows `main`. `v0.2.0-rc.1` is not a release: it predates the release workflow and its package metadata still declares `0.1.0`. `v0.13.27` was not published because its test gate failed; `v0.13.28` carries the same change. `v0.11.14` was not published because its packaged `lib/` did not match `src/`; use `v0.11.15` if you need that point in history.

</details>

## Security and compatibility

- The package declares `engines.dsh: "^0.4.0-rc.1"` and `engines.node: "^24.22.3 || >=26.13.1"`.
- The plugin reuses DSH's tool policy and subagent runtime. Its orchestration scripts run in the plugin's own in-process `node:vm` context, not in a DSH sandbox. It does not bypass DSH approvals or grant new permissions.
- Child agents inherit the parent session's tools and permissions. Verification is an independent check, not a formal proof or a hard read-only sandbox.
- Credential redaction is best-effort. Do not put secrets in task prompts, objectives, or logs.
- MIT License: [LICENSE](LICENSE).

Credential redaction covers PRIVATE KEY and PGP blocks, JWTs, Bearer and Basic authorization, Cookie and Set-Cookie headers, AWS X-Amz-Signature, Google X-Goog-Signature, URL userinfo, and base64-encoded key material. Redaction is best-effort, not a guarantee that every secret format is detected.
