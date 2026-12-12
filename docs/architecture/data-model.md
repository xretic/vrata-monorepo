# Data model

PostgreSQL 18 is the single source of truth. Valkey holds only data that may be lost
(rate-limit counters, queues, BFF session pointers). The schema lives in `packages/db` as
Drizzle schema files plus generated SQL migrations that are **reviewed as SQL**.

## Conventions

- Primary keys: `uuid` generated as UUIDv7 (`uuidv7()` is built into PostgreSQL 18), so IDs
  sort by creation time and do not leak counts. Exceptions: `audit_events.id` (`bigint`
  identity, for ordering) and `oidc_payloads`, which is keyed by the hash of the provider's ID.
- **Every tenant-owned table has `realm_id` from day one**, even while only two realms exist.
  Adding it later is a painful migration. See [ADR-0010](../adr/0010-realms-from-day-one.md).
  Tables that belong to a user or a role repeat `realm_id` and reference `(realm_id, id)` of the
  parent, so PostgreSQL refuses a credential, token or role grant that crosses realms, whatever
  the query says.
- Timestamps: `timestamptz`, UTC, named `*_at`.
- E-mail addresses: `citext`, stored as entered; unique on `(realm_id, email)`, which `citext` makes
  case-insensitive.
- Secrets that must be recovered (TOTP seeds, upstream client secrets, private JWKs, OIDC
  client secrets): column suffix `_enc`, type `bytea`, envelope-encrypted by `packages/crypto`.
- Secrets that must only be verified (passwords, recovery codes, e-mail tokens): column suffix
  `_hash`.
- Soft deletion is **not** used for credentials or tokens: delete them. Users are disabled,
  then hard-deleted on request (GDPR erasure) with an audit event that does not contain PII.

## Entities (Phase 1–2)

```mermaid
erDiagram
    realms ||--o{ users : has
    realms ||--o{ oidc_clients : has
    realms ||--o{ signing_keys : has
    realms ||--o{ identity_providers : has
    users ||--o| password_credentials : has
    users ||--o{ webauthn_credentials : has
    users ||--o{ totp_credentials : has
    users ||--o{ recovery_codes : has
    users ||--o{ federated_identities : has
    users ||--o{ email_tokens : has
    users ||--o{ user_roles : has
    roles ||--o{ user_roles : grants
    identity_providers ||--o{ federated_identities : issues
```

| Table | Key columns | Notes |
|---|---|---|
| `realms` | `id`, `slug` (unique, `[a-z0-9-]{2,32}`), `display_name`, `settings jsonb`, `branding jsonb` | `settings` validated by a Zod schema in `contracts` (password policy, MFA policy, token TTLs, registration enabled). |
| `users` | `id`, `realm_id`, `email`, `email_verified_at`, `display_name`, `status` (`active`/`disabled`), `created_at`, `last_login_at` | No password here. |
| `password_credentials` | `user_id` (PK), `realm_id`, `hash` (PHC string), `updated_at`, `must_change` | PHC string records algorithm and parameters, enabling rehash on login. |
| `totp_credentials` | `id`, `realm_id`, `user_id`, `secret_enc`, `confirmed_at`, `last_used_step bigint`, `label`, `created_at`, `last_used_at` | `last_used_step` prevents code replay. |
| `webauthn_credentials` | `id`, `user_id`, `credential_id bytea unique`, `public_key bytea`, `sign_count bigint`, `transports text[]`, `aaguid uuid`, `backup_eligible`, `backed_up`, `name`, `created_at`, `last_used_at` | Passkeys and security keys. |
| `recovery_codes` | `id`, `user_id`, `code_hash`, `used_at` | 10 codes, 80-bit each, SHA-256 hash. |
| `identity_providers` | `id`, `realm_id`, `alias`, `kind` (`google`/`github`/`microsoft`/`apple`/`oidc`), `client_id`, `client_secret_enc`, `config jsonb`, `enabled`, `link_policy` | Alias appears in the callback URL. |
| `federated_identities` | `id`, `user_id`, `identity_provider_id`, `subject`, `linked_at`, `last_login_at` | Unique `(identity_provider_id, subject)`. **Never keyed by e-mail.** |
| `oidc_clients` | `id`, `realm_id`, `client_id` (unique per realm), `metadata jsonb`, `secret_enc`, `first_party bool`, `created_at` | Metadata validated by `oidc-provider` on load. `client_id` is free text, because clients migrate from Keycloak with theirs; `id` is the row ID in the AAD of `secret_enc`. |
| `signing_keys` | `kid`, `realm_id`, `alg`, `private_jwk_enc`, `public_jwk jsonb`, `state` (`next`/`active`/`retired`/`revoked`), timestamps | At most one `next` and one `active` key per realm and algorithm. See rotation in [cryptography.md](../security/cryptography.md). |
| `oidc_payloads` | `(realm_id, type, id_hash)` (PK), `payload_enc`, `user_id`, `grant_id_hash`, `uid_hash`, `user_code_hash`, `expires_at`, `consumed_at` | Generic `oidc-provider` adapter storage. The provider's IDs are the tokens and session IDs themselves, and its payload repeats them, so IDs are stored as SHA-256 and the payload is encrypted. Records disappear with their user. The realm is part of the key, so one realm's provider never finds another realm's code, session or grant. Purged by the worker. |
| `email_tokens` | `id`, `realm_id`, `user_id`, `purpose`, `email`, `token_hash`, `expires_at`, `used_at` | Single use. Created by the **worker** when it sends the mail ([ADR-0017](../adr/0017-domain-events-outbox.md)); a new token invalidates older ones of the same purpose. `email` is the address it was sent to; redeeming compares it with the user's address. |
| `roles`, `user_roles` | `roles(id, realm_id, name)`, `user_roles(realm_id, user_id, role_id)` | Phase 1 has fixed admin roles in the `system` realm; full RBAC in Phase 3. |
| `audit_events` | `id bigint`, `realm_id`, `occurred_at`, `actor_type`, `actor_id`, `action`, `target_type`, `target_id`, `ip inet`, `user_agent`, `request_id`, `outcome`, `details jsonb`, `prev_hash bytea`, `hash bytea` | Append-only, hash-chained per realm. `UNIQUE (realm_id, prev_hash)` keeps the chain from forking. |
| `domain_events` | `id` (UUIDv7, idempotency key), `realm_id`, `type`, `version`, `occurred_at`, `payload jsonb`, `trace_context`, `dispatched_at`, `attempts` | Transactional outbox ([ADR-0017](../adr/0017-domain-events-outbox.md)): written in the same transaction as the change and its audit event; payload holds IDs and non-sensitive attributes only. Index on undispatched rows. Dispatched rows purged after retention (B3.12). |

