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
src/bootstrap.ts      composition root (ADR-0014), exported as @vrata/idp/bootstrap
src/core/             singletons shared by both listeners (config, logger, registry, lifecycle)
src/public/           module graph of the public listener :3000 (behind Caddy)
src/internal/         module graph of the internal listener :3010 (never routed by Caddy)
src/http/             Fastify options, helmet, no-store, errors, request ID and log line, @Public()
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
- No health/metrics/account routes on the public listener. Each listener is its own NestJS
  application (`PublicModule`, `InternalModule`): a controller exists on a listener only if
  that listener's module registers it, so never add internal controllers to `PublicModule`.
- Error responses are `{ "error": "<code>", "request_id": "<id>" }` from
  `UniformErrorFilter` (and from `frameworkErrors` for URLs the router rejects before any
  hook); never put exception messages, stacks or parser details in a response.
- Never put secrets in exception messages: 5xx errors are logged with their message, and
  redaction only catches sensitive keys and token-shaped strings, not free text.
- `fastify` is pinned to the exact version `@nestjs/platform-fastify` depends on; update both
  together, or two copies end up in the tree.
- Fastify request logging stays off (it logs raw URLs with query strings). Instead
  `request-context.ts` logs one `request completed` line per request with the route template,
  status and duration (probes at `debug`).
- Request IDs (`request-id.ts`): the idp makes every ID itself (boot time + one counter for
  both listeners) and never reads `X-Request-Id` from the request: Caddy forwards a client's
  header unchanged today. Caddy setting the header and the idp trusting it from the proxy
  come together in B0.6. Responses carry the ID in `X-Request-Id` (except Fastify's own 503
  while closing), and every log line written during the request has `request_id`.
- Create pooled clients (database, Valkey) at startup, never lazily inside a request: they
  would carry that request's log context into callbacks of later requests.
- `/readyz` asks every `health.contributor@1` (2 s timeout each; a throw, hang or bad answer is
  `down`; concurrent probes share one run): `degraded` stays 200, `down` or draining is 503,
  and draining answers without running the checks.
- `/metrics` serves `telemetry.scrapeMetrics()` from `@vrata/logger` (Prometheus text format,
  works without an OTLP endpoint); its request line is logged at `debug`, like the probes.
- A route without an auth guard carries `@Public()` and a comment saying why.

## Commands

```bash
pnpm --filter @vrata/idp build && pnpm --filter @vrata/idp start   # host-mode dev with hot reload: B0.6
pnpm --filter @vrata/idp test
pnpm --filter @vrata/idp exec vitest run -t SEC-   # SEC- tests only; coverage needs the full run
```
