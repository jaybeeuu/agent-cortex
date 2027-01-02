# Changelog

## 5.0.0

### Major Changes

- deb3564: `review-report --file` now writes one local feedback item through `scripts/lib/feedback.mjs` — the
  writer `ctx feedback` uses — instead of opening an issue. It opens no issue, pushes nothing and
  reaches no network, so a report about this tool no longer lands in a public record. The item's area
  is the report's own scope and its body is the rendered report, unchanged.

  `--repo` and `AGENT_CORTEX_FEEDBACK_REPO` are gone, and with them the manifest repository lookup and
  the `gh issue create` request. **An existing command that passes `--repo` now exits with
  `unknown argument: --repo`.** Remove the flag: the destination comes from the writer, so it is
  `--dir <path>` for one run, then `AGENT_CORTEX_FEEDBACK_DEST`, then `~/.agent-cortex/feedback.json`,
  then `~/.agent-cortex/feedback/`. A copy that carries no install manifest files too, because no
  manifest is read.

  Both installs now also ship the shared `scripts/lib/` modules a shipped skill script runs, so
  `--file` works from a staged pi or Claude install and not only from a checkout.

### Minor Changes

- bdad747: Add the human-invoked `review-pr` skill for isolated multi-session PR reviews and the `style-architecture` skill for macro architecture assessment.
- 4de8a60: The pipeline now reviews one pull request per feature instead of one per implementation task.

  Each implementation task runs its own stages on `task/<task-id>` and ends at a new `integrate`
  stage that rebases onto `feature/<feature-id>` and merges the task into it. The feature owns the
  single `lifecycle:feature-pr` gate, blocked by every implementation task under it, plus the
  feature-level `post-merge` and `housekeeping` chores that wait behind the gate. Ralph opens one
  pull request from `feature/<feature-id>` to the default branch when the gate unblocks, and records
  its URL on the gate bead. An implementation task has no PR gate, post-merge check, or housekeeping
  chore.

- 3503397: `record-idea` now scores a newly recorded idea in the same turn, and `hitl-queue` and `prioritise` score every unscored bead the report names in the writable workspace before presenting the ranking. A missing or invalid strategy stops the scoring pass and names `strategise` instead of skipping silently.
- 03fd6b5: Report what a feature cost in the retro evidence helper. `skills/review/retro/scripts/evidence.mjs`
  now prints `schemaVersion: 2` with a `cost` object per session and per stage — billed tokens,
  peak context, dollars, and wall-clock start, end and duration — and a `totals` object for the whole
  feature. Billed tokens sum `input`, `output`, `cacheRead`, `cacheWrite` and `reasoning`; peak
  context is the highest `totalTokens` in the window, never a sum. A measure the transcripts do not
  carry is `null` and a `reason` names it. One session belongs to one stage chore, so a file that
  resolves to more than one is reported as a `violations` entry and costed to no stage.

### Patch Changes

- 19ebfa1: ralph's per-harness wake sections now describe only the installed harness's own idle-watch mechanism, and the pi check-script default resolves as a bundled path instead of a repository-relative path.
- 13835b6: `bd-tool` now states the rule that decides when a parent-child edge blocks readiness.

  A `parent-child` edge does not block a bead on its own. Reproduced on bd 1.3.1, a child stayed
  `bd ready` while its parent's own `is_blocked` flag was clear, and one open `blocks` dependency on
  the parent blocked every descendant. The skill states the two dependency types that block —
  `blocks` and `conditional-blocks` — the `waits-for` gate, which blocks on the target's open children
  rather than on the target itself, the parent statuses that never block, and the parenting rule that
  follows: parent a deliverable to an epic only when the epic is not itself blocked — a looser test
  than `bd ready`, which also excludes `in_progress`, `blocked`, `deferred`, `pinned` and `hooked`
  beads — and record any deliberate unparenting with `bd note`. It points at `bd ready --explain` for
  a block the parent's own dependency caused, and at `bd dep tree` plus `bd children` for a
  `waits-for` gate, where `bd blocked` names only the parent.

## 4.1.0

### Minor Changes

- d81ffc2: Documentation now has a stated two-layer model, and the document stage applies both layers.

  `skills/style/style-documentation` owns the split: a document has two readers, the human layer
  carries orientation and decisions, the agent layer carries the exact rule, and the order follows the
  audience. It names the counter-example that settles the shape — `AGENTS.md` and a `SKILL.md` are
  layer 2 only, because a human-facing line there spends every turn's context on prose no agent reads
  — and routes each layer to its owner by `{{PATH:...}}` token: layer 1 to `style-comms`, layer 2 to
  `writing-for-agents`. The rule is stated once; `writing-for-agents` and `maintain-agent-docs` cite it
  back in their See Also blocks and neither restates it. `maintain-agent-docs` also names the audit as
  the check that catches layer-2 drift.

  The document stage now names all four documentation skills, in both
  `skills/planning/create-task/templates/document.md` and
  `skills/workflow/run-pipeline-stage/playbooks/document.md`: `style-documentation` for what and
  whether to document, `style-comms` for the human layer's prose, `writing-for-agents` for any
  document an agent reads, and `maintain-agent-docs` gated on the change touching `AGENTS.md` or
  `docs/`. Both files keep the rule that the stage touches documentation and not source code, and the
  do-nothing outcome when no decision or macro behaviour changed.

- 065256a: `ctx feedback "<message>"` files one finding as a local markdown item and prints the path it
  wrote. The destination resolves from `AGENT_CORTEX_FEEDBACK_DEST`, then
  `~/.agent-cortex/feedback.json`, then the default `~/.agent-cortex/feedback/`, and a `--dir`
  override applies to one run. A second filing with the same area and title appends one dated evidence
  line instead of creating a second file. Nothing is published: an `issues:` destination is refused,
  and no code path reaches the network.
- fc928af: The pipeline's single review stage becomes four lenses — `review-behaviour`,
  `review-quality`, `review-tests` and `review-security` — plus a `review-coordinator` that waits on all
  four, so one bead expands into eleven chores instead of seven. The four reviewers depend on `verify`
  and nothing else, which lets them run concurrently; `document` waits on the coordinator, and the PR
  gate still waits on `document`. Each of the five carries its own `stage:<id>` label, so a rejection
  names the lens that raised it and fix rounds attach to that lens. `maxFixRounds` is unchanged.

  `pipeline.json` and the shipped `pipeline` formula declare the same stages in the same order, so the
  pour path and the per-stage path still produce one tree. Re-running `create-chores.mjs` still adopts
  an existing child by its role label and creates nothing.

- 039a10e: The grill pair now splits the way upstream does, and the glossary convention is renamed.

  `grilling` carries the interview method: a design tree worked in rounds, the frontier of answerable
  questions per round, each question numbered with a recommended answer worded so "yes" accepts it,
  and every fact the environment can answer found by a dispatched sub-agent instead of asked of the
  user. It also carries the bead-completion rule that `grill-me` used to hold.

  `domain-modeling` carries the documentation half — challenging terms, updating `GLOSSARY.md` inline,
  and offering ADRs only when a decision is hard to reverse, surprising without context, and the
  result of a real trade-off — with `GLOSSARY-FORMAT.md` and `ADR-FORMAT.md` beside it. The old
  `grill-with-docs/REFERENCE.md` is gone; these two files replace it.

  `grill-me` and `grill-with-docs` stay as the entry points: each is a short stub that names the skill
  it loads by `{{PATH:...}}`, so one phrase still routes to one skill. Both stubs, and `grill-with-docs`
  in the `ralph-plan` agent, now name `GLOSSARY.md` and `GLOSSARY-MAP.md` rather than `CONTEXT.md` and
  `CONTEXT-MAP.md`.

- 58a6670: Two skills arrive from the upstream collection, and the retro design bead is reshaped around them.

  `skills/review/retro` gains its `SKILL.md`: the retrospective loop over one finished feature, the
  evidence helper's four-signal gate and its `clean` verdict, the eight improvement categories (the
  upstream seven plus **review load**, which carries the implementation-vs-review rule as a category of
  its own), the fixed four-part findings block, the rank rule as a count over the evidence, the reading
  budget, and the handoff to `feedback` that files every finding. The skill sets
  `disable-model-invocation`, because a retro is deliberation about the tooling and runs when a chore
  or a person asks for it, never because a task half-matched its description; a playbook that needs it
  reads the file by path. It names the evidence helper by path, so no harness-specific tool name
  reaches the install.

  `skills/productivity/writing-for-agents` ships as reference: context pointers, the two loads, the
  information hierarchy, completion criteria, splitting, leading words and pruning, with a verification
  checklist and no numbered workflow. Its mechanics pointer goes to `write-a-skill`, so no sibling
  `SKILL-MECHANICS.md` is needed.

- 0cc8375: Adds the deterministic half of a retro: `skills/review/retro/scripts/evidence.mjs` takes a feature id
  and prints one JSON object — the session files a retro may read, with a time range each, the children
  with their stages and statuses, the `defect:*` labels, the `stage:fix` children, the blocked or
  re-dispatched stages, and the gate verdict.

  The gate fires on four signals, and a `clean` verdict names all four as checked rather than asserting
  nothing was wrong: a `defect:<class>` label, a `stage:fix` chore (attributed to the stage its fresh
  instance blocks on), a stage whose newest trail checkpoint records a blocked outcome, and a stage chore
  carrying more than one `dispatched:` record or a `(re-run N)` title.

  Transcripts are located from the dispatch record ralph already writes on the bead — `cwd`, the
  dispatch instant and a session reference — then from the harness session store for that cwd and
  window. Both stores are configuration: `--pi-sessions`/`--claude-sessions`, then
  `AGENT_CORTEX_PI_SESSIONS`/`AGENT_CORTEX_CLAUDE_SESSIONS`, then each harness's own layout under the
  user's home directory. A feature with no dispatch record reports an empty session list and
  `"transcripts": false`, so the retro can say it read bead data only. Each resolved session carries the
  range to read inside its own file: it starts at the dispatch instant, or at the file's own start when
  that is later, and it ends at the owning bead's newest write, or at the file's start when that is
  later still. A pi file carries its start in its name; a Claude Code transcript carries it on its first
  line, because the file is appended to while the session runs and its modification time is the
  session's end. The helper calls no model, makes no network request, and runs two read-only tracker
  queries.

  A bead that cannot be read exits 1, and an id that does not own a pipeline — a stage chore, or a
  decision bead — is refused with exit 2.

- fbe0d64: The secret scan moves from `skills/review/review-security` to `skills/engineering/scan-secrets`, so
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

### Patch Changes

- 349ee54: The shipped skill anatomy gains a **Naming and grouping** section: a skill's name and its group
  name the subject the skill is about, never the stage that fires it, and the section carries the test
  a reader applies — "does this name still describe the skill when a different stage calls it?"
  `AGENTS.md` gains this repository's six-group table and two settled examples, `retro` and
  `scan-secrets`. One existing convention line stated the opposite rule, that a skill sits in the group
  that owns its trigger, so it is rewritten rather than duplicated.

## 4.0.0

### Major Changes

- bfddc60: `{{TOOL:x}}` becomes `{{CAPABILITY:x}}`, and `token-map.json`'s `tools` table becomes
  `capabilities`. Rename every token in a skill or agent your own repository authors: an old
  `{{TOOL:...}}` token is no longer substituted, so it reaches the harness as literal text and the
  tool line it belonged to is lost.

  Each capability row now binds `{ "name": …, "type": "tool" | "command" }` per harness, or `null`.
  A string shorthand is refused at load with an error naming the row, because a name without a kind
  cannot be checked. A `command` is user-invoked and may appear in prose only, so a tool list that
  names one is refused with an error naming the canonical key. The kind is per harness, because the
  same capability differs between them: `flush_window` is a tool on pi and a command on claude.

  The agents this package ships render byte-identically on both harnesses; only the grammar a
  consumer writes changed.

### Minor Changes

- 07b5abb: Each agent's tool set is now authored once, in `agents/<name>/tools.json`, and rendered into both
  harnesses from `token-map.json`'s capability table. `tools` leaves `frontmatter.json`, which keeps
  only harness metadata (`name`, `description`, `model`, `argumentHint`); the validator and the
  composer reject a `tools` key there and name the file that holds it. `tools.json` also records the
  skill directories the agent loads, which is the mapping nothing had before.

  This fixes the bug the change started from: ralph's pi list named none of the peer tools its own
  runbook instructs it to call, so the agent reported them as unavailable, and that reads like a
  transport fault rather than a missing entry. Ralph now grants `peer_send`, `peer_list`, `peer_get`
  and `peer_await` on pi and `SendMessage`/`ListAgents` on Claude Code; `plan` gains the two peer
  capabilities its own skill names, and `ralph-plan` gains the subagent tool its text relies on.
  `peer_get`, `peer_await`, `task_list`, `task_get` and `task_stop` join the capability table — the
  last three keep the claude worker-tracking tools the one-for-two list would otherwise have dropped.

  `test/agent-tool-coverage.test.mjs` stages both installs and fails when an agent's text names a
  `tool` capability its authored set does not grant, naming the agent and the capability. A `command`
  is never demanded and still fails a render, a `null` mapping is not demanded, and a mixed-kind row
  (one harness's tool, the other's command) is prose-only because no shared list can grant it. A
  `null` row in a tool set is now omitted silently on both sides: one set serves two harnesses, so
  the omission is the normal case, not warning noise.

- 3bd14bf: `boundary` accepts two outcomes and no third. `--decide` takes `stay` or `switch`, and `--decide
move` is refused with a message naming both, because `move` was the one outcome with no protocol
  behind it: no checkpoint, no rewind, no resume. Its two real jobs already live elsewhere — `switch`
  with `--reason` when the queue disagrees, and the **interrupt** protocol when something arrives and
  you must come back — so the boundary block now asks for `stay` or `switch`, and `BOUNDARY.md`'s
  outcome table carries two rows plus a pointer to `## Interrupts` for the leave-and-return case.

  The reason requirement is unchanged in force and restated in shape: a decision that contradicts the
  recommendation needs `--reason`, which is the "skip a higher-scoring bead elsewhere" case, an
  ordinary `stay` with a reason. The recommendation, both scores and the trail entry are untouched,
  and a trail entry already written with `move` still reads as it was written.

- e7d0395: Close a settled parent bead from the `post-merge` and `housekeeping` stages. The new
  `close-settled-parent.mjs` closes a parent only when every child is closed and a closed child records
  the merge (`lifecycle:feature-pr`, `lifecycle:post-merge` or `stage:post-merge`), reports one verdict
  per run, and is a no-op on the second call. Nothing closed the parent before, so a bead that followed
  the documented path ended `in_progress` with every child closed, waiting for a human.
- a7fb9ad: Every RICE component can now be pinned to its own level table. `## Reach levels`,
  `## Confidence levels` and `## Effort levels` join `## Impact levels`, and all four read through
  one table reader, so a fix to the reader reaches every component. Reach levels must be whole
  numbers of zero or more, confidence levels more than 0 and at most 1, effort levels greater than
  zero; `## Impact levels` keeps the name, shape and rule it shipped with.

  `validate` reports every defect in every table the strategy carries, in one run, and the digest
  prints each table beside the impact levels. `rice.mjs score` refuses a value that is not on its
  component's table before the first `bd` call, names every allowed level and writes nothing; a
  component with no table stays unconstrained, and `score` says which components those are. A bead
  already carrying a value a table no longer lists is left alone: the tables gate new scores, never
  stored ones.

- 832a62b: Ralph's dispatch set now lives on the bead instead of in a file beside the tracker. A dispatch writes
  a claim and one `dispatched: kind=<stage|decompose|expand> worker=<agent-id>; cwd=…; session=…` trail
  entry on the bead that owns the work — the chore for a stage, the feature or task bead for a
  decomposition or expansion worker. Handling the result appends the matching `completed:` record,
  which is what takes a bead back out of the set while its status stays `in_progress`.

  The in-flight set is therefore a query. The new `skills/workflow/ralph/scripts/inflight.mjs` runs one
  read-only `bd list -s in_progress` and prints `{ inflight, parents, stalled, unrecorded }`, sorted by
  id: the workers in flight, their parent features, the ones that are no longer alive (an expired lease
  or silence past `idle-check.mjs`'s threshold, imported rather than restated), and the in-progress
  beads no record explains. A completed stage leaves the set by leaving `in_progress`; a worker that
  dies leaves a bead a human can find.

  Ralph keeps no state file. The wake handle belongs to the mechanism that created it — a blocking wait
  on PI, the harness's own event on Claude — and an existing `.agent-cortex/ralph/state.json` is ignored
  rather than migrated: nothing reads it, nothing rewrites it, and no install deletes it.

- e77a77d: Add the `feedback` skill: one finding — a defect noticed while working, a design objection, a missing
  capability — filed as a local item through the `feedback` command instead of hand-written markdown.
  The item carries `title`, `date`, `source`, `area` and `severity` and the three sections `What
happened`, `Evidence` and `Proposed change`; `REFERENCE.md` states that shape once, so the command
  that renders it and the agent that reads it cannot drift. A finding is never published — no issue, no
  push, no pull request, no release — and its text never enters a shared artefact. The destination
  resolves from `AGENT_CORTEX_FEEDBACK_DEST`, then `~/.agent-cortex/feedback.json`, then
  `~/.agent-cortex/feedback/`, and the skill reports which path was used; a configured path that cannot
  be used is reported, then the item is filed into the default with both paths named. Counting defect
  classes across beads stays in `review-report`.
- a6ed744: `review-defects` now maps each review lens to the `defect:<class>` labels that lens may raise. The
  class table gains a `Lens` column, so a rejection names the question that failed as well as the
  class, and a new table states the question each lens owns. A lens with nothing to review closes with
  its verdict and one line of evidence instead of skipping silently or inventing a finding, and the
  coordinator merges duplicate findings, cites the lens behind each, and may not overrule a lens to let
  a bead through. The vocabulary stays closed: a finding no class covers, or no lens's question
  answers, is `defect:unclassified` plus a bead filed against this skill.

  `review-report` prints a rejections-by-lens section, so a lens that keeps rejecting is visible as the
  thing to change — the brief that lens applies, or the skill its classes name — rather than the beads
  it rejected. The grouping is read from the skill's own lens table and class column, so the words a
  reviewer applies and the counts the report prints cannot drift apart; a class mapped to a lens the
  skill does not document fails the run rather than leaving every per-lens count silently. A baseline
  written before these counts existed is reported as not comparable, not read as a row of zeros.

- d414d22: guppi's `## Context lifecycle` now follows the boundary decision instead of ignoring it. A **stay**
  compacts the window and keeps its recent tail, so the next item on the theme continues from what the
  last one established without the raw turns that produced it. A **switch** flushes it, carrying
  nothing into the replacement session, because a summary of the theme just left is the noise the flush
  exists to remove. An **interrupt** still rewinds, and `## Interrupts` owns that protocol, so the
  lifecycle cross-references it rather than restating it. A boundary now offers two outcomes — **stay**
  or **switch** — and the decision is about the next **theme**, so taking a theme's second item because
  its first is blocked is an ordinary stay.

  Two mixed-kind token rows replace `clear_window`: `compact_window` (Claude Code's `/compact`, and the
  new `request_compact` tool on pi) and `flush_window` (Claude Code's `/clear`, and the new
  `request_flush` tool on pi). The new `session-transition` extension supplies both pi tools. Each
  takes a one-line reason, arms a single-use request and ends the turn, and an `agent_settled` handler
  performs the transition: `ctx.compact()` for a stay, and a command-dispatched `ctx.newSession()` for
  a switch, because a session replacement is reachable from a command context only. No armed request
  is persisted, and one arming is acted on once.

  A flush carries no handoff: the replacement session is seeded with nothing, and its own session start
  re-establishes the rubric and the queue. The flush's mandatory ask therefore loses its `bd remember`
  theme memory, which was a handoff by another name; the trail write remains, and it is the whole
  record.

- 589b276: `skills/workflow/ralph/scripts/idle-check.mjs` is the command a watch polls to answer two questions
  in one pass: which `execution:afk` beads are ready, and which in-progress beads have gone quiet. It
  prints one JSON object with `ready` (id and priority) and `stalled` (id, status, quiet minutes and
  reason) arrays, both sorted by id, so a reordering is not a change and a tick makes no model call.

  A bead is stalled when it is `in_progress` and its last sign of life — heartbeat, claim, its own
  row, its creation, or the newest trail entry in its notes — is older than the threshold, which
  defaults to **5 minutes** and is set by `--stall-minutes` or `AGENT_CORTEX_IDLE_STALL_MINUTES`. Five
  rather than thirty because a worker silent for longer than a few minutes is more likely dead than
  busy. An expired lease is reported immediately with its own reason, whatever the bead's age.

  Exit `0` printed a digest, `1` could not read the tracker and printed nothing — so a watch stays
  silent rather than nudging ralph to look at nothing — and `2` was given unusable arguments. The
  script is read-only, async only, and documented in ralph's `REFERENCE.md` under _Idle Check_.

- c0ad591: Add the `idle-watch` extension. A caller starts `idle_watch` once per session;
  the tool begins a backing-off cadence and returns at once, so the turn ends and
  the session stays interactive. Each tick runs one configured check as a child
  process with a timeout, reduces its JSON to a digest of ids, and sends one
  message carrying only what changed. An unchanged digest sends nothing, a failed
  or timed-out tick sends nothing, and nothing about a tick count ends the watch:
  it is session-scoped, so it runs until the caller stops it or the session shuts
  down. The extension holds no domain vocabulary: what to read and what to say are
  the check's business.
- a8731ef: Stage-chore expansion pours a shipped bd formula instead of driving ~16 `bd` calls. `pipeline.formula.json`
  sits beside `pipeline.json` and declares the same stages, text, labels and stage-to-stage edges; both
  installers copy it to the consumer's `<project>/.beads/formulas/pipeline.formula.json` (the filename is
  the formula id) and say in their output that the copy is an untracked file. A project with no `.beads/`
  is reported and the install continues.

  `create-chores.mjs` now pours when that formula is present and the parent has no stage chore yet, then
  reparents each step onto the parent and deletes the inert molecule root, recording the pour on the
  feature bead. Convergence is rebuilt rather than inherited — a second pour duplicates the tree silently
  — so an already-expanded parent stays on the per-stage path, and a missing or unusable formula falls
  back to it. stderr states once which path ran.

  The per-stage path no longer wraps a chore's title and description in `JSON.stringify`, which bd stored
  verbatim; both paths now write the `pipeline.json` text as written.

- 8c3560f: A pull request is ready only once its branch contains its base. The document playbook gains a
  _PR readiness_ section: the branch contains `origin/<base>`, every check is green on that head, and
  `gh pr view <n> --json mergeStateStatus` reads `CLEAN` — all three, or the branch is not ready.

  A behind branch is rebased onto its base, force-pushed with `--force-with-lease`, and its suite is
  re-run before the report. The ready report quotes the post-rebase `mergeStateStatus` and the head
  SHA. Rebasing `main`, an `epic/<id>` branch or another worker's branch stays forbidden, and a
  conflicted rebase is a stop rather than a conflict resolved by merging the base in.

- 93f44f6: ralph runs an idle watch for its whole session. The mechanism already shipped —
  the `idle-watch` extension on pi and `ScheduleWakeup` on claude — but nothing
  told ralph to use it, so a stalled worker or ready work waited for a human to
  speak. The policy now ships as text: ralph starts the watch at startup, before
  the first dispatch, and it runs until ralph closes. On each wake ralph reads
  whether the watch is running and arms it again if it is not, runs the idle check
  once, acts on the ids it printed, inspects a stalled bead before re-dispatching
  it, and reports watching, last check, nudges and stalled ids beside the bead
  view. A wake is a re-check and never approval, and it never ends the session.

  The watch has no tick limit: it is session-scoped, so a re-arm repairs a stopped
  mechanism instead of refilling a spent allowance. Both idle endings — HITL Pause
  and Shutdown — keep it running and report its status line.

  The mechanism is forked at install time through the `idle_watch` token row and
  appears in ralph's per-harness tool allowlist. Everything around it is one
  authored copy that describes only what both mechanisms do, and a session with
  neither runs the check once and waits for the prompt rather than faking a
  cadence.

- 7976c1e: The HITL queue gains a fourth multiplier: a per-theme balance read from the beads that already
  exist. A bead's **theme** is its root ancestor, and `served(theme)` counts how many of the newest
  `window` closes belong to it, skipping `stage:*` and `lifecycle:*` beads because a pipeline step is
  not an item. The factor is `decay ^ served(theme)`, so a theme someone just worked in drops and a
  neglected theme keeps its full weight.

  Both numbers are configuration in an optional `## Theme balance` strategy section —
  `parseThemeBalance`, `THEME_BALANCE_SECTION` and `DEFAULT_THEME_BALANCE` (`{ window: 5, decay: 0.7 }`)
  in `strategise`, folded into `validate` and printed in the summary digest beside the deadline
  factors. `decay: 1` disables the effect, an absent section applies the documented default, and the
  row prints the theme factor and names the theme when it is not the row's own id. Nothing is stored
  and nothing is written to a bead: the window is one `bd list --all` read per scope, ordered by
  `closed_at`, so a stored RICE record never moves.

