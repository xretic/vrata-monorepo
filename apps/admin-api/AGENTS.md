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
src/audit/          anchors of the audit log: logged at start and hourly, read by `audit verify --anchors`
src/cli/            operator CLI (`vrata …`, bin of this package): `audit verify`, `admin bootstrap`, `keys`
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
- `openapi.json` is generated from the contracts (`src/openapi.ts`). A new or changed route needs an
  entry there and `pnpm --filter @vrata/admin-api openapi`; `openapi.test.ts` compares both with the
  real routes. Read the diff of the file: within v1 it may only add.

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
  database on every request (`findAccess`: active `system` users only), so disabling an
  admin works at once. Bodies are `unauthorized` / `forbidden`; reasons go in `WWW-Authenticate`.
- Permissions (`src/auth/permissions.ts`): operators have fixed ones in every realm. `viewer` → read, view_users, view_audit;
  `admin` → also manage_applications, manage_users, manage_credentials, manage_organization; `owner` → also manage_members,
  manage_roles, manage_admins. A member of an organization has read and the permissions of their roles, in that realm only
  (ADR-0026, SEC-ORG-01). How high the caller stands is not the guard's question: the repositories check it in the
  transaction of the change (SEC-ORG-04) and answer `forbidden`, a 403.
  The guard asks for the permission in the realm of the path; without any there the answer is 404.
  `signed_in` is for what belongs to the caller alone. One exception: every change in the `system` realm (its clients, such as the console, and its users,
  who are the administrators) needs `manage_admins` (`requiredPermission`). Nobody can disable
  themselves (409), and tokens whose `sub` equals `client_id` are refused.
- `GET /v1/me`: sub, roles, permissions as an operator (and `create_realms`), whether the token shows MFA, and
  the caller's own account.
- Without auth dependencies `createAdminApiApp` serves health only: no /v1 route exists without
  its guard.

## Management endpoints (B1.20)

All under `/v1`, every one with `@AdminRoute`; bodies and queries are the Zod contracts in
`@vrata/contracts/admin`, answers are mapped from storage types (never rows). Lists are pages
`{ items, next }` (`limit` 1–100, default 50; `next` is null on the last page).

| Route | Permission | Notes |
|---|---|---|
| `GET /v1/capabilities` | read | API version, features, license state, extensions (ADR-0014 §5) |
| `GET /v1/realms` | signed_in | realms (organizations) of the caller by slug, all for an operator; each with the caller's role and permissions |
| `GET /v1/realms/{realm}` | read | one of them |
| `POST /v1/realms` | signed_in | operators with write, or everybody with a confirmed address (3 each, ever) when `VRATA_CONSOLE_REGISTRATION=open`; the caller becomes the owner. B1.27: slug (permanent; `system` and similar are reserved), display name, e-mail language, open registration or not (required: nothing else creates users yet), optional session limits (SEC-SESS-05); `409` for a taken slug. |
| `GET /v1/realms/{realm}/clients` · `GET …/clients/{clientId}` | read | `{ clientId, name, verifyEmailUri, resetPasswordUri, … }`, never a secret |
| `POST /v1/realms/{realm}/clients` | manage_applications | B1.33: `201 { client, clientSecret }`: the secret is generated server-side and shown once; both pages are required (SEC-API-06); `409 conflict` for a taken `client_id` (unique across realms) and in `system` |
| `PUT …/clients/{clientId}` | manage_applications | replaces the name and the two pages, all fields always; the secret stays; `409` in `system` |
| `POST …/clients/{clientId}/secret` | manage_applications | `201 { clientSecret }`, the old secret stops working; `409` in `system` |
| `GET /v1/realms/{realm}/users?email=&after=` · `GET …/users/{id}` | view_users | e-mail prefix search; details add `hasPassword`, `mfa` |
| `PUT …/users/{id}` | manage_users | name and address, all fields always; another address, or whether it counts, also needs manage_credentials and signs the user out; `409` for a taken one |
| `PUT …/users/{id}/password` · `DELETE …/users/{id}/mfa` | manage_credentials | the rules of registration (`@vrata/passwords`), `422 weak_password`; both sign the user out; `404` in `system` (SEC-AUTH-11) |
| `PUT …/users/{id}/roles` | manage_users | all the roles they have afterwards |
| `POST …/users/{id}/disable` · `/enable` · `/revoke-sessions` | manage_users | `{ revoked }`; disabling also revokes every session, grant and token |
| `GET …/members` · `PUT`, `DELETE …/members/{userId}` | read · manage_members | `PUT` replaces the roles; the last active owner stays: `409` |
| `GET …/roles` · `POST …/roles` · `PUT`, `DELETE …/roles/{id}` · `PUT …/role-order` | read · manage_roles | one tree, from the strongest (ADR-0026); `role-order` takes the whole list, `409` when it is not the stored one |
| `PUT /v1/realms/{realm}` | manage_organization | name, language of e-mails, registration; `404` in `system` |
| `PUT`, `DELETE …/avatar` of a realm, client or user · `/v1/me/avatar` | as for changing it · signed_in | base64, at most 45 000 bytes (ADR-0025) |
| `GET /v1/avatars/{realm}/{name}` | signed_in | the picture; its name is random (SEC-FILE-03) |
| `PUT /v1/me` | signed_in | the caller's own name |
| `POST …/leave` | read | the caller leaves the organization |
| `GET`, `POST …/invitations` · `DELETE …/invitations/{id}` | manage_members | the answer never says whether the address has an account; `429` above 20 a day |
| `GET /v1/invitations` · `POST /v1/invitations/{id}/accept` · `/decline` | signed_in | for the verified address of the caller only (SEC-ORG-02) |
| `GET /v1/realms/{realm}/audit?before=&action=&targetType=&targetId=&actorId=` | view_audit | newest first |

