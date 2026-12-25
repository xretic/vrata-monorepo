## What and why

<!-- A short description for reviewers. Link the issue, and the task ID from docs/plan if there is one (e.g. B1.13). -->

Closes #

## Zone

<!-- See docs/plan/team-workflow.md#zones. -->

- [ ] 🟢 green  - [ ] 🟡 yellow (plan approved in issue: link)  - [ ] 🔴 red (plan approved in issue: link)

## Security impact

<!-- Which SEC- rules does this touch? What could go wrong? Write "none" only if truly none. -->

## How I verified it

<!-- Exact commands and results, e.g. `pnpm verify` ✅, `pnpm test -t SEC-AUTH` ✅ (12 tests). -->

## Checklist

- [ ] Tests added/updated (security tests named with their `SEC-` ID)
- [ ] `pnpm verify` passes locally
- [ ] Docs updated (architecture / plan / `.env.example` / ADR) or not needed
- [ ] No new dependency — or the supply-chain checklist is answered below
- [ ] No disabled checks (`eslint-disable`, `@ts-ignore`, `.skip`, lowered thresholds)
- [ ] I can explain every line of this change (also the AI-assisted ones)
- [ ] Changeset added (`pnpm changeset`) if user-visible
- [ ] Commits signed off (`git commit -s`, DCO); new source files have an SPDX header
- [ ] Touches `ee/`? An ADR says this feature is enterprise, and the core does not import it

## New dependencies (if any)

<!-- Name, purpose, why not our own code, maintenance, install scripts, transitive size, license. -->
