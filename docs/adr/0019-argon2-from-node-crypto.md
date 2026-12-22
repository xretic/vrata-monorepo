# ADR-0019: Hash passwords with Node.js' built-in argon2id, not the `argon2` package

- **Status:** Not in effect since 2026-12-23. It was implemented in an early `packages/crypto` on
  `main`; the backend that replaced it uses the `argon2` package, as ADR-0011 says. The reasons
  below still hold: taking it up again is an open decision.
- **Date:** 2026-12-11
- **Deciders:** Roma (delegated the Phase 1 implementation decisions on 2026-12-11; review on
  merge)
- **Supersedes:** the "`argon2` package" part of [ADR-0011](0011-password-and-key-crypto.md)

## Context

ADR-0011 chose argon2id with `m=64 MiB, t=3, p=1` and named the `argon2` npm package (a
native binding to the reference implementation). Node.js 24.7 added `crypto.argon2()` and
`crypto.argon2Sync()` (OpenSSL's implementation of RFC 9106, Argon2 version 1.3); Vrata
requires Node.js 26 (`engines`), so the function is always available.

The `argon2` package needs an install script (`allowBuilds`), a C toolchain or a prebuilt
binary per platform and libc, and it is one more third-party runtime dependency in the most
sensitive package.

## Decision

`packages/crypto` computes argon2id with `node:crypto.argon2` (asynchronous, libuv thread
pool) and stores standard PHC strings (`$argon2id$v=19$m=…,t=…,p=…$salt$tag`, base64 without
padding), which the `argon2` package and the reference implementation also read (tests verify
known-answer hashes from the reference `src/test.c`). Parameters stay those of ADR-0011. Parsing a stored hash is strict (one spelling per
value, canonical base64) and bounded (memory ≤ 128 MiB, passes ≤ 10, parallelism ≤ 4), so a
row written by someone with database access cannot make a login allocate gigabytes.

`packages/crypto` now has **no** runtime dependency. `argon2` leaves `allowBuilds` and the
dependency-cruiser allow-list.

## Alternatives considered

| Option | Pros | Cons |
|---|---|---|
| `argon2` package (ADR-0011) | widely used, reference C code | install script, native build per platform, third-party code in the red zone |
| `@node-rs/argon2`, `hash-wasm` | no compiler needed | still third-party code; WASM is slower |
| `node:crypto.argon2` (chosen) | ships with the runtime, OpenSSL-maintained, no install script | newer API (since 24.7); we write the PHC encoding ourselves |

## Consequences

- PHC encoding and parsing is our code: it is tested against the reference known-answer
  vectors, for every malformed and out-of-limit form, and with properties.
- The Node.js base images now carry the password-hash implementation: Renovate never
  automerges them (Roma reviews).
- Node.js upgrades now also update the argon2 implementation; Node security releases are
  already applied within days.
- Revisit if Node.js deprecates the API or if a cross-check against the reference
  implementation ever disagrees.
