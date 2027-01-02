# Backend plan (phase by phase)

Each task has an ID (`B<phase>.<n>`), a suggested owner, acceptance criteria and the security
rules it implements. Turn tasks into GitHub issues with the same ID in the title. A task is
done when its acceptance criteria hold, tests exist, docs are updated, and the PR is merged.

**Owner key:** **M** = maintainer, **C** = any contributor, **M+C** = pair (a maintainer leads, a
contributor implements with review). 🔴 = red-zone code (security-critical, maintainer review
mandatory).
See [team-workflow.md](team-workflow.md) for zones.

---

## Phase 0 — Foundation

| ID | Task | Owner | Acceptance criteria |
|---|---|---|---|
| B0.1 | Monorepo skeleton: root `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `tsconfig.base.json`, `packages/tsconfig`, `packages/eslint-config`, Prettier, lefthook, commitlint | M+C | `pnpm build/lint/typecheck/test` run (empty) across workspace; lefthook pre-commit runs Prettier on staged files + gitleaks |
| B0.2 | `packages/config`: Zod env schema per service, `*_FILE` support, production guard against example values | M | Unit tests for missing var, bad URL, `*_FILE` read, example-value refusal (SEC-DATA-04) |
| B0.3 | `packages/logger`: pino JSON logger, request ID, redaction list, OpenTelemetry bootstrap (traces + metrics) | M+C | Test proves `password`, `token`, `code`, `authorization`, `cookie` never appear in output (SEC-DATA-03) |
| B0.4 | NestJS 12 skeletons for `idp` (two listeners :3000/:3010), `admin-api`, `worker`, each split into `bootstrap.ts` (exported) + thin `main.ts` ([ADR-0014](../adr/0014-extension-points.md)): Fastify adapter, global exception filter (no stack traces to clients), `@fastify/helmet`, request ID, graceful shutdown, `/healthz` `/readyz` `/metrics` on internal port | M | `pnpm docker:up` shows all healthy; public port returns 404 for health paths |
| B0.5 | Tests on real services: Postgres 18 and Valkey from Docker Compose, with the ACL of `pnpm dev:setup`, so only `vrata:*` keys work (`pnpm test:integration`, done). `packages/testing`: factories, `describeExtensionPointContract` (ADR-0014; open) | C | Example integration test passes in CI; a key without the `vrata:` prefix fails with `NOPERM` |
| B0.6 | Docker: Dockerfiles (Nest + Next), `compose.yaml` profiles, Caddy routing per [routing doc](../architecture/routing-and-origins.md), `pnpm dev:setup` (mkcert certs, `.env`, `.secrets/`) | M+C | Clean clone → one command → working stack on macOS/Linux/Windows (WSL2) |
| B0.7 | CI: `ci.yml`, `security.yml`, Renovate, dependency-cruiser rules, knip | M | All checks required on `main`; zizmor clean |
| B0.8 | `docs/contributing/*` verified by a newcomer following them from scratch | C | Their notes merged as doc fixes |
| B0.9 | `packages/extensions` ([ADR-0014](../adr/0014-extension-points.md)): `defineExtensionPoint`, registry (validated, frozen at boot), `license.state@1` (community default), `health.contributor@1`; dependency-cruiser rule: no I/O imports | M | Bootstrap fails on unknown point, version mismatch, two contributions to a single-cardinality point |

---

## Phase 1 — MVP

### Epic 1.1 — Crypto and data foundation

| ID | Task | Owner | Acceptance criteria | Rules |
|---|---|---|---|---|
| B1.1 🔴 | `packages/crypto`: `randomToken`, `sha256`, `safeEqual`, argon2id `hash/verify/needsRehash`, envelope `encrypt/decrypt` with AAD + key IDs, KEK loader | M | 100% branch coverage; fast-check properties (round-trip, tamper → throw, wrong AAD → throw); Stryker mutation score ≥ 90% | SEC-AUTH-01, SEC-DATA-01 |
| B1.2 🔴 | `packages/db` schema + first migration: `realms`, `users`, `password_credentials`, `totp_credentials`, `oidc_clients`, `signing_keys`, `oidc_payloads`, `email_tokens`, `roles`, `user_roles`, `audit_events` | M | Migration SQL reviewed; DB roles and grants created by init + migration; test that `vrata_idp` cannot `UPDATE audit_events` | SEC-DATA-02 |
| B1.3 | Seed script: realms `system` + `default`, dev clients `console` and `demo-rp`, demo users (dev only, refuses to run in production) | C | `pnpm db:seed` idempotent | — |
| B1.4 🔴 | Audit writer (hash chain) + `vrata audit verify` CLI | M+C | Tampering a row makes verify fail; concurrent inserts keep chain valid (advisory lock per realm) | SEC-DATA-05 |
| B1.5 🔴 | `packages/egress`: HTTP client wrapper (undici) resolving DNS itself, blocking private/loopback/link-local/metadata ranges (IPv4 + IPv6), re-checking every redirect, timeouts, max body size | M | Tests for `127.0.0.1`, `169.254.169.254`, `::1`, `fd00::/8`, decimal/octal IP tricks, DNS rebinding, redirect to private IP | SEC-NET-01 |

### Epic 1.2 — OIDC core (`apps/idp`)

| ID | Task | Owner | Acceptance criteria | Rules |
|---|---|---|---|---|
| B1.6 🔴 | `oidc-provider` adapter on `oidc_payloads` (`upsert`, `find`, `findByUid`, `findByUserCode`, `consume`, `destroy`, `revokeByGrantId`) | M | Adapter contract tests (run the same suite against an in-memory reference) | — |
| B1.7 🔴 | Provider factory per realm: issuer from config, Keycloak-style `routes`, `responseTypes: ['code']`, PKCE required, TTLs, cookie names/keys, `enabledJWA` allow-list, `clientBasedCORS`, custom `renderError`, `proxy` behind trusted proxy only, dev interactions disabled, DCR disabled; cache + invalidation via Valkey pub/sub (done: `realm.changed` through the outbox and the worker) | M | Tests: implicit/hybrid rejected; missing PKCE rejected; `plain` PKCE rejected; discovery issuer constant when `Host` changes | SEC-PROT-01..03, 07..10 |
| B1.8 🔴 | Signing keys: generate (RS256 + ES256) per realm, store encrypted, load into provider, publish JWKS, rotation state machine (`next → active → retired`), worker job | M | Rotation test: token signed before rotation still verifies; retired key removed after grace | SEC-PROT-08 |
| B1.9 🔴 | Clients from DB (decrypt secret), `first_party` flag skips consent; `findAccount` + claims (`openid`, `profile`, `email`) | M | Claims test per scope; unknown client → error without detail | — |
| B1.10 🔴 | Resource indicators: `vrata-admin-api` resource → JWT access tokens with `aud`, TTL 5 min; refresh token rotation and reuse detection verified | M | Test: reusing a rotated refresh token revokes the grant and writes an audit event; reusing an auth code revokes tokens | SEC-PROT-04..06 |

### Epic 1.3 — Interaction, registration, recovery

| ID | Task | Owner | Acceptance criteria | Rules |
|---|---|---|---|---|
| B1.11 🔴 | Interaction API: `GET details` (internal listener), `POST password`, `POST abort`, `POST consent`, `POST select-account`; Origin + JSON guard; uniform error codes | M | Enumeration test (status, body, timing within tolerance) for unknown vs known e-mail; CSRF tests | SEC-AUTH-03, SEC-SESS-03 |
| B1.12 🔴 | Rate limiting (`rate-limiter-flexible` on Valkey): per IP, per account, per pair; exponential backoff; ALTCHA challenge after threshold; argon2 concurrency semaphore + 128-char cap. Done: the proof of work is our own code after the ALTCHA scheme, and `apps/idp/src/interaction/load.test.ts` is the load test | M+C | Load test shows 503 + `Retry-After` instead of OOM; limits per [requirements](../security/requirements.md) | SEC-AUTH-04, 05 |
| B1.13 | Password policy in `packages/domain` (NFKC, length 15/8 rule, 128 max, blocklist of 100k common passwords bundled as a sorted file + binary search). Done: `packages/passwords/data` | C | Property tests; blocklist lookup < 1 ms | SEC-AUTH-02 |
| B1.14 🔴 | Registration + e-mail verification (uniform response, "someone tried to register" mail) | M+C | Flow tests; token single use; expired token rejected | SEC-AUTH-03, 06 |
| B1.15 🔴 | Password reset (30 min token, invalidates previous tokens, revokes sessions + refresh tokens, notification mail) | M+C | Tests for each bullet | SEC-AUTH-06, 07 |
| B1.16 🔴 | TOTP for the `system` realm: enrollment (confirm code), verification (±1 step, replay protection), `mfa` interaction prompt, `amr`/`acr` claims | M | Replay test; brute-force limit test; admin cannot complete login without TOTP | SEC-AUTH-11 |

### Epic 1.4 — Worker

| ID | Task | Owner | Acceptance criteria |
|---|---|---|---|
| B1.17 | E-mails (subscriber of `domain_events`, mints one-time e-mail tokens per ADR-0017): Resend over HTTP ([ADR-0020](../adr/0020-email-through-resend.md)), retries, backoff and dead state from the relay | C | Mailpit receives all four mail types in e2e |
| B1.18 | `maintenance` queue: outbox relay schedule, purge expired `oidc_payloads`, `email_tokens` and dispatched `domain_events`, schedule key rotation; nightly audit-chain verification stays the operator-scheduled `vrata audit verify` (the worker role does not read audit events) | C | Jobs idempotent; metrics exported |

### Epic 1.5 — Admin API (minimal)

| ID | Task | Owner | Acceptance criteria | Rules |
|---|---|---|---|---|
| B1.19 🔴 | Auth guard: JWT from `system` realm, `aud=vrata-admin-api`, MFA `acr` for writes; permission guard with fixed roles (`owner`, `admin`, `viewer`) | M | Tests: wrong realm, wrong aud, expired, no-MFA write → 401/403 | SEC-SESS-04 |
| B1.20 | Endpoints under `/v1` ([ADR-0016](../adr/0016-versioning-and-support.md)): clients (list/create/update/rotate secret — secret shown once), users (search/get/disable/enable/revoke sessions), audit (query), `GET /v1/capabilities` (features, license state) — Zod DTOs from `contracts`, OpenAPI document generated | M+C | Contract tests; OpenAPI published as CI artifact; CI fails on a breaking OpenAPI change against the last release (tool choice needs dependency approval) | — |
| B1.21 🔴 | Bootstrap CLI: `vrata admin bootstrap --email` → creates `system` admin, prints one-time enrollment link (24 h) for password + TOTP; refuses if an owner exists | M | No default credentials anywhere; link single use | SEC-AUTH-11 |

### Epic 1.7 — Domain events

| ID | Task | Owner | Acceptance criteria | Rules |
|---|---|---|---|---|
| B1.25 🔴 | Transactional outbox ([ADR-0017](../adr/0017-domain-events-outbox.md)): `domain_events` table + grants (incl. `INSERT`/`UPDATE` on `email_tokens` for `vrata_worker`), `withEvents` helper writing audit + domain event in one transaction, relay job (`FOR UPDATE SKIP LOCKED`), `events.subscriber@1`, event catalog v1 in `@vrata/contracts/events` (`user.created`, `user.registration_attempted`, `user.verification_requested`, `user.email_verified`, `user.password_reset_requested`, `user.password_changed`, `session.revoked`); worker mints e-mail tokens | M | Crash between commit and dispatch loses nothing (test kills the relay mid-batch); rolled-back transaction emits no event; duplicate delivery is idempotent; no secret or raw token in any event payload | SEC-DATA-03, SEC-DATA-05 |

### Epic 1.8 — Headless sign-in API ([ADR-0022](../adr/0022-headless-sign-in-api.md))

| ID | Task | Owner | Acceptance criteria | Rules |
|---|---|---|---|---|
| B1.26 🔴 | ADR-0022, rules SEC-API-01..07, threats A24–A27 | M | ADR accepted by the maintainer | — |
| B1.27 🔴 | Create an organization: `POST /v1/realms` and `GET /v1/realms` in admin-api (slug, display name, e-mail language, open registration or not, session limits; reserved slugs refused). Editing settings stays B3.1 | M | A new realm serves discovery with its own keys; a duplicate or reserved slug is refused; audit event | SEC-DATA-05 |
| B1.28 🔴 | Client flag `headless` (migration, contracts, admin-api): confidential clients only, never in `system` | M | Tests for each refused combination; off for existing clients | SEC-API-02 |
| B1.29 🔴 | Client authentication guard (refuses the `system` realm whatever the flag says) and `sign-in` with a password in idp; limits per client | M | Foreign realm, unknown client, wrong secret and missing flag answer the same; the code works only with the right client and verifier; false addresses of one client do not limit another | SEC-API-01, 03, 05, 07 |
| B1.30 🔴 | Second step: `auth_session`, `sign-in/totp`, `sign-in/totp/enroll` | M | No code without the second factor; `auth_session` of another client, expired, used or revoked is refused | SEC-API-04 |
| B1.31 🔴 | `register`, `verify-email`, `password-reset/*`; registered link pages per client, used by the worker. Split into B1.31a (endpoints) and B1.31b (links) | M+C | The user lands in the client's realm; uniform answers; a link never leads to an unregistered URL | SEC-API-01, 06, SEC-AUTH-03 |
| B1.32 | demo-rp shows the headless way next to the redirect; integration guide with CSRF, `iss`/`aud` checks and secret handling | C | e2e: register → verify → sign in → refresh → sign out without visiting a Vrata page | — |
| B1.33 🔴 | Sites use the API only ([ADR-0023](../adr/0023-sites-use-the-api-only.md)): no browser-facing endpoint outside `system`, no flag, no public clients, no consent, no branding; a client is a name, a secret and two pages | M+C | Every closed endpoint answers 404 in an organization; stored metadata cannot widen a client; the console still signs in | SEC-API-02, SEC-PROT-02, 03, SEC-WEB-04 |
| B1.34 🔴 | Organizations of customers ([ADR-0024](../adr/0024-self-service-organizations.md)): members and invitations, permission per realm in admin-api, registration for the console by invitation or open, mail with the invitation; the pages for it in the console | M+C | Tests for access to somebody else's organization on every route; the last owner stays; an invitation works for the invited verified address only | SEC-ORG-01, 02, 03 |

### Epic 1.6 — Quality gate

| ID | Task | Owner | Acceptance criteria |
|---|---|---|---|
| B1.22 | Security test suite complete for [P1] rules; coverage thresholds (crypto 100%, idp 85%) | M+C | `pnpm test -t SEC-` lists every [P1] ID |
| B1.23 | ZAP baseline + Trivy in CI against the e2e stack | C | No high/medium |
| B1.24 | Threat model review; release `v0.1.0-alpha` with signed images | M | Gate 1 checklist ticked |

---

## Phase 2 — Social login, MFA for everyone, account API

| ID | Task | Owner | Acceptance criteria | Rules |
|---|---|---|---|---|
| B2.1 🔴 | `identity_providers` table + admin endpoints (secret `_enc`, never returned) | M+C | Admin API tests | SEC-DATA-01 |
| B2.2 🔴 | Broker module: generic OIDC connector with `openid-client` (discovery via egress guard, PKCE, state, nonce, `iss` check), callback route | M | Tests with mock upstream (second Vrata realm) incl. state replay, wrong nonce, wrong issuer | SEC-AUTH-10 |
| B2.3 🔴 | Connectors: Google (`hd` option), Microsoft (tenant/issuer validation, never trust `email`), GitHub (numeric ID, verified primary e-mail) | M+C | Per-connector unit tests with recorded fixtures | SEC-AUTH-10 |
| B2.4 🔴 | Identity resolution + link policies (`manual`, `auto-verified-domain`, `never`), JIT provisioning, link/unlink rules | M | Pre-account-takeover test: attacker-registered e-mail cannot be linked by victim's Google login without proving control (and vice versa) | SEC-AUTH-10 |
| B2.5 🔴 | WebAuthn: registration + authentication ceremonies, passkey as 2FA and passwordless, user handle, counter handling, conditional UI options endpoint | M | Playwright virtual authenticator tests; challenge reuse rejected | SEC-AUTH-08 |
| B2.6 🔴 | TOTP for all realms, recovery codes, e-mail OTP fallback (realm option) | M+C | Replay, brute force, recovery code single use + alert | SEC-AUTH-08 |
| B2.7 🔴 | Realm MFA policy (`off/optional/required/phishing-resistant`), forced enrollment step, step-up via `acr_values`/`max_age`, `amr`/`acr` claims | M | Matrix test across policies × factors × requested acr | SEC-AUTH-08 |
| B2.8 🔴 | Account API (internal listener): profile, change e-mail (verify new address, notify old), change password, sessions list/revoke, factors CRUD, linked accounts, export (JSON), delete account | M+C | Recent-auth enforcement tests; notifications sent | SEC-AUTH-09, SEC-DATA-06 |
| B2.9 | Security notification e-mails (new sign-in from new device, factor added/removed, password changed, account linked) | C | Templates in 20 languages | SEC-AUTH-09 |
| B2.10 | Optional breached-password check (HIBP k-anonymity range API via egress guard, 1 s timeout, fail-open, realm setting) | C | Only the first 5 hex chars of SHA-1 leave the server (test) | SEC-AUTH-02 |
| B2.11 | Apple connector (ES256 client-secret JWT generation + rotation reminder) | M+C | Works against Apple sandbox once a developer account exists | — |
| B2.12 | OpenID Conformance Suite in CI (Basic OP, Config OP, RP-initiated logout plans) | M+C | Plans pass; failures triaged in issues | — |

---

## Phase 3 — Multi-realm platform

| ID | Task | Owner | Notes |
|---|---|---|---|
| B3.1 | Realm CRUD + settings schema (password/MFA policy, TTLs, registration on/off, allowed social providers) | M+C | provider cache invalidation on change. Done: name, picture, language of e-mails, registration (`PUT /v1/realms/{realm}`) |
| B3.2 🔴 | PostgreSQL row-level security on `realm_id` for `vrata_admin`; `SET LOCAL` per transaction | M | cross-realm leakage test suite |
| B3.3 | RBAC: realm roles, client roles, groups; claim mappers (roles → token claims, user attributes → claims) | M+C | Done: roles and groups of an organization, the claim `roles` ([ADR-0026](../adr/0026-roles-of-an-organization.md)), pictures ([ADR-0025](../adr/0025-object-storage-for-pictures.md)), changing users. Left: roles per application, other claims |
| B3.4 | Dropped: branding of hosted pages ([ADR-0023](../adr/0023-sites-use-the-api-only.md)) | — | |
| B3.5 | Per-realm e-mail templates (texts editable, structure fixed) | C | |
| B3.6 🔴 | Webhooks: subscriptions, HMAC-SHA256 signatures with timestamp, retries/backoff, dead-letter, delivery log, egress guard | M+C | SSRF test suite |
| B3.7 | Audit query API with filters, export to OTLP/syslog/HTTP | C | |
| B3.8 | Back-channel logout, admin session management | M | |
| B3.9 | Service accounts (client credentials + `private_key_jwt`) for automation | M | |
| B3.10 | Config-as-code: `vrata export`, `vrata plan`, `vrata apply` (CLI on top of admin-api, no secrets in exports) | M+C | round-trip test |
| B3.11 | Impersonation (optional): reason required, time-boxed, visible to the user, audited | M | ADR first |
| B3.12 | Retention policies per realm: audit events, dispatched domain events, expired sessions, inactive unverified users; purge jobs with metrics; documented defaults | C | purge is idempotent; audit chain stays verifiable after purge (anchors kept) |

---

## Phase 4 — Enterprise and differentiators (each needs an ADR first)

| ID | Feature | Notes |
|---|---|---|
| B4.0 🔴 | Enterprise foundations, **before any enterprise feature**: `NOTICE` names the Enterprise Licensor; `ee/apps/<app>` entry points composing core bootstrap + ee modules ([ADR-0014](../adr/0014-extension-points.md)); enterprise image builds; `ee/packages/license` verifying offline Ed25519 license keys and providing `license.state@1` ([ADR-0015](../adr/0015-license-keys.md)); console license page; follow-up ADR on enterprise console composition | open-source images verified to contain no `ee/` code; expired license never blocks sign-in (test) |
| B4.1 | Organizations (B2B): members, invitations, org roles, org claim in tokens | |
| B4.2 | Self-service SSO per organization (OIDC/SAML wizard, home realm discovery by e-mail domain, domain verification by DNS TXT) | |
| B4.3 🔴 | SAML 2.0 SP and IdP (`samlify`), XML signature wrapping tests | |
| B4.4 | SCIM 2.0 server (users, groups) | |
| B4.5 | LDAP/AD read-only federation (`ldapts`, LDAPS only) | |
| B4.6 🔴 | Actions: tenant TypeScript hooks (pre-registration, post-login, token claims) executed in a separate `actions-runner` service with `isolated-vm` limits (CPU, memory, no network by default) | separate service: security boundary |
| B4.7 | Keycloak import: realm export JSON → realms, clients, roles, users (verify PBKDF2 hashes, rehash with argon2id on login) | killer feature for adoption |
| B4.8 🔴 | Token Exchange (RFC 8693) incl. delegation for AI agents; OAuth for MCP servers (protected resource metadata, client ID metadata documents) | |
| B4.9 🔴 | DPoP, PAR, JAR, FAPI 2.0 security profile per realm | |
| B4.10 | Device Authorization Grant (RFC 8628) for CLIs and TVs | |
| B4.11 | Adaptive MFA: risk signals (new device, impossible travel, IP reputation lists), step-up decisions explainable in audit | |
| B4.12 | OpenFGA integration for fine-grained authorization checks API | |

## Phase 5 — Hardening

| ID | Task |
|---|---|
| B5.1 | External pentest + fixes |
| B5.2 | OpenID certification submission |
| B5.3 | `KeyProvider` for OpenBao/Vault transit and cloud KMS |
| B5.4 | Helm chart, HA guide, PodSecurity restricted, NetworkPolicies |
| B5.5 | Backup/restore automation and monthly restore test in CI |
| B5.6 | Load tests (k6) with published sizing guide; confirm or correct the targets in [enterprise readiness](../architecture/enterprise-readiness.md#non-functional-targets) |
| B5.7 | Upgrade test in CI: previous release with seeded data → migrations while the old version serves traffic → new version → e2e smoke ([ADR-0016](../adr/0016-versioning-and-support.md)) |
| B5.8 | Release branches, LTS line and backport process; support windows published |
| B5.9 | SLOs, Grafana dashboards and alert rules as code (sign-in availability, token latency, outbox lag, key age, refresh-token reuse) |
| B5.10 | Compliance pack: SOC 2 / ISO 27001 control mapping, security whitepaper, data-processing (DPA) template, subprocessor list |
