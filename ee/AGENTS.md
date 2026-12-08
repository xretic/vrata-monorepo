# ee/ — Vrata Enterprise Edition 🔴

Source-available code under the [Vrata Enterprise License](LICENSE), not Apache-2.0. Read
[README.md](README.md) and [ADR-0012](../docs/adr/0012-license.md) before changing anything
here. Red zone: every change needs the lead maintainer's review.

## Rules for agents

- Do not add code here unless the task in `docs/plan/*.md` says the feature is enterprise
  **and** an ADR records that decision. When in doubt, the feature belongs in the
  Apache-2.0 core.
- Never move code from `apps/*` or `packages/*` into `ee/`. Never copy enterprise code into
  the core.
- The core must not import `ee/`. If an enterprise feature needs a hook in the core, add a
  generic extension point to the core (with tests that pass without `ee/`) in a separate PR.
- Every source file starts with `// SPDX-License-Identifier: LicenseRef-Vrata-Enterprise`.
- Never edit `LICENSE` in this directory, the root `LICENSE`, `NOTICE` or `TRADEMARKS.md`.
  Licensing changes are made by the maintainers, with legal review.
- License-key verification uses `@vrata/crypto` only, works offline, and must never block
  end-user sign-in when a license is missing or expired.
