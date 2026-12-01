---
name: review-report
description: Reports the defect classes a project's reviews recorded and the lens behind each, with the pipeline's first-pass review rate, fix rounds per stage and the change since the previous report, and writes a copy of that report as one local feedback item. Use when you ask "what keeps failing", "which lens keeps rejecting", "defect report", "which skill should change", or "file this as package feedback".
---

# Review report

`review-defects` gives every rejection one class, so rejections become countable. This skill counts
them: one report naming which classes recur, the shipped skill that owns each failing rule, and the
pipeline's own rate — then, as a separate step, writes a copy as one local feedback item.

## When to use

- "What keeps failing?" — which defect class recurs across this project's changes.
- Deciding which shipped skill to change, because a class keeps appearing.
- Seeing which review lens keeps rejecting, because a lens that dominates points at its brief rather
  than at the beads it rejected.
- Keeping a copy of the report as package feedback for the tool the project runs on.
- Checking whether the review gate is improving, without reading closed beads one at a time.

## When NOT to use

- Applying a class to a rejection — that is `review-defects`.
- Reviewing one change — that is the `review` stage.
- Reporting work progress — beads and `bd-tool` own that.

## What it measures

| Metric | Derived from the tracker |
|---|---|
| Defects by class | every `defect:<class>` label on any bead, closed beads included |
| Rejections by lens | the same labels, grouped by the lens each class names in `review-defects` |
| First-pass review rate | parents holding exactly one `stage:review` chore |
| Fix rounds per stage | `stage:fix` chores, attributed to the stage the fresh chore re-runs |
| Change since the previous report | this report against the report kept at `--baseline` |

The class vocabulary is not defined here. `review-defects` owns the closed list of classes, and
the script parses that table at run time, so the words a reviewer applies and the words this report
counts cannot drift apart. A class that appears as a label but not in the table is printed as
vocabulary drift and is never counted as a class of its own.

The same file maps each class to the lens that may raise it, and the report groups its counts by that
map. A class mapped to a lens the skill does not document fails the run, so no class leaves a per-lens
count without a word. `defect:unclassified` names no lens: it is printed apart from the lenses,
because a gap in the vocabulary is a change to make in the skill, not a lens result.
Read a lens that dominates as a statement about the process, not about the beads: it is the brief that
lens applies, or the skill its classes name, that needs changing. The counts are classes, not lens
runs — a lens that ran and closed with nothing to review and a lens that never ran both add nothing —
so read the chore tree when that distinction is the one you need.

A fix round is attributed by chore state, not by prose: a rejected stage always creates a `stage:fix`
chore plus a fresh instance of that stage, and the fresh instance declares a `blocks` dependency on
the fix. The stage label it carries is the stage the fix round repaired. A fix chore that no fresh
chore depends on is printed as `unattributed`, and the trend compares the per-stage counts only —
so a movement inside `unattributed` shows in the snapshot and never in the trend.

The class-to-skill mapping is `DEFECT_OWNERS` in `scripts/report.mjs` — one table, so a mapping edit
is one edit. The suite fails when a mapped skill does not exist on disk, or when a class in the
vocabulary has no owner.

## Honest by construction

The report never dresses an absent measurement as a number. The five degradation cases are:

- **No defect label.** It says no label is set and prints no zeros, because zero labels is an absence,
  not a measurement of zero defects.
- **One labelled defect.** It prints the snapshot and says there is a single data point, so there is no
  trend yet.
- **No review chore.** It says no rate is reported, because absent is not zero.
- **No baseline.** It prints the snapshot and says there is no previous report to compare against.
- **Only `unclassified`.** The lens section says no class names a lens, rather than picking the
  nearest one, and a baseline written before the per-lens counts existed is named as not comparable
  rather than read as a row of zeros.

One further rule governs what a count means rather than what it measures. A label is removed when the
review that confirms its fix runs, so every count describes the unconfirmed defect set at that
moment, never the whole history. The trend compares snapshots, and the report says so.

## Workflow

1. Run the report against the project:

   ```bash
   node <review-report-scripts>/report.mjs
   ```

   `<review-report-scripts>` is the absolute path to this skill's own `scripts/` directory, resolved from wherever this skill was loaded — it varies by harness and install location, so never hardcode one harness's path.

   It reads two tracker queries, both read-only and both carrying `--all` — the defect query
   `bd list --label-pattern 'defect:*' --all` and the chore tree. Without `--all` a query for a label
   on a closed bead returns nothing.

2. Cross-check two numbers by hand before trusting the report: count one class with
   `bd list -l defect:<class> --all`, and count one parent's review chores with
   `bd children <id> --json`. The report is a summary of queries you can run yourself.

3. Keep a baseline when you want a trend. `--baseline <path>` compares against a report the script
   wrote earlier, and `--record` keeps this report there:

   ```bash
   node <review-report-scripts>/report.mjs --baseline docs/defect-report.json --record
   ```

   The path is yours to choose, and a committed one is the only kind that survives. `.agent-cortex/`
   is an ignored directory in a consuming project, and the working-docs directory is per-bead and lost
   with the worktree, so neither can hold a trend across branches or machines. Commit the file if you
   want the comparison to travel; leave it out of version control and the comparison is local.

4. Read the report before it leaves the machine. The default run writes nothing and calls nothing.

5. Keep a copy as a local feedback item, once you have read it:

   ```bash
   node <review-report-scripts>/report.mjs --file
   ```

   `--file` writes one item through `scripts/lib/feedback.mjs`, the writer `ctx feedback` also uses,
   so a report and a hand-filed finding render one shape. It opens no issue, pushes nothing and
   reaches no network: a finding is a local file.

   The run prints the path it wrote and the setting that chose the destination. Each run files
   its own item, because a report is a dated snapshot: a second run at the same instant files a
   second item rather than appending to the first.

   `--file` with `--json` prints the model and then appends the `Filed: <path>` lines, so that stdout
   is no longer parseable JSON. Write from a text run, or read the path from the last line and drop
   it.

## Where a filed copy goes

`--file` chooses no destination of its own. It uses the feedback writer's resolution, so a copy
lands wherever a hand-filed finding would:

1. `--dir <path>`, for this run only.
2. `AGENT_CORTEX_FEEDBACK_DEST`, when set, as `dir:<path>`.
3. `~/.agent-cortex/feedback.json`, when it exists, holding `{ "dest": "dir:<path>" }`.
4. The default directory, `~/.agent-cortex/feedback/`.

No repository slug, hostname or path is hardcoded, and no manifest is read. An install therefore
files with no configuration, and a copy that carries no manifest files just as well. A value the
writer cannot understand refuses the run with the setting named, and the report is printed first,
so the measurement is never lost.

## Verification checklist

- [ ] The report printed counts that you can reproduce with the same queries by hand.
- [ ] Every top class named an owning skill, and one example bead id.
- [ ] The report was read before `--file` ran, and `--file` ran only if a copy was wanted.
- [ ] Every lens count was the sum of the classes its column names, and `unclassified` was printed
      apart from the lenses.
- [ ] With no labels or no baseline, the report said so instead of printing a trend.
- [ ] Nothing was pushed, opened or published, and the reply states the item path `--file` printed.

## See Also

- [review-defects](../review-defects/SKILL.md) — the closed class vocabulary this report counts.
- [run-pipeline-stage](../../workflow/run-pipeline-stage/SKILL.md) — the stage that applies the labels and builds fix rounds.
- [style-tests](../../style/style-tests/SKILL.md) — the rule behind the `test-*` classes this report points at.

Reports for the four degradation cases are in `EXAMPLES.md`.
