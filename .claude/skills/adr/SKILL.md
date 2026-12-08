---
name: adr
description: Draft a new Architecture Decision Record in docs/adr using the template. Use when a decision changes the architecture, the stack, a security rule, or supersedes an existing ADR.
argument-hint: <short title>
---

# New ADR

1. Read `docs/adr/README.md` and any ADR related to "$ARGUMENTS". If an existing ADR already
   covers it, propose a superseding ADR instead of contradicting it silently.
2. Take the next free number. Create `docs/adr/NNNN-kebab-title.md` from
   `docs/adr/template.md` with status **Proposed**.
3. Fill context, decision, at least two real alternatives with honest pros and cons, and
   consequences including "what would make us revisit this".
4. Add the row to the index table in `docs/adr/README.md`.
5. If it supersedes an ADR, update the old ADR's status line to "Superseded by ADR-NNNN" (the
   only edit allowed to an accepted ADR).
6. Tell the human that ADRs are red zone: the lead maintainer accepts or rejects.
