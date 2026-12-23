# packages/testing 🟡

Test helpers shared across the monorepo (task B0.5). **Not created yet.** Real PostgreSQL and Valkey
come from Docker Compose (`scripts/integration.mjs`, `scripts/system-test.mjs`), not from this
package; `testcontainers` was rejected because of the install scripts in its dependencies
([stack.md](../../docs/stack.md)).

## Contents (target)

- Factories: `makeRealm`, `makeUser`, `makeClient` with safe random defaults.
- `fakeClock()`, `seededRandom()`.
- `mockUpstreamRealm()` — configures a second Vrata realm as a fake upstream IdP for
  social-login tests.

## Rules

- Never imported by production code (dependency-cruiser rule).
- Generated test secrets are random per run; nothing secret-looking is committed.
