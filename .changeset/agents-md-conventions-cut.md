---
"@jaybeeuu/agent-cortex": none
---

Cut the `## Coding Conventions`, `## Skill Conventions` and `## Agent Conventions` sections of
`AGENTS.md` from 105 lines / 1 641 words to 99 lines / 1 156 words. Each rule stays one line; the
detail it carried moved into the docs those sections already link.

`docs/dev-loop.md` gains the `scripts/` runtime-asset whitelist failure story and the rule that a
skill directory with no `SKILL.md` is not tooling. `docs/skills/skill-anatomy.md` (`Naming and
grouping`, `Tool references`) gains the six-group ownership table and the path-token rule.
`docs/harness-forks.md` gains the `report.mjs` filesystem-search fork rationale. No rule was
deleted without a home.
