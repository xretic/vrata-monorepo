# ADR-0014: Compose enterprise features at build time through typed extension points

- **Status:** Proposed
- **Date:** 2026-12-07
- **Deciders:** Roma (red zone: `docs/adr/`)

## Context

[ADR-0012](0012-license.md) splits Vrata into an Apache-2.0 core and enterprise code in `ee/`,
with two hard rules: the core never imports `ee/`, and the core builds, tests and runs with
`ee/` deleted. Enterprise features (Phase 4) still need to change behaviour inside the core
services: stream audit events somewhere, add an identity source, refine admin permissions,
contribute admin API routes.

Forces:

- **Security.** Vrata is an identity provider. Any mechanism that loads code at run time from
  a path, a URL or an environment variable is a code-injection and supply-chain risk on the
  most sensitive process we run.
- **Protocol integrity.** OAuth/OIDC logic belongs to `oidc-provider` (AGENTS.md rule 1).
  Extensions must not be able to bend protocol handling.
- **Testability.** The open-source build must be fully tested on its own, and every enterprise
  implementation must be tested against the same contract as the core default.
- **Team size.** Two people. The mechanism must be boring: plain TypeScript and NestJS
  dependency injection, no plugin framework.
- **Cost of retrofitting.** If the apps are written with a single hard-wired `main.ts` and
  concrete classes everywhere, adding enterprise features later means invasive refactors of
  red-zone code. A small seam now is cheap.

## Decision

**Enterprise features are composed into separate enterprise builds at build time, through a
small set of typed extension points that the core defines and gives default
implementations for.**

### 1. Composition roots

Every NestJS app is split into a reusable bootstrap and a thin entry point:

```
apps/idp/src/
  app.module.ts        builds the module graph from BootstrapOptions
  bootstrap.ts         export async function bootstrapIdp(options: BootstrapOptions)
  main.ts              open-source entry: bootstrapIdp({ extensions: [] })
```

`bootstrap.ts` is exported from the app's `package.json` (`"exports": { "./bootstrap": … }`).
Enterprise entry points live in `ee/apps/<app>/src/main.ts`; they import the core bootstrap
and the enterprise packages and pass them in:

```ts
// ee/apps/idp/src/main.ts (Phase 4)
// SPDX-License-Identifier: LicenseRef-Vrata-Enterprise
import { bootstrapIdp } from '@vrata/idp/bootstrap';
import { auditStreaming } from '@vrata/ee-audit-streaming';
await bootstrapIdp({ extensions: [auditStreaming()] });
```

The same Dockerfiles build both variants (`PACKAGE=@vrata/idp` or `PACKAGE=@vrata/ee-idp`),
producing separate images (`vrata/idp`, `vrata/idp-enterprise`). Open-source images never
contain `ee/` code.

### 2. Extension points (`packages/extensions`)

A new pure-TypeScript package `@vrata/extensions` (no I/O, no dependencies besides
`@vrata/contracts` types) defines:

- `defineExtensionPoint<T>({ id, version, cardinality })` — an identifier such as
  `audit.sink@1`, the TypeScript interface `T`, and whether the point takes **one**
  implementation (a strategy with a core default) or **many** (contributors).
- `VrataExtension` — `{ name, version, requires: { entitlements: string[] }, contributes }`.
- A registry built once during bootstrap, validated, then frozen. NestJS providers resolve
  each point from the registry, falling back to the core default.

Bootstrap **fails fast** if an extension targets an unknown point, a point version it does not
support, or contributes twice to a single-cardinality point.

### 3. Rules

1. **No runtime code loading.** The extension list is fixed in source code at build time. No
   `import()` of paths from configuration, no plugin directories, no remote modules.
2. **Extension points surround the protocol, never replace it.** They may contribute to
   documented `oidc-provider` hooks (for example extra token claims), but never handle
   protocol messages, validate tokens or change grant logic.
3. **A point exists only with a core default and a contract test suite.** The suite lives in
   `@vrata/testing` (`describeExtensionPointContract(point, factory)`); the core default and
   every enterprise implementation must pass it.
