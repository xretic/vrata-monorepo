# packages/crypto 🔴

The only place in the repository that performs cryptographic operations. Specification:
`docs/security/cryptography.md`. ADR: `docs/adr/0011-password-and-key-crypto.md`.

## Public API (target for B1.1)

```ts
randomToken(bytes?: number): string                 // base64url, default 32 bytes
sha256(input: string | Uint8Array): Uint8Array
safeEqual(a: string | Uint8Array, b: string | Uint8Array): boolean   // hashes both, timingSafeEqual
hashPassword(password: string): Promise<string>     // argon2id PHC string
verifyPassword(phc: string, password: string): Promise<boolean>
needsRehash(phc: string): boolean
createKeyring(keys: Uint8Array[]): Keyring          // 32-byte KEKs, newest first; IDs derived
parseKeyring(content: string): Keyring              // VRATA_KEK_FILE: one base64 key per line
encrypt(keyring, plaintext: Uint8Array, aad: AadParts): Uint8Array    // envelope format v1
decrypt(keyring, ciphertext: Uint8Array, aad: AadParts): Uint8Array
```

## Rules

- Dependencies: Node built-ins only (argon2id is `node:crypto.argon2`, ADR-0019). Nothing else
  without an ADR. Dev: vitest, fast-check.
- Every function validates its inputs (lengths, types) and throws on misuse; decrypt failures
  throw a single generic error type (no oracle about *why* it failed).
- No logging inside this package.
- 100% branch coverage, property-based tests (`fast-check`) for round-trips and tamper
  detection, Stryker mutation score ≥ 90%.
- Constant parameters (argon2 cost, sizes) live in one `params.ts` file; changing them needs
  the lead maintainer's review and a note in the cryptography doc.
