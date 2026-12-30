# agent-cortex

Personal agents, skills, extensions and hooks shipped to pi and Claude Code.

## Language

**guppi**:
The single point of human interaction. It owns collaboration with the human, priority and routing
of work, loads skill families for each job, and delegates research and implementation to
subagents or the configured implementer. It never implements `execution:afk` work.
_Avoid_: planner agent, HITL agent (as separate agents), task runner

**feature pull request gate**:
The single `lifecycle:feature-pr` bead owned by a feature. It unblocks when every implementation
task under the feature is closed, and one pull request from the feature branch to the default
branch is reviewed and merged through it.
_Avoid_: task PR gate, feature PR per task

**integrate stage**:
The final stage of an implementation task chain: the task branch is rebased onto the feature
branch and merged into it. The task closes when integration succeeds; no pull request is opened
per task.
_Avoid_: merge stage per task, feature merge gate

**implementer**:
The execution system that receives approved work from guppi, named through
`{{CAPABILITY:implementer}}` and bound at install time. Ralph is the default binding; a factory
such as `gc` is another.
_Avoid_: ralph (as a hardcoded word), execution agent

**skill family**:
A named group of skills that guppi loads for one kind of work: design (`plan`, `record-idea`,
`plan-feature`, `plan-implementation`, `break-down-tasks`) or task/HITL organisation
(`strategise`, `prioritise`, `hitl-queue`, `create-task`). The guppi prompt points at families,
never at individual skill rules.
_Avoid_: agent role, mode

**record-idea**:
The stage skill that captures an early idea and its problem, and checks its validity before it
enters shaping.
_Avoid_: flesh out idea, idea interview

**plan-feature**:
The stage skill that turns an idea into product requirements and acceptance criteria: what the
feature does, the journeys through it, and what done means.
_Avoid_: write a PRD, shape spec

**plan-implementation**:
The stage skill that turns accepted requirements into the technical solution: modules, interfaces,
decisions and the documents that describe them. It is skipped when the solution is obvious.
_Avoid_: design doc, technical planning agent

**break-down-tasks**:
The stage skill that splits the approved plan into vertical slices and the implementation tree
that traces back to the acceptance criteria.
_Avoid_: prd to tasks, decompose

**acceptance criterion (AC)**:
A verifiable statement of what done means for one requirement, agreed before implementation starts
and frozen as part of the contract.
_Avoid_: success criterion, definition of done

**verbatim contract**:
The approved acceptance criteria and design documents. Implementation reads them as fixed input;
a gap or conflict becomes an escalation, and a change requires re-approval.
_Avoid_: living spec, draft plan

**bead**:
An ephemeral in-flight work record in the tracker. It carries work state and hardens toward
implementation, but it is not documentation and may be lost without losing the committed record.
_Avoid_: durable plan, tracker documentation

**current-state documentation**:
The committed, collapsed, human-readable description of what the product does now and how the
implementation works now. It links to the decision records behind it, and changes on `main` only
when a change lands there.
_Avoid_: event log, narrative history

**decision record**:
The durable, committed record of one choice: context, options, decision, trade-offs and
consequences, and a status of `proposed`, `accepted` or `superseded`. The records are the decision
log; a superseded record stays and links to its replacement.
_Avoid_: RFC folder, ADR folder, design change log

**human-facing front**:
The leading part of a document that a person reviews alone: context, options, decision,
trade-offs and consequences. It holds every fact the reader needs to approve the work.
_Avoid_: summary section, PRD only

**agent appendix**:
The optional trailing part of the same document that carries precise detail an agent needs, such
as interfaces, paths, commands and schemas. It is marked for agents, linked from the front, and
never duplicates the front; the two must agree.
_Avoid_: bot doc, agent copy

**work-with-the-human**:
The skill that defines how an agent writes to and interacts with the human: recommendation first,
one question at a time, short replies, and asking before acting on a decision. Guppi always loads
it.
_Avoid_: communication style, hitl-collab

**requirement bead**:
A bead that represents one acceptance criterion, functional or non-functional, and closes only
when an implementation it is linked to is verified.
_Avoid_: acceptance chore, requirement ticket

**non-functional requirement (NFR)**:
A measurable quality requirement, such as latency, availability, security, accessibility,
privacy, compliance or operability. It is a requirement with an acceptance criterion, not an
implementation detail.
_Avoid_: quality attribute note, technical constraint only

**change brief**:
The discovery record of a review-pr run: the purpose of the change, how it fits the repository
architecture, the key documents in reading order, the acceptance criteria and their source, and the
risk areas.
_Avoid_: PR summary, discovery note

**architecture basis**:
The source style-architecture judges against: repository documentation (`documented`), the visible
structure inferred from code (`inferred`), or the built-in DDD and ports-and-adapters baseline
(`default-baseline`).
_Avoid_: architecture assumption, default architecture
