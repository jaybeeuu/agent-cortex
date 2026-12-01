---
"@jaybeeuu/agent-cortex": patch
---

`bd-tool` now states the rule that decides when a parent-child edge blocks readiness.

A `parent-child` edge does not block a bead on its own. Reproduced on bd 1.3.1, a child left
`bd ready` only when its parent was itself blocked by an open `blocks` dependency, and that block
cascaded to every descendant. The skill names the dependency types that block and the ones that do
not, the parent statuses that never block, and the parenting rule that follows: parent a deliverable
to an epic only when the epic is itself ready, and record any deliberate unparenting with `bd note`.
It points at `bd ready --explain` for a block the parent's own dependency caused, and at
`bd dep tree` plus `bd children` for a `waits-for` gate, where `bd blocked` names only the parent.
