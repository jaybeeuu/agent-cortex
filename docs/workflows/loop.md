# The loop

The cycle this repository runs, drawn as the files implement it today: at two grains, so that a
design change shows up as a line delta rather than as prose each bead restates in its own words.

- The **coarse map** is one pass of the cycle: the phases, the actor each phase belongs to, and what
  each phase writes.
- The **fine map** is one implementation task's run: the pipeline stages, the review fan, the human
  merge gate, and the remediation chain.

Vocabulary comes from `../CONTEXT.md`. A **phase** is a box on the coarse map. An **actor** is the
band a phase sits in. A **stage** is a pipeline stage, defined in
`skills/planning/create-task/pipeline.json` and carried on its chore bead as `stage:<id>`. A stage is
never called a phase, and a phase is never called a stage.

Both maps use one notation: `[Box]` is work, `|` and `v` are the hand-off down the page, `-->` is a
hand-off across the page, `(human)` marks work only a person can do, `writes:` names the artefact the
box leaves behind, and `!` marks a hand-off the code does not implement as drawn. ASCII only, 80
columns.

This document is a design artefact of this repository. It ships nowhere: what ships is the rendered
skill and playbook text, and a line in a drawing becomes shipped text only when a design bead turns
it into one.

## Coarse map

The cycle as the files implement it today. Nine phases; phases 5 and 6 repeat once per implementation
task, and phases 7 to 9 run once per feature once every implementation task closes.

```
 actor         phase                       writes
 ------------  --------------------------  ---------------------------
 human         [Record an idea]            kind:idea bead
                     |
                     v
 human         [Flesh out the idea]        bead fields, epic if promoted
                     |
                     v
 human         [Rank the backlog]          rice metadata, theme trail
                     |
                     v
 plan agent    [Plan the work]             PRD, feature bead, plan bead,
                     |                     impl tasks, 9 stage chores per task
                     v
 ralph         [Dispatch the task]         dispatch note, worktree
                     |
                     v
 stage worker  [Run the stages]            commits, trail, defect labels
                     |
                     v
 ralph         [Open the PR]               PR, gate bead URL
                     |
                     v
 human         [Merge and close the gate]  merged commit, closed gate
                     |
                     v
 stage worker  [Settle the parent]         verdict note, pruned worktree,
                     |                     closed parent
                     v
               (nothing runs a retro: the cycle ends here)

 hand-back:  [Run the stages] --> [Dispatch the task]
             once per further implementation task; phases 5-6 repeat
             phases 7-9 run once per feature, once every task has closed
```

What each phase is implemented by:

| Phase | Files |
|---|---|
| Record an idea | `skills/planning/record-idea` |
| Flesh out the idea | `skills/planning/flesh-out-idea` |
| Rank the backlog | `skills/workflow/strategise`, `score-bead`, `prioritise`, `hitl-queue`; the `guppi` agent |
| Plan the work | `agents/plan`, `skills/workflow/plan`, `skills/planning/create-task` |
| Dispatch the task | `agents/ralph`, `skills/workflow/ralph` |
| Run the stages | `skills/workflow/run-pipeline-stage` and its playbooks |
| Open the PR | `agents/ralph` (`## Event loop`), `skills/workflow/ralph/REFERENCE.md` |
| Merge and close the gate | human, on the `lifecycle:feature-pr` bead |
| Settle the parent | playbooks `post-merge.md` and `housekeeping.md`, `close-settled-parent.mjs` |

## Coarse map — target

One change: the cycle is closed. A retro phase reads what the run recorded and hands findings to
ranking, so the next pass starts from what the last pass learned.

```
 actor         phase                       writes
 ------------  --------------------------  ---------------------------
 human         [Record an idea]            kind:idea bead
                     |
                     v
 human         [Flesh out the idea]        bead fields, epic if promoted
                     |
                     v
 human         [Rank the backlog]          rice metadata, theme trail
                     |                            ^
                     v                            |
 plan agent    [Plan the work]             PRD, feature bead, plan bead,
                     |                     impl tasks, 9 stage chores per task
                     v
 ralph         [Dispatch the task]         dispatch note, worktree
                     |
                     v
 stage worker  [Run the stages]            commits, trail, defect labels
                     |
                     v
 ralph         [Open the PR]               PR, gate bead URL
                     |
                     v
 human         [Merge and close the gate]  merged commit, closed gate
                     |
                     v
 stage worker  [Settle the parent]         verdict note, pruned worktree,
                     |                     closed parent
                     v
 human         [Run a retro] (on demand)   evidence json, feedback items
                     |
                     +--> back to [Rank the backlog] (the arrow above)

 hand-back:  [Run the stages] --> [Dispatch the task]
             once per further implementation task; phases 5-6 repeat
             phases 7-9 run once per feature, once every task has closed
```

