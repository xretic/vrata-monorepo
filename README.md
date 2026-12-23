<div align="center">

# Vrata

**Open-source identity and access management in TypeScript.**

[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
OpenID Connect · OAuth 2.1 · passkeys · MFA · social login · multi-realm

*Working name: "vrata" means "gate" in Czech (Ukrainian: "ворота"). To rename, replace `vrata`/`Vrata` across the repository.*

</div>

> [!WARNING]
> **Pre-alpha.** Not for production use. The security model is documented in
> [`docs/security/`](docs/security/) and is being built phase by phase.
> Report vulnerabilities privately: see [SECURITY.md](SECURITY.md).

## Why

Keycloak is powerful but heavy: JVM, FreeMarker themes, Java SPIs for every extension, painful
config import/export. Vrata aims for the same protocol depth with a modern developer experience:

- **Standards first.** The protocol core is the OpenID-Certified
  [`oidc-provider`](https://github.com/panva/node-oidc-provider). We do not hand-roll OAuth.
- **Secure by default.** PKCE everywhere, no implicit flow, rotating refresh tokens, passkeys,
  argon2id, encrypted secrets at rest, strict CSP, signed releases. See the
  [security requirements](docs/security/requirements.md).
- **Config as code.** Realms, clients and policies in Git, with `plan`/`apply` (Phase 3).
- **Hooks in TypeScript.** Customize login, registration and token claims with sandboxed
  TypeScript "actions" instead of Java SPIs (Phase 4).
- **Themes in React.** Live-previewed branding instead of FreeMarker templates.
- **One command to run.** `docker compose up` gives you the full stack locally.

## Status and roadmap

| Phase | Goal | State |
|---|---|---|
| 0 | Foundation: monorepo, CI, Docker, tooling | in progress |
| 1 | MVP: working OIDC provider, password login, hosted login UI, minimal console | in progress |
| 2 | Social login (Google, GitHub, Microsoft, Apple, generic OIDC) and MFA (passkeys, TOTP) | planned |
| 3 | Multi-realm admin console, RBAC, webhooks, config-as-code | planned |
| 4 | Enterprise: SAML, SCIM, organizations, actions, Keycloak import, token exchange | planned |
| 5 | Hardening for 1.0: pentest, conformance certification, HA deployment | planned |

Details: [docs/plan/roadmap.md](docs/plan/roadmap.md).

## Quick start

```bash
# prerequisites: Docker 27+, Node.js 26 LTS, pnpm 12, mkcert
pnpm install
pnpm dev:setup          # generates local TLS certs and .env from .env.example
docker compose up -d    # Postgres, Valkey, Mailpit, Caddy
pnpm db:migrate         # database schema
pnpm db:seed            # development realms, clients and users
pnpm dev                # runs all apps with hot reload
```

Or fully containerised (no Node.js on the host):

```bash
pnpm docker:up    # = docker compose -f compose.yaml -f compose.apps.yaml up --build
```

| URL | What |
|---|---|
| https://auth.localhost | Hosted login + OIDC endpoints |
| https://console.localhost | Admin console |
| https://demo.localhost | Demo relying party (test app) |
| https://mail.localhost | Mailpit (catches all dev e-mail) |

Full guide: [docs/contributing/dev-setup.md](docs/contributing/dev-setup.md).

## Repository map

```
apps/
  idp/          OIDC/OAuth server + login interaction API    (NestJS, oidc-provider)
  admin-api/    Management API, internal network only        (NestJS)
  worker/       Background jobs: e-mail, webhooks, cleanup   (NestJS + BullMQ)
  login/        Hosted login, consent, MFA, account pages    (Next.js)
  console/      Admin console, BFF pattern                   (Next.js)
  demo-rp/      Example relying party used by e2e tests      (Next.js)
packages/
  crypto/       Hashing, envelope encryption, tokens         (security-critical)
  egress/       SSRF-safe outbound HTTP client               (security-critical)
  db/           Drizzle schema, migrations, repositories
  domain/       Business rules shared by services (pure TS)
  contracts/    Zod schemas shared between front and back
  config/       Typed, validated environment configuration
  logger/       pino + OpenTelemetry, with secret redaction
  ui/           Shared React components (shadcn/ui based)
  testing/      Shared test helpers (planned)
  eslint-config/, tsconfig/
ee/             Enterprise features, Vrata Enterprise License    (Phase 4, empty for now)
e2e/            Playwright end-to-end tests (created in Phase 0)
infra/          Docker, Caddy, Postgres init, Valkey config
docs/           Architecture, security, plans, ADRs, contributing
```

## Documentation

- **Start here (RU):** [docs/team/START-HERE.ru.md](docs/team/START-HERE.ru.md)
- Architecture: [docs/architecture/overview.md](docs/architecture/overview.md)
- Security: [docs/security/threat-model.md](docs/security/threat-model.md),
  [requirements](docs/security/requirements.md)
- Plans: [backend](docs/plan/backend.md), [frontend](docs/plan/frontend.md)
- Decisions: [docs/adr/](docs/adr/)
- For AI coding agents: [AGENTS.md](AGENTS.md)

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md). Security-sensitive areas need review by a code owner
(see [.github/CODEOWNERS](.github/CODEOWNERS)).

## License

Vrata is **open core**:

- Everything outside `ee/` directories is licensed under the
  [Apache License 2.0](LICENSE) — free for any use, including commercial and production.
  See also [NOTICE](NOTICE).
- Code in `ee/` directories (enterprise features, from Phase 4) is source-available under the
  [Vrata Enterprise License](ee/LICENSE): free to read, develop and test; production use
  requires a subscription.
- Security fixes and security features are never enterprise-only.
- The name and logo are covered by the [trademark policy](TRADEMARKS.md).

Details and our promises to users: [licensing policy](docs/legal/licensing.md) and
[ADR-0012](docs/adr/0012-license.md). Contributions are accepted under Apache-2.0 with a
[DCO](DCO) sign-off; see [CONTRIBUTING.md](CONTRIBUTING.md).
