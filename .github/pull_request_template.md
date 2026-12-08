## What and why

<!-- Task ID from docs/plan (e.g. B1.13) and a short description for reviewers. -->
Task:

## Zone

- [ ] 🟢 green  - [ ] 🟡 yellow (plan approved by the lead maintainer: link)  - [ ] 🔴 red (plan approved by the lead maintainer: link)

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
- [ ] I can explain every line of this change (AI-assisted? Ran `/explain` and read it)
- [ ] Changeset added (`pnpm changeset`) if user-visible
- [ ] Commits signed off (`git commit -s`, DCO); new source files have an SPDX header
- [ ] Touches `ee/`? An ADR says this feature is enterprise, and the core does not import it

## New dependencies (if any)

<!-- Name, purpose, why not our own code, maintenance, install scripts, transitive size, license. -->
