# Licensing policy

How Vrata is licensed, what is open source and what is enterprise, and the promises we make to
users. The decision and its reasoning: [ADR-0012](../adr/0012-license.md).

> Not legal advice. A lawyer reviews this policy, [`ee/LICENSE`](../../ee/LICENSE) and
> [`TRADEMARKS.md`](../../TRADEMARKS.md) before the first enterprise code is published.

## Summary

| Part | License | Who can use it in production |
|---|---|---|
| Everything outside `ee/` (apps, packages, SDKs, Docker images, Helm chart, docs) | [Apache-2.0](../../LICENSE) | Anyone, for any purpose, free of charge |
| `ee/` directories and files marked `LicenseRef-Vrata-Enterprise` | [Vrata Enterprise License](../../ee/LICENSE) | Subscription holders; anyone may read, audit, develop and test |
| The name "Vrata" and the logo | [Trademark policy](../../TRADEMARKS.md) | Truthful references freely; product and service names need permission |
| Contributions | Apache-2.0 inbound = outbound, [DCO](../../DCO) sign-off | — |

## How a file's license is determined

1. Its `SPDX-License-Identifier` header, if present.
2. Otherwise: files under any `ee/` directory are enterprise; everything else is Apache-2.0.

Header format (first line, or second after a shebang):

```ts
// SPDX-License-Identifier: Apache-2.0
```

```ts
// SPDX-License-Identifier: LicenseRef-Vrata-Enterprise
```

`pnpm license:check` (part of `pnpm verify`) fails if a source file has no header or the wrong
one for its location. Files we do not write by hand (lockfile, generated migrations metadata,
`next-env.d.ts`) are exempt.

## What belongs in the open-source core

**The core is a complete, production-ready identity provider for a single organization.** A
startup or a mid-size company must be able to run it in production, securely, without ever
paying. In particular, these always stay in the core:

- **All security protections**: PKCE, rotating refresh tokens, key rotation, encryption at
  rest, brute-force and credential-stuffing protection, breached-password checks, rate
  limiting, CSP, audit events in the database.
- **All authentication methods for end users**: passwords, passkeys/WebAuthn, TOTP, recovery
  codes, e-mail OTP, social login, generic OIDC upstream providers.
- **Security fixes**, for every supported release, published to everyone at the same time.
- **Standard protocols needed to integrate with anything**: OpenID Connect, OAuth 2.1 grants,
  discovery, JWKS, introspection, revocation, logout.
- Multi-realm, the admin console, the management API, webhooks, config-as-code, themes,
  backups, the Docker and Helm deployment.

## What can be enterprise

A feature is a candidate for `ee/` only if **all** of these are true:

1. It is mainly needed by **large organizations** (the buyer is an IT or security department,
   not an individual developer).
2. Leaving it out does **not** make a small deployment less secure.
3. It is **new**: it was never released under Apache-2.0.
4. It can be built **on top of extension points** of the core, without the core importing it.

Typical candidates (to be decided one by one, each with an ADR, when Phase 4 starts):

| Area | Example features |
|---|---|
| Large-scale administration | Delegated / fine-grained admin roles across many realms, admin approval workflows |
| Compliance | Long-term archival to WORM storage, compliance reports (audit search and export to OTLP/syslog/HTTP stay in the core: B3.7) |
| B2B at scale | Self-service SSO and SCIM setup portal for customers' IT admins |
| Operations | Multi-region / active-active tooling, zero-downtime upgrade orchestration |
| Builds | FIPS-validated builds, long-term-support (LTS) releases |

Features on the [roadmap](../plan/roadmap.md) that are **not** decided yet (SAML, SCIM, LDAP,
organizations, actions, Keycloak import, token exchange) default to the core unless their ADR
shows they meet all four criteria. Keycloak import in particular stays in the core: it drives
adoption.

## What an enterprise subscription includes

Beyond the `ee/` features, a subscription can sell things that are not code:

- support with response-time SLAs and a private channel;
- long-term-support releases with backported fixes;
- help with migration (for example from Keycloak or Auth0) and architecture reviews;
- legal terms companies need: warranty, indemnification, invoices.

It never includes earlier or exclusive access to security fixes: everyone gets them at the
same time (see [SECURITY.md](../../SECURITY.md)).

## Promises to users

These promises are part of the project's trust model. Changing one needs a new ADR, a public
announcement and at least one minor release of notice.

1. Security fixes and security protections are never enterprise-only.
2. A feature released under Apache-2.0 is never moved into `ee/` or removed to sell it.
3. A missing, invalid or expired enterprise license never prevents end users from signing in.
   Enterprise features degrade (read-only, admin warnings); authentication keeps working.
4. License keys are verified offline. The core never requires telemetry, registration or a
   call home; any telemetry is opt-in.
5. Enterprise code is published as source so customers and researchers can audit it.

## Technical rules

- The core (`apps/*`, `packages/*`) never imports `ee/` (`core-no-ee` rule in
  `.dependency-cruiser.cjs`). The core builds, tests and runs with `ee/` deleted.
- Enterprise packages live in `ee/packages/<name>`, are `"private": true` and declare
  `"license": "LicenseRef-Vrata-Enterprise"`.
- Open-source release artifacts (npm packages, the default Docker images) do not contain
  `ee/` code. Enterprise images are built and tagged separately.
- License-key verification goes through `@vrata/crypto` (signed keys, offline).

## Dependencies

The core is distributed under Apache-2.0, so every dependency must allow that. Allowed and
denied licenses are listed in [supply chain](../security/supply-chain.md#licenses).

## Before the first sale (checklist)

- [ ] Legal entity created and named in [`NOTICE`](../../NOTICE) on the `Enterprise Licensor:` line
      (`pnpm license:check` refuses enterprise source files until then).
- [ ] Lawyer review of `ee/LICENSE`, this policy, `TRADEMARKS.md` and the subscription terms.
- [ ] Final product name chosen, checked for conflicts and registered as a trademark.
- [ ] Release pipeline generates `THIRD-PARTY-NOTICES` for every artifact.
- [ ] Separate build and image names for enterprise artifacts.
- [ ] Offline license-signing key and procedure in place (hardware key or KMS, key ID, rotation,
      backup), per [ADR-0015](../adr/0015-license-keys.md).
