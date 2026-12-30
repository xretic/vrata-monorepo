# Cryptography

All cryptography goes through `packages/crypto`. Application code never calls
`node:crypto` directly for security purposes (lint rule: `no-restricted-imports` outside
`packages/crypto`). The package is small, has 100% branch coverage, property-based tests
(`fast-check`) and mutation testing (Stryker) in CI.

**We do not invent cryptography.** Only standard primitives from Node.js (OpenSSL), `argon2`
and `jose`.

## Primitives

| Purpose | Primitive | Implementation |
|---|---|---|
| Password hashing | argon2id, `m=64 MiB, t=3, p=1`, 16-byte salt, 32-byte tag, PHC string | `argon2` npm package (native binding to the reference implementation) |
| Recovery codes, e-mail tokens, API keys (lookup + verify) | SHA-256 of a ≥80-bit random secret | `node:crypto` |
| Random tokens | `crypto.randomBytes(32)`, base64url | `node:crypto` |
| Constant-time comparison | `crypto.timingSafeEqual` on equal-length buffers (hash both sides first) | `node:crypto` |
| Envelope encryption of recoverable secrets | AES-256-GCM, 96-bit random IV, per-record 256-bit data key wrapped by the KEK (also AES-256-GCM) | `node:crypto` |
| Token signing | RS256 (default, widest client support), ES256, PS256, EdDSA (Ed25519) available per realm | `oidc-provider` / `jose` |
| TOTP (RFC 6238) | HMAC-SHA-1, 6 digits, 30 s, window ±1 step, 160-bit secret envelope-encrypted at rest; all window candidates compared in constant time | `node:crypto` in `packages/crypto/src/totp.ts`, pinned by the RFC 6238 and RFC 4648 test vectors |
| Proof of work after many failures (SEC-AUTH-04) | SHA-256 over `salt.number`, number from 0 to 100 000; HMAC-SHA-256 over purpose, salt, hash and expiry with a key derived from the cookie keys (HKDF-SHA-256, own `info`), 5 minutes, single use | `node:crypto` in `packages/crypto/src/proof-of-work.ts`; the browser uses `crypto.subtle`. The scheme of ALTCHA with delimited fields (CVE-2025-68113) |
| Webhook signatures | HMAC-SHA256 over `timestamp.body`, secret per webhook | `node:crypto` |
| BFF session data in Valkey, sign-in state in the console cookie | AES-256-GCM with a dedicated session key, as a JWE (`dir`, `A256GCM`) bound to its purpose and session ID | `jose`, because frontend apps may not import `packages/crypto` ([ADR-0013](../adr/0013-nextjs-containment.md)) |

## Envelope encryption format

```
ciphertext = version(1 byte) || kek_id(16 bytes) || wrapped_dek(60 bytes: iv|ct|tag)
             || iv(12) || ct(n) || tag(16)
AAD        = "vrata:v1:" + table + ":" + column + ":" + row_id
```

- Binding the AAD to table, column and row ID prevents copying an encrypted value from one row
  or column to another (a "cut-and-paste" attack by someone with DB write access).
- Both GCM operations authenticate more than the record AAD: wrapping the data key uses
  `version || kek_id || AAD`, and encrypting the value uses
  `version || kek_id || wrapped_dek || AAD`. A value therefore cannot be re-labelled with
  another KEK id or given another record's wrapped data key.
- Table and column are lower-case SQL identifiers (`[a-z][a-z0-9_]*`, so no `:`); the row ID
  is any non-empty string and comes last, which keeps the AAD unambiguous.
- Decryption pins the GCM tag length to 16 bytes (Node would otherwise accept truncated tags)
  and throws one generic `DecryptionError` for every failure: short input, unknown version,
  unknown KEK, wrong AAD, tampered bytes.
- `kek_id` allows KEK rotation: new writes use the newest KEK; a one-off job (`rewrap`) encrypts the
  older values again, each with a new data key; old KEKs stay in the file until nothing references
  them ([runbook](kek-rotation.md)).
- KEK source by deployment: file (`VRATA_KEK_FILE`) in Phase 1; external KMS (OpenBao/Vault
  transit, AWS KMS, GCP KMS) via a pluggable `KeyProvider` interface in Phase 5.
- KEK file format: one base64 key of 32 random bytes per line, newest first, blank lines
  ignored (the same rotation model as cookie keys). Rotation: prepend a new key,
  restart the services, run the job, then remove the old line.
- `kek_id` is a fingerprint, not configuration: the first 16 bytes of
  `SHA-256("vrata:kek-id:v1" || key)`. The file needs no metadata and ids cannot drift from
  keys; a truncated SHA-256 of a 256-bit random key reveals nothing usable about it.

## Signing key lifecycle (per realm)

```mermaid
stateDiagram-v2
    [*] --> next: generate
    next --> active: promote (after it was published in JWKS ≥ 24 h)
    active --> retired: next key promoted
    retired --> [*]: remove from JWKS after max token TTL + 24 h
    next --> [*]: vrata keys revoke (emergency)
    active --> [*]: vrata keys revoke (emergency)
    retired --> [*]: vrata keys revoke (emergency)
```

- JWKS always publishes `next` + `active` + `retired` public keys, so clients that cache
  JWKS do not break during rotation.
- Default rotation: every 90 days (worker job), plus on demand from the console.
- Emergency: `vrata keys revoke` deletes keys without a grace period. A published `next` key of the
  same algorithm signs at once; without one the idp generates new keys when it loads the realm. idp
  and admin-api follow within a minute ([runbook](signing-key-compromise.md)).
- Private JWKs are stored `_enc` (AAD `signing_keys` / `private_jwk_enc` / `kid`) and exist in
  clear only inside the idp process, which also generates them. The worker's rotation job
  changes states and removes retired keys without being able to read private material.
- Algorithms and sizes (`packages/crypto/src/params.ts`, B1.8): RS256 with a 3072-bit modulus
  and ES256 on P-256, one active and one next key per algorithm and realm. The `kid` is the
  RFC 7638 thumbprint of the public key.
- Timing (`DEFAULT_ROTATION_POLICY` in `@vrata/domain`): rotate after 90 days, publish a next
  key ≥ 24 h before it signs, keep a retired key for 2 days (max signed-token TTL + 24 h).

## Cookie keys

`oidc-provider` signs cookies with a key list (`cookies.keys`). Keys are 32 random bytes
loaded from a secret file, newest first. The key for proofs of work is derived from them. Rotation: prepend a new key, keep the old one for the
maximum session lifetime, then remove it.

## What not to do (enforced in review)

- No `Math.random()` for anything security-related (lint rule).
- No `crypto.createCipher` (deprecated), no ECB, no CBC without MAC, no static IVs.
- No custom JWT parsing; always `jose` or `oidc-provider`.
- No comparing secrets with `===`.
- No hashing passwords with SHA-*/bcrypt-in-JS/PBKDF2 for new hashes (PBKDF2 only for
  *verifying* imported Keycloak hashes, then rehash with argon2id on first login — Phase 4).
