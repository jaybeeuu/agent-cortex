# Skill Anatomy

This document is the **canonical skill anatomy** for `agent-cortex` skills.
Use it as the source of truth for `SKILL.md` structure, language, and review quality gates.

## Front-matter spec

Required fields:
- `name`: kebab-case skill identifier.
- `description`: max 1024 characters.

Frontmatter is machine-validated: `pnpm lint` runs `check:skills`, which fails on a
frontmatter block that would make pi silently drop the skill.

Optional fields:
- `argument-hint`: input prompt shown to users at invocation.
- `disable-model-invocation`: hides the skill from automatic model routing; explicit
  `/skill-name` invocation still works. Set it when the danger is a fuzzy description
  match, e.g. a skill whose steps are destructive. Preserved and honoured by pi and
  Claude Code. See `docs/research/disable-model-invocation.md`.

## Naming and grouping

A skill's name and its group both say what the skill is **about**, never when it fires.

- Name the subject. A name taken from the moment a skill fires ages badly, because the moment
  changes and the subject does not: a skill named for `review` describes a third of its use once a
  commit hook and a style check call it too.
- Group by the subject. The directory a skill sits in names the part of the work it belongs to, so a
  skill that improves the practice stays with the practice even when a pipeline stage fires it.
- Share a prefix where it groups related skills. `style-code` and `style-tests` read as one family,
  and a skill with no siblings takes a plain subject name.

The six groups own:

| Group | Owns |
|---|---|
| `engineering/` | the coding loop, its instruments and the practice they improve |
| `planning/` | scope, spec and decomposition |
| `productivity/` | workflow tooling an agent reaches for by itself |
| `review/` | auditing the work produced and the practice followed |
| `style/` | conventions and standards for code and prose |
| `workflow/` | orchestration and pipeline machinery |

Test a name before you commit it: **does this name still describe the skill when a different stage
calls it?** If another caller would force a rename, the name describes the caller and not the
skill: rename it now.

The prefix rule has real exceptions, so treat a prefix as a consequence of the subject test and
never as a requirement. A name may come from a caller when that caller is the subject: a skill about
the review practice itself keeps its `review-` prefix in whichever group it sits, because the review
is what it is about and not merely the moment it runs.

Two settled placement decisions follow from the subject test. `retro` belongs in
`engineering/retro`, beside `tdd` and `implement-task`, because it improves the practice and the
pipeline stage that fires it does not make it a review skill (the directory move is its own
change). `scan-secrets` left `review/` for `engineering/` because the secret scan is a pre-commit
instrument that review happens to call.

## Description format rules

- Target ≤200 characters even though max is 1024.
- Write in third-person declarative voice.
- Sentence 1: what the skill does.
- Sentence 2: starts with `Use when ...`.
- Include 2-4 natural user trigger phrases (quoted) such as "diagnose this" or "something is broken".
- Prefer user vocabulary over internal jargon.

## Voice and tone rules

- Write the body in imperative second-person: "Run X", "Check Y", "Report Z".
- Use positive framing; reserve "do not" only for hard safety/correctness boundaries.
- Add one rationale sentence for non-obvious rules so behavior generalizes in novel cases.
- Avoid ALL-CAPS emphasis.

## Tool references

Reference agent tools by token, never by a hardcoded harness-specific name such as `bash`,
`task`, or `read_agent`. A capability token is the capability's canonical authoring name
prefixed with `CAPABILITY:` and wrapped in doubled curly braces — two `{` before it and two
`}` after it. The wrapper is literal syntax: installers match it and substitute the per-harness
name from `token-map.json` at install time. Add any new capability to the map's `capabilities`
section in the same change. A `CAPABILITY` key that the map does not carry is a hard error.

Installers substitute three token types only: `CAPABILITY`, `PATH` and `SECTION`. A token of any
other type stays in the text, so it reaches the harness as literal prose. `TOOL` was the earlier
name of the `CAPABILITY` type, so a skill that still writes it installs with the token intact and
names no tool: rename the type to `CAPABILITY`. See `token-map.README.md` for the full authoring
rules.

