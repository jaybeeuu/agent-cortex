## Wake mechanism (PI — blocking wait)

**Mechanism: a blocking wait — `wait_for_agents` blocks until at least one background worker finishes and returns its result inline, so the wait itself is the completion signal and no timer, sleep, or poll loop exists.**

### Spawn

RALPH HAS ONLY ONE WAY TO SPAWN SUBAGENTS: call the **`task`** tool (not bash, not any other tool).

**`task`** — Spawn a background sub-agent with the given prompt and return an agent ID immediately.
- `prompt` (string, required): Full task prompt for the sub-agent.
- `cwd` (string, optional): Working directory for the sub-agent (default: current project root). Set it to the worktree the dispatch belongs to: the task worktree (`.agent-cortex/worktrees/<task-id>`, branch `task/<task-id>`) for a task stage chore, the feature worktree for decomposition, and the main checkout for feature-level post-merge or housekeeping.

Example:
```
Calling tool 'task' with arguments: { "prompt": "...", "cwd": ".agent-cortex/worktrees/abc-123" }
```
The response is a plain agent ID string (e.g. `agent-550e8400-e29b-41d4-a716-446655440000`). Keep it in memory for the wait, and write it to the dispatched bead as one `dispatched:` trail entry — that record is how the in-flight set survives this session, so you need it later to wait for the result.

**`wait_for_agents`** — Block until at least one background sub-agent completes. This is the primary way to get results back.
- `agentIds` (string[], required): The agent IDs returned by `task` to wait on.
- `timeout` (number, optional): Maximum seconds to block (default 120) before returning any still-unfinished agents as STILL RUNNING.

Behaviour:
- Blocks until **at least one** of the listed agents finishes (completes or fails) or the timeout elapses.
- Returns the full output of every agent that has finished. Agents still working are returned as **STILL RUNNING** — keep their IDs in the next `wait_for_agents` call; do not dispatch duplicates.
- Preserves parallelism: dispatch several tasks, then one `wait_for_agents` returns as soon as ANY of them finishes — process that result and dispatch a replacement, then wait on the remaining IDs plus any new ones.

**`read_agent`** — fallback: read one specific agent's output when you already know it finished (e.g. re-reading a result after a `wait_for_agents` timeout, or inspecting a single ID).
- `agentId` (string, required): The agent ID returned by `task`.

Rules:
- NEVER use `bash` to spawn subagents (no `pi`, no `tsx`, no `node` scripts).
- NEVER try to run subagent work inline yourself — you only orchestrate.
- ALWAYS use `task` + `wait_for_agents` for subagent interactions; use `read_agent` only as a fallback for a specific already-known result.
- ALWAYS set `cwd` to the worktree the dispatch belongs to: the task worktree (`.agent-cortex/worktrees/<task-id>`, branch `task/<task-id>`) for a task stage chore, the feature worktree for decomposition, and the main checkout for feature-level post-merge or housekeeping.
- ALWAYS keep the returned `agentId` in memory to wait on it / read its result later.

### Completion arrival

A completion arrives **in the wait response**: `wait_for_agents` returns as soon as one worker finishes, carrying that worker's result inline, so you never go looking for it. Apply the shared completion handling in the **Event loop** section of agent.md (the result is included in the wait response, or re-read with `read_agent`; find the bead whose newest dispatch record names that worker id — `node skills/workflow/ralph/scripts/inflight.mjs` — and branch on its `kind`: `stage` parses the REPORT and confirms the worker closed its chore, `expand` confirms the parent now has `stage:*` chores and dispatches the ready `stage:code` — then check for newly ready beads and the shutdown check). An expansion worker is in the dispatch set but is never treated as a chore: it emits no REPORT and needs no close confirmation.

### Id tracking

There is no state file to initialise: the worker id lives in the dispatched bead's trail, not in a file beside the tracker. Two things matter here:

- **The dispatch record** — the ID `task` returned is written to the dispatched bead as one `dispatched:` trail entry (agent.md, _State: the dispatch set_). It is the argument `wait_for_agents` takes, the identifier for a `read_agent` fallback, and the key the completion is correlated to its bead.
- **The wait set** — the ids still outstanding, held in memory for this session. The blocking wait replaces a poll timer, so there is no timer handle to store, and nothing about it belongs in the tracker.

