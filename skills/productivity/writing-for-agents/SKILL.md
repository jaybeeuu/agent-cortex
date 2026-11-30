---
name: writing-for-agents
description: "Reference for writing any document an agent reads: context pointers, hierarchy, completion criteria, pruning. Use when you write or edit a SKILL.md, AGENTS.md or a doc an agent reads."
---

# Writing for agents

Reference for writing any document an agent consumes: a skill, an `AGENTS.md` / `CLAUDE.md`, a
doc reached by a pointer. The packaging differs; the writing does not, because the agent takes the
same _process_ every run rather than producing the same output. Each lever below makes that process
more predictable.

## When to use

- Writing or editing a `SKILL.md`, or deciding what belongs in it.
- Writing or editing an `AGENTS.md` / `CLAUDE.md`, or a doc one of them points at.
- A document reads as noise: the agent skips it, half-follows it, or rushes past a step.

## Context pointers

A **context pointer** is a reference held in the agent's context that names some out-of-context
material and encodes the condition for reaching it. A skill's description is one; a line in
`AGENTS.md` naming a doc is the same object. The pointer's _wording_, not its target, decides when
the agent reaches the material, and how reliably. A must-have target behind a weakly worded pointer
is a variance bug: sharpen the wording first, and inline the material only if sharpening fails.

A pointer does two jobs: state what the material is, and list the **branches** that should trigger
reaching it — a branch is a distinct case the document handles, so different runs take different
paths through it. Every word of an always-loaded pointer costs on every turn, so it earns even
harder pruning than the body:

- **Front-load the leading word**: the pointer is where it does its triggering work.
- **One trigger per branch.** Synonyms that rename a single branch are one branch written twice;
  collapse them and keep only genuinely distinct branches.
- **Cut identity the body already carries.**

## The two loads

Every document and pointer you add spends one of two budgets:

- **Context load** is the cost of always-loaded material on the agent's window: an `AGENTS.md`
  line, a skill description, anything sitting in context every turn, spending tokens and attention
  whether or not it fires.
- **Cognitive load** is the cost on the human: which documents exist and when to reach for each.
  The human is the index. Not a cost to minimise — it is the price of human agency, so spend it
  where human judgement matters and remove it where it does not.

Material reached only through a pointer escapes context load at the price of the pointer's own line.
Material with no pointer at all rides entirely on cognitive load.

## Information hierarchy

A document is built from two content types: **steps** (the ordered actions the agent performs) and
**reference** (definitions, rules, facts consulted on demand). The two mix freely: all steps, all
reference, or both. The core decision is where each piece sits on the **information hierarchy**, a
ladder ranked by how immediately the agent needs the material:

1. **In-file step** is the primary tier: what the agent does, in order.
2. **In-file reference** is consulted on demand. Often a legitimately flat peer-set — every rule of
   a review on one rung — which is a fine arrangement, not a smell.
3. **Disclosed reference** is pushed into a separate file reached by a context pointer, loaded only
   when the pointer fires. It spans a sibling file in the same folder through fully external
   reference that lives anywhere and any document can point at.

Push too little down and the top bloats; push too much and you hide material the agent needs. That
tension is the whole decision.

**Progressive disclosure** is the move down the ladder, out of the main file and behind a pointer,
so the top stays legible. It is not primarily a token optimisation: it is how the hierarchy is
protected. Branching is the cleanest disclosure test — inline what every branch needs, and push
behind a pointer what only some branches reach. When a document has steps, in-file reference that
should be disclosed buries them, which turns attending to them into a coin-flip: a variance lever,
not just a legibility one.

**Co-location** is the within-file companion: the ladder decides _how far down_ a piece sits,
co-location decides _what sits beside it_ once there. Keep a concept's definition, rules and
caveats under one heading rather than scattered, so reading one part brings its neighbours with it.
The test is that the document reads like documentation written for the agent. Grouped material does;
scattered material does not.

**Sprawl** is the failure mode here: a document simply too long, even when every line is live and
unique. Attention thins across the excess, and every extra line is one more to keep relevant. The
cure is the ladder: disclose reference behind pointers, and split by branch or sequence so each
path carries only what it needs.

## Steps and completion criteria

Every step ends on a **completion criterion**, the condition that tells the agent the work is done.
Two properties make it a lever:

- **Clarity**: can the agent tell done from not-done? A vague bound ("understanding reached")
  invites **premature completion**, the step ending before it is genuinely done. The visible steps
  still ahead supply the pull; the criterion's clarity is the resistance. Defend in order: sharpen
  the bound first, because that is local and cheap; hide the later steps by splitting the sequence
  only when the bound is irreducibly fuzzy and you observe the rush.
