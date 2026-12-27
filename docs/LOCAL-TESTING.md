# Local Testing

## Requirements

- Node.js `^24.22.3` or `>=26.13.1` (verified locally with Node v26.15.1)
- npm or pnpm
- DSH CLI `0.4.0-rc.1` (the version this build targets)
- A DSH profile with `@deepseek-ai/dsh-base` / `dsh-web-app` or
  `dsh-headless`; those bundles provide the `subagents` service and the
  `spawn` and `fork` providers.

## Install dependencies and build

```sh
npm install
npm run typecheck
npm run lint
npm test
npm run build
```

`npm test` uses deterministic unit tests and a real DSH Loader integration
test with a fake subagent boundary. Most engine tests drive the plugin's own
in-process engine: `test/engine-harness.ts` wires `createWorkflowEngine` to a
fake subagent host, and `test/session-fixture.ts` builds DSH 0.4 `Session`
objects from `ArraySessionData`. No upstream workflow-engine package is
involved. The suite does not call a model.

## Install into a DSH profile (development mode)

From the repository parent directory, create the profile **before** installing
the plugin. `--from-default-profile` replaces profile content, so running it
after `plugin add` would remove the installed bundle:

```sh
dsh --profile dsh-workflow-dev --from-default-profile headless --dump-config
dsh plugin --profile dsh-workflow-dev add /path/to/dsh-workflow
dsh --profile dsh-workflow-dev --dump-config | grep -n -A6 'dsh-workflow'
```

Replace `/path/to/dsh-workflow` with the checkout path. The bundle is a
local checkout, so this is a development-mode install. It is not an npm
release.

## Progress page: real Chromium visual check

Run the browser screenshot check after building:

~~~sh
npm run build
npm run test:visual
~~~

The check opens the actual progress-page component and its shipped stylesheet in headless Chromium. It renders 36 combinations: phone (390 px), tablet (820 px), desktop (1440 px); light and dark themes; waiting, running, completed, failed, a dense long-title workflow, and an expanded task-details view. It checks that the page and graph render, the state matches the fixture, the page does not overflow horizontally, and workflow cards do not overlap. The CI job installs the Noto CJK font package first, asserts that the Chinese font resolves, and records the active CJK font fallback in the manifest; local runs should have an equivalent Chinese font installed. Screenshots and a JSON manifest are written under `.tmp/progress-visual` by default. CI uploads the screenshots as the `progress-visual-screenshots` artifact for seven days.

**Scope:** this is real browser layout and screenshot verification of the plugin's actual component and CSS inside an isolated host/theme harness. It does not start DSH, load a live profile, or prove that a particular DSH WebUI session has activated the plugin. A live DSH WebUI check remains a separate acceptance step and must be recorded as `NOT_RUN` unless it is actually performed.

## Configuration