### Patch Changes

- d2d6ec6: `create-task` now asks for acceptance criteria that name a change's boundaries, not only its happy
  path. The skill lists six kinds of boundary — a floor and a ceiling, empty versus absent,
  single-fire versus double-fire, the ordering of two effects, the failure path, and a corrupt input
  with its conservative default — and says to write the ones this contract has, so `tdd`'s
  proportionality rule still holds. `REFERENCE.md` gains a criteria template with a function
  criterion beside four boundary criteria, so an incomplete spec no longer leaves the reviewer to
  invent the missing cases.
- 5323164: Document the capability vocabulary: a **capability** is a tool or a command resolved per harness, a
  **tool** is the only kind a tool list may contain, a **command** is invoked directly and never
  listed, and a **tool set** is authored once for an agent and rendered into every harness.
- 57cc592: The Changeset check now resolves every package name a changeset's frontmatter bumps against the
  pnpm workspace — for the changesets a pull request adds and for the ones it modifies, since
  `changeset version` reads the whole directory. A name the workspace does not declare fails the gate
  at the pull request, naming both the changeset file and the package — the shape that let two
  changesets name
  `@cryptolibertus/agent-cortex`, pass the gate twice, and break `changeset version` in the Release
  job on `main` twice. The workspace is read from `pnpm-workspace.yaml` and the packages it declares,
  without an install, because the gate runs on a bare CI checkout where no package manager is
  available. Patch, minor, major and multi-line bodies all keep passing.
- 7d7552b: The Changeset check now fails, naming the changeset file and the reason, when it cannot read the
  frontmatter of a changeset the pull request adds or modifies. A changeset with no frontmatter block,
  an unclosed block, a frontmatter line with no `package: bump` separator, or an empty file used to
  yield no package names, so the workspace check never ran and the gate reported success — while
  `changeset version` threw on the same file and failed the Release job on `main`, where nothing can
  fix it forward. Valid changesets keep passing, including one that names several packages.
- 3850ae0: The Changeset check now reads a changeset's frontmatter as release pairs and rejects every release
  changesets would refuse before it reads a bump, naming the changeset file and the release. A release
  type with no value (`"@jaybeeuu/agent-cortex":`), a quoted empty string, and a misspelled type
  (`major2`) all failed `changeset version` on `main` while the gate passed them, because the gate
  only read the package name and never the release type it is joined to. The accepted types are
  `major`, `minor`, `patch` and `none` — the list `@changesets/parse` accepts, held in one exported
  constant and checked as a grammar rather than as another special case. A release whose package name
  is empty (`"": patch`, or a bare `: patch` line) failed the same way with `invalid package name in
frontmatter`, so the pair is checked as a pair: an empty name is rejected beside a bad type, and one
  predicate covers both.
- 4b8c6d2: Record the four-lens review decision in `docs/adr/0001-four-lens-review.md`, and start the decision
  log with its conventions: one record per decision, context and consequences included, alternatives
  kept, and a superseding decision written as a new record rather than an edit.
- fc7a812: Document how a parent bead settles and why no other actor closes it. When a feature's PR is merged, the parent bead is closed by the merge path, not by any other actor.
- 0ec76f7: Pin `AGENT_CORTEX_HOME` to the temp root in the `recommend` and `shortlist` test files. Both read
  the scope list, which falls back to the user-level `~/.agent-cortex/scopes.json`, so a machine that
  had registered a personal scope read every fixture workspace twice and failed the suite. The
  `hitl-queue` and `hitl-queue-scopes` suites already pin it; these two did not.
- cceddd1: Thread scopes parameter through readQueue, buildShortlist, and buildRecommendation so shortlist and recommend tests do not read the machine's scopes.json. Update both test files to pass a single controlled scope, closing the defect where tests failed on machines with multiple scopes configured.
- 90e5f1f: Add background watch policy to ralph's agent definition. The always-active idle watch monitors the bead queue and nudges the session when work needs attention, separate from the subagent wake mechanism. Documents watch behavior (cadence, self-healing, notification rules), lifecycle (start, re-arm, stop), and harness-specific implementation for both PI and Claude.
- c63c65a: The review playbook of `run-pipeline-stage` states where the reviewer's adversarial cases come
  from: the changed contract — its public surface, its boundaries, and its failure paths — chosen by
  the reviewer. A case list in the dispatch brief is a hint about where to look, never the set owed,
  so the orchestrator supplies none. The requirement and test-proof rules are unchanged.
- d21b2a8: `docs/research/skill-usage-audit.md` records the skill-usage findings that until now lived only in
  a tracker bead: monthly sessions, skill reads, distinct skills and reads per session from June to
  mid-November 2026, the weekly peaks, and the caveats on the method. The scan behind them covered
  668 session transcripts and 231 MB, and it cannot be repeated on demand.

  The note is the baseline for the period before the daily rollups shipped. Those rollups — one
  record per skill per day, retained 365 days — now answer a trend question directly, but they hold
  no history from before their install, by design. Nothing in the shipped package changes: the note
  is repository documentation, not an install asset, and `docs/inspirations.md` lists it beside the
  other internal research notes.

  It also records the decision the audit asked for. Bounded daily rollups plus a `timeline` view were
  chosen and landed under `agnt-ctx-rhzo`; a shipped transcript-scan script and a hot/cold pruning
  split were not taken, and the note states why.

- ff35123: Record the worktree preference: the primary checkout stays on `main`, every branch lives in its own
  worktree under `.agent-cortex/worktrees/<slug>`, and the worktree is removed once the pull request
  merges.
- fdf41ab: Document that the changeset gate parses the frontmatter exactly as `changeset version` does, ensuring consistency between the check and the actual versioning command.

## 3.1.0

### Minor Changes

- a1e0604: An agent's `tools` list gains one sentinel, `"*"`, meaning every tool the session has. The
  composable schema keeps `tools` required and non-empty, so a forgotten list is still a validation
  error rather than a silent grant; `"*"` must be alone, and both installers resolve it by omitting
  the rendered `tools:` line, so a literal `*` never reaches `pi --tools` or Claude Code. The
  harness then inherits its own full tool set, connectors included.

  `guppi` now uses `"*"`, so it can read the tools that carry per-machine names — Confluence, Jira,
  Slack, Datadog — instead of stopping mid-task to ask the human for a link. `agent-modes` resolves
  the sentinel at activation from `pi.getAllTools()`, and reads an absent `tools` key in a flat agent
  file as every tool; a file whose frontmatter cannot be parsed keeps the conservative default set.

- 7bca946: Add `ctx uninstall`, the inverse of `ctx install`. It removes a harness install and
  the registration that goes with it: pi is deregistered through the pi CLI (pi's own
  `settings.json` is read, never written), and claude through the `claude plugin` CLI
  plus removal of exactly the `enabledPlugins` + `extraKnownMarketplaces` entries the
  install declared, so personal config and entries the user added survive. With no
  argument it prompts from a table of installed harnesses, and a non-interactive shell
  prints that table plus the flags and exits non-zero; a named harness that is not
  installed is a no-op, running it twice reports "already absent", and `--dry-run`
  writes nothing. `--all` confirms on a terminal and is the explicit opt-in when
  unattended; it removes harness installs only — the CLI and the shared
  `~/.agent-cortex` root stay, any ralph worktree is reported and left, and the report
  says which.

### Patch Changes

- e6d8357: guppi's context lifecycle now states a trigger and names a mechanism. A boundary that leaves the
  theme — a **switch** or a **move**, never a **stay** — flushes the window, and the mechanism is
  named through the new `clear_window` token row: Claude Code's `/clear` on claude, pi's `/new` on pi.
  The mandatory ask now says the theme is paused, names the theme bead and the command to run, and
  says the next session reads that bead first. No shipped guppi text states one harness's command or
  names an internal bead id any more, and a staged-render test proves both sides.
- 2f3e41a: The prioritisation strategy gains an optional `## Impact levels` table: a two-column list of
  labelled values, written by `init` and printed by `summary`. `score-bead`'s `score` refuses an
  `--impact` figure the table does not list, naming every allowed level with its value and writing
  nothing, so two scorers put the same bead on the same number. A strategy with no table is
  unchanged: any impact of zero or more is accepted and the run says impact is unconstrained.
- 87c5b72: `agent-cortex update --all` and `agent-cortex self-update` now refresh only the harnesses that are
  installed. A harness that was never installed is reported as `not installed` — its own state, not a
  stale version — and left alone, so neither command materialises an install nobody asked for.
  Naming an absent harness on the command line is an error that points at
  `agent-cortex install <harness>`, because update never installs anything.

## 3.0.1

### Patch Changes

- cfc54e1: Fix `self-update` reporting an available update while installing nothing. The install now states the exact published version instead of the `latest` tag, because a package manager resolves a tag inside the range it already recorded and so cannot cross a major release. The version after the install is read back from the manager's prefix, and an install that exits 0 without moving the version fails with the command, its exit code and its output instead of reporting success. An install whose version neither the prefix listing nor the new binary reports is unverified: the harness refresh still runs, and the command exits non-zero. The advisory messages for an owner that cannot be inferred or confirmed no longer print `@latest`; they name the version this copy holds and ask for the published version in place of `<version>`.
- 03bc596: Teach `prune-worktrees.mjs` that a superseded path and a released changeset still prove landed work.
  A closed-bead worktree was refused for ever in two ordinary cases: the branch's path landed in its
  squash commit and a later pull request rewrote it, or the branch added a changeset the release commit
  consumed into `CHANGELOG.md`. The content test now accepts a path when the base's tip holds the
  branch's version, when a commit on the base holds the branch's blob at that same path after the merge
  base, or when a commit on the base deleted a `.changeset/*.md` and recorded its text elsewhere. Each
  proof names its commit in the report (`proven: superseded at <sha>`, `proven: changeset released in
<sha>`). A blob on its own proves nothing: the empty blob, and any two files holding the same bytes,
  are one object, so a match counts only where the base holds it at the path under test. Every existing
  refusal is unchanged: a dirty worktree, a branch with no upstream, and content the base never held are
  still refused.
- a1bdb48: Prove an epic-landed worktree against the branch it landed on, and name that ref in
  the pruner's report. `prune-worktrees.mjs` tested a closed bead's content against
  `origin/HEAD` alone, so a task cut from `epic/<epic-id>` was refused while its epic
  stayed open: that content never reaches the default branch. The housekeeping
  playbook now fetches first, reads the bead graph — the feature bead's
  `epic:<epic-id>` label and the epic's count of `feature` children from
  `bd children --json` — and passes `--base origin/epic/<epic-id>` for a feature of a
  multi-feature epic. The base is the remote-tracking branch, never the local
  `epic/<epic-id>`: ralph creates that local branch once and never fast-forwards it,
  while a feature PR squash-merges into the remote epic branch. The report's second
  line is `Base: <ref>`, so a refusal names the ref that decided it, and the default
  base now prints as `origin/HEAD`. An open bead keeps its upstream refusal, and
  `--remove-orphans` is unchanged.

## 3.0.0

### Major Changes

- 3b0b56f: Split `prioritise-work` into two skills, because it carried two jobs and its name described only the
  second — so authoring a strategy was unfindable.

  `strategise` inherits the whole skill: the strategy file contract, the summary-first run, the
  interview, `init`/`validate`/`bump`/`summary`, `CHALLENGE.md`, `REFERENCE.md`, the scripts and the
  template. Its own description now says what it is for, and it states that it neither scores nor
  ranks.

  `prioritise` is new and deliberately thin: it owns the score-then-rank sequence — validate the
  strategy, score each bead with `score-bead`, then rank with `hitl-queue` — and the guard that refuses
  to rank when `validate` exits non-zero, naming `strategise` as the fix. It restates no rule from
  either skill it calls.

  The strategy file's format, version, `REQUIRED_SECTIONS` and `validate`/`bump` behaviour are
  unchanged: the two scripts move byte-identical, and every strategy already committed still
  validates. `strategise`'s scripts are the ones `score-bead` and `hitl-queue` import, so their import
  paths and the commands in `RECOMMEND.md` and `score-bead/SKILL.md` follow the move.

  This removes a skill: `prioritise-work` is no longer installed, so anyone who names it must load
  `strategise` or `prioritise` instead. Nothing about the strategy file, its version or its commands
  changes, so a replacement is a rename at the call site and a reload.

### Minor Changes

- addfc87: Align ralph's peer-channel text with the installed `@cryptolibertus/pi-peer`, so a report stops
  gating dispatch and every message kind travels with the transport's own intent.

  The kind-to-intent mapping now has one home, the harness-labelled `### Transport` subsection:
  `handoff` travels as `task`, `update`/`done`/`blocked`/`failed` as `notify`, and `get`/`ask` as
  `ask`. The shared `### Message kinds` table states no intent, so the two harness renders stay
  byte-identical outside that subsection.

  On PI, the runbook now names the transport's own default: `peer_send` holds the session open until
  the receiver answers unless `await: false` is passed, so the four report kinds are sent with
  `await: false` and the returned `messageId` is kept as the handle for `peer_get`.

  The text no longer quotes peer-list output the package never prints (`<N> online - <id>`), and
  ralph's initialize step takes the planner's peer id from what the list reports instead of assuming
  a peer named `planner` exists in every configuration.

- 92bba30: Give `guppi` the peer tools on both harnesses, so it can coordinate with `ralph` while it stays out
  of execution.

  On pi the guppi allowlist gains `peer_list`, `peer_send`, `peer_get`, `peer_await`, `peer_progress`
  and `peer_context`. On Claude Code it gains the built-in `SendMessage` and `ListAgents`. The agent
  body names no harness tool: it grants coordination in one new first boundary bullet and restates the
  one prohibition beside it — guppi never executes `execution:afk` work, never runs a pipeline stage
  and never claims an AFK bead.

  The PR-feedback interrupt row no longer says guppi sends no peer message. The bead stays the record
  `ralph` reads, and a peer message about it is a courtesy beside that record.

  `.gitignore` now ignores the local state `pi-peer` creates: `.pi/peers.json` holds the local peer
  identity and trust settings, and `.pi/peer-*` holds the per-peer files. It also ignores
  `.pi/settings.json`, which `pi-peer` reads and never writes.

- e104115: Add `agent-cortex scope add` and `agent-cortex scope list`, so registering a bd workspace no longer
  means hand-editing `~/.agent-cortex/scopes.json`.

  `scope add --path <dir> [--name <n>] [--kind code|personal|ops]` writes or updates one entry in the
  user-level list (`<AGENT_CORTEX_HOME>/scopes.json`, default `~/.agent-cortex/scopes.json`). It
  refuses a directory that does not exist, is not a directory, or carries no `.beads` of its own, and
  names the check that failed; the marker is tested at that exact directory, never by walking up, so a
  nested directory cannot register itself against the enclosing workspace's beads. The write is a
  read-modify-write of one entry: every other entry and every unknown key survives, and the merged
  document is validated by the queue's own parser before anything is written, so a malformed file is
  refused rather than truncated.

  A configured list replaces the implicit "workspace you are standing in" scope, so `add` keeps the
  current workspace in the written list as the default `code` entry and says so. Adding a personal
  scope can no longer drop a repository out of the queue.

  `scope list` prints every scope a run in the current directory resolves — its name, kind, read-only
  flag, availability and resolved path — using the same resolution the HITL queue uses, so `~` and
  relative paths print as the queue reads them.

  Both commands reuse the `hitl-queue` skill's `scopes.mjs`; there is no second parser or path
  resolver.

- 64970cb: Add `recommend.mjs shortlist`, so a session that has to decide sees the queue's first ten rows as one
  ranked list instead of a single recommendation it cannot argue with.

  Each row is one line: rank, scope, id, total, title, the four RICE components with both multipliers,
  the due moment where the bead has one, and what answering it unblocks. The top row carries
  `← recommendation`; the rows, their order and every number are the queue's own. A queue with more
  rows than the count states how many were omitted and the command that shows them; a queue with
  fewer says the list is complete. `--top <n>` moves the count, and its default is 10.

  A row other than the top is a priority challenge, never a selection: it routes to the strategy
  review, so the ranking changes because the strategy changed. `recommend` still prints one row for a
  session that must say one item, and every stated condition renders the same text on both commands.

- 5477b4c: Withhold a HITL row an open bead blocks. `hitl-queue` ranked every open `execution:hitl` bead on
  its full score and counted dependencies upward only, so a gate waiting on its own open stage could
  take first place — and `recommend` would then name a bead nobody can answer yet.

  The queue now reads `bd dep list <id> --direction down` for each scored candidate. A row held by an
  open `blocks` dependency is left out of the ranking, counted on the `excluded:` line and published
  in `--json` as `counts.withheldBlocked` and one `withheld[]` row per bead, each with the
  `blockedBy` ids that hold it. Only the downward `blocks` edge withholds: a
  `parent-child` edge is ownership, and a closed blocker leaves the row ranked exactly as before.
  `recommend` gains one stated condition, `nothing is answerable yet`, and names a blocked bead as
  held rather than printing it as the answer.

### Patch Changes

- 6847c67: Say that guppi recomputes the order **in a reprioritisation**, instead of "never recomputes it" as a
  flat ban.

  `prioritise` is the score-then-rank sequence, so guppi does in fact rescore and re-rank — on request,
  through the skill, with the change recorded by `strategise`. The old wording read as a prohibition on
  the one operation the reprioritisation path exists to perform, and someone following the boundary
  literally would refuse a request the skills support.

  The boundary now says guppi reports the stored order, and that a different order is a reprioritisation
  rather than a silent reorder. README's guppi section carries the same correction.

- ed87be6: Narrow guppi's write prohibition to the one action it must not take: executing AFK work. The agent
  body read as "Recommends, never acts", so an edit that obviously served the task the human brought —
  a note under `.agent-cortex/working-docs/`, a design document, the code the task needed — became a
  refusal.

  `## Where guppi writes` replaces the fixed table of permitted paths. guppi writes anywhere inside the
  current workspace when the edit serves the current task, and needs no permission first. Three edges
  bound it and nothing else does: another scope stays read-only, a personal-scope bead's text never
  enters a shared artefact, and claiming, implementing or running an `execution:afk` bead stays
  `ralph`'s work.

  The prioritisation rule survives, narrowed to what it was about: guppi recommends the order and never
  rescores or reorders silently. Merging and pushing are permitted in pursuit of the current task or on
  the human's instruction, and each merge is recorded on the bead; the rails are the repository's own,
  in `git-workflow`. `test/guppi-boundary-render.test.mjs` stages both installs and proves the rendered
  boundary permits an in-workspace edit while keeping the AFK prohibition.

- ab4ffec: Name the withheld candidates when the HITL queue can rank nothing. When every scored candidate was
  withheld by an open blocker and an unscored row remained, `hitl-queue` printed "no RICE score on any
  candidate — nothing can be ranked; score one with score-bead, then re-run" — advice that cannot help,
  because the scores exist and a blocker holds them. That state now prints "nothing can be ranked —
  <n> scored candidate(s) held by an open blocker; clear a blocker or score an unscored row with
  score-bead, then re-run". The message for a queue with genuinely no scores is unchanged.

## 2.11.0

### Minor Changes

- 0a98d7b: Open a `prioritise-work` run with a summary of the committed strategy instead of a question. A new
  `strategy.mjs summary` subcommand validates the file first, then prints a handful of lines — the
  path it read, the version, the newest change-log entry, the themes, the two admissibility lists as
  up to two bullets each, and the deadline factors when the file states them — so the digest cannot
  describe a strategy that is not on disk. The skill shows it and asks "what should change?" before
  the interview; with no strategy file it exits `3` and the skill goes straight to the first-run
  interview with no digest; with an invalid or partly missing one it exits `1` and names what is wrong
  rather than presenting it as current. The change requires no new section of the strategy file, so
  every strategy already committed still validates: `## What counts as value` and `## Explicitly out
of scope` are summarised as the admissibility lists they are, never as a ranking order, and
  `## Deadline tiers` is summarised narrowest first, the order the queue applies the factors, whatever
  order the file holds the rows in.

  The script contract moved to the skill's `REFERENCE.md` so `SKILL.md` stays within its length target.

### Patch Changes

- 5a6a14a: Let the content proof decide a closed bead's worktree, whatever its upstream is.
  `prune-worktrees.mjs` still refused every worktree ralph created, because ralph
  cuts its branch from the remote base (`git worktree add -b feature/<id> …
origin/main`), `branch.autoSetupMerge` makes that base the branch's upstream, and
  the squash merge that lands the work rewrites its commits — so the branch stays
  ahead of its own base for ever and the unpushed-commit check, which ran first,
  always fired. A closed bead is now decided by content alone: the base must hold
  the branch's own version of every path the branch changed since their merge base,
  and the refusal names that content when it does not. An open bead keeps the
  upstream refusal, and with no upstream it is refused whatever the content says.
  The base guard now tests the ref instead of the tip: a base that names the
  worktree's own branch (local or remote-tracking) is a self-comparison and
  refuses, while a branch cut from the base and never committed to holds the base's
  own commit and is removed — the case every fresh ralph worktree used to reach.

## 2.10.0

### Minor Changes

- 9d86a2d: Rank bd due dates in the `hitl-queue`. A bead's `--due` date now multiplies its total by the
  factor of the narrowest tier its remaining time fits inside — `1` more than a week out, `1.5`
  within a week, `2` within two days, `4` within a day, `8` once overdue. The numbers live in the
  strategy's new optional `## Deadline tiers` table, so tuning them is a strategy edit and a
  `bump`, never a code change; a strategy without that section ranks on the documented default,
  and `validate` fails a table it cannot read. Each row shows the deadline, the time left and the
  factor, an overdue bead is flagged `OVERDUE` rather than lifted in silence, and a bead with no
  due date keeps the neutral factor. A deferred bead stays out of the queue until its
  `defer_until` passes, applying bd's own wake rule to bd's own field.
- 32395f6: Re-rank at every item boundary, with the comparison and the reason on the trail. `hitl-queue` gains
  `boundary.mjs`: one command compares the theme's next item (the highest-ranked bead under the epic)
  against the queue's top item, prints **both stored totals**, and says whether the scores point to
  `stay` or `switch`. It computes no score — the totals, components and multipliers are the queue's —
  and it recommends rather than switches: a run with no `--decide` writes nothing.

  `--decide stay|switch|move` records the human's answer as one timestamped `bd note` on the theme
  bead, carrying both scores and the reason, so a later session reads why the theme was kept or left.
  A decision that contradicts the scores needs `--reason`, so an unexplained override cannot reach
  the trail. A missing theme item, a named bead outside the queue and an empty queue are stated with
  one next step instead of guessed.

  The guppi agent gains its work unit: the theme is the current epic, a boundary is the completion of
  one item, and every boundary ends in the documented trade-off — continue in the theme, switch
  because higher-priority work waits elsewhere, or move because a break improves the next item. It
  never leaves a theme without both scores on screen, and a wish for a different order stays a
  `prioritise-work` change.

- 763869c: Recommend one item from the queue and the strategy. `hitl-queue` gains `recommend.mjs`: one command
  prints the queue's top row — its total, the four RICE components, the unblocking and
  work-in-progress multipliers, what the answer unblocks — together with the line of the committed
  strategy that justifies it, quoted from the file and refused when the file does not contain it.
  `--bead <id>` recommends the bead a human named and notes the queue's own top choice in one line.

  The guppi agent now opens a session with that one block and waits, answers "what should we look
  at?" through the same steps, and states a condition with one next step instead of choosing when the
  strategy is missing, nothing is scored, the queue is empty, or a named bead is not in the queue. It
  still proposes only: no execution, no claim, no merge, no push.

- 64b5deb: Resolve `{{PATH:skills/...}}` rows to the tree each install stages, so an agent row
  always names a file the install contains. Claude Code stages skills flat
  (`skills/<name>/SKILL.md`), so a row authored against the repository's grouped tree lost
  its group segment and rendered as a bare relative path that resolved to nothing. The
  staged shape is now declared per harness in `token-map.json`'s `layouts` table, the
  claude installer resolves agent rows against the plugin root as it already did for
  skills, and `test/rendered-paths-resolve.test.mjs` stages both installs and fails when
  any rendered row names a file that is not there.
