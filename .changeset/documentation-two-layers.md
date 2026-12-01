---
"@jaybeeuu/agent-cortex": minor
---

Documentation now has a stated two-layer model, and the document stage applies both layers.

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
