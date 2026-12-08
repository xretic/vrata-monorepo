# ADR-0015: Offline signed license keys for enterprise entitlements

- **Status:** Proposed
- **Date:** 2026-12-07
- **Deciders:** Roma (red zone: `docs/adr/`)

## Context

Enterprise features ([ADR-0012](0012-license.md), [ADR-0014](0014-extension-points.md)) are
used in production under a subscription. The software needs to know which features a
deployment is entitled to, so it can enable them, show administrators the license state and
warn before expiry. The [licensing policy](../legal/licensing.md) promises:

- a missing, invalid or expired license never prevents end users from signing in;
- license keys are verified offline; no telemetry or call home is required.

Customers of identity software often run in restricted or air-gapped networks, and they will
read the enterprise source code (it is source-available), so any check can be patched out.
The protection is the license agreement, not obfuscation.

## Decision

### License format

A license is a **compact JWS signed with Ed25519 (`alg: EdDSA`)** by the Licensor, issued
offline. The payload, validated with a Zod schema after signature verification:

| Claim | Meaning |
|---|---|
| `iss` | Licensor identifier (`vrata-licensing`) |
| `kid` (header) | ID of the signing key; lets us rotate keys |
| `lid` | License ID (UUIDv7), shown in the console and support tickets |
| `sub` | Customer ID |
| `name` | Customer display name |
| `kind` | `production`, `non-production` or `trial` |
| `ent` | Entitlements, for example `["audit-streaming", "delegated-admin"]` |
| `lim` | Soft limits, for example `{ "mau": 50000, "realms": 20 }` |
| `iat`, `nbf`, `exp` | Issue time, start, end |

### Verification

- Verification lives in `ee/packages/license` and calls `verifyEd25519` from `@vrata/crypto`
  (the only place allowed to use `node:crypto`). Only `EdDSA` is accepted; any other `alg`,
  including `none`, is rejected before parsing the payload.
- The Licensor's **public** keys are compiled into enterprise builds as a key-ID → key map,
  so keys can be rotated. The private signing key never touches a server: it is kept offline
  (hardware key or KMS) by the Licensor.
- The license is read from `VRATA_LICENSE_FILE` or uploaded in the console (stored in the
  `system` realm, audited). It is re-verified at start-up and every hour (expiry checks use
  the injected clock).
- The result is exposed through the `license.state@1` extension point. The open-source build
  always reports `community`.

### States and behaviour

| State | When | Enterprise features | Sign-in for end users |
|---|---|---|---|
| `community` | no license, or open-source build | off; enterprise admin screens show what is available | works |
| `valid` | signature OK, `nbf ≤ now < exp` | on, as entitled | works |
| `grace` | up to 30 days after `exp` | on; daily admin warning, audit event, metric | works |
| `expired` | more than 30 days after `exp` | enterprise **configuration** becomes read-only; features that users depend on to sign in (for example an enterprise identity connector) **keep working**; others turn off | works |
| `invalid` | bad signature, unknown `kid`, malformed | treated as `community`; console banner, audit event, error log | works |

Limits (`lim`) are **soft**: crossing one produces warnings and a metric, never a refusal to
authenticate. Usage (for example monthly active users) is counted locally and shown in the
console; nothing is reported to the Licensor automatically. A customer may export a usage
report and send it themselves.

## Alternatives considered

| Option | Pros | Cons |
|---|---|---|
| **Offline Ed25519 JWS (chosen)** | works air-gapped, no dependency, small, standard format, verifiable with Node built-ins | revocation only by expiry (keep terms ≤ 1 year) |
| Online activation / phone-home | revocation, usage data | breaks air-gapped installs and promise 4 of the licensing policy; a hard dependency on our uptime |
| Commercial licensing service (Keygen, Cryptlex, …) | ready-made portal | new vendor + dependency in the auth stack; usually online checks |
| Hardware or host fingerprinting | harder to share keys | breaks containers, autoscaling and disaster recovery |
| No keys (honor system) | simplest | no expiry reminders, no entitlement-based enabling, poor customer experience |

## Consequences

- `@vrata/crypto` gains `verifyEd25519` (red zone, with tests) when B4.0 starts; the core never
  needs the license code.
- License terms should be one year at most, so revocation by expiry is acceptable.
- The Licensor needs an offline signing tool and key-management procedure (outside this
  repository) before the first sale; it is added to the pre-sale checklist in the licensing
  policy.
- Security: the license file is untrusted input (Zod after verification, size limit 16 KiB);
  license state changes are audit events; console uploads require the `owner` role and MFA.
- Revisit if customers ask for usage-based billing that requires automated reporting
  (opt-in only, new ADR).