- bed237e: Make the HITL queue scope-aware: it reads several `bd` workspaces and keeps one writable.

  A scope list — `.agent-cortex/scopes.json` in the repository, then
  `~/.agent-cortex/scopes.json` (`AGENT_CORTEX_HOME` overrides the root), then one implicit scope
  for the current workspace — names each workspace, its kind (`code`, `personal`, `ops`) and whether
  it is read-only. `readOnly` defaults to `true`, and a scope is writable only when it is not marked
  read-only _and_ it is the current workspace, so a copied list cannot widen the writable set on
  another machine.

  Every configured scope contributes rows, each tagged with its scope. A scope whose directory is
  missing or carries no `.beads` of its own is reported `unavailable` with the reason and skipped —
  bd resolves a workspace by walking up, so the marker check is what stops one workspace's beads
  being attributed to another. A failed `bd` call marks its own scope unavailable; the run still
  exits `0`. A read-only scope passes through one guard that refuses any call other than the two
  reads the queue issues, so the boundary survives a later edit.

  One daily scope note sits above the ranked list, quoting the `- daily: <scope>, …` line from the
  personal scope's own strategy and citing its version, section and scope. `--shared`
  (`AGENT_CORTEX_QUEUE_SHARED=1`) marks output that leaves the machine: personal scopes are not read,
  so personal rows and the daily note are withheld and counted.

  `prioritise-work` documents the daily line, and guppi's agent text explains scopes, the note and the
  privacy boundary.

### Patch Changes

- 7418a33: Prove that a refused boundary decision records nothing. The two refusal cases in
  `test/boundary.test.mjs` now assert an empty trail as well as the message: `--decide` with an
  outcome outside the three, and a decision against the scores with no `--reason`. The fake `bd` in
  `test/helpers/fake-bd-queue.mjs` already records every `note` call, so the shared harness now
  returns the trail a refused build left behind. A comment that claimed the parser refused a
  bad `--decide` before the builder saw it was wrong for this case: the command line does refuse it,
  but the test calls the builder directly, and the builder checks the runtime value itself, because
  the union is a compile-time constraint only. No behaviour changes.
- d8de6ba: Harden the guppi interrupt render test so a label that no longer sits with its own body fails.

  The order assertion read the four step markers by offset, and the marker was the label, so the test
  proved the four labels were ordered and nothing more. A render could keep every label in place and
  exchange the two bodies — the record's text under `Rewind.`, the rewind's under `Record.` — inverting
  the record-before-rewind rule the protocol exists to protect, and the test stayed green.

  The test now reads the steps as (label, body) pairs and asserts the pair order, so each label must
  carry its own body. No shipped text changed.

- fd9c9a3: Remove a landed closed bead's worktree when the merge deleted its remote branch.
  `prune-worktrees.mjs` refused every such worktree with "has no remote-tracking
  branch", because a merge that deletes the branch also removes the local branch's
  upstream — so the one case the script exists to handle failed housekeeping. A
  missing upstream is now distinguished by content: with the tree clean and the
  base branch holding the branch's own version of every path the branch changed
  since their merge base, the worktree and its local branch are removed; otherwise
  the worktree is kept and the refusal names the risk. The test is one-sided, so a
  base that moved on after the branch was cut still proves the branch landed. It
  proves content and never history: a removed branch is discarded with every
  commit the base does not contain, such as a reverted change or an empty commit.
  The base is the remote's default branch, read from `origin/HEAD` and never
  hardcoded, with `--base <ref>` as the documented override; an unresolvable base
  keeps the worktree and refuses. A base that resolves to the worktree's own
  commit also keeps the worktree and refuses, because comparing a branch with
  itself proves nothing.

  The content proof also survives a path git would otherwise rewrite. The branch's
  changed paths are read with `git diff --name-only -z` and split on NUL, then fed
  back under `git --literal-pathspecs`, so a path holding a non-ASCII byte, a double
  quote, a backslash, a leading colon or a newline round-trips exactly. Without both,
  such a path matched no pathspec, the second diff came back empty, and a branch the
  base never received was removed with an empty reason list.

- 74ac309: Correct two shipped-text contradictions in the review docs: a count word that the data beside it
  disproved, and a promise the sibling file did not keep.

  `review-report`'s trend example is headed "re-run after two more rejections" but prints eight class
  deltas, and one label per rejection makes that eight rejections. The heading now says eight, and the
  sample is the script's own output over a tracker that took eight more rejections: eight classes
  moved, the other four stayed, and the first-pass rate held because the rejections re-ran four
  changes that already held a review cohort.

  `review-defects` promised `EXAMPLES.md` carried "one real case per class". The file holds twelve
  cases and eleven real observations, with `scope-creep` described as a situation because no recorded
  case exists. The promise now says what the file delivers rather than inventing a case to satisfy it.

## 2.9.0

### Minor Changes

- 7bdeb85: Extend the closed `defect:<class>` vocabulary in `review-defects` with four classes, so a reviewer
  never has to force-fit a finding into a class that does not describe it.

  `defect:unsafe-instruction` covers shipped text that, followed on an arbitrary machine, could
  destroy data or run something dangerous: destructive commands, force-pushes, credential handling,
  overwriting user config. `defect:ambiguous-rule` covers wording a reasonable agent reads two ways,
  especially a phrase true of one context that reads as true of another. `defect:silent-degradation`
  covers a path that fails quietly or passes vacuously: a skipped check reported as success, a null
  mapping silently dropping a token, a guard that cannot fail. `defect:unclassified` is the escape
  hatch for a finding that matches no class.

  The table gains a **Distinct from** column, because the near neighbours are where a misclassification
  happens: drift is _stale_, while ambiguity is _readable two ways_; `test-cannot-fail` is one
  assertion that cannot bite, while silent degradation is any path that cannot report.

  `defect:unclassified` carries an obligation rather than being a pass: the reviewer says no class
  fits in the rejection text, files a bead proposing the class with the finding as its case, and names
  that bead. Without the gap bead the label degrades the aggregate silently, which is the failure the
  class exists to prevent. The vocabulary stays closed — a class is added by changing the skill with
  the owner, never invented inside a review.

  `review-report` gains an owning-skill mapping for the four classes (the authoring skill for unsafe
  and ambiguous text, the test and stage skills for a quiet path, and `review-defects` itself for an
  unclassified finding), and `review-defects` gains one real worked example per new class.

- 754e0eb: Add the **guppi** agent — the human-in-the-loop counterpart to ralph. It is a resident,
  propose-only collaborator that decides what gets planned, loads `prioritise-work`, `plan`,
  `hitl-collab`, `grill-me` and `flesh-out-idea` on demand, and never executes AFK work, merges or
  pushes. `using-agent-skills` now routes "what should I work on" and HITL collaboration to guppi,
  and `plan` cross-references it as the entry point that decides what gets planned.
- 1c786be: Add guppi's **interrupt protocol**: checkpoint, record, rewind, resume. guppi takes a resume point at
  the last clean boundary, records the interruption as the bead type its content implies — a meeting
  note becomes an idea or task bead through `record-idea`/`create-task`, PR feedback for ralph becomes a
  task bead through `create-task` carrying the pull request's reference (with a `handoff` document
  through `hitl-collab` when a human must act on it, and no peer message at all, because ralph reads the
  bead from the tracker), a Slack todo becomes a task bead through `create-task`, and a question only a
  human can answer becomes an `execution:hitl` decision bead — rewinds to the checkpoint, and resumes
  with one sentence naming the task and the recorded bead. The record completes before the rewind, so a
  failed record is never lost; a failed rewind continues in the current context and says so rather than
  silently carrying the interruption. Nothing is written to a scratch file and no branch is deleted —
  the abandoned branch is the audit trail. The rewind mechanism is forked through the existing
  `interrupt_rewind` token row (`interrupt_resume` on pi, `/rewind` on claude), so the four-step prose
  is byte-identical across harnesses; `test/guppi-interrupt-render.test.mjs` stages both installs to
  prove it.
- fde0b9e: Make clearing the context safe in the **guppi** agent: write memory first, then recover the theme
  from the tracker.

  guppi now requires a memory write before any clear — what was decided and why, what is open, and
  what the next session needs — into both the bead trail (`bd note`) and `bd remember` under a
  `--key` naming the theme. `bd remember` stores into the workspace's own tracker database, so the
  memory is already project-scoped; the key is a theme slug, and re-storing under it updates the
  memory in place rather than accumulating stale copies.

  The recovery rule states the exact read sequence — `bd prime` for the memories, `bd children
<epic>` for the theme, `bd show` per child for the trail, `bd provenance log` for the refs — so a
  fresh session reconstructs a theme's state without a transcript.

  Both rules are written against **"a clear"**, not against a command name: `/clear` is named as
  today's mechanism and the self-flushing clear as its intended replacement, so the rules survive the
  mechanism changing. A clear with no memory write is stated as a defect the agent names rather than
  performing silently.

- 40598b9: Add the `interrupt-bookmark` extension: two tools around pi's own tree navigation, so an interruption
  stops dragging its turns into the context the original task then has to carry. `interrupt_checkpoint`
  returns the current leaf id as a resume point. `interrupt_resume { checkpointId, summary }` rewinds
  there, keeps the abandoned branch under a branch summary labelled `interrupt`, and reports the summary
  entry. The summary comes from pi's own navigation summariser — the extension makes no model call and
  deletes nothing. Navigation is command-only in pi (`waitForIdle()` and `navigateTree()` live on
  `ExtensionCommandContext`; a tool call is always inside a streaming turn), so the resume tool
  validates the request, ends the turn, and an `agent_settled` handler dispatches the command that
  rewinds — the pattern pi documents for a tool that must reach a command-only API. An unknown
  checkpoint id fails naming the id and writes nothing; navigation is retried exactly once after a
  fresh wait for idle, and a second failure reports the reason and leaves the conversation unchanged.
  `token-map.json` gains the `interrupt_rewind` row — `interrupt_resume` on pi, Claude Code's `/rewind`
  command on claude — with a note recording why the two values differ in kind and why the checkpoint
  half is never tokenised.
- 05573b2: Add the `prioritise-work` skill, the `strategy.md` template it copies, and the `strategy.mjs` script
  that validates and versions it. The strategy is a committed file in the consuming repository's
  working-docs root (`.agent-cortex/working-docs/strategy.md`, overridable with `--file`), never a bead
  and never a scratch note — the skill performs no tracker writes at all. `init` writes the template
  stamped with the creation date and refuses to overwrite; `validate` checks a positive-integer version,
  a `YYYY-MM-DD` calendar date, and five required sections — themes, value, confidence, out-of-scope and effort
  calibration — naming each missing, empty or malformed one, and prints the rubric to stdout only when
  the file passes, so a scorer can never read a stale or malformed rubric; `bump` refuses an invalid
  file, raises the version by one and records today's date. The five interview questions map one-to-one
  onto the five sections, and `using-agent-skills` routes ranking questions to the new skill.
- c77cb17: Treat a challenged priority as a strategy review, never a silent reorder. `prioritise-work` gains
  `CHALLENGE.md` — the sequence from "this should be higher" to a changed rubric — and a second
  script, `challenge.mjs record`, which refuses the tempting shortcut: an order that moved while the
  strategy version stayed put exits 1 and writes nothing. It reads the strategy through the same
  validator, diffs the ranked ids by position so the movement is deterministic, and prints one
  bead-trail entry in `run-pipeline-stage`'s trail shape, carrying the words that raised the
  challenge and the reasoning that answered it — including when the answer is "no change to the
  rubric", which is a valid outcome that must still leave a trace. `--out <path>` writes that entry
  to a file, so the documented append is `bd note <bead> --file <path>`: the entry repeats the human's
  own words, and a shell string would parse them. `strategy.mjs bump` now requires
  `--reason` and appends `- <date> v<n>: <reason>` to the strategy file's new `## Change log`
  section, and `validate` fails when the newest entry names a version the header does not, so a
  version cannot move without a recorded reason.
- f2f68c8: Add the `hitl-queue` skill: one command ranks the open `execution:hitl` beads by RICE ×
  (1 + ln(1 + transitively blocked dependents)) × 1.5 when in progress, printing every row's
  components, multipliers and what each answer unblocks. The `plan` skill, the `plan` agent and the
  `ralph-plan` agent report that queue before dispatching or proposing anything.
- c644523: Add the `review-report` skill: one report from the `defect:<class>` labels a project's reviews
  applied. `scripts/report.mjs` reads the tracker twice, both read-only and both with `--all` — the
  defect query `bd list --label-pattern 'defect:*' --all` and the chore tree — and prints the top three
  classes with counts, two example bead ids and the shipped skill that owns each failing rule, the
  first-pass review rate derived from `stage:review` chore counts per parent, fix rounds grouped by the
  stage the fresh chore re-runs, and the change against a report kept at `--baseline`. The class
  vocabulary is not duplicated: the script parses the closed list out of `review-defects/SKILL.md`, so a
  class that appears as a label without being in that table is reported as vocabulary drift and never
  counted. Filing is a separate `--file` step that runs `gh issue create` with an argv array; without
  the flag the script makes no network call, and it never pushes, opens a pull request or merges. The
  feedback repository is configuration — `--repo`, then `AGENT_CORTEX_FEEDBACK_REPO`, then the
  `repository` field of the manifest the running install ships (the staged pi package's
  `package.json`, whose manifest now carries that field, or the staged Claude plugin's
  `plugin.json`) — so no repository is hardcoded, a consuming project's own manifest is never used,
  and a copy with no resolvable manifest fails with a message instead of filing somewhere wrong.
  The report is printed before the filing target is resolved, so that failure leaves the measurement
  on stdout and the reason on stderr. Absent data
  is never dressed as a measurement: no label, a single label, no review chore and no baseline each get
  a sentence saying so rather than a zero or a trend. `review-defects` gains a link to it.
- ba52582: Add the `score-bead` skill and its `rice.mjs` script: RICE scoring for one bead, stored in
  tracker metadata, with priority banding kept as a separate reviewable step.

  `score <id> --reach --impact --confidence --effort --rationale` computes
  `reach × impact × confidence ÷ effort` to one decimal and writes
  `{"rice":{"reach","impact","confidence","effort","score","strategyVersion","assessedAt","rationale"}}`
  with `bd update <id> --metadata`, so `bd show` renders components and total side by side and a
  reader can redo the arithmetic. The strategy is read through `prioritise-work`'s validator and
  path resolver — one definition of a valid rubric, one location, `--file` still honoured — and the
  recorded `strategyVersion` is the file's own version, read after it validated. A missing or
  invalid strategy refuses the score before the first `bd` call, so a refusal writes nothing at
  all; a component outside its range (`confidence` outside `0..1`, `effort` at zero) is refused the
  same way.

  Re-scoring keeps history: the rationale carries the current argument followed by one `[prior]`
  line per replaced score — old total, components, strategy version and date — so a version bump
  records the new version without discarding the old arithmetic.

  `band <id>` is read-only. It prints the priority the score implies plus the `bd update` command
  that would apply it, and the skill applies that command only after a reviewer accepts it. P0 is
  never produced by a band, and a bead already at P0 is refused before a proposal exists.

  `using-agent-skills` routes scoring and banding questions to the new skill.

- e1f5768: Add long-range retention to the `skill-stats` extension: keep low-fidelity data for a long time and
  high-fidelity data for a short time. Usage is now also recorded into a per-day, per-skill rollup
  (loaded / invoked / read counts plus the distinct projects seen that day) in
  `~/.pi/agent-cortex/skill-usage-daily.json`, pruned to a 365-day window on every write and overridable
  with `AGENT_CORTEX_SKILL_STATS_RETENTION_DAYS`. `/skill-stats timeline` renders per-day, per-week and
  per-month counts and distinct skills from the rollups alone — no session-transcript scan. History that
  predates the rollups is reported as unavailable rather than zero-filled, and a transcript backfill is
  deliberately left out. The existing counters, the 200-event ring, the `/skill-stats` report output and
  `/skill-usage-reset`'s confirmation flow are unchanged; the reset now also clears the rollups. Each
  record is fixed-size — counts, at most 50 project paths per skill-day, each path truncated to 120
  characters — and `saveRollups` enforces a hard 2,920,000-byte ceiling on every write (365 days x 40
  skills x 200 bytes per skill-day). A write that would exceed it drops the per-skill-day project lists
  first, keeping every count and every day, and drops the oldest days only if the counts alone exceed
  the ceiling; `saveRollups` returns what it gave up. Every shed is also recorded in the file (a
  `"shed"` key holding the running totals and the day of the most recent shedding write) and
  `/skill-stats timeline` renders it, so
  the user is told which project lists and how many days went instead of losing them silently. When a
  shed drops whole days `since` moves to the oldest day the file still holds, so the header never claims
  a day that was deleted; days that merely age out of the retention window keep the first-ever `since`.
  A rollup file written before the `"shed"` key existed still loads and renders unchanged. The suite
  fills every cap at once, asserts 22,033,268 raw bytes are written as at most 2,920,000, and asserts a
  second year of data leaves the file unchanged.

## 2.8.0

### Minor Changes

- 683808c: State the bead-state rule in `bd-tool` and `AGENTS.md`: operational state (progress, what a stage
  learned, the decisions taken, branch/PR/commit/worktree refs) lives in bead fields, while durable
  committable documents stay files, and `handoff.md` plus the working-docs artefact directory are
  unchanged. The built-in statuses carry the working state — `bd statuses` lists all seven, so no
  state label is added. What happened goes in the trail with `bd note`, which appends. The text names
  `stage=` as forbidden for state, with the reason: `bd set-state` removes the existing label for the
  dimension it sets, so it would rewrite a chore's route. Ship this in the same release as the
  removal of the `ralph-*.log` and `progress.md` writer sites (`agnt-ctx-ul91.1`): a published
  version that states the rule while a skill still writes progress files would contradict itself.
- 87ebb46: Give the pipeline one shared writer for the bead trail, and stop the file-based progress logs.

  `skills/workflow/run-pipeline-stage/scripts/trail-entry.mjs` appends one checkpoint to a bead's
  notes with `bd note` and records the refs the caller names as provenance events. Every entry
  carries the three mandatory fields — Outcome (`done`/`blocked`/`partial`), Evidence (a test or lint
  result, the commit, command output), and What is left — so a fresh session resumes from
  `bd show <id>` alone.

  A `--commit` ref is resolved through `git rev-parse` to the full 40-character lowercase SHA before
  recording, because `bd provenance record --ref-kind git-sha` refuses an abbreviated one; a ref that
  does not resolve records nothing. Transient database failures — `failed to open database ...
context canceled`, the shape two concurrent writers produce on embeddeddolt — are retried with
  bounded backoff, each retry re-reads the bead first so a write that landed before its call reported
  failure is never duplicated, and no call holds the database across a long operation. Recording is
  idempotent for one writer: the entry carries a fingerprint of its own content, so a repeated fire
  appends nothing. Two concurrent fires of one transition can each append — `bd note` has no
  conditional append — so the pipeline fires each transition from one worker.

  `run-pipeline-stage` and `ralph` now call that script at every stage transition, and no shipped
  skill, agent, or stage template writes a per-parent log file or a rendered progress view any more.
  Ralph's log polling, its `state.json` `logLine` bookmark, and both wake sections' log-flush
  procedure go with them: progress is read from the bead (`bd show`, `bd provenance log`), which is
  the record the worker writes directly.

- 4e1bcc5: Add `implement-task`, the skill that owns the task around the loop: criteria, scope, and proof.

  `tdd` owns the red-green loop and the `style-*` skills own the standards, but nothing owned the task
  — reading the acceptance criteria, proving each one, staying in scope, and taking only pragmatic
  boy-scout fixes. `implement-task` fills that gap with four load-bearing sections: the criteria →
  evidence table, written before code and filled with observable evidence at Finish; the scope rule,
  where an out-of-scope finding becomes a bead instead of an edit; the boy-scout rule, which allows a
  fix only inside a file the task already touches and only where it serves the task; and the mutation
  check, inherited from `style-tests` and applied to every test that claims a behaviour. A criterion
  with no named check is a blocker, not a guess.

  The `code` stage playbook now invokes `implement-task` as its first step and routes through it to
  `tdd` and the style skills, `tdd` links to it for criteria and scope rather than carrying those
  rules itself, and `using-agent-skills` routes a task-implementation request to it while leaving a
  bare "write a test for X" on `tdd`.

- 27b513b: Fork the planner ↔ ralph peer channel per harness instead of describing it as PI-only. The channel
  now renders through `token-map.json`: `{{TOOL:peer_send}}` and `{{TOOL:peer_list}}` become
  `peer_send` and `peer_list` in a pi install, and Claude Code's built-in `SendMessage` and
  `ListAgents` in a claude install. Both harnesses carry the same seven message kinds and the same
  acknowledgement rule — the kinds table and the reply rule are byte-identical between the two
  renders, and only the `### Transport` subsection differs.

  Claude Code's cross-session messaging is built in from v2.1.224 (v2.1.234 on native Windows):
  `ListAgents` returns the peers a session can reach with the address of each, and `SendMessage`
  delivers to that address, so a named peer session is addressable and no manual-handoff-only fork is
  needed. `pi-peer`'s `peer_get` and `peer_await` have no Claude Code counterpart, so they are named
  only inside the harness-labelled `pi-peer` runbook: a null mapping would drop the token and leave
  the sentence that named it broken.

  `test/skill-transport-render.test.mjs` stages both installs and asserts the per-harness rendered
  text, so a harness that loses its mechanism fails the suite rather than silently degrading.

- 49b34d7: Document the planner ↔ ralph message convention on top of `@cryptolibertus/pi-peer`. The `ralph`
  skill now publishes its peer identity at start (`PI_PEER_ID=ralph`), answers inbound `handoff`,
  `get` and `ask` messages, and reports `update`/`done`/`blocked`/`failed` to the planner as work
  dispatches, finishes, parks on a human gate or fails. The `plan` skill sends a `handoff` message
  naming the handoff bead once it exists, treats ralph's `blocked` messages as its pending-human
  surface, and keeps the manual instruction as the handoff path for a session with no reachable
  receiver.

  The shared convention — the kind-to-intent table, the acknowledgement rule, the two-entry
  `.pi/peers.json` requirement and the one-way discovery failure a single entry causes, the
  `.pi/peers.json` and `.pi/peer-*` paths to gitignore, and the rule to send through `peer_send` rather than typing into a
  busy session — lives once in `skills/workflow/ralph/REFERENCE.md` and is cross-referenced from
  `plan`. pi-peer keeps ownership of discovery, delivery, idle wake and the ledger; no registry,
  inbox, watcher or transport is implemented here. The tools are named through `{{TOOL:...}}` tokens so
  one skill text serves both harnesses; the per-harness fork is its own changeset.

- 2610b78: Add the `post-merge` pipeline stage and the deterministic check it runs.
  `skills/workflow/ralph/scripts/post-merge-check.mjs` reads `gh run list` for the base branch's merge
  commit and exits `0` passed, `1` failed, `2` inconclusive — no model, no tokens, zero runtime
  dependencies, async only. A failing run files exactly one P1 escalation bead carrying the run URL
  and the failing job name; the `post-merge-run:<id>` marker in its description makes a second run
  file nothing. It never retries, never re-runs the workflow, never reopens the parent, and is
  GitHub-only in v1 (a repository `gh` cannot resolve to a GitHub host, or a commit with no run, is
  inconclusive and files nothing). `create-chores.mjs` pre-creates the chore labelled
  `lifecycle:post-merge`, blocked behind the `lifecycle:feature-pr` gate rather than behind a stage,
  so it becomes ready only once a human merges and closes the gate; a re-run still creates nothing.
  The script reads the repository slug and base branch from `gh repo view`, so no slug or branch is
  baked in. `housekeeping` and `post-merge` are siblings on the gate and neither waits on the other,
  because an inconclusive check must not strand the worktree reclamation.
- 241ab8f: Add the `post-merge-watch` pi extension: poll the post-merge check and wake an idle session with
  the verdict.

  `pi --post-merge-watch <bead>` polls
  `skills/workflow/ralph/scripts/post-merge-check.mjs` every 15 s (up to 40 checks) and, when the
  script reports a verdict, sends one message with
  `pi.sendMessage(..., { deliverAs: "followUp", triggerTurn: true })`, so a session that is idle
  starts a turn with the result. The message names the bead, the verdict, the exit code, the reason,
  the run URL, the project, and the number of checks; the same fields ride along as message
  `details`.

  The extension owns no verdict logic: the check's exit code is the verdict (`0` passed, `1` failed,
  anything else inconclusive, including a timeout kill), and the run URL is forwarded from the
  script's JSON report. It makes no model call, imports pi as types only, registers its CLI flag in
  the extension factory, and spawns no process or writes no state when the flag is absent. Each
  invocation passes `--wait 0`, so the poll interval and the bound live in the extension and a
  stopped watch never blocks on a child process.

  State lives under `~/.pi/agent-cortex/post-merge-watch/`, one file per project path and bead (the
  name carries a digest of both, so two projects watching one bead never collide), and is removed
  when the watch settles or the session shuts down. The pending timer is unref'd and cancelled on
  shutdown, so an abandoned watch leaves no orphan timer and no state file. The default check script
  is resolved relative to the extension file, so the staged pi package (`extensions/` beside
  `skills/`) needs no hardcoded absolute path; `AGENT_CORTEX_POST_MERGE_CHECK` overrides it. PI only:
  Claude Code uses its own watch tools.

