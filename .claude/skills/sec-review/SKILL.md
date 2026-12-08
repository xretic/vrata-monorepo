---
name: sec-review
description: Security review of the current changes against Vrata's security requirements and threat model. Use before opening a PR that touches yellow or red zones, or whenever the user asks for a security check.
---

# Security review

1. Collect the change: `git diff --merge-base origin/main` (fall back to `git diff main...HEAD`,
   then to `git diff` for uncommitted work). List the changed files with their zone.
2. Delegate the review to the `security-reviewer` subagent with: the diff, the list of zones,
   and the task ID if known. Ask it to follow its checklist and return findings only with
   concrete evidence (file and line).
3. Independently check these mechanical items yourself:
   - new dependencies in any `package.json` (each needs the supply-chain checklist);
   - `eslint-disable`, `@ts-ignore`, `@ts-expect-error`, `.skip(`, `.only(`, `any` added;
   - changes to tests whose names start with `SEC-` (must be justified);
   - changes to `.claude/`, `AGENTS.md`, CODEOWNERS, CI workflows, Caddyfile, CSP or CORS;
   - logging statements that could include request bodies, headers, tokens or passwords.
4. Report in this format and do not fix anything unless the user asks:

```markdown
## Security review: <branch or task>
**Verdict:** ✅ no blocking issues | ⚠️ fix before merge | ⛔ do not merge
### Blocking
- [file:line] issue — why it matters (rule/threat ID) — suggested fix
### Should fix
### Notes / questions for the reviewer
### Checked and fine
(short list of what was verified, so the human knows the coverage)
```
