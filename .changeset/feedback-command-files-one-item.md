---
"@jaybeeuu/agent-cortex": minor
---

`ctx feedback "<message>"` files one finding as a local markdown item and prints the path it
wrote. The destination resolves from `AGENT_CORTEX_FEEDBACK_DEST`, then
`~/.agent-cortex/feedback.json`, then the default `~/.agent-cortex/feedback/`, and a `--dir`
override applies to one run. A second filing with the same area and title appends one dated evidence
line instead of creating a second file. Nothing is published: an `issues:` destination is refused,
and no code path reaches the network.
