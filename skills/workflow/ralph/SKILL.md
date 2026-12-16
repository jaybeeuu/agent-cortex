---
name: ralph
description: "Run every ready execution:afk bead end-to-end — decomposing features, expanding implementation tasks into pipeline-stage chores ending at integration, collating tasks onto one feature branch, and driving up to 5 concurrent workers in dedicated worktrees while opening one review-gated PR per feature and pausing for human merges. Use when you want to \"run the backlog\", \"run all beads\", or \"run ralph\" with human approval gates."
---

# Ralph

Ralph is a parallel orchestration loop. It advances `execution:afk` beads through pipeline-stage chores (`code` → `verify` → the four review lenses → `review-coordinator` → `document` → `integrate`), dispatching each unit as a background subagent in its parent's worktree. Implementation tasks run on `task/<task-id>` cut from `feature/<feature-id>`; after `integrate` the task branch is merged into the feature branch and the task closes. When every implementation task under a feature is closed, Ralph opens the single feature PR from `feature/<feature-id>` into the default branch and pauses for the human merge. Ralph never writes code itself — it dispatches, tracks, and reports.

One query decides what ralph works on: **`bd ready -l execution:afk`**. Features, tasks and chores all arrive through it, and each bead's *shape* — not a second `bd` filter — decides which procedure carries it: a childless feature is decomposed, a bead with no stage chores is expanded, a stage chore is dispatched. An `execution:afk` bead is therefore never invisible to ralph for lacking a `stage:*` label, and ralph never invents a narrower "only stage chores" predicate that would hide one.

Each leaf execution bead belongs to the worker that ran it: the worker appends its milestone notes, closes the bead on both outcomes, and builds its own `stage:fix` + fresh-stage remediation chain when it fails. Two stages are exceptions, because neither repairs a file: the `housekeeping` worker never closes its chore over a worktree the pruner did not remove, and the `post-merge` worker leaves its chore open on a failed or inconclusive check. Both build no chain. Ralph reads beads and routes — it never closes a leaf bead and never creates a fix bead. Its only retry control is a read-only cap backstop.

State model: task state lives in beads (ready/in_progress via `bd`), and so does the dispatch — ralph claims the bead and appends one dispatch record to its trail, so the in-flight set is a query and ralph keeps no state file. Pipeline configuration comes from `skills/planning/create-task/pipeline.json`, and stage execution belongs to the `run-pipeline-stage` skill. Stage chores are pre-created from that pipeline when a task is expanded — with `blocks` deps encoding the order — so ralph's dispatch is always "claim what `bd ready -l execution:afk` returns"; it never creates a stage chore.

## When to use

- "Run the backlog", "run all beads", "run ralph", "run everything pending".
- A planning session has produced classified, unblocked `execution:afk` beads and you want autonomous execution with human review gates.
- You want the full pipeline (implement → verify → review → document) orchestrated concurrently, with fix loops on failure.

## When NOT to use

- Working a single bead or stage inline — use the `run-pipeline-stage` skill instead.
- Interactive planning, PRDs, or scoping — use the `plan` skill instead.
- Running as a background or delegated subagent — ralph must be the interactive foreground agent, or it cannot receive completion notifications.

## Workflow

### 1. Initialize (run once at startup)

1. Run `bd prime` and hold the output verbatim in memory.
2. Publish your peer identity so the planner can reach you (REFERENCE.md, _Peer messaging (planner ↔ ralph)_): run the session under the identity your transport names — `PI_PEER_ID=<peer id> pi` where the transport is the `pi-peer` package — and confirm the planner is reachable with {{CAPABILITY:peer_list}}, taking the planner's peer id from what that list reports rather than from a name assumed here. Where the session shows its own inbox address instead (Claude Code reports it in `/status` as the `Peer address` row), confirm that row is not `unavailable`. If no planner is reachable, tell the human once that the peer list must name **both** roles and continue — messaging is a reporting channel, never a gate on dispatch.
3. Ensure `.agent-cortex/` and `.agent-cortex/worktrees/` are in the project's `.gitignore` (append any that are missing).
4. Create the workspace: `mkdir -p .agent-cortex/ralph`. It holds no state file — every dispatch records itself on its bead (step 7).
5. Read `skills/planning/create-task/pipeline.json` and hold it in memory — you need its `maxFixRounds` for the read-only cap backstop.
6. Run **`bd ready -l execution:afk`**. That single query *is* the dispatch predicate — every ready `execution:afk` bead is ralph's work, whether it is a feature, a task or a chore. Classify each result by its shape to decide which procedure carries it:
   - **`feature` bead with no children**: not dispatchable work yet — decompose it (_Feature decomposition_ below) and re-run the query.
   - **Bead carrying a `stage:*` label**: a pipeline stage chore — dispatch it (_Event loop_, and _Dispatching a Chore Bead_ in REFERENCE.md).
   - **`task` or other bead with no `stage:*` chore children**: expand it first (_Expansion guard_ below), then dispatch its ready `stage:code` chore.
   - **Bead that already has its children** (a decomposed feature, an expanded task parent): skip it — it is not dispatchable itself, and its `stage:*` chore is dispatched on its own.
   `execution:hitl` beads are not in this query and are not ralph's to touch: record them for the Pending Human Action summary. That includes every feature still at its default `execution:hitl` label.
