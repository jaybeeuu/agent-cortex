---
"@jaybeeuu/agent-cortex": patch
---

`bd-tool` now states the rule that decides when a parent-child edge blocks readiness.

A `parent-child` edge does not block a bead on its own. Reproduced on bd 1.3.1, a child stayed
`bd ready` while its parent's own `is_blocked` flag was clear, and one open `blocks` dependency on
the parent blocked every descendant. The skill states the two dependency types that block —
`blocks` and `conditional-blocks` — the `waits-for` gate, which blocks on the target's open children
rather than on the target itself, the parent statuses that never block, and the parenting rule that
follows: parent a deliverable to an epic only when the epic is not itself blocked — a looser test
than `bd ready`, which also excludes `in_progress`, `blocked`, `deferred`, `pinned` and `hooked`
beads — and record any deliberate unparenting with `bd note`. It points at `bd ready --explain` for
a block the parent's own dependency caused, and at `bd dep tree` plus `bd children` for a
`waits-for` gate, where `bd blocked` names only the parent.
