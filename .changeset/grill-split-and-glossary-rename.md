---
"@jaybeeuu/agent-cortex": minor
---

The grill pair now splits the way upstream does, and the glossary convention is renamed.

`grilling` carries the interview method: a design tree worked in rounds, the frontier of answerable
questions per round, each question numbered with a recommended answer worded so "yes" accepts it,
and every fact the environment can answer found by a dispatched sub-agent instead of asked of the
user. It also carries the bead-completion rule that `grill-me` used to hold.

`domain-modeling` carries the documentation half — challenging terms, updating `GLOSSARY.md` inline,
and offering ADRs only when a decision is hard to reverse, surprising without context, and the
result of a real trade-off — with `GLOSSARY-FORMAT.md` and `ADR-FORMAT.md` beside it. The old
`grill-with-docs/REFERENCE.md` is gone; these two files replace it.

`grill-me` and `grill-with-docs` stay as the entry points: each is a short stub that names the skill
it loads by `{{PATH:...}}`, so one phrase still routes to one skill. Both stubs, and `grill-with-docs`
in the `ralph-plan` agent, now name `GLOSSARY.md` and `GLOSSARY-MAP.md` rather than `CONTEXT.md` and
`CONTEXT-MAP.md`.
