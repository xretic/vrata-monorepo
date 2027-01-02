# AGENTS.md

Instructions for AI coding agents working in this repository (Claude Code, Codex, Cursor and
others). Humans: read it too; it is the shortest accurate summary of how we work.

## Project

Vrata is an open-source identity provider (OpenID Connect / OAuth 2.1) in TypeScript — a
modern alternative to Keycloak. **It is security software: a bug here can compromise every
application that trusts it.** Prefer boring, explicit, well-tested code over clever code.

## Language

- Reply to the human in the language they write in (usually Russian).
- Code, identifiers, comments, commit messages, PR descriptions, docs: **English**.
- Some contributors are still learning. When you make a non-obvious decision,
  say why in one or two sentences. Do not make large leaps without a plan.

## Repository map

```
apps/idp          OIDC server + interaction API (NestJS 12, oidc-provider 9)   🔴
apps/admin-api    management API, internal network only (NestJS)              🟡/🔴 auth
apps/worker       BullMQ jobs: e-mail, maintenance, webhooks (NestJS)          🟡
apps/login        hosted login + account UI (Next.js 16), zero secrets         🟢/🔴 server + proxy.ts
apps/console      admin UI, backend-for-frontend (Next.js 16)                  🟢/🔴 server/auth
apps/demo-rp      example relying party for e2e tests (Next.js)                🟢
packages/crypto   hashing, envelope encryption, tokens                         🔴
packages/egress   SSRF-safe outbound HTTP client                               🔴
packages/server   shared NestJS/Fastify runtime: hardening, health, shutdown  🔴
packages/storage  pictures: a local folder or S3 (ADR-0025)                    🔴
packages/passwords rules for new passwords, list of common ones, argon2 limit  🔴
packages/db       Drizzle schema, migrations, repositories                     🔴
packages/domain   business rules, no I/O                                       🔴
packages/next-kit shared Next.js security: CSP and headers, Origin check, return paths 🔴
packages/contracts Zod schemas shared by front and back                        🟡
packages/extensions extension points for enterprise modules (ADR-0014), no I/O 🟡
packages/config   validated env config · packages/logger pino + OTel           🟡
packages/ui       shared React components (shadcn/ui)                         🟢
infra/            Dockerfiles, Caddy, Postgres init                            🟡/🔴 caddy
docs/             architecture, security, plans, ADRs                          🟢/🔴 security+adr
ee/               enterprise features, Vrata Enterprise License (Phase 4)     🔴
LICENSE, NOTICE, DCO, TRADEMARKS.md, docs/legal/   licensing                  🔴
```

Zones (🟢 green, 🟡 yellow, 🔴 red) are defined in `docs/plan/team-workflow.md` and enforced by
`.github/CODEOWNERS`.

## Commands

```bash
pnpm install                  # never use npm or yarn; never pass --no-frozen-lockfile in CI
pnpm verify                   # lint + typecheck + unit tests + dependency rules — run before saying "done"
pnpm test                     # unit tests and in-process PostgreSQL (PGlite), no Docker
pnpm test:integration         # real PostgreSQL 18 and Valkey, needs Docker
pnpm test:system              # service images behind Caddy, needs Docker
pnpm test -t SEC-             # security-rule tests only
pnpm --filter @vrata/idp test # one package
pnpm e2e                      # Playwright; needs the full stack: `pnpm docker:up`
pnpm db:generate              # create migration from schema change (red zone)
docker compose up -d          # infra: postgres, valkey, mailpit, caddy
```

## Non-negotiable security rules

The full list with IDs is `docs/security/requirements.md`. The ones agents break most often:

1. **Never implement OAuth/OIDC protocol logic yourself.** `oidc-provider` and `openid-client`
   do it. If you are unsure how they behave, read their docs in `node_modules/<pkg>/` or
   upstream; do not guess APIs.
2. **All cryptography goes through `packages/crypto`.** No `node:crypto` elsewhere, no
   `Math.random()` for anything security-related, no `===` on secrets.
3. **Validate every input with Zod** at the boundary (HTTP, env, jobs, DB JSON, upstream
   responses).
4. **No secrets in code, logs, errors, URLs, tests, fixtures or job payloads.** Never read
   `.env`, `.secrets/`, keys or certificates.
