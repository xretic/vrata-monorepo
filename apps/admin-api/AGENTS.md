# apps/admin-api — management API 🟡 (auth parts 🔴)

Internal-only REST API for realms, clients, users, roles, identity providers, keys, webhooks
and audit. Called only by the console's server side and by automation (service accounts). Never
routed by Caddy.

Read first: `docs/architecture/services.md#appsadmin-api--management-api-internal`,
`docs/adr/0009-console-bff.md`.

## Layout

```
src/main.ts         open-source entry: bootstrapAdminApi({ extensions: [] })
src/bootstrap.ts    listener :3001 (internal network only), routes under /v1, health unprefixed
src/auth/           🔴 JWT guard (system realm, aud, acr), permission guard
src/realms/ src/clients/ src/users/ src/identity-providers/ src/keys/ src/audit/
src/cli/            operator CLI (`vrata …`, bin of this package): `audit verify` (B1.4)
```

## Local rules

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
