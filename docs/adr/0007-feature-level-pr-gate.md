# One pull request per feature, with tasks integrated into the feature branch

## Context

The pipeline gave every expanded task its own `lifecycle:feature-pr` gate, post-merge check and
housekeeping chore. A feature-sized workstream split into several deliverables therefore produced
one pull request and one human merge per deliverable.

A feature can contain several implementation tasks that belong together and need one review. The
human should review the feature as a whole, while each task still runs its own stages and reviews.

## Decision

A **feature** owns one integration branch and one pull request.

- The feature branch is `feature/<feature-id>`, cut from the default branch after any predecessor
  feature has merged. Features under an epic target the default branch directly; the epic is an
  organising container, with no epic integration branch and no epic pull request.
- The feature owns one HITL PR gate bead (`lifecycle:feature-pr`), one feature-level post-merge
  check, and one feature-level housekeeping chore. The gate unblocks only when every implementation
  task under the feature is closed.
- Each implementation task owns a task branch `task/<task-id>`, cut from the feature branch, in its
  own worktree. Its stage chain is `code → verify → review → document → integrate`. After
  `document`, the task branch rebases onto the feature branch, merges into it, and the task closes.
- An implementation task has no PR gate, no post-merge check and no housekeeping chore.
- Ralph collates all task changes into `feature/<feature-id>` and opens one pull request
  `feature/<feature-id>` into the default branch when the gate unblocks. The human reviews and
  merges that pull request, then closes the gate. The feature-level post-merge check and housekeeping
  run once, and the feature closes.
- A feature that depends on another feature waits until the predecessor feature is closed, so its
  branch starts from the merged default branch.
- A feature branch is an integration branch: syncing it with the default branch merges the base in.
  A task branch is rebased onto the feature branch, never merged with it.

## Rejected alternatives

- **One pull request per implementation task.** Splitting a feature into deliverables multiplies
  human review gates without giving the human one coherent review of the feature.
- **Tasks commit directly to the feature branch with no task branch.** Parallel tasks can collide
  and a failed task leaves half its work in the shared branch.
- **An epic integration branch and epic pull request.** Adds a second review layer above the feature
  pull requests. Features can open directly against the default branch, with ordering recorded in
  the bead graph.

## Consequences

- `create-task`, `create-chores`, `pipeline.json`, `ralph`, `run-pipeline-stage`, and their tests
  change: task expansion creates task stage chores ending at integration, while feature-level
  expansion creates the single gate and feature settlement chores.
- An `integrate` stage enters the task pipeline, and task chains end without a human gate.
- A feature-level gate and settlement exist once per feature, not once per task.
- Feature ordering lives in bead dependencies; dependent features start after their predecessor
  closes.