5. **Uniform auth errors.** Login/registration/reset must not reveal whether an account exists.
6. **Exact redirect URI matching.** No wildcards, no "startsWith".
7. **Tokens never reach browser JavaScript** in first-party apps (BFF pattern).
8. **No authentication decisions in Next.js.** The idp decides; `login` renders.
9. **Outbound HTTP only through the egress guard** (SSRF).
10. **Never weaken a check to make something pass**: no `@ts-ignore`, `eslint-disable`,
    `.skip`, `any`, lowered thresholds, broadened CORS/CSP, or edited security tests. If a
    check seems wrong, stop and explain.

## How to work

1. **Understand first.** Read the task in `docs/plan/*.md` (IDs like `B1.11`, `F1.3`) and the
   docs it links. For red-zone work, also read `docs/security/requirements.md` and
   `docs/security/threat-model.md`.
2. **Plan before coding** anything beyond a trivial change: files to touch, tests to add (with
   `SEC-` IDs), risks, open questions. In red/yellow zones, present the plan and wait for a
   human OK.
3. **Tests first** for security behaviour. Name them with the rule ID:
   `it('SEC-AUTH-03: same response for unknown e-mail', …)`.
4. **Small steps.** Keep PRs under ~400 changed lines, one task ID per PR.
5. **Verify.** Run `pnpm verify` (and relevant integration/e2e tests). Report what you ran and
   the result honestly. Never claim tests pass without running them.
6. **Explain.** Summarise the change, the security impact, and anything the human should check.

## Architecture invariants (do not violate without a new ADR)

- Five deployables: `idp`, `admin-api`, `worker`, `login`, `console` (+ `demo-rp` in dev).
  Business logic lives in packages, not duplicated across apps. (ADR-0002)
- `login` and `idp` share one origin; paths are a contract (`docs/architecture/routing-and-origins.md`). (ADR-0008)
- `admin-api` is never exposed publicly; console calls it server-side. (ADR-0009)
- Every tenant-owned table has `realm_id`; issuer is `${VRATA_PUBLIC_AUTH_URL}/realms/{realm}`,
  never derived from request headers. (ADR-0010)
- `login`, `console`, `ui` must not import `db`, `crypto` or `domain` (dependency-cruiser).
- Migrations are forward-only, reviewed as SQL, and never edited after merge.
- Open core (ADR-0012): everything outside `ee/` is Apache-2.0; `ee/` is the Vrata Enterprise
  License. The core never imports `ee/` (dependency-cruiser), new features go to the core
  unless an ADR says otherwise, and released core features never move into `ee/`. Agents never
  edit `LICENSE`, `NOTICE`, `DCO`, `TRADEMARKS.md` or `ee/LICENSE`.

## Code style (summary — details in `docs/contributing/conventions.md`)

- TypeScript strict, ESM, no `any`, no `enum`, no default exports except where frameworks
  require them (Next.js pages, configs).
- Expected failures → typed results; exceptions → bugs and infrastructure errors.
- NestJS: thin controllers, guards for auth, Zod DTOs from `@vrata/contracts`.
- Next.js: server components by default, `'use client'` only at interactive leaves, no
  `dangerouslySetInnerHTML`, no external resources on auth pages.
- Conventional Commits: `feat(idp): add password policy (B1.13)`.
- Every source file starts with `// SPDX-License-Identifier: Apache-2.0`
  (`LicenseRef-Vrata-Enterprise` in `ee/`); `pnpm license:check` enforces it.
- Commits carry a DCO sign-off (`git commit -s`).

## Dependencies

Do not add a dependency without asking. If you propose one, include: purpose, why our own code
is worse, maintenance status, install scripts, transitive size. Red-zone packages prefer zero
new dependencies. Never edit `pnpm-lock.yaml` by hand.

## Definition of done

- [ ] Acceptance criteria of the task met.
- [ ] Tests added/updated; `pnpm verify` green; relevant `SEC-` tests present.
- [ ] Docs updated in the same change (architecture, plans, `.env.example`, ADR if a decision changed).
- [ ] No new warnings, no disabled checks, no TODOs without an issue link.
- [ ] Human-readable summary prepared for the PR template.

## When unsure

Stop and ask. A question costs a minute; a silent wrong assumption in an identity provider can
cost every user's account. Good triggers to ask: anything touching tokens, cookies, sessions,
redirects, crypto, permissions, migrations, CSP, CORS, or adding a dependency.

## More context

- Docs index: `docs/README.md` · Architecture: `docs/architecture/overview.md`
- Decisions: `docs/adr/` · Stack: `docs/stack.md` · Testing: `docs/contributing/testing.md`
- Each app and package has its own `AGENTS.md` with local rules.
