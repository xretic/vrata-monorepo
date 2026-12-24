# Supply-chain security

The npm ecosystem saw several large worm-style compromises in 2025–2026 (for example the
"Shai-Hulud" waves) that spread through install scripts and stolen publish tokens. An
identity provider is a high-value target, so the defaults here are strict.

## Package manager (pnpm 12)

`pnpm-workspace.yaml` enforces:

| Setting | Value | Why |
|---|---|---|
| `minimumReleaseAge` | `4320` (3 days) | Most malicious versions are detected and pulled within hours to days; we never install a version younger than 3 days. Security patches we urgently need can be added to `minimumReleaseAgeExclude` by exact version, with a PR comment. |
| `trustPolicy` | `no-downgrade` | Fails if a package version has weaker provenance/trust than earlier versions (typical sign of a hijacked publish). |
| `strictDepBuilds` | `true` | Install fails if a dependency wants to run a build script that is not explicitly allowed. |
| `allowBuilds` | explicit map | Only packages we reviewed may run install scripts (for example `argon2`, `esbuild`, `@swc/core`, `sharp`). |
| `blockExoticSubdeps` | `true` | Transitive dependencies may not come from git URLs or tarballs. |

Also:

- The lockfile is committed; CI and Docker use `pnpm install --frozen-lockfile`.
- `packageManager` in `package.json` pins the pnpm version (pnpm 12 also refuses unknown settings in
  `pnpm-workspace.yaml`, so a misspelled policy fails loudly instead of being ignored).
- Renovate groups updates, respects `minimumReleaseAge`, pins GitHub Actions and Docker
  images by digest, and labels security updates for fast review.

## Adding a dependency (checklist, required in the PR description)

1. What problem does it solve that ~50 lines of our own code cannot?
2. Maintainers, release history, weekly downloads, open security advisories.
3. Does it have install scripts? Native code? Network access at runtime?
4. Size of its transitive dependency tree (`pnpm why`, `pnpm licenses list`).
5. License on the allow-list below (`pnpm licenses list`).

Red-zone packages (`packages/crypto`, `apps/idp`) prefer zero new dependencies.

## Licenses

The core is distributed under Apache-2.0 and enterprise code under a commercial license
([ADR-0012](../adr/0012-license.md)), so every runtime dependency must allow both.

| Category | Licenses | Rule |
|---|---|---|
| Allowed | MIT, MIT-0, ISC, BSD-2-Clause, BSD-3-Clause, Apache-2.0, 0BSD, BlueOak-1.0.0, Unlicense, CC0-1.0, Python-2.0, Zlib, CC-BY-3.0 / CC-BY-4.0 (data/docs only) | Use freely; keep their notices in `THIRD-PARTY-NOTICES`. |
| Review | MPL-2.0, LGPL-2.1, LGPL-3.0 (for example `sharp`'s prebuilt libvips), EPL-2.0 | Allowed only as unmodified, separately loaded libraries; a maintainer approves in the PR and we never patch their files. |
| Denied | everything else, in particular GPL-2.0, GPL-3.0, AGPL-3.0 (any variant), SSPL-1.0, BUSL-1.1, Elastic-2.0, Commons Clause, "non-commercial" licenses | Would force our code under their terms or forbid commercial use. |

**Enforcement.** The dependency-review CI job uses an **allow-list** (`allow-licenses` in
`.github/workflows/security.yml`) containing the Allowed and Review licenses. An SPDX
expression with alternatives, such as `(MIT OR GPL-3.0-or-later)`, passes because we can use
it under MIT; a license that is not on the list fails the job. Review licenses pass CI, so the
reviewer checks the license line of the supply-chain checklist in the PR. To allow a new
license, change the workflow and this table in the same PR (the lead maintainer approves). Packages whose
license cannot be detected are reported by the job and must be checked by hand
(`pnpm licenses list`).

Dev-only tools that are never shipped (linters, test runners) follow the same list, so that a
dev dependency can never silently become a runtime one.

## CI checks

| Check | Tool | Blocks merge |
|---|---|---|
| Static analysis | CodeQL (JavaScript/TypeScript, security-extended) | yes (high/critical) |
| Secrets | gitleaks | yes |
| Known vulnerabilities in deps | osv-scanner | yes (high/critical, with reviewed ignore list) |
| Dependency review on PRs | `actions/dependency-review-action` | yes (high/critical, license deny-list) |
| GitHub Actions security | zizmor | yes |
| Container images | Trivy, on every PR | yes (medium and higher, if a fix exists) |
| Published images | Trivy, before signing (`release.yml`) | yes (critical, if a fix exists) |
| Repo posture | OpenSSF Scorecard | report only |

The repository is private and has no GitHub Advanced Security, so GitHub's code scanning page is not
available. CodeQL findings are therefore shown as annotations of the check itself, and Scorecard writes
its report to the summary of the run on `main`. Dependency review needs the same option and **cannot
pass until the repository is public**. Until then `pnpm license:deps`, part of the Verify job, holds
all installed dependencies against the same allow-list, and osv-scanner finds the vulnerable ones.

## Releases

- Images built in GitHub Actions only (never from a laptop), multi-arch, pushed to GHCR.
- SBOM (SPDX) generated with Syft and attached as an attestation.
- Keyless signing with cosign using GitHub OIDC; build provenance via
  `actions/attest-build-provenance`.
- Users can verify: `cosign verify ghcr.io/<org>/vrata-idp:<tag> --certificate-identity-regexp … --certificate-oidc-issuer https://token.actions.githubusercontent.com`.
- npm packages (SDKs, Phase 5) are published with npm trusted publishing (OIDC, no long-lived
  tokens) and provenance.

## Developer machines

- 2FA (passkey preferred) on GitHub and npm accounts, required by org policy.
- Signed commits (SSH signing key) required by branch protection.
- Do not run `pnpm dlx`/`npx` on unknown packages in this repository's directory.
