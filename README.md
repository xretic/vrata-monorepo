<div align="center">

<img src="docs/assets/logo.svg" alt="" width="72" height="72">

# Vrata

**Accounts and sign-in for your applications, on your own server.**<br>
An open-source identity provider in TypeScript, built on OpenID Connect and OAuth 2.1.

[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
[![Status: pre-alpha](https://img.shields.io/badge/status-pre--alpha-orange.svg)](#status-and-roadmap)

[Quick start](#quick-start) · [Documentation](docs/README.md) · [Roadmap](docs/plan/roadmap.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/sign-in-dark.png">
  <img src="docs/assets/sign-in.png" alt="The sign-in page of the console: a form, and beside it a stone gate standing ajar">
</picture>

> [!WARNING]
> **Pre-alpha: do not use it in production.** There is no release yet, and no external security
> review. Report vulnerabilities privately, see [SECURITY.md](SECURITY.md).

You build the forms, Vrata keeps the accounts: passwords, second factors, e-mails, tokens and the audit log. Your
server talks to one API, and your team looks after applications and users in a console. The name means "gate" in Czech.

## One request to start

```bash
curl https://auth.localhost/realms/default/api/v1/register \
  --user 'my-site:CLIENT_SECRET' \
  --json '{"email": "alice@example.com", "password": "a long password of yours", "user_ip": "203.0.113.7"}'
```

Vrata checks the password against a list of common ones, hashes it and sends the e-mail that confirms the address. It
answers the same whether or not the address has an account. Sign-in, a second factor and password reset work the same
way: the [integration guide](apps/demo-rp/README.md) goes through all of them with a working example.

## The console

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/console-dark.png">
  <img src="docs/assets/console.png" alt="An application in the console: the address of the API, the client ID and a request to copy">
</picture>

Organizations with their team, applications, users and an audit log that shows if somebody changed it. In 20
languages, in a light and a dark theme, on a phone too.

## Why

Keycloak is powerful, but heavy to run and to extend for a team that works in TypeScript. Vrata aims
for the same protocol depth in one language, from the server to the sign-in page.

- **Standards first.** The protocol core is the OpenID Certified
  [`oidc-provider`](https://github.com/panva/node-oidc-provider) library. We do not write our own
  OAuth. (Vrata itself is not certified yet.)
- **Secure by default.** PKCE for every client, no implicit flow, rotating refresh tokens, argon2id,
  secrets encrypted at rest, a strict Content Security Policy. Every
  [security rule](docs/security/requirements.md) has an ID, and the tests of the rules built so far
  are named after it.
- **No tokens in the browser.** The console is a backend-for-frontend; its sign-in page holds no secrets
  and makes no decisions.
- **Written down.** [Threat model](docs/security/threat-model.md),
  [architecture](docs/architecture/overview.md) and [decisions](docs/adr/README.md) are part of the
  repository.

## What works today

- An API for the backend of your site: you build the pages, Vrata keeps the accounts
  ([integration guide](apps/demo-rp/README.md))
- Authorization codes with PKCE, refresh tokens with reuse detection
- Registration, e-mail confirmation and password reset
- Sign-in with a password; an authenticator app (TOTP) as the second factor, required for administrators
- Rate limits, a blocklist of 100,000 common passwords, a tamper-evident audit log
- A console for organizations with their team, applications, users and the audit log
- Signing key rotation, and runbooks for a [stolen key](docs/security/signing-key-compromise.md)

Social login, passkeys, SAML and SCIM are **planned**, not built.

## Status and roadmap

| Phase | Goal | State |
|---|---|---|
| 0 | Foundation: monorepo, CI, Docker, tooling | in progress |
| 1 | MVP: working OIDC provider, password login through the API, minimal console | in progress |
| 2 | Social login (Google, GitHub, Microsoft, Apple, generic OIDC) and MFA (passkeys, TOTP) | planned |
| 3 | Multi-realm admin console, RBAC, webhooks, config-as-code | planned |
| 4 | Enterprise: SAML, SCIM, organizations, actions, Keycloak import, token exchange | planned |
| 5 | Hardening for 1.0: pentest, conformance certification, HA deployment | planned |

Details: [docs/plan/roadmap.md](docs/plan/roadmap.md).

## Quick start

**Just look around** (Node.js 26 and pnpm 12, no Docker): all apps with sample data and a stand-in backend.

```bash
git clone https://github.com/xretic/vrata-monorepo.git vrata && cd vrata
pnpm install
pnpm build
pnpm demo               # then open http://localhost:3424 for the accounts and links
```

**Run the real services** (also needs Docker 27+ and mkcert):

```bash
pnpm install
pnpm dev:setup          # local TLS certificates, .env and random development secrets
docker compose up -d    # PostgreSQL, Valkey, Mailpit, Caddy
pnpm db:migrate         # database schema
pnpm db:seed            # development realms, clients and users
pnpm dev                # all apps with hot reload
pnpm vrata admin bootstrap --email you@example.test   # in a second terminal: the first administrator
```

| URL | What |
|---|---|
| https://auth.localhost | API, OpenID Connect endpoints and the sign-in page of the console |
| https://console.localhost | Admin console |
| https://demo.localhost | Demo site with its own forms |
| https://mail.localhost | Mailpit (catches all dev e-mail) |

Full guide: [docs/contributing/dev-setup.md](docs/contributing/dev-setup.md).

## Repository map

```
apps/
  idp/          OIDC/OAuth server and interaction API       (NestJS, oidc-provider)
  admin-api/    Management API, internal network only       (NestJS)
  worker/       Background jobs: e-mail, maintenance        (NestJS, BullMQ)
  login/        Sign-in and account pages of the console    (Next.js)
  console/      Admin console, backend-for-frontend         (Next.js)
  demo-rp/      Example relying party                       (Next.js)
packages/
  crypto/       Hashing, envelope encryption, tokens
  egress/       SSRF-safe outbound HTTP client
  server/       Shared NestJS runtime: hardening, health, shutdown
  db/           Drizzle schema, migrations, repositories
  domain/       Business rules, no I/O
  next-kit/     Shared Next.js security: CSP, headers, Origin check
  contracts/    Zod schemas shared by front and back
  extensions/   Typed extension points
  config/, logger/, ui/, eslint-config/, tsconfig/
ee/             Enterprise features (empty for now, separate license)
e2e/            Playwright tests
infra/          Docker, Caddy, PostgreSQL, Valkey
docs/           Architecture, security, plans, decisions
```

## Documentation

- [Documentation index](docs/README.md)
- Architecture: [overview](docs/architecture/overview.md), [flows](docs/architecture/flows.md),
  [deployment](docs/architecture/deployment.md)
- Security: [threat model](docs/security/threat-model.md), [requirements](docs/security/requirements.md),
  [cryptography](docs/security/cryptography.md)
- Plans: [roadmap](docs/plan/roadmap.md), [backend](docs/plan/backend.md), [frontend](docs/plan/frontend.md)

## Contributing

Contributions are welcome: start with [CONTRIBUTING.md](CONTRIBUTING.md) and the
[code of conduct](CODE_OF_CONDUCT.md). Security-critical code needs a plan before the pull request, see
[zones](docs/plan/team-workflow.md#zones).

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
