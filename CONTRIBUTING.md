# Contributing to Vrata

Thanks for helping. Vrata is security software, so the process is a bit stricter than usual.

## Before you start

1. Read [AGENTS.md](AGENTS.md) — it is the short version of every rule, for humans and AI
   agents alike.
2. Set up your environment: [docs/contributing/dev-setup.md](docs/contributing/dev-setup.md).
3. Find or open an issue. For anything beyond a small fix, agree on an approach in the issue
   before writing code.

## Workflow

1. Branch from `main`: `feat/B1.13-password-policy`, `fix/…`, `docs/…`.
2. Make small, focused changes with tests. Security-relevant tests carry their `SEC-` ID.
3. Run `pnpm verify` before pushing.
4. Open a PR using the template. Fill every section honestly.
5. CI must be green; code owners review (security-critical paths always need a maintainer).
6. Squash-merge with a Conventional Commit title.

## Rules that are never negotiable

- Never commit secrets, real tokens or personal data, not even in tests.
- Never weaken a check to make CI pass. Open an issue instead.
- No new dependency without the supply-chain checklist in the PR.
- No protocol logic outside `oidc-provider`/`openid-client`; no cryptography outside
  `packages/crypto`.

## Using AI assistants

Welcome, with responsibility: you must understand and be able to explain every line you submit.
See [docs/contributing/ai-workflow.md](docs/contributing/ai-workflow.md).

## Licensing of contributions

Vrata is open core: everything outside `ee/` is [Apache-2.0](LICENSE); `ee/` directories are
under the [Vrata Enterprise License](ee/LICENSE). Details:
[docs/legal/licensing.md](docs/legal/licensing.md).

- **Inbound = outbound.** Every contribution, wherever it lands in the repository, is
  submitted under Apache-2.0 (section 5 of the license). There is no CLA. This also allows the
  project to use contributions inside `ee/`.
- **Developer Certificate of Origin.** By contributing you certify the [DCO](DCO): you wrote
  the change or have the right to submit it under Apache-2.0. Sign off every commit with
  `git commit -s`, which adds `Signed-off-by: Your Name <you@example.com>` with your real
  name. Commits must also be cryptographically signed (SSH or GPG).
- **SPDX header.** Every new source file starts with
  `// SPDX-License-Identifier: Apache-2.0` (or `LicenseRef-Vrata-Enterprise` inside `ee/`).
  `pnpm license:check` verifies it.
- **Copied code.** Do not paste code from other projects, Stack Overflow or AI output that
  reproduces a licensed source unless its license is on the allow-list in
  [supply chain](docs/security/supply-chain.md#licenses); keep its copyright notice and
  mention it in the PR.
- **Name and logo.** Covered by [TRADEMARKS.md](TRADEMARKS.md), not by Apache-2.0.

## Reporting security issues

Not via issues or PRs. See [SECURITY.md](SECURITY.md).
