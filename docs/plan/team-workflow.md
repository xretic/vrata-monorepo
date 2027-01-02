# Workflow and zones

How a change gets into Vrata, for maintainers, contributors and AI coding agents. The short
version for a first contribution is [CONTRIBUTING.md](../../CONTRIBUTING.md).

## Zones

Every path in the repository is in one zone. The zone decides how carefully it is changed
and who reviews it.

| Zone | Paths | Before you start | Review |
|---|---|---|---|
| 🟢 Green | `apps/login/**` UI components and pages (not `proxy.ts`), `apps/console/**` UI, `apps/demo-rp/**`, `packages/ui/**`, `e2e/**`, `docs/**` (except security, ADRs and legal), e-mail templates, i18n messages | nothing special | any maintainer |
| 🟡 Yellow | `packages/contracts/**`, `packages/extensions/**`, `packages/config/**`, `packages/logger/**`, `packages/testing/**`, `apps/worker/**`, `apps/admin-api/**` (non-auth parts), `infra/**`, `compose*.yaml`, `.github/**`, `package.json` dependencies | agree on a plan in the issue | the lead maintainer |
| 🔴 Red | `packages/crypto/**`, `packages/egress/**`, `packages/db/**` (schema + migrations), `packages/domain/**`, `packages/server/**`, `packages/storage/**`, `packages/passwords/**`, `packages/next-kit/**`, `apps/idp/**`, `apps/admin-api/src/auth/**`, any `proxy.ts`, `apps/console/src/server/**`, `apps/console/src/app/(auth)/**`, `apps/login/src/server/**`, `infra/caddy/**`, `docs/security/**`, `docs/adr/**`, `.claude/**`, `AGENTS.md`, `CLAUDE.md`, licensing (`LICENSE`, `NOTICE`, `DCO`, `TRADEMARKS.md`, `docs/legal/**`), `ee/**` | agree on a plan in the issue; work closely with a maintainer | the lead maintainer (CODEOWNERS) |

The same list lives in [.github/CODEOWNERS](../../.github/CODEOWNERS) and in
[.claude/rules/red-zone.md](../../.claude/rules/red-zone.md), so GitHub and Claude Code both
know it.

## How a task flows

```mermaid
flowchart LR
    A[Issue with task ID<br/>and acceptance criteria] --> B[Branch<br/>type/ID-short-name]
    B --> C[Claude Code: plan mode<br/>read relevant docs]
    C --> D{Plan OK?}
    D -- red/yellow zone --> E[A maintainer reviews the plan]
    D -- green zone --> F[Implement in small steps<br/>tests first where possible]
    E --> F
    F --> G[pnpm verify<br/>lint, typecheck, test]
    G --> H["/pr-check skill<br/>+ /sec-review if needed"]
    H --> I[PR with template<br/>filled honestly]
    I --> J[CI green + code owner review]
    J --> K[Squash merge]
```

Rules that keep this safe:

1. **Small PRs.** Aim for under 400 changed lines. One task ID per PR.
2. **Plan before code** for anything yellow or red: write the plan into the issue, get a
   maintainer's OK, then implement. With Claude Code, `/plan-task` drafts it.
3. **You must be able to explain your PR.** If something is unclear, ask before merging
   (`/explain` in Claude Code helps). Code nobody understands is the most dangerous code in a
   security product.
4. **Tests are part of the task**, not a follow-up.
5. **Never weaken a check to make CI pass** (skipping tests, `eslint-disable`, `@ts-ignore`,
   lowering coverage thresholds, adding to ignore lists). If a check is wrong, open an issue.
6. **Secrets never go into chats, issues, PRs or commits** — not even development ones from
   `.secrets/`.

## GitHub setup

Settings the repository needs:

- Branch protection on `main`: pull request, green CI, review by code owners, signed commits.
- Secret scanning with push protection, private vulnerability reporting, Dependabot alerts (the
  update PRs come from Renovate).
- Projects board with columns: Backlog → Ready (has acceptance criteria) → In progress →
  Review → Done.
- Labels: `phase:0..5`, `zone:green/yellow/red`, `type:feat/fix/docs/chore/security`,
  `good-first-task`.
- Milestones = phases.
- Issues use the task ID (`B1.11`, `F1.3`) in the title.
