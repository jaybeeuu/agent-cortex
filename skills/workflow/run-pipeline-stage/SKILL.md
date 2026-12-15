---
name: run-pipeline-stage
description: Execute a single pipeline stage for a bead (code, verify, review, document, integrate, post-merge, housekeeping) via its playbook and read-only routing, reporting the outcome in a fixed REPORT shape. Use when you want to "work through beads inline", "pick up a specific stage bead", or run one stage "without the full ralph orchestrator".
---

# Run Pipeline Stage

Stage beads (`stage:code`, `stage:verify`, the review lenses, `stage:document`, `stage:integrate`, `stage:post-merge`, `stage:housekeeping`, `stage:fix`) come from the pipeline definition in `skills/planning/create-task/pipeline.json`. Each implementation task owns the chain ending at `integrate`; `post-merge` and `housekeeping` are feature-level chores owned by the feature bead, not per-task children. This skill executes one stage and owns that bead's lifecycle: the runner that does the work appends its own notes, closes its own leaf execution bead on **both** outcomes, and builds its own remediation children when the stage fails. `housekeeping` and `post-merge` are the exceptions: `housekeeping` never closes its bead over a worktree the pruner did not remove, `post-merge` leaves its bead open when the merge's CI run failed or the check was inconclusive, and neither builds remediation children. The orchestrator dispatches and routes — it never edits or closes a leaf bead.

## When to use

- "Work through beads inline" instead of running a full ralph fleet.
- "Pick up a specific stage bead" and execute it to a REPORT.
- Re-run a stage after a `stage:fix` chore completes.
- Follow a stage's playbook discipline with the right stage skills — tests, style, security, documentation.

## When NOT to use

- Running many beads concurrently — that is the `ralph` skill.
- Creating or planning beads — use `create-task` or `plan`.
- Exploratory bead bookkeeping without a stage — that is `bd-tool`.

## Ownership split

| Actor | Owns |
|---|---|
| Stage runner (worker) | Trail entries through `scripts/trail-entry.mjs`, closing its leaf bead on both outcomes (`housekeeping` and `post-merge` excepted: each may leave its bead open), remediation children, the REPORT |
| Orchestrator (ralph or you) | Claim, dispatch, forward routing, the read-only cap backstop, the feature-level PR |

A leaf bead is the worker's record of what happened. The orchestrator reads it; it does not write it.

## Workflow

1. Run `bd prime` and hold the output; subagents can run it themselves if they need context.
2. If no bead was specified, run `bd ready` and ask the user which to work on.
3. Claim the bead with `bd update <id> --claim` — the bead, not the prompt, is the source of truth. Record a stage-start trail entry immediately (see _Trail Entries_).
4. Read the bead's `stage:*` label — it names the stage to execute.
5. Load the universal stage-runner prompt (`skills/workflow/run-pipeline-stage/prompts/stage-runner.md`) — it carries the lifecycle, remediation, and REPORT contract — populate `<stage>`, and read the matching playbook (`playbooks/<stage>.md`) for stage-specific rules.
6. Tag the stage — beads are the only status view:

```bash
bd tag <id> stage:<stage>
```

7. Dispatch one subagent per stage with the composed prompt — spawn it with {{CAPABILITY:task}}. The prompt already ends with the REPORT contract; never compose one without it. A session with no subagent tool cannot dispatch: stop and say so rather than substituting a backgrounded CLI run, which has no completion signal.
8. Verify the delivery against the worktree — `node scripts/lib/verify-worker-tree.mjs --worktree <abs-worktree> --base <base>` exits 0 only for a clean tree with a commit ahead of base. A worker whose REPORT claims `OUTCOME: SUCCESS` over a dirty tree has not delivered; re-dispatch it instead of advancing. `post-merge`, `housekeeping` and `integrate` change no files and deliver no commit, so skip this check for those three stages.
9. On the REPORT: route forward per _Routing_ below. Do **not** close the leaf bead — the worker closed it before reporting.

Each step leaves observable state — a claimed bead, a `stage:` tag, worker notes and a closed bead, a verified commit, and a REPORT that drives the next action.

