# AGENTS.md

Instructions for agents working on this repository. Each rule below is stated once; `## Docs`
links the page that carries its reasoning.

## What This Repo Is

A personal collection of custom agents and skills, shipped to pi and Claude Code, plus PI
extensions and Claude hooks for enhancing the coding agent runtime.

This repository builds a **tool for installation on other machines**, not a service that runs here.
`agent-cortex` is published to npm, installed into `~/.agent-cortex/`, and then used by other
projects on other machines. Changes reach every install, so the installed package — not this
checkout — is the thing being designed.

## Decisions are generic, not local

Every command, skill, agent, extension, hook, and test ships to machines that do not have this
checkout, this branch layout, or this CI provider. Design against the installed artefact and the
consumer's environment, never against what happens to work here.

- A rule belongs in shipped code (`skills/`, `agents/`, `extensions/`, `hooks/`, `bin/`, `lib/`)
  only when it is true on an arbitrary machine. Facts about *this* checkout — branch bases, merge
  method, signature rules, required checks, release mechanics — belong in `AGENTS.md`, `docs/`, or
  the tracker.
- Never hardcode a path, hostname, harness version, or CI provider into shipped code. Read it from
  the environment, or make it configuration with a documented default.
- A check that only passes because this checkout is present is not a check. Stage an install and
  exercise the artefact outside the repo (`--output <dir>`, `test/pi-extensions-load.test.mjs`).
- When a behaviour cannot be made generic, fork it explicitly at install time through the
  `{{CAPABILITY:...}}` / `{{PATH:...}}` token grammar, and record why the fork exists.
- Evidence from this repository is a sample, not the specification. A one-off instruction for this
  checkout — "merge these PRs now", "rebase that branch" — never becomes shipped policy unless the
  owner says the policy itself should change.

## Structure

The shipped surface is `skills/`, `agents/`, `extensions/`, `hooks/`, `bin/` + `scripts/`, and
`docs/`. `README.md` carries the directory tree.

## Release

Use `pnpm changeset` for every version bump; never edit a version by hand. Each package a changeset
names must match a workspace `name` exactly, scope included, and each release must carry a type
`changeset version` parses — `major`, `minor`, `patch` or `none`; the Changeset check enforces both.
`style-versioning` owns the workflow, and `CHANGELOG.md` is generated.

## Coding Conventions

- **Landing method**: pull requests are squash-merged; merge commits are disabled and `main` requires linear history, so a branch's own commit shape never reaches `main`. Why squash is the only landing path that produces a signed commit: `docs/commit-signing.md`.
- **Mid-branch sync**: rebase your own unmerged branch onto its base — `main`, or `epic/<id>` for a branch inside an epic — never merge the base in, and force-push with `--force-with-lease`. An integration branch is the one thing you sync by merging the base in. Scope, the never-rebase list and the reasoning: `git-workflow` rule 6.
- **Never block the main thread**: tooling code in `bin/`, `scripts/`, `lib/`, `hooks/`, and `test/` is async, so no `*Sync` function — `scripts/check-no-sync.mjs` runs in `pnpm lint`. Skill-owned scripts (`skills/*/scripts`) and `extensions/` are the remaining sync surfaces.
- **Temp workspaces in tests** come from `createTempRoot()` in `test/helpers/temp-root.mjs`, never `mkdtemp(tmpdir())` — it removes the whole root from a file-level `after()` hook, so a test that throws early cannot leak its workspace.
- **Generic tooling helpers live in `scripts/lib/`**, and tooling code imports them from there instead of redefining them inline.
- **`scripts/` is a runtime asset, not just build tooling**: `bin/agent-cortex.mjs` and the installers import it, so the `package.json` `files` whitelist must include it, or published installs and `migrate` break while every local run stays green.

## Skill Conventions

- **Skills are portable, not repo documentation.** `skills/` installs onto arbitrary machines, so it carries general practice and the author's portable preferences, never this repository's configuration. Repo-local `.agents/skills/` follows the same rule.
- `SKILL.md` needs YAML front matter with `name` and `description`; `pnpm check:skills` fails a file without it. `description` is ≤1024 characters: first sentence what it does, second "Use when…". Keep the file near the ~150-line target and overflow into purpose-named support files.
- A skill's group and its name prefix name the subject, never the moment the skill fires; names are kebab-case. The six groups and the rule: `docs/skills/skill-anatomy.md` (_Naming and grouping_).
- A skill names a document it reads, or a bundled script it runs, with a `{{PATH:...}}` token, never a repo-relative path and never a filesystem search. The token map's `docs/` entries are exactly the documents an install ships.
- Add a utility script to `scripts/` when an operation is deterministic and would otherwise be regenerated each time.

