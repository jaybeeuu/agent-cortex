# AGENTS.md

Instructions for agents working on this repository. Each rule below is stated once; `## Docs`
links the page that carries its reasoning.

## What This Repo Is

A personal collection of custom agents, skills, PI extensions and Claude hooks, shipped to pi and
Claude Code. It publishes to npm as `@jaybeeuu/agent-cortex`, installs into `~/.agent-cortex/`, and is then
used by other projects on other machines: the installed package, not this checkout, is the thing
being designed, so every rule must hold on an arbitrary machine.

## Decisions are generic, not local

- A rule belongs in shipped code (`skills/`, `agents/`, `extensions/`, `hooks/`, `bin/`, `lib/`)
  only when it is true on an arbitrary machine. Facts about *this* checkout — branch bases, merge
  method, signature rules, required checks, release mechanics — belong in `AGENTS.md`, `docs/`, or
  the tracker; evidence from this repository is a sample, not the specification. A one-off
  instruction for this checkout — "merge these PRs now", "rebase that branch" — never becomes
  shipped policy unless the owner says the policy itself should change.
- Never hardcode a path, hostname, harness version, or CI provider into shipped code. Read it from
  the environment, or make it configuration with a documented default.
- A check that only passes because this checkout is present is not a check. Stage an install and
  exercise the artefact outside the repo (`--output <dir>`, `test/pi-extensions-load.test.mjs`).
- Fork a behaviour that cannot be made generic at install time, through the `{{CAPABILITY:...}}` /
  `{{PATH:...}}` token grammar, and record why the fork exists.

## Structure

The shipped surface is `skills/`, `agents/`, `extensions/`, `hooks/`, `bin/` + `scripts/`, and
`docs/`. `README.md` carries the directory tree.

## Release

Use `pnpm changeset` for every version bump; never edit a version by hand. Each package a changeset
names must match a workspace `name` exactly, scope included, and each release must carry a type the
check parses — `major`, `minor`, `patch` or `none`. `style-versioning` owns the workflow, and
`CHANGELOG.md` is generated.

## Coding Conventions

- **Landing method**: pull requests are squash-merged; merge commits are disabled and `main` requires linear history, so a branch's own commit shape never reaches `main`. Why squash is the only signed landing path: `docs/commit-signing.md`.
- **Stacked PRs are permitted** only when the same order is a bead edge (`bd dep add <waiting> <blocked-on>`): the bead graph is the ordering source of truth and the branch base is delivery detail. A stack merged out of order shows phantom conflicts — rebase onto the base branch, never merge.
- **Mid-branch sync**: rebase your own unmerged branch onto its base (`main`, or `epic/<id>` inside an epic), never merge the base in, and force-push with `--force-with-lease`. Scope and the never-rebase list: `git-workflow` rule 6.
- **Never block the main thread**: tooling code in `bin/`, `scripts/`, `lib/`, `hooks/`, and `test/` is async — no `*Sync` function; skill-owned scripts (`skills/*/scripts`) and `extensions/` are the remaining sync surfaces (`scripts/check-no-sync.mjs`).
- **Temp workspaces in tests** come from `createTempRoot()` in `test/helpers/temp-root.mjs`, never `mkdtemp(tmpdir())`; it removes the whole root in a file-level `after()` hook so an early throw cannot leak.
- **Generic tooling helpers live in `scripts/lib/`**; tooling code imports them from there instead of redefining them inline.
- **`scripts/` is a runtime asset, not just build tooling**: the `package.json` `files` whitelist must include it because `bin/agent-cortex.mjs` and the installers import it; failure story: `docs/dev-loop.md`.

## Skill Conventions