## Routing (read-only)

The worker built anything this stage needed; routing picks up whatever `bd ready` returns.

| Stage complete | Condition | Next action |
| `code` | `OUTCOME: SUCCESS` | Dispatch the ready `stage:verify` chore |
| `verify` | `OUTCOME: SUCCESS` | Dispatch the ready review lens chores: `stage:review-behaviour`, `stage:review-quality`, `stage:review-tests`, `stage:review-security` |
| `review-behaviour` / `review-quality` / `review-tests` / `review-security` | `OUTCOME: SUCCESS` | Closing the last lens unblocks the ready `stage:review-coordinator` chore; dispatch it |
| `review-coordinator` | `OUTCOME: SUCCESS` | Dispatch the ready `stage:document` chore |
| `fix` | `OUTCOME: SUCCESS` | Dispatch the ready re-run chore that was blocked on the fix |
| `document` | `OUTCOME: SUCCESS` | Dispatch the ready `stage:integrate` chore |
| `integrate` | `OUTCOME: SUCCESS` | Create nothing — the worker merged the task branch into the feature branch and closed the task; ralph opens the single feature PR when every implementation task under the feature is closed |
| `post-merge` | `OUTCOME: SUCCESS` | Create nothing — the merge commit's CI run is green; the closed chore is the record |
| `housekeeping` | `OUTCOME: SUCCESS` | Create nothing — this is the last stage; its closed chore ends the pipeline |
| `code` / `verify` / the review stages / `fix` / `document` / `integrate` | `OUTCOME: BLOCKED` | Create nothing — the worker built `stage:fix` + a fresh instance of its own stage; dispatch the ready fix chore |
| `post-merge` | `OUTCOME: BLOCKED` | Create nothing — the worker left its chore **open** and the check filed one P1 escalation bead; report the escalation id and the run URL, and do not re-dispatch |
| `housekeeping` | `OUTCOME: BLOCKED` | Create nothing — the worker left its chore **open**; hand the surviving worktrees to a human. Do not re-dispatch it automatically |
| any | parent status `blocked` | Nothing — the worker or the cap backstop blocked it; record it for shutdown |

Cap backstop (read-only): before dispatching a `stage:*` chore, count the parent's fix rounds and, if already at `maxFixRounds` (`skills/planning/create-task/pipeline.json`, currently `4`), block the parent and create nothing:

```bash
fix_rounds=$(bd children <parent-id> --json | grep -c '"stage:fix"')
```

## Remediation Children (worker-built)

On `OUTCOME: BLOCKED` the worker creates its own chain — a `stage:fix` chore carrying the feedback, plus a **fresh instance of the stage that failed**, blocked on the fix. A fresh instance is not optional: the failed chore is already closed, so the pre-created chain cannot re-verify a fix. `housekeeping` is the exception — it changes no files, its bead stays open, and nothing downstream waits on it, so it builds no chain.

| Failed stage | Chain |
|---|---|
| `code` | `stage:fix` → fresh `stage:code` |
| `verify` | `stage:fix` → fresh `stage:verify` |
| any review stage | `stage:fix` → fresh instance of that same review stage |
| `document` | `stage:fix` → fresh `stage:document` |
| `integrate` | `stage:fix` → fresh `stage:integrate` |
| `fix` | `stage:fix` → fresh `stage:fix` |
| `housekeeping` | none — the worker leaves its chore open, reports `BLOCKED`, and hands the surviving worktrees to a human. No `stage:fix` and no fresh `stage:housekeeping`, because the stage repairs no files and sits last in the chain |
| `post-merge` | none — the worker leaves its chore open, reports `BLOCKED`, and names the escalation bead the check filed. No `stage:fix` and no fresh `stage:post-merge`, because no fix round repairs a commit that already merged |

Webbing, at cap, and the exact commands live in `prompts/stage-runner.md` and each playbook's _Remediation and close_ section. In short: both beads are children of the parent task (`--parent <parent-id>`), the fresh stage is `bd dep add <fresh> <fix> --type blocks`, and any not-yet-run later stage is re-blocked behind the fresh bead. Chores carry no required sections, so the feedback description points at the parent/requirements bead (`<parent-id>`) rather than restating its acceptance criteria.

