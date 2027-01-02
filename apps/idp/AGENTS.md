# apps/idp — identity provider 🔴

Public OpenID Provider: hosts one `oidc-provider` instance per realm, the interaction API used
by the login UI, registration/recovery, the social-login broker, and (internal listener) the
account API. Red zone: every change needs the lead maintainer's review.

Read first: `docs/architecture/services.md#appsidp--identity-provider-public`,
`docs/architecture/flows.md`, `docs/architecture/routing-and-origins.md`,
`docs/security/requirements.md`.

## Layout

```
src/main.ts           open-source entry: bootstrapIdp({ extensions: [] })
src/bootstrap.ts      reusable bootstrap (ADR-0014); public listener :3000, internal :3010
src/modules.ts        module graph per listener (public / internal)
src/http/             security headers, no-store, request logs, error filter, Nest logger
src/oidc/             provider factory, adapter, config, findAccount, claims, keys
src/interaction/      /realms/:realm/interaction/:uid/api/* controllers
src/headless/         /realms/:realm/api/v1/*: sign-in for the backends of sites (ADR-0022, ADR-0023)
src/authn/            password, TOTP, WebAuthn, recovery code, e-mail OTP verifiers
src/broker/           upstream IdP connectors (openid-client)
src/registration/     sign-up, e-mail verification, password reset
data/                 common and leaked passwords, shipped with the image
src/account/          account API (internal listener only)
src/security/         origin guard, rate limits, proof of work, egress client
src/audit/            audit writer usage
src/health/           health, readiness, metrics (internal listener only)
integration/          sign-in on real PostgreSQL (`pnpm test:integration`)
```

## Local rules

- `oidc-provider` is the protocol engine. Configure it; do not reimplement or bypass it.
  Look up every option in the docs of the installed version (`node_modules/oidc-provider/docs/README.md`).
- Configuration that must never change without an ADR: `responseTypes: ['code']`, PKCE
  required, dev interactions disabled, registration disabled, algorithm allow-list, issuer from
  `VRATA_PUBLIC_AUTH_URL`, cookie names/flags.
- Interaction endpoints: JSON only, `Origin` must equal `VRATA_PUBLIC_AUTH_URL`, interaction
  cookie must match `:uid`, uniform error bodies (`invalid_credentials`, `rate_limited`,
  `challenge_required`, `interaction_expired`).
- Expensive work (argon2) only after rate-limit checks, inside the hashing semaphore.
- The idp never sends e-mail and never mints e-mail tokens; it writes a domain event in the same
  transaction as the change (`withEvents`, ADR-0017) and the worker does the rest.
- Every authentication outcome (success, failure reason, MFA, lockout/backoff, token reuse)
  writes an audit event.
- No health/metrics/account routes on the public listener.

## OIDC layer (B1.7)

- `src/oidc/configuration.ts`: `buildProviderConfiguration` (the pinned options above, Keycloak
  routes, TTLs, cookie names, algorithm allow-list, no CORS for anybody (`mount.ts` refuses preflights and `Origin` at the endpoints for servers), a script-free `renderError` that shows the error code only).
  SEC-SESS-05: `ttl.Session` is a function of `SessionLimits` (oidc-provider re-saves the
  session on every use, so its TTL is the idle timeout; the absolute limit counts from
  `loginTs`): end users 14 days absolute, the `system` realm 30 minutes idle and 12 hours
  absolute, its refresh tokens too (counted from `authTime`, the sign-in). A TTL is at least one
  second and is renewed on use, so it cannot enforce the absolute limit alone: past it the login
  prompt's `session_expired` check asks for a new sign-in and refreshing answers
  `invalid_grant`. A second factor keeps the time of the sign-in (`login.ts`). Per realm:
  `settings.session` (`realmSession`), set when an organization is created; it also ends refresh tokens. In
  `system` it can only make the limits stricter.
