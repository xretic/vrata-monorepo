# Code conventions

## General

- TypeScript strict everywhere (see `tsconfig.base.json`). No `any` (use `unknown` and narrow),
  no non-null assertions in red-zone code, no `enum` (use `as const` objects or union types).
- ESM only. Imports of internal packages use the package name (`@vrata/crypto`), never
  relative paths across package boundaries.
- Functions that can fail in expected ways return a typed result
  (`{ ok: true, value } | { ok: false, error }`); exceptions are for bugs and infrastructure
  failures.
- Validate at the edges: every HTTP input, env var, job payload, DB JSON column and upstream
  response is parsed with a Zod schema before use.
- Time: use injected clocks (`Clock` interface) in domain code so tests can control time.
- Comments explain **why**. Security-relevant code references the rule:
  `// SEC-AUTH-03: same response for unknown users`.

## Naming

| Thing | Style | Example |
|---|---|---|
| Files | kebab-case | `password-policy.ts` |
| Types, classes | PascalCase | `InteractionDetails` |
| Functions, variables | camelCase | `verifyPassword` |
| Constants | UPPER_SNAKE for true constants | `MAX_PASSWORD_LENGTH` |
| DB tables/columns | snake_case | `password_credentials.updated_at` |
| Env vars | `VRATA_` prefix for our own | `VRATA_PUBLIC_AUTH_URL` |
| Error codes (API) | lower_snake | `invalid_credentials` |

## NestJS

- One module per feature folder; controllers thin, services hold logic, repositories in
  `packages/db`.
- DTOs are Zod schemas from `packages/contracts`, used through Standard Schema validation.
- Guards for authN/authZ, never ad-hoc checks inside controllers.
- No `@Res()` passthrough unless necessary (it bypasses interceptors).

## Next.js

- Server components by default; `'use client'` only for interactive leaves.
- Data for console/account pages comes from server-side BFF functions in `src/server/`,
  never from the browser calling backend services.
- No `dangerouslySetInnerHTML`, no inline `<script>`, no external resources.
- Forms: React Hook Form + Zod resolver with schemas from `contracts`.

## Git

- Branches: `feat/B1.13-password-policy`, `fix/F1.3-double-submit`, `docs/...`, `chore/...`.
- Conventional Commits: `feat(idp): add password policy (B1.13)`. Enforced by commitlint.
- Squash-merge PRs; the PR title becomes the commit message.
- Signed commits required, with a DCO sign-off (`git commit -s`); see
  [CONTRIBUTING.md](../../CONTRIBUTING.md#licensing-of-contributions). Enforced locally by
  commitlint (`signed-off-by` rule, lefthook `commit-msg`) and in CI for every commit of a
  pull request. Forgot it? `git rebase --signoff main`, then force-push your branch.
  AI agents committing on your behalf also use `git commit -s`.

## License headers

Every source file (`.ts`, `.tsx`, `.js`, `.mjs`, `.cjs`, …) starts with an SPDX header; after
the shebang if there is one:

```ts
// SPDX-License-Identifier: Apache-2.0
```

Inside any `ee/` directory use `// SPDX-License-Identifier: LicenseRef-Vrata-Enterprise`.
`pnpm license:check` (part of `pnpm verify`) fails on a missing or wrong header. Details:
[licensing policy](../legal/licensing.md).

## Tests

- Name security tests with the rule ID: `it('SEC-PROT-02: rejects authorization request without PKCE', …)`.
- Unit tests next to code (`*.test.ts`); integration tests in `test/` per app;
  e2e in `e2e/`.
- No test talks to the internet. Upstream IdPs are mocked (a second Vrata realm or recorded
  fixtures).
- Deterministic: inject clocks and random sources.
