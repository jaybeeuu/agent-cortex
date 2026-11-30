---
name: domain-modeling
description: Builds and sharpens a project's domain model by challenging terms, writing GLOSSARY.md entries and recording ADRs. Use when discussing codebase terminology, or writing or editing a glossary or an ADR.
---

# Domain Modeling

Actively build and sharpen the project's domain model as you design. This is the *active*
discipline: challenging terms, inventing edge-case scenarios, and writing the glossary and
decisions down the moment they crystallise. Merely *reading* `GLOSSARY.md` for vocabulary is not
this skill: that is a one-line habit any skill can do. This skill is for when you are changing the
model, not just consuming it.

## When to use

- The user's terms are fuzzy, overloaded or drifting, and the codebase needs one word per concept.
- A term resolves and belongs in `GLOSSARY.md`.
- A decision passes the ADR bar below and should be recorded in `docs/adr/`.

## When NOT to use

- You only need the project's vocabulary to name things — read `GLOSSARY.md` and carry on.
- The decision is a detail no future reader would question.

## File structure

Most repos have a single context:

```
/
├── GLOSSARY.md
├── docs/
│   └── adr/
│       ├── 0001-event-sourced-orders.md
│       └── 0002-postgres-for-write-model.md
└── src/
```

If a `GLOSSARY-MAP.md` exists at the root, the repo has multiple contexts: the map points to where
each context's `GLOSSARY.md` and `docs/adr/` live. See [GLOSSARY-FORMAT.md](./GLOSSARY-FORMAT.md).

Create files lazily: only when you have something to write. If no `GLOSSARY.md` exists, create one
when the first term resolves. If no `docs/adr/` exists, create it when the first ADR is needed.

## Workflow

1. **Locate the model.** Read `GLOSSARY-MAP.md` when it exists, else the root `GLOSSARY.md`, and
   read the existing ADRs. If neither file exists, you are starting a fresh glossary.
2. **Challenge against the glossary.** When a term conflicts with the existing language, call it
   out immediately: "Your glossary defines 'cancellation' as X, but you seem to mean Y. Which is
   it?"
3. **Sharpen fuzzy language.** When the user uses vague or overloaded terms, propose a precise
   canonical term: "You're saying 'account': do you mean the Customer or the User? Those are
   different things."
4. **Discuss concrete scenarios.** Stress-test domain relationships with specific scenarios you
   invent, especially ones that probe edge cases and force the user to be precise about the
   boundaries between concepts.
5. **Cross-reference with code.** When the user states how something works, check whether the code
   agrees, and surface any contradiction: "Your code cancels entire Orders, but you just said
   partial cancellation is possible. Which is right?"
6. **Update `GLOSSARY.md` inline.** When a term resolves, write the entry right there — do not
   batch. Keep it a pure glossary: no implementation details, no specs, no scratch notes. Use the
   format in [GLOSSARY-FORMAT.md](./GLOSSARY-FORMAT.md).
7. **Offer ADRs sparingly.** Only when all three hold: hard to reverse, surprising without context,
   and the result of a real trade-off. If any one is missing, skip it. Use the format in
   [ADR-FORMAT.md](./ADR-FORMAT.md).

## Verification checklist

- [ ] Every resolved term sits in the right `GLOSSARY.md` — the root one, or the context the map
      names.
- [ ] Each entry is one or two sentences, defines what the term is, and lists the words it replaces
      under `_Avoid_`.
- [ ] `GLOSSARY.md` holds no implementation detail, spec or scratch note.
- [ ] Each ADR records a decision that passes all three conditions, sits in `docs/adr/`, and is
      numbered one past the highest existing number.
- [ ] No contradiction between the glossary, the ADRs and the code was left unsurfaced.

## See Also

- [grilling](../../productivity/grilling/SKILL.md) — the interview that surfaces the terms and
  decisions this skill writes down.