Later phases add: `webhooks`, `webhook_deliveries` (Phase 3), `organizations`, `actions`,
`scim_*`, `saml_*` (Phase 4).

## Valkey keys

The Valkey ACL lets the application user touch **only keys that start with `vrata:`**
(`~vrata:*`). The rules are in `infra/valkey/users.acl.template`: `pnpm dev:setup` writes them
to `.secrets/valkey.acl` with a random password, and in production the operator replaces
`{{password}}` and saves the file as `/etc/vrata/secrets/valkey.acl`. A client that uses a
library's default prefix gets
`NOPERM this user has no permissions to access one of the keys`. Every Valkey client must set
its prefix explicitly:

| Use | Library | Setting |
|---|---|---|
| Queues | BullMQ (`Queue`, `Worker`, `FlowProducer`) | `prefix: 'vrata:bull'` (default `bull`) |
| Rate limits | `rate-limiter-flexible` (`RateLimiterRedis`) | `keyPrefix: 'vrata:rl:<name>'` (default `rlflx`) |
| BFF sessions | our own session store | keys `vrata:session:<app>:<id>` |
| Provider cache invalidation | pub/sub | channels `vrata:*` by convention (the ACL allows all channels) |

Build the prefixes in one place (a constant exported next to the Valkey connection factory) and
never hard-code them in callers. Integration tests (`@vrata/testing`) start Valkey with
the same ACL, so a missing prefix fails in tests, not in production.

## Database roles

Created by `infra/postgres/init/` and enforced by migrations. Applications never connect as
the owner/superuser. All tables live in the `vrata` schema (owned by `vrata_owner`); the
`public` schema is locked down, and extensions such as `citext` are installed into `vrata`.

| Role | Used by | Rights |
|---|---|---|
| `vrata_owner` | migrations only (one-off `migrate` job) | owns the schema; its password is given to no long-running service |
| `vrata_idp` | idp | DML on auth tables, where `UPDATE` never covers the realm, the user or the ID; on `email_tokens` only `SELECT` and `UPDATE (used_at)` (redeem), no `INSERT`; `INSERT` only on `audit_events` and `domain_events`; `SELECT` on config tables |
| `vrata_admin` | admin-api | DML on clients, users (`UPDATE` of `status` only) and role grants; `UPDATE` of realm settings, not of the slug, which is part of the trusted issuer; `INSERT, SELECT` on `audit_events`; `INSERT` on `domain_events`; no direct access to `oidc_payloads` (uses `SECURITY DEFINER` function `revoke_grants(user_id)`) |
| `vrata_worker` | worker | `SELECT` what jobs need; `INSERT, UPDATE` on `email_tokens` (mints tokens, [ADR-0017](../adr/0017-domain-events-outbox.md)); `SELECT, UPDATE` on `domain_events` (relay) and `DELETE` of dispatched rows; `DELETE` expired rows in `oidc_payloads` (of which it can read only `expires_at`) and `email_tokens` |

The exact rights per table are in `packages/db/src/migrator.test.ts`, which compares them with a
migrated database. `domain_events` arrives with B1.25 and `revoke_grants` with B1.20.

Phase 3 adds **row-level security** on `realm_id` for `vrata_admin`, with the realm set per
transaction (`SET LOCAL vrata.realm_id = …`), so a bug in a query cannot leak across realms.

## Audit hash chain

Each row stores `hash = SHA-256(prev_hash || canonical_json(row_without_hashes))`. A periodic
job and a CLI command verify the chain. This detects tampering by anyone who can write to the
table but cannot also recompute every later hash without being noticed by an exported anchor
(daily anchor hashes are exported to the log pipeline).

## Migrations policy

1. Generate with `drizzle-kit generate`, then **read and edit the SQL** (add `CONCURRENTLY` to
   index builds, split long-locking changes).
2. Every migration is forward-only and backwards-compatible with the previous app version
   (expand → migrate → contract), so rolling deploys work.
3. Migrations never run at app start-up. A separate one-off `migrate` container runs them as
   `vrata_owner`.
   The migrate job runs every file in a transaction, which `CONCURRENTLY` does not allow. The
   first migration that needs it adds a reviewed marker for files without a transaction.
4. Applied migrations are immutable. CI fails if a committed migration file changes, and the
   migrate job refuses a database whose applied migrations differ from its files
   (`vrata.schema_migrations` stores their SHA-256). An older release still starts against a
   newer database, so a rollback deploys.
5. A migration that cannot follow expand → migrate → contract (for example a type change on
   a large table) starts with the line `-- vrata:requires-downtime` and is listed under
   "Breaking changes" in the release notes ([ADR-0016](../adr/0016-versioning-and-support.md)).
