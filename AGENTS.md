# AGENTS.md — DSH Workflow

This repository contains the source code for the `dsh-workflow` plugin for DeepSeek Harness (DSH).

The GitHub repository tracks only the files required to develop, build, test, distribute, and document the plugin:

- Source code
- Tests and test fixtures
- Build and release configuration
- Required generated build artifacts
- User and developer documentation

Local development memory, temporary files, and private runtime data must remain outside Git tracking.

---

## 1. Session Startup

Before making changes:

1. Read this file completely.
2. Read `README.md`.
3. Read the relevant technical documentation:
   - `docs/ARCHITECTURE.md`
   - `docs/ACCEPTANCE.md`
   - `docs/LOCAL-TESTING.md`
4. Run `git status --short --branch`.
5. Inspect recent commits, current branches, and the configured remote.
6. Check relevant GitHub Issues and Pull Requests.
7. Identify which parts of the system are affected by the task.
8. Determine the minimum appropriate verification level before executing expensive checks.

Do not assume that existing documentation is correct merely because it is written down.

When documentation, implementation, and observed test results disagree, report the discrepancy and use actual behavior as the basis for conclusions.

Do not make unrelated changes simply because an opportunity for cleanup is discovered.

## 2. Repository Boundaries and Local Development Memory

### 2.1 Local-only directories

The following directories are local development memory and must never be committed:

- `.rsi/` — iteration records, evidence, screenshots, and session logs.
- `docs/knowledge/` — design notes, decisions, and validation history.

Rules:

- Both directories must remain gitignored.
- Never use `git add -f` to force-add their contents.
- Never delete or overwrite their contents as part of an ordinary code change.
- Durable evidence belongs in `.rsi/evidence/` or `docs/knowledge/`.
- Temporary working files belong in `.tmp/`.
- Delete disposable `.tmp/` files before ending the session.

### 2.2 Test fixtures

Tests must never depend directly on `.rsi/` or `docs/knowledge/`.

A clean Git clone does not contain these local directories.

If a test needs specific data, copy the minimum necessary data into `test/fixtures/` and make the test independent of local development memory.

### 2.3 Git-tracked files

The remote repository must contain everything necessary to:

- Clone the project.
- Install dependencies.
- Build the plugin.
- Run the automated tests.
- Verify the package.
- Install and use the released plugin.

Do not commit local caches, runtime data, session dumps, private screenshots, temporary logs, or unrelated generated files.

## 3. Evidence and Status Reporting

All conclusions must be supported by observable evidence.

### 3.1 Evidence vocabulary

Use these labels in technical reports and GitHub comments:

- `CONFIRMED` — directly observed in source code, an executed command, a test, or an authoritative external result.
- `HYPOTHESIS` — plausible explanation that has not yet been verified.
- `NOT_RUN` — intentionally not executed.
- `BLOCKED` — could not proceed because of an external limitation, missing capability, or required decision.

Never describe an assumption, prediction, or planned action as a confirmed result.

A subagent's self-report is not independent verification. Inspect the actual files, command output, test results, or other evidence.

### 3.2 Verification reporting

Every reported test result must identify:

- The exact command or automated workflow.
- The environment in which it ran.
- The relevant commit SHA.
- The actual result.
- Any known limitation.

Use these verification labels:

- `LOCAL_CHECKED` — checks actually executed on the local machine.
- `REMOTE_CI_PENDING` — GitHub Actions has started but has not finished.
- `REMOTE_CI_PASSED` — all required remote CI jobs passed on the relevant commit.
- `REMOTE_CI_FAILED` — at least one required remote CI job failed.
- `NOT_RUN` — the check was intentionally skipped.
- `BLOCKED` — verification could not be completed.

Do not report `REMOTE_CI_PASSED` based solely on a successful push, an opened PR, or a subagent's statement.

A green badge or successful workflow must correspond to the actual commit being evaluated.

## 4. Verification Strategy — Cloud CI First

**GitHub Actions is the default environment for full automated verification.**