## Agent Conventions

- Agents live in composable `<name>/` directories: a shared `agent.md` body, one authored `tools.json` tool set, and per-harness `pi/` and `claude/` directories. The tool set is behaviour, authored once and rendered into both harnesses; the guard is `test/agent-tool-coverage.test.mjs`. Spec: `agents/README.md`.
- `agent-cortex install claude` and `agent-cortex install pi` materialise each harness; `--output <dir>` stages without registering. What each installer writes: `docs/dev-loop.md`.
- Keep orchestration logic in the agent file; extract shared per-task workflow into a skill so it can be reused (e.g. ralph delegates per-task stage execution to `run-pipeline-stage`).
- The planner ↔ ralph peer channel is an install-time fork of `{{CAPABILITY:peer_send}}` and `{{CAPABILITY:peer_list}}`: `docs/harness-forks.md`.
- The post-merge watch is an install-time fork of `{{CAPABILITY:post_merge_watch}}`: `docs/harness-forks.md`.
- ralph's idle watch forks the same way, through the single row `{{CAPABILITY:idle_watch}}`:
  `idle_watch` (this package's own `idle-watch` extension, on pi) and Claude Code's built-in
  `ScheduleWakeup` (on claude). Unlike `post_merge_watch`, both values are model-callable tools, so the
  row is also named in ralph's per-harness `tools` lists — a mechanism left out of that list is one the
  model cannot call, which would leave the policy as prose it cannot act on. The policy is authored
  once in `agents/ralph/agent.md` (`## Idle watch`) with the detail in
  `skills/workflow/ralph/REFERENCE.md` (`## Idle Watch`), and the shared text states only what both
  mechanisms do — the session resumes, the check runs again, only a changed answer resumes it — never
  a call shape. It also states no bound: pi's watch is session-scoped with no tick limit while
  `ScheduleWakeup` spends a scheduled instant, so the shared rule is only that ralph arms the watch at
  startup and arms it again whenever a wake finds it gone. The no-watcher fallback is plain prose in
  its own subsection, so it survives both renders without naming a name that is absent there, and
  `test/ralph-idle-watch-render.test.mjs` stages both installs to prove the fork.

## PI Extension Conventions

- PI extensions live in `extensions/`, one subdirectory per extension.
- Each extension directory contains `index.ts` (entrypoint) and `README.md` (usage).
- Extensions are auto-discovered when the repo is installed as a PI package via `pi install`.
- Keep extensions lightweight: no internal LLM calls. Extensions observe events and provide
  commands — they should not add token overhead.
- Register CLI flags from the extension factory (load time), never from a `session_start`
  handler: PI matches parsed CLI flags against the extensions loaded at startup, so late
  registration makes the flag fail with `Unknown option`.
- Extensions that persist data should write to `~/.pi/agent-cortex/` (global, cross-project)
  and tag records with the project path for per-project slicing.
- Extensions reference pi as `import type` only, so each workspace carries `@earendil-works/pi-*`
  as a `devDependency` for `tsc` and nothing at runtime. Pin it to the pi version the CLI actually
  runs (`pi --version`), so `pnpm typecheck` checks the installed API. The guard is
  `extensions/agent-modes/index.test.ts`: its `ExtensionAPI` double is a complete literal, so a pi
  release that grows the interface fails `tsc` there. Add the member to the double — a cast such as
  `as unknown as ExtensionAPI` silently drops the check.
- PI extensions with Claude Code equivalents are ported to `hooks/claude/`; the port/reject
  audit with rationale lives in `docs/claude-hooks.md`.

## User preferences

Before making tooling or workflow decisions, read `docs/user-preferences.md` for the
user's personal development preferences (e.g. preferred package manager, tooling
choices). These preferences apply across all projects where this plugin is active.

## Task tracking

This project uses **bd (beads)**. Run `bd prime` at the start of each session; the `bd-tool` skill
carries the command reference. An idea is a `kind:idea` bead, and it is always `execution:hitl`.

Operational state — progress, what a stage learned, the decisions taken, and the branch, PR, commit
or worktree refs — lives in bead fields, never in a scratch file: `bd note` for the trail, the
bead's own status, and `bd provenance record` for refs. Durable, committable documents stay files,
because they are reviewed, diffed and versioned as text.

## Docs

- `docs/CONTEXT.md` — the glossary of the shipped vocabulary.
- `docs/user-preferences.md` — personal tooling preferences.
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
