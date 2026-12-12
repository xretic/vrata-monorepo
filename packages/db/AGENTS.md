# packages/db 🔴

Drizzle ORM schema, SQL migrations and repositories for PostgreSQL 18. Design:
`docs/architecture/data-model.md`. Use the `/db-migration` skill for schema changes.

## Layout

```
src/schema/          Drizzle table definitions (one file per aggregate)
src/repositories/    typed data access used by apps (return domain types; B1.2b)
src/client.ts        pool creation per service role (B1.2b)
src/migrator.ts      applies migrations: lock, one transaction each, hash check
src/migrate.ts       entry point of the one-off `migrate` job, as vrata_owner
migrations/          generated + reviewed SQL (immutable once merged)
drizzle.config.ts
```

## Rules

- Apps never import `drizzle-orm` directly; they use repositories from this package.
- Every query on tenant-owned tables filters by `realm_id`.
- No string-built SQL. `sql` template tag only with bound parameters.
- Encryption/decryption of `_enc` columns happens in repositories via `@vrata/crypto`, with
  AAD = table, column, row ID.
- Migrations: forward-only, expand/contract, grants included, `CONCURRENTLY` for big indexes,
  never edited after merge (a Claude Code hook blocks it).
- Read the generated SQL before you commit it. drizzle-kit quotes unknown types and adds
  `CREATE SCHEMA`; grants and their reasons are written by hand in the same file.
- A new table needs a row in `RIGHTS` (`src/migrator.test.ts`), also when nobody gets rights.
- Database tests run in CI and on machines with Docker (`@vrata/testing`).
- Drizzle is pinned to the 0.45 line until 1.0 is GA (ADR-0007).
