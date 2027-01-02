# Data model

PostgreSQL 18 is the single source of truth. Valkey holds only data that may be lost
(rate-limit counters, queues, BFF session pointers). The schema lives in `packages/db` as
Drizzle schema files plus generated SQL migrations that are **reviewed as SQL**.

## Conventions

- Primary keys: `uuid` generated as UUIDv7 (`uuidv7()` is built into PostgreSQL 18), so IDs
  sort by creation time and do not leak counts. Exceptions: `audit_events.id` (`bigint`
  identity, for ordering and hash chaining) and `oidc_payloads.id` (the hash of
  the ID chosen by `oidc-provider`).
- **Every tenant-owned table has `realm_id` from day one**, even while only two realms exist.
  Adding it later is a painful migration. See [ADR-0010](../adr/0010-realms-from-day-one.md).
- Timestamps: `timestamptz`, UTC, named `*_at`.
- E-mail addresses: `citext`, stored as entered; uniqueness on `(realm_id, lower(email))`.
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
    users ||--o| mfa_failures : has
    users ||--o{ recovery_codes : has
    users ||--o{ federated_identities : has
    users ||--o{ email_tokens : has
    users ||--o{ user_roles : has
    roles ||--o{ user_roles : grants
    roles ||--o{ member_roles : grants
    roles ||--o{ roles : includes
    realm_members ||--o{ member_roles : has
    realms ||--o{ realm_members : has
    users ||--o{ realm_members : "works in"
    realms ||--o{ realm_invitations : has
    identity_providers ||--o{ federated_identities : issues
```

| Table | Key columns | Notes |
|---|---|---|
| `realms` | `id`, `slug` (unique, `[a-z0-9-]{2,32}`), `display_name`, `avatar`, `settings jsonb`, `branding jsonb`, `created_by` | `avatar` here, in `users` and in `oidc_clients` is the name of a file in the object storage ([ADR-0025](../adr/0025-object-storage-for-pictures.md)). `created_by` is set when somebody made the organization for themselves ([ADR-0024](../adr/0024-self-service-organizations.md)): it counts for their limit and limits the mails of the realm. `settings` validated by a Zod schema in `contracts` (language of e-mails, password policy, MFA policy, registration enabled). `branding` is unused since [ADR-0023](../adr/0023-sites-use-the-api-only.md); a later migration drops it. |
| `users` | `id`, `realm_id`, `email`, `email_verified_at`, `email_vouched`, `display_name`, `avatar`, `status` (`active`/`disabled`), `created_at`, `last_login_at`, `sessions_revoked_at` | No password here. Sign-ins up to `sessions_revoked_at` no longer count (SEC-AUTH-07): set by a password reset, "sign out everywhere" and disabling a user. `email_vouched`: an administrator confirmed the address, not its owner; mails to it stay limited. |
| `password_credentials` | `user_id` (PK), `realm_id`, `hash` (PHC string), `updated_at`, `must_change` | PHC string records algorithm and parameters, enabling rehash on login. |
| `totp_credentials` | `id`, `realm_id`, `user_id`, `secret_enc`, `last_used_step bigint`, `label`, `created_at`, `last_used_at`, `confirmed_at` | `last_used_step` prevents code replay. `confirmed_at` is null while enrollment waits for the first valid code (B1.16). |
| `mfa_failures` | `user_id` (PK), `realm_id`, `window_started_at`, `failures` | Second-factor attempt limit per user: 5 failures per 15 minutes (B1.16). idp only. |
| `webauthn_credentials` | `id`, `realm_id`, `user_id`, `credential_id bytea unique`, `public_key bytea`, `sign_count bigint`, `transports text[]`, `aaguid uuid`, `backup_eligible`, `backed_up`, `name`, `created_at`, `last_used_at` | Passkeys and security keys. |
| `recovery_codes` | `id`, `realm_id`, `user_id`, `code_hash`, `used_at` | 10 codes, 80-bit each, SHA-256 hash. |
| `identity_providers` | `id`, `realm_id`, `alias`, `kind` (`google`/`github`/`microsoft`/`apple`/`oidc`), `client_id`, `client_secret_enc`, `config jsonb`, `enabled`, `link_policy` | Alias appears in the callback URL. |
| `federated_identities` | `id`, `realm_id`, `user_id`, `identity_provider_id`, `subject`, `linked_at`, `last_login_at` | Unique `(identity_provider_id, subject)`. **Never keyed by e-mail.** |
| `oidc_clients` | `id` (= `client_id`), `realm_id`, `metadata jsonb`, `secret_enc`, `first_party bool`, `headless bool`, `verify_email_uri`, `reset_password_uri`, `created_at` | A site has `client_name` in `metadata`, a secret and the two pages for links in e-mails (`https` only); the idp derives the rest ([ADR-0023](../adr/0023-sites-use-the-api-only.md)). Only the console's client in `system` has full metadata, `first_party` and no pages. `headless` is unused; a later migration drops it with the rights to change it. |
| `signing_keys` | `kid`, `realm_id`, `alg`, `private_jwk_enc`, `public_jwk jsonb`, `state` (`next`/`active`/`retired`), timestamps | See rotation in [cryptography.md](../security/cryptography.md). |
| `oidc_payloads` | `realm_id`, `type`, `id` (primary key together), `payload_enc`, `account_id`, `grant_id`, `uid`, `user_code`, `expires_at`, `consumed_at` | Generic `oidc-provider` adapter storage. Every lookup is scoped by `realm_id`, so an opaque token of one realm is never found by another realm's provider. Indexes on `(realm_id, type, grant_id)`, `(realm_id, type, uid)`, `(realm_id, type, user_code)`, `(realm_id, payload->>'accountId')`, `expires_at`. Purged by the worker. `id`, `grant_id`, `uid` and `user_code` are the SHA-256 of what `oidc-provider` chose, because that is the token itself; the payload is envelope-encrypted (threat A17). |
| `email_tokens` | `id`, `realm_id`, `user_id`, `purpose`, `token_hash`, `address_hash`, `expires_at`, `used_at` | Single use, and only while the user still has the address that the mail went to. Created by the **worker** when it sends the mail ([ADR-0017](../adr/0017-domain-events-outbox.md)); a new token invalidates older ones of the same purpose. |
| `roles` | `id`, `realm_id`, `name`, `kind` (`role`/`group`), `parent_id`, `position`, `color`, `permissions text[]`, `is_owner` | In `system` the fixed roles of operators, by name. In an organization its own roles and groups, one tree of at most 100 nodes ([ADR-0026](../adr/0026-roles-of-an-organization.md)); a trigger on `realms` creates the first three, and an index keeps the owner's role single. |
| `user_roles`, `member_roles` | `(realm_id, user_id, role_id)` | Roles of the users of a realm, and of the team of an organization. Composite foreign keys make a role of another realm impossible; a trigger refuses groups, and the owner's role for a user of a site. |
| `realm_members` | `(realm_id, user_id)` (primary key), `role` (not read since ADR-0026), `created_at` | Who works in an organization in the console ([ADR-0024](../adr/0024-self-service-organizations.md)). The user belongs to `system` and `realm_id` is another realm; a trigger refuses anything else, because no composite key can. |
| `realm_invitations` | `id`, `realm_id`, `email`, `role_id`, `role` (not read since ADR-0026), `invited_by`, `status` (`open`/`accepted`/`declined`/`withdrawn`), `created_at`, `expires_at` | No token: the address decides. One open invitation per address and realm. Purged by the worker. |
| `audit_events` | `id bigint`, `realm_id`, `chain_seq`, `occurred_at`, `actor_type`, `actor_id`, `action`, `target_type`, `target_id`, `ip inet`, `user_agent`, `request_id`, `outcome`, `details jsonb`, `prev_hash bytea`, `hash bytea` | Append-only, hash-chained per realm. |
| `domain_events` | `id` (UUIDv7, idempotency key), `realm_id`, `type`, `version`, `occurred_at`, `payload jsonb`, `trace_context`, `dispatched_at`, `attempts`, `next_attempt_at` | Transactional outbox ([ADR-0017](../adr/0017-domain-events-outbox.md)): written in the same transaction as the change and its audit event; payload holds IDs and non-sensitive attributes only. Index on undispatched rows. Dispatched rows are purged after 7 days by the `maintenance` queue (B1.18); configurable retention is B3.12. |

Whatever belongs to a user has `realm_id` and the composite foreign key `(realm_id, user_id)` →
`users(realm_id, id)`, so the database itself refuses a password, a factor or a one-time link under
another realm (migration 0013; `migration.test.ts` checks every table with a `user_id`). The one exception is
`realm_members`, see above.

Later phases add: `webhooks`, `webhook_deliveries` (Phase 3), `organizations`, `actions`,
`scim_*`, `saml_*` (Phase 4).

## Valkey keys

The Valkey ACL (`.secrets/valkey.acl`, generated by `pnpm dev:setup`; the same rule in
production) lets the application user touch **only keys that start with `vrata:`**
(`~vrata:*`). A client that uses a library's default prefix gets
`NOPERM this user has no permissions to access one of the keys`. Every Valkey client must set
its prefix explicitly:

| Use | Library | Setting |
|---|---|---|
| Queues | BullMQ (`Queue`, `Worker`, `FlowProducer`) | `prefix: 'vrata:bull'` (default `bull`) |
| Rate limits | `rate-limiter-flexible` (`RateLimiterRedis`) | `keyPrefix: 'vrata:rl:<rule>'` (default `rlflx`); the rest of the key is a SHA-256, never an address or e-mail |
| BFF sessions | our own session store | keys `vrata:session:<app>:<id>` |
| Provider cache invalidation | pub/sub | channel `vrata:realm-changed`, message: the slug. The worker sends it for the event `realm.changed`; the idp reads the realm again (B1.7). Channels are `vrata:*` by convention (the ACL allows all) |

Build the prefixes in one place (a constant exported next to the Valkey connection factory) and
never hard-code them in callers. Integration tests (`pnpm test:integration`) start Valkey with
the same ACL, so a missing prefix fails in tests, not in production.

## Database roles

Created by `infra/postgres/init/` and enforced by migrations. The exact grants are in
`packages/db/migrations/0000_init.sql` and pinned by `packages/db/test/migration.test.ts`, which
applies the real init script and migrations to PGlite. Column-level grants keep secrets away from
roles that do not need them: `vrata_admin` cannot read `password_credentials.hash`,
`totp_credentials.secret_enc` or `signing_keys.private_jwk_enc` (it holds the KEK for client
secrets, so reading private keys would let a compromised admin-api forge tokens), `vrata_worker`
cannot read `oidc_payloads.payload_enc`, and `vrata_idp` may update only `email_tokens.used_at`.
`UPDATE` on `users` and `oidc_clients` is column-level (migration 0007): no role can move a row
to another realm or rename a realm. `vrata_owner` also has `CREATE` on the
database, because the migrator runs `CREATE SCHEMA IF NOT EXISTS vrata` on every run. Applications never connect as
the owner/superuser. All tables live in the `vrata` schema (owned by `vrata_owner`); the
`public` schema is locked down, and extensions such as `citext` are installed into `vrata`.

| Role | Used by | Rights |
|---|---|---|
| `vrata_owner` | migrations only (one-off `migrate` job) | owns the schema; its password is given to no long-running service |
| `vrata_idp` | idp | DML on auth tables; on `email_tokens` only `SELECT` and `UPDATE` (redeem), no `INSERT`; `INSERT` only on `audit_events` and `domain_events`; `SELECT` on config tables, of `realm_invitations` only address, status and expiry |
| `vrata_admin` | admin-api | `SELECT, INSERT, UPDATE (avatar)` on `realms`; name, language and registration of an organization through `set_realm_profile` (migration 0021); `SELECT` of the public columns of `signing_keys` only, no writes (the CLI's emergency revocation uses `revoke_signing_keys(realm_id, kids)`, migration 0012, which deletes the named keys of one realm and activates the published next key); `SELECT, INSERT, UPDATE (metadata, secret_enc, headless, verify_email_uri, reset_password_uri, avatar, updated_at)` on `oidc_clients`; `SELECT, INSERT, UPDATE (status, display_name, avatar)` on `users`; passwords, addresses and second factors only through `set_user_password`, `set_user_email` and `remove_user_factors` (migration 0021), none of which works in `system`; no `DELETE` on users or credentials; DML on `roles`, `user_roles`; `SELECT, INSERT, UPDATE (role), DELETE` on `realm_members`; `SELECT, INSERT, DELETE` on `member_roles`; `SELECT, INSERT, UPDATE (status)` on `realm_invitations`; `INSERT, SELECT` on `audit_events`; `INSERT` on `domain_events`; no direct access to `oidc_payloads` (uses `SECURITY DEFINER` function `revoke_user_grants(realm_id, user_id)`, migrations 0005 and 0009, which sets the user's `sessions_revoked_at`, deletes the user's sessions, grants and tokens in that realm and returns the count); no direct access to `email_tokens` (the bootstrap CLI uses `issue_admin_enrollment_token(user_id, token_hash)`, migration 0006: a 24-hour `reset_password` token, only for an active `system` realm user without a password or TOTP factor) |
| `vrata_worker` | worker | `SELECT` what jobs need, of `oidc_clients` only the pages for links and whose they are (migration 0015); `INSERT, UPDATE` on `email_tokens` (mints tokens, [ADR-0017](../adr/0017-domain-events-outbox.md)); `SELECT`, `UPDATE (dispatched_at, attempts, next_attempt_at)` on `domain_events` (relay) and `DELETE` of dispatched rows; `DELETE` expired rows in `oidc_payloads`, `email_tokens`; `SELECT, DELETE` on `realm_invitations` |

Phase 3 adds **row-level security** on `realm_id` for `vrata_admin`, with the realm set per
transaction (`SET LOCAL vrata.realm_id = …`), so a bug in a query cannot leak across realms.

## Audit hash chain

The chain is computed **by the database**, so a service cannot forge it and the idp needs no
`SELECT` on the table (migration `0001_audit_chain.sql`, B1.4):

- A `BEFORE INSERT` trigger (`SECURITY DEFINER`, owned by `vrata_owner`) takes a per-realm
  advisory lock, then sets `chain_seq` (1, 2, … per realm, unique with `realm_id`),
  `prev_hash` (the realm's previous `hash`, null for the first event) and
  `hash = SHA-256(prev_hash || vrata.audit_canonical(row))`. Values a caller supplies for these
  columns are overwritten.
- `vrata.audit_canonical(row)` is the canonical form: the UTF-8 text of a JSON array
  `[1, id, realm_id, chain_seq, occurred_at (UTC, microseconds), actor_type, actor_id, action,
  target_type, target_id, ip, user_agent, request_id, outcome, details]`. The leading `1` is
  the format version.
- Triggers refuse `UPDATE`, `DELETE` and `TRUNCATE` for everyone, the owner included;
  application roles also lack the grants (SEC-DATA-02). The trigger also sets `occurred_at` to
  the database's `clock_timestamp()`, so a caller cannot backdate an event (migration 0007).
- `vrata audit verify` (admin-api CLI, as `vrata_admin`) and the periodic job walk each
  realm's chain, recompute every hash with `@vrata/crypto` and report `hash_mismatch` (edited
  row), `broken_link` (edited row whose hash was recomputed) or `sequence_gap` (deleted row).
  Deleting or rewriting the newest events leaves a valid, shorter chain. Therefore admin-api logs an
  **anchor** per realm at start and every hour (`"msg":"audit anchor"`: realm, number of events, `head`
  hash), and `vrata audit verify --anchors` compares the database with old log lines:
  `anchor_missing` (events were cut off) or `anchor_mismatch` (they were written anew). What happened
  after the last anchor stays unproven (a new installation logs its first one an hour after the start,
  or at the next restart), and anchors prove nothing if the attacker can edit the log too:
  send the logs to another system ([deployment](deployment.md#audit-log)).

## Migrations policy

1. Generate with `drizzle-kit generate`, then **read and edit the SQL** (add `CONCURRENTLY` to
   index builds, split long-locking changes).
2. Every migration is forward-only and backwards-compatible with the previous app version
   (expand → migrate → contract), so rolling deploys work.
3. Migrations never run at app start-up. A separate one-off `migrate` container runs them as
   `vrata_owner` (`packages/db/src/migrate.ts`; on the host `pnpm db:migrate`). An advisory lock
   makes a second job wait, then find nothing to do.
4. Applied migrations are immutable. CI fails if a committed migration file changes.
5. A migration that cannot follow expand → migrate → contract (for example a type change on
   a large table) starts with the line `-- vrata:requires-downtime` and is listed under
   "Breaking changes" in the release notes ([ADR-0016](../adr/0016-versioning-and-support.md)).
