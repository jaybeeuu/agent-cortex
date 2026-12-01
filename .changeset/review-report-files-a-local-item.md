---
"@jaybeeuu/agent-cortex": major
---

`review-report --file` now writes one local feedback item through `scripts/lib/feedback.mjs` — the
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
