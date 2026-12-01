---
name: retro
description: "Proposes ranked improvements to the agent environment from one finished feature's evidence. Use when a feature cost too much — \"retro this feature\", \"why did that go badly\"."
disable-model-invocation: true
---

# Retro

A retro reads one finished feature and proposes changes to the **environment** the agent ran in:
the instructions it read, the checks that did not catch the mistake, the tools that cost too much,
the information it could not reach. Defects in the feature's own work belong on the feature's beads.
Everything this skill produces is an edit to the tooling, and every one of them leaves by the same
door: the feedback skill files it, or nothing files it.

## When to use

- A feature cost more than it should have: fix rounds, rejections, blocked stages, wasted dispatches.
- The pipeline's retro chore is running, and it reads this file by path.
- You say "retro this feature", "why did that go badly", or "what should we change".

This skill is hidden from model routing on purpose. A retro is deliberation about the tooling, so it
runs when a chore or a person asks for it, never because a task half-matched its description. A
playbook that needs it reads this file by path, which needs no routing.

## When NOT to use

- The finding is a bug in the work at hand. It is a note on that bead, and it travels with the work.
- You want counts of which defect classes recur across a project. That is `review-report`.
- You want to apply a class to a rejection you are making now. That is `review-defects`.
## Workflow

1. Run the evidence helper for the feature:

   ```bash
   node {{PATH:skills/review/retro/scripts/evidence.mjs}} <feature-id>
   ```

   It prints one JSON object. It reads the beads and the session store, so it can name each
   transcript with the stretch to read, and it computes the gate verdict. It does not summarise and
   it does not judge findings: the session files with their time ranges, the `cost` each session and
   stage billed (billed tokens, peak context, dollars, wall clock) with the feature's `totals` and
   any `violations`, the children with their stages and statuses, the `defect:*` labels, the
   `fixRounds` (`id` and the stage each `repaired`, `null` when no fresh instance waits), the
   blocked and re-dispatched stages, and the gate verdict with every signal it checked. A measure
   the transcripts do not carry is `null`, never `0`, and its `reason` names it.

   One session belongs to one stage chore, and the helper verifies that rather than working around
   it. A session covering two stage chores appears in `violations`, costs neither, and counts once
   in `totals`. A session whose bead names no stage of its own is measured with `stage: null`; a
   `stage:fix` round is one, so read its cost beside the stage `fixRounds` says it repaired.

2. Read the gate verdict in `gate.verdict`. On `clean`, report "clean run, skipped", name the four
   signals it checked (`defect-labels`, `fix-rounds`, `blocked-stages`, `re-dispatched-stages`) and
   stop. A clean feature owes no finding, and inventing one costs the reader more than it saves.

3. On `owed`, gather the candidates. Read the transcripts the evidence names, and only those
   stretches: each session carries `from` and `to`, so read between them and skip the rest of the
   file. A feature whose `transcripts` is `false` has no recorded session; say so and work from the
   bead trails alone rather than guessing at files.

4. Classify what you read into the eight categories below. A candidate that fits none of them is
   not yet a finding: keep reading until it names a file or drop it.

5. Write the findings block in the fixed shape below. Every proposed edit names a file, carries the
   evidence line that shows it, and carries a rank.

6. Hand each finding to the feedback skill, one item each, with the file and the evidence attached:
   read `{{PATH:skills/review/feedback/SKILL.md}}` and follow it. Never create a bead, a pull
   request or an issue yourself. With no destination configured, say so and file nothing.

7. When the pipeline runs this skill as its retro chore, write the block into that chore's trail
   entry and stop there. No separate document is created, because the block is the artefact. The
   chore's playbook reaches this file by path; the skill's own hiding from model routing never
   prevents that.

### The reading budget

Hold the retro's transcript reading to about 2,000 lines across the whole feature. Summarise, never
quote at length: one quoted line is evidence, a pasted stretch is cost. When the budget runs out,
report what the evidence already supports and name what stayed unread.

## The eight categories

Each candidate is one of these. The parenthetical is the trigger: the evidence that makes the
category worth looking at.

