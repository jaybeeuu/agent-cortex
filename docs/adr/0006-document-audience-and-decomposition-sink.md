# Document audience and one decomposition skill

## Context

Documents serve two readers: a person who reviews and carries the design forward, and an agent that
needs precise detail to act. Writing separate documents for each reader lets them drift, and a
human-facing document that hides the detail an agent needs sends the agent back to guesswork.

`spec-to-tickets` decomposed a spec into external-tracker tickets while `break-down-tasks`
decomposed it into implementation slices. Both answered the same question and produced different
vocabularies.

## Decision

One document serves both readers. The human-facing front stands alone: a person can review the
context, options, decision, trade-offs and consequences without reading further. Where an agent
needs more precision, an agent appendix follows the front, marked for agents and linked from it.
The document holds no duplicate statements: a fact appears once, and the front and the appendix
must agree. The audience skills state the no-duplication and agreement rules; the artefact skills
define the front.

Document-only-for-agents files (`AGENTS.md`, `SKILL.md`, prompts, playbooks) stay separate and
follow `style-agent-docs`.

Documentation skills are `style-human-docs`, `style-agent-docs` (renamed and moved from
`writing-for-agents`), `style-product-doc`, `style-technical-doc`, `style-decision-record`, and the
existing general `style-documentation`.

`break-down-tasks` owns all decomposition. Its default sink is beads. An external-tracker sink
produces tickets through `write-a-ticket`. The map-agree-then-draft procedure moves into
`break-down-tasks`, and `spec-to-tickets` is retired.

## Rejected alternatives

- **Two documents, one for humans and one for agents.** They drift, and the reader never knows
  which is authoritative.
- **An agent-only appendix in a separate file.** It looks like a second source of truth. Inside the
  same document, the appendix is visibly subordinate to the front.
- **Keep `spec-to-tickets` beside `break-down-tasks`.** Two decomposition skills give different
  answers about how to slice the same spec.

## Consequences

- Every design document can be reviewed front-first; an agent reads the whole document.
- A writer who cannot state a fact once has to decide whether it belongs to the front or the
  appendix, not repeat it in both.
- `write-a-ticket` remains the external ticket format skill; `spec-to-tickets` is removed.
- `break-down-tasks` carries the map-agree-then-draft step for every sink.