- **Skills are portable, not repo documentation** — `skills/` and repo-local `.agents/skills/` carry general practice and the author's portable preferences, never this repository's configuration. Create a skill with the `write-a-skill` skill, refactor one with `refactor-skill`; the anatomy, naming, grouping and token rules: `docs/skills/skill-anatomy.md`.
- Add a utility script to `scripts/` when an operation is deterministic and would otherwise be regenerated each time; a `skills/<group>/<name>/` directory with no `SKILL.md` is not tooling (`docs/dev-loop.md`).
- **`report.mjs` searches the filesystem twice through recorded forks** — rationale: `docs/harness-forks.md` (_`report.mjs` filesystem searches_).
- **`review-pr` presents its report from a per-harness guide** — rationale: `docs/harness-forks.md` (_`review-pr` report presentation_).

## Agent Conventions

- Agents live in composable `<name>/` directories: a shared `agent.md` body, one authored `tools.json` tool set rendered into both harnesses, and per-harness `pi/` and `claude/` directories; keep orchestration logic in the agent file and extract shared per-task workflow into a skill so it can be reused (e.g. ralph delegates stage execution to `run-pipeline-stage`). Spec: `agents/README.md`.
- `agent-cortex install claude` and `agent-cortex install pi` materialise each harness; `--output <dir>` stages without registering. What each installer writes: `docs/dev-loop.md`.
- The planner ↔ ralph peer channel, the post-merge watch and ralph's idle watch are install-time forks of `{{CAPABILITY:peer_send}}`, `{{CAPABILITY:peer_list}}`, `{{CAPABILITY:post_merge_watch}}` and `{{CAPABILITY:idle_watch}}`; ralph's idle watch has two model-callable mechanisms, so its row is also named in ralph's per-harness `tools` lists — rule: `agents/ralph/agent.md` (`## Idle watch`), detail: `skills/workflow/ralph/REFERENCE.md` (`## Idle Watch`), rationale: `docs/harness-forks.md`.

## PI Extension Conventions

- One subdirectory per extension in `extensions/`, each holding `index.ts` (entrypoint) and `README.md` (usage).
- Keep extensions lightweight: no internal LLM calls. Extensions observe events and provide commands — they should not add token overhead.
- Register CLI flags from the extension factory (load time), never from a `session_start` handler, or PI rejects the flag with `Unknown option`.
- Extensions that persist data write to `~/.pi/agent-cortex/` (global, cross-project) and tag records with the project path for per-project slicing.
- Reference pi as `import type` only, carrying `@earendil-works/pi-*` as a `devDependency` pinned to the version `pi --version` reports.
- PI extensions with Claude Code equivalents are ported to `hooks/claude/`; the port/reject audit with rationale lives in `docs/claude-hooks.md`.

## Task tracking

This project uses **bd (beads)**: run `bd prime` at the start of each session; the `bd-tool` skill
carries the command reference. An idea is a `kind:idea` bead, and it is always `execution:hitl`.

Operational state — progress, what a stage learned, the decisions taken, and the branch, PR, commit
or worktree refs — lives in bead fields, never in a scratch file. Durable, committable documents
stay files, because they are reviewed, diffed and versioned as text.

## Docs

- `docs/user-preferences.md` — the author's personal tooling preferences; read it before a tooling or workflow decision.
- `docs/CONTEXT.md` — the glossary of the shipped vocabulary.
- `docs/dev-loop.md` — refresh the installed runtime, and what each installer writes.
- `docs/harness-forks.md` — the install-time fork rationale.
- `docs/claude-hooks.md` — the hook port/reject audit.
- `docs/commit-signing.md` — why squash is the only landing path that signs.
- `docs/skills/skill-anatomy.md` — skill anatomy, naming and grouping.
- `agents/README.md` — the composable agent spec.

## Do not add these

| Retired | Why |
| --- | --- |
| Describing the directory layout | The agent reads the repo; `README.md` carries the tree. |
| Restating the bd command list | `bd prime` carries it. |
| Restating what a linter, check or test enforces | The check already fails on its own; state the rule it encodes. |
| IMPORTANT or ALL-CAPS emphasis | It does not change behaviour; write the rule plainly. |
| Architecture overview prose | The code is the description. |
