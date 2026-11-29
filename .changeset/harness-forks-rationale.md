---
"@jaybeeuu/agent-cortex": none
---

`docs/harness-forks.md` records the two install-time fork rationales that until now lived in
`AGENTS.md`: the planner ↔ ralph peer channel and the post-merge watch. Each section states what the
fork is, the value `token-map.json` renders on pi and on claude, the authored home of the shared
text, the test that holds the render byte-identical, and why the fork exists. The Monitor against
`ScheduleWakeup` argument and the rule that the `pi-peer` runbook is read from the installed package
move with their sections, so the wording corrected for drift survives.

The file is repository documentation only: it is not in the published `files` list, it has no token
map entry and no skill reads it. Nothing installed changes, which is why the release type is `none`.
`AGENTS.md` is untouched here; it drops these two bullets and keeps a link in a separate change.
