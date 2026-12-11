---
"@jaybeeuu/agent-cortex": none
---

`AGENTS.md` is cut from 353 lines / 3 605 words to 103 lines / 1 585 words, about 2 700 tokens
instead of about 5 400. The file becomes a table of contents: the rules stay, and each one points at
the page, skill, check or test that carries its reasoning.

`## Structure` becomes a two-line statement of the shipped surface, `## Versioning` and `## Changelog`
merge into a four-line `## Release`, `## Task tracking` drops its command cheatsheet and label
mechanics, `## Skill Conventions` drops the bullets that restate a check, and `## Coding Conventions`
compresses to one line per rule. `## Agent Conventions` collapses the planner ↔ ralph peer channel and
the post-merge watch to one line each, both linking `docs/harness-forks.md`, and summarises the
composable agent layout and the two installers against `agents/README.md` and `docs/dev-loop.md`.

`## What This Repo Is` and `## Decisions are generic, not local` state the installed-package
principle once, and keep only the bullets that act on it. `## PI Extension Conventions` keeps its four
rules and drops the three enforcement recaps. `## User preferences` becomes one line in `## Docs`,
and the rule that operational state lives in bead fields survives in `## Task tracking`.

Two sections are new. `## Docs` is the index of pages the rules point at. `## Do not add these` is a
short table of retired guidance, so deleted content is not quietly re-added.

Four rules that landed on `main` while this branch was open are kept in compressed form: stacked PRs
must also be a `bd dep add` edge, `report.mjs` searches the filesystem twice through `locateWriter`
and `vocabularyMarkdown`, and an install ships `scripts/lib/` modules as well as its `docs/`.

The file is repository documentation only: it is not in the published `files` list, no installer
copies it and nothing installed reads it. Nothing installed changes, which is why the release type is
`none`.
