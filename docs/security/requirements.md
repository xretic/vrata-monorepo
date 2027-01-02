# Security requirements (hard rules)

These rules are **not suggestions**. Each has an ID. Code that implements a rule references
the ID in a comment; each rule has at least one automated test whose name contains the ID
(for example `it('SEC-AUTH-03: same response for unknown e-mail', …)`), so
`pnpm test -t SEC-` runs the security suite.

Sources: OWASP ASVS 5.0, OAuth 2.0 Security Best Current Practice (RFC 9700), OAuth 2.0 for
Browser-Based Applications (BCP draft), NIST SP 800-63B-4, OpenID Connect Core.
Changing a rule requires an ADR and a code-owner review.

Legend: **[P1]** = must hold from Phase 1, **[P2]** = from Phase 2, and so on.

## Protocol (OAuth 2.1 / OIDC)

| ID | Rule |
|---|---|
| SEC-PROT-01 [P1] | Only `response_type=code`. Implicit and hybrid flows are disabled. ROPC (password grant) does not exist. |
| SEC-PROT-02 [P1] | PKCE is required for **all** clients, `S256` only. Every client is confidential: there are no public clients ([ADR-0023](../adr/0023-sites-use-the-api-only.md)). |
| SEC-PROT-03 [P1] | `redirect_uri` and `post_logout_redirect_uri` are compared by exact string match. No wildcards. Only the console has them; clients of other realms have none and cannot get any. |
| SEC-PROT-04 [P1] | Authorization codes live ≤ 60 seconds and are single use; reuse revokes tokens issued from that code. |
| SEC-PROT-05 [P1] | Refresh tokens rotate on every use; presenting a consumed refresh token revokes the whole grant and writes an audit event. |
| SEC-PROT-06 [P1] | Access tokens are JWT (RFC 9068 profile) with explicit `aud` (resource indicators, RFC 8707) and TTL ≤ 10 minutes. |
| SEC-PROT-07 [P1] | The authorization response includes `iss` (RFC 9207). |
| SEC-PROT-08 [P1] | Signing algorithms allow-list: `RS256`, `PS256`, `ES256`, `EdDSA`. `none` and `HS*` are never used for ID tokens or access tokens issued by Vrata. |
| SEC-PROT-09 [P1] | The issuer comes from configuration, never from the `Host` or `X-Forwarded-Host` header. |
| SEC-PROT-10 [P1] | Dynamic client registration is disabled. Clients are created by admins only. |
| SEC-PROT-11 [P1] | Introspection and revocation require client authentication. |
| SEC-PROT-12 [P4] | DPoP (RFC 9449) and PAR (RFC 9126) supported; realms can require them (FAPI 2.0 profile). |

## Authentication

| ID | Rule |
|---|---|
| SEC-AUTH-01 [P1] | Passwords hashed with argon2id, parameters at or above `m=64 MiB, t=3, p=1`; PHC string stored; rehash on login when parameters change. |
| SEC-AUTH-02 [P1] | Password policy follows NIST SP 800-63B-4: minimum 15 characters when the password is the only factor (realms may lower to 8 only if MFA is required); maximum at least 64 (we accept up to 128); all Unicode accepted, NFKC-normalised; no composition rules; checked against a blocklist of common and breached passwords; no periodic expiry. |
| SEC-AUTH-03 [P1] | Login, registration and reset responses do not reveal whether an account exists: same status, same body, comparable timing (verify against a dummy hash when the user is unknown). |
| SEC-AUTH-04 [P1] | Rate limits: per IP, per account and per (IP, account). Failed attempts trigger exponential backoff and, after a threshold, a proof-of-work challenge (the ALTCHA scheme; not on the headless API, see SEC-API-05). Hard account lockout is not used (it enables denial of service against users). |
| SEC-AUTH-05 [P1] | argon2 work is bounded by a per-process concurrency limit; saturation returns 503 with `Retry-After`. Input passwords longer than 128 characters (after normalisation) are rejected before hashing. |
| SEC-AUTH-06 [P1] | E-mail verification and reset tokens: 256-bit random, stored as SHA-256 hash, single use, TTL 24 h / 30 min. Worth nothing once the user has another address than the one the mail went to. |
| SEC-AUTH-07 [P1] | Password reset revokes all sessions and refresh tokens of the user and sends a notification e-mail. |
| SEC-AUTH-08 [P2] | MFA factors and rules as specified in [mfa.md](../architecture/mfa.md); TOTP codes cannot be replayed; WebAuthn challenges are single use and expire in 5 minutes. |
| SEC-AUTH-09 [P2] | Sensitive account actions require recent authentication (≤ 5 minutes) and send a notification. |
| SEC-AUTH-10 [P2] | Social login follows [federation.md](../architecture/federation.md): identity keyed by `(provider, subject)`; no auto-linking by e-mail unless the provider is authoritative and the admin enabled it. |
| SEC-AUTH-11 [P1] | The `system` realm requires MFA for all users. No default administrator exists; the first admin is created by a CLI that prints a one-time enrollment link. |
| SEC-AUTH-12 [P1] | An e-mail address is confirmed only with the link **and** the password of the account, so its owner never confirms an account that somebody else prepared. A password reset of an account whose address was never confirmed also removes its second factors. |

