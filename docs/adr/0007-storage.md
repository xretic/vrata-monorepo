# ADR-0007: PostgreSQL 18 + Drizzle ORM; Valkey + BullMQ

- **Status:** Accepted
- **Date:** 2026-12-07

## Decision

- **PostgreSQL 18**: transactional, row-level security, `citext`, built-in `uuidv7()`.
- **Drizzle ORM 0.45.x** (current stable) with `drizzle-kit` SQL migrations, reviewed as
  SQL. Drizzle 1.0 is in release candidates with breaking changes between RCs; we upgrade when
  it is GA. All DB access goes through repositories in `packages/db`, so the upgrade touches
  one package.
- **Valkey 8** (BSD-licensed Redis fork) for rate limiting (`rate-limiter-flexible`), BullMQ
  queues, and BFF session storage. Valkey data is allowed to be lost except queued jobs (AOF
  persistence on).

## Alternatives considered

| Option | Why not |
|---|---|
| Prisma | heavier runtime, less control over generated SQL, RLS session variables awkward |
| Kysely | excellent; viable alternative. Drizzle chosen for schema-as-code and generated migrations that newcomers can read. |
| Redis | license changes since 2024; Valkey is the community fork with compatible protocol |
| Storing oidc payloads in Valkey only | loses grants and refresh tokens on Valkey loss |

## Consequences

- Migrations are forward-only and expand/contract (see [data-model](../architecture/data-model.md#migrations-policy)).
- `uuidv7()` requires PostgreSQL 18; managed providers must offer 18.