- `src/oidc/registry.ts`: one provider per realm, cached; concurrent requests share one load;
  unknown realms and failed loads are not cached; `invalidate(realm?)` and an
  `InvalidationSource` for cross-instance invalidation. In production `src/oidc/invalidations.ts` listens
  on the Valkey channel `vrata:realm-changed`, where the worker passes on `realm.changed` from the outbox:
  a saved logo or a revoked key applies within seconds. Whoever changes a realm must write that event
  (scheduled key rotation does not: a new key is published long before it signs). A message marks a provider as
  outdated and never drops it; it is built again at most once a second (`minAgeMs`).
  Without Valkey or the worker each provider is still rebuilt after 60 s (`maxAgeMs`). A failed rebuild keeps serving the old provider, to concurrent requests
  too, and retries on the next request.
- `src/oidc/mount.ts`: an `onRequest` hook (before body parsing) hands
  `/realms/{realm}/.well-known/*` and `/realms/{realm}/protocol/openid-connect/*` to the realm's
  provider. It overwrites `Host` and every forwarded header from `VRATA_PUBLIC_AUTH_URL` and the
  trusted-proxy client address, so `provider.proxy = true` trusts nothing client-supplied
  (SEC-PROT-09). Everything else under `/realms` stays with Nest. It names the route for the
  request log (`nameRoute`, known paths only) and adds `realm` to the log context.
- `src/oidc/runtime.ts`: production wiring (idp database role, KEK keyring, `findRealmBySlug`,
  `ensureSigningKeys` + `loadSigningKeys`, `createOidcPayloadStore`, `findClient`, `findAccount`).
  `src/oidc/adapter.ts` turns a lost `consume` race (`AlreadyConsumedError`, the grant is already
  revoked) into `invalid_grant` and audits it as `token.reuse_detected`. `refuseNul` answers
  NUL characters (`state=%00`), which PostgreSQL cannot store, with a 4xx instead of a 500.
- `src/oidc/accounts.ts` (B1.9): `accountFinder` (claims `sub`, `email`, `email_verified`,
  `name`; the provider releases them by scope: `openid`, `email`, `profile`) and the read-only
  `Client` adapter. The console (`oidc_clients.first_party`) gets an implicit grant of
  exactly the requested scopes in `loadExistingGrant`, so nobody is asked for consent, also when a later
  request asks for more scopes, the old grant was revoked or it sends `prompt=consent` (needed
  for `offline_access`, so for a refresh token; `interactionPolicyWith` in `mfa.ts`). Signing out
  of the `system` realm revokes such grants too (`registry.ts`).
- **Realms without pages (B1.33, ADR-0023, SEC-API-02).** `realm-loader.ts` alone decides `signInPages`: true for
  `system`. Every other realm answers 404 at the authorization, pushed request and end-session endpoints
  (`API_REALM_PATHS` in `mount.ts` is an exact allow-list), at the interaction API and at the internal account and
  interaction routes. `siteClients` in `accounts.ts` builds the metadata of its clients from the ID, name and secret;
  what is stored in the row cannot widen it. In `system` only the client `console` exists for the idp. Tests: `src/oidc/api-realm.test.ts`.
- Revocation (SEC-AUTH-07): `users.sessions_revoked_at` marks the last "sign out everywhere"
  (password reset, admin revocation, disabling). `accountFinder` finds no account for a session
  (`loginTs`), authorization code or refresh token (`authTime`) of a sign-in up to that second: the
  code and token are `invalid_grant`, the session gets the login prompt (`session_revoked` check in
  `mfa.ts`, which also covers disabled users). Deleting the `oidc_payloads` rows alone let a
  request in flight write its session back. The password step records `login.ts` from before the
  check, read from the database's clock like the revocation itself, and compares the stored hash
  again after argon2 (`currentPasswordHash`), so a password checked before a reset never signs in
  after it. A revoked sign-in cannot start or confirm a TOTP factor either: `startTotpEnrollment`
  and `attemptTotp` get its `loginTs` and check it under a lock on the user row.
- Tokens (B1.10): resource indicators are on; `resourceServersFor(realm)` gives the `system`
  realm one server, `urn:vrata:admin-api` → JWT access tokens (`typ: at+jwt`, ES256,
  `aud: vrata-admin-api`, scope `admin`, 5 minutes), for first-party clients only
  (`firstPartyOnly`): a third-party client of the realm gets `invalid_target`. Other realms
  have none, so any resource
  is `invalid_target`; without a resource the access token is opaque (userinfo only). Refresh
  tokens rotate on every use. A reused refresh token or authorization code revokes the whole
  grant (`revokeGrantPolicy`) after an audit event `token.reuse_detected`; an audit failure is
  logged and never stops the revocation.
