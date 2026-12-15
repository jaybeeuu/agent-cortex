# Guppi is the single interaction point, with a tokenised implementer

## Context

Guppi's prompt described it as sitting above planning, with ralph fixed as the execution side. That
baked two assumptions into the persona: that the human interacts with guppi only for design work,
and that ralph is always the implementer. Both are deployment choices, not a property of the
workflow.

The prompt also carried workflow detail that belongs in skills: individual skill rules and
handoff mechanics repeated what the skills already said.

## Decision

Guppi is the single point of human interaction for all work. Its persona holds identity, never
implementing `execution:afk` work, session start, context lifecycle and interrupts. It delegates
every job to a skill family and to subagents. Design is one family of skills; task and HITL
organisation is a second.

| Family | Skills |
| --- | --- |
| Design | `plan`, `record-idea`, `plan-feature`, `plan-implementation`, `break-down-tasks` |
| Task and HITL organisation | `strategise`, `prioritise`, `hitl-queue`, `create-task` |
| Always loaded | `work-with-the-human` |
| Shared | `grill-with-docs`, documentation skills |

The execution side is a resolved capability, `{{CAPABILITY:implementer}}`, bound at install time and
defaulting to `ralph`. Guppi and every design skill name the implementer only through the token.
The handoff protocol is an implementer profile selected by the same binding, so a deployment can
bind a factory such as `gc` without editing the design skills. The prose describes only what every
implementer does and never a call shape.

## Rejected alternatives

- **Keep guppi as a planning agent and ralph as its fixed consumer.** It makes every future
  interaction kind a new agent, and a factory implementer would require rewriting the skills.
- **Tokenise only the implementer's name.** A name does not make a handoff work. The protocol
  differs between a peer message and a factory queue, so the profile ships with the binding.
- **Put family and skill rules in the guppi prompt.** The prompt grows with every skill and drifts
  from the skill text. A reference lists families; skills own their rules.

## Consequences

- A new kind of work becomes a skill family, not a new agent.
- `agents/guppi` points at a family reference; the agent's prompt stays about who guppi is and what
  it never does.
- Install configuration carries an implementer binding; the default is `ralph`.
- Handoff text avoids naming ralph; tests must stage both installs and check the token resolves.