- **Navigation** — how easily the agent found the right files. Hidden dependencies between files, a
  module that made the agent read four neighbours before editing one. A navigation pointer usually
  fixes it. (The session spent a long time finding one piece of information.)

- **Automated checks** — a check that would have caught the mistake before review: lint, types,
  tests, a filesystem linter. Read the repo's own check command first, so a check that already
  exists but sits unwired is the finding, not a reinvention. A repo with no guardrail — no
  pre-commit hook and no CI job running its check command — is itself a finding. (The agent made a
  mistake a check could have caught, or the repo has no guardrail at all.)

- **Coding standards** — a rule the review should apply that no check can express: cross-file
  consistency, matching the surrounding style, a judgement call. Classify the violation first. A
  **mechanical** one — a fixed syntactic pattern, a banned API, an import shape, a file-location
  rule — gets a deterministic check instead, in the repo's own linter, a hook or a CI job, whichever
  the repo's existing guardrail makes cheapest. Build the check before writing the rule. (Review
  missed a mistake a rule would have named.)

- **Review load** — which agent should carry a rule, and whether it carries too much. The
  implementation agent explores, writes and debugs, so it runs under the most context pressure; the
  review agent receives a diff and runs under the least. A rule that depends on seeing the whole
  change belongs to review, and a rule that review keeps missing because nobody wrote it down is a
  finding. The same lever points the other way: a standard stated to the implementation agent that
  it cannot hold while debugging wastes its attention and moves to review. (A rejection cites a rule
  the author never saw, or an author drowned in rules review was better placed to apply.)

- **Always-loaded instructions** — whether the file every agent reads carries something that
  belongs in a check, a standards file or a pointer. It is context load on every turn, so it earns
  its length. (That file is large, in the repo or in the user's global scope.)

- **Tool economy** — expensive calls that could be one call: a search that read whole files, a
  command whose output the agent had to re-read, tooling that is token-inefficient. (The agent made
  an expensive tool call, or repeated one.)

- **No-ops** — an instruction that does not change behaviour, because the agent already does the
  thing by default. Delete the sentence rather than trim it. The test is model-relative: does it
  change behaviour against the default? (The steering files are long and nothing in them fires.)

- **Information access** — a fact the agent could not reach: a log it never saw, a read-only view of
  a service it had to guess at, a dev server whose output went nowhere. (A crucial piece of
  information was missing.)

## The findings block

Four parts, in this order:

1. **Verdict** — one line: the feature, the gate verdict, and the signals that fired.
2. **Ranked list** — every proposed edit, in rank order, one line each, so position alone tells the
   reader what to triage first.
3. **Findings** — one entry per edit, carrying the evidence line above the proposal:

   ```text
   [<evidence line: bead id, log line, file and line>]
   <file to change> — <the edit, in one or two sentences>
   rank <n>: <cost events counted, from the evidence>
   ```

4. **Destination** — where each finding went, or that no destination is configured and nothing was
   filed.

### The rank rule

Rank is a **count over the evidence**, never a judgement: fix rounds, rejections, blocked stages and
wasted dispatches each count one. A finding caused by three of them ranks above one caused by a
single event, and a reader can recount every position from the block. Ties keep the order the
categories above give them.

## Verification checklist

- [ ] The evidence helper ran and its gate verdict is stated, with the signals it checked.
- [ ] Every proposed edit names a file and carries its evidence line above it.
- [ ] Every finding sits in one of the eight categories, or was dropped.
- [ ] The block opens with a ranked list, and each rank names the cost events it counts.
- [ ] The transcript reading stayed inside the budget, and what stayed unread is named.
- [ ] Every finding was handed to the feedback skill, one item each.
- [ ] Nothing was created — no bead, no pull request, no issue — and with no destination configured
      nothing was filed.

## See Also

- [feedback](../feedback/SKILL.md) — files one finding and owns the destination; the retro never files.
- [review-defects](../review-defects/SKILL.md) — the class vocabulary a rejection carries.
- [writing-for-agents](../../productivity/writing-for-agents/SKILL.md) — the style every edit to an
  agent-consumed document follows.
