# packages/db 🔴

Drizzle ORM schema, SQL migrations and repositories for PostgreSQL 18. Design:
`docs/architecture/data-model.md`. Use the `/db-migration` skill for schema changes.

## Layout

```
src/schema/          Drizzle table definitions (one file per aggregate)
src/repositories/    typed data access used by apps (return domain types)
src/client.ts        pool creation per service role
src/migrate.ts       entry of the one-off migrate job (`pnpm db:migrate`, vrata_owner)
src/console-client.ts entry of the job that writes the console's client (vrata_owner + KEK, deployment.md)
src/seed.ts          entry of `pnpm db:seed` (vrata_owner, development only)
src/recover-admin.ts entry of the job for a locked-out administrator (vrata_owner, deployment.md)
src/rewrap.ts        entry of the `rewrap` job (vrata_owner + KEK, docs/security/kek-rotation.md)
migrations/          generated + reviewed SQL (immutable once merged)
drizzle.config.ts
test/                repository tests on PGlite
integration/         concurrent writers on PostgreSQL 18 (`pnpm test:integration`)
```

## Rules

- Apps never import `drizzle-orm` directly; they use repositories from this package.
- Every query on tenant-owned tables filters by `realm_id`.
- No string-built SQL. `sql` template tag only with bound parameters.
- Encryption/decryption of `_enc` columns happens in repositories via `@vrata/crypto`, with
  AAD = table, column, row ID. A new `_enc` column also goes into `STORED_SECRETS` (`rewrap.ts`), or
  its values would be lost when the KEK changes; a test compares the list with the schema.
- Migrations: forward-only, expand/contract, grants included, `CONCURRENTLY` for big indexes,
  never edited after merge (a Claude Code hook blocks it).
- Drizzle is pinned to the 0.45 line until 1.0 is GA (ADR-0007).

## Tests without Docker (B1.2)

`test/pglite.ts` builds a fresh database per test file: it runs the SQL block of `infra/postgres/init/10-roles.sh` (roles made
`NOLOGIN`) and the real migrations in **PGlite** (PostgreSQL compiled to WASM, in-process).
`test/migration.test.ts` pins the complete grant matrix (SEC-DATA-02), column-level grants and constraints. PGlite is a
newer major than production; `pnpm test:integration` and `pnpm test:system` run the same init script
and migrations on PostgreSQL 18. Any grant change must change the matrix in that test.

PGlite has a single connection, so **concurrent** writers cannot be tested there: the tests
here cover the outcome, not the waiting. `integration/concurrency.test.ts` covers the rest on
PostgreSQL 18: the audit chain with many writers (B1.4), the row locks behind SEC-AUTH-07, tokens and
codes used in parallel, two relays. A new lock or "exactly once" rule needs a test there.

## Repositories

- `createDatabase(config, { onConnectionError })`: always pass a logger callback. Broken
  connections are reported there; without the listeners it installs they would end the process.
  `ping()` is for readiness checks.
- `appendAuditEvent(db, event)` / `verifyAuditChain(db, realmId)` /
  `verifyAllAuditChains(db)` (B1.4): see docs/architecture/data-model.md#audit-hash-chain.
- `createOidcPayloadStore(db, keyring, realmId, model)` (B1.6): the `oidc-provider` adapter for one
  realm and model. Its IDs are the tokens themselves, so the table has only their SHA-256
  (`oidcIdHash`) and the payload is envelope-encrypted (AAD `oidc_payloads/payload_enc/realm:model:id`,
  threat A17); `account_id` is in clear for signing out everywhere. A record whose KEK is gone is
  not found. The provider factory (B1.7) passes one store per model
  as `adapter`. Semantics follow upstream's reference MemoryAdapter:
  `test/oidc-payloads.test.ts` runs one contract suite against both. Every record must expire
  (a missing TTL is refused), expired records are not found, and every query is scoped by realm.
  Unlike the MemoryAdapter, `consume` succeeds only once: the loser of two parallel redemptions
  revokes the record's grant and gets `AlreadyConsumedError`, which the idp turns into
  `invalid_grant` (SEC-PROT-04/05).
- `withEvents(db, work)` (B1.25, ADR-0017): runs `work(tx)`, which returns
  `{ result, audit, events }`, and writes the audit event and the catalog-validated domain
  events in the same transaction. Every state-changing command uses it.
- `relayOnce(db, subscribers, { batchSize, maxAttempts, retryBaseMs, deliveryTimeoutMs, signal })`
  (B1.25): one relay pass, a transaction per event (`FOR UPDATE SKIP LOCKED`), so a crash
  delivers only the event in hand again; at least once, a delivery over 30 s counts as failed,
  exponential backoff in `next_attempt_at`, dead after `maxAttempts`, counted in `dead`. The maintenance queue
  (B1.18) schedules it in the worker.
- `mintEmailToken` (worker) / `redeemEmailToken` (idp) (SEC-AUTH-06): hash-only storage, bound to the address the mail goes to,
  newest token wins (minting for one user is serialised), single-use redemption in one UPDATE.
  `completePasswordReset` voids the user's other reset links (`voidEmailTokens`).
- `putConsoleClient` (not exported: only `src/console-client.ts` uses it): the `console` client of the
  `system` realm from the installation's configuration, at every start; writes and audits a difference
  only. Shares `configured-client.ts` with the seed.
- `seedDevelopment` (B1.3, not exported: only `src/seed.ts` uses it): realms, clients of the console
  and the demo app, two users. A second run rewrites the clients and leaves users and realms alone.
