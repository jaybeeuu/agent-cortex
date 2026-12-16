---
"@jaybeeuu/agent-cortex": minor
---

The execution side is now a `{{CAPABILITY:implementer}}` capability binding, defaulting to `ralph`
on both harnesses. `agent-cortex install <harness> --implementer <profile>` binds another listed
profile, records it in the staged `token-map.json`, and refuses an unknown implementer profile.
Guppi and the design skills name the implementer only through the token, with no ralph-specific
handoff call shape in the prose.