- ee5d09f: Fork the post-merge stage's watch per harness instead of leaving a long run unwatched. The stage
  playbook now carries a `## Watch transport` section whose single mechanism name renders through
  `token-map.json`: `{{TOOL:post_merge_watch}}` becomes `post-merge-watch` — this package's own
  extension, which re-runs the check on a timer and wakes an idle session with the verdict — in a pi
  install, and Claude Code's built-in `ScheduleWakeup` tool in a claude install. The stage
  instructions, the three verdicts, the never-retry rule, the escalation rule and the close rule stay
  one authored copy: the two renders differ on exactly one line.

  The Claude capability is established from the installed binary (2.1.294), not assumed.
  `ScheduleWakeup` is a registered tool whose own description names the case in point — "when actively
  polling external state the harness can't notify you about (a CI run, a deploy, a remote queue), pick
  the delay from how fast that state actually changes" — it takes `delaySeconds` clamped to
  60–3600, `prompt`, `reason`, `noop` and `stop`, and a built-in system reminder says "If polling in a
  loop, use ScheduleWakeup instead of retrying". A live probe was impossible: `claude -p` in this
  environment reports "Not logged in · Please run /login". Because availability is a property of the
  session rather than of the tool's existence, the section also states the fallback in prose — one run
  with `--wait 1800` — so no harness is assumed to have a watcher and neither render loses a name.

  `test/post-merge-transport-render.test.mjs` stages both installs and asserts the per-harness rendered
  playbook, the byte-identical remainder, and the no-watcher fallback, so a harness that loses its
  mechanism fails the suite rather than silently degrading.

- b698f2d: Read a half-finished bead in one bounded command, without opening the transcript.

  `skills/workflow/run-pipeline-stage/scripts/recover-brief.mjs` is the read side of the bead trail
  that `trail-entry.mjs` writes. One invocation prints what a session needs to continue: status and
  state labels, the newest trail entries with their Evidence and What is left, the provenance refs,
  the blocking dependencies, and the acceptance criteria.

  The bound is enforced, not promised. `bd show` returns the whole note — no option asks it for the
  last few entries — and it prints 89 lines and about 6.5 KB for a bare bead carrying 20 entries,
  about 120 lines and about 8 KB for a realistic one with acceptance criteria, a blocker, provenance
  refs and a description. The brief prints the newest `--trail` entries (default 3), summarises the
  rest by count, clips any single field, and
  holds its whole output to a line budget (default 40) even when the requested window is wider than
  that: it shrinks the window, names what it left out, and never prints more lines than `--max-lines`.

  It reads only. Every `bd` call is one of the read subcommands and carries `--readonly`, and a call
  that is not on the allow-list is refused before it reaches the binary, so the brief cannot write a
  note, a status or a provenance event. Each section states plainly when a bead has no trail, no
  refs, no acceptance criteria or no blockers, instead of printing an empty heading.

  The note is one text blob, so the brief splits it itself: a writer header starts a stamped entry
  whose body runs only over the writer's `Field: value` lines, and any other text is an entry of its
  own. A note appended by hand therefore prints wherever it lands — before a stamped entry, between
  two of them, or after the last one — and the trail count includes it. `next:` claims "no trail
  entry" only when the bead carries no trail, and says the entries record no next step when they
  exist without a `What is left` field.

  `run-pipeline-stage`, `ralph` and the stage-runner prompt now document the brief as the first read of
  a bead's trail, with `bd show` and `bd provenance log` reserved for the history the window left out.

- 1e97223: Rejections now carry data. A review that rejects a bead applies exactly one `defect:<class>` label
  from a closed list of eight classes — `test-unproven`, `test-cannot-fail`, `criteria-unmet`,
  `scope-creep`, `style-violation`, `missing-proof`, `regression`, `docs-drift` — plus the specific
  reason in the rejection text.

  The new `review-defects` skill defines the vocabulary, with one worked example per class in
  `EXAMPLES.md`. The review playbook instructs one label per rejection, states that a class outside
  the list is a review defect in itself, and says the review that confirms a fix removes the label and
  records the removal in its trail entry. The label classifies the defect; the bead's status still
  says where the work is, so no state label is added. Because the rejected chore is normally already
  closed, the two queries that read the vocabulary pass `--all`: one class with
  `bd list -l defect:<class> --all`, and every defect with `bd list --label-pattern 'defect:*' --all`.
  `bd-tool` indexes the label and points at `review-defects` for the vocabulary and the queries.