Configuration keys and their hard limits are listed in the
[README configuration table](../README.md#configuration-reference).
The plugin accepts exactly twenty-four keys (`toolName`, `workflowDefault`, `taskTitleLanguage`, `roles`,
`guardianModel`, `synthesis`, `maxConcurrency`, `maxTasks`, `timeoutMs`, `childTimeoutMs`, `replan`, `warnOnCrossRunWriteOverlap`,
`switchOnRateLimit`, `verificationLevel`, `loopEnabled`,
`loopMaxRounds`, `loopFailStreak`, `loopIntervalMin`, `iterateIntervalMin`,
`iterateTemplate`, `blockIntake`, `forceTeamRouting`, `scheduleVerifiedWork`, `configVersion`);
everything else is fixed inside the plugin (`maxRetries=1`,
`maxActiveRuns=2` per session / `8` per process) and a patch that still carries
a removed key is ignored, with the key named in the load log and settings page.
`timeoutMs` defaults to `0` (unlimited);
`0` means unlimited. `childTimeoutMs` defaults to `7200000` (120 min, ceiling
`7200000`, floor `1000`): one `agent()` call runs this long before the run stops
waiting on it, while the run deadline still caps the whole run. Values are tightened by the calling profile,
not by editing this repository.

## Enable

The bundle patch inserts the plugin row automatically, but **a row in the graph is
not an activated plugin**. The plugin declares
`inject = ['tools', 'systemPrompt', 'subagents']`, so it activates when those
services are composed. The DSH 0.4 base bundle, part of the web and headless
profiles, provides the `subagent` service and the `spawn` and `fork` providers.
DSH 0.4 has no `workflow-ptc` provider row and no `workflowEngine` service; the
plugin runs its own in-process engine. If a profile patch still carries an old
`workflow-ptc` row, remove it. Measured on DSH 0.4.0-rc.1 (2026-12-27, isolated
`DSH_HOME`): `dsh plugin --profile web add "file:$PWD"` exits 0, `--dump-config`
contains the `dsh-workflow` row, boot output is only the URL line (no `pending`,
no `did not activate`), and `POST /api/settings/describe` lists the
`dsh-workflow` namespace with `autoGenerate: true`.

Verified activation, step by step (anyone can repeat it):

```sh
# 1. profile (web app). `--from-default-profile` REPLACES content, so do it first.
dsh --profile dsh-workflow-dev --from-default-profile web

# 2. install the packed plugin (adds the dependency AND the bundle row)
dsh plugin --profile dsh-workflow-dev add ./dsh-workflow-2.0.0.tgz

# 3. start it (a new instance on its own port; never restart a running one)
dsh --profile dsh-workflow-dev --host 127.0.0.1 --port 3199 --no-open
```

Acceptance for "it is really active" (all five, in this order):

| Check | Expected |
| --- | --- |
| boot output | no `dsh-workflow (...) pending` and no `did not activate` warning |
| `POST /api/settings/describe` | a namespace `dsh-workflow` with `autoGenerate: true` |
| Settings panel (web GUI) | left column lists **Workflow** (peer of General / Models / Built-in plugins); opening it shows the full settings form |
| Plugins page (web GUI) | a card `DSH Workflow`; opening it shows the same settings page |
| a real session's `request/header.tools` | contains `dsh_workflow` |

On DSH 0.4.0-rc.1 the boot output, the settings projection, the four
`/dsh-workflow/*` routes (401 unauthenticated, handled when authenticated), and
the twelve plugin tools in `request/header.tools` were observed in an isolated
profile; a workflow ran to `completed` against a local mock model and once
against a real model through a local gateway. The two Web GUI panel checks in
the table were not repeated in that run and come from the earlier 0.2.x runs.

Earlier verification on `0.2.2-rc.3` (RSI round 8, 2026-11-18) required
re-enabling the then-shipped `workflow-ptc` row; that provider no longer exists
in DSH 0.4. The model-backed message was not run there: see "Real-model smoke"
for the `MISSING_CREDENTIAL` line.

Traps that cost real time (all reproduced):

- **A stale install.** `dsh plugin add` with the *same* `file:` tarball path is a
  pnpm no-op: the profile keeps the previously installed contents (the manifest
  said `dsh` without `client`, and the new `lib/client.js` was missing). Add a
  freshly named copy (`cp …-0.11.5.tgz /tmp/g$(date +%s%N).tgz`) or change the
  version, then confirm the installed `node_modules/<pkg>/package.json`.
- **`plugin add` rewrites the bundle list.** After adding a second package the
  profile's `dsh.profile.bundles` contained only that package — the earlier
  third-party bundle had been dropped. Re-add every bundle or edit
  `dsh.profile.bundles` by hand and re-check `--dump-config`.
- **The profile template decides which app you get.** A profile created with
  `--from-default-profile web` has no `headless` command: `dsh --profile <name> headless "task"`
  fails with `error: too many arguments. Expected 0 arguments but got 2: headless, task`
  (and `--host` is an unknown option in a `headless` profile). Recreate the profile from the
  template whose app you want before using that form. Reproduced on `0.2.2-rc.3` (round 8).
- **A subagent provider must be registered.** The plugin starts children with
  the `spawn` provider (`@deepseek-ai/dsh-subagent-spawn-in-process`, part of
  `dsh-base`). If the profile omits `spawn`, every run fails closed with
  `no subagent provider registered for "spawn"`. The removed
  `subagentProvider` config key is ignored; the plugin config no longer selects
  a subagent provider.
- **A symlinked plugin root does not load correctly — copy the build in instead.** Pointing
  `<profile>/node_modules/dsh-workflow` at the checkout makes Node resolve the *real*
  path, so the plugin loads the checkout's own dev copies of `@deepseek-ai/*` (`0.2.1-rc.2`)
  instead of the host's (`0.2.2-rc.3`). Those are two different `Session` classes, and the
  first session write fails with
  `DSH Workflow toggle not changed: Receiver must be an instance of class Session.`
  (V8 refusing a private-field access inside `appendPluginRecord`). A package-shaped
  directory whose `lib/` and `package.json` are symlinks fails the same way, because `lib`
  is still a symlink. Copy the build into the profile — `lib/`, `package.json`,
  `cordis.patch.yml`, README/CHANGELOG/LICENSE, `docs/*.md` — which is the shape a real
  `dsh plugin add` install has: no `@deepseek-ai` packages under the installed package.
  Check the copy is the same build rather than a stale one:
  `sha256sum <profile>/node_modules/dsh-workflow/lib/index.js` must equal the worktree's
  `lib/index.js`, and `node -p "require('<profile>/node_modules/dsh-workflow/package.json').version"`
  must read back the version you built. Reproduced on `0.2.2-rc.3` (M2 block-intake soak,
  2026-11-25; the block-intake soak §7 is in the local archive).

The settings page in the Web GUI writes into the **profile's `cordis.patch.yml`**
(the settings document lives there): after saving a field you can see the value in
that file, and it survives a restart. `roles.synthesizer`/`roles` chains are
rejected at load unless `synthesis: model` — the boot line names the offending key.

## Activate in an existing (live) profile — needs the operator's authorisation

This is the checklist for moving a **running** instance onto a new build. Steps 1–4 change files
only; step 5 is the only one that touches a running service, and it must not be done without the
user saying so.

```sh
# 1. back up the layer you are about to change
cp "$DSH_HOME/profiles/<name>/cordis.patch.yml" \
   "$DSH_HOME/profiles/<name>/cordis.patch.yml.bak-$(date +%Y%m%d-%H%M%S)"

# 2. install the packed plugin. A *new path* every time: `dsh plugin add` with the same
#    `file:` spec is a pnpm no-op, so an unchanged path can silently keep the old contents.
DEST="/tmp/install-$(date +%s%N)"      # a spec this profile has never been given
mkdir -p "$DEST" && cp dsh-workflow-2.0.0.tgz "$DEST/"
dsh plugin --profile <name> add "$DEST/dsh-workflow-2.0.0.tgz"

# 3. verify the installed bytes, not the pack
node -p "require('$DSH_HOME/profiles/<name>/node_modules/dsh-workflow/package.json').version"
md5sum "$DSH_HOME/profiles/<name>/node_modules/dsh-workflow/lib/client.js"
# compare with: tar -xzOf <tgz> package/lib/client.js | md5sum

# 4. re-assert the bundle layer (see the reconcile boundary below)
#    expected for a web profile: ["@deepseek-ai/dsh-base","@deepseek-ai/dsh-web-app","dsh-workflow"]
#    (plus whatever other bundles the profile already had — a missing dsh-workflow entry means
#    the layer was dropped, not that the install failed)
node -p "JSON.stringify(require('$DSH_HOME/profiles/<name>/package.json').dsh.profile.bundles)"

# 5. 🔴 RESTART THE RUNNING INSTANCE — REQUIRES THE USER'S EXPLICIT AUTHORISATION.
#    Never run this on a service the user is using without being asked to.
kill <pid from: ss -ltnp | grep :<port>>
DSH_HOME=/home/fish/dsh-layerfs \
  /home/fish/.local/bin/dsh web --host 100.111.111.88 --port 3090 --no-open   # same flags as today
```

After the restart, prove activation with the checks in [Enable](#enable). A settings edit
made later applies to the **next** message; the restart in step 5 is only needed for the plugin
*build* (and for a hand-edited patch file).

### Why step 4 re-checks the bundle list: what `plugin add` actually does

`dsh plugin add` ends in `reconcile()` (`@deepseek-ai/dsh-plugin-manager/lib/index.js:326-341`),
which rebuilds `dsh.profile.bundles` instead of appending to it:

- an entry that is **not** a dependency (a bundle the launcher injects, e.g. `@deepseek-ai/dsh-base`)
  is kept unconditionally;
- an entry that **is** a dependency is kept only when the installed package still declares
  `dsh.bundle` (`bundleManifest(...).dsh.bundle !== undefined`);
- a newly installed dependency is appended only if it declares `dsh.bundle`; otherwise `dsh`
  prints `<name> declares no dsh.bundle — installed as a plain dependency, not a profile layer`
  and the package is *not* a layer.

So the list is not "overwritten with the new package" — it is reconciled, and the way to lose an
existing layer is for its installed manifest to stop declaring `dsh.bundle` (which is exactly what
happened in t32 when a script rewrote the installed `dsh` field) or for its dependency to be
removed. Both are worth catching with step 4's one-line check.

## Use

Ask the model to call `dsh_workflow` with an objective, or supply a plan:

```json
{
  "objective": "Audit the repository for stale TODOs and verify each finding",
  "tasks": [
    {
      "id": "scan",
      "title": "Scan",
      "objective": "Find all TODO comments",
      "expectedOutput": "A file/line list",
      "acceptanceCriteria": ["Every reported path exists", "No duplicate paths"],
      "context": "Repository root is the working directory",
      "constraints": ["Do not modify files"]
    }
  ]
}
```

Without `tasks`, the plugin asks a planner child to produce the plan.

## Repeat runs (the model-menu switches)

The three session switches — `Auto-continue` / `自动续跑`, `Auto-iterate` / `自动迭代`
and `Enable workflow` / `启用workflow` — are rows of the model menu. Open that menu from
the model name in the message box: the rows follow the model and reasoning controls,
after the life-ledger item (`conversation.input.model.options`). Each row draws its
label, the switch, and one state line — `Disabled`, or
`Enabled · every 60 min · 10 rounds left`. The strip under the message box
(`conversation.composer.dock`) no longer carries them; the Session Header menu keeps the
same three switches as a second way in, over the same session settings. `Auto-continue`
is the only shipped control that opens a loop; the `dsh_loop` tool can read and close
one but is refused with `loop/user-only` when it tries to open one. To check it by hand:

1. open a session and its model menu — the state line reads `Checking…` (and the switch
   is disabled) until the first read answers, then `Disabled` or
   `Enabled · every 60 min · 10 rounds left`;
2. click it once — the state line names the interval and the rounds left, and
   `POST /dsh-workflow/loop {"action":"status","sessionId":"<id>"}` answers
   `open: true` for that session;
3. click it again — the heartbeat task is deleted and the same request answers
   `open: false`.

What the switch sends is what the settings page stores: `loopIntervalMin`,
`loopMaxRounds` and `loopFailStreak` are read when the loop opens, and the interval
is floored at `max(60 min, one worst-case round)`, so `loopIntervalMin: 0` means the
floor rather than "start now". `loopEnabled` is not read by the switch or by any
driver yet — it is a stored default (see the README key table).

Status: the request, refusal and status-line paths are covered by
`test/client.spec.ts` against a scripted `fetch`; the click on a live instance is
`NOT_RUN` as of this write-up — no DSH instance was started for it. A composition
with no Schedule service answers `loop/unavailable`, and the line says the Host has
no scheduler instead of failing silently.

## Disable or uninstall

```sh
# Disable just this row in the profile's cordis.patch.yml:
# - id: dsh-workflow
#   disabled: true

dsh plugin --profile dsh-workflow-dev remove dsh-workflow
```

The `remove` command removes the bundle and its layer.

## Troubleshooting

- `no subagent provider registered for "spawn"`: the profile is missing
  `@deepseek-ai/dsh-subagent-spawn-in-process` or the provider row is disabled.
  Use a profile with the base composition.
- A plugin row that stays `pending`, or a `did not activate` warning: check
  that the profile composition provides `tools`, `systemPrompt`, and `subagents`.
  `--dump-config` shows the plugin row *and* the surrounding composition side
  by side — composition is not activation.
- `… did not activate`: the plugin's own `resolveConfig` rejected the config and the
  line quotes the reason, for example
  `unknown configuration key "triageModel"; accepted keys: toolName, workflowDefault,
  taskTitleLanguage, roles, guardianModel, synthesis, maxConcurrency, maxTasks,
  timeoutMs, childTimeoutMs, replan, warnOnCrossRunWriteOverlap, switchOnRateLimit,
  verificationLevel, loopEnabled, loopMaxRounds, loopFailStreak, loopIntervalMin,
  iterateIntervalMin, iterateTemplate, blockIntake, forceTeamRouting,
  scheduleVerifiedWork, configVersion`, or
  `synthesis must be "model" or "layered", got "deterministic"`. Two stored values are
  *repaired* on the same line instead of being refused: `synthesis: "deterministic"`
  takes effect as `layered`, and `synthesis: "model"` with an empty `roles.synthesizer`
  chain also takes effect as `layered`.
- The `DSH Workflow` card is missing and the browser console says
  `[dsh-workflow] no settings namespace projects this plugin's fields`: the row did not activate
  (see the two lines above) or the settings service refused it. The page binds to the row that
  projects this plugin's fields, and says so in the console when it has to move.
- No `DSH Workflow` card on the Plugins page although the row exists: the browser
  half is missing or stale. Check `<profile>/node_modules/<pkg>/lib/client.js`,
  `exports["./client"]` and `dsh.client` in the installed manifest; the boot HTML
  lists it as `dsh-workflow/client.js` inside a `/plugins/??…` batch.
- `maximum ... active runs`: stop an in-flight workflow before starting another.
- Model credentials are environment-provided; never put keys in the profile,
  this repository, or logs.

## Real-model smoke (local only)

Use a profile whose model route is known to work. The command must not print
credentials. Example shape:

```sh
# Load the profile's environment in the shell without echoing it.
set -a; . ~/.dsh/bifrost.env; set +a
dsh --profile dsh-workflow-dev headless 'Use dsh_workflow ...'
```

A freshly created isolated profile has no credential, and the run says so instead of
pretending: `dsh: MISSING_CREDENTIAL: llm-deepseek: no API key for provider route
"deepseek-official"; store DEEPSEEK_API_KEY through the credentials service …`. Never copy a
key out of another profile to make the smoke test pass — record the run as `BLOCKED` with that
line (that is what RSI round 8 did; its evidence is archived outside the repository).

Record the exact model, profile, command, and result in
the local validation log (archived outside the repository); do not record the key.

## Settings identity against the real projection / 用真实投影校验设置面识别

The settings identity check has a manual companion that uses the DSH installation's own
`dsh-settings` module instead of a fixture:

```sh
npm run build
node scripts/smoke-settings-identity.mjs            # discovers dsh-settings next to `dsh`
node scripts/smoke-settings-identity.mjs <path>     # or point at lib/types/schema.js
```

It prints the projected field set and the diagnostics line the plugin would emit, and exits
non-zero when the plugin fails to recognise its own descriptor. `npm run ci` does not run it,
because the module belongs to the installation rather than to this package.

设置面识别的手工配套检查使用 DSH 安装自带的 `dsh-settings`，而不是夹具：打印真实投影出的
字段集合与插件会输出的诊断行，识别失败时以非零码退出。`npm run ci` 不跑它，因为该模块属于
安装环境而不属于本包。