- Error pages of the provider name the request (`Request: …`), the ID that is in the log (F1.8).
- Open: provider pages that need scripts or cross-origin form posts (`form_post` response mode) are limited by
  the shared CSP `default-src 'none'; form-action 'self'`; relaxing it for those responses needs
  a reviewed decision.
- Sign-out (`src/oidc/logout.ts`, a `provider.use` middleware): oidc-provider's sign-out forms
  never reach the browser, because the CSP runs no script and Chrome applies `form-action` to the
  redirect after a form. Where the library would answer with one (`/logout`, or resuming a login
  as another user) the browser goes to the login app's `/account/logout`, and
  `POST …/logout/confirm` answers `{ redirectTo }` instead of a redirect, for the exact `Origin`
  only (SEC-SESS-03, besides the xsrf secret), and writes the audit event `user.logout`. Contract: routing-and-origins.md and
  `@vrata/contracts/links`. The page is `apps/login/src/_pages/logout`.

## Interaction API (B1.11)

For the `system` realm only (B1.33); any other realm gets 404.

- Public listener, `/realms/{realm}/interaction/{uid}/api/*` (`src/interaction/`): `password`,
  `totp/enroll`, `totp`, `register`. `JsonOriginGuard` requires `Origin` = `VRATA_PUBLIC_AUTH_URL` and
  `application/json` (SEC-SESS-03); the interaction cookie must name the `uid` in the path.
  Bodies and answers are the Zod contracts in `@vrata/contracts/interaction`: `{ redirectTo }` or
  `{ error }` with a fixed code.
- `password`: `src/authn/password.ts` verifies against a dummy argon2 hash when the account
  is unknown, so unknown e-mail, wrong password and disabled account answer the same
  `401 invalid_credentials` after the same work (SEC-AUTH-03); outdated hashes are rehashed
  (SEC-AUTH-01); passwords over 128 characters are refused before hashing (SEC-AUTH-05). Every
  attempt writes `user.login` (reason, client, address, never the typed e-mail); a success
  also sets `last_login_at`, in the same transaction.
- Internal listener: `GET /realms/{realm}/interaction/{uid}` returns the step to render
  (`InteractionDetails`), with the browser's interaction cookie forwarded by the login app.
- argon2 work (sign-in, registration, reset completion) runs through a per-instance
  `WorkLimiter` (`src/authn/work-limiter.ts`: 4 at a time, 32 waiting); beyond that the answer
  is 503 `rate_limited` with `Retry-After: 1` (SEC-AUTH-05, threat A15).
- After ten failures of an account or an address in an hour (also registrations and resets) a browser gets
  `403 challenge_required` with a proof of work to do (`src/security/challenge.ts`, SEC-AUTH-04). The answer is
  the same for unknown accounts and for known addresses, a try without a proof is not counted, the first
  request for one in an hour is in the audit log (`challenged`), and a proof works once, for that
  action and e-mail. Links from e-mails, second factors and the headless API are never asked.
- `src/interaction/load.test.ts` floods the sign-in with the production numbers: 503 and flat memory (B1.12).

## Headless sign-in API (B1.29–B1.31, B1.33, ADR-0022, ADR-0023)

- Public listener, `/realms/{realm}/api/v1/*` (`src/headless/`), called by the backend of a site with HTTP
  Basic `client_id:secret`. Contracts: `@vrata/contracts/headless`. Endpoints: `sign-in`,
  `sign-in/totp`, `sign-in/totp/enroll` (`headless.controller.ts`); `register`, `verify-email`,
  `password-reset/request`, `password-reset/complete` (`account.controller.ts`), which call the same services
  as the login pages and give the same answers.
