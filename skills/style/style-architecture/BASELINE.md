# Default architecture baseline

Use this baseline only when the human chooses `default-baseline` for a change whose architecture is
undocumented. It is a lens for judgement, not a claim about the repository. Label every finding
from it `default-baseline`.

## Model

- **Domain boundaries.** Group behaviour by domain concept and bounded context. Keep one ubiquitous
  language inside a context and translate at its boundary.
- **Dependency direction.** Dependencies point inward. Domain logic sits at the centre; delivery
  and infrastructure sit at the edges.
- **Ports and adapters.** The core declares the ports it needs; adapters implement them for
  transport, storage, and external systems. The core contains no framework or I/O imports.
- **Ownership.** One component owns each piece of state, data, and domain rule. Other contexts reach
  it through a port or boundary, never through its internals.
- **Composition.** Assemble the core and its adapters at an outer composition root, not inside
  domain code.

## Checks

1. Does a domain concept or rule cross a boundary by direct import, shared table, or leaked type?
2. Does an inner layer depend on an outer layer, a framework, or I/O?
3. Does a new component sit inside an existing context, or does it need its own boundary and owner?
4. Does one component own each piece of state, with changes routed through its interface?
5. Is an interface a port at the boundary rather than a pass-through over internals?
6. Does a change that departs from this baseline record its new shape and the reason?

## Guardrail

The existing architecture is the default. A change that departs from this baseline or the visible
architecture must be intentional, declared, and documented: it explains why, names the new shape in
its description or commit, and records the decision or updated architecture docs. Without that
evidence, report the departure as unintended. With it, judge the new shape for coherence and
consequences. An inferred or default-baseline mismatch is at most `should-fix` and asks whether the
change is intended.
