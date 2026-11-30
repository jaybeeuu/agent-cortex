---
"@jaybeeuu/agent-cortex": patch
---

The shipped skill anatomy gains a **Naming and grouping** section: a skill's name and its group
name the subject the skill is about, never the stage that fires it, and the section carries the test
a reader applies — "does this name still describe the skill when a different stage calls it?"
`AGENTS.md` gains this repository's six-group table and two settled examples, `retro` and
`scan-secrets`. One existing convention line stated the opposite rule, that a skill sits in the group
that owns its trigger, so it is rewritten rather than duplicated.
