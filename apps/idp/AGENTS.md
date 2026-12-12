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
src/authn/            password, TOTP, WebAuthn, recovery code, e-mail OTP verifiers
src/broker/           upstream IdP connectors (openid-client)
src/registration/     sign-up, e-mail verification, password reset
src/account/          account API (internal listener only)
src/security/         origin guard, rate limits, ALTCHA, egress client
src/audit/            audit writer usage
src/health/           health, readiness, metrics (internal listener only)
test/                 integration tests (Testcontainers)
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

## Commands

```bash
pnpm --filter @vrata/idp dev
pnpm --filter @vrata/idp test
pnpm --filter @vrata/idp test -t SEC-
```
