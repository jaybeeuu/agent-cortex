## Project context
<bd prime output — verbatim>

## Task
<bd show <id> output — verbatim>

## What was documented
<SUMMARY from the document REPORT>

## Files changed
<FILES_CHANGED from the document REPORT>

## Trail entry
Record one entry at stage start and one at stage close through the shared writer (see Trail Entries in the `run-pipeline-stage` skill):
```bash
node <run-pipeline-stage-scripts>/trail-entry.mjs \
  --bead <bead-id> --stage integrate --outcome <done|blocked|partial> \
  --evidence "<evidence>" --remaining "<what is left, or none>"
```
Evidence for an integrate stage: the script exit status, the integrated feature branch commit, and the task close verdict.

## Instructions
After document succeeds, integrate the task branch into its feature branch and close the task.

1. Resolve the task and feature IDs from the bead graph: this chore's parent is the
   implementation task, and that task's parent is the feature.
2. Run the integration script from the main checkout:
   ```bash
   node <ralph-scripts>/integrate-task.mjs \
     --task <task-id> --feature <feature-id> --repo <main-checkout>
   ```
   `<ralph-scripts>` is the absolute path to `skills/workflow/ralph/scripts/`,
   resolved from wherever that skill was loaded. It rebases `task/<task-id>` onto
   `feature/<feature-id>` and fast-forwards the feature branch to it.
3. A rebase conflict aborts the rebase and changes nothing. Report it as BLOCKED;
   never resolve it by merging the feature branch in.
4. On success, close this chore, then run the settlement script for the task:
   ```bash
   node <run-pipeline-stage-scripts>/close-settled-parent.mjs --parent <task-id>
   ```
5. Do not open a pull request. Ralph opens one feature PR when every implementation
   task under the feature is closed.

End your response with a ---REPORT--- block. The `run-pipeline-stage` skill's
`prompts/stage-runner.md` holds the authoritative REPORT contract — if this block and that
prompt differ, follow the prompt and correct this template.
---REPORT---
BEAD_ID: <id>
STAGE_COMPLETED: integrate
SUMMARY: <2–3 sentence summary of the integration and task close verdict>
FILES_CHANGED: none
COMMIT: <integrated feature branch commit, or "none">
PUSHED: no
PR: none
OUTCOME: <SUCCESS|BLOCKED>
BLOCKING_ISSUES:         ← include only if OUTCOME is BLOCKED; one line per issue
- <what blocks integration and what would unblock it>
---
