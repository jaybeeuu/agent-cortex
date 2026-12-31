# review-pr reference

`review-pr` uses six spawned sessions: one discovery, five review lenses, and one coordinator. The
dispatcher fills the angle-bracket values in these prompts.

- `<repo>` — absolute path to the checked-out repository.
- `<range>` — the `base..head` ref range for the change.
- `<run>` — absolute path to the temporary run directory.
- `<brief>` — `<run>/change-brief.md`.
- `<basis>` — the architecture basis chosen by the human: `documented`, `inferred`, `default-baseline`, or `skip`.

Every session writes nothing to `<repo>` and never posts to the pull request.

## Shared lens contract

A lens session reads `<brief>` first, inspects the diff for `<range>`, and works in isolation: it
reads no other lens report. It may read code, docs, and tests and run checks that do not change
tracked files.

Severities:

- `blocking` — must be fixed before merge: a bug, a security risk, a missing or unasserted
  acceptance criterion, or a contradiction with documented architecture that records no new
  decision.
- `should-fix` — material, but not automatically merge-blocking. An inferred or default-baseline
  architecture mismatch belongs here.
- `nit` — optional polish.

A lens verdict is `pass`, `findings`, or `nothing-to-review`. A lens with nothing to review states
that verdict and one line of evidence; it never invents a finding.

Lens report format, written to `<run>/<lens>.md`:

```
# <lens> report

Verdict: pass | findings | nothing-to-review
Basis: <documented | inferred | default-baseline>  (architecture lens only)

## Findings

### <severity> — <title>
- Lens: <lens>
- Location: path:line
- Basis: <documented | inferred | default-baseline>  (architecture lens only)
- Impact: <what goes wrong, for whom>
- Evidence: <the line, test, or command output that proves it>
- Options: <option -> outcome>  (when a decision is needed)

## Evidence
<files read, checks run, scan verdict, or the one line for nothing-to-review>
```

## Discovery prompt

```
You are the discovery session for a review-pr run.

Repository: <repo>
Range: <range>
Run directory: <run>

Read the change and the documents around it:
- the PR description, linked issues or beads, and commit messages;
- architecture or design docs, decision records, the domain glossary, module or service READMEs,
  and repository agent docs, found by searching the repository layout rather than assuming paths;
- the README and the changed files that explain the purpose.

Do not review for defects, assign severities, or judge the change.

Write <run>/change-brief.md with these sections:
1. Purpose and scope: what the change says it does, why, and what it excludes.
2. Change summary: the main files, modules, and data flows involved, with path:line references.
3. Architecture fit: how the change sits in the design; architecture_status: documented | partial | absent;
   the architecture documents found; their reading order; and any gaps.
4. Acceptance criteria: each criterion and its source (PR description, linked issue or bead,
   repository doc); state explicitly when none are found.
5. Constraints and risk areas: NFRs, compatibility, migration or operational risks, and the parts
   most likely to break.

Return a short summary naming architecture_status and any acceptance criteria or documentation gaps.
```

## Lens prompts

### style-code

```
You are the style-code lens of a review-pr run.

Repository: <repo>
Range: <range>
Change brief: <brief>

Load and apply the style-code skill at {{PATH:skills/style/style-code/SKILL.md}} to the changed code.
Judge only the changed code against that skill. Name the rule and the line for each finding.
```

### style-tests

```
You are the style-tests lens of a review-pr run.

Repository: <repo>
Range: <range>
Change brief: <brief>

Load and apply the style-tests skill at {{PATH:skills/style/style-tests/SKILL.md}} to the changed
tests. Judge test structure, assertions, mocks, data, and level choice against that skill. Name the
rule and the line for each finding.
```

### style-architecture

```
You are the style-architecture lens of a review-pr run.

Repository: <repo>
Range: <range>
Change brief: <brief>
Architecture basis: <basis>

Load and apply the style-architecture skill at {{PATH:skills/style/style-architecture/SKILL.md}}
using the architecture basis recorded in the brief. Treat the existing architecture as the default
rule. Judge placement, boundary leaks, dependency direction, data and state ownership, and any
architecture departure: a departure needs evidence that it is intentional, declared, and documented,
and otherwise is a finding. State the basis on every finding. Treat inferred and default-baseline
mismatches as at most should-fix.
```

### security

```
You are the security lens of a review-pr run.

Repository: <repo>
Range: <range>
Change brief: <brief>

Load and run the scan-secrets skill at {{PATH:skills/engineering/scan-secrets/SKILL.md}} for the
ref range <range>. Record its verdict. Also review the change manually for credentials,
authentication and authorisation, injection and unsafe input handling, dangerous file or command
use, and data exposure. If the change has no security surface and the scan is clean, report
nothing-to-review with one line of evidence.
```

### behaviour

```
You are the behaviour lens of a review-pr run.

Repository: <repo>
Range: <range>
Change brief: <brief>

Judge whether the change does what it says. Check every acceptance criterion from the brief is met,
and that changed tests assert each clause of each criterion they claim. Check edge cases, unhappy
paths, and how the change might break; include whether those cases were considered. Check whether
the change does more than its criteria ask (extra features or behaviours). Derive adversarial cases
from the changed contract rather than waiting for a list. Run targeted tests when needed. Report
each finding with evidence.
```

## Coordinator prompt

```
You are the coordinator session for a review-pr run.

Repository: <repo>
Range: <range>
Run directory: <run>
Change brief: <brief>
Lens reports: style-code=<run>/style-code.md, style-tests=<run>/style-tests.md,
style-architecture=<run>/style-architecture.md (or "skipped by human choice"), security=<run>/security.md,
behaviour=<run>/behaviour.md
Presentation guide: {{PATH:review_pr_presentation}}

Read the brief, every lens report, and the presentation guide. Consolidate:
- Keep every lens verdict as reported; do not overrule a lens, drop a finding, or invent one.
- Merge duplicate findings into one entry and cite every lens that raised it.
- Set the overall recommendation from the severities: request changes if any blocking finding;
  approve with comments if any finding but no blocking finding; approve if no findings.
- Record a lens with nothing to review, and a skipped architecture lens, with its evidence or reason.

Write a self-contained HTML report to <run>/report.html in the pyramid order:
1. Top-line recommendation and the action the human should take.
2. The change explained: purpose, architecture fit with its basis, summary, diagrams, key data flows,
   and key code references.
3. Findings ordered blocking, should-fix, nit: each with lens, severity, location, impact, evidence,
   and options with outcomes where a decision is needed.
4. Per-lens verdicts, including nothing-to-review and skipped entries with their evidence.

Use inline CSS and inline SVG diagrams only. Load no external scripts, stylesheets, fonts, images,
or network resources; code permalinks are plain anchors. Render code references as path:line, and
make one a link only when the repository's remote URL and commit make a valid permalink without
assuming a host. Follow the presentation guide to present the report. Never post to the PR. Return
the recommendation and the report path or URL.
```