## Trail Entries

One script writes the bead trail: `scripts/trail-entry.mjs`, run by the worker at each transition. It appends one checkpoint to the bead's notes with `bd note`, and records any refs the caller names as provenance events.

```bash
node <run-pipeline-stage-scripts>/trail-entry.mjs \
  --bead <id> --stage <stage> --outcome <done|blocked|partial> \
  --evidence "<test or lint result, commit, command output>" \
  --remaining "<what is left, or none>" \
  [--commit <ref>] [--branch <branch>] [--pr <url>] [--work-id <worktree-id>]
```

Three fields are mandatory, and the script refuses an entry without them:

- **Outcome** — `done`, `blocked` or `partial`, a fixed vocabulary rather than prose.
- **Evidence** — the result that proves it: a test or lint outcome, the commit SHA, command output.
- **What is left** — the next concrete action, or `none`.

`--commit` accepts any ref and is resolved through `git rev-parse` to the full 40-character lowercase SHA, because `bd provenance record --ref-kind git-sha` refuses an abbreviated one. A ref that does not resolve to 40 lowercase hex characters records nothing at all.

Recording is safe to repeat. The entry carries a fingerprint of its own content, so a repeated fire — a second run after the first finished — finds it present and appends nothing; provenance recording is idempotent in `bd` itself. That holds for one writer at a time: `bd note` has no conditional append, so two writers that read the bead before either appends both write, and the duplicate entries carry the same fingerprint and are deduplicable — fire each transition from one worker. A transient database failure — `failed to open database ... context canceled`, the shape two concurrent writers produce — is retried with bounded backoff, and each retry re-reads the bead first, so a write that landed before its call reported failure is never duplicated. A permanent failure reports on stderr with a non-zero exit and appends nothing twice.

Resume with the recovery brief below; reach for `bd show <id>` (entries) or `bd provenance log <id>` (refs) only to widen what it printed. A note appended by hand with `bd note` prints in the brief wherever it lands, so the trail count includes it. There is no progress file: beads stay the single source of truth, and no stage writes a log.

### Reading the trail

Run `scripts/recover-brief.mjs` first. One call prints what a session needs to continue: status and state labels, the newest trail entries with their Evidence and What is left, provenance refs, blocking dependencies, and the acceptance criteria. `bd show` on a bare bead carrying 20 entries prints 89 lines and about 6.5 KB, and on a realistic one — 21 entries with acceptance criteria, a blocker, provenance refs and a description — about 120 lines and about 8 KB, most of it history the reader does not need; the brief stays inside a line budget (default 40) that the script enforces on its own output.

```bash
node <run-pipeline-stage-scripts>/recover-brief.mjs --bead <id> \
  [--trail 3] [--provenance 4] [--max-lines 40]
```

`bd` returns the whole note — there is no way to ask it for the last few entries — so the brief prints the newest `--trail` entries and summarises the rest by count. It reads only: every `bd` call is a read subcommand carrying `--readonly`, so it cannot write to the tracker, and it never records a note or a provenance event. Its sections state plainly when a bead has no trail, no refs, no acceptance criteria or no blockers, rather than printing an empty heading.

Read the whole note with `bd show <id>` only when you need an entry the window left out, and the full event history with `bd provenance log <id>` only when the brief's four events are not enough.

## Report Format

Every stage-runner prompt ends with the literal REPORT instruction (see `prompts/stage-runner.md`):

```
---REPORT---
BEAD_ID: <id>
STAGE_COMPLETED: <code|verify|review|document|integrate|post-merge|housekeeping|fix>
SUMMARY: <2-3 sentence summary of what was done>
FILES_CHANGED: <comma-separated list, or "none">
COMMIT: <sha of the stage commit, or "none">
PUSHED: <yes|no>
PR: <feature PR url, or "none">
OUTCOME: <SUCCESS|BLOCKED>
BLOCKING_ISSUES:                              ← only if OUTCOME is BLOCKED
- <specific blocking issue>
```