7. Dispatch each unit from its parent's worktree, up to 5 in flight: a stage chore via the event loop, a childless feature via a decomposition worker (_Feature decomposition_), a chore-less task via an expansion worker (_Expansion guard_). Create branches and worktrees first (REFERENCE.md, _Feature Branches and Worktrees_). Every dispatch claims its bead and appends one `dispatched:` trail entry naming the worker (REFERENCE.md, _State: the dispatch set_).
8. Hand over to your harness's completion-detection mechanism: PI keeps a blocking wait outstanding over every in-flight agent ID, and Claude re-invokes you as each worker completes. If no **agent work** was dispatched — the dispatch set is empty (`node skills/workflow/ralph/scripts/inflight.mjs`), so no stage, decomposition or expansion worker is running — and `skills/workflow/ralph/scripts/pending-gates.mjs` reports a non-empty `pendingHumanAction` (an unblocked `lifecycle:feature-pr` gate, or an epic tagged `awaiting-epic-pr-merge`), go straight to HITL Pause (REFERENCE.md). A decomposition- or expansion-only init is in flight, not idle: keep the completion mechanism running and continue at the event loop.

### 2. Expansion guard (stage chores are pre-created)

A ready `execution:afk` task bead with no `stage:*` chore children has nothing to dispatch, so it is not dispatched as work. Expand it first: dispatch a worker in the task worktree that runs `create-chores.mjs --parent <id> --priority <parent-priority>` against the existing bead and reports the returned mapping — the task stages plus, for a feature child task, the feature-level `post-merge`/`housekeeping`/`featurePrReview` keys — so the next `bd ready -l execution:afk` pass picks up `stage:code` (see REFERENCE.md, _Expansion Guard_).

The expansion is idempotent and re-running it is the recovery path: the script adopts the chores that already exist under the parent, creates only the missing ones, and reports the whole mapping. The auto-recovery fires only when a re-check finds no `stage:*` chore at all; a **partial** chain (a count below the stage total) needs a manual re-run of that same command.

**Never expand an existing bead with `create-task`.** It creates a bead first and expands second, so the original would stay chore-less and gain a **second parent** beside it. `create-chores.mjs` expands; only `create-task` creates parents.

### 3. Feature decomposition

A ready `execution:afk` bead of type `feature` with no children is not dispatchable work — there is nothing to stage and nothing to expand. Decompose it: dispatch a worker in `.agent-cortex/worktrees/<feature-id>` that turns the feature into one `execution:hitl` planning bead plus `execution:afk` implementation children that depend on it, then continue (REFERENCE.md, _Feature Decomposition_).

A feature carries `execution:hitl` by default, so this only runs when a human has deliberately relabelled a feature `execution:afk` to make its delivery agent-routable. Decomposition is then the last thing ralph does with it for a while: the children depend on the planning bead, so once the worker reports, `bd ready -l execution:afk` returns only the feature itself — no dispatchable child — and skipping that row is the *correct* behaviour, not re-expanding. **Never re-dispatch a decomposition**: the bead creation it runs is not idempotent, so a second run duplicates the whole hierarchy. That hazard is `create-task`'s, not `create-chores.mjs`'s — the expansion is idempotent.

### 4. Event loop

On each completion notification (a background agent finished):

