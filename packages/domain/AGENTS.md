# packages/domain 🔴

Pure business rules shared by `idp`, `admin-api` and `worker`: password policy, MFA policy
evaluation, account-linking decisions, realm settings logic, permission model.

## Password policy (B1.13, SEC-AUTH-02)

`src/password/policy.ts`: `passwordPolicy(realm)` (15 minimum; 8–14 only with required MFA; 128
maximum), `checkPassword(password, policy, blocklist, context)` returning the NFKC form to hash
or a reason, `normalizePasswordForVerification` for sign-in, `createBlocklist(sortedEntries)`.
Lengths are code points after NFKC. The blocklist data file (100k common passwords, sorted,
lower-case NFKC) is loaded by the idp at start-up and passed in; its source and licence are
chosen with the lead maintainer before it is committed.

## Rules

- **No I/O**: no database, network, filesystem, environment or clock access. Inputs come in as
  arguments (inject a `Clock` and random source where needed).
- Pure functions with exhaustive tests; property-based tests for policies.
- Decisions return explicit results with reasons (for example
  `{ decision: 'require_mfa', reason: 'realm_policy' }`) so they can be audited and explained.
- Depends only on `@vrata/contracts` types and, where a rule needs hashing, `@vrata/crypto`.
