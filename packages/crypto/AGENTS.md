# packages/crypto 🔴

The only place in the repository that performs cryptographic operations. Specification:
`docs/security/cryptography.md`. ADR: `docs/adr/0011-password-and-key-crypto.md`.

## Public API (B1.1)

```ts
randomToken(bytes?: number): string                 // base64url, default 32 bytes, 16–1024
sha256(input: string | Uint8Array): Uint8Array
safeEqual(a: string | Uint8Array, b: string | Uint8Array): boolean   // hashes both, timingSafeEqual
hashPassword(password: string): Promise<string>     // argon2id PHC string, 1–4096 UTF-8 bytes
verifyPassword(phc: string, password: string): Promise<boolean>     // false, never throws, on bad input
needsRehash(phc: string): boolean                   // true unless current argon2id parameters
createKeyring(keks: { id: string; key: Uint8Array }[]): Keyring     // newest first
kekId(key: Uint8Array): string                      // fingerprint used as the KEK id
parseKeyring(text: string): Keyring                 // KEK file format: base64 key per line
loadKeyringFile(path: string): Keyring              // reads VRATA_KEK_FILE
encrypt(keyring, plaintext: Uint8Array, aad: AadParts): Uint8Array    // envelope format v1
decrypt(keyring, ciphertext: Uint8Array, aad: AadParts): Uint8Array   // throws DecryptionError
generateSigningKey(alg: 'RS256' | 'ES256'): Promise<GeneratedSigningKey> // B1.8: kid, private + public JWK
jwkThumbprint(jwk): string                          // RFC 7638, used as the kid
createWorkChallenge(keys, context, nowSeconds): WorkChallenge            // proof of work, SEC-AUTH-04
verifyWorkProof(keys, context, proof, nowSeconds): boolean               // single use is up to the caller
```

A `Keyring` exposes ids only; key bytes stay inside the package and `JSON.stringify` shows
`{ kekIds }`.

## Rules

- Dependencies: Node built-ins, `argon2`. Nothing else without an ADR.
- Every function validates its inputs (lengths, types) and throws on misuse; decrypt failures
  throw a single generic error type (no oracle about *why* it failed).
- No logging inside this package.
- 100% line and branch coverage, property-based tests (`fast-check`) for round-trips and tamper
  detection, Stryker mutation score ≥ 90% (`pnpm --filter @vrata/crypto mutation`, also in CI).
  The surviving mutants are the defence-in-depth checks in `decrypt` (minimum length, version
  byte, pinned tag length): removing one still fails authentication with the same error, so no
  test can tell the difference without forging a GCM tag. Do not delete those checks.
- Constant parameters (argon2 cost, sizes) live in one `params.ts` file; changing them needs
  the lead maintainer's review and a note in the cryptography doc.