- 7ce04e0: Add `agent-cortex self-update` (and its `ctx` / `cortex` aliases): update the globally installed CLI
  through the manager that owns the install, then refresh the harness installs with the newly
  installed binary. The owner is inferred from the running entry point's real path — pnpm's
  `global/<v>` and `store/<v>/links` layouts, or npm's `lib/node_modules` — then confirmed by asking
  that manager for its own global listing and matching this package's name and version, so a manager
  on `PATH` is never used in place of the real owner: an unidentified or unconfirmed owner prints the
  exact command and exits non-zero. It reports the installed version (read from the manifest beside
  the entry point), the published version (from the confirmed manager's `view`), the owner, and the
  command, and `--check` stops after the report writing nothing. A registry error is a distinct
  failure that offers no update, and a failed install reports the manager's stderr and runs nothing
  after it. Every process is spawned with an argv array (`execFile` / `spawn`), never a shell string.
- 2624dce: `self-update` now reports the version boundary and only refreshes when the CLI changed. After a
  successful install it reads the version the newly installed binary reports and prints
  `cli        <before> → <after>`, then hands the terminal to that binary's `update -a` and exits with
  the refresh's own exit code, so a failed refresh is visible to the caller. The refresh is skipped in
  three cases: `--check`, a failed update, and an install already at the published version (which now
  also installs nothing and points at `agent-cortex update -a` instead). A refresh that cannot start
  prints the reason and the exact command to run by hand instead of exiting 1 silently. The README,
  `docs/dev-loop.md` and `--help` document the act-by-default behaviour, `--check`, the owner
  detection rule, and the re-exec chain with its failure output.
- 8925019: Add the `session-clear` extension, which registers `/clear` in pi: keep the session display name,
  model, thinking level, and active agent, and drop the transcript context. It captures the identity
  as plain data, replaces the session with `ctx.newSession({ parentSession })` so the cleared session
  stays the parent in `/tree` and `/resume`, then the replacement instance re-applies the name and
  restores the model and thinking level only when they differ from the replacement's own values. It
  appends a `session-clear` provenance entry, reports the clear in one line, never prompts, never
  summarises, and never deletes the cleared session file. PI-only: Claude Code already ships `/clear`,
  so the audit in `docs/claude-hooks.md` records no hook port.
- 0936de5: Make a test's name an assertion contract, and require a mutation check before a test is done.

  `style-tests` now states that every clause of a test name must be an assertion: a count in the name
  asserts a count, a state asserts that state, and a "not" asserts the absence. The Workflow gains the
  mutation check — disable the claimed behaviour and confirm each named test fails — and Red Flags
  names the case that motivated it, a test named "one notice" proven only by `toBeDefined()`. The
  worked pair lives in `EXAMPLES.md` under _A test name is a claim_. The review playbook now requires
  the reviewer to map each clause of a changed test's name to the assertion that proves it, to reject a
  test whose name outruns its assertions, and to block a test change that carries no evidence the
  mutation check ran.

### Patch Changes

- 82dbed0: A stop that needs a human decision becomes a bead, not a label: `bd-tool` and `AGENTS.md` now say
  to create an `execution:hitl` task carrying the question, then make the waiting bead depend on it
  with `bd dep add <waiting> <decision>`. The waiting bead leaves `bd ready` while the decision
  becomes work a human can take, so one answer releases work that is already scoped. `--status
blocked` is kept for a stop no bead can carry, such as a fix-round cap, and `bd note` records the
  stop and its reason.

## 2.7.0

### Minor Changes

- 464c761: Add `ctx update`, which refreshes installed harnesses by re-running their installers. Bare
  `ctx update` lists every harness with its installed version and the CLI version, then asks which
  to refresh; a non-interactive shell prints the same table plus the flags and exits non-zero
  instead of blocking. `ctx update pi claude` refreshes exactly the named harnesses, `ctx update -a`
  refreshes every harness that is not at the CLI version, and `ctx update -a -f` re-runs every
  installer regardless of version. The report gives each harness its previous and new version and
  the artifacts the installer wrote. Selection and reporting are the only additions: every refresh
  goes through the existing `bin/installers/` entry points, so update-vs-install stays the
  installer's decision.

### Patch Changes

- bfce679: Add a `housekeeping` pipeline stage that runs after the human merge gate. `create-chores.mjs` now
  creates a `stage:housekeeping` chore labelled `lifecycle:housekeeping` and blocked behind the
  `lifecycle:feature-pr` gate bead, so it stays out of `bd ready` until a human merges the PR and
  closes the gate. A dispatched worker then runs `prune-worktrees.mjs` from the main checkout, retries
  once on a non-zero exit, and fails the chore without closing it when a closed-bead worktree is still
  refused. The four existing stages and the gate are unchanged.
- 8d11154: Ship the skill anatomy doc into both installs. `write-a-skill` and `refactor-skill` read
  `docs/skills/skill-anatomy.md`, but neither install contained it, so the reference was dead on any
  machine without the checkout. Both installers now copy the document into the staged tree once per
  install (`scripts/lib/docs.mjs`), and the skills name it through a new `{{PATH:skill_anatomy}}` entry
  in `token-map.json`, so the token map stays the single source of the per-harness path. A new test
  stages both installs and fails when a rendered skill references a repository doc the install does
  not contain.

## 2.6.0

### Minor Changes

- c14bf85: `ctx version` now reports the installed harness versions beside the running CLI version: one line per installed harness read from the fingerprint its installer wrote (`~/.agent-cortex/pi/package.json`, `~/.agent-cortex/claude/.claude-plugin/plugin.json`), marked `current`, `stale`, `ahead` when the installed copy is newer, or `unknown` when the fingerprint is missing or unreadable. `ctx version --json` prints the same data as records. The command is read-only — no install, no network, no writes — and `--version` still prints the bare CLI version.

### Patch Changes

- ccb1788: Add `skills/workflow/ralph/scripts/prune-worktrees.mjs`, the deterministic pass that converges the
  ralph worktree set with bead state. It scans `.agent-cortex/worktrees/*`, classifies each directory
  by its bead as a closed-bead worktree, an open-bead worktree, or an orphan, and removes a
  closed-bead worktree with its local and remote branch. A dirty tree, a locked worktree, or an
  unpushed branch refuses that worktree with the reason. Orphans are reported only, and
  `--remove-orphans` is the single path that removes one.

## 2.5.1

### Patch Changes

- e87b2d0: Align the code, verify, document, and fix REPORT templates on the authoritative
  `run-pipeline-stage` contract. Each template now emits `STAGE_COMPLETED` with its stage name
  (`code`, `verify`, `document`, `fix`) plus `COMMIT`, `PUSHED`, `PR`, and
  `OUTCOME: SUCCESS|BLOCKED`, and lists blocked work under `BLOCKING_ISSUES`. The unparsed
  `VERIFY_OUTCOME`/`VERIFY_FAILURES` keys are gone, so an orchestrator can route every stage's
  report.
- 83ed526: Stop `agent-cortex install claude` erasing Claude Code's `enabledPlugins` entry.

  The settings merge now asserts only the `enabledPlugins` and `extraKnownMarketplaces` entries the
  committed `claude/settings.json` template declares; entries it does not declare survive, so a
  same-version re-run keeps the entry Claude Code writes when the plugin is enabled. Registration
  also reports an installed-but-not-enabled plugin, naming `claude plugin enable <plugin>@<marketplace>`.

- 34bcea7: Type-check the extensions against the pi version that is actually installed.

  The extension workspaces pinned `@earendil-works/pi-coding-agent`, `pi-agent-core`, and `pi-ai` at
  `^0.78.1` for `import type` only, while `pi --version` reported 1.5.2. `pnpm typecheck` therefore
  validated against an API that no installed pi provides. The pins now follow the running CLI at
  `^1.5.2`, and the `agent-modes` `ExtensionAPI` test double gains the members 1.5.x declares:
  `registerMarkdownTransformer`, `registerEntryRenderer`, `registerToolRenderer`, `registerVirtualModel`,
  `registerMcpServer`, `unregisterMcpServer`, `getMcpServers`, `unregisterVirtualModel`, and
  `getSettings`, plus the unsubscribe return value of `on`.

- fa84942: Move the composable agent-directory validator from
  `skills/productivity/validate-agent-dir/scripts/` to `scripts/validate-agent-dir.mjs`. The
  directory had no `SKILL.md`, so neither installer shipped it while it still looked like a shipped
  skill, and the module validates this repository's own `agents/` layout — repo tooling, not a
  portable skill. Its filesystem probes are now async (`validateAgentDir` returns a promise),
  matching the no-`*Sync` rule for `scripts/`.

  `agents/README.md` (Validation) and `test/validate-agent-dir.test.mjs` point at the new path. No
  skill, agent, hook, or installer behaviour changes.

## 2.5.0

### Minor Changes

- 8ca9462: New `cortex` and `ctx` commands: both run the same CLI as `agent-cortex`. The help text and the error hints now name the command that was invoked, so `ctx --help` prints `Usage: ctx <command>`; any other script name falls back to `agent-cortex`.
- 45992c7: `create-chores.mjs` is now idempotent: a re-run adopts the stage chores and PR gate that already exist under the parent, creates only what is missing, and skips deps that are already wired. Re-running it after a failed chore expansion is now the recovery path, so ralph no longer refuses to re-dispatch an expansion.

### Patch Changes

- 2cab55e: Chunk the `migrate` v1 label rename: each `bd label add` and `bd label remove` call
  now carries at most 20 bead ids. One call carrying every id in a large workspace
  applied only part of the list and still reported success, so v1 never converged and a
  workspace could report itself migrated with hundreds of legacy labels attached.
- dd4e69c: Fail `agent-cortex install pi` when a skill sits outside `skills/<group>/<name>`.

  pi advertises a skill by the absolute path of its `SKILL.md`, and the installer copies exactly
  `skills/<group>/<name>`. A skill authored deeper was skipped without a trace, so no session was
  ever told about it. The install now stops and names the offending path.

  `docs/dev-loop.md` records the related limit that needs no code: a session lists its skills when
  it starts, so a session already open across a re-stage holds the paths it was given.

## 2.4.2

### Patch Changes

- 015ede5: Stop the Claude install from dropping `{{TOOL:read_agent}}` and `{{TOOL:wait_for_agents}}`
  into dangling prose. Both tokens are null on the claude column (Claude reports a subagent's
  result inline, so there is no separate read or wait step), so the installer replaced them with
  an empty string and warned three times — leaving `Read the completed agent's output with  and
parse…` and two similar broken sentences in the installed `ralph` and `design-an-interface`
  skills. Those sentences are now harness-neutral, so both installs read correctly and the
  installer emits no null-mapping warning. A regression guard fails the installer test if a
  shipped skill names a tool the claude column cannot map.
- 199cefe: Point the shipped pi settings at models that still exist. `tinyModel.model` was
  `opencode/mimo-v2.5-free`, which the provider catalogue has dropped, so the
  setting resolved to nothing and pi fell back to another free model. That fallback
  returns `429 FreeUsageLimitError` once the free quota is spent, and the 429 JSON
  became the entire output of the background call that runs auto-naming and
  notifications — so a subagent run died at session start while the agent itself was
  on a paid model. `tinyModel.model` is now `opencode-go/deepseek-v4.1-flash`.
  `enabledModels` also drops three ids that do not resolve — `opencode-go/deepseek-v4-flash`,
  `opencode/deepseek-v4-flash` and `opencode/mimo-v2.5-free` — which made pi print a
  `No models match pattern` warning on every startup.
- 6b6080b: Stop the test suite from leaking temp workspaces into `/tmp`. Each test file that
  creates workspaces under the system temp dir now shares one temp root that a
  file-level `after()` hook removes, so the removal happens whether the tests
  passed, failed, or threw before reaching their own cleanup — previously a single
  green run of `test/installer.test.mjs` left 21 workspaces behind (7.4 MB apparent,
  13 MB on disk: each is a materialised plugin tree of skills, agents and hooks),
  plus one from `test/cli.test.mjs`'s `install claude --output` case. Repeated runs
  could fill a small tmpfs and make unrelated tests fail with ENOSPC. A regression
  guard runs a deliberately failing test file and asserts the run leaves nothing
  behind.

## 2.4.1

### Patch Changes

- 7a6288b: Align the review REPORT contract on the run-pipeline-stage playbook shape: the review template
  and the `review-security` skill now emit `OUTCOME: SUCCESS|BLOCKED` with `BLOCKING_ISSUES`,
  instead of the unparsed `REVIEW_OUTCOME`/`CHANGES_REQUESTED` keys.
- 58d6627: Make the generated Claude plugin manifest valid: `repository` is always emitted as a string, normalising npm's object form to its `url` (falling back to `directory`, and omitted when neither exists) instead of copying the object through. An object there made Claude Code reject the whole plugin, hiding every skill and agent. The installer now also re-reads `claude plugin list --json` after registering and fails with Claude's validation error when the plugin reports failed to load, instead of reporting success. When that list cannot be read, or does not list the plugin, the installer warns that the load state is unconfirmed and omits its success message.
- 00fbab3: Record the dev loop in `docs/dev-loop.md`: the three-command refresh of the installed runtime
  (`pnpm add -g …@latest`, then `agent-cortex install pi` and `agent-cortex install claude`, with
  `--dry-run` for the plan and a pi restart (or `/reload-plugins` in Claude Code) to apply), the
  installed layout under `~/.agent-cortex`, and how to try uncommitted work without overwriting it —
  stage the checkout with `install pi --output <scratch dir>` and load it with `pi -ne -e
<scratch dir>`, which writes no settings and needs no undo. The page also states the boundary plainly: the checkout is what is
  developed, `~/.agent-cortex` is what is run, and a path inside `~/src` is never a package source,
  with the two historical violations named as anti-patterns. `README.md` links it from the pi
  staging section and the Claude one-session section, and its Claude plugin section now states the
  correct skill count (34, not 29).
- dda3a31: `agent-cortex install pi` now reports the two ways a machine ends up in a mixed state, instead of
  leaving them to surface later as missing tools or conflict errors.

  A configured package source whose path no longer exists is named with the command that drops it.
  Detection is an existence check, so it no longer depends on reading the source `package.json` —
  which is exactly what failed on a pruned worktree path, letting the entry survive a whole install
  and every `pi remove` afterwards. The report gives `pi remove <resolved path>`: pi matches a local
  source by resolved path, and a relative argument resolves against the current directory rather
  than the settings file, so the obvious `pi remove <as configured>` misses. The installer does not
  remove the entry itself — a missing path may be temporarily absent.

  A pi package the staged package bundles and the user also registers standalone is reported with
  both copies, the copy that takes precedence (load order decides, and on pi 1.x the first-listed
  source wins), and the `pi remove` command that resolves it. The staged package always ships its own copy, so the
  standalone entry is the one to drop; the installer does not remove packages the user configured.

  `LEGACY_ORPHAN_SKILLS` no longer lists `productivity/migration`: it ships again, so the package root
  attributes its copy, and the entry now follows its own instruction to be dropped once that holds.

## 2.4.0

### Minor Changes

- 0b72348: The extensions now load outside this checkout. `auto-name`, `notify`, `subagent` and `agent-modes`
  value-imported `@earendil-works/pi-*`, which resolved only inside the repository, where pnpm had
  installed each extension's own copy of pi's packages. The staged pi package carried no such
  `node_modules`, so after `agent-cortex install pi` those four extensions failed to load for every
  project outside this checkout — `subagent` included, which is the dispatcher ralph uses.

  The runtime coupling is gone: frontmatter parsing, pi's user agent directory, the key helper and the
  transcript components are now local, and the extensions declare no peer dependency on pi's packages. Two
  callers lose their model-backed behaviour, since an extension has no completion API of its own:
  `auto-name` names a session from its first prompt truncated (the fallback it already had) and
  `notify` summarises with that same truncation. Subagent output renders as plain text instead of
  markdown.

  One bare runtime import remains: `typebox`. pi documents it as a host-provided module for
  extensions and aliases it in its loader, so it resolves in the staged package. Everything imported
  from `@earendil-works/*` is `import type`, which is erased. `test/pi-extensions-load.test.mjs`
  stages the package and loads every extension from a temp directory with pi absent. A static scan in
  the same file then rejects any value import from `@earendil-works/*` — including an unused one, which
  tsx elides before the loader sees it.

## 2.3.0

### Minor Changes

- 3dd1e20: Sync a behind branch by rebasing it onto its base branch, not by merging the base in. The
  `git-workflow` skill previously told agents to merge the base in, which dragged every intervening
  commit into the review diff and left a merge commit behind; rule 6 now says fetch, rebase onto
  `origin/main` (or `epic/<id>` for a feature branch inside an epic), and force-push with
  `--force-with-lease`. Rewritten commits are re-signed automatically by `commit.gpgsign`, so no
  `--gpg-sign` and no `rebase.gpgSign` is needed. The rule is scoped to your own unmerged branch —
  never `main`, never a branch someone else is working on — with one stated exception: a shared
  integration branch that other branches are based on is synced by merging the base in, because
  rewriting it would rewrite history under every branch based on it. Landing is unchanged:
  squash-merge still governs how a branch reaches `main`, so the two decisions can no longer be read
  as one rule. `AGENTS.md` splits its collapsed "Landing method" bullet into those two decisions
  accordingly.

### Patch Changes

- 9944bca: Retire `docs/ideas/` now that ideas are `kind:idea` beads. The four remaining idea files that had
  never been migrated were recorded as beads, and the directory was deleted, so ideas have a single
  home. Live references to the deleted paths now cite the originating bead instead; `agent-cortex
migrate` step v2 still reads `docs/ideas/` as a migration source, which is unchanged.

## 2.2.0

### Minor Changes

- 3dd6ba1: Add `agent-cortex migrate`, a repo-agnostic, versioned migration command for beads
  workspaces. It detects the workspace's current migration version from its own state, prints
  a per-bead dry-run plan by default, and `--apply` renames `implementation-type:afk|hitl`
  labels to `execution:afk|hitl` (step v1) across every bead including closed ones, verifying
  each step and no-opping on a re-run.
- 3dd6ba1: Add the `migration` skill (`skills/productivity/migration/`). It documents how any workspace
  runs the versioned `agent-cortex migrate` command to move from `implementation-type:afk|hitl` to
  `execution:afk|hitl`: preflight and current-version detection, a pre-migration export snapshot, a
  gated dry-run review, `--apply` with batched add-then-remove label writes, the four post-checks
  (`bd label list-all` clean, the `bd list --label-pattern` group empty, the `bd ready -l
execution:afk` smoke, the stale-reference sweep), and an idempotence re-run. `REFERENCE.md`
  records the command interface the skill depends on, the v1 label-rename and v2 idea-file steps,
  rollback recipes, and the manual fallback for pinned versions. The two-axis model (bead type ×
  execution) is stated as the rationale, including why a half-migrated workspace silently starves
  ralph's queue.

  The skill sets `disable-model-invocation: true`, so it is reachable only through its explicit
  command and never auto-routed from a description match — `--apply` renames labels across a whole
  workspace, which is not something a fuzzy match should be able to trigger. On Claude Code and pi
  that hides the skill from automatic selection while `/skill-name` still works; on Copilot CLI the
  field suppresses auto-routing _and_ model-mediated invocation, leaving only the interactive
  `/migration` slash command (see `docs/research/disable-model-invocation.md`).

- 3dd6ba1: Ship the real ralph to Claude Code. `agents-native/ralph.md` is deleted along with the `DEFER` and
  `buildNatives` path in `bin/installers/claude.mjs`, so every harness now composes the same ralph body
  and differs only in its wake mechanism (`agents/ralph/<harness>/wake.md`). `SKILL_EXCLUDE` is gone too,
  so the Claude plugin gains the `ralph` and `run-pipeline-stage` skills it previously stripped.

  The native copy was authored before the chore model existed and had drifted: it ignored chore beads,
  counted fix rounds in its own prose, and ran an implement → review loop with no verify or document
  stage — while pi and Copilot ran the real orchestrator. Its description advertised that stale cycle.
  `agents/ralph/claude/frontmatter.json` now matches the composed agent, and a test asserts the three
  composed bodies are identical once frontmatter and the wake section are removed.

### Patch Changes

- 3dd6ba1: Ban stacked branches, and make a stacked PR fail CI.

  `git-workflow` gains rule 3: every branch is based on the integration branch (`main`, or
  `epic/<id>` for multi-feature work), never on another `feature/*`. A dependency between two tasks
  belongs in the bead graph — `bd dep add <waiting> <blocked-on>` keeps the dependent task out of
  `bd ready` until its dependency merges — not in the branch base. `ralph`'s branching model and its
  _Feature Branches and Worktrees_ procedure now say so explicitly, including not creating a worktree
  early while a `blocks` dependency is unmerged and not reusing a sibling task's worktree.

  A new `No stacked PRs` CI job fails any pull request whose base matches `feature/*`, because the
  rule only holds if forgetting it is visible. The job must be added to the main branch ruleset's
  required checks to actually block a merge.

  The cost of the old behaviour: this repo squash-merges, so a lower branch's commits never become
  ancestors of the integration branch. Once it merges, the upper PR carries that whole diff as new
  work and reports conflicts on byte-identical files — three occurrences in two days, each repaired
  with a manual `rebase --onto` plus a full re-verification.

- 3dd6ba1: Delete the generated `.agent-cortex/ralph/progress.md` view and its renderer. Beads are the
  view: ralph now reports status straight from `bd list --parent <id>`, `bd ready`, and `bd show`,
  and the ralph skill documents those commands for humans instead of a regeneration step. Removes
  `generate-progress.ts`, its test, the `skills/workflow/run-pipeline-stage/scripts` workspace that
  existed only to run them, and every regeneration instruction in the ralph agent, `ralph` skill,
  `run-pipeline-stage` skill, and the Copilot poll tick.
- 74601a3: Add `agent-cortex --version` / `-V`, which prints the version of the package the CLI is running
  from — a bare semver, nothing else — and exits 0. The version is resolved from the CLI's own
  `package.json` relative to `bin/agent-cortex.mjs`, not from the cwd or `node_modules`, so a
  published install reports the version it was installed at and two installs on one machine can be
  told apart. Like `--help`, the flags are only recognised as the first argument, so they never
  shadow a command's own options. A manifest that is missing, unreadable, malformed, or has no
  `version` string is a broken install: it prints a one-line diagnostic on stderr and exits 1
  rather than reporting a bogus version with a success exit. `--help` lists the new flags.
- 3dd6ba1: Move the skill guidance onto the two-axis model. `classify-bead` applies `execution:afk` /
  `execution:hitl` instead of the retired `implementation-type:` namespace — in the skill, its
  `REFERENCE.md`, the deterministic classifier's constants, and its tests — while its rubric,
  tiers, legacy `## Type` read, and CLI stay unchanged. `record-idea` captures ideas as `kind:idea`
  beads (`execution:hitl`, priority, `--acceptance` promotion criteria) instead of scaffold files
  through `new-idea.sh`; its interview adds three bounded implementation questions and a
  `## Design so far / provenance` section, and `FORMAT.md` becomes the bead field mapping that keeps
  `##` section markers inside the description, design, and notes. `bd-tool` documents the
  `execution:<class>` and `kind:idea` rows, the query-filter-only semantics, the measured fact that a
  bare `bd ready` does list idea beads (so it needs `--exclude-label kind:idea`), and the new
  `record-idea` / `flesh-out-idea` cross-references. New `flesh-out-idea` skill answers "which ideas
  are ready?" with `bd ready -l kind:idea`, drives a deepening interview, writes section markers back
  with `--design` / `--append-notes`, and documents the promotion path (idea bead becomes the
  `kind:epic` epic node, `execution:afk` children joined by `--parent`, ordering by dependency).
- 3dd6ba1: create-task, prd-to-tasks and plan now express the feature → planning → implementation hierarchy: a feature or epic is `execution:hitl`, its planning bead blocks one `execution:afk` implementation child per deliverable, and the PR gate carries `execution:hitl`. Aggregate execution labels are no longer copied from children onto parents.
- 3dd6ba1: Correct the type annotations the widened tooling typecheck surfaced. Measuring what a repo-wide
  `checkJs` pass would report (the widening itself is tracked separately) turned up a handful of
  genuine JSDoc defects rather than merely missing annotations, all fixed here with no runtime
  change: `bin/installers/pi.mjs` referenced a `ManagedFileResult` type that was never defined, now
  declared as a proper `@typedef` matching what `writeManagedJson` returns; five `async` functions
  declared `@returns` without wrapping them in `Promise<…>`, so `tsc` rejected the declared type
  (`installClaude`, `registerClaude`, `installCopilot`, `installPi`, `composeAgent`);
  `runClaudeCommand`'s `new Promise()` needed a `Promise<void>` hint before `resolve()` could be
  called without an argument; and the two shared predicates in `scripts/lib/fs.mjs` plus
  `collect` in `scripts/check-no-sync.mjs` had untyped parameters and an inferred recursive return
  type. Widening the typecheck to `bin/ lib/ hooks/ scripts/` reports 12 fewer errors afterwards.
- 1e81c4b: Fix `See Also` links in the materialised Claude plugin. `install claude` copies skills flat
  (`skills/<name>/`), so a handoff authored against the grouped tree (`../../style/style-code/SKILL.md`)
  lost its group segment and 404'd. The flat copy now rewrites cross-skill links to the sibling path
  (`../style-code/SKILL.md`) via `scripts/lib/skill-links.mjs`; the pi install, which keeps the
  grouping, is unchanged.
- 3dd6ba1: Fold the skill scripts into the root workspace. The two remaining per-skill script packages
  (`skills/planning/create-task/scripts`, `skills/productivity/validate-agent-dir/scripts`) lose
  their `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml` and stray `tsconfig.json`, and the
  dead `skills/**/scripts` glob is dropped from `pnpm-workspace.yaml`, so the root `pnpm-lock.yaml`
  no longer lists script-dir importers. A new root `tsconfig.json` typechecks
  `skills/**/scripts/**/*.mjs` with `checkJs` + `strict`, and the root `typecheck` script now runs
  `tsc --noEmit -p tsconfig.json` before recursing into the extensions — so `pnpm lint` covers every
  script, each of which still runs on bare `node`. `typescript` and `@types/node` join the root
  devDependencies; `tsx` stays for the extensions' `node --test --import tsx/esm` runs. The
  "3 script packages / NOT members of the root workspace" constraint in the migration memo is
  corrected: the glob did make them members, and they are now deleted rather than listed.
- 3dd6ba1: Gate every `bd dolt push` in the `ralph` and `plan` skills on its exit status. Both skills ran
  the push as a completion step and proceeded straight to the Pending Human Action / completion
  summaries, so a failed sync — an unconfigured or corrupt Dolt remote exits non-zero — looked like
  a clean shutdown while bead state never reached the remote.

  Every push site now carries the same gate: on a non-zero exit, retry once, then stop and report
  the command, exit code and stderr as a sync blocker instead of printing any completion summary.
  The gate is stated once per path — the ralph skill's _HITL pause and shutdown_ section and its
  verification checklist, the ralph REFERENCE _HITL Pause_ and _Shutdown_ steps, the ralph agent
  body's equivalents, and the plan skill's push step and its Phase 4 and verification checklists —
  and the checklists now require the push to have exited 0 rather than merely to have run.

- 3dd6ba1: Gate publishing on typecheck and tests.

  Nothing ships unless both pass: a new `verify` script (`pnpm typecheck && pnpm test`) is the
  single definition of the gate, and two paths enforce it. `prepublishOnly` runs it for a
  directory publish, and `publish-package` runs it before `pnpm pack`, because
  `npm publish <tarball>` — the path changesets/action execs, and therefore the one every release
  takes — runs no npm publish lifecycle hook at all. `pnpm pack` is untouched, so packing locally
  is still fast.

  `test/release-gates.test.mjs` proves it by executing those script bodies in a real shell against
  a stub `pnpm`/`npm` pair: a failing typecheck or test aborts before the tarball is packed, and a
  green pair reaches `npm publish` with the packed tarball.

- 3dd6ba1: Make the ralph agent body harness-neutral and rename its `{{SECTION:polling}}` seam to
  `{{SECTION:wake}}`. `agents/ralph/agent.md` no longer names a harness (Copilot, PI, Claude) or a
  harness-specific tool (`wait_for_agents`, `read_agent`, `Task`): every such fact — the spawn call
  and its argument shape, how a completion arrives, the ids tracked (`agentId`, `timerShellId`),
  what stopping means, and whether a log must be flushed — now lives in that harness's
  `agents/ralph/<harness>/wake.md`. The shared body refers to the wake section instead, so composing
  it for one harness can never emit instructions about another harness's tools.

  The section name now matches what it does: `wake` covers polling, blocking wait, and event-driven
  wake-ups, whereas `polling` was simply wrong for the event-driven harness, where no polling exists.
  The mechanism is recorded per harness rather than inferred from prose — `token-map.json` gains a
  `wake.mechanism` table (`copilot`: `polling`, `pi`: `blocking-wait`, `claude`: `event-driven`) and
  `agents/README.md` documents the same table alongside the ralph layout. `agents/ralph.agent.md` is
  regenerated from the composable sources; no Copilot behaviour changes.

- 3dd6ba1: Harden `agent-cortex migrate` v1: allowlist its label values and drop the phantom `ctx` alias.

  The v1 label rename now maps `implementation-type:afk|hitl` only. Any other value — a stray
  `implementation-type:wip` — is a blocking error that names each offending bead id and label and
  stops before any write, on the dry run and on `--apply` alike, instead of inventing an
  `execution:wip` label nothing queries. The migration skill and its reference no longer document
  `ctx migrate`: the package exposes one executable name, `agent-cortex`, with
  `node bin/agent-cortex.mjs migrate` for a checkout that is not installed.

- 3dd6ba1: Fix `agent-cortex migrate` v1 reporting a half-migrated workspace as verified.

  Detection and verification now read every bead from `bd export --all` and cross-check the
  label index from `bd label list-all`, instead of querying `bd list --label-pattern`. On bd
  1.3.1 a label-filtered `bd list` can omit closed beads, so 28 closed beads kept
  `implementation-type:afk` while `--apply` printed `✓ v1 label-rename verified` and advanced
  the workspace to v1. A legacy label that survives the apply now names the residual bead ids
  and exits non-zero, and an export that cannot attribute a legacy label the index still lists
  fails loudly instead of shrinking the result set.

- 3dd6ba1: Add step v2 to `agent-cortex migrate` — loose idea files become `kind:idea` beads — and delete
  the retired idea scaffold script.

  `docs/ideas/*.md` (one level of nesting included, `--dir <path>` to point the step elsewhere)
  previously had to be migrated by hand. Step v2 reads each file, maps its sections onto the bead
  fields, and creates a `kind:idea` + `execution:hitl` bead: `--description` takes the problem and
  outcome sections, `--design` the how sections, and everything else — including any `##` section
  the template never named — lands in `--notes` with its marker intact, so the flesh-out pass can
  still find sections by name. No line of a source file is dropped. Priority comes from the first
  `P0`–`P4` token in the file and falls back to P4 (backlog), and every bead carries the promotion
  criterion a `task` bead needs to lint clean. The step reads the files and never writes or deletes
  one: retiring them is the repo's own cutover.

  Each bead it creates cites its source file under a `## Provenance` heading. Before creating
  anything the step lists the existing `kind:idea` beads and skips a file whose path a bead names
  under that heading, or — for a bead that cites no source, i.e. one migrated by hand before the
  step existed — whose title matches (prefix and punctuation ignored). Attribution by provenance
  is what makes re-runs and resumed applies exact: two files can state the same title
  (`task-session-context.md` and `task-session-context.local.md` do), and inferring identity from
  the title alone let an `--apply` that died between the two creates resume silently short. A
  passing cross-reference elsewhere in a bead's notes does not count as a record. The dry run
  prints one `<file> → <title> (P<n>)` line per pending file with zero writes.

  `skills/planning/record-idea/scripts/new-idea.sh` is gone: it wrote the markdown records the bead
  flow replaced, and nothing has called it since `record-idea` started creating beads. The
  `migration` skill's `SKILL.md` and `REFERENCE.md` document the shipped v2 mechanics — the section
  alias inventory, the priority rule and its `P0-P4` caveat, the `--dir` flag, the collision skip,
  and the deletion ordering.

- 3dd6ba1: Make stage chores pre-created only and add ralph's expansion guard. `create-chores.mjs` already
  builds the whole `pipeline.json` chain with `blocks` deps, so the ralph agent body and the
  `ralph` skill no longer create a chore on success paths or at first dispatch — they dispatch
  whatever `bd ready` returns. A ready AFK task bead with no `stage:*` chore children is expanded
  first by a worker running `create-chores.mjs --parent <id> --priority <parent-priority>`, whose
  returned `code`/`verify`/`review`/`document`/`featurePrReview` mapping is reported before the
  normal dispatch picks up `stage:code`; the guard names the duplicate-parent hazard of re-running
  `create-task` for an existing bead. `create-task` documents expanding an existing bead as a
  supported entry point.

  An expansion worker has its own completion contract: it is recorded in `state.json`'s `inflight`
  as `"kind": "expand"` with `choreId: null` (stage dispatches are `"kind": "stage"`), emits no
  `---REPORT---`, and owns no bead to close — its completion means "the parent now has a `stage:*`
  chain", so ralph confirms the chore tree exists and dispatches the ready `stage:code` chore. The
  PI wait set and the Copilot timer start, HITL-pause check, and shutdown check all cover expansion
  workers, so an in-flight expansion no longer looks like idle work and can no longer trigger HITL
  Pause or Shutdown mid-expansion.

  Every in-flight query now derives from `state.json`'s `inflight` instead of a
  `--type=chore` beads listing: the dispatch cap counts parents with an `inflight` entry (stage or
  `expand`), Log Polling tails the log of every `inflight` entry's `parentId`, and the Copilot
  HITL-pause check, ralph's Shutdown condition, and the REFERENCE _What is in-flight?_ row all read
  `inflight` — so a running expansion worker occupies a slot and is polled like any other worker.

  That rule is now stated as an invariant and applied to every ralph control-flow predicate, not
  just the ones an earlier round happened to touch: **every ralph predicate — is anything in flight,
  is there work, is there room under the cap, may we pause, may we shut down — derives from
  `state.json`'s `inflight` (`kind: stage|expand`) plus `bd ready`, never from a chore-type `bd`
  query.** REFERENCE.md gains a _The in-flight invariant_ section with the derive-it-from /
  never-from table, and the skill's init hand-over no longer gates on "no chore was dispatched"
  (an expansion-only init is in flight, not idle, so it can no longer jump to HITL Pause
  mid-expansion). The remaining chore-only predicates were widened at the same time: the init
  hand-over, the HITL-pause conditions (agent body, skill, REFERENCE, Copilot poll tick), and the
  Shutdown conditions now require that nothing is _dispatchable_ — no ready `stage:*` chore **and**
  no **ready, claimable** chore-less AFK task bead awaiting expansion — instead of only "no stage
  chores are ready".

  "Claimable" is part of the predicate because the feature-PR gate already scopes it: while a
  `lifecycle:feature-pr` HITL gate bead is open ralph schedules no new parent features, so a queued
  unexpanded AFK bead in that state is paused work, not dispatchable work. Without that half of the
  scope the pause predicate is unreachable in the canonical post-PR state — gate open, unexpanded
  AFK beads queued, `inflight` empty, no ready `stage:*` chore — so Copilot would restart its 120 s
  timer forever and PI would re-arm a wait set with no agent IDs. The invariant table now defines
  "dispatchable" as ready _and_ claimable and explains that failure mode, and PI's wait loop defines
  the empty-wait-set state explicitly: never call `wait_for_agents` with no IDs; run the event loop's
  final check, which resolves to HITL Pause (gate beads pending) or Shutdown (none).

  The chore-type carve-out is now stated as _the only legitimate chore-type control-flow predicate_
  rather than "the one legitimate chore-type query": the `stage:fix` retry counter in _Cap Backstop_
  counts remediation history, so it may gate a dispatch decision but may never answer "is anything in
  flight?". The carve-out is scoped to _control-flow predicates_ so it no longer condemns the
  expansion guard's own structural `grep -c '"stage:'` check, and that check states the count it
  expects rather than demanding exit `0` — `grep -c` exits `1` on zero matches, so the guard now
  says to add `|| true` under `set -e` or in an `&&` chain. The stale TDD loop-count line (`stage:test-writing` chore children) is dropped — that
  label is absent from the pre-created chain in `skills/planning/create-task/pipeline.json`.

  `agents/ralph/claude/wake.md` carries the same completion-handling text, aligned to the same
  `kind` branch so the composed Claude agent branches identically without reintroducing the
  chore-only predicate, and `agents/README.md` says so in the ralph layout.

- 3dd6ba1: Publish only runtime assets. `package.json` gains a `files` whitelist, so the tarball stops
  shipping the whole repo: `.changeset/`, `test/`, `docs/`, `.github/`, `.junie/`, `.agents/`,
  `AGENTS.md`, `tsconfig.json`, `pnpm-workspace.yaml` and the extensions' `node_modules/.bin`
  symlinks are all excluded. `bin/`, `lib/`, `scripts/` (the `postinstall` installer lives there),
  `skills/`, `agents/`, `extensions/`, `hooks/`, `claude/`, `claude-extras/`, `plugin.json` and
  `token-map.json` remain, since the installers and the PI runtime read them. The `.beads/` task
  database was previously excluded only by `.git/info/exclude`, which npm does not honour, so a
  `pnpm pack` from a developer checkout could publish it — the whitelist closes that. Also adds the
  `// @ts-check` pragma that `skills/planning/classify-bead/scripts/classify-bead.mjs` was missing,
  matching the other skill scripts and the single-workspace decision.
- 3dd6ba1: Route ralph by `execution:afk` and give it feature decomposition (F4 of the two-axis model).

  Ralph's dispatch predicate is now one query — `bd ready -l execution:afk` — and every ready
  `execution:afk` bead is its work, whether that bead is a feature, a task or a chore. What happens
  next is decided by the bead's _shape_: a childless `feature` bead is decomposed, a bead with no
  `stage:*` chores is expanded, a `stage:*` chore is dispatched. This replaces the previous
  `implementation-type:` vocabulary and, more importantly, removes a blind spot: a predicate that
  looked only for "chores with `stage:*`" reported an `execution:afk` bead with no stage chores as
  idle while it was work waiting for a worker.

  Feature decomposition is the new behaviour (epic Q2). A ready `execution:afk` bead of type
  `feature` with no children is not dispatchable work — ralph dispatches a decomposition worker that
  builds the Q5 hierarchy (one `execution:hitl` planning bead plus `execution:afk` implementation
  children wired to wait on it), confirms the children exist rather than trusting the report, records
  the worker as `kind: "decompose"` in `state.json`, and then goes idle behind the planning bead.
  Because a feature carries `execution:hitl` by default, this only ever runs for a feature a human has
  deliberately relabelled `execution:afk`; the label, not the bead type, decides routing, so Q2 and Q5
  hold together and Q5b's dependency gate does the pausing. The procedure lives in
  `REFERENCE.md` (_Feature Decomposition_) with the trigger in `SKILL.md`, the whole flow mirrored
  into `agents/ralph/agent.md`, and the planning-gate label in `agents/ralph-plan/agent.md` renamed to
  match.

  All HITL gate queries move to `execution:hitl` and live in one place —
  `skills/workflow/ralph/scripts/pending-gates.mjs`, which counts gates on either HITL axis during the
  cutover (_Gate predicate_) — and the parked-versus-pending invariant in _The in-flight invariant_ is
  unchanged: dispatchable
  still means ready _and_ claimable, so a bead behind an open feature-PR gate stays paused work rather
  than re-arming a wait over an empty agent set.

- e7b03cc: `ralph-plan` now creates its planning gate in the Q5 shape the rest of the package implements: the
  planning bead is owned by the feature (`--parent <feature-id>`, `execution:hitl`,
  `--no-inherit-labels`) and every implementation child depends on it, instead of the owning feature
  depending on a parentless gate. The step also records that a planning bead is not a PR gate —
  `create-chores.mjs` keeps exclusive ownership of `lifecycle:feature-pr` — and that a standalone task
  bead needs no planning bead, and it now scopes its hand-built gate block to a feature that has no
  `Plan:` child yet, so it cannot be run beside the gate `create-task` already created. `agents/plan`
  gates its `bd dolt push` on the exit status, and `agents/ralph` names the PR gate's owner precisely.
- 1e81c4b: Add `See Also` handoffs between related skills. Each skill that references another now names the
  related skill with a relative `SKILL.md` link and the reason to load it — or, where the skill sits
  at its 150-line budget, an inline reference — replacing the bare-name `## Cross-skill references`
  lists and giving `classify-bead`, `refactor-skill`, and `grill-me` the pointer they were missing.
- 3dd6ba1: Sweep the last stale references to the retired bead model. The `plan` agent's Phase 3 summary no
  longer tells the planner to tag parent epics with a classification aggregated from their children —
  a container epic is `execution:hitl`, and each bead beneath it states its own execution class. The
  `agent-guardrails` extension cites its originating idea by name instead of by its retired
  `docs/ideas/` file path.
- 3dd6ba1: Typecheck the whole tooling surface — the test suite included — not just the skill scripts. The
  root `tsconfig.json` covered `skills/**/scripts/**/*.mjs` only, so the repo's actual product code
  (the CLI, both harness installers, the Claude hook, and the shared libs) and every test was never
  type checked (only the `check-no-sync` lint reached them). `include` now covers `bin/`, `lib/`,
  `hooks/`, `scripts/` and `test/` alongside the skill scripts, and every error that surfaced is fixed
  with JSDoc annotations rather than by excluding files: no `@ts-nocheck`, no `exclude`, no file
  converted to TypeScript.

  The surface went from 13 unchecked modules to 0. Measured on the widened `include`, the tooling
  sweep started at 273 errors in 10 files and is clean:

  - `bin/installers/pi.mjs` 104 → 0, `bin/installers/claude.mjs` 76 → 0, `bin/agent-cortex.mjs` 24 → 0,
    `scripts/lib/compose-agent.mjs` 28 → 0, `scripts/lib/verify-worker-tree.mjs` 13 → 0,
    `scripts/lib/release-gates.mjs` 10 → 0, `hooks/claude/scripts/notify.mjs` 10 → 0, `lib/cli.mjs` 6 → 0,
    and 1 each in `scripts/check-changeset.mjs` and `scripts/resolve-publish-command.mjs`. Most were
    implicit-any parameters; the object shapes the installers pass around (install results, the token
    map, the generated pi manifest, the sweep's options) now have `@typedef`s, exported from
    `scripts/lib/compose-agent.mjs` where both installers share them.
  - `parseArgs` declares its result as a `ParsedArgs` typedef, so `bin/agent-cortex.mjs` can read
    `dryRun`/`output`/`pluginRoot`/`requireRegister` after narrowing on `command`.
  - `validateHarness` treats an `undefined` harness as missing rather than unknown. `parseArgs` returns
    `null` (never `undefined`), so no CLI path changes; `sweepLegacyPiUserDirs` loses its `= {}`
    default, which its required `piUserDir` already made unusable (both its callers pass an object).
  - Two guards replaced state that only looked like narrowing: the marketplace manifest path is built
    from a non-null `marketplaceRoot`, and `hooks.json` is written when the read content is non-null
    (`summary.hooks` was the same condition spelled indirectly).

  The test suite swept the same way: 192 errors in 16 files → 0. The shape was different — untyped
  fakes and partial fixtures rather than real code — so the fix is typedefs on the shared fakes and on
  the per-file fixtures, not casts at the call sites:

  - `test/helpers/` already modelled its fakes in JSDoc; the callers did not. `test/pi-register.test.mjs`
    and `test/pi-sweep.test.mjs` grew `InstallTree`/`SweepTree` typedefs for their throwaway trees,
    `test/pi-installer.test.mjs` a `PackageFixture`, and `test/create-chores.test.mjs` a `FakeBead`
    mirroring what `test/helpers/fake-bd.mjs` records — partial option objects (`{ template }`,
    `{ memory }`, `{ packages }`) now accept the fields the cases actually pass instead of inferring
    `{}` from the default.
  - `test/installer.test.mjs`'s generated `hooks.json` is read through a `HooksJson` typedef, so the
    matcher and hook-command reads are checked rather than `any`; nullable results (`result.settings`,
    `result.instructions`, `beads.find(...)`) are narrowed where they are asserted, never asserted
    away with `!`.
  - `execFile` callbacks narrow `error.code` to a number instead of passing a `string | number`
    straight into `exitCode`.
  - One real defect fell out of the sweep: `test/cli.test.mjs` had a `pathExists` helper calling an
    unimported `stat`, dead code from a copy — deleted.

  `test/typecheck-surface.test.mjs` is the regression guard: it fails if a tooling directory leaves
  `include`, if any `.mjs` in those directories stops being matched by an include pattern, if the
  `typecheck` script stops running the root project, or if `exclude` carves a tooling path out.
  `test/` is in its `REQUIRED_SURFACE`, so dropping the suite back out of the surface is a build
  failure rather than a silent gap.

- 3dd6ba1: Move leaf execution bead ownership to the stage worker. The stage runner now appends its
  own milestone notes, closes its own bead on both outcomes, and builds its own remediation
  chain (a `stage:fix` chore plus a fresh instance of the failed stage, blocked in order) with
  a `maxFixRounds` check before it does. `run-pipeline-stage` documents that contract across its
  prompt, playbooks, and skill, and ralph no longer closes leaf beads or creates feedback
  beads — it keeps a read-only cap backstop only.
- 3dd6ba1: Convert the last two skill scripts to zero-dependency `.mjs` so they run under bare `node` —
  no `tsx`, no per-skill install. `create-chores` (`skills/planning/create-task/scripts/`) and
  `validate-agent-dir` (`skills/productivity/validate-agent-dir/scripts/`) now carry `// @ts-check`
  and JSDoc types instead of TypeScript syntax, matching `classify-bead.mjs`; behaviour and output
  are unchanged. `validate-agent-dir.test.ts` moves to `test/validate-agent-dir.test.mjs` and runs
  in the repo's `node --test` glob, so its 21 tests no longer need a per-skill toolchain. Every
  live invocation string (`create-task` SKILL/REFERENCE, the `ralph` agent body + skill docs,
  `agents/README.md`) now calls `node <scripts>/create-chores.mjs`, and the regenerated Copilot
  agent files follow. The two script packages keep their manifests for now, but with no scripts or
  devDependencies — their deletion lands with the workspace consolidation.

## 2.1.0

### Minor Changes

- a4658cf: Add the `output-style` pi extension: it appends an always-on reply-shape block to the PI
  system prompt — lead with the action, write in Simplified Technical English (ASD-STE100),
  and restate context instead of citing beads, phases, or stages by ID alone.

  The block lives in `extensions/output-style/output-style.md` and is also written to the managed
  section of `~/.claude/CLAUDE.md` by `agent-cortex install claude`, so Claude Code receives the
  same rules alongside pi.

### Patch Changes

- a30f3c4: Make ralph's PR gate brake depend on a gate being _unblocked_, and count gates
  on the current HITL label axis.

  `create-chores` pre-creates a `lifecycle:feature-pr` gate for every planned
  feature, blocked behind that feature's own `document` chore. Ralph's rule — "do
  not schedule new parent features while any HITL gate bead is open" — therefore
  matched every unstarted feature, so the brake was permanently on: with eight
  open gates, none of them actionable, no new feature could ever be dispatched.
  The pause query had drifted the other way: it filtered on the legacy
  `implementation-type:hitl` axis only, so gates migrated to `execution:hitl`
  were invisible and pending human action was under-reported.

  - `skills/workflow/ralph/scripts/pending-gates.mjs` resolves the question in one
    place: `pendingHumanAction` holds unblocked gates plus epics tagged
    `awaiting-epic-pr-merge` and is the only scheduling brake; `parked` holds
    gates still blocked behind their own pipeline, which never stop dispatch and
    never appear in the Pending Human Action table.
  - Gate queries match `lifecycle:feature-pr` on either HITL axis, so gates
    created on either side of the two-axis migration are counted.
  - ralph's composable agent source (`agents/ralph/agent.md`) and the ralph skill
    and REFERENCE now point at the script instead of restating ad-hoc `bd` queries
    that had already drifted.
  - `agents-native/ralph.md` (the Claude harness) keeps the **open**-gate form and
    only takes the dual-axis query: its gates stay blocked for their whole life —
    `create-task` blocks them behind a `document` chore no Claude ralph closes, and
    the native route deps them onto the still-open feature bead — so the unblocked
    predicate would never fire there and ralph would report "All beads complete."
    with PRs unmerged. REFERENCE.md now states the invariant: a gate blocked by its
    parent feature bead is not parked in any harness, so a gate must not carry a
    `blocks` dependency onto its own feature.

  Reconcile with agnt-ctx-s5xd.10 (ralph harness unification) when that rewrites
  ralph's agent files — it owns collapsing the two predicates into one.

- e5e7683: Fail `pnpm lint` when a SKILL.md frontmatter cannot be parsed, is missing `name` or `description`, or has a description longer than 1024 characters. PI previously dropped such skills silently.

## 2.0.0

### Major Changes

- 847ce42: Remove Copilot CLI as a deploy target. `agent-cortex install copilot` is gone (the
  supported harnesses are now `claude` and `pi`), along with the Copilot plugin manifest
  `plugin.json`, the `build:copilot` script and its committed `agents/*.agent.md` output,
  the `agents/*/copilot/` harness dirs, `scripts/sync-plugin-version.sh`, the `postinstall`
  hook and `scripts/install-instructions.sh` that wrote `~/.copilot/copilot-instructions.md`,
  and the Copilot column of `token-map.json`.

  `version-packages` is now plain `changeset version`: the release surface is
  `package.json` + `CHANGELOG.md`, since every plugin is materialised at install time with
  the package version. Nothing is swept from an existing `~/.copilot` install — remove
  `~/.copilot/installed-plugins/_direct/agent-cortex` by hand.

## 1.43.0

### Minor Changes

- b6fe713: `agent-cortex install pi` now sweeps the artifacts the pre-staged-model
  installer rendered into pi's own user directory. Once the staged package at
  `~/.agent-cortex/pi` is registered, those copies are a second source of the same
  agent or skill — the skill-collision diagnostics the staged model exists to
  remove — so the installer removes the ones it can attribute to agent-cortex:
  `agents/<name>.agent.md` and `skills/<group>/<name>` for agents and skills it
  ships or once shipped (`pipeline-worker`, the `migration` skill), plus a
  `.agent-cortex-install.json` path record left in that directory listing those
  copies.

  The sweep is a one-time migration, not a standing rule: attribution is by name
  from the package root, which cannot tell a rendered copy from a file you wrote
  under the same name, so a finished migration is recorded in
  `~/.agent-cortex/legacy-sweep.json` — keyed by the pi user directory, never
  inside it — and nothing there is removed again. A completed migration leaves
  `~/.pi/agent` with no agent-cortex file in it. Only a migration that removed
  everything it attributed, from directories it could read, is recorded: a copy
  that could not be deleted, or a directory that could not be listed, is warned
  about and retried on the next install, and a record that cannot be written
  warns without failing an install that has already registered. Files whose name this package
  does not ship are left alone, and pi's
  `extensions/` directory is never touched — no installer has ever written there,
  so its contents are yours. pi's own `settings.json` and `keybindings.json` are
  never touched either.

  The sweep runs only after registration succeeds, follows the settings file the
  installer reads (`~/.pi/agent`), and is skipped entirely by `--dry-run` and
  `--output <dir>`. A pi agent dir relocated with `PI_CODING_AGENT_DIR` keeps its
  copies: the installer does not inspect it.

- b6fe713: `agent-cortex install pi` now registers the staged package with pi: after
  staging `~/.agent-cortex/pi` it drives pi's own `pi install` so pi loads the
  agents, skills, and extensions from that directory. Registration is idempotent
  by state — a re-run after `git pull && agent-cortex install pi` changes nothing —
  and a source pointing at a raw agent-cortex checkout is removed first, so exactly
  one agent-cortex source stays configured. A superseded source that `pi remove`
  cannot drop fails the install rather than reporting success — two configured
  sources both load, so leaving both in place is a failed registration, not a
  warning. The installer still writes nothing into `~/.pi/agent`; it only reads
  pi's `settings.json` to decide the plan. A missing `pi` CLI warns and prints the
  exact commands (failing only with `--require-register`), and `--dry-run` prints
  the registration plan without writing or spawning anything. `--output <dir>`
  remains the stage-only form.
- b6fe713: `agent-cortex install pi` now stages a self-contained pi package at
  `~/.agent-cortex/pi` (manifest, agents, skills, extensions, and the bundled
  pi-questions / pi-web-access trees) instead of writing into pi's own
  `~/.pi/agent` directories. Register the staged package with `pi install
~/.agent-cortex/pi`. `--no-provision` is gone — the required packages travel
  inside the staged tree — and the installer no longer materialises pi's
  `settings.json` / `keybindings.json`.

  The committed `pi/settings.json` template drops its `npm:pi-questions` and
  `npm:pi-web-access@0.10.7` entries for the same reason: once the staged package
  carries those tools, the `packages` array holds only the optional personal
  toolset (`@getpipher/vision`, `@hypabolic/pi-hypa`, `context-mode`), so there is
  one source of truth for `ask_questions` / `fetch_content` instead of two that can
  drift. Its `../../src/agent-cortex` entry goes too, so the staged package is the
  only agent-cortex source pi loads.

  The `subagent` extension discovers agents from the package it ships inside as
  well as from pi's own user agent dir, so a staged package supplies the agents it
  ships instead of depending on `~/.pi/agent` copies. A source checkout's
  composable `agents/` tree is left to `agent-modes`, which composes it at runtime;
  the flat renders committed there are for other harnesses and are not read as pi
  agents. Frontmatter `tools` written as a YAML sequence is accepted alongside the
  scalar form.

### Patch Changes

- e15cf37: Stop documenting a fixed local-bin `bd` path as the authoritative bd binary. The migration technical-direction doc now describes `bd` as resolved from `PATH` with `BD_PATH` as the override, warns against pinning an orphaned binary (schema-version mismatch risk), and its script-package constraint reflects the post-D2 root workspace membership.
- 937f610: Document the commit-signing expectation behind the "Commits must have verified signatures"
  merge block. Agent commits are GPG-signed by the environment and verify as `valid`; the
  `github-actions[bot]` commit on a Version Packages PR is `unsigned` because `GITHUB_TOKEN`
  cannot sign. The squash merge GitHub performs re-signs the commit that lands, which is why
  `main`'s history reads `valid` — but a squash merge does **not** escape an enforced signature
  rule, since GitHub checks head-branch commits through its test merge, so the remedy in that
  case is a signed commit rather than a different merge method. The new `docs/commit-signing.md`
  records the evidence, the ruleset reads that show no signature rule applied to `main` at
  either repository or organization level (while org ruleset definitions stay unreadable), the
  open acceptance criterion with its human merge probe, and the release policy: land Version
  Packages by squash merge, never put a signing key in CI secrets, with an explicit
  contingency if an organization-level signature rule turns out to be enforced.
  `style-versioning` points at it.
- 0f9b7f8: Drop the hardcoded skill blurb from the pi `session-start` extension. The blurb advertised three
  skills with `/skill:<name>` syntax that pi cannot resolve, and pi's own system prompt already lists
  every discovered skill with its absolute `SKILL.md` path, so the local copy was incomplete and
  drifted from `skills/` silently — verbatim text an agent reads first each session (and on
  2026-10-27 misread a missing-extension outage as a missing-skills problem). Session start now
  injects only the project context files (AGENTS.md, `docs/user-preferences.md`). The extension moves
  to `extensions/session-start/` (`index.ts`, `package.json`, `README.md`, `index.test.ts`) per the
  one-directory-per-extension convention; the new test pins the contract: no `/skill:` syntax, no
  hardcoded skill names, context files injected when present, nothing injected when absent.
- 6be3679: Stop the Release job re-publishing an already-published version. Every PR now
  has to add a changeset unless it is labelled `no-publish` (the changesets bot's
  Version Packages PR is exempt), and the Release job resolves the merged PR's
  labels for the pushed commit before choosing between `publish-package` and the
  new `publish-noop` script. `README.md` and the `style-versioning` skill document
  the gate, including the out-of-band requirement that the `no-publish` label exists
  in the repository's label settings before the opt-out can work.
- f86c767: `agent-cortex install pi` no longer registers the git worktree it was invoked from as the pi package source. When the package root is a linked worktree (its `.git` is a file and `git rev-parse --git-common-dir` differs from `--git-dir`), the settings `packages` entry now resolves to the main checkout, with a warning naming the checkout that was registered instead. Previously a run inside `.agent-cortex/worktrees/<id>` left `~/.pi/agent/settings.json` pointing at that gitignored, ephemeral worktree — which dangles as soon as the worktree is removed.
- 0ad2576: Fix subagents starting with no tools at all. `agent-cortex install pi` rendered
  each generated agent's tool list as one space-separated scalar
  (`tools: "bash read grep find task …"`), but every consumer splits that scalar on
  commas: the subagent extension turned it into `pi --tools "<one bogus name>"`,
  whose allowlist matched no tool, so delegated agents (ralph, pipeline workers)
  ran with only MCP tools and reported the `task` tool — and every other tool — as
  missing. The pi renderer now emits the comma-separated form that
  `parseFrontmatter`, the subagent extension, and `pi --tools` all agree on;
  `parseToolList` in the subagent extension and agent-modes' flat-frontmatter
  parser accept comma- and whitespace-separated lists so a re-render cannot
  silently zero out a tool list again; and a round-trip test asserts a rendered
  agent's tools survive the parse.
- 65cb7f8: The `git-workflow` skill now says how to bring a behind branch up to date, and
  why the answer is usually "merge the base in" rather than "rebase". `git rebase`
  drops merge commits and the patches they carry, so rebasing a branch that has
  already merged the base silently reverts what that merge resolved — the conflict
  resolutions, and any fix from the base the merge brought in — and the result
  reads like a regression in the branch's own change. `--rebase-merges` keeps the
  structure but re-opens the same conflicts, so it earns its cost only when the
  branch history is the deliverable. Rebasing stays right for a linear branch that
  has not been reviewed yet, and then it needs `--force-with-lease`.

  The choice follows from the repository's landing method, not from taste: a squash
  merge collapses the branch, so its shape never reaches the base branch, while a
  rebase-and-merge requires linear history and therefore a rebase before the first
  review rather than after a merge. `AGENTS.md` now records this repository's
  answer — squash merge, merge commits disabled, `main` requires linear history —
  because that is a fact about this checkout, not portable practice.

- 2ae24da: Document what `disable-model-invocation` actually does and how each harness handles it: preserved and honoured by pi and Claude Code, honoured by Copilot CLI but at the cost of model-mediated invocation. Corrects the front-matter guidance in `docs/skills/skill-anatomy.md`, which described the field as affecting how the body is interpreted.
- 5da1d45: Make pipeline-stage workers prove they delivered, and stop dispatch from being
  improvised.

  A stage worker's `---REPORT---` was taken at face value: nothing instructed it to
  commit or push, and nothing checked the worktree afterwards. A worker could
  report `OUTCOME: SUCCESS` and leave its changes uncommitted, and ralph would
  advance the parent and open the feature PR from a branch holding none of the
  work. Six runs needed a human to finish the tree by hand.

  - The stage contract now requires delivery: the stage-runner prompt and the
    code, fix, and document playbooks commit and push before reporting, and the
    REPORT gained `COMMIT`, `PUSHED`, and `PR` fields.
  - `scripts/lib/verify-worker-tree.mjs` checks the worktree itself — clean tree,
    at least one commit ahead of the recorded base — so ralph gates each stage on
    evidence rather than on the worker's prose.
  - ralph stops and reports a missing subagent tool instead of backgrounding
    `pi -p … &`. That substitution has no completion signal, so a finished worker
    and a killed one look identical — the trap that produced the buffered-log and
    post-exit liveness misreadings.
  - `token-map.json` records that pi's `task`/`read_agent`/`wait_for_agents` come
    from this repo's `extensions/subagent`, not from pi.

- 931a20e: Document the one manual step in the release loop: the Version Packages PR arrives
  `BLOCKED` with an empty check list because `changesets/action` pushes that branch
  with `GITHUB_TOKEN`, so GitHub parks the CI run the push creates behind "Approve
  workflows to run" and a parked run reports nothing. Approve it — merge box click,
  or the documented `gh api … /approve` one-liner — and the five required checks
  start. The approval is per head commit, so it is needed again after any further
  merge to `main`, which force-updates the version branch. Adding a PAT or GitHub App
  token would let the bot trigger its own CI, but one click per release is a better
  trade than a long-lived credential in repository secrets.

## 1.42.0

### Minor Changes

- 3da7e6e: Bead quality gate: required sections now drive the planning interview, and every substantive
  bead is validated at creation with `bd create --validate` and reviewed with `bd lint`.

  - The type's required sections are documented once in `bd-tool` and referenced by the
    interview-driving skills (`write-a-prd`, `request-refactor-plan`, `prd-to-tasks`, `plan`,
    `ralph-plan`) and the grilling primitives (`grill-me`, `grill-with-docs`). Planning is complete
    only when there is enough agreed detail to fill every required section, and agents must confirm
    inferred answers with the human instead of inventing them.
  - Substantive `bd create` calls carry `--validate`; each bead-creating flow runs a scoped
    `bd lint` review and fixes flagged beads.
  - Templates now satisfy the contract: PRD and `prd-to-tasks` epics carry `## Success Criteria`;
    the refactor and architecture templates, the PR gate, and the ralph-plan planning gates carry
    `## Acceptance Criteria`. Chore beads stay exempt and instead point at the parent requirements
    bead.
  - The stateful fake `bd` test helper models `--validate`, with tests covering rejection of a
    section-less bead and the PR gate's validated status.

- fdf8ead: Add `spec-to-tickets` for turning a PRD/RFC/spec into an agreed ticket map, then drafting each ticket body with the human in dependency order. Tighten `write-a-ticket` to a Context/Scope/Changes/Acceptance body with length budgets and a no-open-questions rule.

## 1.41.1

### Patch Changes

- 3991199: Fix the PR gate bead created by `create-task`'s `create-chores.ts` carrying two conflicting
  `implementation-type` labels. The gate declares `implementation-type:hitl` explicitly, but
  `bd create --parent` also inherited the parent's `implementation-type:afk`, leaving the one
  bead whose job is to stop automated merges labelled as autonomous work. The gate now passes
  `--no-inherit-labels`; stage chores keep inheriting `:afk` intentionally. A regression test
  drives the script against a stateful fake `bd` and asserts the gate's label set exactly.
- c37b50a: Add a command/query-separation rule to `style-code`: a function either returns a value or
  changes state — never both. Commands mutate and return nothing; queries are pure and return a
  value. Two carve-outs: a command that can fail may return a typed result (`Result<T, E>`) rather
  than throw, and a fluent builder may return `this` to chain. Returning data about a mutation —
  the saved row, a count, the previous value — is no longer permitted. The existing result-object
  guidance is unchanged.
- c29fe79: Split the `style-tests` example catalogue into a new `EXAMPLES.md` and broaden it into
  `❌ Instead` / `✅ Write` code pairs across eight categories: behaviour over implementation,
  test data (vital visible / incidental hidden), mocking at boundaries, targeted assertions,
  structure and naming, determinism and async, isolation, and content assertions. Red Flags gains
  the recurring anti-patterns — assertion-free and tautological tests, expected values recomputed
  with the implementation's own logic, `.only`/focus left in, sleeps and real clocks, unawaited
  promises, and log-output assertions — and the verification checklist gains matching gates.
  `SKILL.md` drops back to a lean 146 lines so the principles still load with the skill while the
  deepened examples live behind progressive disclosure. The `createSomething` factory example is
  corrected: it had a missing comma (a syntax error), asserted `prop: 0` while overriding with
  `prop: 1`, and reached for `DeepPartial` where `Partial` reads better for a flat type.
- c29fe79: Add integration and e2e layer conventions to `style-tests`. A new `## Integration and e2e`
  section in `EXAMPLES.md` covers six sub-topics with `❌ Instead` / `✅ Write` pairs: what each
  layer proves, real collaborators over fakes, isolation at the integration layer, bounded async
  deadlines over sleeps, determinism at the edges, and what e2e should prove. `SKILL.md`
  generalises the AWS-specific "Integration and e2e are realistic" principle to real-service
  guidance, defines what unit, integration, and e2e each prove in workflow step 1, and adds two
  Red Flags rows — an "integration" test that mocks the collaborator it exists to integrate with,
  and e2e re-testing business rules already covered by unit tests — plus two matching checklist
  items.

## 1.41.0

### Minor Changes

- a6b1929: `agent-cortex install pi` now materialises the pi config files as real CLI-managed files, replacing the legacy symlinks into the repo's `pi/` directory. `settings.json` is merged — the committed template supplies defaults, values already present (personal config and anything pi wrote) win, and the CLI owns the `packages` list with the repo path entry resolved against the settings file — so personal config survives re-install. `keybindings.json` is written from the template, refreshed when the template changes, and left alone once edited by hand. The generated header lives in a top-level `"//"` key because pi parses both files with a bare `JSON.parse`. `--dry-run` prints the plan (including "would remove symlink …") and `--output <dir>` keeps the generate-only semantics. Two caveats: because the live value wins, a changed default in the committed template only reaches fresh installs (edit the live file to adopt it); and `packages` is rebuilt from the template, so any `npm:` package added to the live file with `pi install npm:<pkg>` is dropped on the next install — declare long-lived packages in the repo template. An unparseable live `settings.json` is warned about and overwritten.
- d6ac5a5: Provision the pi packages agent-cortex needs (pi-questions for `ask_questions`, pi-web-access for `fetch_content`) on `agent-cortex install pi`. The package manifest now declares them under `pi.packages`, the installer installs any that the pi user scope is missing via the pi CLI (idempotent, warns and continues on failure), and `--no-provision` opts an offline machine out. The token-map `ask_user` / `web_fetch` mappings are no longer no-ops on a clean `~/.pi`.
- daa77c8: Encode test-quality rules into `style-tests`: the full agreed principle set (behaviour over
  implementation, mocking only at external edges, module-boundary units, realistic
  LocalStack/TestContainers integration, test independence, CI-only truth, spec-by-test, and
  more), a blanket ban on asserting the static contents of a file (config, markdown, terraform,
  snapshots) with the behaviour-not-inventory distinction, and test-data construction rules —
  inline data, no shared mutable top-level fixtures, and small configurable factories over
  repeated full literals. The content-assertion ban and the test-data rules land as red-flag rows
  plus verification-checklist items. `style-tests/SKILL.md` deliberately occupies the full
  ~150-line `SKILL.md` budget so the principles load automatically, rather than splitting into
  `REFERENCE.md`.

### Patch Changes

- 3e2d149: Add the `agent-guardrails` pi extension: it appends behavioural circuit-breakers to the PI
  system prompt once per user prompt — two-strikes retry limits, explicit check-in triggers, and
  atomic-change discipline (first slice of `docs/ideas/improve-pi-system-prompt.md`).
- a6b1929: The bundled `agent-modes` pi extension now registers its `--agent <name>` CLI flag while the extension loads, instead of from its `session_start` handler. PI validates parsed CLI flags against the extensions present at startup, so the late registration meant `pi --agent <name>` failed with `Unknown option: --agent`. Registration is extracted into a `registerAgentFlag(pi, agents)` helper called directly by the extension factory.
- a6b1929: Materialise `~/.claude/settings.json` from a new committed `claude/settings.json` template when
  `agent-cortex install claude` runs (parity with the pi installer's merge-keep-personal contract).
  The template supplies defaults and personal values win; the installer owns exactly
  `enabledPlugins` + `extraKnownMarketplaces`, so `permissions`, `hooks`, `env`, `statusLine` and
  unknown keys are never touched. A legacy symlinked settings file is replaced with a real file,
  `--dry-run` plans without writing, and `--output <dir>` leaves the user's Claude config alone.
- 140d9d4: Add a deterministic classifier to the `classify-bead` skill
  (`skills/planning/classify-bead/scripts/classify-bead.mjs`). One command resolves an
  existing `implementation-type` label, the legacy `## Type` field, then conservative
  heuristic signals, and applies the label itself; only beads with no deterministic signal
  escalate to the rubric subagent. `create-task` and `write-a-prd` now run the classifier
  before spawning a subagent, and `--audit` reports the deterministic-vs-rubric split
  over recent beads.
- e055123: Extract the generic async `isFile`/`isDirectory` stat wrappers into a shared `scripts/lib/fs.mjs` and import them from the claude, copilot, and pi installers instead of redefining them inline.
- 720d678: Add a milestone-notes discipline to the `run-pipeline-stage` skill: the stage-runner prompt and
  SKILL.md now instruct agents to append a short checkpoint to the bead's notes (`bd update <id>
--append-notes`) at stage start and at each milestone, so a fresh session can resume from
  `bd show <id>` alone if the original session dies mid-stage.
- 515b75e: Document why the pi installer's substituted skills are the sole pi skill source (the local pi/settings.json packages filter `{ source, "skills": [] }` keeps raw package skills out) and update pi/settings.json to the current runtime config (models, packages, compaction, TUI prefs).
- 11f9a36: Add a class-over-factory rule to `style-code`: when a module holds mutable state and exposes
  methods that transform or manage it, model it as a class with public methods and native
  `#private` fields rather than a factory function returning a closure of methods (TypeScript's
  `private` modifier is compile-time only). Existing functional guidance for stateless components,
  hooks, and pure transforms is unchanged.

## 1.40.0

### Minor Changes

- 1b6b8b8: `agent-cortex install claude` now materialises the plugin: home-scoped install into `~/.agent-cortex/claude`, copied (token-substituted, no symlinks) skills, marketplace manifest, and automatic registration with Claude Code. Installer toolchain is fully async (no `*Sync` — never block the main thread), enforced by a `check-no-sync` lint scanner.
- 65119b8: Map `ask_user` → `ask_questions` (pi-questions package) and `skill` → `read` in the pi column of token-map.json: pi agent modes regain interactive questioning (`ask_questions`) instead of dropping the tool with a startup warning, and skill references resolve to reading their SKILL.md. Notes and docs updated to record that `ask_questions` is provided by the pi-questions package.
- 1b6b8b8: Retire the committed `claude/` plugin subtree: `agent-cortex install claude` into `~/.agent-cortex/claude` (with automatic marketplace registration) is now the only way to build the Claude Code plugin. Hand-authored extras moved to `claude-extras/`, the `build:claude` script is removed, and CI validates the installer instead of diffing committed output.

### Patch Changes

- fcb16d7: Fix grill-with-docs failing to load: quote the front-matter description so skill parsers accept it.

## 1.39.0

### Minor Changes

- 5d4159f: Handoff documents now end with a `## Starter prompt` section: a ready-to-paste first-message prompt pointing the next session at the handoff doc by absolute path and the artifacts it references, telling it to read those before acting, asking it to clean up any provisional artifacts unless the handoff says otherwise, and staying under ~150 words.
- 5351ae9: agent-cortex install claude now fully installs agent-cortex into Claude Code: it regenerates the claude/ subtree and registers it with the Claude Code runtime via the claude plugin CLI (--dry-run prints the plan without writing; --output <dir> generates only).

### Patch Changes

- adb5f84: Add optional ASCII workflow diagram guidance (inclusion rules, style guide, template example) to the skill anatomy and reference it from write-a-skill
- 5d4159f: Fix create-chores to resolve `bd` via PATH by default instead of a machine-specific hardcoded path. The BD_PATH env override is retained for machines where bd is not on PATH.
- 3e8b6e7: Refactor the `hitl-collab` skill to the canonical anatomy template: added When to use / When NOT to use boundaries, Red Flags, Common Rationalizations, a worked handoff-doc example, and a verification checklist; switched bead updates to `--append-notes` so existing notes are preserved.
- b33d9ef: Refactor the improve-codebase-architecture skill to the anatomy template: add when-to-use / when-not-to-use boundaries, red flags, common rationalizations, philosophy, phase-gate checklists, cross-skill references, a worked example, and a verification checklist.
- da1e3dd: Add `bd dep add` line to the init-beads skill's embedded AGENTS.md quick-reference template so it matches the repo template and stops re-propagating the drift
- 358509f: Prune stale doc-contract prose assertions from the run-pipeline-stage progress test; re-enable the skills-script test suites in the pnpm workspace so they actually run in CI.
- 32b33ac: Refactor the record-idea skill to the anatomy template: add when-to-use boundaries, red flags, rationale, and a verification checklist; move the idea-record scaffold to FORMAT.md to match the generator script.
- 662cea5: Refactor the `classify-bead` skill to the anatomy template: adds when-not-to-use boundaries, red flags, common rationalizations, philosophy, and a verification checklist.
- bb01fd6: Refactor create-task skill to the anatomy template: adds When to use / When NOT to use, Red Flags, Common Rationalizations, verification checklist, and moves the bead-property contract detail to REFERENCE.md. No behavioural change — the create-chores script invocation contract is preserved exactly.
- 876e5cc: Refactor design-an-interface skill to the anatomy template: adds When to use, When NOT to use, verification checklist, phase gates, and rationalization sections while keeping the parallel sub-agent design workflow intact
- 00c4238: Refactor grill-with-docs to the anatomy template: add when-to-use boundaries, numbered workflow, red flags, common rationalizations, examples, and a verification checklist; consolidate the previously-dangling CONTEXT.md/ADR format links into REFERENCE.md.
- fd5f787: Refactor init-beads skill to the anatomy template: adds When to use / When NOT to use, Red Flags, Common Rationalizations, Cross-skill references, Examples, and a verification checklist. No behavioural change — the `bd init --quiet --stealth` invocation, install-method preference order, and AGENTS.md quick-reference block are preserved exactly.
- 608fb58: Refactor maintain-agent-docs skill to the canonical anatomy template: added When NOT to use, Philosophy, Red Flags, Common Rationalizations, Phase-gate checklist, Cross-skill references, Examples, and a concrete Verification checklist; tightened the description to the two-sentence format with quoted trigger phrases.
- 027431c: Refactor the `prd-to-tasks` skill to the canonical anatomy template: condensed the 5-phase workflow, moved the epic/task body templates into `REFERENCE.md`, added Examples and Phase-gate checklists, and aligned section ordering and voice with `docs/skills/skill-anatomy.md`.
- e80246a: Refactor the ralph skill to the canonical skill anatomy: add When to use / When NOT to use, Red Flags, Common Rationalizations, Philosophy, phase-gate checklists, cross-skill references, and a verification checklist; align the skill docs with the ralph agent definition (state.json for poll-timer and agent-ID→bead bookkeeping, parent-keyed stage log files, stage runners self-serving `bd prime`, and the single-feature-epic one-hop branching shortcut).
- d917afb: Refactor request-refactor-plan SKILL.md to the anatomy template; move the refactor plan template into FORMAT.md.
- d6d33ec: Refactor technical-direction skill to the canonical anatomy template, adding when-to-use/not-to-use boundaries, red flags, common rationalizations, cross-skill references, an examples section, and a verification checklist. The decision-memo template moves to FORMAT.md.
- 67a668f: Refactor the write-a-prd skill to the anatomy template: adds when-to-use/when-not-to-use boundaries, red flags, common rationalizations, phase gates, cross-skill references, an example, and a verification checklist; the PRD template moves to FORMAT.md.
- bedd373: Refactor the write-a-ticket skill to the canonical anatomy template: added when-to-use and when-not-to-use boundaries, red flags, common rationalizations, philosophy, cross-skill references, worked examples, and a verification checklist. The ticket template and per-section guidance are preserved.
- fd95ffe: Refactor run-pipeline-stage SKILL.md to the canonical anatomy template: add `When to use`, `When NOT to use`, `Workflow`, `Red Flags`, `Common Rationalizations`, `Cross-skill references`, `Examples`, `Philosophy / rationale`, and a `Verification checklist`; add quoted trigger phrases to the description; tokenize subagent dispatch as {{TOOL:task}}. No behavioural change to the stage pipeline — all playbooks, prompts, dispatch rules, and path references are preserved.

## 1.38.1

### Patch Changes

- 5def727: Fix generate-progress parser for current bd list format
- 735f083: Fix Release CI npm publish (ENEEDAUTH): the release job now publishes via npm Trusted Publishing (OIDC) — no `NPM_TOKEN` secret or `.npmrc` auth config. The `release` job's `id-token: write` permission is the only workflow-side requirement; npm exchanges the GitHub OIDC token for a short-lived npm token at publish time.

  **One-time npm-side setup required** (no GitHub secret): on npmjs.com, open the package `@jaybeeuu/agent-cortex` → Access → Trusted Publishing → Add new publisher → GitHub, select the `jaybeeuu/agent-cortex` repository and the `.github/workflows/ci.yml` workflow. Publishing then needs no token configuration.

## 1.38.0

### Minor Changes

- fbc6fa5: Add the Copilot CLI harness installer (`agent-cortex install copilot`), sharing the generator with `pnpm build:copilot`. It regenerates the flat `agents/*.agent.md` files the Copilot plugin loads (plugin.json `agents: "agents/"`), with the same `--dry-run` / `--output` contract as the claude and pi installers.
- 42d3a33: Add central token-map.json mapping tool names, paths, and agent naming across the copilot, claude, and pi harnesses, with the token substitution contract for the install-time generation system. Use {{TOOL:...}} / {{PATH:...}} tokens in canonical sources; installers substitute per-harness names from the map.
- 3a7e896: Add using-agent-skills meta-skill with 8 core operating behaviors and skill routing tree. Routes incoming work to the right skill, enforces scope discipline, and flags persistent failures to the user instead of working around them.
- 4f5b134: Add a `wait_for_agents` tool to the subagent extension: it blocks until at least one background sub-agent (spawned with `task`) completes and returns its result, with `read_agent` kept as a fallback. Ralph's PI completion detection now waits on `wait_for_agents` instead of a `sleep 120` poll loop.
- e1180d5: Update the agent-modes extension to discover agents from the composable directory format (`agents/<name>/` + per-harness `pi/frontmatter.json`). The PI system prompt is composed from `agent.md`, resolving `{{SECTION:...}}` includes from the agent's `pi/` directory and substituting `{{TOOL:...}}` / `{{PATH:...}}` tokens via token-map.json, so tool restrictions now translate to real PI tool names (e.g. `view` → `read`, `web_fetch` → `fetch_content`, null-mapped tools dropped). Flat `*.agent.md` files remain supported as a fallback for agents that have not been migrated to composable directories yet.
- 603679a: Make the composable agent directories (`agents/<name>/`) canonical: the hand-authored flat `agents/*.agent.md` sources are removed and the flat Copilot/pi agent files are now generated output, composed from the canonical dirs by `scripts/build-copilot-agents.mjs` (`pnpm build:copilot`). `claude/agents/*.md` is composed from the same dirs' `claude/` harness by `scripts/build-claude-agents.mjs` (ralph stays native via `agents-native/ralph.md`). Agent names, descriptions, and tool sets are unchanged; agent bodies now carry the composable (tokenized) content. CI verifies both generated outputs never drift.
- 60d498f: Port the pi extensions with Claude equivalents to the Claude Code plugin's hooks:
  SessionStart now also injects the using-agent-skills / bd-tool / git-workflow skill
  policy, and a Notification hook matched on documented notification types
  (`agent_completed|agent_needs_input|permission_prompt`) raises desktop notifications
  via the bundled `hooks/scripts/notify.mjs`. Hook support scripts are now bundled
  into `claude/hooks/` by the shared installer, and the audit (auto-name, skill-stats,
  subagent, agent-modes rejected with rationale) is recorded in `docs/claude-hooks.md`.
- 6863b0e: Add `agent-cortex install claude` — install-time generator for the Claude Code plugin
  subtree, sharing one code path with `pnpm build:claude` so the outputs can never diverge.
  `claude/.claude-plugin/plugin.json` (version now tracked from `package.json`) and
  `claude/hooks.json` (from the new canonical `hooks/claude/` source) are generated rather
  than hand-maintained, and the committed `claude/skills/` gains the previously-missing
  `using-agent-skills` symlink. Root tests (`test/`) are now included in `pnpm test`.
- f2b441e: Add the pi harness installer (`agent-cortex install pi`): composes agents from the canonical composable directories plus `pi/` sections, substitutes `{{TOOL:...}}` / `{{PATH:...}}` tokens against token-map.json's pi column (null-mapped tools dropped with warnings, paths resolved against the plugin root), and writes `<output>/agents/<name>.agent.md` plus token-substituted skill copies to `<output>/skills` (default `~/.pi/agent`). Supports `--dry-run`, `--output <dir>`, and an optional `--plugin-root <dir>` override. The shared composer gains pi-friendly options (`dropNullTools`, `pluginRoot`, `resolveRelativePaths`, `warn`) with the copilot/claude build defaults unchanged, and the root test suite is now wired into `pnpm test`.

### Patch Changes

- 99fcc9a: Complete the move to install-time Claude code generation: the standalone `scripts/build-claude-agents.mjs` build script is removed and `pnpm build:claude` is now a pure alias of `agent-cortex install claude` — both invoke the shared `bin/installers/claude.mjs` generator, so there is a single code path for the committed `claude/` plugin subtree and install-time vs regenerated output can never diverge. Generated agents carry installer provenance headers, and CI's drift check (regenerate + `git diff --exit-code`) validates the committed subtree byte-for-byte against installer output. `agents-native/` remains the canonical source for Claude-native agents (`ralph`), copied verbatim by the installer.
- 9b0c4fc: Fix the release pipeline so Version Packages PRs regenerate generated output. `changesets/action` execs the `version`/`publish` inputs without a shell, so quoted multi-command strings crash (`bash -c '...'` split on whitespace → unterminated quote, exit 2). The chain now lives in exec-safe single-command pnpm scripts: `pnpm version-packages` bumps versions, syncs `plugin.json`, then regenerates the committed Claude/Copilot agent output so the drift gates never fail on the bumped version; `pnpm publish-package` performs the pack + provenance publish.
- f1b8a25: Add composable agent directory structures for the plan, ralph-plan, and strategy agents (`agents/plan/`, `agents/ralph-plan/`, `agents/strategy/` with per-harness `pi/`, `copilot/`, and `claude/` frontmatter). The existing flat `*.agent.md` files are retained until the composer/installer migration lands, so no shipped behaviour changes yet.
- d83a7cf: Add composable agent directory structure for the ralph agent (`agents/ralph/` with per-harness `pi/`, `copilot/`, and `claude/` frontmatter and polling sections). The existing flat `agents/ralph.agent.md` is retained until the composer/installer migration lands, so no shipped behaviour changes yet.
- c4728c5: Migrate hardcoded tool names in skill files to `{{TOOL:name}}` tokens (task, read_agent, bash, view, rg, glob) so installers can substitute per-harness names.

## 1.37.1

### Patch Changes

- 62bfbfe: Fix OIDC publishing by using custom publish script instead of changeset publish

  Changesets doesn't natively support OIDC trusted publishing - it tries to use
  `changeset publish` which requires an NPM_TOKEN. Replace with a custom script
  that uses `pnpm pack` + `npm publish` directly, which properly picks up OIDC
  tokens in GitHub Actions.

## 1.37.0

### Minor Changes

- 75e2111: Switch to changesets for automated releases

  Replace manual version bumping and GitHub release creation with changesets automation:

  - Added `@changesets/cli` for intent-based versioning
  - Added `release.yml` workflow that creates "Version Packages" PRs and auto-publishes via OIDC
  - Added `scripts/sync-plugin-version.sh` to keep `plugin.json` in lockstep with `package.json`
  - Updated `style-versioning` skill to document the new workflow
  - Removed old `publish.yml` (release-triggered) workflow

  Going forward: run `pnpm changeset` to describe changes, merge to main, and the rest is automatic.

### Patch Changes

- ad7ac8d: **Enforce changeset requirement in CI** — PRs that modify `extensions/`, `skills/`, `agents/`, `package.json`, or `plugin.json` now fail CI unless they include a `.changeset/*.md` file. Prevents merges that the release pipeline can't pick up.
- 1ad1920: Fix changesets workflow by adding root package to workspace

  Changesets couldn't find @jaybeeuu/agent-cortex because pnpm-workspace.yaml
  only listed skills/_/scripts and extensions/_. Adding "." makes the root
  a workspace member so changesets can version it.

- 75e2111: Trim AGENTS.md versioning section to reference style-versioning skill instead of duplicating detail

All notable changes to this repository are documented in this file.

## 1.37.0

### Added

- **Changesets for automated releases** — replaced manual version bumping and GitHub
  release creation with `@changesets/cli` and `release.yml` workflow. PRs include
  changeset files, merging to main triggers automatic "Version Packages" PRs, and
  publishing to npm via OIDC happens automatically. `plugin.json` stays in lockstep
  via `scripts/sync-plugin-version.sh`.

### Removed

- **`publish.yml`** — old release-triggered publish workflow. Replaced by `release.yml`.

## 1.36.1

### Added

- **`.agents/skills/style-versioning/`** — new repo-local skill enforcing
  version lockstep across `package.json`, `plugin.json`, and `CHANGELOG.md`.
  Discovered by pi, Copilot CLI, and Claude Code when working in this repo;
  not distributed with the plugin.

### Changed

- **Version alignment** — `package.json` version aligned to match `plugin.json`
  (both now `1.36.1`). Going forward, all versions (`package.json`, `plugin.json`,
  and `CHANGELOG.md` top header) must stay in lockstep. See AGENTS.md versioning
  section for rules.
- **AGENTS.md** — versioning section updated to require lockstep across all
  three version files (package.json, plugin.json, CHANGELOG.md).
- **First npm release via Trusted Publishing** — this is the first version
  published to npm using OIDC (no `NPM_TOKEN` secret).

## 1.36.0

### Added

- **`agents/README.md`** — new ADR defining the composable agent directory format.
  Documents file layout (`agent.md` + per-harness `frontmatter.json` + section files),
  frontmatter schema (required: `name`, `description`, `tools`; optional: `model`,
  `argumentHint`), token format (`{{TOOL:name}}`, `{{PATH:name}}`, `{{SECTION:name}}`),
  composition rules, and migration path.
- **`skills/productivity/validate-agent-dir/`** — new validation script with 21 tests
  covering frontmatter schema validation, agent directory structure validation,
  and token format extraction.

## 1.35.1

### Changed

- **`.github/workflows/publish.yml`** — replaced `NPM_TOKEN` secret auth with
  npm Trusted Publishing (OIDC). The publish job now grants `contents: read`
  - `id-token: write` permissions and runs Node 24 / setup-node v6
    (npm >= 11.5.1, required for OIDC). The publish step packs with
    `pnpm pack` and uploads the tarball with `npm publish` (pnpm 11's OIDC
    publish path is broken — pnpm#11513). Publishing no longer needs a
    long-lived npm token in repository secrets.
- **`.github/workflows/ci.test.ts`** — updated publish-workflow assertions to
  expect the OIDC shape: `contents: read` + `id-token: write` permissions,
  `pnpm pack` + `npm publish`, and no `NPM_TOKEN` / `NODE_AUTH_TOKEN`
  references.

### Fixed

- **`pnpm-workspace.yaml`** — `allowBuilds.esbuild` held a placeholder string
  (`set this to true or false`) that made `pnpm install` fail with
  `ERR_PNPM_IGNORED_BUILDS` under pnpm 11. Replaced with `false` (matching
  the other `allowBuilds` entries) so local installs and the `pnpm lint` /
  `pnpm test` / `pnpm build` pipeline run cleanly.

## 1.35.0

### Added

- **`.github/workflows/publish.yml`** — new npm publish workflow that
  triggers on GitHub release publication. Sets up Node with npm registry
  authentication, runs lint/test/build, then publishes via `pnpm publish`.
  Requires `NPM_TOKEN` secret in repository settings.
- **`.github/workflows/ci.test.ts`** — validation tests for CI and
  publish workflow structure, plus package.json publish configuration.
- **`package.json`** — removed `private: true` and added `build` and
  `lint` scripts, `publishConfig` with public access, and `tsx`/`yaml`
  devDependencies for workflow tests.

### Changed

- **`.github/workflows/ci.yml`** — renamed the `tests` job to `checks` and
  replaced the `Typecheck` step with `Lint` + `Build` steps.

## 1.34.0

### Added

- **`extensions/session-start.ts`** — now dynamically loads project context
  files (AGENTS.md, docs/user-preferences.md) and injects them into the
  session at startup. Agent gets baseline project context without manual
  file reads.
- **`extensions/context-loader.ts`** — new utility module for reading and
  formatting context files from the project root.
- **`extensions/skill-stats/context-loader.test.ts`** — tests for the
  context-loader module (9 tests).

## 1.33.0

### Added

- **`bin/agent-cortex.mjs`** — new CLI entrypoint for agent-cortex.
  Accepts `agent-cortex install <harness>` where harness is one of
  `copilot`, `claude`, or `pi`. Includes `--help` / `-h` support and
  proper error handling for unknown commands and harnesses.
- **`lib/cli.mjs`** — CLI logic module with argument parsing, help text,
  and harness validation.
- **`test/cli.test.mjs`** — 21 tests covering unit logic and CLI
  integration (Node built-in test runner).

## 1.32.2

### Fixed

- **`skills/workflow/run-pipeline-stage/`** — corrected stale path references
  (`skills/run-pipeline-stage/...` → `skills/workflow/run-pipeline-stage/...`)
  in the ralph agent and skill docs so the documented commands resolve from
  the repo root.
- **`extensions/skill-stats/`** — skill discovery and read-path resolution
  now handle the domain-grouped skills layout (`skills/<domain>/<name>/`)
  introduced by the reorganisation. `scanSkills` recurses into subdirectories
  and the path heuristic accepts nested skill paths, so reads of skills like
  `skills/workflow/run-pipeline-stage/SKILL.md` are correctly attributed in
  usage stats instead of being dropped as unknown.

## 1.32.1

### Fixed

- **`skills/style/style-tests/`** — fixed a YAML parse error in the skill's
  `description` front-matter (an unquoted colon followed by a space) that
  broke skill discovery on startup. Replaced the colon with an em dash.

## 1.32.0

### Added

- **`skills/workflow/using-agent-skills/`** — new meta-skill that routes
  incoming work to the right skill and enforces core agent behaviors
  (surface assumptions, manage confusion, push back, enforce simplicity,
  maintain scope discipline, verify don't assume). Adapted from upstream
  `addyosmani/agent-skills` with agent-cortex skill names and conventions.
  Includes a decision-tree workflow, lifecycle sequence, and structural
  validation tests.
- **`extensions/session-start.ts`** — now injects a reference to the
  `using-agent-skills` meta-skill at session start so agents can orient
  on available workflows without loading full skill content.

## 1.31.1

### Fixed

- **`skills/planning/create-task/SKILL.md`** — the documented `create-chores.ts`
  invocation used `pnpm --prefix skills/create-task/scripts exec tsx`, which runs
  with cwd set to the scripts dir. `bd` resolves its beads DB from cwd, so this
  made the script create chores against the skill repo's own `.beads` instead of
  the target project's — failing with `parent issue not found` for any project
  other than agent-cortex itself. Invocation now runs the `tsx` binary by
  absolute path (resolved from wherever the skill is actually installed, not
  hardcoded to one harness) so cwd stays in the target project. Also dropped
  the stale example path, which was missing the `planning/` segment from the
  domain-grouping reorg.

## 1.31.0

### Changed

- **`agents-native/ralph.md`**, **`claude/agents/ralph.md`**,
  **`skills/planning/classify-bead/SKILL.md`** — ralph now checks
  `bd label list <id>` itself before treating a ready bead as AFK/HITL,
  only falling back to the `classify-bead` subagent when the
  `implementation-type` label is missing. The `classify-bead` subagent and
  ralph's Fix worker now run on `model: haiku` (rubric lookup / scoped
  mechanical edits, not full reasoning), while Implementer and Reviewer
  keep the default model.

## 1.30.2

### Fixed

- **`skills/planning/create-task/scripts/create-chores.ts`** — pipeline stage
  chores (`code`/`verify`/`review`/`document`) were created with `--ephemeral`.
  `bd ready` excludes ephemeral issues by default, so ralph's documented plain
  `bd ready` calls never surfaced this work — it was invisible, not blocked.
  Stage chores are now plain (non-ephemeral) beads. Updated
  `skills/productivity/bd-tool/SKILL.md` and `.agent-cortex/ralph/ubiquitous-language.md`
  to match.

## 1.30.1

### Fixed

- **`claude/hooks.json`** — Claude Code rejects `prompt`-type hooks for
  `SessionStart` (no conversation context exists yet at startup). Switched
  both SessionStart hooks to `command`-type, echoing their text to stdout so
  Claude Code still injects it into session context.

## 1.29.0

### Fixed

- **`agents/ralph.agent.md`**, **`skills/workflow/ralph/SKILL.md`**,
  **`skills/workflow/ralph/REFERENCE.md`** — strengthened subagent
  spawning instructions to make it unambiguous that the `task` tool is
  the ONLY mechanism. Added explicit tool reference guide at the top of
  the ralph agent prompt with call format examples. All language now
  reads "call the `task` tool" instead of "spawn a subagent".
- **`extensions/subagent/index.ts`** — fixed `StringEnum` import that
  prevented the subagent extension from loading in PI v0.80.2, causing
  the `task` and `read_agent` tools to be unavailable.

## 1.28.0

### Added

- **`agents/plan.agent.md`** — new plan agent that guides features from
  first discussion through PRD and task breakdown to classified beads
  ready for ralph. Uses the `plan` skill as its workflow with explicit
  phase gates. Auto-discovered by the agent-modes extension as `/agent plan`.

## 1.27.0

### Added

- **`extensions/subagent/`** — new PI extension that registers a `subagent`
  custom tool for delegating tasks to isolated agent processes. Supports
  single, parallel (up to 8 tasks, 4 concurrent), and chained execution
  modes with streaming output and usage tracking.
- **`task` and `read_agent` tools** — added to the subagent extension for
  Copilot CLI compatibility. `task` spawns a background subagent and returns
  an ID immediately; `read_agent` retrieves the output when ready. This lets
  the ralph agent's background-spawn-and-poll workflow work identically in
  PI and Copilot CLI.

## 1.26.0

### Added

- **`extensions/agent-modes/`** — new PI extension that makes Copilot CLI
  agents (ralph, ralph-plan, strategy) available as switchable PI modes.
  Each mode restricts tools per the agent's frontmatter, injects the full
  agent prompt on every turn, and shows a status indicator.
  Commands: `/agent` (selector), `/agent <name>` (direct switch),
  `Ctrl+Shift+A` (cycle), `--agent <name>` (CLI flag).

## 1.25.0

### Added

- **`docs/user-preferences.md`** — new file recording personal development
  preferences (package manager, tooling choices) so both Copilot CLI agents
  and PI coding agents make decisions aligned with the user's habits.
  Initial entry: prefer PNPM over npm.

### Changed

- **`AGENTS.md`** — added a User Preferences section pointing agents to
  `docs/user-preferences.md` before making tooling or workflow decisions.
- **`extensions/session-start.ts`** — PI sessions now automatically inject
  a reference to `docs/user-preferences.md` so agents know to check it for
  personal tooling context.

## 1.24.3

### Changed

- **ralph: skip epic branch for single-feature epics** — when an epic has only one feature
  task child, ralph now branches `feature/<parent-id>` directly from `origin/main` and opens
  the PR straight into `main`, avoiding the awkward two-hop review. Epic branches are only
  created when there are two or more feature tasks.

## 1.24.2

### Added

- **`~/.copilot/copilot-instructions.md` setup** — a new `scripts/install-instructions.sh`
  script writes proactive skill-trigger rules into the global Copilot instructions file.
  Skills are now applied automatically (style, tdd, bd, review-security, etc.) without
  needing to invoke them by name. Re-run with `pnpm install` or
  `bash scripts/install-instructions.sh` to update. The managed block is marker-delimited
  so it coexists safely with any other content in the instructions file.

## 1.24.1

### Fixed

- **Fixed broken `pipeline.json` path in ralph skills** — all references to
  `skills/create-task/pipeline.json` have been updated to the correct path
  `skills/planning/create-task/pipeline.json`. Affected files:
  `skills/workflow/ralph/SKILL.md`, `skills/workflow/ralph/REFERENCE.md`,
  `skills/workflow/run-pipeline-stage/SKILL.md`, `agents/ralph.agent.md`,
  and `.agent-cortex/ralph/ubiquitous-language.md`.

## 1.24.0

### Added

- **New `plan` skill** — guides a feature from idea through PRD and task breakdown to
  classified beads ready for ralph execution, then produces a handoff bead ID. Covers
  the full workflow: codebase investigation, PRD creation, vertical-slice task
  breakdown, bead classification and pipeline expansion, and handoff preparation.
  Invoke with "plan this", "get this ready for ralph", or use it when starting a new
  feature that needs scoping before autonomous execution.

## 1.23.0

### Fixed

- **`extensions/notify/` now works on Windows/WSL** — switched from terminal OSC sequences
  (which Windows Terminal doesn't handle natively) to direct PowerShell toast notifications
  via `execFileSync`. Notifications use `ToastText04` template for proper multiline display:
  title (path · tmux), session name, and summary appear as separate lines.
- **Notification now persists on screen** — Windows toasts use `scenario="persistent"` so
  they stay visible until dismissed.
- **Error handling in notification summary** — if the LLM summary or config loading fails,
  the notification still fires with the raw response text as a fallback.

### Changed

- **`extensions/notify/` signature refactored** — `sendDesktopNotification` now accepts
  a `sections` array instead of a pre-joined body string, allowing each notification
  backend to format sections appropriately for its platform.
- **`pi/settings.json`** — `.pi/settings.json` is now tracked as the canonical global
  pi config symlinked from `~/.pi/agent/settings.json`.

## 1.22.0

### Added

- **`extensions/lib/tiny-model.ts`** — new shared module with config loading
  and LLM helpers for making cheap side-agent calls. Reads a `tinyModel`
  config key from settings.json (global + project merged). Provides
  `generateNameFromPrompt()` and `summarizeResponseText()` backed by the
  `complete()` function from `@earendil-works/pi-ai`.
- **`pi/settings.json`** — added `tinyModel` config key defaulting to
  `opencode/mimo-v2.5-free`, our tiniest free configured model.

### Changed

- **`extensions/auto-name.ts`** — rewritten to use the configured tiny model
  for LLM-generated session titles instead of simple truncation. On the first
  user prompt, calls the side agent asynchronously and falls back to
  truncation if the model is unavailable or the call fails. Existing names
  (set via `--name` or `/name`) are never overwritten.
- **`extensions/notify/`** — notification format is now multiline:
  `path \n session-name \n summary`. The summary is generated by the
  configured tiny model (extracting text from the last assistant response),
  falling back to word-broken truncation. The path line always shows a
  truncated full path (e.g. `~/src/agent-cortex`). The tmux
  session:window.pane identifier remains as the notification title.

## 1.21.0

### Added

- **`pi/settings.json` is now tracked and is the canonical global pi config** —
  it's symlinked from `~/.pi/agent/settings.json`. All `pi install` / `pi remove`
  and provider/model settings are version-controlled and reproducible on a fresh
  checkout.
- **`extensions/notify/` now handles desktop notifications** — replaced the
  `pi-notify` npm dependency with a local extension that sends OSC desktop
  notifications on multi-turn tasks. Notifications are labelled with the tmux
  session:window.pane identifier when available, or the project directory name
  otherwise.
- **`pi/settings.json` pins versions** for `pi-web-access` (package deps are
  deliberate commits, not drift).
- **README** — documented the global config symlink setup, redeploy
  instructions, and package dependencies.
- **`.gitignore`** — removed `pi/settings.json` ignore rule so the global
  config is tracked. Added `.pi/npm/` and `.pi/node_modules/` for project-level
  install artifacts.

### Removed

- **`pi-notify` dependency** — replaced by local `extensions/notify/` which
  provides the same OSC desktop notification functionality with customisable
  labels (tmux context or project name).

## 1.20.0

### Added

- **`extensions/notify/`** — new pi extension that emits a terminal bell when pi
  finishes a multi-turn task (≥2 turns or ≥30s runtime). Tmux catches this via
  `monitor-bell` + `visual-bell` and shows "Bell in window X", so you can
  navigate directly to pi's session/window with `y`/`g`.

### Changed

- **Zsh theme** — replaced naive bell-on-every-precmd with a threshold approach:
  only ring bell if last command ran ≥10 seconds. Prevents noise from `cd`, `ls`,
  and pi's internal bash tool calls.
- **Tmux config** — enabled `allow-passthrough on` so OSC 777/99/9 escape sequences
  pass through to the terminal emulator (needed by `pi-notify` and
  `copilot-plugin-notify`). Simplified `g`/`G` bindings to plain session cycling.

## 1.19.0

### Added

- **`git-workflow` skill** — defines the default git discipline: feature branches,
  git worktrees for isolation, and PRs for all changes. Auto-loaded every session
  via a new `before_agent_start` extension.
- **`extensions/session-start.ts`** — general session-start extension that injects
  `git-workflow` and `bd-tool` skills into `systemPromptOptions.skills` so the
  agent always has workflow context available. The place to add future
  session-start concerns.

## 1.18.1

### Fixed

- **Removed stale nexus references from skills and docs** — the
  `improve-codebase-architecture` skill was broken: it spawned `agent-cortex:nexus`
  sub-agents that don't exist. Rewrote to use direct tool-based exploration and
  inline interface design instead. Also cleaned up stale `nexus.agent.md` refs in
  `README.md`, `docs/inspirations.md`, and research docs.

## 1.18.0

### Changed

- **Grouped skills into domain subdirectories** — the flat listing was unwieldy. Skills
  now live under `planning/`, `engineering/`, `productivity/`, `style/`, `workflow/`,
  and `review/`. Discovery is recursive, so no config changes needed.
- Updated `AGENTS.md` structure diagram.

### Removed

- **Removed `obsidian-vault` skill** — never used.

## 1.17.0

### Added

- **New skill: `grill-me`** — lightweight grilling session for stress-testing plans and
  designs (no CONTEXT.md/ADR scaffolding). Imported from mattpocock/skills.
- **New skill: `handoff`** — compacts the current conversation into a handoff document
  for another agent to pick up. Imports from mattpocock/skills.
- **New skill: `teach`** — multi-session teaching workspace with lessons, reference docs,
  learning records, and glossary support. Imports from mattpocock/skills.
- **New PI extension: `skill-stats`** — tracks skill usage across PI sessions. Records when
  skills are loaded, invoked via `/skill:name`, or actively read by the LLM. Data stored in
  `~/.pi/agent-cortex/skill-usage.json` with per-project breakdowns. Provides `/skill-stats`
  dashboard and `/skill-usage-reset`. Useful for identifying unused context-budget burners.
- **Added `package.json` with `pi` manifest** — the repo is now installable as a PI
  package. Extensions and skills are auto-discovered by PI.

### Removed

- **Removed `ubiquitous-language` skill** — superseded by `grill-with-docs` which builds
  and maintains `CONTEXT.md` inline with more structure (term glossary, ADRs, scenario
  probing). All cross-references updated to point to `grill-with-docs` instead.

### Changed

- Updated cross-references in `style-code`, `tdd`, `ralph-plan.agent.md`, and
  `docs/research/skill-design-research.md` to use `grill-with-docs` instead of
  `ubiquitous-language`.
- Updated `AGENTS.md` structure diagram to reflect new and removed skills.

## 1.16.0

### Added

- New `skills/prd-to-tasks/SKILL.md` — merges `prd-to-plan`, `plan-to-epics`, and `epic-to-tasks`
  into a single skill that takes a PRD and produces the full bead tree (epics + tasks) in one
  pass. Epics are the source of truth; no intermediate plan file.
- Recorded terminology decisions in `.agent-cortex/ralph/ubiquitous-language.md`: epic/task/stage
  hierarchy, pipeline definition, and canonical term glossary.

### Removed

- Removed `skills/prd-to-plan/` — superseded by `prd-to-tasks`.
- Removed `skills/plan-to-epics/` — superseded by `prd-to-tasks`.
- Removed `skills/epic-to-tasks/` — superseded by `prd-to-tasks`.

### Changed

- **Renamed `skills/beads/` → `skills/bd-tool/`**: clarifies this is about `bd` CLI mechanics
  (prime, show, claim, close), not bead concepts. Removed classification section
  (AFK/HITL/NEEDS-REFINEMENT) — delegated to `classify-bead` skill.
- **Renamed `skills/run-beads/` → `skills/run-pipeline-stage/`**: clarifies this is a generic
  pipeline stage executor, not TDD-specific. Removed classification section. Pipeline stages
  aligned with canonical `pipeline.json` (`code → verify → review → document`). Internal paths
  updated throughout (playbooks, prompts, scripts).
- **Reconciled pipeline definitions**: `run-pipeline-stage` SKILL.md now references
  `skills/create-task/pipeline.json` as the canonical pipeline source. Stage IDs
  (`stage:code`, `stage:verify`, `stage:review`, `stage:document`) now match what
  `create-chores.ts` creates. Fix loop caps read from `pipeline.json`'s `maxFixRounds`.
- `ralph.agent.md`: updated all `run-beads` references to `run-pipeline-stage`; replaced
  classification reference with `classify-bead` skill; updated dispatch rules to 4-stage
  pipeline; TDD loop cap removed, fix caps aligned to `pipeline.json`.
- `skills/ralph/REFERENCE.md`, `skills/ralph/SKILL.md`: updated path references to
  `run-pipeline-stage`.
- `skills/create-task/templates/*.md`: updated progress logging cross-references from
  `run-beads` to `run-pipeline-stage`.
- `AGENTS.md`: updated directory tree and agent delegation description.
- `.github/workflows/ci.yml`: replaced per-skill install/test/typecheck steps with a single
  workspace setup (`pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm test`).
  Created root `package.json` and `pnpm-workspace.yaml` to unify all `skills/*/scripts`
  directories as a pnpm workspace.
- `agents/ralph-plan.agent.md` step 1: replaced `prd-to-plan` reference with `prd-to-tasks`;
  when input is a PRD, skip to step 7 (agree with user) since the skill handles exploration
  and breakdown internally.
- `agents/ralph-plan.agent.md` step 6: replaced `epic-to-tasks` with `prd-to-tasks` for large
  workstreams.
- Updated `docs/research/skill-design-research.md` — removed stale references to removed
  skills from line-count stats, split candidates, and multi-phase skill list.

## 1.15.0

### Changed

### Changed

- Rewrote `skills/beads/SKILL.md` to the anatomy template: added `When to use`, `When NOT to use`, `Philosophy / rationale`, `Workflow`, `Red Flags`, `Common Rationalizations`, `Cross-skill references`, `Examples`, and `Verification checklist`; removed MCP server references; restructured existing key-commands reference and epics guidance into canonical workflow with phase separation.

### Removed

- Removed `beads` MCP server from `plugin.json` — CLI-based usage is the primary interface.

## 1.14.0

### Removed

- Removed `skills/triage-issue/` — the dedicated bug triage skill. After review, the
  investigation steps are what a competent agent does by default; the few real conventions
  (severity tagging) are now inlined into `ralph-plan.agent.md`.

### Changed

- `agents/ralph-plan.agent.md` step 3: replaced `triage-issue` invocation with inline
  investigation instructions.
- `agents/ralph-plan.agent.md` step 6: added severity tagging (`bd tag <id> severity:<p0|p1|p2|p3>`)
  for bug/regression beads, with a severity-to-priority map.
- Updated `docs/research/skill-design-research.md` — removed `triage-issue` from the list of
  argument-hint candidates.

## 1.13.0

### Removed

- Removed `skills/qa/` — the conversational QA session skill. Was unused; bug filing is better
  done directly via `create-task`.

### Changed

- Rewrote `skills/triage-issue/SKILL.md` to the anatomy template with deepened investigation
  (subsequently removed in 1.14.0).
- Updated `docs/research/skill-design-research.md` — removed `qa` from line-count stats and
  split-candidate list.

## 1.12.0

### Changed

- Rewrote `skills/review-security/SKILL.md` to the anatomy template: added `When to use`, `When NOT to use`, `Philosophy / rationale`, `Workflow`, `Red Flags`, `Common Rationalizations`, `Cross-skill references`, `Examples`, and `Verification checklist`; restructured existing gitleaks commands into canonical workflow with scope-selection table.

## 1.11.0

### Changed

- Rewrote `skills/tdd/SKILL.md` to the anatomy template: added `When to use`, `When NOT to use`, `Philosophy / rationale`, `Red Flags`, `Common Rationalizations`, `Cross-skill references`, `Examples`, `Phase-gate checklists`, and `Verification checklist`; reorganised existing workflow into canonical structure.

## 1.10.0

### Changed

- Rewrote `skills/style-tests/SKILL.md` to the anatomy template: added `When to use`, `When NOT to use`, `Philosophy / rationale`, `Workflow`, `Red Flags`, `Common Rationalizations`, `Cross-skill references`, `Examples`, and `Verification checklist`; restructured existing principles into ordered workflow steps.

## 1.9.0

### Changed

- Rewrote `skills/style-documentation/SKILL.md` to the anatomy template: added `When to use`, `When NOT to use`, `Philosophy / rationale`, `Workflow`, `Red Flags`, `Common Rationalizations`, `Cross-skill references`, `Examples`, and `Verification checklist`; tightened the documentation philosophy into clear decision rules.

### Fixed

- Revised `skills/style-code/SKILL.md` abstraction guidance: Red Flag now says "across multiple callers" and Common Rationalizations clarifies "at least a third real caller" as the threshold for promoting a local helper to a shared module.

## 1.8.0

### Changed

- Rewrote `skills/style-code/SKILL.md` to the anatomy template: added `When to use`, `When NOT to use`, `Philosophy / rationale`, `Workflow`, `Red Flags`, `Common Rationalizations`, `Cross-skill references`, `Examples`, and `Verification checklist`; restructured existing reference sections into ordered workflow steps; added `REFERENCE.md` for extended examples.

## 1.7.0

### Changed

- Rewrote `skills/style-comms/SKILL.md` to the anatomy template: added `When to use`, `When NOT to use`, `Philosophy / rationale`, `Workflow`, `Cross-skill references`, `Examples`, and `Verification checklist` sections; restructured existing reference content into ordered workflow steps; added good/bad example pairs; updated description to the canonical two-sentence format with quoted trigger phrases.

## 1.6.0

### Changed

- Rewrote `skills/write-a-skill/SKILL.md` to the anatomy template: added `When to use`, `When NOT to use`, `Red Flags`, `Cross-skill references`, and `Examples` sections; renamed `Process` → `Workflow` and `Review checklist` → `Verification checklist`; converted body to imperative second-person voice; added quoted trigger phrases to description.

## 1.5.1

### Removed

- Removed `write-a-skill guidance deltas` test block from `skills/run-beads/scripts/generate-progress.test.ts` — it tested markdown file content, not code.

## 1.5.0

### Added

- New `refactor-skill` interactive skill that upgrades existing SKILL.md files to the canonical anatomy template through gap analysis, user interview on optional sections, and one-pass rewrite.

## 1.4.1

### Removed

- Removed `skills/run-beads/scripts/ralph-plan-planning-gate.test.ts` — the test was invalid/bunkum and did not belong in the PR.

## 1.4.0

### Added

- Added a GitHub MCP server entry to `plugin.json` so the plugin can talk to GitHub through a stdio MCP process launched with `pnpm dlx`.
- Documented the integration through the version bump so downstream installs pick up the new server registration.

## 1.3.0

### Changed

- Tightened `agent-cortex:ralph-plan` Step 6 so every feature/task planning gate must stay open until the user explicitly confirms that specific item, and gate descriptions must be cold-start-ready (scope, decisions, open questions/risks, references).
- Tightened `agent-cortex:ralph-plan` Step 7 so plan handoff output includes per-gate status (`✅`/`⏳`) and an explicit warning whenever any planning gates remain open and still block ralph handoff.

### Added

- Added `skills/run-beads/scripts/ralph-plan-planning-gate.test.ts` assertions that lock in the Step 6/7 confirmation, cold-start context, and open-gate warning requirements.

## 1.2.1

### Changed

- Removed tracked `.agent-cortex/working-docs/.gitkeep` so planning scratch space stays out of source control.
- Updated `run-beads` promotion regression tests to verify promoted docs are absent from any local `.agent-cortex/working-docs` paths without requiring that directory to exist in a checkout.

## 1.2.0

### Added

- Promoted `skill-design-research.md` and `skill-improvements-analysis.md` into `docs/research/` and added Inspirations backlinks from every research doc.

### Changed

- Reworked `docs/skills/skill-anatomy.md` to document optional-section facets, enforce `When NOT to use` adjacency, and end with a full annotated template.
- Updated `skills/write-a-skill/SKILL.md` with new line-limit guidance, voice/tone rules, front-matter field coverage, and checklist alignment to anatomy requirements.
- Updated `docs/inspirations.md` to link all promoted research docs.

## 1.1.0

### Added

- Added `docs/skills/skill-anatomy.md` as the canonical anatomy specification, including an annotated template and acceptance checklist.
- Added `docs/research/skill-patterns-research.md` to centralize research-backed rationale for skill structure patterns.

### Changed

- Updated `skills/write-a-skill/SKILL.md` to align with canonical anatomy guidance, explicit description rules, and line-limit/voice expectations.
- Updated `docs/inspirations.md` to include required links to internal research docs under `docs/research/`.

## 1.0.0

### Changed

- Removed the `prd-to-epics` skill to eliminate overlap with the `prd-to-plan` → `plan-to-epics` flow and keep one canonical decomposition path.

## 0.40.1

### Changed

- `run-beads` tests no longer assert markdown output string matches in `generate-progress.test.ts`.

## 0.40.0

### Fixed

- `generate-progress.ts` script path: all `pnpm --prefix … exec tsx generate-progress.ts` references now use the absolute installed-plugin path (`~/.copilot/installed-plugins/_direct/agent-cortex/…`) plus `--workspace "$(pwd)"`. This fixes script execution when ralph runs in a user's project workspace where the relative `skills/run-beads/scripts` path does not exist.
- `generate-progress.ts` workspace path: replaced `--workspace "$(pwd)"` with an explicit variable pattern (`workspace="/absolute/path"`) in all instruction files (`ralph.agent.md`, `skills/ralph/SKILL.md`, `skills/run-beads/SKILL.md`, `skills/ralph/REFERENCE.md`). Also fixed the `> .agent-cortex/ralph/progress.md` output redirect to use the same variable (`> "$workspace/.agent-cortex/ralph/progress.md"`). Prevents agents from simplifying `$(pwd)` to `.`, which caused the wrong `.beads` database to be found when running under `pnpm --prefix`.

### Changed

- `record-idea` skill: idea files are now written to `docs/ideas/` instead of `.agent-cortex/ralph/ideas/` so they are tracked by git.

### Fixed

- `ralph` agent and skill: enforce foreground-only execution — ralph now warns and requests re-run if accidentally invoked as a background task.
- `ralph` agent: HITL Pause now kills any running poll-timer shell before stopping, so the timer can no longer fire and wake ralph up after it has paused. The action required per bead now explicitly instructs `bd close <id>` so it is clear what the human must do to unblock ralph.

### Added

- Agent rule: maintain `CHANGELOG.md` and update it in the same commit as any repository change.
- New `technical-direction` skill for collaborative technical design: challenges assumptions, derives constraints from codebase context, evaluates alternatives (including autonomous web research when needed), and writes decision memos to `docs/technical-direction/`.
- New `agent-cortex:strategy` agent that creates top-level design documents across vision brief (`docs/strategy/`), PRD (`docs/prd/`), and technical direction, with evidence-backed tradeoffs before `ralph-plan`.
- New `hitl-collab` skill to produce HITL handoff docs under `.agent-cortex/working-docs/` and optionally update bead notes when details are missing.

### Added

- New `style-tests` skill

### Changed

- `ralph` agent and skill: when fully blocked on HITL gate beads (feature PR gates or epic PR gates) with no AFK work remaining, ralph now outputs a **Pending Human Action** summary table (bead ID, title, action needed, PR link) and stops — instead of idling the poll timer in a loop.
- `record-idea` skill: replaced validity-check interview questions with why/how/when/priority framing; updated template to match.
- Skills updated to use `.agent-cortex/ralph/`
- Ralph now opens and reports feature PRs immediately at the HITL gate (agent-branch → feature branch) instead of waiting to push.
- Ralph now creates feature worktrees under `.agent-cortex/worktrees/` instead of `.worktrees/`.
- Ralph planning scratchpad notes now live under `.agent-cortex/working-docs/` (no more `.working-docs/`).
- Ralph now bases epic branches (and thus worktrees) on the latest `origin/main` rather than local `main`.
- CI now runs run-beads tests/typechecks and create-task typechecks on pull requests and main.

### Fixed

- CI workflow no longer assumes `pnpm` is preinstalled when setting up Node.

- `ralph` agent (agents/ralph.agent.md) now uses a chore-bead-per-stage model consistent with `skills/ralph/`. Each pipeline stage creates its own chore bead on-demand; `stage:*` tags live on chore beads, not on the parent feature bead. `state.json` inflight entries now track `choreId`+`parentId` instead of a single `beadId`. Loop counts (TDD loops, fix rounds) are derived from `bd children` queries rather than counters in state.

  Both the `run-beads` pipeline (ralph agent) and the `ralph` skill pipeline now create feedback beads on failure; the orchestrator sees them as ordinary ready beads and only needs to enforce loop caps before dispatching. The `fix` prompt templates (`run-beads/prompts/fixing.md` and `create-task/templates/fix.md`) now read required changes from `bd show <id>` rather than from injected REPORT content.

- Ralph now stores incidental orchestrator artifacts under `.agent-cortex/ralph/` (logs, progress snapshots, and state) instead of the repository root.
- Ralph, run-beads, and stage prompt templates now consistently point progress logging to `.agent-cortex/ralph/ralph-<bead-id>.log`.
- Git ignore guidance now standardizes on ignoring `.agent-cortex/` so incidental runtime files stay out of source control.
- Skills that generate non-repo working artifacts now target `.agent-cortex/ralph/` (plans, idea records, and ubiquitous-language glossary) instead of `.working-docs/` or `docs/`.
- `technical-direction` now requires a `References` section when external evidence informs decisions, including web URLs and code line-level references.
