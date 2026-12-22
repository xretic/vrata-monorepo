# packages/testing 🟡

Test helpers shared across the monorepo (task B0.5).

## Contents (target)

- `startPostgres()` / `startValkey()` — Testcontainers for PostgreSQL 18 and Valkey, one
  container per test run, a fresh database per test file (template database clone for speed).
- `migrate(db)` — applies `packages/db/migrations`.
- Factories: `makeRealm`, `makeUser`, `makeClient` with safe random defaults.
- `fakeClock()`, `seededRandom()`.
- `mockUpstreamRealm()` — configures a second Vrata realm as a fake upstream IdP for
  social-login tests.

## Rules

- Never imported by production code (dependency-cruiser rule).
- Generated test secrets are random per run; nothing secret-looking is committed.