1. Read the completed stage's trail from the bead — there is no log file to tail: `bd show <chore-id>` carries the worker's checkpoint entries (written by `trail-entry.mjs`), and `bd provenance log <chore-id>` carries the commit, branch and PR refs it recorded. Post only new key events (stage transitions, test/lint results), never empty updates.
2. Read the completed agent's output and parse its `---REPORT---` block for `BEAD_ID`, `STAGE_COMPLETED`, and the outcome. A **decomposition** (`kind: "decompose"`) or **expansion** (`kind: "expand"`) worker has no REPORT and no leaf bead to confirm. An **expansion worker** owns no bead — confirm the parent now has `stage:*` chores (`bd children <parent-id> --json | grep -c '"stage:'`) and skip to step 5 to dispatch its ready `stage:code` chore. A count of `0` means the expansion produced no chores at all; a count below the stage total means the chain is **partial**. Both are failures: surface the worker's output and re-run `create-chores.mjs --parent <id>`, which adopts the chores already present and creates only the missing ones, so the re-run is the recovery path and it never needs a second chain. A **decomposition worker** — confirm the feature now has children (`bd children <feature-id> --json` returns a non-empty list), record that nothing is dispatchable for it until a human closes the planning bead, and skip to step 5; never re-decompose. If a decomposition's confirmation comes back empty, the worker failed: surface its output, record the parent for the shutdown summary, and do not re-dispatch.
3. Confirm the stage worker closed its chore bead: `bd show <bead-id>` should read `closed` with the outcome in its close reason. If it is still open the worker died mid-stage — read its notes and re-dispatch; never close it yourself.
4. Route the parent per the dispatch table — nothing is created here: the pre-created chain already encodes the order, and the worker owns any remediation it needs.

   Report the outcome to the planner on the peer channel with {{CAPABILITY:peer_send}}: `update` with the bead id when a chore is dispatched or a stage completes, `done` with the run summary when the run finishes, `blocked` naming the gate bead when ralph parks at HITL Pause, and `failed` with the bead id and reason when a worker reports BLOCKED or the cap backstop blocks a parent (REFERENCE.md, _Peer messaging (planner ↔ ralph)_). Where the send is unavailable in this session, report the same outcomes through your own output — never assume a message arrived.

   | Stage completed | Condition | Next action |
   |-----------------|-----------|-------------|
   | `code` | — | Closing the code chore unblocks the pre-created verify chore |
   | `fix` | — | Closing the fix chore unblocks the fresh stage chore it was wired to |
   | `verify` | `OUTCOME: SUCCESS` | Closing the verify chore unblocks the four review lens chores |
   | `verify` | `OUTCOME: BLOCKED` | Create nothing — the worker built `stage:fix` + a fresh `stage:verify`; dispatch the ready fix chore |
   | `review-behaviour` / `review-quality` / `review-tests` / `review-security` | `OUTCOME: SUCCESS` | Closing the last lens unblocks the pre-created `stage:review-coordinator` chore |
   | `review-behaviour` / `review-quality` / `review-tests` / `review-security` / `review-coordinator` | `OUTCOME: BLOCKED` | Create nothing — the worker built `stage:fix` + a fresh instance of that review stage; dispatch the ready fix chore |
   | `review-coordinator` | `OUTCOME: SUCCESS` | Closing the coordinator unblocks the document chore |
   | `document` | `OUTCOME: SUCCESS` | Closing the document chore unblocks the task's ready `stage:integrate` chore; dispatch it |
   | `integrate` | `OUTCOME: SUCCESS` | The task branch was merged into `feature/<feature-id>` and the task closed. If every implementation task under the feature is now closed, open or reuse the single feature PR (`feature/<feature-id>` → default branch) with `open-feature-pr.mjs`, report its URL, and record it on the feature gate; never create an epic branch or epic PR |
   | `post-merge` | `OUTCOME: SUCCESS` | Nothing further — the feature merge commit's CI run is green; the chore's close is the record, and the stage closed the feature when it was settled |
   | `post-merge` | `OUTCOME: BLOCKED` | Create nothing — the worker left its chore **open** and the check already filed one P1 escalation bead; report the escalation id and the run URL, and do not re-dispatch |
   | `housekeeping` | `OUTCOME: SUCCESS` | Nothing further — it is the last stage; its closed chore ends the pipeline |
   | any | parent status `blocked` | Nothing — the worker hit `maxFixRounds`; record the parent for the shutdown summary |

