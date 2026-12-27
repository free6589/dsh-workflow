#!/usr/bin/env bash
set -u

REPO=$(cd "$(dirname "$0")/.." && pwd)
WORK=${E2E_WORKDIR:-$(mktemp -d "${TMPDIR:-/tmp}/dsh-workflow-e2e-XXXXXX")}
mkdir -p "$WORK"
LOG="$WORK/headless-in-turn.log"
PROMPT=${E2E_PROMPT:-"In one short sentence: why is a stub better than a mock for interfaces you do not own?"}
TIMEOUT=${E2E_TIMEOUT:-900}
EXPECT=${E2E_EXPECT:-report}

fail() { printf 'FAIL: %s\n' "$1" >&2; exit "${2:-1}"; }

KEEP=${E2E_KEEP:-0}
cleanup() {
  if [ "$KEEP" = "1" ] || [ -n "${E2E_WORKDIR:-}" ]; then
    printf 'kept: %s\n' "$WORK"
    return
  fi
  rm -rf "$WORK"
}
trap cleanup EXIT

command -v dsh >/dev/null 2>&1 || fail "dsh is not on PATH"
[ -f "$REPO/lib/index.js" ] || fail "build the bundle first: npm run build"

cat > "$WORK/plugin.patch.yml" <<YAML
- insert:
    - id: dsh-workflow
      name: file://$REPO/lib/index.js
      config:
        answerStrategy: in-turn
YAML
PATCHES=(--patch "$WORK/plugin.patch.yml")
if [ -n "${E2E_MODEL_PATCH:-}" ]; then
  [ -f "$E2E_MODEL_PATCH" ] || fail "E2E_MODEL_PATCH does not exist: $E2E_MODEL_PATCH"
  PATCHES+=(--patch "$E2E_MODEL_PATCH")
fi
PROFILE=${E2E_PROFILE:-headless}

printf 'dsh profile : %s\npatch       : %s\nlog         : %s\n' "$PROFILE" "$WORK/plugin.patch.yml" "$LOG"
set +e
timeout "$TIMEOUT" dsh --profile "$PROFILE" "${PATCHES[@]}" "$PROMPT" > "$LOG" 2>&1
status=$?
set -e

if [ "$status" -eq 124 ]; then fail "the turn did not finish within ${TIMEOUT}s (log: $LOG)" 2; fi

if [ "$EXPECT" = "refusal" ]; then
  if ! grep -qi 'the message is longer than the 4000-character' "$LOG"; then
    printf -- '--- captured output ---\n' >&2
    sed -n '1,60p' "$LOG" >&2
    fail "the refusal was not visible to the user (log: $LOG)" 2
  fi
  if grep -qE 'DSH Workflow: (COMPLETED|PARTIAL|FAILED)' "$LOG"; then
    fail "the refused message still ran a workflow (log: $LOG)" 2
  fi
  if grep -qE '^(Confirmed|Tasks|Failures):' "$LOG"; then
    fail "the refused message produced workflow detail (log: $LOG)" 2
  fi
  if [ "$status" -ne 0 ]; then fail "dsh exited $status on a refused message (log: $LOG)" 2; fi
  printf 'PASS: the refusal was stated to the user and no workflow ran\n'
  grep -i 'longer than the 4000-character' "$LOG" | head -1
  exit 0
fi

if ! grep -q 'workflow-WORKFLOW-REPORT' "$LOG"; then
  printf -- '--- captured output ---\n' >&2
  sed -n '1,60p' "$LOG" >&2
  fail "no workflow report reached the user (log: $LOG)" 2
fi
if [ "$status" -ne 0 ]; then fail "dsh exited $status but did deliver a report (log: $LOG)" 2; fi

printf 'PASS: the report reached the user in one turn\n'
grep -E 'DSH Workflow: (COMPLETED|PARTIAL|FAILED)' "$LOG" | head -1