Protect the operator's local machine from unnecessary CPU, memory, and disk I/O consumption.

The local machine should primarily handle development work. GitHub Actions should handle the full CI workload whenever remote verification is available.

### 4.1 Mandatory local resource rules

By default, never execute these commands locally:

- `npm run ci`
- Full `npm test`
- Unrestricted `vitest run`
- Any equivalent command that executes the complete test suite.

Do not run the same full test suite locally and remotely without a documented reason.

Do not repeatedly execute expensive commands when existing evidence is sufficient.

Do not run large test suites merely to produce a reassuring completion message.

### 4.2 Allowed local checks

Local verification should be limited to checks that are useful for the current change.

Examples:

- Focused tests for the modified functionality.
- A specific Vitest test file.
- Lightweight static checks when necessary.
- Inspection of generated files and Git diffs.
- Targeted debugging of a confirmed failure.

Local build is permitted when source changes require regenerated, Git-tracked `lib/` artifacts.

In that situation:

1. Make the required source changes.
2. Run `npm run build` once.
3. Inspect the generated `lib/` changes.
4. Commit the source and corresponding generated artifacts together.
5. Let GitHub Actions perform full CI verification.

Do not run a local build unnecessarily for documentation-only changes.

### 4.3 Verification according to change scope

Choose verification based on what actually changed.

| Change type | Local verification | Remote verification |
|---|---|---|
| Documentation only | Inspect Markdown and links | CI when submitted through PR |
| Test-only changes | Run relevant focused tests | Full CI |
| Source code changes | Targeted checks and required build | Full CI |
| Build configuration | Relevant build checks when necessary | Full CI |
| Release configuration | Inspect workflow and package metadata | Release workflow |
| Runtime and workflow behavior | Targeted checks | Full CI plus required integration testing |
| Security-sensitive changes | Focused security checks | Full CI plus relevant security review |

Do not impose unnecessary integration testing on documentation changes or unrelated maintenance tasks.

### 4.4 GitHub Actions as the authoritative CI gate

Use the repository's actual workflow definitions as the source of truth:

- `.github/workflows/ci.yml`
- `.github/workflows/release.yml`

The CI workflow currently checks the project using:

 - Node.js 24
 - Node.js 26
- Dependency installation with `npm ci`
- TypeScript type checking
- Lint
- Build
- Generated `lib/` consistency
- Library verification
- Automated tests
- Package file-list verification with `npm pack --dry-run`

If the workflow changes, inspect its current contents rather than relying on an outdated list in this document.

The standard development workflow is:

1. Make code changes locally.
2. Execute only necessary lightweight or targeted checks.
3. Generate and commit `lib/` artifacts when required.
4. Commit changes on a feature branch.
5. Push the feature branch.
6. Open or update a Pull Request.
7. Wait for the corresponding GitHub Actions workflow.
8. Verify the latest PR revision and all required matrix jobs.
9. Inspect logs and diagnose any failures.
10. Fix confirmed failures and push a new revision.
11. Merge only after required CI checks have passed and the requested merge authorization is present.

Pushing an ordinary feature branch does not necessarily trigger the CI workflow. Open or update a Pull Request to trigger PR verification.

Do not assume that a workflow has started or completed without checking its actual status.

### 4.5 Remote CI failures and service outages

If GitHub Actions fails:

1. Inspect the failed job.
2. Read the actual failure logs.
3. Determine whether the issue is caused by code, tests, dependencies, infrastructure, or an external service.
4. Fix confirmed project problems.
5. Push a new revision.
6. Verify the new CI run.

If GitHub Actions is unavailable:

- Report `BLOCKED`.
- Explain what is unavailable.
- Preserve the current changes and evidence.
- Do not silently fall back to a resource-intensive local full CI run.
- Do not claim that verification passed.

Local full CI is permitted only when the operator explicitly requests it or when a documented technical requirement makes remote execution impossible and the operator has authorized that fallback.

### 4.6 Live DSH integration testing