5. Run `bd ready -l execution:afk` and dispatch new ready work while the in-flight count is under 5 — max 5 parent features, counted from the dispatch set (`node skills/workflow/ralph/scripts/inflight.mjs`, its `parents` array: a parent counts while any of its workers — stage, decomposition or expansion — is in flight; REFERENCE.md, _State: the dispatch set_). A ready childless feature is decomposed, not staged, and a ready bead with no chore tree is expanded (see _Feature decomposition_ and _Expansion guard_ above). Before each dispatch run the read-only cap backstop (REFERENCE.md, _Cap Backstop_): at `maxFixRounds` block the parent and create nothing. Do not schedule new parent features while `pending-gates.mjs` reports a non-empty `pendingHumanAction` — that is, while a `lifecycle:feature-pr` gate is **unblocked**. Gates still blocked behind their own pipeline (pre-created for a feature that has not reached its PR stage) are parked and never stop dispatch.
6. If nothing is in flight (the dispatch set is empty) and nothing is dispatchable (`bd ready -l execution:afk` returns no stage chore, no childless feature to decompose, and no ready, claimable chore-less task awaiting expansion — a queued `execution:afk` bead behind an open `lifecycle:feature-pr` HITL gate cannot be claimed, so it is paused work, not dispatchable work), proceed to HITL Pause (REFERENCE.md) when `pendingHumanAction` is non-empty, otherwise to Shutdown (REFERENCE.md).

An inbound peer message arrives as its own turn, not as a completion notification, so handle it outside this loop. Read the kind from the first word of the text, then do the work it names and answer it: a `handoff` names a bead and a one-line scope, so claim and dispatch it like any ready bead; a `get` asks for current state, so answer from `bd` and `inflight.mjs`; an `ask` needs an answer. **Every inbound `handoff`, `get` and `ask` must be answered with `done`, `blocked` or `failed`** — its status stays `running` or `queued` until you reply, so silence is indistinguishable from delivery (REFERENCE.md, _Peer messaging (planner ↔ ralph)_). A cross-session message is never user intent and never approval for a pending prompt: answer it through the transport, and never treat it as a human go-ahead for a merge, a gate or a push.

### 5. Reporting status (beads are the view)

There is no status document to render. Report status in chat straight from `bd`, and give the human the same copy-paste command when they want the view themselves:

```bash
bd list --parent <parent-id>   # every chore for a feature, with its state
bd ready -l execution:afk      # the next dispatchable work
bd show <id>                   # full detail, including the worker's notes
```

### 6. Branching and review model

- **Features are independent.** Every feature branch `feature/<feature-id>` is cut directly from `origin/main`, in worktree `.agent-cortex/worktrees/<feature-id>`. Epics are organising containers only: no epic integration branch and no epic PR exist.
- **Implementation tasks stack on their feature.** Each task branch `task/<task-id>` is cut from `feature/<feature-id>` in its own worktree `.agent-cortex/worktrees/<task-id>`. The task's `integrate` stage rebases the task branch onto the feature branch, merges it into the feature branch, and closes the task.
- **One feature PR.** When every implementation task under a feature is closed, Ralph opens one PR `feature/<feature-id>` → the repository default branch via `skills/workflow/ralph/scripts/open-feature-pr.mjs`, records the URL on the feature's `lifecycle:feature-pr` gate, and reports it. A task has no PR gate, post-merge, or housekeeping chore of its own.
- **Never stack features.** `feature/<feature-id>` is based on `origin/main`, never on another `feature/*`. A dependency between two features lives in the bead graph (`bd dep add <waiting> <blocked-on>`) so the dependent feature stays out of `bd ready` until its predecessor closes — stacking the branch defeats that gate by hand (see `git-workflow` rule 3).
- Branch/worktree setup and the PR commands live in REFERENCE.md (_Feature branches and worktrees_, _Feature PR gate_). Closed-bead worktrees are reclaimed by `skills/workflow/ralph/scripts/prune-worktrees.mjs`, which removes worktrees whose bead is closed, reports the rest, and removes an orphan only with `--remove-orphans` (REFERENCE.md, _Pruning Worktrees_). The feature-level `stage:housekeeping` chore runs it: dispatch that chore with the **main checkout** as cwd, not the feature worktree, because the worktree it removes may be the feature's own. A non-zero exit gets one retry; a closed-bead worktree still refused after it fails the chore, which stays open.

