# packages/db 🔴

Drizzle ORM schema, SQL migrations and repositories for PostgreSQL 18. Design:
`docs/architecture/data-model.md`. Use the `/db-migration` skill for schema changes.

## Layout

```
src/schema/          Drizzle table definitions (one file per aggregate)
src/repositories/    typed data access used by apps (return domain types)
src/client.ts        pool creation per service role
migrations/          generated + reviewed SQL (immutable once merged)
drizzle.config.ts
test/                repository tests with Testcontainers
```

## Rules

- Apps never import `drizzle-orm` directly; they use repositories from this package.
- Every query on tenant-owned tables filters by `realm_id`.
- No string-built SQL. `sql` template tag only with bound parameters.
- Encryption/decryption of `_enc` columns happens in repositories via `@vrata/crypto`, with
  AAD = table, column, row ID.
- Migrations: forward-only, expand/contract, grants included, `CONCURRENTLY` for big indexes,
  never edited after merge (a Claude Code hook blocks it).
- Drizzle is pinned to the 0.45 line until 1.0 is GA (ADR-0007).

## Tests without Docker (B1.2)

`test/pglite.ts` builds a fresh database per test file: it runs the SQL block of `infra/postgres/init/10-roles.sh` (roles made
`NOLOGIN`) and the real migrations in **PGlite** (PostgreSQL compiled to WASM, in-process).
`test/migration.test.ts` pins the complete grant matrix (SEC-DATA-02), column-level grants and constraints. PGlite is a
newer major than production; the Testcontainers suite (B0.5) repeats the checks on
PostgreSQL 18. Any grant change must change the matrix in that test.

PGlite has a single connection, so **concurrent** writers cannot be tested there: the B1.4
criterion "concurrent inserts keep the chain valid" (advisory lock) needs the Testcontainers
suite (B0.5) and is still open.

## Repositories

- `appendAuditEvent(db, event)` / `verifyAuditChain(db, realmId)` /
  `verifyAllAuditChains(db)` (B1.4): see docs/architecture/data-model.md#audit-hash-chain.
- `createOidcPayloadStore(db, realmId, model)` (B1.6): the `oidc-provider` adapter for one realm
  and model; the provider factory (B1.7) passes `(model) => createOidcPayloadStore(db, realm, model)`
  as `adapter`. Semantics follow upstream's reference MemoryAdapter:
  `test/oidc-payloads.test.ts` runs one contract suite against both. Every record must expire
  (a missing TTL is refused), expired records are not found, and every query is scoped by realm.
- `createDatabase(config)`: a node-postgres pool for one service role.
