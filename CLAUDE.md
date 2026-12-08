@AGENTS.md

# Claude Code specifics

Everything above comes from `AGENTS.md`, which is shared with other agents. This section adds
only what is specific to Claude Code.

## Use the project tooling

- **Skills** (`.claude/skills/`): `/plan-task <ID>`, `/new-package`, `/new-endpoint`,
  `/db-migration`, `/sec-review`, `/pr-check`, `/explain`, `/adr`. Prefer them over ad-hoc
  workflows; they encode the checklists of this repository.
- **Subagents** (`.claude/agents/`): delegate independent security reviews to
  `security-reviewer` and test authoring to `test-writer` when the task is large enough to
  benefit from a fresh context.
- **Path-scoped rules** (`.claude/rules/`) load automatically when you touch matching files;
  the red-zone rule is the important one.
- **Hooks** block edits to secrets, lockfiles and already-committed migrations, and format files
  you edit. If a hook blocks you, do not try to work around it; tell the human why you needed
  the edit.

## Working style

- Use plan mode for any task with a task ID. Show the plan before editing red- or yellow-zone
  files.
- Run `/clear` between unrelated tasks to keep context focused.
- Use the task list for multi-step work so the human can follow progress.
- After finishing, summarise: what changed, how you verified it (commands + results), security
  impact, and what the human should review closely.
- If the user is Platon (learning), offer `/explain` at the end and keep explanations concrete.