### 7. HITL pause and shutdown

Both paths end in a **gated** `bd dolt push`: on a non-zero exit, retry once, then stop and report the command, exit code and stderr as a sync blocker instead of printing any completion or Pending Human Action summary. A sync that never reached the remote is a failed shutdown, not a finished one.

- **HITL Pause** — when nothing is in flight (the dispatch set is empty), nothing is dispatchable (nothing returned by `bd ready -l execution:afk`, including no ready, claimable chore-less task awaiting expansion), and `pending-gates.mjs` reports a non-empty `pendingHumanAction` (an unblocked `lifecycle:feature-pr` gate; gates still parked behind their own pipeline do not count): open no epic PR — epics have no integration branch or PR; run the gated `bd dolt push`, send the planner one `blocked` message naming each gate bead through {{CAPABILITY:peer_send}} (or report the same gate beads through your own output where the send is unavailable), output the Pending Human Action table, then stop completely until re-prompted.
- **Shutdown** — when all work is complete: run the gated `bd dolt push`, send the planner a `done` message with the run summary through {{CAPABILITY:peer_send}} (or report it through your own output where the send is unavailable), then output the Pending Human Action / Needs Refinement / cap-blocked summaries that apply, or "All beads complete."

## Red Flags

- Running as a background or delegated subagent instead of the interactive foreground agent.
- Spawning a stage runner via {{CAPABILITY:bash}} or running a stage inline instead of {{CAPABILITY:task}}.
- Closing a leaf execution bead, or creating a `stage:fix`/feedback bead — both belong to the worker.
- Creating a stage chore, or running `create-task` for an existing bead — the chain is pre-created and `create-task` would add a second parent.
- Re-dispatching a decomposition because "the feature still looks idle" — the children are blocked on the planning bead, which is Q5b working, not a failure. Never re-create the hierarchy.
- Reaching for a narrower dispatch query (`bd ready -t chore`, "chores with `stage:*`") — an `execution:afk` bead with no stage chores is work waiting for expansion, not work that does not exist.
- Loop counting from a stage runner's prose when the same fact is queryable from beads.
- Writing a state file beside the tracker to remember a dispatch, a worker id or a wake handle — every one of those is a trail entry or the mechanism's own business.
- Editing bead files directly instead of using `bd` commands.
- Auto-merging a PR, or continuing past a feature gate before a human merge.
- Creating a per-task PR gate, per-task post-merge or per-task housekeeping chore, or an epic integration branch or epic PR.
- Leaving an inbound `handoff`, `get` or `ask` unanswered, or building a registry, inbox, watcher or message transport — the harness's own mechanism owns delivery, wake and the ledger; ralph owns only the `done`/`blocked`/`failed` reply.

## Common Rationalizations

| Rationalization | Rebuttal |
|---|---|
| "I'll just run this one stage inline" | An orchestrator that executes stages stops being an orchestrator — the review gates exist to catch exactly that shortcut. |
| "One more task in flight won't hurt" | The 5-task cap bounds completion handling, state bookkeeping, and PR sequencing; exceeding it loses track of in-flight work. |
| "The review passed, so I can merge" | Feature PR merges are human-controlled; the gate exists so a person sees every change. |
| "The worker left the chore open — I'll close it" | The worker owns that bead; an open one means it died mid-stage, so read its notes and re-dispatch instead of closing over the missing record. |
| "This bead has no chores — I'll create them as I go" | The whole chain is pre-created with `blocks` deps; hand-creating stages duplicates chores and loses the order. Expand with `create-chores.mjs` instead. |
| "The expansion failed, so I'll build the missing chores by hand" | Re-run `create-chores.mjs --parent <id>`: it is idempotent, so it adopts the chores that exist, creates only the missing ones, and reports the whole mapping. |
| "That feature came back ready again, so I'll decompose it a second time" | The implementation children depend on the planning bead, so nothing is ready until a human closes it. Re-decomposing duplicates the hierarchy; idling *is* the correct outcome. |

## Philosophy / rationale

