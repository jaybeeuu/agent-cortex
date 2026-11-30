---
name: grilling
description: Grills the user relentlessly about a plan, decision, or idea until the design tree is settled. Use when the user wants to stress-test their thinking, or says "grill me" or "grill my plan".
disable-model-invocation: true
---

# Grilling

Interview the user relentlessly until you reach a shared understanding. Map this as a **design
tree**: every decision branches into the decisions that hang off it.

## When to use

- The user wants a plan, decision or idea stress-tested: "grill me", "grill my plan", "poke holes
  in this".
- The work is vague enough that acting now would mean guessing at answers.
- An idea needs its open questions surfaced before it becomes a spec, a bead or a ticket.

## When NOT to use

- The resolved decisions should be written down as glossary entries or ADRs — that is
  [domain-modeling](../../engineering/domain-modeling/SKILL.md).
- One factual question has one answer and no decision depends on it.

## Workflow

1. **Map the design tree.** Name the decision at the root and the decisions that hang off it. Each
   branch is a decision the user must make, not a fact to look up.
2. **Compute the frontier.** The frontier is every decision whose prerequisites are already
   settled: the questions you can ask now without guessing at answers you have not heard. A
   question whose answer depends on another question still open in this round belongs to a later
   round, not this one.
3. **Ask the whole frontier in one round.** Number each question and give your recommended answer.
   Word each question so "yes" accepts your recommendation. Format a round like so:

   ```
   ❓ **Q1** - **<question title>**: <question body, including any choices>

   ➡️ <your recommended answer>

   ---

   ❓ **Q2** - **<question title>**: <question body>

   ➡️ <your recommended answer>
   ```

4. **Find the facts yourself.** When a frontier question needs a fact from the environment — the
   filesystem, a build, a library — dispatch a sub-agent with {{CAPABILITY:task}} to find it;
   never ask the user for something you can look up. Do not block the round on it: a running
   exploration is an unsettled prerequisite, so only the questions downstream of it wait. Ask the
   rest of the frontier now.
5. **Recompute after each round.** Each round of answers pushes the frontier outward and unblocks
   the questions that depended on them. Ask the next round; do not re-ask what is settled.
6. **Close when the frontier is empty.** Every branch visited, nothing silently assumed. Do not act
   on the plan until the user confirms you have reached a shared understanding.

## When the interview feeds a bead

When the agreed decisions become a bead, the bead type's required sections are the target — their
contract is in the `bd-tool` skill's "Required sections" table (task/feature → `## Acceptance
Criteria`; epic → `## Success Criteria`; bug → Steps to Reproduce + Acceptance Criteria). The
interview is complete only when there is enough agreed detail to fill every required section.

Never invent section content. If you must infer an answer, state it as an assumption and get the
human to confirm it before it becomes bead content. Leave unresolved branches open — an open
question is better than a fabricated answer.

## Verification checklist

- [ ] Every question was asked in a round, numbered, and carried a recommended answer.
- [ ] Each question was worded so "yes" accepts the recommendation.
- [ ] Every fact the environment could answer was found by a sub-agent, not asked of the user.
- [ ] The final frontier is empty: no branch left unvisited, no answer assumed without confirmation.
- [ ] The user confirmed shared understanding before any action was taken.

## See Also

- [domain-modeling](../../engineering/domain-modeling/SKILL.md) — when resolved terms and decisions
  should be written down as glossary entries and ADRs.
- [technical-direction](../../engineering/technical-direction/SKILL.md) — when a frontier question
  needs a justified recommendation between competing options.
