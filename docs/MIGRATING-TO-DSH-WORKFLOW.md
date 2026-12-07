# Migrating to DSH Workflow

This update changes the package, bundle, command, tool, configuration, and project-owned storage names. Existing profiles need a one-time manual update.

## Update the profile bundle row

Replace the old plugin row with this new identity. Do not leave both rows enabled:

~~~yaml
- id: dsh-workflow
  name: dsh-workflow
  config:
    workflowDefault: off
    toolName: dsh_workflow
~~~

Copy custom settings from the old row before deleting it. Retain the old grokDefault value as workflowDefault (on/off), then delete the old key. If grokDefault is accidentally left in the new row, the plugin treats it as a removed key, ignores its value, and logs a warning; it does not act as a compatibility alias, and workflowDefault falls back to off. Keep other settings unchanged unless listed below.

## Rename public entry points

| Previous | New |
|---|---|
| Package dsh-grok-workflow | dsh-workflow |
| Bundle id grok-workflow | dsh-workflow |
| Bundle name dsh-grok-workflow | DSH Workflow |
| Main tool grok_workflow | dsh_workflow |
| Replan companion grok_replan_intents | workflow_replan_intents |
| Block tool prefix grok_ | dsh_ |
| Setting grokDefault | workflowDefault |
| /grok on | /workflow on |
| /grok off | /workflow off |
| /grok status | /workflow status |
| GROK_WORKFLOW_* environment variables | DSH_WORKFLOW_* (same suffix/value) |

If toolName was customized to something other than grok_workflow, retain that custom value unless you also intend to rename it. The replan companion is renamed to workflow_replan_intents because DSH reserves the dsh_replan_intents name; the intake block tools use the dsh_ prefix.

## Move saved plugin data safely

Stop the DSH profile first. Back up DSH_HOME before moving data. Move directories only when the destination does not already exist:

~~~sh
mv "$DSH_HOME/checkpoints/grok-workflow" "$DSH_HOME/checkpoints/dsh-workflow"
mv "$DSH_HOME/taskboards/grok-workflow" "$DSH_HOME/taskboards/dsh-workflow"
~~~

If a destination already exists, do not overwrite it; compare and merge records first. Checkpoint and task-board files also contain versioned schema identifiers. After backing up the moved folders, replace the old grok-workflow identifier strings in JSON/JSONL files with dsh-workflow. Do not run a blind replacement over the whole DSH home.

Update old environment variable names in the shell, service unit, or container configuration that starts DSH.

## Existing sessions and screenshots

Existing DSH session logs remain historical records and are not rewritten. Start a new session to use the renamed command and progress event names. The two real PNG screenshots captured on 2026-11-26 have been moved, byte-for-byte, to docs/images/archive/ because they show the former tool name; they are not current UI examples.

## Command name availability

The current documented DSH built-in command list includes /goal, /plan, /feedback, /compact, /permission, and /export; it does not list /workflow. Confirm the effective command list in the target profile after installation.

## Verify after upgrading

Run the profile-specific dsh --dump-config command. Confirm there is exactly one dsh-workflow bundle row, the model tool list contains dsh_workflow, and /workflow status responds. A real end-to-end run must be tested in a copied, isolated profile with a configured model route.

## Historical session report headings

Before this migration, the report status line was Grok workflow: STATUS. New reports use DSH Workflow: STATUS, and the new carryover parser recognizes the new heading. Existing DSH session logs are not rewritten; older status lines remain visible as historical transcript text but are not automatically recognized as carryover summaries. Back up session history before upgrading. Do not run a blind replacement over session JSONL; when continuity matters, manually include the relevant old summary in the next task prompt.