A skill names a document it reads, or a bundled script it runs, with a `PATH` token wrapped the same
way, never a repo-relative path and never a filesystem search. The token map's `docs/` and
`scripts/lib/` entries are exactly the files an install ships.

## Required sections

Every skill must include:
1. `## When to use`
2. `## Workflow` (numbered steps)
3. `## Verification checklist` (`- [ ]` items)

### Reference skills

A skill whose body **is** reference — definitions, rules and levers consulted on demand rather than
a procedure carried out in order — omits `## Workflow` and groups its body into purpose-named
sections instead. It keeps `## When to use` and `## Verification checklist`, because both still
carry a decision: when the material is worth loading, and how a reader confirms they applied it.
`writing-for-agents`, `review-defects` and `prioritise` are the worked examples.

A numbered workflow invented for such a skill is worse than none: it implies an order the material
does not have, and a reader follows the wrong branch of it. An entry-point skill that only names
another skill it loads omits both `## Workflow` and the checklist — `grill-me` is the worked example.

## Optional sections

For each optional section, define **what it is**, include an **example snippet**, and state **when to include** and **when to omit**.

| Section | What it is | Example snippet | When to include | When to omit |
|---|---|---|---|---|
| `When NOT to use` | Explicit out-of-scope invocation boundaries | `- When NOT to use: single-line typo fixes with no process risk.` | Skills with similar neighbors where invocation precision matters | Truly unique one-purpose utility skills |
| `Red Flags` | Detectable anti-patterns the agent should self-correct during execution | `- Red flag: skipping boundary validation to save time.` | Discipline-enforcement skills (security, TDD, review) | Simple utility wrappers |
| `Common Rationalizations` | Excuses models use to skip process with rebuttals | `| "This is small" | Small changes still need invariants checked. |` | Process-critical skills where shortcut pressure is common | Mechanical one-step skills |
| `Philosophy / rationale` | Why the method exists and what trade-offs it protects | `- We front-load validation because downstream rollback cost is higher.` | Opinionated skills expected to handle novel variants | Purely mechanical instructions |
| `Phase-gate checklists` | Mid-workflow gates that must pass before proceeding | `- [ ] Phase 1 complete: baseline tests captured.` | Multi-phase workflows (3+ distinct phases) | Linear single-phase tasks |
| `See Also` | Explicit handoff to another skill for a real sub-task: a relative link to its `SKILL.md` plus the reason to load it | `- [scan-secrets](../../engineering/scan-secrets/SKILL.md) — run before committing.` | Another skill owns a sub-domain better than restating it | Self-contained skills |
| `Examples` | Full worked sample of expected outcome/output | `- Input: ... Output: ...` | Any non-trivial output contract | Trivially self-evident skills |
| `Workflow diagrams` | Inline ASCII diagram showing step flow and decision points | Fenced block of `[Box]`, `|`, `-`, `>`, `v` arrows, e.g. `[Start] --> [Validate] --> [Run]` | Multi-step or branching workflows where a glanceable flow improves comprehension | Simple linear workflows already clear from numbered steps |

`## See Also` entries are one-line handoffs: a relative link to the related skill's `SKILL.md`, an
em-dash, and the reason a reader of this skill would load that one. A bare skill name leaves the
reader guessing whether the link matters; the reason is what turns a link list into routing.

Write the path against the authored tree (`../../<group>/<skill>/SKILL.md` from a skill directory).
The Claude Code installer flattens skills and rewrites these targets at copy time, so a hand-written
link that resolves here resolves in both install layouts. List only genuine handoffs — inline calls
inside `## Workflow` already cover skills used as a step, and `using-agent-skills` already maps the
whole corpus, so a duplicate entry adds noise.

## Workflow diagram style guide

When a skill includes a workflow diagram, follow these rules so it renders
reliably in any CLI:

