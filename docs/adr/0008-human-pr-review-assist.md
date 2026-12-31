# A human-invoked PR review assist alongside the pipeline review

## Context

The four-lens review in `0001-four-lens-review.md` serves the pipeline: it runs on bead chores,
records a verdict per lens, and drives fix rounds in the tracker. A human reviewing an arbitrary
pull request has no bead tree and no pipeline run, and needs something different: the change
explained, inspected through independent lenses, and returned as one report they can act on.

Reviewing a large change in one session loses the separation four lenses exist to create: one
question wins the pass and the others are covered by "otherwise looks fine". The human also needs
to understand the point of the change before they can judge its defects.

## Decision

`review-pr` is a standalone, human-invoked review path for a pull request. The invocation session
is a thin dispatcher. It runs a discovery session that writes a **change brief** — purpose,
architecture fit, key documents in reading order, acceptance criteria and their source, and risk
areas — then runs five isolated lens sessions in parallel (`style-code`, `style-tests`,
`style-architecture`, `security`, `behaviour`), then spawns a coordinator session that collates and
presents one report.

- Five lenses, each its own sub-agent session; a lens reads no other lens report and writes its own
  verdict.
- The coordinator merges duplicate findings, cites the lens behind each, records "nothing to
  review" with evidence, and never overrules a lens.
- The report uses pyramid order: top-line verdict and action, then the change explained with
  diagrams and code references, then findings by severity with options and outcomes, then per-lens
  verdicts. Severities are `blocking`, `should-fix`, and `nit`.
- Presentation forks by harness: a Claude artifact on Claude Code, or a self-contained HTML file
  opened in the default browser elsewhere. The fork is a path row selecting `docs/review-pr/presentation-claude.md`
  or `docs/review-pr/presentation-html.md`, not a null capability token.
- `style-architecture` is a new macro architecture skill, separate from module-level `style-code`.
  It judges against repository documentation and treats the existing architecture as the default
  rule for every change. With documentation absent or partial it asks the human to supply docs,
  infer the visible architecture, use the default DDD and ports-and-adapters/hexagonal baseline, or
  skip. Every finding names its basis as `documented`, `inferred`, or `default-baseline`. A change
  may depart from the existing architecture only when it is intentional, declared, and documented;
  an unintended, undeclared, or unrecorded deviation is a finding. With that evidence, the new
  shape is judged on coherence and records. Inferred mismatches never exceed `should-fix`.
- The path writes no beads, no `defect:*` labels, and no pipeline records. It is a review assist,
  not a gate, and may later be called at the end of an epic pipeline.

## Rejected alternatives

- **Reuse the pipeline review stages for PRs.** They require a bead tree, stage chores and a fix
  loop; an arbitrary PR has none of those, and inventing them would turn a review assist into a
  tracker write.
- **One session reviewing all lenses.** This repeats the failure that produced the four-lens
  review: one question holds the pass and the rest are lost.
- **A coordinator that may overrule a lens.** A lens whose verdict does not count returns the
  review to one opinion with extra steps.
- **Letting the coordinator spawn its own children.** The invocation session dispatches flat, so
  the coordinator stays a spawned session while no harness has to support nested sub-agents.
- **Silently defaulting an undocumented architecture.** Applying DDD and ports-and-adapters without
  asking would generate findings the human never agreed to judge and could thwart a deliberate
  redesign.

## Consequences

- Each review spawns six sessions: discovery, five lenses, and the coordinator. The human waits for
  the discovery session before the lenses start, but the lenses run in parallel.
- The run leaves temporary files outside the reviewed repository. The human keeps the report path
  and removes the directory if they wish.
- `style-architecture` gains a baseline reference document and a cross-link from `style-code`, whose
  content stays otherwise unchanged.
- The pipeline's four-lens review is unchanged until the human PR review is integrated with it.
- `token-map.json` gains a `review_pr_presentation` path row, whose fork rationale lives in
  `docs/harness-forks.md`.