The retro is a human phase, taken on demand once the parent closes. Its evidence is the feature
bead's own record — children and stages, `defect:<class>` labels, the gate verdict, and the session
transcripts its dispatch notes point at — resolved by `skills/review/retro/scripts/evidence.mjs`. It
never summarises and never calls a model; what its findings become is the human's decision.

## Fine map

One implementation task: the nine stage chores `create-chores.mjs` builds from
`skills/planning/create-task/pipeline.json`, and the remediation chain a failed stage builds for
itself. The feature-level gate and settlement chores run once per feature, not once per task.

```
 stages: code, verify, review-behaviour, review-quality, review-tests,
         review-security, review-coordinator, document, integrate
 gate:   featurePrReview (human, one per feature)
 [Code]      writes: commits on task/<id>
    |
    v
 [Verify]    writes: test and lint evidence, trail note
    |
    v
    +--> [Review behaviour]  writes: defect:<class> label on a reject
    +--> [Review quality]    each lens closes with its own verdict
    +--> [Review tests]      "nothing to review" is a valid close
    +--> [Review security]
    |
    v
 [Review coordinator]  writes: consolidated verdict, one report
    |                  raises no class, may not overrule a lens
    v
 [Document]  writes: doc updates on task/<id>
    |
    v
 [Integrate]  writes: merged feature/<id> commit, closed task
    |
    v
 [Merge and close the gate] (human)  writes: merged feature PR, closed gate
    |
    !  feature-level settlement runs once per feature after the human closes the gate
    |
    +--> [Post-merge check]  writes: verdict note, escalation bead
    +--> [Housekeeping]      writes: pruned worktrees, closed feature
```

```
 on rejection: one edge per lens, cap 4 rounds, then the parent blocks

 [Review behaviour] --reject--> [Fix] --> [Review behaviour] re-run
 [Review quality]   --reject--> [Fix] --> [Review quality] re-run
 [Review tests]     --reject--> [Fix] --> [Review tests] re-run
 [Review security]  --reject--> [Fix] --> [Review security] re-run
 [Code] or [Verify] or [Document] --blocked--> [Fix] --> fresh stage
 [Post-merge check] or [Housekeeping] --blocked--> no fix, no re-run
     [Fix] writes: a stage:fix chore carrying the findings, plus the
     fresh stage blocked on it
```

The feature-level gate and settlement boxes sit outside the per-task stage index: they belong to the
feature bead, not to one implementation task.

## Where a target drawing comes from

This document draws the loop as it is, and deliberately carries no target map. No design bead has
authored one: the four that redesign the loop — `n75y` (plan), `l05t` (ralph), `21hy` (review) and
`h2t8` (retro) — are the authors of the desired state, and a target drawn in this session would
pre-empt the beads it is meant to serve. The one loop change this session could justify is filed
instead, as `agnt-ctx-21hy.6`.

A design bead that moves the loop adds its target drawing here, beside the current map it changes,
in the same notation. The pair is the point: a change that cannot be drawn as a line delta against
the current map has not been specified.

## Keeping it true

Two rules, because this drawing has already been overtaken once: the routing table named a review
stage that #340 had removed, and nothing failed when it did.

- **The fine map is checked.** `test/loop-drawing.test.mjs` reads the stage index in every fine map
  and fails when it disagrees with `pipeline.json` — a stage added, renamed or removed must be drawn
  in the same change.
- **The drawing is edited by the bead that moves the loop.** A design bead edits this document in
  its own pull request: it adds its target drawing beside the current one, lands the code change,
  and then replaces the current map with it. A drawing edited after the code, or by nobody, is the
  drift this document exists to catch.
