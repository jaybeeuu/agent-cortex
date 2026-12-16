# Create Task — Reference

Detail behind `skills/planning/create-task/SKILL.md`. The script (`scripts/create-chores.mjs`) is the source of truth for this contract; this document mirrors it for verification.

## Script invocation

```
node <skill-scripts>/create-chores.mjs --parent <bead-id> [--priority <0-4>]
```

- Reads `<skill>/pipeline.json`, which is mirrored by `<skill>/pipeline.formula.json` (the bd formula), and picks one of two paths per run:
  - **pour** — when a `pipeline.formula.json` exists under `.beads/formulas/` at or above the working directory *and* the parent has no stage chore yet. One `bd mol pour pipeline` creates every stage chore with its labels and stage-to-stage edges, then each step is reparented onto the parent (`bd update <step> --parent <parent>`, one call per step) and the inert molecule root is deleted (`bd delete <root> --force`). The pour record is noted on the parent bead.
  - **per-stage** — the loop: one `bd create` per missing stage chore and one `bd dep add` per missing edge. Used when the formula is absent (an older install, or a project whose installer has not run since) and when the parent already has stage chores.

  stderr states once which path ran. A pour that cannot finish hands over to the per-stage path, so a missing or unusable formula never fails an expansion.
- `agent-cortex install pi` / `install claude` copy the formula to `<project>/.beads/formulas/pipeline.formula.json` (the filename is the formula id) and say in their output that the copy is an untracked file. A project with no `.beads/` is reported and the install continues.
- Prints a JSON object mapping each task stage ID to its chore bead ID. When the expanded task's parent is a `feature` bead, it also includes `featurePrReview`, `post-merge`, and `housekeeping` for the feature-level chores; a standalone task has only its stage keys.
- Expands a bead that already exists — it never creates a parent.
- **Idempotent**: it reads the task's children (`bd children <task-id> --json`) and adopts an existing child by its `stage:<id>` label. When the task belongs to a feature it also reads the feature's children and adopts `lifecycle:feature-pr`, `lifecycle:post-merge`, and `lifecycle:housekeeping`, creating only what is missing. Deps that are already wired are skipped. A re-run on an expanded task creates nothing and prints the same mapping, so re-running after a failed expansion is the recovery path. Convergence is not inherited from the pour — a second pour duplicates the whole tree silently — so a stage chore's existence is what suppresses the pour, not the parent's pour record.
- Adoption ignores bead status and reads only labels: a chore a later stage already closed is still adopted and reprinted in the mapping, which keeps a re-run convergent instead of creating a duplicate. When a role label appears twice under one parent the first-listed child wins. Adoption is scoped to that parent's children and keyed on labels, never titles, so a stray chore from another bead is never adopted.

**One chore per stage, even on partial failure.** A pour that fails is rolled back as far as bd
allows. A step the rollback could not delete keeps the `stage:<id>` label the formula gave it, so
the loop adopts it under that role instead of creating a second chore for the stage. A failure after
a reparent therefore leaves a tree that still holds exactly one chore per stage — across the whole
tracker, not only under the parent. This is the invariant a change to either path must preserve.

The one state that breaks it is a survivor whose delete *and* move are both refused. That step stays
under the molecule root, where `bd children <parent-id>` cannot see it, so the run names its id and
the `bd update <step> --parent <parent>` command that finishes the tree. Re-running the expansion
before that command runs pours a second molecule. Only a workspace-wide `stage:*` label scan would
cover it, and this route deliberately does not do one.

## Stage chore beads

One per task stage in `pipeline.json` (currently `code`, `verify`, `review-behaviour`, `review-quality`, `review-tests`, `review-security`, `review-coordinator`, `document`, `integrate`):

- **Type**: `chore`
- **Title**: `[<parent-id>] <stage title>` (e.g. `[abc-123] Code`)
- **Description**: the stage's `description` text, carried verbatim. Expansion stores it and does nothing else with it: it never substitutes the `<ralph-scripts>` placeholder and never runs the backticked `node …` command inside it. Treat a description as text for the stage worker to read, never as something expansion acts on.
- **Labels**: `stage:<id>` (e.g. `stage:code`, `stage:verify`, `stage:integrate`)
- **Dependencies**: `parent-child` to the implementation task bead; `blocks` between stages per each stage's `dependsOn` (the script requires `dependsOn` targets to appear earlier in `pipeline.json`)

A task has **no** PR gate, post-merge, or housekeeping chore, and its `document` chore is followed by
`integrate` rather than a human gate. The `integrate` chore rebases `task/<task-id>` onto
`feature/<feature-id>`, merges it, and closes the task through `close-settled-parent.mjs`.

## Feature-level chores

When the expanded task's parent is a `feature` bead, the same script invocation ensures exactly
three feature-level children under the feature, idempotently:

- **Gate (`featurePrReview`)** — type `task`, title `[<feature-id>] PR Review and Merge`, labels
  `execution:hitl,lifecycle:feature-pr`, created with `--no-inherit-labels` so it carries exactly
  one execution label. It depends (`blocks`) on **every implementation task under the feature**, so
  it unblocks only once every one of them is closed.
- **Post-merge check (`post-merge`)** — type `chore`, title `[<feature-id>] Post-merge check`,
  labels `execution:afk,stage:post-merge,lifecycle:post-merge`, blocked on the gate.
- **Housekeeping (`housekeeping`)** — type `chore`, title `[<feature-id>] Housekeeping`, labels
  `execution:afk,stage:housekeeping,lifecycle:housekeeping`, blocked on the gate.

