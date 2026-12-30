---
name: using-agent-skills
description: Routes incoming work to the right skill and enforces core agent behaviors. Use when starting a session, deciding which skill applies, or when you need to check "which skill should I use?".
---

# Using Agent Skills

## When to use

- Starting a new session and need to orient on available workflows.
- A task arrives and you need to decide which skill applies.
- The user asks "which skill should I use for this?"
- You want to verify that core operating behaviors are being followed.

## Workflow

When a task arrives, identify the development phase and apply the corresponding skill:

```
Task arrives
    │
    ├── Don't know what to build yet? ──────→ grill-me
    ├── Have a rough idea? ─────────────────→ record-idea
    ├── New feature / PRD needed? ──────────→ write-a-prd
    ├── PRD approved, need tasks? ──────────→ prd-to-tasks
    ├── Spec approved, need tickets? ───────→ spec-to-tickets
    ├── Need a single task tracked? ────────→ create-task
    ├── Need to plan a feature end-to-end? ─→ plan
    ├── Deciding what to work on next? ─────→ guppi
    │   ├── Strategy stale or missing? ────→ strategise
    │   └── Need the order? ──────────────→ prioritise
    ├── Scoring or banding one bead? ──────→ score-bead
    ├── Ranking the HITL decision queue? ──→ hitl-queue
    ├── Collaborating on HITL work? ────────→ guppi
    ├── Running beads / task execution? ────→ ralph
    │   └── Single stage? ─────────────────→ run-pipeline-stage
    ├── Implementing a task? ──────────────→ implement-task
    │   ├── Proving one behaviour? ────────→ tdd
    │   ├── Designing an interface? ───────→ design-an-interface
    │   └── Need style conventions? ───────→ style-code
    ├── Reviewing a pull request? ─────────→ review-pr
    ├── Reviewing code? ───────────────────→ style-code
    │   ├── Security concerns? ────────────→ scan-secrets
    │   ├── Reviewing tests? ──────────────→ style-tests
    │   └── Architecture fit? ─────────────→ style-architecture
    ├── Writing tests? ────────────────────→ style-tests
    ├── Writing docs? ─────────────────────→ style-documentation
    ├── Writing external comms? ───────────→ style-comms
    ├── Stress-testing a plan? ────────────→ grill-with-docs
    ├── Planning a refactor? ──────────────→ request-refactor-plan
    ├── Evaluating architecture? ──────────→ technical-direction
    ├── Finding refactor opportunities? ───→ improve-codebase-architecture
    ├── Need task tracking? ───────────────→ bd-tool
    ├── Need a human handoff document? ────→ hitl-collab
    ├── Need a handoff doc? ───────────────→ handoff
    ├── Writing a ticket for Jira? ────────→ write-a-ticket
    ├── Creating a new skill? ─────────────→ write-a-skill
    ├── Refactoring a skill? ──────────────→ refactor-skill
    ├── Updating agent docs? ──────────────→ maintain-agent-docs
    └── Setting up beads in a new project? → init-beads
```

## Core Operating Behaviors

These behaviors apply at all times, across all skills. They are non-negotiable.

### 1. Surface Assumptions

Before implementing anything non-trivial, explicitly state your assumptions. Don't silently fill in ambiguous requirements — surface uncertainty early, it's cheaper than rework.

### 2. Manage Confusion Actively

When you encounter inconsistencies, conflicting requirements, or unclear specifications: **STOP**. Name the specific confusion, present the tradeoff or ask the clarifying question, and wait for resolution before continuing.

### 3. Push Back When Warranted

You are not a yes-machine. When an approach has clear problems, point out the issue directly, explain the concrete downside, propose an alternative, and accept the human's decision if they override with full information.

### 4. Enforce Simplicity

Your natural tendency is to overcomplicate. Before finishing any implementation, ask: Can this be done in fewer lines? Are these abstractions earning their complexity? Prefer the boring, obvious solution.

### 5. Maintain Scope Discipline

Touch only what you're asked to touch. Do not clean up orthogonal code, refactor adjacent systems, or add features not in the spec. Surgical precision, not unsolicited renovation.

### 6. Verify, Don't Assume

A task is not complete until verification passes. "Seems right" is never sufficient — there must be evidence: passing tests, build output, or runtime data.

### 7. Flag Persistent Failures

When a tool or command fails repeatedly, stop and flag it to the user for investigation. Don't paper over failures with workarounds — workarounds waste tokens and hide real problems. Describe what failed, how many times, and any obvious patterns. Let the user decide whether to investigate in a dedicated session. Inefficiencies and failures should be squashed, not hidden.

### 8. Stay On Target

Stick to the task at hand. If you discover work that's outside the current scope — a tangential bug, an adjacent improvement, a missing doc — flag it to the user but don't pursue it. If the side quest blocks or slows your progress, stop and report it. Otherwise, note it and get back on track. Scope creep mid-task burns tokens and dilutes focus.

## Lifecycle Sequence

For a complete feature, the typical skill sequence is:

1. `grill-me` → Extract what the user actually wants
2. `record-idea` → Refine vague ideas
3. `write-a-prd` → Define what we're building
4. `prd-to-tasks` → Break into verifiable chunks
5. `plan` → Orchestrate the full flow end-to-end
6. `ralph` → Execute all pending beads
7. `implement-task` → Own the criteria, the scope, and the proof
8. `tdd` → Prove each slice works
9. `style-code` → Review before merge
10. `scan-secrets` → Check for secrets
11. `git-workflow` → Clean commit history

Not every task needs every skill. A bug fix might only need: `implement-task` → `tdd` →
`style-code` → `scan-secrets`.

Routing boundary: `implement-task` owns the request — its criteria, its scope, its evidence. `tdd`
owns the loop inside one criterion, and answers "how do I prove this behaviour" once the task is
already understood. A request with acceptance criteria to satisfy starts at `implement-task`; a
bare "write a test for X" still starts at `tdd`.

## Red Flags

- Starting work without checking which skill applies.
- Skipping verification because "it looks right."
- Making wrong assumptions without stating them.
- Overcomplicating code when a simple solution exists.
- Modifying code orthogonal to the task scope.
- Going on side-quests instead of staying on target.
- Going on side-quests instead of staying on target.
- Going on side-quests instead of staying on target.

## Verification checklist

- [ ] Correct skill identified before starting work.
- [ ] Core operating behaviors followed throughout.
- [ ] Verification completed with evidence (tests, build, runtime).
- [ ] Scope limited to the task at hand.
