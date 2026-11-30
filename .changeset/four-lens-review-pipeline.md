---
"@jaybeeuu/agent-cortex": minor
---

The pipeline's single review stage becomes four lenses — `review-behaviour`,
`review-quality`, `review-tests` and `review-security` — plus a `review-coordinator` that waits on all
four, so one bead expands into eleven chores instead of seven. The four reviewers depend on `verify`
and nothing else, which lets them run concurrently; `document` waits on the coordinator, and the PR
gate still waits on `document`. Each of the five carries its own `stage:<id>` label, so a rejection
names the lens that raised it and fix rounds attach to that lens. `maxFixRounds` is unchanged.

`pipeline.json` and the shipped `pipeline` formula declare the same stages in the same order, so the
pour path and the per-stage path still produce one tree. Re-running `create-chores.mjs` still adopts
an existing child by its role label and creates nothing.
