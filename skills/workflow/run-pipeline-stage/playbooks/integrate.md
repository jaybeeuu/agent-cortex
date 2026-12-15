# Stage Playbook: integrate

## Stage Instructions

1. Resolve the task and feature IDs from the bead graph: this chore's parent is the
   implementation task (`bd show <bead-id> --json`), and that task's parent is the
   feature (`bd show <task-id> --json`). If the task has no feature parent, report
   `OUTCOME: BLOCKED`.
2. Rebase the task branch onto the feature branch and fast-forward the feature
   branch to it, from the main checkout:
   ```bash
   node <ralph-scripts>/integrate-task.mjs \
     --task <task-id> --feature <feature-id> --repo <main-checkout>
   ```
   `<ralph-scripts>` is the absolute path to `skills/workflow/ralph/scripts/`,
   resolved from wherever that skill was loaded. The script prints JSON carrying
   `commit`, the feature branch head after integration.
3. A rebase that conflicts is a stop. The script aborts the rebase, exits non-zero,
   and leaves both branches unchanged. Report the conflicting files under
   `BLOCKING_ISSUES`; do not resolve the conflict by merging the feature branch in,
   and do not widen this stage to absorb it.
4. Do not open a pull request and do not push an epic branch. Ralph opens the single
   feature PR from `feature/<feature-id>` into the default branch once every
   implementation task under the feature is closed.

## Stage Outcome

- `OUTCOME: SUCCESS` when the script exits 0.
- `OUTCOME: BLOCKED` when the task has no feature parent or the script exits non-zero.
- This stage changes no files, so `FILES_CHANGED: none` and `PR: none`. Report the
  integrated commit from the script as `COMMIT`, and `PUSHED: no` because ralph
  pushes the feature branch when opening the feature PR.

## Remediation and close

- You own this leaf bead: record the trail entry through `scripts/trail-entry.mjs`,
  then close this chore on both outcomes.
- `OUTCOME: SUCCESS` — close this chore, then close the implementation task through
  the settlement script rather than by hand:
  ```bash
  node <run-pipeline-stage-scripts>/close-settled-parent.mjs --parent <task-id>
  ```
  The task closes once every stage chore is closed and one carries `stage:integrate`.
  If the script prints a `skipped` verdict, report it under `BLOCKING_ISSUES` and
  report `OUTCOME: BLOCKED`; never close the task by hand.
- `OUTCOME: BLOCKED` — count the task's existing `stage:fix` children against
  `maxFixRounds` in `skills/planning/create-task/pipeline.json`. Under cap, create a
  `stage:fix` chore plus a fresh `stage:integrate` chore blocked on it
  (`bd dep add <fresh> <fix> --type blocks`). At cap, block the task and create
  nothing.
- Report `COMMIT`, `PUSHED`, and `PR: none`.