## Headless sign-in API ([ADR-0022](../adr/0022-headless-sign-in-api.md), [ADR-0023](../adr/0023-sites-use-the-api-only.md))

| ID | Rule |
|---|---|
| SEC-API-01 [P1] | Every call authenticates a confidential client with its secret. The realm of the call is the realm of that client; an identifier in the request never selects or changes it. A client of another realm, an unknown client, a wrong secret and a client without a secret get the same `401 invalid_client`, before any other work. |
| SEC-API-02 [P1] | The API is the only way into a realm other than `system`: such a realm answers `404` at every address meant for a browser (authorization, pushed request, end session, interaction API, account pages), except for the pictures of its users (SEC-FILE-03), and its clients have no redirect URIs. The `system` realm has pages and no such API, and its clients are not managed through admin-api. |
| SEC-API-03 [P1] | The API never returns tokens. A finished sign-in gives an authorization code (SEC-PROT-04) bound to the client and to a required `S256` PKCE challenge; only the token endpoint issues tokens. |
| SEC-API-04 [P1] | A sign-in that needs a second factor gives no code before it is complete. The `auth_session` between the steps is 256-bit random, lives ≤ 10 minutes, is bound to realm, client, account and PKCE challenge, and ends when the user's sign-ins are revoked. |
| SEC-API-05 [P1] | The user's address sent by a site is used only for limits and the audit log. Limits per address are counted per client, so a site that sends false addresses affects no other client; each client also has a total limit. |
| SEC-API-06 [P1] | Links in e-mails lead to a site only at an exact `https` URL that an administrator registered for the client, never at one from a request. |
| SEC-API-07 [P1] | Requests with an `Origin` header are refused and no CORS headers are sent: the client secret does not belong in a browser. |

## Organizations in the console ([ADR-0024](../adr/0024-self-service-organizations.md), [ADR-0026](../adr/0026-roles-of-an-organization.md))

| ID | Rule |
|---|---|
| SEC-ORG-01 [P1] | An account in `system` has no rights by itself. Every request is checked for the realm of its path: the caller's role as an operator, or their roles in that organization, read from the database. An organization they have nothing to do with answers `404`. Members and invitations take `manage_members`, which is checked again when the change is made. The last active owner cannot be removed or demoted. |
| SEC-ORG-02 [P1] | An invitation counts only for a signed-in person whose verified address is the invited one, once and for 7 days. It holds no secret, its answer does not say whether the address has an account, and it is worth nothing once its sender may not invite any more: removed, demoted or disabled. |
| SEC-ORG-03 [P1] | Registration for the console is by invitation, and only operators create organizations, unless the installation sets `VRATA_CONSOLE_REGISTRATION=open`. Then everybody whose address is confirmed creates them too: our mails name an owner by that address. An address without an invitation gets the uniform answer and no mail. |
| SEC-ORG-04 [P1] | Whoever changes, moves, deletes, gives or takes a role, or manages a person or a user who has one, stands above it. Nobody passes on a permission that they lack, by whatever way, and nothing at their own height or above changes. Checked in the transaction of the change. |

## Files of others ([ADR-0025](../adr/0025-object-storage-for-pictures.md))

| ID | Rule |
|---|---|
| SEC-FILE-01 [P1] | An uploaded picture is a PNG, JPEG or WebP by its first bytes, within limits of size and pixels; the name and type that came with it count for nothing. No SVG. It is sent with its real type, `nosniff` and a CSP that allows nothing. |
| SEC-FILE-02 [P1] | Our code makes every name in the storage, from 256 random bits. A name from a request reaches the storage only in that form, so none leads out of its folder. |
| SEC-FILE-03 [P1] | A picture is found only by its name, in the realm of the path. Those of the people of the console are never public. |

## Sessions, cookies, CSRF

