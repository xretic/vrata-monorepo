# Vrata Enterprise Edition (`ee/`)

Everything in this directory is licensed under the [Vrata Enterprise License](LICENSE), **not**
Apache-2.0. It is source-available, not open source: you may read, audit, develop and test it
freely, but production use requires a paid subscription. Everything outside `ee/` is Apache-2.0
and fully usable without any subscription.

Why the split and what goes where: [ADR-0012](../docs/adr/0012-license.md) and the
[licensing policy](../docs/legal/licensing.md).

> [!NOTE]
> The directory is intentionally empty of code for now. Enterprise work starts in Phase 4
> (see [roadmap](../docs/plan/roadmap.md)). Before the first line of code lands here, a lawyer
> must review [LICENSE](LICENSE) and the licensing policy, and the legal entity that sells
> subscriptions must be named on the `Enterprise Licensor:` line of the root
> [NOTICE](../NOTICE). `pnpm license:check` fails on enterprise source files until then.

## Layout (when code arrives)

```
ee/
  LICENSE              Vrata Enterprise License
  apps/<app>/          enterprise entry points (ADR-0014): compose the core bootstrap with ee modules
  packages/<name>/     enterprise packages, e.g. ee/packages/scim, ee/packages/license
```

Add `ee/apps/*` and `ee/packages/*` to `pnpm-workspace.yaml` and to `knip.json` together with the first
enterprise package. Package names use the `@vrata/ee-` prefix (for example
`@vrata/ee-scim`). Each package's `package.json` sets
`"license": "LicenseRef-Vrata-Enterprise"` and `"private": true` (enterprise packages are
never published to npm).

## Rules

1. **One-way dependency.** `ee/` may import the open-source core (`packages/*`); the core
   (`apps/*`, `packages/*`) must never import `ee/`. Enterprise code plugs in through
   extension points that the core exposes and that work without `ee/`.
   Enforced by dependency-cruiser (`core-no-ee` in `.dependency-cruiser.cjs`).
2. **The core builds, tests and runs without `ee/`.** Deleting the directory must leave a
   fully working open-source identity provider.
3. **Every file starts with** `SPDX-License-Identifier: LicenseRef-Vrata-Enterprise`
   (checked by `pnpm license:check`).
4. **Same security bar as the core.** All rules in `AGENTS.md` and
   `docs/security/requirements.md` apply. Enterprise code that touches authentication is red
   zone.
5. **Never paywall security.** Security fixes, MFA, passkeys, brute-force protection and the
   other protections listed in the licensing policy stay in the core.
6. **Never move released features from the core into `ee/`.** Once something shipped under
   Apache-2.0, it stays there.
7. **An expired or missing license never breaks sign-in.** Enterprise features degrade to
   read-only or show warnings to administrators; end users can still authenticate. A license
   check must never make a network call by default (offline, signed license keys).
