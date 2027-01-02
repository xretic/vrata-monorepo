# Services

Five deployables, one codebase. Each section lists responsibility, interfaces, data access,
and what the service must **not** do. Why five and not one or fifteen:
[ADR-0002](../adr/0002-modular-monolith.md).

---

## `apps/idp` — identity provider (public)

**Responsibility.** Everything on the authentication hot path.

- Hosts one `oidc-provider` instance per realm (created lazily, cached, rebuilt when realm
  config or keys change).
- API for the backends of sites, the only way into a realm other than `system`
  ([ADR-0023](../adr/0023-sites-use-the-api-only.md)).
- Interaction API used by the login UI of the `system` realm: verify password, MFA challenges.
- Registration, e-mail verification, password reset (token issue and redemption).
- Social login broker: redirects to upstream IdPs and handles callbacks (Phase 2).
- Account API on the internal listener: profile, sessions, MFA devices, linked accounts
  (Phase 2).
- Writes audit events and domain events (transactional outbox,
  [ADR-0017](../adr/0017-domain-events-outbox.md)) in the same transaction as each change.
  **Does not send e-mail or mint e-mail tokens itself**; the worker reacts to the events.

**Modules (NestJS).**

```
src/
  main.ts                    two listeners: public :3000, internal :3010
  oidc/                      provider factory, adapter, config, findAccount, claims, keys
  interaction/               controllers for /interaction/:uid/api/*
  headless/                  /api/v1/*: sign-in for the backends of sites (ADR-0022)
  avatars/                   pictures of the users of a site (ADR-0025)
  authn/                     password, TOTP, WebAuthn, recovery codes, e-mail OTP verifiers
  broker/                    upstream IdP connectors (openid-client)
  registration/              sign-up, e-mail verification, password reset
  account/                   internal account API
  security/                  rate limits, CSRF/origin guard, egress guard, proof of work
  audit/                     audit event writer
  health/                    /healthz, /readyz, /metrics (internal listener only)
```

**Data.** Read/write: users, credentials, federated identities, oidc payloads, e-mail tokens,
audit events (insert only). Read: realms, clients, identity providers, signing keys.
Database role: `vrata_idp` (see [data-model](data-model.md#database-roles)).

**Must not.** Expose management operations; trust the `Host` header; make outbound calls
except through the egress guard; log secrets, tokens, codes or passwords.

---

## `apps/login` — hosted login and account UI (public)

**Responsibility.** Presentation only, for the `system` realm: the people who use the console. Renders sign-in, MFA,
password reset, error and logout pages. Sites build their own
([ADR-0023](../adr/0023-sites-use-the-api-only.md)).

**Talks to.** The browser calls `idp`'s interaction API directly (same origin). The Next.js
server calls `idp`'s internal listener to fetch interaction details for server rendering and
to proxy the account API (BFF).

**Secrets.** Only the account-portal OIDC client credential and its session encryption key
(Phase 2). No database, no signing keys, no KEK.

**Must not.** Contain authentication decisions (the idp decides); import `packages/db`,
`packages/crypto` or `packages/domain` (enforced by dependency-cruiser); use Server Actions
for authentication steps; render HTML from realm configuration without sanitising.

---

## `apps/admin-api` — management API (internal)

**Responsibility.** CRUD and operations for realms, clients, users, roles, identity
providers, signing keys, webhooks, audit queries. Bootstrap CLI for the first administrator.

**AuthN/AuthZ.** Every request carries an access token from the `system` realm with
`aud = vrata-admin-api` (requested with the resource indicator `urn:vrata:admin-api`, scope
`admin`; RFC 8707 requires an absolute URI, so the indicator is a URN while the audience keeps
the short name). The API validates signature (JWKS of the `system` realm, cached),
`iss`, `aud`, `exp`, and requires `acr` to indicate MFA for any write. Permissions are
checked for the realm of the path: the caller's role as an operator, which counts everywhere, or their
roles in that organization ([ADR-0024](../adr/0024-self-service-organizations.md),
[ADR-0026](../adr/0026-roles-of-an-organization.md)). How high the caller stands is checked with the change itself.
Pictures go to the object storage ([ADR-0025](../adr/0025-object-storage-for-pictures.md)). In Phase 4 the permission checks can be
delegated to OpenFGA.

**Data.** Database role `vrata_admin`: broad rights on configuration tables, read on audit,
**no** `UPDATE`/`DELETE` on `audit_events`, no access to `oidc_payloads` except revoking
grants via a security-definer function.

**Must not.** Be reachable from the internet; accept tokens from non-`system` realms; return
secrets after creation (client secrets are shown once).

---

## `apps/worker` — background jobs (internal)

**Responsibility.** The outbox relay ([ADR-0017](../adr/0017-domain-events-outbox.md)): it
reads undispatched `domain_events` and hands them to subscribers. The first one sends the e-mails
(verification and password reset, for which the worker mints the one-time token, taken address,
password changed, MFA changed, invitation to an organization) through Resend
([ADR-0020](../adr/0020-email-through-resend.md)); the relay repeats what failed. BullMQ queues:

| Queue | Jobs | Phase |
|---|---|---|
| `maintenance` | outbox relay schedule, purge expired `oidc_payloads`, e-mail tokens and dispatched domain events, key rotation schedule | 1 |
| `webhooks` | signed event delivery with retries and backoff | 3 |
| `audit-export` | stream audit events to SIEM (syslog/OTLP/HTTP) | 3 |

**Must not.** Make outbound HTTP calls except through the egress guard (webhooks are the
classic SSRF vector); retry forever (dead-letter after N attempts); include secrets in job
payloads (jobs carry IDs, the worker loads what it needs).

---

## `apps/console` — admin console (public UI, private data)

**Responsibility.** Admin UI. It is a **confidential OIDC client** of the `system` realm and
a **backend-for-frontend**: the browser holds only an opaque session cookie; access and refresh
tokens live in Valkey (encrypted) and are attached server-side when calling `admin-api`.

**Must not.** Send tokens to the browser; call `admin-api` from client components; cache
admin API responses in shared caches.

---

## `apps/demo-rp` — demo relying party (dev and CI only)

A tiny Next.js app that signs in through Vrata using `openid-client` with authorization code
plus PKCE. Used by Playwright end-to-end tests and as living documentation of how to integrate.
Never deployed in production compose files.

---

## Optional / later services

| Service | Why it would be separate | Phase |
|---|---|---|
| OpenFGA | Relationship-based authorization (Zanzibar model) is a hard problem with a mature open-source server; reuse it rather than build | 4 |
| `scim` | Only if SCIM traffic patterns differ enough from admin-api; start as a module of admin-api | 4 |
| `actions-runner` | Sandboxed execution of tenant-supplied TypeScript hooks; must be isolated from idp memory | 4 |

A module becomes a separate service only if at least one is true: it needs a different
security boundary, a different scaling profile, or a different failure domain. "It feels
cleaner" is not on the list.
