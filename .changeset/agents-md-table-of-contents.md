---
"@jaybeeuu/agent-cortex": none
---

`AGENTS.md` is cut from 353 lines / 3 605 words to 142 lines / 1 601 words, about 2 700 tokens
instead of about 5 400. The file becomes a table of contents: the rules stay, and each one points at
the page, skill, check or test that carries its reasoning.

`## Structure` becomes a two-line statement of the shipped surface, `## Versioning` and `## Changelog`
merge into a four-line `## Release`, `## Task tracking` drops its command cheatsheet and label
mechanics, `## Skill Conventions` drops the bullets that restate a check, and `## Coding Conventions`
compresses to one line per rule. `## Agent Conventions` collapses the planner ↔ ralph peer channel and
the post-merge watch to one line each, both linking `docs/harness-forks.md`, and summarises the
composable agent layout and the two installers against `agents/README.md` and `docs/dev-loop.md`.

Two sections are new. `## Docs` is the index of pages the rules point at. `## Do not add these` is a
short table of retired guidance, so deleted content is not quietly re-added.

The file is repository documentation only: it is not in the published `files` list, no installer
copies it and nothing installed reads it. Nothing installed changes, which is why the release type is
`none`.