- A client is a name and two pages, nothing else (ADR-0023): exact `https` URLs without fragment, credentials or
  wildcard. No protocol setting can be sent; the idp derives them (`siteClients` in `apps/idp/src/oidc/accounts.ts`).
  The client of the console belongs to the configuration of the installation and is only shown.
- Every write is audited in the target realm with the admin's `sub` and the request id, also
  refusals such as a taken `client_id` (SEC-DATA-05). Revocation goes through the
  `vrata.revoke_user_grants` function: vrata_admin has no access to `oidc_payloads`.
- Storage: `src/manage/services.ts` binds the `@vrata/db` repositories to the admin pool and
  the KEK keyring (`src/runtime.ts`). HTTP tests use `src/manage/test-services.ts`; storage
  semantics are tested against PGlite in `@vrata/db`.
- Not yet: a CI check that compares `openapi.json` with the last release and fails on a breaking
  change (there is no release yet; the tool needs approval). Until then it is the reviewer's job. Identity providers and signing keys come later.

## Signing keys in an emergency (B1.8)

`vrata keys list --realm <realm>` and `vrata keys revoke --realm <realm> --kid <id> | --all`
(`src/cli/keys.ts`, threat A21, `docs/security/signing-key-compromise.md`):

- Revoking deletes the keys through `vrata.revoke_signing_keys`; vrata_admin has no other write access
  to `signing_keys`. A published next key signs at once, otherwise the idp generates new ones.
- No default selection: `--kid` or `--all` must be given. Every run is audited in the realm
  (`signing_key.revoked`, actor `system`/`cli`), also one that finds no such key.
- Not in the API on purpose: a stolen key of the `system` realm would be enough to call it.

## Bootstrap CLI (B1.21)

`pnpm vrata admin bootstrap --email <address>` (`src/cli/admin-bootstrap.ts`, SEC-AUTH-11):

- There is no default administrator anywhere. The command creates the `system` realm if it does
  not exist (`mfa.required: true`), the roles `owner`, `admin`, `viewer`, and an owner
  without password, then prints a one-time link valid 24 hours to stdout:
  `…/realms/system/account/reset-password#token=…`. The token is never logged; only its SHA-256
  is stored (through `vrata.issue_admin_enrollment_token`, migration 0006).
- The link sets the password through the idp's password reset (single use); the system realm
  then forces TOTP enrollment at the first sign-in, so the owner ends with password + TOTP.
- Refused (exit 1) as soon as an owner has set a password, or while another address is pending.
  For the same pending address it prints a new link and the old one stops working. An address
  of a system account with a password or a disabled one is refused too. Every run is audited
  (`admin.bootstrap`, actor `system`/`cli`). A lock serialises concurrent runs.
- The link opens the login app's reset page (F1.5, not built yet).
