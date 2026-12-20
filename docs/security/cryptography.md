# Cryptography

All cryptography goes through `packages/crypto`. Application code never calls
`node:crypto` directly for security purposes (lint rule: `no-restricted-imports` outside
`packages/crypto`). The package is small, has 100% branch coverage, property-based tests
(`fast-check`) and mutation testing (Stryker) in CI.

**We do not invent cryptography.** Only standard primitives from Node.js (OpenSSL) and `jose`.

## Primitives

| Purpose | Primitive | Implementation |
|---|---|---|
| Password hashing | argon2id, `m=64 MiB, t=3, p=1`, 16-byte salt, 32-byte tag, PHC string | `node:crypto.argon2` (OpenSSL, RFC 9106; [ADR-0019](../adr/0019-argon2-from-node-crypto.md)); stored hashes above 128 MiB, 10 passes or 4 lanes are refused |
| Recovery codes, e-mail tokens, API keys (lookup + verify) | SHA-256 of a ≥80-bit random secret | `node:crypto` |
| Random tokens | `crypto.randomBytes(32)`, base64url | `node:crypto` |
| Constant-time comparison | `crypto.timingSafeEqual` on equal-length buffers (hash both sides first) | `node:crypto` |
| Envelope encryption of recoverable secrets | AES-256-GCM, 96-bit random IV, per-record 256-bit data key wrapped by the KEK (also AES-256-GCM) | `node:crypto` |
| Token signing | RS256 (default, widest client support), ES256, PS256, EdDSA (Ed25519) available per realm | `oidc-provider` / `jose` |
| Webhook signatures | HMAC-SHA256 over `timestamp.body`, secret per webhook | `node:crypto` |
| BFF session data in Valkey, sign-in state in the console cookie | AES-256-GCM with a dedicated session key, as a JWE (`dir`, `A256GCM`) bound to its purpose and session ID | `jose`, because frontend apps may not import `packages/crypto` ([ADR-0013](../adr/0013-nextjs-containment.md)) |

## Envelope encryption format

```
ciphertext = version(1 byte) || kek_id(16 bytes) || wrapped_dek(60 bytes: iv|ct|tag)
             || iv(12) || ct(n) || tag(16)
AAD        = "vrata:v1:" + table + ":" + column + ":" + row_id
```

- The data key is wrapped under AAD `version || kek_id` (the 17-byte header), so the key ID
  cannot be swapped. Table and column are `[a-z][a-z0-9_]{0,62}`, the row ID
  `[a-z0-9_-]{1,128}` (lower case, as Postgres returns UUIDs), so the AAD string is unambiguous.
- `kek_id` is the first 16 bytes of `SHA-256("vrata:kek-id:v1:" || kek)`: stable, derived, and
  useless for recovering the key.
- Every decryption failure (format, version, unknown key, wrong AAD, tampering) leaves through
  one throw of the same `DecryptionError`.
- KEKs are held as native `KeyObject`s; the byte copies `packages/crypto` makes (decoded file
  lines, data keys, intermediate plaintext) are allocated outside the shared Buffer pool where
  possible and zeroed after use. Best effort: JavaScript cannot guarantee no other copy exists.
- A KEK made of one repeated byte (e.g. an all-zero placeholder) is refused.
- Binding the AAD to table, column and row ID prevents copying an encrypted value from one row
  or column to another (a "cut-and-paste" attack by someone with DB write access).
- `kek_id` allows KEK rotation: new writes use the newest KEK; a background job re-wraps old
  data keys; old KEKs stay loaded until nothing references them.
- KEK source by deployment: file (`VRATA_KEK_FILE`: one base64 32-byte key per line, newest
  first, read by the service and passed to `parseKeyring`) in Phase 1;
  external KMS (OpenBao/Vault transit, AWS KMS, GCP KMS) via a pluggable `KeyProvider`
  interface in Phase 5.

## Signing key lifecycle (per realm)

```mermaid
stateDiagram-v2
    [*] --> next: generate
    next --> active: promote (after it was published in JWKS ≥ 24 h)
    active --> retired: next key promoted
    retired --> [*]: remove from JWKS after max token TTL + 24 h
    active --> revoked: emergency (compromise)
    revoked --> [*]: removed from JWKS immediately
```

- JWKS always publishes `next` + `active` + `retired` public keys, so clients that cache
  JWKS do not break during rotation.
- Default rotation: every 90 days (worker job), plus on demand from the console.
- Private JWKs are stored `_enc` and decrypted only inside the idp process.

## Cookie keys

`oidc-provider` signs cookies with a key list (`cookies.keys`). Keys are 32 random bytes
loaded from a secret file, newest first. Rotation: prepend a new key, keep the old one for the
maximum session lifetime, then remove it.

## What not to do (enforced in review)

- No `Math.random()` for anything security-related (lint rule).
- No `crypto.createCipher` (deprecated), no ECB, no CBC without MAC, no static IVs.
- No custom JWT parsing; always `jose` or `oidc-provider`.
- No comparing secrets with `===`.
- No hashing passwords with SHA-*/bcrypt-in-JS/PBKDF2 for new hashes (PBKDF2 only for
  *verifying* imported Keycloak hashes, then rehash with argon2id on first login — Phase 4).
