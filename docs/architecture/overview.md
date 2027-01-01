# Architecture overview

This document is the entry point to the architecture. It describes the system as it will look
at the end of Phase 3, and marks what arrives in which phase. Decisions and their reasons live
in [ADRs](../adr/README.md).

## Goals and non-goals

**Goals**

1. A standards-compliant OpenID Provider / OAuth 2.1 Authorization Server, eventually
   certified by the OpenID Foundation.
2. Security that a careful reviewer would sign off on: documented threat model, hard rules
   enforced by tests and CI, minimal attack surface on the public path.
3. Runs anywhere Docker runs, from a laptop to a small Kubernetes cluster.
4. Easy to change by a team of two, one of whom is new to identity and works with AI agents.

**Non-goals (for now)**

- Writing our own OAuth/OIDC protocol implementation.
- Being a general-purpose user database or CRM.
- Microservices for their own sake (see [ADR-0002](../adr/0002-modular-monolith.md)).
- Running on serverless/edge platforms.

## System context (C4 level 1)

```mermaid
flowchart LR
    user([End user<br/>browser / mobile app])
    admin([Realm administrator])
    rp[Relying parties<br/>your apps and APIs]
    upstream[Upstream IdPs<br/>Google, GitHub, Microsoft, Apple]
    mail[Resend<br/>e-mail delivery]

    subgraph vrata[Vrata]
      core[Identity platform]
    end

    user -- signs in, manages account --> core
    admin -- configures realms, clients, users --> core
    rp -- OIDC / OAuth 2.1 --> core
    core -- federated login --> upstream
    core -- verification and alert e-mails --> mail
```

## Containers (C4 level 2)

```mermaid
flowchart TB
    browser([Browser])
    rpapp([Relying party])

    subgraph edge[edge network]
      caddy[Caddy<br/>TLS, HTTP/3, routing, security headers]
    end

    subgraph app[app network]
      login[login<br/>Next.js<br/>hosted login and account UI]
      idp[idp<br/>NestJS + oidc-provider<br/>OIDC endpoints and interaction API]
      console[console<br/>Next.js BFF<br/>admin UI]
      adminapi[admin-api<br/>NestJS<br/>management API]
      worker[worker<br/>NestJS + BullMQ<br/>e-mail, webhooks, cleanup]
    end

    subgraph data[data network, no internet]
      pg[(PostgreSQL 18)]
      vk[(Valkey<br/>rate limits, queues, BFF sessions)]
    end

    browser -- https://auth.example.com --> caddy
    browser -- https://console.example.com --> caddy
    rpapp -- token, userinfo, jwks --> caddy
    caddy -- OIDC endpoints, interaction API, broker --> idp
    caddy -- administrators: sign-in, account pages, assets --> login
    caddy -- console host --> console
    console -- server-side only, bearer token --> adminapi
    login -- server-side: interaction details --> idp
    idp --> pg
    idp --> vk
    adminapi --> pg
    adminapi --> vk
    worker --> pg
    worker --> vk
    worker -- Resend, webhooks via egress guard --> internet((internet))
    idp -- upstream IdP calls via egress guard --> internet
```

**Key properties**

- **One public origin for authentication** (`auth.example.com`). The login UI and the OIDC
  endpoints share it, so session cookies are first-party and no CORS is needed for login.
  See [routing-and-origins.md](routing-and-origins.md) and
  [ADR-0008](../adr/0008-same-origin-login.md).
- **The admin API is never exposed to the internet.** Only the console's server side calls
  it, over the internal network, with a short-lived access token issued by the `system`
  realm. See [ADR-0009](../adr/0009-console-bff.md).
- **The login app holds no secrets and has no database access.** If the Next.js server is
  compromised, the attacker gets no keys, no password hashes and no tokens. See
  [ADR-0013](../adr/0013-nextjs-containment.md).
- **Outbound network calls are rare and guarded.** Only `idp` (upstream IdPs, client
  `jwks_uri`) and `worker` (Resend, webhooks) make them, through an egress guard that blocks
  private and link-local addresses (SSRF protection).
- **Data services have no internet route** and are not published on host ports in
  production.

## Services at a glance

| Service | Public? | Talks to | Holds secrets | Phase |
|---|---|---|---|---|
| `caddy` | yes (443) | all apps | TLS keys | 0 |
| `idp` | via Caddy | Postgres, Valkey, upstream IdPs | signing keys (decrypted in memory), cookie keys, KEK | 1 |
| `login` | via Caddy | `idp` (internal) | none | 1 |
| `admin-api` | **no** | Postgres, Valkey | KEK (to encrypt secrets it writes) | 1 |
| `console` | via Caddy | `admin-api`, `idp` | its own OIDC client credential, session encryption key | 1 |
| `worker` | **no** | Postgres, Valkey, Resend, webhook targets | Resend API key, webhook signing keys | 1 |
| `demo-rp` | dev only | `idp` | test client credential | 1 |
| OpenFGA | **no** | Postgres | none | 4 (optional) |

Details per service: [services.md](services.md).

## Code structure (modules, not services)

The monorepo is split by **responsibility**, not by deployable. Most business logic lives in
packages so that `idp` and `admin-api` share the same rules for, for example, "what is a valid
password" or "how is a user disabled".

```mermaid
flowchart LR
    subgraph apps
      idp
      adminapi[admin-api]
      worker
      login
      console
    end
    subgraph packages
      domain
      db
      crypto
      egress
      contracts
      config
      logger
      ui
    end
    idp --> domain & db & crypto & egress & contracts & config & logger
    adminapi --> domain & db & crypto & contracts & config & logger
    worker --> domain & db & egress & config & logger
    login --> contracts & ui & config
    console --> contracts & ui & config
    domain --> crypto
    db --> crypto
```

Rules, enforced by `dependency-cruiser` in CI:

- `apps/*` may not import from other `apps/*`.
- `login`, `console`, `ui` may not import `db`, `crypto`, `domain` (frontend gets no server
  internals; this is how "the login app holds no secrets" is enforced in code).
- `domain` contains no I/O. `db` contains no business rules.
- `crypto` depends only on Node built-ins and vetted libraries (`argon2`, `jose`).
- Outbound HTTP from any app goes through `egress` (no direct `fetch` to user-supplied URLs).

## Cross-cutting concerns

| Concern | Where | Doc |
|---|---|---|
| Authentication flows | `idp`, `login` | [flows.md](flows.md) |
| Social login | `idp` broker module | [federation.md](federation.md) |
| MFA | `idp` + `login` | [mfa.md](mfa.md) |
| Data model | `packages/db` | [data-model.md](data-model.md) |
| Secrets and keys | `packages/crypto` | [../security/cryptography.md](../security/cryptography.md) |
| Logging, metrics, traces | `packages/logger`, OpenTelemetry | [deployment.md](deployment.md#observability) |
| Deployment | `infra/`, `compose*.yaml` | [deployment.md](deployment.md) |
| Threats | everywhere | [../security/threat-model.md](../security/threat-model.md) |
