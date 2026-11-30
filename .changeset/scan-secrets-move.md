---
"@jaybeeuu/agent-cortex": minor
---

The secret scan moves from `skills/review/review-security` to `skills/engineering/scan-secrets`, so
the command every install exposes is now `/scan-secrets` and `/review-security` no longer resolves.
The move records what the skill is: a deterministic scan that runs before a commit, not a
review-stage lens. Its trigger is widened to a scan before a document is minted, beside the existing
pre-commit and during-review triggers.

The body shrinks from 108 lines to 30 — philosophy, red flags, rationalisation rows and the
motivational example are cut, and the gitleaks scan stays the only thing it runs. The installer is
named by a `{{PATH:...}}` token, so it resolves in both staged installs instead of by `find ~`.
Every reference in the shipped skills, agents and docs names `scan-secrets`.

The `review-security` pipeline stage is unchanged: the stage id, its `stage:review-security` label
and the four-lens brief still carry that name, and the review playbook still invokes the scan first.
