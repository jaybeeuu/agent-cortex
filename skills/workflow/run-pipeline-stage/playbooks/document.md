# Stage Playbook: documenting

## Stage Instructions

1. Documentation has two layers, and this stage applies both. Route the stage through these skills:
   - `style-documentation` — what to document, and whether to document it at all. Invoke it first.
   - `style-comms` — the prose of the human layer: tone, structure, and concision.
   - `writing-for-agents` — any document an agent reads, `AGENTS.md` and skills above all.
   - `maintain-agent-docs` — run it when the change touched `AGENTS.md` or `docs/`; drift there is the
     failure this stage exists to catch.
2. Update docs only when changes introduce:
   - a key decision,
   - macro-level behaviour change,
   - a lasting constraint/trade-off.
3. Prefer updating existing docs; create new docs only when no suitable home exists.
4. Change nothing when no decision or macro behaviour changed: doing nothing is a correct outcome.
5. Do not modify source code in this stage.

## Stage Outcome

- Commit and push the docs on the task branch before reporting (see the stage-runner prompt,
  _Deliver before reporting_). Do not open a pull request: the task's integrate stage merges the
  task branch into the feature branch, and ralph opens one feature PR when every implementation
  task under the feature is closed.
- Set `OUTCOME: SUCCESS` when docs are updated as needed (or none needed).
- Set `OUTCOME: BLOCKED` if unable to update or content guidance is unclear.
- If blocked, list issues under `BLOCKING_ISSUES`.
- `FILES_CHANGED` lists docs touched, or `none` if no doc change is needed.

## Remediation and close

- You own this leaf bead: record the trail entry through `scripts/trail-entry.mjs`, then
  `bd close <id> --reason=...` on both outcomes (see `prompts/stage-runner.md`, _Trail entries_).
- `OUTCOME: SUCCESS` — create nothing; closing this chore unblocks the task's `stage:integrate`
  chore.
- `OUTCOME: BLOCKED` — count the parent's existing `stage:fix` children against
  `maxFixRounds` in `skills/planning/create-task/pipeline.json`. Under cap, create a
  `stage:fix` chore **plus a fresh `stage:document` chore** blocked on it
  (`bd dep add <fresh> <fix> --type blocks`) so documentation is retried after the fix, and
  re-block the task's `stage:integrate` chore behind the fresh document
  (`bd dep add <integrate> <fresh> --type blocks`) because the closed document chore no longer
  gates it. Re-block any later stage of the task chain the same way, in `pipeline.json` order.
  At cap, block the parent and create nothing.
- Report `COMMIT`, `PUSHED`, and `PR: none`.
