# Acceptance Criteria

Legend: PASS = actually executed and observed; FAIL = executed and failed;
`NOT_RUN` = not executed; `BLOCKED` = cannot execute in current environment.
`PASS (opt-in)` = executed and observed, but only with an explicit profile
setting; it is not the default behaviour.

## Functional acceptance

| # | Criterion | Status | Evidence |
|---|---|---|---|
| F1 | Plugin registers through the real DSH plugin loading mechanism | PASS | `test/loader.spec.ts` uses real Cordis Loader + ToolRuntime; local profile and GitHub-installed profile both show the bundle row; 2 loader tests pass. |
| F2 | At least one end-to-end workflow runs successfully | PASS | Real DSH headless runs called `dsh_workflow`: caller plan completed 2/2 verified; planner-only plan completed 1/1 verified; `VALIDATION.md` 2026-10-25. |
| F3 | At least two independent subtasks run in parallel | PASS | Real DSH run executed two 4-second timing tasks with a measured 538 ms overlap; deterministic test also asserts peak concurrency. |
| F4 | Concurrency cap is effective | PASS | Five tasks with `maxConcurrency=2`; observed peak 2 in the real generated script. |
| F5 | Success, partial success, and failure are distinguished correctly | PASS | Deterministic tests cover completed, partial, and failed reports; a real DSH run returned `PARTIAL` (1/2 verified) and the assistant explicitly did not claim success. |
| F6 | Independent verification detects failure or evidence-free results | PASS | Evidence-free verifier pass is rejected; retry bound tested (`test/orchestrator.spec.ts`). |
| F7 | Retries never exceed the configured limit | PASS | `maxRetries=1` produces exactly 2 worker and verifier calls; hard cap tested in config tests. |
| F8 | Cancellation cleans up child tasks and resources | PASS | Plugin unload and max-active-run tests assert `cancel` and `dispose`; a real DSH deadline run returned `FAILED` with `Timeout` and left no child process. |
| F9 | Plugin unload releases listeners and registrations | PASS | Real Loader test disposes the plugin fiber and asserts the tool and prompt section disappear. |
| F10 | Ordinary DSH behavior is unaffected when the plugin is disabled | PASS | Real Loader test with `disabled: true` asserts no tool and no prompt section. |
| F11 | Credential redaction test passes | PASS | `test/redact.spec.ts`, 47 tests. |

## Test acceptance

| # | Test | Status | Evidence |
|---|---|---|---|
| T1 | Normal success path | PASS | `test/orchestrator.spec.ts` success test. |
| T2 | Subtask failure and partial success | PASS | `test/orchestrator.spec.ts` partial test. |
| T3 | Verification failure and bounded retry | PASS | Evidence-free and retry-success tests. |
| T4 | Concurrency limit | PASS | Five tasks with `maxConcurrency=2`; observed peak 2. |
| T5 | Cancellation and resource cleanup | PASS | Plugin lifecycle tests. |
| T6 | Invalid input and boundary conditions | PASS | `test/input.spec.ts`; exact-criterion, duplicate-criteria, objective, and aggregate-budget tests. |
| T7 | Credential redaction | PASS | `test/redact.spec.ts`. |
| T8 | Plugin registration and unload | PASS | `test/loader.spec.ts` real Loader composition. |
| T9 | Real DSH Loader + plugin composition integration | PASS | `test/loader.spec.ts`, 3 tests. |

## 0.2.0 feature acceptance (2026-10-26)