Stage-chore templates under `create-task/templates/` mirror this contract. A template that drifts
still emits a well-formed block with unread keys, so routing fails silently.

Subagents report facts — do not ask them to suggest or predict the next step. A REPORT claiming
`OUTCOME: SUCCESS` with `PUSHED: no`, or a `COMMIT` that is not on the branch, records a failed
stage: the commit is the evidence, the report is the claim.

## Red Flags

- Dispatching a subagent before tagging the stage — beads are the only source of truth for stage progress.
- Closing a leaf bead from the orchestrator — the worker closed it; a second close hides who owned the outcome.
- Creating a feedback or fix bead from the orchestrator — that is the worker's contract and bypasses its cap accounting.
- Composing a subagent prompt without the REPORT contract — the output cannot be routed.
- Skipping the playbook "because the stage is simple" — playbooks carry the per-stage discipline the pipeline relies on.
- Advancing on `OUTCOME: SUCCESS` without verifying the worktree — the commit is the evidence, the report is the claim.
- Leaving bead notes to the end of the stage — a session that dies mid-stage then loses the whole trail.

## Common Rationalizations

| "The stage is small — I'll just run it directly" | The stage skills and playbook keep output conformant; skipping them produces work that loops back as a fix chore. |
| "I'll close the chore — the worker forgot" | The worker closing it is the contract; an unclosed bead means the worker died, so read its notes and re-dispatch, do not paper over it. |
| "I'll wire the fix chain myself — faster" | Two owners of one lifecycle is what this skill exists to remove; worker-built chains keep cap accounting and the dependency graph truthful. |
| "The stage is obvious from the prompt — no tag needed" | Beads are the source of truth; prompt drift desynchronises the log and downstream dispatch. |

## See Also

- [REFERENCE.md](REFERENCE.md) — parent settlement: who closes a settled parent bead, which labels count as settlement evidence, and the four verdicts of `close-settled-parent.mjs`.
- [create-task](../../planning/create-task/SKILL.md) — owns `pipeline.json`: stages, `maxFixRounds`, and the stage templates.
- [bd-tool](../../productivity/bd-tool/SKILL.md) — bead mechanics beyond the commands used here.
- [ralph](../ralph/SKILL.md) — runs many stage beads concurrently and consumes this skill's trail and REPORT contracts.

Each playbook delegates to a stage skill: `tdd`/`style-code`/`style-tests` (code, fix), `scan-secrets` (review), `style-documentation` (document). `housekeeping` and `post-merge` delegate to no stage skill — each runs one deterministic script and reports what it printed.

## Examples

- Input: a `stage:verify` runner reporting `OUTCOME: BLOCKED` with two failing tests → Output: a `Fix (round 1)` chore plus a fresh `Verify (re-run 1)` chore blocked on it, `review` re-blocked behind the fresh verify, verify's own bead closed, and one `---REPORT---` block.
- Input: a `stage:document` runner reporting `OUTCOME: SUCCESS` → Output: document's bead already closed by the runner, pushed on the task branch with `PR: none`; the orchestrator dispatches the ready `stage:integrate` chore.

## Philosophy / rationale

- Beads hold all orchestration state — there is no separate state file to drift out of sync.
- Whoever does the work owns the record: a worker that closes its own bead leaves an auditable trail the orchestrator can only read.
- Self-contained remediation keeps the dependency graph truthful, so `bd ready` alone is enough to schedule the next step.

## Verification checklist

- [ ] Bead claimed (`bd update <id> --claim`) before any executor works it.
- [ ] `bd tag <id> stage:<stage>` run before dispatch.
- [ ] Correct playbook read and followed for the stage; stage skills invoked where the playbook says.
- [ ] Composed prompt carries the lifecycle, remediation, and REPORT contract from `prompts/stage-runner.md`.
- [ ] A trail entry written at every stage transition, through `trail-entry.mjs`, with Outcome, Evidence and What is left.
- [ ] The orchestrator closed no leaf bead and created no fix bead; the cap backstop ran before any dispatch.
