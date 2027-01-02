# packages/passwords 🔴

What `idp` and `admin-api` share about new passwords: the same rules, whoever chooses the password (SEC-AUTH-02).

- `loadCommonPasswords()`: reads `data/common-passwords.txt` (source and licence: `data/README.md`) and adds
  `withPatterns` of `@vrata/domain`. Throws without the complete file, so no service starts without it.
- `realmPasswordPolicy(settings)`: the policy of a realm.
- `createWorkLimiter({ concurrency, queue })`: bounds argon2 work (SEC-AUTH-05); `BUSY` when everything is taken.
- `createPasswordSetter({ blocklist, work })`: checks and hashes a password that an administrator chose.

The rules themselves are pure and live in `@vrata/domain`, hashing in `@vrata/crypto`.