- **Demand**: how much it requires. "Every modified model accounted for" forces thorough work where
  "produce a change list" does not. Demand drives **legwork**, the digging the agent does within the
  work, latent in the wording rather than written as its own step. It is not step-bound: "every rule
  applied" binds a body of flat reference just as "every step done" binds a sequence, which is how
  an all-reference document still carries an exhaustiveness bar.

The strongest criteria are both checkable and exhaustive.

## When to split

Splitting one document into two spends one of the two loads, so split only when the cut earns it:

- **By sequence**: split a run of steps where the post-completion steps tempt the agent to rush the
  one in front of it. Keeping them out of view drives more legwork on the current task. Beware the
  reverse: merging sequences exposes each step's later steps, inviting premature completion.
- **By invocation**: a skill-specific cut. The frontmatter and router rules that govern it live in
  `{{PATH:skills/productivity/write-a-skill/SKILL.md}}`.

## Leading words

A **leading word** is a compact concept already living the model's pretraining that the agent thinks
with while running the document (_lesson_, _fog of war_, _tracer bullets_). Repeated as a token,
never as a sentence, it accumulates a distributed definition and anchors a whole region of behaviour
in the fewest tokens, by recruiting priors the model already holds. Coining your own works if you
define it clearly, but a made-up word recruits no priors: you pay in definition tokens what a
pretrained word gives free. Reach for an existing word first.

It anchors twice. In the body, _execution_: the agent reaches for the same behaviour every time the
word appears, and inside flat reference it focuses attention on a class of thing to look for. In a
pointer, _invocation_: when the same word lives in your prompts, your docs and your codebase, the
agent links that shared language to the material and reaches it more reliably.

Hunt for opportunities to refactor with leading words: a triad spelled out at three sites, a pointer
spending a sentence to gesture at one idea. Each is a passage begging to collapse into one token.
"A loop you believe in" becomes _red_, turning a fuzzy gate into a binary observable state.

**Negation** is the failure mode beside this lever: steering by prohibition drags the forbidden
behaviour into context and makes it more available, not less. Prompt the **positive**: state the
target behaviour, so the banned one is never spoken. A prohibition earns its place only as a hard
guardrail you cannot phrase positively, and even then pair it with the positive target so attention
lands on what to do.

## Pruning

- Keep each meaning in a **single source of truth**, so changing the behaviour is a one-place edit.
  **Duplication** costs maintenance and tokens, and inflates a meaning's prominence on the ladder
  past its real rank. It is the accidental inverse of a leading word, which repeats a token on
  purpose and never the meaning.
- The **environment** is a source of truth too — `package.json` scripts, config files, the directory
  layout, `--help` output — and a document that restates it is a **cache**: a copy of a lookup,
  earning its load only when the lookup is expensive. Cache what the agent cannot find by looking:
  the unwritten convention, the reason behind a choice, the gotcha no config confesses. Leave the
  one-file, one-command lookups to the environment, where they cannot go stale.
- Check every line for **relevance**. A line loses it by never bearing on the task, or by going
  stale as the behaviour or world it describes changes. Without a pruning discipline the default
  fate is **sediment**: stale layers that settle because adding feels safe and removing feels risky,
  until you must core down through them to find what is still live.
- Hunt **no-ops** sentence by sentence: an instruction the model already obeys by default pays load
  to say nothing. The test is model-relative, not reader-relative: does it change behaviour against
  the default? Two people disagreeing about a no-op disagree about the default, and settle it by
  running the document, not by debate. When a sentence fails, delete the whole sentence rather than
  trim words from it. The test grades leading words too: a word too weak to beat the default is a
  no-op, and the fix is a stronger word, not a different technique.

## Verification checklist

- [ ] Every pointer names what its target is and the branches that trigger reaching it.
- [ ] No two pointers trigger on the same branch, and no branch trigger is a synonym of another.
- [ ] Each step ends on a completion criterion a reader can check, and the demand is stated.
- [ ] Reference that only some branches reach sits behind a pointer; what every branch needs stays
      inline.
- [ ] No meaning appears twice, and nothing restates what the environment already answers.
- [ ] Each no-op sentence was deleted whole rather than trimmed.
- [ ] Prohibitions were rewritten as the positive target, except hard guardrails.
- [ ] The document's length is defensible line by line, not inherited.

## See Also

- [style-documentation](../../style/style-documentation/SKILL.md) — owns the layer split: which
  document carries the human interface, and which carries the agent detail this skill writes.
- [write-a-skill](../write-a-skill/SKILL.md) — the mechanics: frontmatter, invocation choice, router
  skills, when to split by invocation.
- [refactor-skill](../../review/refactor-skill/SKILL.md) — applying these levers to an existing
  skill through a template comparison.
