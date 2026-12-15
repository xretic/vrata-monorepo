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

`test/migration.test.ts` runs the SQL block of `infra/postgres/init/10-roles.sh` (roles made
`NOLOGIN`) and the real migrations in **PGlite** (PostgreSQL compiled to WASM, in-process), then
pins the complete grant matrix (SEC-DATA-02), column-level grants and constraints. PGlite is a
newer major than production; the Testcontainers suite (B0.5) repeats the checks on
PostgreSQL 18. Any grant change must change the matrix in that test.
