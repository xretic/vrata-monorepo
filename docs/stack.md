# Technology stack

Versions checked in December 2026. Exact versions are pinned in `package.json` files and the
lockfile; Renovate keeps them current. "Why" links to the ADR where the choice was made.

## Runtime and tooling

| Area | Choice | Version line | Why |
|---|---|---|---|
| Runtime | Node.js | 26 LTS | [ADR-0003](adr/0003-runtime-and-language.md) |
| Language | TypeScript | 6.x (7.x optional for fast typecheck) | [ADR-0003](adr/0003-runtime-and-language.md) |
| Package manager | pnpm | 12.x (Rust rewrite, same settings and lockfile as 11) | [ADR-0004](adr/0004-monorepo-tooling.md), [supply-chain](security/supply-chain.md) |
| Task runner | Turborepo | 2.x | [ADR-0004](adr/0004-monorepo-tooling.md) |
| Lint | ESLint (flat config) + typescript-eslint `strictTypeChecked`; `@eslint-react` + `react-hooks` for React; oxlint for JSX accessibility rules | ESLint 10, typescript-eslint 8, oxlint 1 | type-aware rules catch async/security bugs |
| Format | Prettier | 3.x | — |
| Architecture rules | dependency-cruiser | latest | enforces module boundaries |
| Unused code/deps | knip | latest | keeps the dependency surface small |
| Git hooks | lefthook | latest | fast, single binary |
| Commits | Conventional Commits + commitlint | — | changelogs, readable history |
| Versioning | Changesets | — | per-package changelogs |
| Dependency updates | Renovate | — | grouping, digest pinning, release-age gating |

## Backend

| Area | Choice | Notes |
|---|---|---|
| Framework | NestJS 12 + `@nestjs/platform-fastify` | [ADR-0006](adr/0006-nestjs.md) |
| OIDC/OAuth server | `oidc-provider` 9.x | [ADR-0005](adr/0005-oidc-provider.md) |
| OIDC/OAuth client (social login, BFFs, demo) | `openid-client` 6.x | same author, certified RP |
| JOSE | `jose` 6.x | JWT/JWK/JWS/JWE |
| Validation | Zod 4 (Standard Schema) | shared through `packages/contracts` |
| Database | PostgreSQL 18 | [ADR-0007](adr/0007-storage.md) |
| ORM / migrations | Drizzle ORM 0.45 + drizzle-kit (→ 1.0 when GA) | SQL migrations reviewed by humans |
| DB driver | `pg` (node-postgres) | mature, supports `SET LOCAL` for RLS |
| Cache / queues | Valkey 8, BullMQ 6 with `ioredis` (worker, B1.18), `rate-limiter-flexible` with `ioredis` (idp, B1.12) | `msgpackr-extract` (optional native add-on of BullMQ) is denied its install script; the pure JS path is used |
| Password hashing | `argon2` (argon2id) | [ADR-0011](adr/0011-password-and-key-crypto.md) |
| WebAuthn | `@simplewebauthn/server` | passkeys |
| TOTP | own code in `packages/crypto` (`node:crypto` HMAC) | RFC 6238; no dependency for a dozen lines pinned by the RFC test vectors (B1.16) |
| Bot protection | proof of work after the ALTCHA scheme, own code in `packages/crypto` and `apps/login` | no third-party tracking, no dependency, no worker or WebAssembly in the CSP |
| E-mail | Resend over HTTP through `@vrata/egress`, templates in plain TypeScript | no dependency; Mailpit in dev ([ADR-0020](adr/0020-email-through-resend.md)) |
| SAML (Phase 4) | `samlify` | |
| LDAP (Phase 4) | `ldapts` | |
| Authorization graph (Phase 4, optional) | OpenFGA | separate container |

## Frontend

| Area | Choice | Notes |
|---|---|---|
| Framework | Next.js 16 (App Router), React 19.3 | [ADR-0013](adr/0013-nextjs-containment.md) |
| Code structure | Feature-Sliced Design in `login` and `console` | [ADR-0021](adr/0021-frontend-structure-and-state.md) (proposed) |
| Styling | Tailwind CSS 4 | |
| Components | shadcn/ui (Radix primitives), in `packages/ui` | accessible by default |
| Forms | React Hook Form + Zod resolvers | same schemas as backend |
| Data fetching (console client components) | TanStack Query | against BFF route handlers only |
| Shared UI state (console client components) | Zustand | never tokens, secrets or server data, [ADR-0021](adr/0021-frontend-structure-and-state.md) (proposed) |
| i18n | use-intl (the core of next-intl, same author and API) | `en`, `de`, `fr`, `cs`, `uk` from Phase 1. next-intl 4.17 adds a native compiler and a package with an install script, which `strictDepBuilds` refuses; the login pages need only server-side translation (F0.4) |
| WebAuthn (browser) | `@simplewebauthn/browser` | |
| Icons | @phosphor-icons/react | MIT, no install script; only the icons we name are bundled |

## Testing and quality

| Level | Tool |
|---|---|
| Unit and integration | Vitest |
| Real Postgres/Valkey in tests | Docker Compose (`pnpm test:integration`, `pnpm test:system`); no `testcontainers` package: install scripts in its dependencies |
| Property-based | fast-check (crypto, parsers, policy rules) |
| Mutation testing | Stryker (`packages/crypto`, password policy) |
| End-to-end | Playwright (incl. WebAuthn virtual authenticator) |
| Protocol conformance | OpenID Foundation Conformance Suite (Docker) |
| DAST | OWASP ZAP baseline scan against the e2e stack |
| Load | k6 |
| Accessibility | axe-core in Playwright |

## Infrastructure

| Area | Choice |
|---|---|
| Containers | Docker, Compose v2 |
| Reverse proxy / TLS | Caddy 2 (automatic HTTPS, HTTP/3) |
| Local TLS | mkcert |
| Runtime images | distroless `nodejs26-debian13:nonroot` |
| Observability | OpenTelemetry → Grafana LGTM (dev), any OTLP backend (prod) |
| CI/CD | GitHub Actions |
| Image registry | GitHub Container Registry |
| Signing / SBOM | cosign (keyless), Syft, GitHub artifact attestations |
| Orchestration (Phase 5) | Helm chart for Kubernetes |
