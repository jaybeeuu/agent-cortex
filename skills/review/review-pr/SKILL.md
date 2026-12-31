---
name: review-pr
description: "Reviews a pull request in isolated sessions for style, tests, architecture, security, and behaviour, then presents one collated report. Use when asked to \"review this PR\", \"review pull request 260\", or \"review my changes\"."
argument-hint: "<pr-url-or-ref>"
disable-model-invocation: true
---

# Review a Pull Request

## When to use

- The human asks for a review of a pull request, by URL, number, or branch range.
- The human wants independent style, test, architecture, security, and behaviour findings on one change.
- The human wants the change explained as well as judged, with a collated report they can act on.

## When NOT to use

- The pipeline's stage review of a bead — use `run-pipeline-stage` instead.
- One question about one style guide — load `style-code`, `style-tests`, or `style-architecture` directly.
- A secret scan alone — load `scan-secrets`.
- Posting a review, approving, or merging a PR — this skill never writes to the PR.

## Philosophy / rationale

- Separate sessions stop one lens from absorbing the pass: each question gets a fresh context and its own verdict.
- A change brief comes before the lenses so every session judges against the same purpose, architecture, and acceptance criteria.
- The report leads with the verdict because the human is choosing whether to act; the explanation and evidence follow.

## Workflow

1. **Resolve the target.** Accept a PR URL, PR number, or local `base..head` ref range. Confirm the current directory is a local checkout of the target repository; never clone a repository on your own. When the URL names another repository, stop and ask the human to run from that checkout. Resolve the base and head refs, and fetch the PR ref from the remote when needed.
2. **Create the run directory.** Create a unique temporary directory and keep its absolute path. Use it for the change brief, lens reports, and HTML report; write nothing into the reviewed repository.
3. **Spawn the discovery session.** Use {{CAPABILITY:task}} with the discovery prompt from {{PATH:skills/review/review-pr/REFERENCE.md}}. Pass the repository path, target range, and run directory. The session writes `change-brief.md` there and returns a summary.
4. **Resolve the architecture basis.** Read `architecture_status` from the brief. If it is `absent` or `partial`, ask the human with {{CAPABILITY:ask_user}}:
   - `absent`: supply or point to docs; infer visible architecture from the code; use the default baseline; or skip the architecture lens.
   - `partial`: supply docs for the gaps; infer only the gap parts; or report the gaps as unassessed.

   Write the choice into `change-brief.md` before continuing.
5. **Spawn the lens sessions in parallel.** Call {{CAPABILITY:task}} once per lens in one round, using the prompts from {{PATH:skills/review/review-pr/REFERENCE.md}}. The lenses are `style-code`, `style-tests`, `style-architecture`, `security`, and `behaviour`. Skip the `style-architecture` lens when the human chose `skip`, and record that choice for the coordinator. Give every session the repository path, target range, run directory, brief path, and architecture basis. Each writes `<lens>.md` and returns a short summary. Wait for all applicable lenses.
6. **Spawn the coordinator session.** Use {{CAPABILITY:task}} with the coordinator prompt from {{PATH:skills/review/review-pr/REFERENCE.md}}, the run directory, the brief, all lens report paths, the architecture skip note when present, and the presentation guide at {{PATH:review_pr_presentation}}. The coordinator collates, writes the HTML report, presents it, and returns the recommendation and report location.
7. **Report to the human.** Relay the top-line recommendation and the report path or URL. Keep the run directory and mention its path. Do not post to the pull request.

## Red Flags

- One session reviewing every lens to save time.
- A lens session reading another lens's report.
- The dispatcher judging a finding or overruling a lens.
- Writing a report or brief into the reviewed repository.
- Posting to the PR, approving, or merging.

## See Also

- [style-code](../../style/style-code/SKILL.md) — the style-code lens loads this skill.
- [style-tests](../../style/style-tests/SKILL.md) — the style-tests lens loads this skill.
- [style-architecture](../../style/style-architecture/SKILL.md) — the architecture lens loads this skill.
- [scan-secrets](../../engineering/scan-secrets/SKILL.md) — the security lens runs this scan.
- [run-pipeline-stage](../../workflow/run-pipeline-stage/SKILL.md) — the pipeline's four-lens review for beads.

## Verification checklist

- [ ] Target resolved on a local checkout; no repository cloned.
- [ ] Discovery session wrote `change-brief.md`.
- [ ] Architecture basis resolved; absent or partial asked the human and recorded the choice.
- [ ] All applicable lens sessions ran in parallel and wrote their reports.
- [ ] Coordinator session collated without overruling a lens.
- [ ] Report follows the presentation guide and the pyramid order.
- [ ] Recommendation and report location returned to the human.
- [ ] No repository files changed and nothing posted to the PR.
