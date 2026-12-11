# apps/admin-api — management API 🟡 (auth parts 🔴)

Internal-only REST API for realms, clients, users, roles, identity providers, keys, webhooks
and audit. Called only by the console's server side and by automation (service accounts). Never
routed by Caddy.

Read first: `docs/architecture/services.md#appsadmin-api--management-api-internal`,
`docs/adr/0009-console-bff.md`.

## Layout

```
src/main.ts         open-source entry: bootstrapAdminApi({ extensions: [] })
src/bootstrap.ts    composition root (ADR-0014), exported as @vrata/admin-api/bootstrap; one
                    listener :3001 (internal network only) started by @vrata/server-kit
src/app.module.ts   OpsModule at the root, global /v1 prefix, global guard
src/auth/           🔴 deny-by-default guard today; JWT guard (system realm, aud, acr) and
                    permission guard in B1.19
src/realms/ src/clients/ src/users/ src/identity-providers/ src/keys/ src/audit/
src/cli/            bootstrap and maintenance commands (`vrata admin …`)
```

## Local rules

- Until B1.19, `DenyUnlessPublicGuard` (global `APP_GUARD`) answers the uniform 401 for every
  route without `@Public()`; only `/healthz`, `/readyz`, `/metrics` are public. B1.19 replaces
  it; never remove it without that replacement.
- `/v1` is a global prefix (`configureAdminApiApp`); only the three ops routes are excluded
  (GET; Nest matches route templates at startup, case-insensitive, trailing slash ignored, so
  never declare another route named like them). The prefix is routing, not access control.
  A test lists every `@Public()` handler: adding one means changing that test on purpose. Forwarded headers are never trusted (`trustedProxyCidrs: []`).
- Every route has the JWT guard and a permission guard. Write operations require MFA
  (`acr` ≥ `vrata:loa:2`).
- Every query on tenant-owned data includes the realm the caller is allowed to manage; IDs in
  URLs are always re-checked against that realm (no IDOR).
- Secrets (client secrets, upstream IdP secrets) are accepted on write, encrypted, and never
  returned afterwards. Generated client secrets are returned exactly once.
- Responses are explicit DTOs from `@vrata/contracts`; never serialise DB rows.
- Every write produces an audit event with actor, target and outcome (no secret values).
- Versioned routes: `/v1/...`. Breaking changes need a new version.
- The OpenAPI document is generated from the contracts and checked into CI artifacts.