| # | Scenario | Status | Evidence |
|---|---|---|---|
| S1 | Mandatory entry (opt-in since 2026-11-25): greeting, simple question and follow-up all run the full workflow | SUPERSEDED (M3.3) | **Corrected 2026-11-25 (M3.3):** the old front desk was deleted, so an ordinary message now goes straight to the model — nothing claims it, refuses it or appends a notice to it. `test/block-flag-baseline.spec.ts` pins that pass-through as bytes for eight payload shapes (all `enter`, no appended message), and the M3.2 soak had already recorded 0 `source.kind=dsh-workflow` relay messages and the user's text verbatim (the archived validation log, 2026-11-25). The historical `test/gate.spec.ts` evidence went with the module. |
| S2 | Answer delivered in the same turn (in-turn strategy) | PASS | `test/delivery.spec.ts`, `test/delivery-human-block.spec.ts`, `test/final-answer-rewrite.spec.ts`. |
| S3 | Refusal and failure paths are explicit (no silent answer, no zero-output) | PASS | `test/failure-paths.spec.ts`, `test/delivery.spec.ts`; `scripts/e2e-headless-in-turn.sh`. The `E2E_EXPECT=refusal` variant covered the gate's over-long-message refusal, which M3.3 deleted: an over-long prompt is now delivered unchanged. |
| S4 | Per-role model selection reaches child activation | PASS | `test/routing.spec.ts`; `test/engine-contract.spec.ts`. |
| S5 | First successful route stops the chain; route failures switch in order | PASS | `test/routing.spec.ts`. |
| S6 | Content failures never switch models; chain exhaustion reports honestly | PASS | `test/routing.spec.ts`, `test/failure-paths.spec.ts`. |
| S7 | Reliability: cancel, timeout, concurrency cap, duplicate start, recursion, unload | PASS | `test/reliability.spec.ts` (19 cases). |
| S8 | Infrastructure failures still yield structured per-task reports | PASS | `test/failure-paths.spec.ts` (real PTC engine 429). |
| S9 | Real install, composition anti-bypass, settings surface identity | PASS | `test/loader.spec.ts`, `test/composition.spec.ts`, `scripts/smoke-settings-identity.mjs`. |

## Engineering quality

| # | Check | Status | Evidence |
|---|---|---|---|
| Q1 | Typecheck passes | PASS | `npm run typecheck`. |
| Q2 | Lint passes | PASS | `npm run lint`, 0 warnings/errors. |
| Q3 | Unit tests pass | PASS | `npm test` on `462851b0` (CI run `49301749184`): 2715 passed, 5 skipped. The tree held 160 spec files on `3eebee89`, and the row is restated per commit, because a bare number goes stale without saying so — adding one spec file moves it. |
| Q4 | Build passes | PASS | `npm run build`; package contents inspected. |
| Q5 | Applicable GitHub Actions checks pass | PASS | The run that verified a commit is named with that commit: `462851b0` → CI `49301749184` (Node 22, Node 24, Chromium visual acceptance). The rule is the one the release process follows — a green run only counts for the SHA it evaluated, so an older run id is never offered as evidence for a newer commit. |
| Q6 | README and test commands match implementation | PASS | README commands and documented defaults match source/tests. |
| Q7 | Every executed check has a real result | PASS | `VALIDATION.md` records commands and outputs. |
| Q8 | Un-executed checks marked NOT_RUN/BLOCKED | PASS | Clean-profile CI remains explicitly local-only; all executed checks have recorded results. |

## 验收流程：三格（2026-11-29）

验收拆成三格，逐格判，真机不过不发版。完整说明见
[`docs/ACCEPTANCE-THREE-FRAMES.md`](ACCEPTANCE-THREE-FRAMES.md)。

| # | 格 | 判什么 | 不过则 |
|---|---|---|---|
| A1 | 账面验（齐不齐） | 检查腿、复核腿与对账行折在一起；任务卡全绿、汇总已发布、无未收尾退回；证据=运行记录 + 全量单测 | 不发版 |
| A2 | 真机验（装机跑一遍） | fork 用户 profile 的只读拷贝 → 装新版 → 真跑一遍 → 删干净；线上不动不重启 | **不发版（硬闸）** |
| A3 | 用户视角验（认不认得） | 以用户身份走一遍目标页面，认得结果、无歧义 | 不发版 |
