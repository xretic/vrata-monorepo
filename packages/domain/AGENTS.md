# packages/domain 🔴

Pure business rules shared by `idp`, `admin-api` and `worker`: password policy, MFA policy
evaluation, account-linking decisions, realm settings logic, permission model.

## Rules

- **No I/O**: no database, network, filesystem, environment or clock access. Inputs come in as
  arguments (inject a `Clock` and random source where needed).
- Pure functions with exhaustive tests; property-based tests for policies.
- Decisions return explicit results with reasons (for example
  `{ decision: 'require_mfa', reason: 'realm_policy' }`) so they can be audited and explained.
- Depends only on `@vrata/contracts` types and, where a rule needs hashing, `@vrata/crypto`.

## Password policy (B1.13, SEC-AUTH-02, SEC-AUTH-05)

- `passwordPolicyFor({ mfaRequired, minLength? })`: minimum 15 by default; a realm may lower it
  to 8–14 only when MFA is required, or raise it up to 128. Anything else is refused with a
  reason (`min_length_below_floor`, `min_length_out_of_range`).
- `checkNewPassword(raw, policy, blocklist)`: NFKC, then length in code points (≤ 128, ≥ the
  minimum), then the blocklist. No composition rules, no expiry. On success it returns the
  normalised form: that is what gets hashed, and login must normalise the same way before
  verifying.
- Blocklist: `parseBlocklist(text)` (one entry per line, any order) or
  `createBlocklist(sortedKeys)` (NFKC, lower case, strictly ascending; refused otherwise).
  Lookup is a binary search, case-insensitive. The 100 000-entry data file is loaded by the
  service that uses it (`apps/idp/data`); this package never reads files.
- `withPatterns(blocklist)` also refuses passwords that are one short piece repeated or a plain run
  (`passwordpassword`, `abcdefghijklmnop`), which no list of a sensible size contains.
- Mutation testing: `pnpm --filter @vrata/domain mutation` (break below 90 %, in CI).