The two settlement chores pass `--no-inherit-labels` and state `execution:afk` themselves, because
the feature bead is human-owned. Expanding a later task under the same feature adopts the existing
three by their lifecycle labels and adds the new task to the gate's blocking set, so nothing is
duplicated.

- **Parent contract**: the task being expanded must carry `execution:afk`. Stage chores inherit the
  task's labels, so a task labelled `execution:hitl` (or unlabelled) produces a chore tree that no
  executor routes. The script does not classify — it only checks the task's parent shape.
- **Purpose**: human review of the one feature PR (`feature/<feature-id>` → the default branch) once
  every implementation task under the feature is closed.

## Hierarchy

Ownership is `--parent` at create time; ordering is `bd dep add`. The full shape for a
workstream, from container down to stage chore:

| Level | Type | Execution | Created by | Ownership |
|---|---|---|---|---|
| Feature | `feature` | `execution:hitl` | `create-task` step 5 | — |
| Planning bead ("Plan: <feature title>") | `task` | `execution:hitl` | `create-task` step 6 | `--parent <feature>` |
| Impl task (one per deliverable) | `task` | `execution:afk` | `create-task` step 6 | `--parent <feature>` |
| Task stage chore (ends at `integrate`) | `chore` | inherited `execution:afk` | `create-chores.mjs` | `--parent <impl-task>` |
| Feature PR gate | `task` | `execution:hitl` | `create-chores.mjs` | `--parent <feature>`, `--no-inherit-labels` |
| Feature post-merge / housekeeping | `chore` | `execution:afk` | `create-chores.mjs` | `--parent <feature>`, `--no-inherit-labels` |

Task stage chores come from running `create-chores.mjs` once per impl task
(`--parent <impl-task>`), never against the feature itself — its parent must carry
`execution:afk`. The feature-level gate and settlement chores are created by that same
run under the feature bead, once per feature.

Every impl task depends on the planning bead (`bd dep add <impl-task> <planning-bead>`), so
`bd ready` withholds them until planning closes. Nothing aggregates a child's execution class
onto its parent: the container is human-owned because a person decides when it is done, and
each child states the class of its own work.

### Planning bead body

Cold-start ready — another person picks it up with no chat history:

```markdown
## What and why

The deliverable this feature produces and the problem it solves.

## Decisions already made

- Decision — rationale

## Open questions / risks

- Question — who answers it

## References

- Bead IDs, files, docs consulted

## Acceptance Criteria

- [ ] The user confirms planning is sufficient for this feature.
```

## Acceptance criteria template

`## Acceptance Criteria` is the whole spec a reviewer checks against, so write one criterion for
the behaviour the change adds and one for each boundary of the contract it touches. These are the
kinds of boundary a change can have — cover the ones this contract has, never all six by default:

| Kind | The question it answers |
|---|---|
| Floor and ceiling | What does a value at the minimum, past the maximum, or a non-integer where a count is required do? |
| Empty versus absent | Does an empty collection behave the same as a missing one? |
| Single-fire versus double-fire | What does a second event, or an action armed twice, do? |
| Ordering of two effects | Which effect happens first, and what does a partial run leave behind? |
| Failure path | What happens when the third party refuses, and what state survives? |
| Corrupt input | What does unparseable input do, and which conservative default does it fall back to? |

```markdown
## Acceptance Criteria

- [ ] `transferCredits` moves the amount between the two accounts and returns both new balances.
- [ ] A transfer of `0`, or one above the source balance, is refused and both balances stay unchanged.
- [ ] An empty transfer list is a no-op; a missing transfer list is an error.
- [ ] A transfer the ledger rejects leaves both balances unchanged and reports the ledger's reason.
- [ ] A transfer record with an unparseable amount is refused, so a corrupt input never moves funds.
```

The first row is the function criterion; the rest are boundaries — a ceiling, empty versus absent,
the failure path, and a corrupt input. A contract with a single path needs a single criterion:
`tdd` already states that you cannot test everything, so a table of six pasted into every bead is
a defect, not thoroughness.

## Current pipeline stages

Task stages (per implementation task):

| id | title | dependsOn |
|---|---|---|
| code | Code | — |
| verify | Verify | code |
| review-behaviour | Review behaviour | verify |
| review-quality | Review quality | verify |
| review-tests | Review tests | verify |
| review-security | Review security | verify |
| review-coordinator | Review coordinator | the four review lenses |
| document | Document | review-coordinator |
| integrate | Integrate | document |

Feature-level chores (per feature, under the feature bead): the `featurePrReview` gate blocked by
every implementation task under the feature, and `post-merge` and `housekeeping` blocked on that
gate. The two settlement chores become ready together when a human closes the gate; neither waits
on the other, so an inconclusive post-merge check cannot strand worktree reclamation.

`maxFixRounds: 4` — the maximum fix-retry rounds allowed for a stage's verify loop before the
pipeline settles. Adjust stages only in `pipeline.json`; the script and templates follow it.

## Stage templates

`templates/` holds one prompt skeleton per stage; a dispatcher fills one to compose that stage's
chore prompt. The REPORT contract is not defined here —
`skills/workflow/run-pipeline-stage/prompts/stage-runner.md` owns it and every template mirrors it.
Drift between the two fails silently: a worker that follows a drifted template emits a well-formed
block with keys no one reads, so routing stops at that stage. Drift has already broken routing
twice. Compare a template with the authority whenever either changes. The intended guard is a lint
parity check beside `scripts/check-skill-frontmatter.mjs`, not a test — a test here would assert on
file text, which is a content inventory, and `style-tests` bans that shape.