- Signing keys (B1.8): `ensureSigningKeys` (idp: generates missing active/next keys, encrypts
  the private JWK with AAD signing_keys/private_jwk_enc/kid), `loadSigningKeys` (idp: private
  JWKs active first for `oidc-provider`, plus the public JWKS), `rotateSigningKeys` /
  `rotateAllSigningKeys` (worker: applies `planRotation` from @vrata/domain, never reads
  private material).
- `findRealmBySlug` (B1.7), `findClient` / `insertClient` (B1.9: secret envelope-encrypted with
  AAD oidc_clients/secret_enc/client_id, metadata may not carry `client_id`, `client_secret` or
  `first_party`; for the client of the console and tests), `findAccount` (B1.9: active users of the realm only, non-UUID subs refused).
- `findPasswordLogin`, `updatePasswordHash` (compare-and-swap on the checked hash, so a reset
  that committed meanwhile wins), `currentPasswordHash` (`FOR SHARE`: waits for a password change
  being committed, SEC-AUTH-07), `recordLogin` (B1.11).
- `registerUser`, `verifyEmail` (B1.14): both through `withEvents`; `verifyEmail` asks the idp's
  `checkPassword(currentHash)` callback, and a wrong password rolls the redemption back (SEC-AUTH-12); a taken e-mail commits only
  an audit event and `user.registration_attempted` (the unique index settles races with
  `ON CONFLICT DO NOTHING`); `findRealmBySlug` also returns raw `settings`.
- `requestPasswordReset`, `completePasswordReset` (B1.15): the reset is one transaction (token,
  hash, `users.sessions_revoked_at`, verified flag, deletion of the user's `oidc_payloads`, audit, `user.password_changed`,
  `session.revoked`); the idp's `choose(currentHash)` callback can refuse, which rolls it all
  back. When the address was never confirmed it also deletes the user's TOTP factor (SEC-AUTH-12).
- `startTotpEnrollment`, `attemptTotp`, `hasConfirmedTotp` (B1.16): seeds encrypted with AAD
  totp_credentials/secret_enc/id; a factor is pending until its first valid code (which emits
  `user.mfa_enrolled`); both refuse a sign-in older than `users.sessions_revoked_at`
  (`revoked`); each attempt locks the user's `mfa_failures` row and factor, applies
  the 5-per-15-minutes limit from @vrata/domain, stores the accepted step (no replay) and
  audits the outcome.
- `loadPublicSigningKeys(db, realmSlug)`, `findAccess(db, userId, slug?)` (B1.19, B1.34, admin-api):
  public JWKs only; the roles of an active `system` realm user as an operator and in that organization, and whether their address is confirmed.
- Management for admin-api (B1.20, B1.33): `listClients`, `getClient`, `createClient` (secret generated
  and encrypted here, returned once), `updateClient`, `rotateClientSecret`; the three writes refuse the `system`
  realm (SEC-API-02), and the worker reads the pages with `findEmailLinkPages` (SEC-API-06); `searchUsers`,
  `getUser`, `setUserStatus` (disabling revokes), `revokeUserSessions` (through
  `vrata.revoke_user_grants`); `queryAuditEvents`. Every write goes through `withEvents` with
  an `admin` audit event, refusals included.
- `listRealms`, `createRealm` (B1.27, B1.34, vrata_admin): organizations; the event `realm.created` goes to the
  audit log of the new realm, a refusal to that of `system`. `realms.created_by` marks those that somebody made
  for themselves: it counts for their limit and limits the mails of the realm.
- Members and invitations (B1.34, vrata_admin, SEC-ORG-01, 02): `listMembers`, `setMemberRoles`, `removeMember`,
  `createInvitation`, `listInvitations`, `withdrawInvitation`, `listInvitationsFor`, `answerInvitation`. Whatever
  changes members takes `lockMembers` first, so two owners cannot remove each other, and then asks
  `standingFor` again: the request may have waited while its sender was removed. An invitation is worth
  nothing once its sender may not invite; disabling an account and `recoverAdmin` withdraw theirs. `isInvited` (idp) and
  `findInvitationMail` (worker) read what these services need.
- Roles (ADR-0026, SEC-ORG-04): `role-tree.ts` loads the tree of an organization and how high somebody stands in it;
  `listRoles`, `createRole`, `updateRole`, `deleteRole`, `arrangeRoles` and `setUserRoles` go through one function that
  plans the whole tree and asks `mayRearrange` of `@vrata/domain`. Whatever changes a user, a picture or an organization asks `mayChange` in
  its transaction.
  `findAccess` (`access.ts`) is what the guard of admin-api reads, `findRoleNames` the claim `roles` of the idp.
- Changing users and organizations (B3.3, B3.1): `updateUser`, `setUserPassword`, `removeUserFactors`, `updateRealm` through
  the functions of migration 0021, which refuse the realm `system`. `setAvatar` stores a name and returns the one that is not
  needed any more.
- `bootstrapOwner(db, email)` (B1.21, vrata_admin): first owner of the `system` realm with a
  one-time 24-hour link; refuses once an owner has a password (SEC-AUTH-11).
- `createDatabase(config)`: a node-postgres pool for one service role.

e-mail columns are `citext`, which lives in schema `vrata`: case-insensitive comparison works
because every service role has `search_path = vrata` (init script). Tests of such lookups must
run inside `t.as(role, …)`; as the PGlite superuser without that search_path they compare as
text.
