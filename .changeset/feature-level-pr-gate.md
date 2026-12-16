---
"@jaybeeuu/agent-cortex": minor
---

The pipeline now reviews one pull request per feature instead of one per implementation task.

Each implementation task runs its own stages on `task/<task-id>` and ends at a new `integrate`
stage that rebases onto `feature/<feature-id>` and merges the task into it. The feature owns the
single `lifecycle:feature-pr` gate, blocked by every implementation task under it, plus the
feature-level `post-merge` and `housekeeping` chores that wait behind the gate. Ralph opens one
pull request from `feature/<feature-id>` to the default branch when the gate unblocks, and records
its URL on the gate bead. An implementation task has no PR gate, post-merge check, or housekeeping
chore.