Live DSH integration testing is separate from ordinary CI.

It is appropriate when changes affect behavior such as:

- Plugin registration and lifecycle.
- Workflow engine integration.
- Subagent execution.
- Runtime compatibility.
- Actual DSH profile behavior.
- Real workflow execution and reporting.

Do not run a live-model workflow for every documentation change, routine refactoring, or unrelated unit-test modification.

When an actual integration test is necessary:

1. Use a separate temporary `DSH_HOME`.
2. Use an isolated profile and a separate port.
3. Never modify the operator's live `~/.dsh`.
4. Never restart or disrupt the running production DSH instance.
5. Do not blindly copy credentials or secret-bearing configuration into the temporary environment.
6. Use secure credential injection where a live model is required.
7. Never print credentials or include them in test logs.
8. Remove the disposable test environment when verification is complete.

If secure integration credentials or a required external capability are unavailable, report `BLOCKED` rather than pretending the test passed.

## 5. Architecture Invariants

The following constraints must be preserved.

### 5.1 Plugin boundaries

- This project is an external DSH bundle.
- It must not fork or reimplement the DSH agent loop.
- It must not modify the DSH core repository.
- Use documented extension points only.
- Do not bypass DSH's permissions, approval mechanisms, sandbox, or runtime policies.

### 5.2 Execution architecture

 - The primary execution path is a workflow script executed through the plugin's in-process workflow engine (`src/workflow-engine.ts`); if the host injects an old-style `workflowEngine` service, that compatibility seam takes priority.
 - Child work must be created through the orchestration script's `agent()` hook via this engine, dispatching child agents through DSH 0.4 subagent activation (`ctx.subagents.startActivation`, `delivery: 'caller'`); child agents must not implement their own agent loops or bypass DSH permissions.
 - Child execution must use the supported subagent capability.
 - Preserve the boundary between the DSH runtime (sessions, agents, subagents, tools, permissions) and the plugin (orchestration, progress, reporting, persistence).

### 5.3 Resource limits

- Default concurrency: 10.
- Maximum concurrency: 100.
- Default retries: 1.
- Maximum retries: 3.
- No unbounded retry loops or uncontrolled background execution.

Any change to these limits must preserve the configured safety boundaries.

### 5.4 Verification integrity

- Execution and verification must remain independent.
- Every task must be checked against its acceptance criteria.
- Verification must examine actual evidence.
- A successful worker response must not automatically count as a successful verification.
- Failed or missing evidence must never be reported as verified.

### 5.5 Lifecycle management

- Plugin unload must cancel or dispose of active workflow runs appropriately.
- All registrations and owned resources must be released.
- No ownerless background work.
- The plugin must remain inert when its bundle row is not mounted.

Architecture changes must preserve these invariants unless the operator explicitly authorizes a redesign.

## 6. Security and Execution Safety

### 6.1 Credentials and sensitive information

Never write any of the following into source code, tests, documentation, GitHub Issues, PRs, commits, logs, or reports:

- API keys.
- Access tokens.
- Passwords.
- Private keys.
- `.env` contents.
- Unredacted credentials.
- Private runtime data.

Do not read or print credentials unless the task strictly requires checking whether a credential is present.

When a presence check is sufficient, inspect only the boolean result.

Never echo secret values.

### 6.2 Permission boundaries

- Never bypass DSH approval controls.
- Never bypass sandbox restrictions.
- Never bypass permissions or tool policies.
- Never grant additional capabilities merely to make a test pass.
- Never treat a test environment as authorization to access unrelated private data.

### 6.3 Running DSH instances

Never restart, reload, kill, or otherwise disrupt an existing running DSH instance.

Testing must use a separate profile, isolated home, separate port, and separate process.

An isolated test process created for the task may be stopped and cleaned up when testing is complete.

### 6.4 Git and remote safety

