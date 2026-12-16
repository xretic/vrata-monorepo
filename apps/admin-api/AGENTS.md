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

## Authentication and permissions (B1.19)

- `src/auth/token.ts`: `createAdminTokenVerifier` (jose). Accepts only JWT access tokens of the
  `system` realm (`iss = adminIssuer`), `aud = vrata-admin-api`, `typ = at+jwt`, ES256, with
  `sub`, `exp`, `iat`, `jti`, `client_id`, `scope`. Keys: `loadPublicSigningKeys(db, 'system')`
  (public JWKs only, no network), cached 60 s; an unknown `kid` reloads at most every 30 s.
  Every JOSE failure is the same refusal; a key-store failure is an error (500), not a 401.
- `src/auth/admin.guard.ts`: `@AdminRoute(permission)` on every route (guard + declared
  permission; a guarded route without one is denied). Order: bearer token → verify → scope
  `admin` (else 403 `insufficient_scope`) → MFA for writes: `acr = vrata:loa:2` for any
  permission but `read` **and** for any method but GET/HEAD (else 401
  `insufficient_user_authentication`, `acr_values="vrata:loa:2"`, RFC 9470) → roles from the
  database on every request (`findAdminRoles`: active `system` users only), so disabling an
  admin works at once. Bodies are `unauthorized` / `forbidden`; reasons go in `WWW-Authenticate`.
- Permissions (`src/auth/permissions.ts`): `viewer` → read; `admin` → read, write;
  `owner` → read, write, manage_admins. They apply to every realm until RBAC (Phase 3).
- `GET /v1/me`: sub, roles, permissions and whether the token shows MFA.
- Without auth dependencies `createAdminApiApp` serves health only: no /v1 route exists without
  its guard.