- `HeadlessClientGuard` finds the client **inside the realm of the path** and checks its secret. Every
  failure is the same `401 invalid_client`: foreign realm, unknown client, wrong secret, client without a
  secret, unknown or `system` realm (SEC-API-01/02). A row that
  cannot be read or decrypted is a fault of ours and stays a 500. Handlers take the realm and the client
  from `@Site()` only, never from the path or the body. Requests with `Origin` are refused (SEC-API-07).
- `checkPassword` (`src/authn/password-step.ts`) is the one password step, shared with the interaction API:
  limits, argon2 under the work limiter, audit.
- `issueAuthorizationCode` builds a grant and a code with oidc-provider's own models. We never issue
  tokens here (SEC-API-03). Tests pin this behaviour: read them when oidc-provider is upgraded.
- `user_ip` is what the site says. With `site` set, `attempt-limits.ts` counts addresses per client, and all
  calls of a client together (100 per 10 seconds; known users and steps without argon2 have totals of their own, so
  that a flood of the public form does not lock them out); the limit per account stays shared, so that guesses do
  not multiply with the number of sites (SEC-API-05). Audit events carry `client_id` and `headless: true`
  (`RequestContext.headlessClientId` for those that `@vrata/db` writes).
- A due second factor answers `403 insufficient_authorization` with an `auth_session` and no code
  (SEC-API-04, `auth-session.ts`). It is a `HeadlessSession` row in `oidc_payloads`: 10 minutes, bound to the
  client, the account, the scope and the PKCE challenge, consumed once, deleted with the user's sessions.
  Its `signedInAt` goes to `attemptTotp`, which refuses a revoked sign-in under a lock. `enroll` works only
  when no factor existed at the password step.

## Rate limits (B1.12, SEC-AUTH-04)

- `src/security/attempt-limits.ts` holds every rule and number. Controllers ask it **before** argon2 and
  before anything that sends a mail; a refusal is `429 rate_limited` with `Retry-After`, the same for
  known and unknown accounts, because it counts what was typed.
- Sign-in: 5 failures per address and account, then pauses of 30 s that double up to 15 minutes; also 100
  failures an hour per address and per account, and 60 attempts a minute per address. An address from
  which the account signed in within the last 20 days skips the limit per account, so nobody can lock
  the user out. An attempt counts before the check, so parallel guesses gain nothing; a right password or
  a 503 gives it back.
- Registration, reset requests and one-time links (reset and verification together) have limits per pair,
  address and account or link.
- An IPv6 client counts as its /64 (`client-address.ts`). Keys are SHA-256 values.
- `valkey.ts`: counters live in Valkey, shared by all instances. Without Valkey each instance counts in its
  memory and logs a warning; sign-in goes on, so Valkey is not part of readiness.
- A refused flood writes the audit event `user.rate_limited` once or twice per window, not per request.
- On the internal listener the address is `X-Vrata-Client-Ip` from the login app's server
  (`forwardedClient`). Never read that header on the public listener (SEC-NET-04).

## Registration and e-mail verification (B1.14)

- `POST /realms/{realm}/interaction/{uid}/api/register` (public, same guard as sign-in): only
  when `realms.settings.registration.enabled` (closed by default, `@vrata/contracts/realm-settings`);
  otherwise `404 not_found`. The password must pass the realm policy (SEC-AUTH-02, length from
  `@vrata/domain`): `400 { error: 'weak_password', reason }`. Then it is hashed in every case
  and `registerUser` (`@vrata/db`) either creates an unverified user
  (`user.created` + `user.verification_requested`) or, for a taken e-mail, only records
  `user.registration_attempted` so the worker can tell the owner. Both answer
  `200 { result: 'check_inbox' }` (SEC-AUTH-03).
- In `system` registration is always on; unless `VRATA_CONSOLE_REGISTRATION=open` only an address with an open
  invitation gets an account (`isInvited`). Others get the same answer, also after hashing the password, and an audit event
  (SEC-ORG-03).
- `POST /realms/{realm}/account/verify-email` (internal listener, called by the login app with
  the token from the link and the password in the body): `verifyEmail` redeems the token once and sets
  `email_verified_at` with `user.email_verified`; any bad token answers `400 invalid_token`. The
  password must be the one of the account (SEC-AUTH-12, `src/registration/verify-email.ts`), otherwise
  `401 invalid_credentials` and the link stays usable: the page offers a password reset instead.
