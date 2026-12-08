# Working with AI coding agents

Most code in this repository will be written with Claude Code (and possibly other agents).
That is fine — **as long as humans stay responsible for every line that gets merged.**

## How the agent is configured

| File | Purpose |
|---|---|
| [`AGENTS.md`](../../AGENTS.md) | The shared instructions for every coding agent (Claude Code, Codex, Cursor, …). |
| [`CLAUDE.md`](../../CLAUDE.md) | Imports `AGENTS.md` (`@AGENTS.md`) and adds Claude-specific notes. |
| `apps/*/AGENTS.md`, `packages/*/AGENTS.md` | Local rules for that app or package; each has a `CLAUDE.md` next to it that imports it, so Claude Code loads it when working in that directory. |
| `.claude/settings.json` | Permissions (what the agent may run without asking, what it may never read), hooks. |
| `.claude/rules/*.md` | Path-scoped rules that load only when the agent touches matching files (for example red-zone rules). |
| `.claude/skills/*/SKILL.md` | Reusable workflows, invoked as `/name`. |
| `.claude/agents/*.md` | Specialised subagents (security reviewer, test writer). |
| `.claude/hooks/*.mjs` | Scripts that run around tool calls (block edits to secrets and applied migrations, format edited files). |

## Skills (slash commands)

| Skill | Use it when |
|---|---|
| `/plan-task <ID>` | Starting a task from `docs/plan/*`. Produces a plan with files, tests and security rules touched. |
| `/new-package <name>` | Creating a new workspace package with the standard layout. |
| `/new-endpoint` | Adding an API endpoint (contract, controller, guard, tests). |
| `/db-migration` | Changing the database schema (red zone). |
| `/sec-review` | Before a PR in yellow/red zones, or when unsure. Runs the security-reviewer subagent. |
| `/pr-check` | Self-review of the current diff against the PR checklist. |
| `/explain` | Explains the current diff or a file in plain language (asks which language you prefer). |
| `/adr` | Drafting a new architecture decision record. |

## Ground rules

1. **Start in plan mode** for anything non-trivial. Read the plan. Disagree with it if it
   ignores the docs.
2. **Point the agent at the docs**: "read docs/architecture/flows.md and
   docs/security/requirements.md, then plan B1.11".
3. **One task per session.** Long sessions drift. Start fresh with `/clear` between tasks.
4. **Tests first for security code.** Ask the agent to write the failing `SEC-…` tests before
   the implementation.
5. **Review every diff yourself.** The agent is fast and confident; it can also be wrong. Look
   especially for: removed checks, broadened permissions, new dependencies, changed tests,
   `any`, `eslint-disable`, `@ts-ignore`, `.skip`, catch blocks that swallow errors, logging of
   request bodies.
6. **Never give the agent secrets.** It is configured to refuse reading `.env*`, `.secrets/`,
   keys and certificates. Don't paste them into the chat either.
7. **Dependencies are a human decision.** The agent may propose one; a human checks it with the
   [supply-chain checklist](../security/supply-chain.md#adding-a-dependency-checklist-required-in-the-pr-description).
8. **If the agent wants to change `AGENTS.md`, `.claude/`, security docs or ADRs**, that is a
   red-zone change: a maintainer reviews.

## Prompt patterns that work

- "Plan B1.13. List: files to create or change, tests (with SEC IDs), risks, open questions.
  Don't write code yet."
- "Write only the tests for SEC-AUTH-03 first. They must fail against the current code. Show
  me why they fail."
- "Review this diff as an attacker. What would you try first?"
- "Explain this change to someone who knows basic React but not OAuth, in Russian, then give
  me three quiz questions."
- "This test fails. Find the root cause; do not change the test unless you can prove the test
  is wrong."