- **ASCII only** — never Mermaid, images, or unicode box-drawing characters.
  Keep to `|`, `-`, `>`, `+`, and `v`.
- **Fenced block** — wrap the diagram in a fenced code block so monospace is
  preserved.
- **At most 80 characters per line** — narrow enough for terminal-width readers.
- **Short box labels** — imperative verbs or nouns (e.g. `[Validate scope]`),
  never full sentences.
- **Read left-to-right, top-down** — prefer one branch level over dense joins.
- **Mirror the numbered workflow** — the diagram is a glanceable summary of the
  `## Workflow` steps, never a source of truth that contradicts them.

## Section ordering

### When to use

State concrete invocation triggers using natural language phrases users actually type.

### When NOT to use

Place this section immediately after `When to use` whenever present.

### Workflow

Provide ordered, deterministic steps with observable outcomes.

### Verification checklist

Provide completion gates that are testable and stage-scoped.

## File layout and progressive disclosure

- Target ~150 lines for `SKILL.md`. `style-tests` deliberately sits at the top of that range rather
  than splitting — its principles must load automatically with the skill.
- Split long docs into purpose-named support files:
  - `EXAMPLES.md` for worked examples.
  - `FORMAT.md` for schemas/templates.
  - `REFERENCE.md` for rare edge cases.
- Use slash-command references when another skill should be invoked.

## Acceptance criteria checklist

A skill passes anatomy review when:
- [ ] Front matter uses required fields and valid description format.
- [ ] Name and group describe the subject, not the stage that fires the skill.
- [ ] Tool references use doubled-brace `CAPABILITY:` tokens, not hardcoded tool names.
- [ ] Required sections exist and follow canonical ordering.
- [ ] Optional sections (if present) include what/when/example guidance.
- [ ] `See Also` entries link the target `SKILL.md` relatively and state why to load it.
- [ ] Workflow diagrams (if present) are ASCII-only and follow the workflow diagram style guide.
- [ ] Verification checklist contains concrete, machine-checkable items.
- [ ] Supporting docs are split by purpose when `SKILL.md` would exceed ~150 lines.

## Annotated template

```md
---
name: skill-name
description: This skill performs a specific capability. Use when a user asks for a matching workflow such as "triage this", "investigate this", or "prepare a handoff".
argument-hint: Optional prompt shown to users when extra input is needed.
disable-model-invocation: false
---

# Skill Name

## When to use

- Trigger phrases users actually say, e.g. "triage this failure".
- Include 2-4 concrete patterns.

## When NOT to use

- Out-of-scope cases that should route elsewhere.

## Workflow

1. Gather required context and validate scope boundaries.
2. Reject early with the reason when validation fails; otherwise continue.
3. Execute deterministic steps in order, recording key decisions.
4. Produce the required output artifact or terminal response.

Workflow at a glance (include only when the flow branches):

              [Trigger]
                  |
                  v
          [Gather context]
                  |
                  v
          [Validate scope] --(invalid)--> [Reject early]
                  |
              (valid)
                  v
      [Run deterministic steps]
                  |
                  v
      [Produce output artifact]

## Red Flags

- Red flag: skipping validation of unknown external input.

## Common Rationalizations

| Rationalization | Rebuttal |
|---|---|
| "This is too small for process" | Process protects against regressions regardless of size. |

## Philosophy / rationale

- We optimize for explicit boundaries because they reduce rework and improve reliability.

## Phase-gate checklist

- [ ] Phase 1 complete and baseline checks captured.
- [ ] Phase 2 complete and contract validation passed.

## See Also

- [scan-secrets](../../engineering/scan-secrets/SKILL.md) — run before committing any externally exposed change.

## Examples

Input: "Investigate this flaky suite"
Output: concise root-cause summary, failing tests list, and next action.

## Verification checklist

- [ ] Output matches requested format.
- [ ] Required tests/lints were run and results recorded.
- [ ] No unrelated files were changed.
```
