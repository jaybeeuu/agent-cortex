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

- **Landing method**: pull requests are squash-merged; merge commits are disabled and `main` requires linear history, so a branch's own commit shape never reaches `main`. Why squash is the only landing path that produces a signed commit: `docs/commit-signing.md`.
- **Stacked PRs are permitted**, and the dependency must also be a bead edge: a branch may base on another branch, but only when the same order is recorded with `bd dep add <waiting> <blocked-on>`, so the bead graph stays the ordering source of truth and the branch base is only a delivery detail. A stack with no such edge is still a mistake. A stack merged out of order shows phantom conflicts on byte-identical content; rebase it onto the base branch, never merge.
- **Mid-branch sync**: rebase your own unmerged branch onto its base — `main`, or `epic/<id>` for a branch inside an epic — never merge the base in, and force-push with `--force-with-lease`. Scope and the never-rebase list: `git-workflow` rule 6.
- **Never block the main thread**: tooling code in `bin/`, `scripts/`, `lib/`, `hooks/`, and `test/` is async, so no `*Sync` function — `scripts/check-no-sync.mjs` runs in `pnpm lint`. Skill-owned scripts (`skills/*/scripts`) and `extensions/` are the remaining sync surfaces.
- **Temp workspaces in tests** come from `createTempRoot()` in `test/helpers/temp-root.mjs`, never `mkdtemp(tmpdir())` — it removes the whole root from a file-level `after()` hook, so a test that throws early cannot leak its workspace.
- **Generic tooling helpers live in `scripts/lib/`**, and tooling code imports them from there instead of redefining them inline.
- **`scripts/` is a runtime asset, not just build tooling**: `bin/agent-cortex.mjs` and the installers import it, so the `package.json` `files` whitelist must include it, or published installs and `migrate` break while every local run stays green.

## Skill Conventions

- **Skills are portable, not repo documentation.** `skills/` installs onto arbitrary machines, so it carries general practice and the author's portable preferences, never this repository's configuration. Repo-local `.agents/skills/` follows the same rule.
- `SKILL.md` needs YAML front matter with `name` and `description`. `description` is ≤1024 characters: first sentence what it does, second "Use when…". Keep the file near the ~150-line target and overflow into purpose-named support files.
- A skill's group and its name prefix name the subject, never the moment the skill fires; names are kebab-case. The rule, and how to place a new skill: `docs/skills/skill-anatomy.md` (_Naming and grouping_).
- The six groups own: `engineering/` the coding loop, its instruments and the practice they improve; `planning/` scope, spec and decomposition; `productivity/` workflow tooling an agent reaches for by itself; `review/` auditing the work produced and the practice followed; `style/` conventions and standards for code and prose; `workflow/` orchestration and pipeline machinery.
- A skill names a document it reads, or a bundled script it runs, with a `{{PATH:...}}` token, never a repo-relative path and never a filesystem search. The token map's `docs/` and `scripts/lib/` entries are exactly the files an install ships.
- Add a utility script to `scripts/` when an operation is deterministic and would otherwise be regenerated each time. A `skills/<group>/<name>/` directory with no `SKILL.md` is not tooling: both installers skip it silently, and `pnpm check:skills` does not flag it, because that check scans `SKILL.md` files only.
- **`report.mjs` searches the filesystem twice, and both searches are recorded forks**, because an install puts these files at a different depth from the authored tree — pi keeps `skills/<group>/<name>/`, claude flattens it to `skills/<name>/`. `locateWriter` walks up from the script's own path for `scripts/lib/feedback.mjs`, which it imports at run time: an authored specifier is resolved by node, not by the composer, so no token can substitute it, and the `feedback_writer` and `feedback_writer_scalar` `paths` rows exist only to ship that module and `scripts/lib/yaml-scalar.mjs` — a second renderer, or a second copy of the shared module, is the drift they prevent. `vocabularyMarkdown` walks up for `review-defects/SKILL.md` and parses its table at run time: a token renders one install's path at install time, while the walk also reaches the copy `test/review-report.test.mjs` vendors into a temp root, and one vocabulary file serves the authored tree, both installs and that copy.

## Agent Conventions

- Agents live in composable `<name>/` directories: a shared `agent.md` body, one authored `tools.json` tool set, and per-harness `pi/` and `claude/` directories. The tool set is behaviour, authored once and rendered into both harnesses; the guard is `test/agent-tool-coverage.test.mjs`. Spec: `agents/README.md`.
- `agent-cortex install claude` and `agent-cortex install pi` materialise each harness; `--output <dir>` stages without registering. What each installer writes: `docs/dev-loop.md`.
- Keep orchestration logic in the agent file; extract shared per-task workflow into a skill so it can be reused (e.g. ralph delegates per-task stage execution to `run-pipeline-stage`).
- The planner ↔ ralph peer channel, the post-merge watch and ralph's idle watch are install-time forks of `{{CAPABILITY:peer_send}}`, `{{CAPABILITY:peer_list}}`, `{{CAPABILITY:post_merge_watch}}` and `{{CAPABILITY:idle_watch}}`: `docs/harness-forks.md`.
- ralph's idle watch has two mechanisms, and both are model-callable tools, so the row is also named in ralph's per-harness `tools` lists — a mechanism left out of that list is one the model cannot call, which would leave the policy as prose it cannot act on. The policy is authored once in `agents/ralph/agent.md` (`## Idle watch`) with the detail in `skills/workflow/ralph/REFERENCE.md` (`## Idle Watch`), and the shared text states only what both mechanisms do — the session resumes, the check runs again, only a changed answer resumes it — never a call shape. The no-watcher fallback is plain prose in its own subsection, so both renders keep it. It states no bound: ralph arms the watch at startup, and arms it again whenever a wake finds it gone. `test/capability-map.test.mjs` holds the `idle_watch` row and ralph's per-harness `tools` lists; `test/ralph-idle-watch-render.test.mjs` stages both installs to prove the fork.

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
