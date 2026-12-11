# ADR-0011: argon2id and envelope encryption

- **Status:** Accepted (the `argon2` package choice is superseded by [ADR-0019](0019-argon2-from-node-crypto.md))
- **Date:** 2026-12-07

## Decision

- Passwords: argon2id via the `argon2` package, `m=64 MiB, t=3, p=1` (above OWASP's minimum,
  equal to RFC 9106's second recommended profile apart from parallelism), PHC strings,
  rehash on login when parameters change.
- Recoverable secrets: AES-256-GCM envelope encryption with per-record data keys wrapped by a
  KEK kept outside the database; AAD binds ciphertext to table, column and row.
- Full specification in [cryptography.md](../security/cryptography.md).

## Alternatives considered

| Option | Why not |
|---|---|
| bcrypt | 72-byte input limit, not memory-hard |
| scrypt (node:crypto) | acceptable, but argon2id is the current recommendation and parameters are easier to reason about |
| Encrypting with PostgreSQL `pgcrypto` | key would be sent to the DB in queries and could appear in DB logs |

## Consequences

- `argon2` is a native module: it needs `allowBuilds` in pnpm and glibc-compatible builder and
  runtime images.
- idp memory sizing must account for concurrent hashes (64 MiB each).
