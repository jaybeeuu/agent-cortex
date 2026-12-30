# Install-time harness forks

This file is repository documentation only: it is not in the published `files` list, it has no
`token-map.json` entry and no skill reads it, so it carries no `{{PATH:...}}` token and
`test/installed-docs.test.mjs` never sees it.

A **fork** is one authored text that renders a different mechanism on each harness. The
`token-map.json` row holds the two values; the installer substitutes the token at install time;
nothing downstream branches on the harness. Each section below records one fork, or one pair of
related forks: what it is, the value on each harness, the authored home, and why the fork exists
instead of a single mechanism.

Five sections are documented here: three extracted from `## Agent Conventions` in `AGENTS.md`, and
the `report.mjs` filesystem searches and the `review-pr` presentation fork from `## Skill Conventions`.

## The planner ↔ ralph peer channel

**What the fork is.** The peer channel ships as skill text alone, forked at install time through
`token-map.json`:

| Token | pi | claude |
|---|---|---|
| `{{CAPABILITY:peer_send}}` | the `pi-peer` package's `peer_send` tool | the built-in `SendMessage` tool |
| `{{CAPABILITY:peer_list}}` | the `pi-peer` package's `peer_list` tool | the built-in `ListAgents` tool |

**Authored home.** The convention lives once in `skills/workflow/ralph/REFERENCE.md` and is
cross-referenced from `plan`. Only its `### Transport` subsection differs per harness, while the
message kinds and the acknowledgement rule stay byte-identical.
`test/skill-transport-render.test.mjs` stages both installs and proves it.

**Why the fork exists.** A consuming repository installs `@cryptolibertus/pi-peer` itself. It is
never a `package.json` dependency of this package and never part of the bundled `pi.packages`
closure, so no mechanism is shared and each harness supplies its own.

Two editing rules follow from the byte-identical render:

- A change to the acknowledgement rule, or to what a kind carries, goes in the shared text and
  never into a per-harness `### Transport`. A rule that held on one harness only would break the
  render.
- A new kind goes in both places: its row in the shared `### Message kinds` table, and its
  kind-to-intent row in `### Transport`. The intent is a `pi-peer` parameter with no Claude Code
  counterpart. That table is plain text inside the forked subsection, so it renders identically on
  both sides, and the shared table states no intent.

`pi-peer`'s `peer_get` and `peer_await` have no Claude Code counterpart, so they are named only
inside the harness-labelled `pi-peer` runbook. A null claude mapping would drop the token and leave
the sentence broken.

**Read the installed package.** The pi runbook states the installed package's own behaviour:
`await` defaults true, and a send returns a `messageId`. Read the installed
`@cryptolibertus/pi-peer` when you touch that text. The drift this convention was corrected for
came from quoting an earlier version.

## The post-merge watch

**What the fork is.** The watch forks through the single row `{{CAPABILITY:post_merge_watch}}`:

| Token | pi | claude |
|---|---|---|
| `{{CAPABILITY:post_merge_watch}}` | `post-merge-watch`, this package's own extension | the built-in `ScheduleWakeup` tool |

The values differ in kind — an extension on one side, a tool on the other. So the surrounding prose
describes only what both do (the session resumes, the check runs again, the verdict table is
unchanged) and never a call shape.

**Authored home.** `skills/workflow/run-pipeline-stage/playbooks/post-merge.md` is its one authored
home. The stage instructions, the three verdicts and the escalation rule stay outside that section
and byte-identical across renders. `test/post-merge-transport-render.test.mjs` stages both installs
and proves it.

**Why the fork exists.** A watcher is a property of the session. So the no-watcher fallback is
plain prose in the same section: it survives both renders, and neither side is assumed to have the
mechanism.

**Why `ScheduleWakeup` and not `Monitor`.** The claude value is `ScheduleWakeup` because it is a
self-paced re-prompt, while `Monitor` is an event watcher behind a feature flag that defaults off
(`isEnabled(){return T("tengu_amber_sentinel",!1)}` in 2.1.294). A skill installed on an arbitrary
machine cannot rely on a gated capability, so the row names the mechanism every session has.
Re-check that flag before changing the row; do not promote `Monitor` on the strength of its presence
in the binary.

## ralph's idle watch

**What the fork is.** The watch forks through the single row `{{CAPABILITY:idle_watch}}`:

| Token | pi | claude |
|---|---|---|
| `{{CAPABILITY:idle_watch}}` | `idle_watch`, this package's own extension | the built-in `ScheduleWakeup` tool |

**Authored home.** The policy is authored once in `agents/ralph/agent.md` (`## Idle watch`) with the
detail in `skills/workflow/ralph/REFERENCE.md` (`## Idle Watch`). The shared text states only what
both mechanisms do (the session resumes, the check runs again, only a changed answer resumes it)
and never a call shape. The no-watcher fallback is plain prose in its own subsection, so both
renders keep it.

**Why the fork exists.** Unlike `post_merge_watch`, both values are model-callable tools, so the
row is also named in ralph's per-harness `tools` lists: a mechanism left out of that list is one
the model cannot call, which would leave the policy as prose it cannot act on.
`test/capability-map.test.mjs` holds the `idle_watch` row and ralph's per-harness `tools` lists;
`test/ralph-idle-watch-render.test.mjs` stages both installs to prove the fork.

**Why the policy states no bound.** pi's watch is session-scoped with no tick limit, while
`ScheduleWakeup` spends a scheduled instant. The shared rule is therefore only that ralph arms the
watch at startup, and arms it again whenever a wake finds it gone.

## `report.mjs` filesystem searches

Both searches in `skills/review/review-report/scripts/report.mjs` are recorded forks, because an
install puts these files at a different depth from the authored tree — pi keeps
`skills/<group>/<name>/`, claude flattens it to `skills/<name>/`.

`locateWriter` walks up from the script's own path for `scripts/lib/feedback.mjs`, which it imports
at run time: an authored specifier is resolved by node, not by the composer, so no token can
substitute it, and the `feedback_writer` and `feedback_writer_scalar` `paths` rows exist only to
ship that module and `scripts/lib/yaml-scalar.mjs` — a second renderer, or a second copy of the
shared module, is the drift they prevent.

`vocabularyMarkdown` walks up for `review-defects/SKILL.md` and parses its table at run time: a
token renders one install's path at install time, while the walk also reaches the copy
`test/review-report.test.mjs` vendors into a temp root, and one vocabulary file serves the authored
tree, both installs and that copy.

## `review-pr` report presentation

**What the fork is.** The presentation step forks through the path row `{{PATH:review_pr_presentation}}`:

| Token | pi | claude |
|---|---|---|
| `{{PATH:review_pr_presentation}}` | `docs/review-pr/presentation-html.md` | `docs/review-pr/presentation-claude.md` |

**Authored home.** `skills/review/review-pr/SKILL.md` and its `REFERENCE.md` name the path row once;
the coordinator session reads the guide its install resolves to. The claude guide publishes the
self-contained HTML with the `Artifact` tool; the pi guide opens the HTML in the default browser.

**Why the fork exists.** Claude Code's hosted `Artifact` tool renders a local HTML file into a
private page. pi has no artifact surface, so the same report is written as self-contained HTML and
opened in a browser. The two mechanisms need different instructions, so the fork selects a guide
rather than naming one tool. A null-mapped capability token would drop on pi and warn at install
time, which a shipped skill must avoid; a `PATH` row selects the right guide without a null token.

**Why both guides ship in both installs.** `installShippedFiles` copies every `docs/` path named in
the token map, so both guides sit in both staged trees. Only the harness's resolved path is named
in its rendered skills; the other guide is inert.