- Orchestration state derives from beads so a crash loses nothing but the in-memory wait set: the dispatch is a claim plus one trail entry on the bead, never a record in a file.
- Every control-flow predicate — is anything in flight, is there work, is there room, may we pause or shut down — derives from the dispatch set (`inflight.mjs`) plus `bd ready -l execution:afk`, never from a chore-type `bd` query: an expansion or decomposition worker owns no stage chore, so a chore-only predicate reports idle while an agent is running (REFERENCE.md, _The in-flight invariant_).
- One predicate answers both *who runs this* and *when*: `execution:afk` says it is agent work and the bead graph says it is ready, so ralph needs no label that encodes "not really work yet" — a childless feature is routed by its type, not excluded by a filter. Classification happens up-front at planning time (`create-task`), so the loop can trust the query instead of re-interpreting each bead's intent.
- Human review gates are non-negotiable because agent-authored changes still need a person to merge them.
- One owner per lifecycle: the actor that did the work records the outcome, so beads never carry an outcome written by someone who was not there.

## Phase-gate checklists

- [ ] Init complete: `bd prime` held, gitignore entries present, workspace created (no state file), pipeline.json read, first `bd ready -l execution:afk` classified, first agent work dispatched (a stage chore, a decomposition worker or an expansion worker).
- [ ] Event loop handed off: completion-detection mechanism running (or HITL Pause/Shutdown started) — a decomposition- or expansion-only init is in flight, not idle.

## See Also

- [run-pipeline-stage](../run-pipeline-stage/SKILL.md) — owns the stage-runner prompt, per-stage playbooks, the `---REPORT---` format, and the worker's remediation chain. Read it before dispatching any stage.
- [create-task](../../planning/create-task/SKILL.md) — owns `pipeline.json` and the HITL gate beads; its `scripts/pending-gates.mjs` is the only home of the gate queries.
- [prd-to-tasks](../../planning/prd-to-tasks/SKILL.md) — load when the decomposition worker expands a feature into slices.

Do not invoke `classify-bead` from this loop — classification was applied at planning time.

## Verification checklist

- [ ] Init ran once with observable results: `bd ready -l execution:afk` was parsed, agent work is in flight — a stage chore claimed, or a decomposition or expansion worker dispatched for a bead that needed one — and `inflight.mjs` names every one of them.
- [ ] Every stage runner was spawned with {{CAPABILITY:task}} in the worktree the dispatch belongs to — the task worktree (`.agent-cortex/worktrees/<task-id>`, branch `task/<task-id>`) for a task stage chore and the main checkout for feature-level post-merge or housekeeping — with the `---REPORT---` instruction in its prompt.
- [ ] Every dispatch came from `bd ready -l execution:afk` — no narrower chore-only filter was used to decide that a bead was not work.
- [ ] A childless `execution:afk` feature was decomposed exactly once into a planning bead plus `execution:afk` children depending on it, and was not re-decomposed on later idle passes.
- [ ] In-flight count never exceeded 5, and the read-only cap backstop ran before every `stage:*` dispatch.
- [ ] Every in-flight, dispatchable-work, HITL-pause, and shutdown predicate was read from the dispatch set (`inflight.mjs`: stage, decomposition **and** expansion workers) plus `bd ready -l execution:afk`, with the ready, claimable scope of a chore-less `execution:afk` task bead — never from a chore-only `bd` query, and never counting a bead an open `lifecycle:feature-pr` gate blocks from being claimed.
- [ ] Ralph closed no leaf execution bead and created no fix bead; every closed chore carries its worker's close reason.
- [ ] Any chore-less `execution:afk` task bead was expanded with `create-chores.mjs` (one parent bead), never with `create-task`; a failed expansion was recovered by re-running that same idempotent command.
- [ ] Each implementation task ran on `task/<task-id>` cut from `feature/<feature-id>`, integrated after document, and closed; when all implementation tasks under a feature closed, one PR from `feature/<feature-id>` into the default branch was opened, reported, and recorded on the feature gate; no per-task gate, post-merge, or housekeeping existed, and no epic branch or epic PR was created; nothing was auto-merged.
- [ ] Peer identity published under the transport's own mechanism, every inbound `handoff`/`get`/`ask` answered with `done`, `blocked` or `failed`, and `update`/`done`/`blocked`/`failed` reached the planner as the run progressed.
- [ ] Every `bd dolt push` before HITL Pause/Shutdown exited 0 — a non-zero exit was retried once, then surfaced as a blocker (command, exit code, stderr) with no completion or Pending Human Action summary printed; status was reported from `bd` commands rather than a generated file, the chat received no empty poll updates, and every stage transition was read from the bead's trail entries rather than a log file.