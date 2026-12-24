# Multi-factor authentication and passkeys

TOTP arrives in Phase 1, but only for the `system` realm (console administrators must have
MFA from the first release). Everything else arrives in Phase 2. Passwords alone are the
weakest link; the goal is to make passkeys the default and to make every other factor hard to
abuse.

## Factors

| Factor | Standard | Library | Phishing-resistant | Phase |
|---|---|---|---|---|
| Passkey / security key (as second factor or passwordless) | WebAuthn Level 3 | `@simplewebauthn/server`, `@simplewebauthn/browser` | **yes** | 2 |
| Authenticator app (TOTP) | RFC 6238 | `packages/crypto` | no | 1 (`system` realm), 2 (all realms) |
| Recovery codes | — | `packages/crypto` | no | 2 |
| E-mail one-time code (fallback, optional per realm) | — | `packages/crypto` | no | 2 |
| SMS | — | — | no | **not planned** (SIM-swap risk; NIST classifies it as restricted) |

## Realm MFA policy

| Policy | Meaning |
|---|---|
| `off` | No MFA prompts (still allowed to enroll). |
| `optional` | Users may enroll; prompted if enrolled. |
| `required` | Users without a factor must enroll before completing their next login. |
| `phishing-resistant` | Only passkeys / security keys satisfy MFA. |

The `system` realm (console administrators) is **hard-coded to `required`** with at least one
passkey or TOTP; admin-api rejects write requests whose token `acr` does not show MFA.

## TOTP details

- Secret: 20 random bytes (160 bit), encrypted at rest (`secret_enc`), shown once as QR plus
  base32 text during enrollment.
- Parameters: SHA-1, 6 digits, 30-second period (what every authenticator app supports).
- Verification window: current step ±1. Accept only if `step > last_used_step`, then store
  the new step: a code can never be used twice.
- Enrollment is confirmed by entering a valid code before the factor becomes active.
- Attempts: 5 failures per 15 minutes per user, then backoff. Counted per user, not per IP.

## WebAuthn / passkey details

- `rpID` = the auth host's registrable domain configured per deployment (for example
  `auth.example.com`). Origin check against `VRATA_PUBLIC_AUTH_URL` exactly.
- Attestation: `none` (privacy; we do not restrict authenticator models in Phase 2).
- Registration: `residentKey: 'preferred'`, `userVerification: 'preferred'` when used as a
  second factor, `'required'` when used as passwordless (passkey replaces the password).
- Challenges: 32 random bytes, stored server-side with the interaction (or account session),
  expire after 5 minutes, single use.
- Store `sign_count`; if a non-zero counter goes backwards, flag the credential and alert
  (possible clone), unless the credential is a synced passkey (backup eligible), where
  counters are often zero.
- User handle: random 32-byte ID per user, **not** the e-mail or the internal user ID.
- Conditional UI (`autocomplete="webauthn"`) on the username field for passkey autofill.

## Recovery codes

- 10 codes, each 16 characters from an unambiguous base32 alphabet, grouped as
  `XXXX-XXXX-XXXX-XXXX` (80 bits each). Stored as SHA-256 hashes; with 80 bits of entropy a
  fast hash is safe.
- Shown once. Regenerating invalidates the old set. Using one sends an e-mail alert.
- A recovery code satisfies MFA once; the user is then prompted to review their factors.

Until then (Phase 1) an administrator who loses the app needs the operator of the server:
[locked-out administrator](deployment.md#locked-out-administrator).

## Step-up and claims

- Clients request stronger authentication with `acr_values` and `max_age`. The idp
  re-prompts if the current session does not satisfy them.
- ID tokens carry `amr` (RFC 8176 values: `pwd`, `otp`, `hwk`, `swk`, `mfa`, `fed`) and `acr`
  (`vrata:loa:1` = single factor, `vrata:loa:2` = MFA, `vrata:loa:3` = phishing-resistant).

## Sensitive account actions

Adding or removing a factor, changing e-mail or password, linking or unlinking a social
account, and deleting the account all require **recent authentication** (≤ 5 minutes, at the
same or higher `acr`) and send an e-mail notification. Removing the last MFA factor in a realm
with `required` policy is not allowed.

## Integration with oidc-provider

Implemented in B1.16: `apps/idp/src/oidc/mfa.ts` (prompt reasons `mfa_required` and
`mfa_enrollment_required`), `POST …/api/totp` and `…/api/totp/enroll` in the interaction API.


The interaction policy gets a custom `mfa` prompt after `login`. Its check returns "needs
MFA" when the realm policy, the client's requested `acr_values`, or the user's enrollment
requires it and the interaction result does not yet contain a second factor. The interaction
result stores `amr`/`acr`, which flow into the ID token through `oidc-provider`'s claims
configuration.