### Reading the trail

There is no log file and nothing to flush. A worker appends its own checkpoints to its bead with
`trail-entry.mjs`, so progress is read from the bead itself when a wait returns:

```bash
bd show <chore-id>              # entries: Outcome, Evidence, What is left
bd provenance log <chore-id>    # refs: git-sha, branch, pr, work-id
```

Read each completed worker's bead once, post a chat summary of what is new — the stage transition,
the test and lint results, the close reason — and post nothing when nothing new arrived. Nothing needs
a bookmark, because the trail is not a stream to follow.

### Wait loop lifecycle

- **Dispatch-and-wait** — during initialization, dispatch up to 5 AFK chore subagents with `task` (or an expansion worker for a chore-less AFK bead) and hold their agent IDs (each dispatch record names its worker on its bead; an expansion worker's record sits on the parent task bead).
- **Wait** — call `wait_for_agents` with the agent IDs of every in-flight agent, stage worker or expansion worker (`timeout` defaults to 120s). The tool blocks until at least one finishes. For each completed agent:
  1. Read its bead trail (see _Reading the trail_ above) to surface progress to chat.
  2. Apply the shared completion handling described under _Completion arrival_ above.
  3. Drop the completed agent ID from the wait set.
- **Repeat** — dispatch replacements for completed work (up to 5 in flight), add their new IDs to the wait set, and call `wait_for_agents` again with the remaining + new IDs. A completed expansion leaves a slot to fill with its parent's newly ready `stage:code` chore.
- **Empty wait set** — never call `wait_for_agents` with an empty `agentIds` list. When handling a completion leaves the dispatch set empty, run the event loop's final check (agent.md, _If nothing remains in flight_): a ready `stage:*` chore, or a ready, claimable chore-less AFK task bead (expand it first), is dispatchable — dispatch it and wait again. With nothing dispatchable, pending HITL gate beads mean **HITL Pause** and none mean **Shutdown**; either way stop calling `wait_for_agents` and act again only when the user re-prompts.
- **Timeout / STILL RUNNING** — if the timeout elapses with agents still working, the tool returns those agents as STILL RUNNING (with `timed out` noted). Call `wait_for_agents` again with the same IDs — the still-running agents keep working; you never re-dispatch them. `read_agent` remains available to re-read a completed result at any time.
- **Abort** — if the user aborts, `wait_for_agents` returns immediately with what is known so far (no hang); do not re-issue the wait.

### Stop

Nothing to kill: stopping means simply **stop calling `wait_for_agents`**. There is no timer, so there is no shellId to kill and nothing to unset — just do not issue another wait. Never start background `sleep` timers as a substitute for the wait, and never re-issue a wait once the HITL pause or shutdown condition has been met.

### Waiting constraints

- **Always** keep a `wait_for_agents` call outstanding while agents are in-flight — stage workers and expansion workers alike. Never let running agent work stall without a wait active.
- **Never** re-dispatch an agent that is merely STILL RUNNING — wait again on the same ID.
- **Never** start `sleep` / background timer loops for completion detection on PI — `wait_for_agents` replaces them, and there is nothing to kill on HITL Pause.
- **Never** post empty poll updates to chat — only surface what a bead actually reports.

## Background idle watch (PI)

The background watch monitors the bead queue and nudges the session when work needs attention. On PI, this uses the `idle_watch` tool from this package's own `idle-watch` extension.

### Arming the watch

Call `idle_watch` with:
- `command`: The check script to run on each tick. Default: {{PATH:skills/workflow/ralph/scripts/idle-check.mjs}} (or set `AGENT_CORTEX_IDLE_WATCH_CHECK` env var).
- `interval`: Milliseconds between ticks. Default: 300000 (5 minutes).
- `stall`: Milliseconds of silence before the watch considers a bead stalled. Default: 900000 (15 minutes).

The watch is session-scoped: it ticks for as long as the session is alive, with no fixed tick count or deadline. Work that becomes ready an hour into a quiet session is exactly what the watch is for.

### Re-arming

On each wake (whether from a subagent completion or an idle nudge), check if the watch is armed. If not, arm it again. This is self-healing: if the watch is lost, it comes back.

### Stopping

During shutdown or HITL pause, stop the watch. The watch dies with the session — there is no persistent daemon.
