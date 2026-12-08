# AGENTS.md — dsh-workflow

This repository is the source of the `dsh-workflow` plugin for DeepSeek
Harness. The GitHub tree tracks **code, tests, build configuration, and user
documentation only**. Local iteration records and design evidence are kept on
the machine, outside Git tracking.

## 1. Session startup

1. Read the files the task names. `README.md` for usage, `docs/ARCHITECTURE.md`
   for design, `docs/ACCEPTANCE.md` for acceptance, `docs/LOCAL-TESTING.md`
   for verification — none is mandatory for tasks that need none of them.
2. Run `git status --short --branch` before changing files. Check commits,
   Issues, and PRs only when the task depends on history.
3. Documentation never overrides observed reality. Compare docs with code and
   test output; report the discrepancy and trust the code.

## 2. Local development memory

- `.rsi/` (iteration records, evidence, screenshots, session logs) and
  `docs/knowledge/` (design notes, decisions, validation history) are **local
  only**. Both are gitignored. Never `git add -f` them, and never delete them as
  part of a code change; they are archived outside the repository.
- Durable evidence belongs in `.rsi/evidence/` or `docs/knowledge/`. Everything
  else is scratch: write it under `.tmp/` (gitignored) and delete it before
  ending the session.
- A test must not read from `.rsi/` or `docs/knowledge/` directly, because a
  clean clone does not contain them. Keep the minimal bytes it needs under
  `test/fixtures/` and point the test there.

## 3. Status vocabulary

Use these labels in reports and issue comments:

- `CONFIRMED` — directly observed in source, a real command, or a real test.
- `HYPOTHESIS` — plausible but not yet verified.
- `NOT_RUN` — intentionally not executed.
- `BLOCKED` — cannot proceed without an external capability or decision.

Never write a claim as confirmed when only reasoning or a plan supports it.

## 4. Verification

- `.github/workflows/ci.yml` is the authoritative gate (typecheck, lint,
  build, `lib/` consistency, tests, pack dry-run). Do not restate its steps
  here; read the file when it matters.
- Locally, run only focused checks for the change (one spec file, typecheck,
  a targeted debug). Never run the full suite locally to feel safe; PR CI
  runs it. Never claim CI passed without reading the run for the exact commit.
- `npm run build` regenerates `lib/`; commit `lib/` with its `src/` change.
  `npm run verify:lib` must pass. A test leftover check is `git status
  --short`: no `*.log`, `*.tgz`, `*.bak`, `*.orig`, `*~`.
- A child's self-report is not verification. Mock only models and networks;
  keep registries, Loader, and lifecycle real where claimed.

## 5. Architecture invariants

External bundle using documented extension points only: engine-script
execution via the `agent()` hook, independent verification per acceptance
criterion, no ownerless background work, inert when unmounted. Bounds live in
`src/config.ts`: `DEFAULT_MAX_CONCURRENCY` (10) with hard cap
`HARD_LIMITS.maxConcurrency` (100); retries are `FIXED_MAX_RETRIES` (1) with
hard cap `HARD_LIMITS.maxRetries` (3) — read them there, not here.

## 6. Execution safety

No secrets in code, tests, docs, issues, commits, logs, or reports; presence
checks are boolean-only, values never echoed. No approval/sandbox bypasses,
no disruption of running DSH instances (verify on isolated homes and ports),
no npm publish or releases without explicit operator authorization, no
force-push or history rewrites.

## 7. Releases, commits, and PRs

Follow `docs/RELEASING.md`. The short form: user-visible changes go under
`[Unreleased]` in both languages, version tags are `vMAJOR.MINOR.PATCH` from
a merged `main` commit, and nothing merges or tags without green PR CI plus
operator approval. PR bodies state what changed, which commands ran, and
their results.

## 8. Talking to the operator

- The operator is not a programmer. Use plain everyday language: conclusion
  first, one or two sentences of why, then whether it matters and whether
  anything needs doing.
- No code details: no file paths, line numbers, function names, raw error text,
  or implementation internals. Translate any unavoidable technical term into
  plain words first.
- Answer yes/no questions with "yes" or "no" first, then explain.
