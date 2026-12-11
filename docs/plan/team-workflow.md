# Team workflow: two people and AI agents

Vrata is built by **Roma** (developer, owns architecture and security) and **Platon**
(new to software development, works mostly through Claude Code, learning as he goes). This
document makes that setup safe and productive.

## Zones

Every path in the repository is in one zone. The zone decides who may change it and how
carefully.

| Zone | Paths | Who changes it | Review |
|---|---|---|---|
| 🟢 Green | `apps/login/**` UI components and pages (not `proxy.ts`), `apps/console/**` UI, `apps/demo-rp/**`, `packages/ui/**`, `e2e/**`, `docs/**` (except security, ADRs and legal), e-mail templates, i18n messages | Platon freely, Roma | any one approval |
| 🟡 Yellow | `packages/contracts/**`, `packages/extensions/**`, `packages/config/**`, `packages/logger/**`, `packages/testing/**`, `apps/worker/**`, `apps/admin-api/**` (non-auth parts), `infra/**`, `compose*.yaml`, `.github/**`, `package.json` dependencies | Platon with a plan agreed with Roma first | Roma approves |
| 🔴 Red | `packages/crypto/**`, `packages/egress/**`, `packages/db/**` (schema + migrations), `packages/domain/**`, `packages/server-kit/**`, `apps/idp/**`, `apps/admin-api/src/auth/**`, any `proxy.ts`, `apps/console/src/server/auth/**`, `apps/login/src/server/**`, `infra/caddy/**`, `docs/security/**`, `docs/adr/**`, `.claude/**`, `AGENTS.md`, `CLAUDE.md`, licensing (`LICENSE`, `NOTICE`, `DCO`, `TRADEMARKS.md`, `docs/legal/**`), `ee/**` | Roma, or Platon pairing with Roma | Roma approves (CODEOWNERS enforced) |

The same list lives in [.github/CODEOWNERS](../../.github/CODEOWNERS) and in
[.claude/rules/red-zone.md](../../.claude/rules/red-zone.md), so GitHub and Claude Code both
know it.

## How a task flows

```mermaid
flowchart LR
    A[Issue with task ID<br/>and acceptance criteria] --> B[Branch<br/>type/ID-short-name]
    B --> C[Claude Code: plan mode<br/>read relevant docs]
    C --> D{Plan OK?}
    D -- red/yellow zone --> E[Roma reviews plan]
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
2. **Plan before code** for anything yellow or red: ask Claude Code to plan (plan mode), paste
   the plan into the issue, get Roma's OK, then implement.
3. **You must be able to explain your PR.** Before opening a PR, Platon runs `/explain` and
   reads the explanation. If something is unclear, ask before merging. Code nobody understands
   is the most dangerous code in a security product.
4. **Tests are part of the task**, not a follow-up.
5. **Never weaken a check to make CI pass** (skipping tests, `eslint-disable`, `@ts-ignore`,
   lowering coverage thresholds, adding to ignore lists). If a check is wrong, open an issue.
6. **Secrets never go into chats, issues, PRs or commits** — not even development ones from
   `.secrets/`.

## Suggested split per phase

| Phase | Roma | Platon |
|---|---|---|
| 0 | Repo tooling, CI, config/logger packages, NestJS skeletons | Next.js skeletons, `packages/ui`, Docker setup with Roma, Playwright, follows and fixes the docs |
| 1 | crypto, DB schema, oidc-provider core, interaction API, admin auth | login pages, console UI, demo-rp, e-mail templates, seed data, e2e tests, worker e-mail queue |
| 2 | broker, link policies, WebAuthn, MFA policy | social buttons, passkey UI, MFA pages, account portal UI, provider wizard, e2e |
| 3 | RLS, webhooks core, config-as-code core | console product work, branding editor, audit explorer, a11y |

Platon gradually takes yellow-zone tasks (worker jobs, admin endpoints) as he gains
confidence — each one first as a pair session.

## Learning path for Platon

Learn just enough theory before each phase, then learn the rest by building.

| When | Topic | Resource idea |
|---|---|---|
| Phase 0 | Git, branches, PRs, reading CI logs | GitHub Skills courses |
| Phase 0 | TypeScript basics, async/await, modules | TypeScript handbook |
| Phase 0 | React + Next.js App Router basics | official Next.js "Learn" course |
| Phase 1 | How OAuth 2.0 and OpenID Connect work (actors, flows, tokens) | oauth.net, OpenID Connect "basic" spec intro sections; ask Claude to quiz you |
| Phase 1 | Web security basics: XSS, CSRF, cookies, CORS, CSP | OWASP Top 10, MDN security guides |
| Phase 2 | Passkeys/WebAuthn concepts | passkeys.dev |
| Phase 2 | Testing with Playwright | Playwright docs |

A good habit: after each merged PR, ask Claude Code "explain the three most important things
in this change and quiz me on them".

## Rituals (lightweight)

- **Weekly 30-minute sync**: what got merged, what's blocked, pick next tasks, review the
  roadmap.
- **Pairing session weekly (1 h)**: Roma and Platon on one red/yellow task together.
- **Phase retro** at every gate: what slowed us down, what to change in docs, skills, rules.

## GitHub setup

- Projects board with columns: Backlog → Ready (has acceptance criteria) → In progress →
  Review → Done.
- Labels: `phase:0..5`, `zone:green/yellow/red`, `type:feat/fix/docs/chore/security`,
  `good-first-task`.
- Milestones = phases.
- Issues use the task ID (`B1.11`, `F1.3`) in the title.
