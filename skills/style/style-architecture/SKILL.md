---
name: style-architecture
description: "Assesses macro architecture: documented boundaries, dependency direction, data ownership, and fit with the repository's design. Use when asked to \"review architecture\", \"assess architectural fit\", \"check boundaries\", or \"place a module boundary\"."
---

# Architecture Style

## When to use

- Reviewing whether a change fits the architecture the repository documents.
- Deciding where a module, service, or boundary belongs.
- Assessing dependency direction, data ownership, or boundary leaks across modules and services.
- Invoked as the architecture lens of `review-pr`.

## When NOT to use

- Module-level naming, types, and function shape — load `style-code`.
- Test structure and assertions — load `style-tests`.
- Comparing architecture options for a new decision — load `technical-direction`.
- Exploring refactors to deepen modules — load `improve-codebase-architecture`.

## Philosophy / rationale

- Documentation is the source of truth. An undocumented structure inferred from code is evidence about today, not a rule the change must keep.
- Architecture changes on purpose. A change that records a new decision is judged on the coherence of its new shape, not on its distance from the old one.
- A finding states its basis. A reader can then tell a contradiction with a recorded decision from a pattern noticed in the code.

## Workflow

1. **Find the architecture record.** Search the repository for architecture or design docs, decision records, the domain glossary, module or service READMEs, and agent docs. Discover paths from the repository layout; never assume a fixed path. Read the documents that cover the change.
2. **Classify the basis.**
   - `documented`: the documents cover the change. Cite the documents that establish the model.
   - `partial`: the documents cover only part of the change. Name the gaps.
   - `absent`: no architecture documentation exists for the change.

   When the basis is `absent` or `partial`, ask the human to choose before judging:
   - For `absent`: supply or point to docs; infer the visible architecture from the code; use the default baseline in {{PATH:skills/style/style-architecture/BASELINE.md}}; or skip the architecture assessment.
   - For `partial`: supply docs for the gaps; infer only the gap parts; or report the gap parts as unassessed.

   In `review-pr`, the change brief carries this status and the dispatcher asks the human. On a direct invocation, ask with {{CAPABILITY:ask_user}}.
3. **State the model.** Name the components or contexts in scope, their ownership, dependency direction, ports and external boundaries, and where data and state live. Mark each claim with its basis: `documented`, `inferred`, or `default-baseline`.
4. **Assess the change.**
   - Check placement, boundary leaks, dependency direction and cycles, ownership of data and state, and cross-boundary coupling.
   - Check for a deliberate architecture change: a new decision record, updated architecture docs, or a declared redesign in the change description. Judge the new shape for coherence, consequences, and complete records. A stale record is an "update the record" finding, not a reason to revert.
   - A contradiction with `documented` architecture is `blocking` only when the change records no new decision.
   - A mismatch with `inferred` or `default-baseline` architecture is at most `should-fix`; state what was inferred and ask whether the change is intended.
   - Leave parts you cannot establish as gaps; do not fill them by guessing.
5. **Report findings.** Each finding names its basis, its severity (`blocking`, `should-fix`, or `nit`), the evidence (`path:line` or document section), the impact, and the options with their outcomes when a decision is needed. A change with no architecture problem passes; an unassessed gap reports as a gap.

## Red Flags

- Treating the current code shape as the intended architecture without saying it is inferred.
- Rejecting a deliberate redesign because it differs from the old structure.
- Recording a finding without its basis (`documented`, `inferred`, or `default-baseline`).
- Inventing an architecture model for an undocumented repository.

## See Also

- [style-code](../style-code/SKILL.md) — module-level naming, types, and function shape.
- [style-tests](../style-tests/SKILL.md) — test conventions that prove the boundaries.
- [technical-direction](../../engineering/technical-direction/SKILL.md) — choosing between architecture options and recording the trade-off.
- [improve-codebase-architecture](../../engineering/improve-codebase-architecture/SKILL.md) — turning architecture friction into a refactor plan.
- [review-pr](../../review/review-pr/SKILL.md) — the human PR review that uses this skill as its architecture lens.

## Verification checklist

- [ ] The architecture basis is stated: `documented`, `inferred`, or `default-baseline`.
- [ ] An absent or partial record was put to the human with the options before judging.
- [ ] Every finding states its basis, severity, and evidence.
- [ ] Deliberate architecture changes are judged on record and coherence, not on departure alone.
- [ ] Inferred or default-baseline mismatches are at most `should-fix`.
- [ ] Undocumented areas are reported as gaps, not guessed.
