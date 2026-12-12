# packages/testing 🟡

Test helpers shared across the monorepo (task B0.5: B0.5a containers, B0.5b
`describeExtensionPointContract`, factories with the tables they fill).

## Contents

- `startPostgres()`, `startValkey()`: throwaway containers with the image and configuration of
  `compose.yaml`. PostgreSQL runs `infra/postgres/init`, so roles, schema and extensions are
  the real ones. Valkey uses `infra/valkey/users.acl.template`, the ACL of `pnpm dev:setup`.
- `dockerAvailable()`: every container test is wrapped in
  `describe.skipIf(!dockerAvailable())`.
- Planned: `fakeClock()`, `seededRandom()`, `mockUpstreamRealm()` (a second Vrata realm as a
  fake upstream IdP).

## Rules

- Never imported by production code (dependency-cruiser rule).
- Generated test secrets are random per run; nothing secret-looking is committed.
- Start one container per test file in `beforeAll` and stop it in `afterAll`. A new container
  is a new, empty database.
- No Docker: skipped on a laptop (`pnpm test` prints a warning), an error in CI
  (`scripts/test.mjs`). This is the only allowed skip. Never add another condition to it.
- `beforeAll` may have to pull an image: set `hookTimeout: 180_000` in the package's Vitest
  config. An interrupted run (Ctrl+C, a hook timeout) can leave a container behind; remove them
  with `docker rm -f $(docker ps -aq --filter label=org.vrata.test=1)`.
- Containers are started with the `docker` command, not the `testcontainers` package: that one
  brings some sixty transitive packages, and `ssh2` and `cpu-features` have install scripts
  that `strictDepBuilds` blocks.