4. **Failure semantics are declared per point**: security decisions fail **closed** (an
   exception in `admin.authorization` denies the request); observability and integration
   sinks fail **open** for the user (an exception in `audit.sink` never blocks a sign-in; the
   event stays in the outbox, see [ADR-0017](0017-domain-events-outbox.md)).
5. **Entitlements are checked by the registry**, not by each feature: an extension whose
   `requires.entitlements` are not covered by the current license state runs in the mode
   defined by [ADR-0015](0015-license-keys.md).
6. **Add a point only when needed.** A new extension point requires a concrete second
   implementation (enterprise or planned core) and is reviewed like an API: it is versioned
   (see [ADR-0016](0016-versioning-and-support.md)).

### 4. Initial catalog

Points are introduced with the task that first needs them, not all at once.

| Point | Cardinality | Core default | First needed | Possible later implementations |
|---|---|---|---|---|
| `license.state@1` | one | community (no entitlements) | B0.9 | enterprise license verifier (ADR-0015) |
| `health.contributor@1` | many | DB + Valkey checks | B0.9 | extension self-checks |
| `admin.authorization@1` | one | fixed roles `owner/admin/viewer` (B1.19) | B1.19 | delegated fine-grained admin |
| `events.subscriber@1` | many | e-mail and webhook dispatch (worker) | B1.25 | SIEM / data-lake streaming |
| `keys.provider@1` | one | KEK from file (B1.1) | B1.1 | OpenBao/Vault transit, cloud KMS (B5.3) |
| `claims.contributor@1` | many | none | B3.3 | organization claims (B4.1) |
| `identity.connector@1` | many | generic OIDC + social (B2.2) | B2.2 | LDAP, SAML (Phase 4, ADR decides core vs ee) |
| `admin.routes@1` | many | none | B4.0 | enterprise admin API modules under `/v1/…` with core guards |

### 5. Console (Next.js)

The console discovers what the server supports from `GET /v1/capabilities` on admin-api
(features, entitlements, license state) and hides what is unavailable. That endpoint is part of
B1.20. How enterprise UI code is composed into an enterprise console build is decided in a
follow-up ADR at the start of Phase 4, when Next.js composition can be tested on real pages.

## Alternatives considered

| Option | Complexity | Security | Pros | Cons |
|---|---|---|---|---|
| **Build-time composition + typed points (chosen)** | low | strong: no dynamic loading | plain DI, testable, OSS images contain no ee code | two image variants per app |
| Runtime plugins (load modules from a directory or `VRATA_PLUGINS`) | medium | weak: code injection, unsigned code | one image, third parties can extend | the most attacked mechanism in IdPs (Keycloak SPIs, Java deserialization); review burden |
| Enterprise features as separate services | high | good isolation | independent deploys | network hops on the auth path, more ops for a team of two, contradicts ADR-0002 |
| One build with ee code inside, switched by license | low | medium | single image | OSS images would ship non-Apache code (contradicts ADR-0012); "remove the check" forks |
| Long-lived enterprise fork/branch | medium | medium | no seams needed | permanent merge conflicts in red-zone code |

## Consequences

- B0.4 must create the `bootstrap.ts` / `main.ts` split from the start; a new task B0.9 creates
  `packages/extensions` with `license.state` and `health.contributor`, and the contract-test
  helper in `@vrata/testing`.
- Phase 4 starts with B4.0: enterprise app entries in `ee/apps/*`, enterprise images, and the
  license verifier.
- dependency-cruiser keeps enforcing `core-no-ee`; a new rule forbids `@vrata/extensions` from
  importing anything with I/O.
- Third-party (non-Vrata) plugins are **not** supported. Customer customisation goes through
  sandboxed TypeScript actions (B4.6) and webhooks, which have their own security boundary.
- Revisit if: two or more extension points need to be added for a single feature (the seam is
  in the wrong place), or customers need third-party plugins badly enough to justify a signed
  plugin mechanism (new ADR).