- Realm settings are parsed when the realm loads; invalid stored settings stop the realm from
  loading instead of falling back to defaults.
- `loadCommonPasswords` (`@vrata/passwords`) reads `data/common-passwords.txt` of that package (source, licence and how to update it:
  `data/README.md`) and adds `withPatterns` (repeats and runs, `@vrata/domain`). Without the complete
  file the idp does not start.

## Pictures and roles of users (ADR-0025, ADR-0026)

- `GET /realms/{realm}/avatars/{name}` (`src/avatars/`): public, cached for a day, `404` in `system`. The one address of an
  organization that is meant for a browser.
- Claims: `picture` with the scope `profile`, `roles` (names, from the strongest, with the roles inside) with the scope
  `roles`. The roles are read only when they are asked for.

## Password reset (B1.15)

Internal listener, called by the login app's server:

- `POST /realms/{realm}/account/password-reset/request` `{ email }`: always
  `200 { result: 'check_inbox' }` (SEC-AUTH-03). For an active user, `requestPasswordReset`
  emits `user.password_reset_requested` and the worker mints the 30-minute token (a newer
  request invalidates the older link); unknown and disabled addresses leave only a failure audit
  event, without the typed e-mail.
- `POST /realms/{realm}/account/password-reset/complete` `{ token, password }`: the realm policy
  is checked first (`400 weak_password`, without spending the token); then
  `completePasswordReset` redeems the token once (SEC-AUTH-06), refuses the current password
  (`weak_password` / `same_as_previous`, rolled back so the link still works), stores the new
  hash, marks the address verified, deletes every `oidc_payloads` row of the user in the realm
  (sessions, grants, codes, access and refresh tokens) and emits `user.password_changed` (the
  worker sends the notice) and `session.revoked` (SEC-AUTH-07). MFA factors stay, except on an account
  whose address was never confirmed (SEC-AUTH-12).
- Limits: JWT access tokens for admin-api (5 minutes) cannot be recalled and expire on their own.

## Second factor: TOTP (B1.16)

- `src/oidc/mfa.ts`: an `mfa` prompt between `login` and `consent` (oidc-provider's
  interaction policy). It is due when the session's `amr` has no `otp` and the user has a
  confirmed factor (`mfa_required`), or has none while the realm requires MFA or the client
  sent `acr_values=vrata:loa:2` (`mfa_enrollment_required`). The `system` realm always requires
  it: the loader sets it and `buildProviderConfiguration` refuses a system realm without it
  (SEC-AUTH-11).
- Interaction API: `POST …/api/totp` `{ code }` (spaces dropped) checks the code for the account
  the password step signed in, then records `login` with `amr: ['pwd', 'otp']`,
  `acr: 'vrata:loa:2'`; wrong code `401 invalid_credentials`, locked `429 rate_limited`.
  `POST …/api/totp/enroll` (only with `mfa_enrollment_required`) returns the new secret once,
  as base32 and as an `otpauth://` URI for the QR code; the first valid code confirms it.
  The password step records `amr: ['pwd']`, `acr: 'vrata:loa:1'`.
- Codes: `@vrata/crypto` (RFC 6238, window ±1); storage, replay protection, the 5-per-15-minutes
  limit per user and the audit events: `attemptTotp` in `@vrata/db`.
- ID tokens always carry `acr` and `amr` (released with the `openid` scope).
- Known limits: after the password step the provider session already names the account with
  `amr: ['pwd']`; the `mfa` prompt stops every authorization from completing until a code is
  given, but future account pages must check `acr` themselves. JWT access tokens for a resource
  server carry `acr` and `amr` (`extraTokenClaims`, B1.19); admin-api requires
  `acr = vrata:loa:2` for writes. Recovery codes and passkeys are Phase 2, so a user
  who loses the authenticator needs an administrator.

## Commands

```bash
pnpm --filter @vrata/idp dev
pnpm --filter @vrata/idp test
pnpm --filter @vrata/idp test -t SEC-
```
