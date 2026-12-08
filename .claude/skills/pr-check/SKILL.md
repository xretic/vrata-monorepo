---
name: pr-check
description: Self-check the current branch before opening a pull request — runs verification, checks the definition of done, and drafts the PR description. Use when the user says the work is ready, wants to open a PR, or asks for a final check.
---

# PR check

1. Run `pnpm verify`. If anything fails, stop and report the failures; do not continue to the
   PR description. Do not "fix" failures by weakening checks.
2. If the change touches apps, ask whether to run `pnpm e2e` (it needs the Docker stack).
3. Go through the definition of done in `AGENTS.md` item by item and mark each as done or not,
   with evidence.
4. Check the diff size (`git diff --stat --merge-base origin/main`). Above ~400 changed lines,
   suggest how to split.
5. If any red/yellow-zone file changed and `/sec-review` has not been run in this session, run
   it now.
6. Draft the PR description using `.github/pull_request_template.md`. Fill every section
   honestly; write "none" rather than deleting a section. Include the exact commands you ran
   and their results.
7. Suggest a Conventional Commit title: `type(scope): summary (TASK-ID)`.
