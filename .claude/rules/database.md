---
paths:
  - "packages/db/**"
---

# Database rules (PostgreSQL 18, Drizzle)

- Use the `/db-migration` skill for any schema change.
- Committed migrations are immutable (a hook blocks edits). Fix mistakes with a new migration.
- Expand → migrate → contract: a migration must work with the currently deployed app version.
  Never rename or drop a column in the same release that stops using it.
- Create indexes on large tables with `CREATE INDEX CONCURRENTLY` in their own migration.
- New tenant-owned tables have `realm_id uuid not null references realms(id)` and an index
  starting with `realm_id`.
- Secrets that must be recovered: `bytea` column with `_enc` suffix, written through
  `@vrata/crypto` envelope encryption with AAD = table, column, row ID.
- Secrets that must only be verified: `_hash` suffix.
- Grants for new tables are part of the migration (`vrata_idp`, `vrata_admin`, `vrata_worker`
  need explicit rights; default is none). `audit_events` stays insert-only for apps.
- Repositories return domain types, not Drizzle rows, and never build SQL from strings.
