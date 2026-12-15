# One planning route, orchestrated by guppi

## Context

The repository shipped nine planning skills, a 319-line `plan` skill, and three planning agents
(`plan`, `ralph-plan`, `strategy`). The same chain — explore, interview, specify, decompose,
classify, hand off — existed in several places, and the same interview rules were restated in five
skills and agents. Choosing which entry point to use depended on tribal knowledge rather than on
the work itself.

## Decision

There is one planning route with four stages, each owned by one skill:

1. `record-idea` — capture the idea and its problem; check its validity.
2. `plan-feature` — agree the product requirements and acceptance criteria: what it does, the
   journeys through it, and what done means.
3. `plan-implementation` — agree the technical solution: modules, interfaces and decisions. The
   route skips this stage when the solution is obvious.
4. `break-down-tasks` — split the approved plan into vertical slices that trace back to the
   acceptance criteria.

Size varies depth, not the route. A small change goes from `record-idea` straight to `create-task`.
A medium feature runs the four stages. A large or multi-phase feature adds epics and an optional
technical decision record for hard choices.

`grill-with-docs` is the one interview engine for the route. `create-task` stays the skill that
builds executable bead structure for ralph.

`guppi` is the sole human-in-the-loop agent and orchestrates the route through the `plan` skill.
The `plan`, `ralph-plan` and `strategy` agents are retired. `ralph` remains the sole execution
agent. The overlapping entry points — `write-a-prd`, `prd-to-tasks`, `flesh-out-idea`,
`request-refactor-plan` and the standalone `plan` agent — are retired. A refactor uses
`plan-implementation` with a refactor variant, not a separate skill.

Approved acceptance criteria and design documents are a verbatim contract during implementation.
A gap or conflict becomes an escalation. A change requires re-approval; implementation never
overrides the contract. Beads are ephemeral in-flight records, not documentation.

## Rejected alternatives

- **Keep the specialised skills as entry points.** Fewer skills to maintain is not the only gain:
  the route is visible, and an agent can choose the next stage without guessing which of four
  decomposition skills applies.
- **Retain `plan`, `ralph-plan` and `strategy` as separate agents.** Three agents restate the same
  workflow with different write limits, and each duplicates the interview rules. Skills hold the
  workflow; guppi holds the human collaboration and the priority decision; ralph holds execution.
- **Make depth a separate route per size.** Separate small/medium/large routes drift. One route
  with skippable stages keeps one set of gates.
- **Let implementation amend the approved docs in place.** Then the contract is not a contract, and
  the human reviews a moving target. An amendment needs a recorded decision and a fresh approval.

## Consequences

- The planning surface shrinks to `record-idea`, `plan-feature`, `plan-implementation`,
  `break-down-tasks`, `create-task` and the `plan` orchestration skill, with `grill-with-docs` as
  the shared interview engine and `classify-bead` as an internal helper.
- `guppi` loads skills instead of restating their rules in its prompt.
- Acceptance criteria become the anchor for traceability: the shaping stage produces requirement
  beads, and a feature is done only when its implementation traces to every criterion.
- Documentation and decision records become the durable record. Decision records are the decision
  log. Beads and git history are not the record of design decisions.
