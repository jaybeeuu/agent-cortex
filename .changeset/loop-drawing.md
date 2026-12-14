---
"@jaybeeuu/agent-cortex": none
---

Adds `docs/workflows/loop.md`: the plan → ralph → review → retro cycle as the files implement it
today, drawn at two grains — the coarse map of nine phases and four actors with the artefact each
writes, and the fine map of the eleven chores one implementation task runs, including the four-lens
review fan, the human merge gate, the rejection chain and the `!` hand-offs the shipped routing
still gets wrong. Nothing ships: the document is a repository design artefact.

It carries no target map on purpose. The four beads that redesign the loop (`n75y`, `l05t`, `21hy`,
`h2t8`) author the desired state, and each adds its own target drawing beside the current one when
it lands.

`docs/CONTEXT.md` gains `phase`, `actor`, `stage` and `loop`, so a coarse box is never called a
stage and cannot collide with the `stage:<id>` label namespace. `test/loop-drawing.test.mjs` fails
when the fine map and `pipeline.json` disagree on the stage set.
