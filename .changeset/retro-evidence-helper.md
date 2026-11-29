---
"@jaybeeuu/agent-cortex": minor
---

Adds the deterministic half of a retro: `skills/review/retro/scripts/evidence.mjs` takes a feature id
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
