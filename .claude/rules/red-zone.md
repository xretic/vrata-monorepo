---
paths:
  - "packages/crypto/**"
  - "packages/egress/**"
  - "packages/db/**"
  - "packages/domain/**"
  - "packages/server/**"
  - "packages/storage/**"
  - "packages/passwords/**"
  - "packages/next-kit/**"
  - "apps/idp/**"
  - "apps/admin-api/src/auth/**"
  - "apps/console/src/server/**"
  - "apps/console/src/app/(auth)/**"
  - "apps/login/src/server/**"
  - "apps/*/src/proxy.ts"
  - "infra/caddy/**"
  - "docs/security/**"
  - "docs/adr/**"
  - "docs/legal/**"
  - "ee/**"
  - "LICENSE"
  - "NOTICE"
  - "DCO"
  - "TRADEMARKS.md"
---

# Red zone: security-critical code

You are touching code where a mistake can compromise every user and every relying party.

Before editing:

1. Re-read `docs/security/requirements.md` and the parts of `docs/security/threat-model.md`
   that apply. Name the `SEC-` rules this change touches.
2. Present a plan and wait for explicit human approval. The human must be the lead
   maintainer or have them in the loop: `.github/CODEOWNERS` requires their review anyway.
3. Write or update the failing `SEC-…` tests first.

While editing:

- Do not add dependencies. Do not call `node:crypto` outside `packages/crypto`.
- Do not change error messages or status codes of authentication endpoints without checking
  SEC-AUTH-03 (enumeration).
- Do not touch `oidc-provider` configuration options you have not looked up in its docs for
  the installed major version.
- Keep the change minimal; refactors go in separate PRs.

After editing: run `pnpm verify` and `pnpm test -t SEC-`, then run `/sec-review`.
