# Documentation by bounded context, with decision records as the log

## Context

Documentation was split into a product tree and a technical tree. That split cut across the
bounded contexts that own the language and the model, and a change to one context had to be
tracked across two places.

Decision records were split into RFCs and ADRs, which restated the same content. Superseded
records were deleted because git kept them, but a git diff cannot say why a decision was
superseded. Beads held decisions while work was in flight, yet beads are ephemeral work records and
may be lost.

## Decision

Current-state documentation is organised by bounded context, not by product/technical trees. Each
context keeps a product document and a technical document as separate files, plus its glossary.
Cross-context journeys, decision records and the context map live at the top level under `docs/`.
A single-context repository collapses to a root `GLOSSARY.md`, `docs/product.md` and
`docs/technical.md`.

There is one decision record type in `docs/decisions/`. A record carries the context, options,
decision, trade-offs and consequences, and a status of `proposed`, `accepted` or `superseded`.
Decision records are the decision log. There is no separate design change log. A record is never
deleted: superseding it creates a new record that links back, and the old record changes status
and links forward.

Current-state documentation is the collapsed, human-readable view. It links to the decision
records behind it, and it changes on `main` only when the change it describes lands there.

The approved product and technical documents are committed to the feature or epic branch before
implementation starts. They are the verbatim contract: implementation treats them as read-only,
and a gap or conflict becomes an escalation. A change needs a new decision record and a fresh
approval.

## Rejected alternatives

- **Two trees, product and technical.** Keeps the two audiences apart, but splits each bounded
  context in two and forces every change to find its place twice.
- **Separate RFC and ADR documents.** Duplicates the options and trade-offs, and leaves two
  artefacts to keep in step.
- **A separate design change log.** A second chronological document repeats the decision records
  and drifts from them. The records themselves, with links between superseding records, are the
  log.
- **Delete a superseded record because git keeps it.** Git shows that text changed, not why the
  decision was reversed, and not what was traded away.

## Consequences

- A project's docs are discovered per bounded context; the writing skills must follow the
  project's context map rather than a fixed layout.
- Every current-state document carries links to the decision records it rests on, so a reader can
  move between the collapsed view and the reasoning.
- Superseded records accumulate. That is the point: the log is the reasoning, and records are
  short.
- The decision-record format and the deletion rule in the domain-modeling skill change to match:
  records are superseded in place, never deleted.
