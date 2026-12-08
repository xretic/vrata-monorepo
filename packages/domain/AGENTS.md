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
