---
"@jaybeeuu/agent-cortex": minor
---

Report what a feature cost in the retro evidence helper. `skills/review/retro/scripts/evidence.mjs`
now prints `schemaVersion: 2` with a `cost` object per session and per stage — billed tokens,
peak context, dollars, and wall-clock start, end and duration — and a `totals` object for the whole
feature. Billed tokens sum `input`, `output`, `cacheRead`, `cacheWrite` and `reasoning`; peak
context is the highest `totalTokens` in the window, never a sum. A measure the transcripts do not
carry is `null` and a `reason` names it. One session belongs to one stage chore, so a file that
resolves to more than one is reported as a `violations` entry and costed to no stage.
