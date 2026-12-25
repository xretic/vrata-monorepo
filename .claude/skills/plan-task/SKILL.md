---
name: plan-task
description: Plan a task from docs/plan/*.md by its ID (for example B1.11 or F1.3) before writing any code. Use when the user names a task ID or asks to start a planned task.
argument-hint: <task-id>
---

# Plan a task

Task ID: $ARGUMENTS

1. Find the task in `docs/plan/backend.md` or `docs/plan/frontend.md`. Quote its row
   (owner, acceptance criteria, rules). If the ID does not exist, say so and stop.
2. Determine the zone of every path you expect to touch (`docs/plan/team-workflow.md`).
3. Read what the task links to, plus:
   - red/yellow zone: `docs/security/requirements.md` (the referenced `SEC-` rules) and the
     relevant rows of `docs/security/threat-model.md`;
   - architecture docs for the area (`docs/architecture/*.md`) and related ADRs.
4. Inspect the current code in the affected packages (do not assume it matches the docs; report
   differences).
5. Produce the plan in this format:

```markdown
## Plan for <ID>: <title>
**Zone:** green | yellow | red   **Owner per plan:** …
### Goal
### Acceptance criteria (from the plan, made testable)
### Files to create / change
| Path | Change | Zone |
### Tests (write these first)
- `SEC-…`: …
- …
### Security considerations
(threats from the threat model that apply, and how this change handles them)
### Dependencies
(none, or proposed dependency with the supply-chain checklist)
### Steps
1. …
### Open questions for the human
```

6. Do **not** edit files. Ask the human to approve the plan (for red/yellow zones, the lead
   maintainer must approve). After approval, implement step by step and run `pnpm verify` at the end.
