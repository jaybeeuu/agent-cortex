# In-flight decisions on main, and NFRs as requirements

## Context

Feature design happens on isolated branches and in ephemeral beads. A decision made for one feature
is invisible to a parallel feature until both merge, so two features can contradict each other
without anyone seeing it.

Non-functional requirements were treated as an implementation concern. That left latency,
security, privacy and operability unmeasured until late, and made "done" depend on whichever
implementation happened to be built.

## Decision

A decision record lands on `main` at decision time, independent of implementation. An accepted
decision always lands as a short record on `main`. A proposal that other work must see lands with
status `proposed`. Current-state documentation still changes on `main` only when the change it
describes lands there.

Every design skill begins by reading the decision records for the affected bounded contexts. A
record it depends on or contradicts is linked. A parallel decision that conflicts creates a
superseding record, never an edit hidden on a branch. A bead may hold a draft record id while work
is exploratory; the committed decision record is what other features can find.

Non-functional requirements are requirements. `plan-feature` elicits them with measurable
acceptance criteria and creates requirement beads for them beside the functional criteria.
`plan-implementation` records how the design satisfies them and any constraint decision. The same
dependency edges trace them to implementation and verification.

## Rejected alternatives

- **Keep in-flight decisions on their feature branch.** Parallel features cannot see them, and the
  contradiction appears at merge time, when it is most expensive.
- **Use the bead tracker as the decision index.** Beads are ephemeral and scoped to one workspace.
  Losing the tracker would lose a decision that was already agreed.
- **Wait for implementation to merge before recording a decision.** The record arrives too late to
  guide other work, and the reasoning is reconstructed from memory.
- **Treat NFRs as technical design detail.** A non-functional requirement without a measurable
  acceptance criterion cannot be verified, and its ownership falls between product and technical
  work.

## Consequences

- `docs/decisions/` on `main` is the shared, discoverable decision log for accepted and proposed
  decisions; branches carry code and current-state doc updates, not the only copy of a decision.
- Parallel designers must check for conflicts with `proposed` records before handoff.
- Decision records that touch more than one context link the affected contexts.
- Requirement beads cover functional and non-functional criteria, and both use the same
  traceability edges.
