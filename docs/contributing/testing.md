# Testing strategy

```
          ▲  few      e2e (Playwright): real browser, full stack in Docker
          │           conformance (OpenID suite), DAST (ZAP)
          │  some     integration (Vitest + Docker Compose): real Postgres/Valkey, HTTP via app.inject
          │  many     unit (Vitest): pure functions, domain rules, crypto, property-based
          ▼
```

| Level | Scope | Runs | Tools |
|---|---|---|---|
| Unit | functions, domain rules, crypto, Zod schemas | every commit (lefthook: changed packages), every PR | Vitest, fast-check |
| Integration | a NestJS app with real DB/Valkey, HTTP through Fastify `inject` | every PR | Vitest, Docker Compose |
| Security | `SEC-*` tests at unit/integration/e2e level | every PR | same tools, filtered with `-t SEC-` |
| Mutation | `packages/crypto`, password policy | nightly + PRs touching them | Stryker |
| e2e | user journeys across apps through Caddy | PRs touching apps, nightly | Playwright + axe-core |
| Conformance | OIDC protocol behaviour | nightly from Phase 2 | OpenID Conformance Suite (Docker) |
| DAST | headers, common web vulns | every PR | OWASP ZAP baseline (`pnpm test:system --scan`) |
| Load | login throughput, token endpoint latency | before releases | k6 |

`pnpm test:integration` runs the tests in each package's `integration/` directory (db, idp, worker)
on real PostgreSQL 18 and Valkey: concurrent writers, row locks, role settings, the Valkey ACL,
BullMQ. The services come from `compose.yaml`, in a Compose project and volumes of their own that are
removed afterwards. It needs Docker, and `docker compose down` first if the development stack runs.
CI runs it on every PR. Everything that one connection can show stays in the faster PGlite tests.

`pnpm test:system` builds the images of all services and web apps, starts the backend with PostgreSQL, Valkey
and Caddy, and takes the first administrator from `vrata admin bootstrap` through password, TOTP and
token refresh to admin-api (`apps/admin-api/integration/journey.ts`). It covers what no other test
reaches: the Dockerfiles, the Compose files, Caddy's routes and headers, the operator CLI and a clean
stop. CI, which runs it on every PR, adds `--production`: the same images started from
`compose.prod.yaml` with secrets owned as the docs ask. It needs Docker and `pnpm dev:setup`.

`--scan`, which CI adds as well, lets OWASP ZAP look at the idp behind Caddy
([`infra/zap/baseline.yaml`](../../infra/zap/baseline.yaml)). The scan is passive: it reads answers and
attacks nothing. It fails on a finding of medium risk or higher, and on an answer the plan does not
expect. Fix a finding; if it is none, add an `alertFilter` for exactly those addresses with the reason.
Afterwards CI scans the images of this run with Trivy. The system test starts login, console and demo-rp,
but the plan does not cover their pages yet.

## Coverage thresholds (CI-enforced)

| Package/app | Lines | Branches |
|---|---|---|
| `packages/crypto` | 100% | 100% |
| `packages/domain` | 95% | 90% |
| `apps/idp` | 85% | 80% |
| others | 70% | 60% |

Coverage is a floor, not a goal. A test that executes code without asserting behaviour is worse
than no test, because it gives false confidence.

## What every red-zone change needs

1. Tests for the success path.
2. Tests for each failure path that matters for security (wrong input, expired, replayed,
   wrong realm, wrong client, missing permission).
3. If it implements a `SEC-*` rule: a test named with the ID. `pnpm sec:check` (part of
   `pnpm verify`) fails when a Phase 0 or 1 rule has neither such a test nor a stated reason.
4. If it fixes a vulnerability: a regression test that fails before the fix.

## e2e specifics

Until the full stack runs in Docker (B0.6), `pnpm e2e` starts the built `login`, `console` and
`demo-rp` against stand-ins in `e2e/backend/`: the real `oidc-provider` with our routes, cookies
and contracts, an admin-api and the few Valkey commands in memory, and a TLS proxy with the routes
of the Caddyfile. It needs Node, `openssl` (part of Git for Windows) and Chrome, not Docker. It
tests the frontend, **not** `apps/idp` or `apps/admin-api`: run the same tests against the full
stack once B0.6 lands. `pnpm --filter @vrata/e2e stack` keeps the stand-ins running for a look in
the browser.


- Mail is read through the Mailpit HTTP API.
- WebAuthn uses Chromium's virtual authenticator via CDP (`WebAuthn.addVirtualAuthenticator`).
- TOTP codes are computed in the test from the enrollment secret.
- Social login uses a second Vrata realm (`upstream`) as a fake Google, so no internet is
  needed.
- Every page visited gets an axe accessibility scan; serious/critical violations fail the test.