- Inspect the configured remote before pushing.
- Never force-push without explicit authorization.
- Never rewrite shared Git history.
- Never push over an unknown remote.
- Never move or overwrite an existing published tag.
- Never delete a branch containing unmerged or uncommitted work.
- Never change repository visibility without explicit authorization.

### 6.5 Publication authorization

Do not publish to npm, create a GitHub Release, or change repository visibility unless the operator has explicitly authorized the relevant action.

An explicit release request authorizes the release steps defined in Section 8.

## 7. Development, Branches, Commits, and Pull Requests

### 7.1 Branch management

- Use a separate feature branch for each independent task.
- Inspect `git branch -a` before creating a branch.
- Check for existing branches and open PRs before starting duplicate work.
- Do not work on an unrelated task's active branch.
- Keep branches focused and reviewable.

### 7.2 Source and generated artifacts

The repository tracks generated `lib/` artifacts required by the published package.

When a source change affects generated output:

1. Run `npm run build` as needed.
2. Inspect the generated changes.
3. Commit the corresponding `src/` and `lib/` changes together.
4. Ensure remote CI can verify that committed artifacts match the build output.

`npm run verify:lib` must pass in the remote CI environment.

Never modify generated files manually to conceal a source/build mismatch.

### 7.3 Commit hygiene

- Use descriptive commit messages.
- Keep commits focused on the task.
- Do not commit logs, caches, temporary files, screenshots, session dumps, or private runtime data.
- Do not include unrelated formatting or cleanup changes.
- Do not commit secrets or credentials.

### 7.4 Pull Request requirements

Use Pull Requests for reviewable code changes.

A PR description must explain:

- What changed.
- Why the change was necessary.
- Which parts of the system are affected.
- Which local checks were actually executed.
- The remote CI status.
- Known limitations or unverified behavior.

Do not claim that tests passed unless their results have been inspected.

Do not merge a PR without the required operator authorization. An explicit release request may authorize the merge necessary to complete that release.

### 7.5 Branch and worktree cleanup

After a PR has merged:

- Remove its remote feature branch within 24 hours when safe.
- Remove the corresponding local branch only when it has no uncommitted work.
- Remove disposable worktrees when they are no longer needed.
- Preserve active work, unmerged changes, and required local development memory.

Before ending the session, inspect:

`git status --short`

There must be no unintended test leftovers, including:

- `*.log`
- `*.tgz`
- `*.bak`
- `*.orig`
- `*~`
- Temporary harness HTML or PNG files.
- One-off copies of files created for debugging.

Durable evidence must remain in the designated local memory directories. Disposable files must be removed, not committed.

## 8. Release Management

Release operations must use GitHub Actions for full verification and publication.

**Never require local full CI as a prerequisite for a release.**

### 8.1 Release preparation

On an explicit release request:

1. Inspect the current version, Git status, branches, tags, and remote.
2. Confirm that the target release commit and version are correct.
3. Update `package.json` and `package-lock.json` together.
4. Update `CHANGELOG.md`.
5. Record every user-visible change under the appropriate version section.
6. Maintain both English and Simplified Chinese release notes.
7. Run `npm run build` when source changes require updated committed `lib/` artifacts.
8. Inspect the complete Git diff.
9. Prepare a reviewable feature branch and Pull Request.

### 8.2 Remote release verification

The release sequence is:

1. Push the release preparation branch.
2. Open or update the release Pull Request.
3. Wait for all required PR CI jobs to pass.
4. Merge the PR when authorized.
5. Identify the resulting commit SHA on `main`.
6. Verify that the CI run for that exact main commit has passed.
7. Confirm that the version and changelog match.
8. Create an annotated tag in the format `vMAJOR.MINOR.PATCH` on the verified main commit.
9. Push the tag.
10. Monitor the GitHub Release workflow until it finishes.
11. Inspect the published GitHub Release and its package artifact.

Never create or push a release tag before the corresponding main commit has passed remote CI.

Never report a release as successful merely because the tag was pushed.

### 8.3 Release workflow validation

The GitHub Release workflow is the final publication gate.

It must validate the relevant release conditions, including:

