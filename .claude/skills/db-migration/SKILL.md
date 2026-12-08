---
name: db-migration
description: Change the PostgreSQL schema safely — edit Drizzle schema, generate and review the SQL migration, add grants and tests. Use for any change under packages/db/src/schema or whenever a table, column, index or grant changes.
---

# Database migration (red zone)

1. State the change and why. Check `docs/architecture/data-model.md`; if the doc does not
   cover the new structure, update it in the same change.
2. Classify the migration:
   - **expand** (add table/column/index, nullable or with default) — safe to deploy before app
     code;
   - **contract** (drop/rename/tighten) — only after no deployed version uses the old shape.
   Never combine both in one migration.
3. Edit the Drizzle schema in `packages/db/src/schema/`. Conventions: UUIDv7 primary keys
   (`default uuidv7()`), `realm_id` on tenant-owned tables, `timestamptz`, `_enc`/`_hash`
   suffixes for secrets.
4. Ask the human to run `pnpm db:generate` (or run it if approved). Open the generated SQL and
   review it line by line:
   - indexes on existing large tables → move to a separate migration with
     `CREATE INDEX CONCURRENTLY` (and no transaction);
   - add `GRANT` statements for `vrata_idp`, `vrata_admin`, `vrata_worker` as needed (default:
     no rights);
   - no data-destroying statements unless this is an approved contract step.
5. Update repositories in `packages/db/src/repositories/` and their tests (Testcontainers).
6. Add a test that the expected role can (and other roles cannot) access the new table.
7. Run `pnpm --filter @vrata/db test` and `pnpm verify`.
8. Remind the human: committed migrations are immutable; this one becomes immutable on merge.