| ID | Rule |
|---|---|
| SEC-SESS-01 [P1] | Cookies as specified in [routing-and-origins.md](../architecture/routing-and-origins.md#cookies): `Secure`, `HttpOnly`, `__Host-` where possible, explicit `SameSite`. |
| SEC-SESS-02 [P1] | Session identifiers rotate after authentication and after privilege change. |
| SEC-SESS-03 [P1] | State-changing endpoints verify `Origin`; interaction API accepts only `application/json`. |
| SEC-SESS-04 [P1] | Tokens never reach browser JavaScript in first-party apps (console, account): BFF pattern. |
| SEC-SESS-05 [P1] | Sessions have idle and absolute timeouts configurable per realm (defaults: idle 30 min for `system`, 14 days absolute for end users). |

## Web security (login, console, account)

| ID | Rule |
|---|---|
| SEC-WEB-01 [P1] | Strict CSP with per-request nonce: `default-src 'self'; script-src 'self' 'nonce-…' 'strict-dynamic'; style-src 'self' 'nonce-…'; img-src 'self' data:; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'; object-src 'none'`. |
| SEC-WEB-02 [P1] | Headers: HSTS (2 years, includeSubDomains, preload), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` on auth pages, `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`, minimal `Permissions-Policy` (allow `publickey-credentials-get/create` for self). |
| SEC-WEB-03 [P1] | Auth pages and API responses: `Cache-Control: no-store`. Only pictures may be cached (ADR-0025). |
| SEC-WEB-04 [P1] | No `dangerouslySetInnerHTML` (lint rule). Our pages have no branding, custom CSS or custom JavaScript; what they show of an organization is text. |
| SEC-WEB-05 [P1] | Next.js: no Server Actions or route handlers that make authentication decisions in `login`; `login` has no secrets except as listed in [services.md](../architecture/services.md). Next.js and React are patched within 48 h of a security release. |
| SEC-WEB-06 [P1] | Open redirect protection: internal `returnTo` accepts only allow-listed relative paths. |

## Data and secrets

| ID | Rule |
|---|---|
| SEC-DATA-01 [P1] | Recoverable secrets are envelope-encrypted (AES-256-GCM, per-record data key, KEK outside the DB, key ID stored with ciphertext) — see [cryptography.md](cryptography.md). |
| SEC-DATA-02 [P1] | Apps connect with least-privilege DB roles; `audit_events` is insert-only for apps. |
| SEC-DATA-03 [P1] | No secrets in logs, traces, error messages, URLs, job payloads or domain-event payloads (ADR-0017). Logger redaction list is tested. |
| SEC-DATA-04 [P1] | Secrets in production come from files (`*_FILE`), not environment variables; config validation refuses default or example values outside development. |
| SEC-DATA-05 [P1] | Audit events for every authentication outcome and every admin write; hash-chained. |
| SEC-DATA-06 [P2] | Users can export and delete their data (GDPR Art. 15, 17, 20). |

## Network and infrastructure

| ID | Rule |
|---|---|
| SEC-NET-01 [P1] | Outbound HTTP only through the egress guard: blocks private, loopback, link-local, multicast and metadata addresses after DNS resolution (and on every redirect); enforces timeouts and response size limits. Only exception: the OTLP exporters in `@vrata/logger`, whose endpoint comes solely from `OTEL_EXPORTER_OTLP_ENDPOINT` (operator configuration validated by `@vrata/config`); a telemetry target set by a tenant or a request must go through the guard. |
| SEC-NET-02 [P1] | admin-api and internal listeners are unreachable from the edge; Postgres and Valkey are on an `internal` network. |
| SEC-NET-03 [P1] | Containers run as non-root with read-only root filesystem, all capabilities dropped, `no-new-privileges`. |
| SEC-NET-04 [P1] | Forwarded headers are trusted only from the reverse proxy network. |

## Supply chain and process

| ID | Rule |
|---|---|
| SEC-SUP-01 [P0] | Lockfile committed; installs use `--frozen-lockfile`; pnpm `minimumReleaseAge` ≥ 3 days, `trustPolicy: no-downgrade`, `strictDepBuilds`, explicit `allowBuilds`. |
| SEC-SUP-02 [P0] | GitHub Actions pinned by commit SHA, default `permissions: {}`, checked by `zizmor`. |
| SEC-SUP-03 [P0] | CI runs CodeQL, secret scanning (gitleaks), dependency audit (osv-scanner), container scan (Trivy), OpenSSF Scorecard. |
| SEC-SUP-04 [P1] | Release images are signed (cosign) and ship with SBOM and provenance. |
| SEC-SUP-05 [P0] | Changes under red-zone paths (see [CODEOWNERS](../../.github/CODEOWNERS)) need code-owner approval; branch protection requires CI green and signed commits. |
| SEC-SUP-06 [P0] | New runtime dependencies need a justification in the PR (what it does, maintenance, downloads, install scripts) and review. |