- The tag is in semantic version format.
- The tag corresponds to the package version.
- The tag commit is reachable from `main`.
- Dependencies install successfully.
- Type checking and lint pass.
- The build matches committed `lib/` artifacts.
- Tests pass.
- Package contents are valid.
- The matching changelog section exists and contains release notes.

The workflow must complete successfully before the release is reported as published.

If the workflow fails, inspect its logs and report the actual failure.

Do not bypass the release gate.

### 8.4 Published version safety

- Never move or overwrite a published tag.
- Never silently reuse an existing version.
- Never publish an unmerged feature branch.
- Never publish from a commit that has not passed the required main-branch CI.
- Never publish to npm unless explicitly authorized.
- Never include credentials or private runtime data in release artifacts.

## 9. Operator Communication

The operator is not a programmer. All user-facing communication must be understandable to a non-programmer.

### 9.1 Language and presentation

- Use the language the operator uses.
- Prefer plain, everyday language.
- Start with the conclusion.
- Explain why the result matters.
- State whether any action is required.
- Use familiar comparisons when they make a technical concept easier to understand.
- Avoid unnecessary jargon and implementation details.

### 9.2 Reporting discipline

When reporting progress or completion:

- Distinguish confirmed findings from hypotheses.
- Distinguish local checks from remote CI.
- State what passed, what failed, and what was not tested.
- Explain blockers in plain language.
- Do not claim success before the relevant operation has actually completed.
- Do not describe an unverified assumption as a fact.

Technical reports and PR descriptions must retain the exact commands, commit identifiers, workflow results, and evidence needed for independent review.

For ordinary operator-facing summaries, explain the outcome without overwhelming the operator with raw paths, line numbers, function names, or error traces unless those details are requested or necessary.

Answer yes/no questions with "yes" or "no" first, followed by the explanation.

Every report, verdict, confirmation, and failure message must allow the operator to understand the outcome and decide what to do next.

---

## 10. Code Comments

Code and configuration files must not contain human-readable comments. This includes:

- JSDoc and TSDoc blocks.
- Section banners and divider comments.
- `TODO`, `FIXME`, `NOTE`, and similar markers.
- Commented-out code.
- Inline and block comments that explain behavior.

The only allowed comments are machine directives that a tool needs, and they must be kept minimal:

- Shebang line (`#!...`).
- `eslint-disable`, `eslint-disable-next-line`, `eslint-enable`, and the `oxlint` equivalents.
- `@ts-expect-error`, `@ts-ignore`, `@ts-nocheck`, and `/// <reference ... />`.
- `@vitest-environment`.
- `istanbul ignore`, `v8 ignore`, `c8 ignore`.
- `sourceMappingURL` and `@__PURE__`.

Do not add new comments to explain code. Put durable explanations in documentation or Git commit messages instead. Existing comments were removed on 2026-12-19. Do not reintroduce them.

`npm run check:comments` enforces this rule locally, in `npm run ci`, and in the GitHub Actions CI and Release workflows.

## 11. Final Session Checklist

Before completing a task, verify the following:

- [ ] The requested changes have been implemented.
- [ ] No unrelated changes were introduced.
- [ ] `npm run check:comments` passes.
- [ ] Architecture and security invariants remain intact.
- [ ] Relevant local checks have been executed, or explicitly marked `NOT_RUN`.
- [ ] Full CI has been verified remotely when required.
- [ ] Remote CI results correspond to the correct commit SHA.
- [ ] Live integration testing was performed when required, or its limitation was reported.
- [ ] No credentials or private runtime data entered Git history or logs.
- [ ] Generated `lib/` artifacts are synchronized when applicable.
- [ ] Temporary files and unintended test leftovers have been removed.
- [ ] Git status has been inspected.
- [ ] Branches and worktrees have been handled safely.
- [ ] The final report clearly identifies completed work, verification results, and remaining limitations.

**A task is complete only when its implementation and the verification appropriate to its scope are supported by actual evidence.**
