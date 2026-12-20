# Testing strategy

```
          ▲  few      e2e (Playwright): real browser, full stack in Docker
          │           conformance (OpenID suite), DAST (ZAP)
          │  some     integration (Vitest + Docker): real Postgres/Valkey, HTTP via app.inject
          │  many     unit (Vitest): pure functions, domain rules, crypto, property-based
          ▼
```

| Level | Scope | Runs | Tools |
|---|---|---|---|
| Unit | functions, domain rules, crypto, Zod schemas | every push (lefthook `pre-push` runs `pnpm verify`), every PR | Vitest, fast-check |
| Integration | a NestJS app with real DB/Valkey, HTTP through Fastify `inject` | every PR | Vitest, `@vrata/testing` containers |
| Security | `SEC-*` tests at unit/integration/e2e level | every PR | same tools, filtered with `-t SEC-` |
| Mutation | `packages/crypto`, password policy | nightly + PRs touching them | Stryker |
| e2e | user journeys across apps through Caddy | PRs touching apps, nightly | Playwright + axe-core |
| Conformance | OIDC protocol behaviour | nightly from Phase 2 | OpenID Conformance Suite (Docker) |
| DAST | headers, common web vulns | nightly from Phase 1 | OWASP ZAP baseline |
| Load | login throughput, token endpoint latency | before releases | k6 |

## Coverage thresholds (CI-enforced)

| Package/app | Lines | Branches |
|---|---|---|
| `packages/crypto` | 100% | 100% |
| `packages/domain` | 95% | 90% |
| `apps/idp` | 85% | 80% |
| others | 70% | 60% |

Thresholds apply to full runs (`pnpm test`, `pnpm verify`, CI). A run filtered by test name
(`pnpm test -t SEC-`) covers only part of each suite, so it does not measure coverage
(`scripts/test.mjs`). In a single package, run `pnpm --filter <package> exec vitest run -t SEC-`.

Integration tests need Docker. Without it they are skipped on a laptop, with a warning at the end
of `pnpm test`; in CI a missing Docker engine is an error, so a green CI run always includes
them. If you work without Docker, wait for CI before you call a database change done.

Coverage is a floor, not a goal. A test that executes code without asserting behaviour is worse
than no test, because it gives false confidence.

## What every red-zone change needs

1. Tests for the success path.
2. Tests for each failure path that matters for security (wrong input, expired, replayed,
   wrong realm, wrong client, missing permission).
3. If it implements a `SEC-*` rule: a test named with the ID.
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
