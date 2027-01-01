# Authentication flows

Sequence diagrams for the flows that matter most. Every flow lists the security checks it
must perform; each check maps to a rule in [requirements.md](../security/requirements.md)
and must have a test.

## 1. Authorization code flow with PKCE (password login)

How administrators sign in to the console, in the `system` realm only. Users of a site sign in on the site:
[section 9](#9-sign-in-registration-and-password-reset-of-a-site-b129b133)
([ADR-0023](../adr/0023-sites-use-the-api-only.md)).

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant RP as Relying party
    participant C as Caddy
    participant I as idp (oidc-provider)
    participant L as login (Next.js)

    RP->>RP: create code_verifier, state, nonce
    RP->>B: 302 to /realms/r/protocol/openid-connect/auth?response_type=code&code_challenge=S256…
    B->>C: GET authorize
    C->>I: forward
    I->>I: validate client, exact redirect_uri, PKCE S256 present, scopes
    I-->>B: 303 to /realms/r/interaction/{uid} (+ interaction cookie)
    B->>C: GET /realms/r/interaction/{uid}
    C->>L: forward
    L->>I: GET internal /interaction/{uid} details (forwards cookie)
    I-->>L: prompt=login, client display info
    L-->>B: login page (CSP nonce, no-store)
    B->>C: POST /realms/r/interaction/{uid}/api/password (JSON)
    C->>I: forward
    I->>I: Origin check, rate limits, argon2id verify (constant work if user missing)
    Note over B,I: after ten failures of the account or address: 403 challenge_required,<br/>the page does the proof of work and sends the same again (SEC-AUTH-04)
    I->>I: MFA required? → prompt=mfa, else finish login
    I-->>B: 200 {redirectTo: /realms/r/protocol/openid-connect/auth/{uid}}
    B->>C: GET resume URL
    C->>I: forward
    I-->>B: 303 to redirect_uri?code=…&state=…&iss=…
    B->>RP: callback
    RP->>RP: check state, check iss (RFC 9207)
    RP->>C: POST token (code, code_verifier, client auth)
    C->>I: forward
    I->>I: verify PKCE, one-time code, client auth
    I-->>RP: access_token (JWT, 5–10 min), id_token, refresh_token (rotating)
    RP->>RP: validate id_token: signature, iss, aud, exp, nonce
```

**Checks:** PKCE required for every client; only `S256`;
`response_type=code` only; exact `redirect_uri`; authorization code TTL ≤ 60 s and single
use; `iss` authorization response parameter enabled (mix-up defence); refresh token rotation
with reuse detection; the login page sets `Cache-Control: no-store` and
`Referrer-Policy: no-referrer`.

## 2. Registration and e-mail verification

Side effects go through the transactional outbox
([ADR-0017](../adr/0017-domain-events-outbox.md), proposed): the idp only writes rows in one
transaction; the worker mints the one-time token and sends the mail.

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant I as idp
    participant P as PostgreSQL
    participant W as worker (outbox relay + e-mail)
    participant M as Mail

    B->>I: POST interaction/api/register {email, password}
    I->>I: realm allows registration? rate limit, password policy, blocklist
    alt email already registered
        I->>P: one transaction: audit event + domain event user.registration_attempted
    else new
        I->>P: one transaction: user (unverified) + password hash + audit event + domain event user.verification_requested
    end
    I-->>B: 200 "Check your inbox" (identical response in both branches)
    W->>P: relay picks undispatched events (FOR UPDATE SKIP LOCKED)
    W->>P: one transaction: invalidate older tokens of this purpose, store new token hash
    W->>M: send link https://auth…/realms/r/account/verify-email#token=… (raw token only in the mail)
    W->>P: mark event dispatched (a failed send is retried with a fresh token)
    B->>I: open link, type the password → token hash lookup, single use, not expired
    I->>I: rate limit, argon2id verify of the account's password
    I->>P: set email_verified_at + audit event + domain event user.email_verified
```

**Checks:** responses and timing do not reveal whether the e-mail exists; the token is 256-bit
random, stored as SHA-256, valid 24 h, single use; links point only to the configured public
URL.

**Why the password** (SEC-AUTH-12): anybody can register somebody else's address. The link proves the
mailbox, the password proves that its owner is also the one who registered. A wrong password leaves the
link usable. Whoever does not know the password takes the account over with a password reset, which
confirms the address too.

## 3. Password reset

Same shape as registration (domain event `user.password_reset_requested`; the worker mints
the token). Additional rules:

- A request is answered after a fixed 300 ms: there is no password to hash that would hide whether
  the address has an account.
- The reset token is valid 30 minutes and single use; requesting a new one invalidates older
  ones.
- A sign-in that started before the reset is void, even if it is finished after it or if a request
  in flight writes its session back (`users.sessions_revoked_at`).
- On successful reset: revoke **all** sessions and refresh tokens of the user, send a
  "your password was changed" e-mail, write an audit event.
- If the user has MFA, a reset does **not** remove MFA; the next login still requires the
  second factor. The one exception is an account whose address was never confirmed: whoever
  registered it may be a stranger, so their factors go together with their password (SEC-AUTH-12).
- The new password must pass the same policy and must not equal the previous one.

## 4. MFA step (TOTP or passkey)

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant I as idp

    Note over I: After first factor, interaction result stores {accountId, amr:[pwd]}
    I-->>B: prompt=mfa, available factors
    alt passkey
        B->>I: POST api/mfa/webauthn/options
        I-->>B: challenge (stored with interaction, 5 min TTL)
        B->>B: navigator.credentials.get()
        B->>I: POST api/mfa/webauthn/verify
        I->>I: verify origin, rpId, challenge, signature, user verification flag, sign count
    else TOTP
        B->>I: POST api/mfa/totp {code}
        I->>I: per-user attempt limit, ±1 step, step > last_used_step
    end
    I->>I: amr += [hwk|otp], acr = mfa level, finish interaction
```

## 5. Social login (Phase 2)

See [federation.md](federation.md) for the full flow and account-linking rules.

## 6. Console sign-in (BFF)

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant C as console (Next.js server)
    participant V as Valkey
    participant I as idp (system realm)
    participant A as admin-api

    B->>C: GET /
    C-->>B: 302 to system-realm authorize (PKCE, state, nonce in short-lived encrypted cookie)
    B->>I: login + MFA (admins must use MFA)
    I-->>B: 302 to console callback
    B->>C: GET /auth/callback?code&state&iss
    C->>I: token request (private_key_jwt or client_secret_basic)
    C->>V: store {access, refresh, id_token} encrypted under random session id
    C-->>B: Set-Cookie __Host-vrata-console=<session id>
    B->>C: GET /realms (page)
    C->>V: load tokens, refresh if needed
    C->>A: GET /v1/realms (Bearer access token, internal network)
    A->>A: verify JWT (iss=system realm, aud=vrata-admin-api, acr), check permissions
    A-->>C: data
    C-->>B: rendered page (no tokens)
```

The console asks for `scope=openid offline_access admin` with `resource=urn:vrata:admin-api` and
`prompt=consent`. oidc-provider issues a refresh token only for `offline_access`, and honours that
only with `prompt=consent`; there is no consent screen, and nobody is asked. The token
request and every refresh carry the same `resource`, or the access token is opaque and admin-api
refuses it.

### Creating an organization and inviting somebody (B1.34)

A new person registers on the sign-in page of the console, confirms the address, signs in and sets up an
authenticator app. The console then shows an empty list of organizations with "Create organization".

```mermaid
sequenceDiagram
    autonumber
    participant O as Owner (console)
    participant A as admin-api
    participant P as PostgreSQL
    participant W as worker
    participant G as Invited person

    O->>A: POST /v1/realms {slug, displayName, …}
    A->>P: one transaction: realm, owner in realm_members, audit
    O->>A: POST /v1/realms/{realm}/invitations {email, role}
    A->>P: one transaction: invitation, audit, event member.invited
    W->>G: mail with a link to /organizations of the console, no secret in it
    G->>G: registers or signs in with that address (flow 2)
    G->>A: GET /v1/invitations
    A->>P: open invitations for the verified address of the caller
    G->>A: POST /v1/invitations/{id}/accept
    A->>P: one transaction: membership, invitation used, audit
```

## 7. Logout

- For the console only. A site ends its own session and revokes the refresh token
  (`/protocol/openid-connect/revoke`): there is no browser session of its users at Vrata.
- RP-initiated logout at `/protocol/openid-connect/logout` with `client_id` and an exact
  `post_logout_redirect_uri`. Apps may send `id_token_hint`; ours do not, because the address
  goes through the browser and tokens must not (SEC-SESS-04).
- The confirmation page is rendered by `login`; the confirm action is a `fetch` call followed
  by `location.assign` (see [routing](routing-and-origins.md#redirects)).
- Back-channel logout to clients that registered `backchannel_logout_uri` (Phase 3).
- Console logout: delete the server-side session, then RP-initiated logout. Signing out
  also revokes the refresh tokens.

## 8. Machine-to-machine (client credentials)

Not available: a client acts for a user who typed a password, and nothing else
([ADR-0023](../adr/0023-sites-use-the-api-only.md)). The idp refuses the grant for every client.

## 9. Sign-in, registration and password reset of a site (B1.29–B1.33)

The only way for a site to use Vrata ([ADR-0022](../adr/0022-headless-sign-in-api.md),
[ADR-0023](../adr/0023-sites-use-the-api-only.md)): it shows its own forms and its backend calls Vrata. The browser
never talks to Vrata.

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant S as Site's backend
    participant I as idp

    B->>S: e-mail and password (the site's own form)
    S->>S: check CSRF, create code_verifier
    S->>I: POST /realms/r/api/v1/sign-in (client credentials) {email, password, user_ip, code_challenge…}
    I->>I: client belongs to realm r? secret right? otherwise 401 invalid_client
    I->>I: limits, argon2id verify (constant work if user missing)
    alt second factor due
        I-->>S: 403 insufficient_authorization {auth_session, second_factor}
        S->>B: ask for the code
        B->>S: code
        S->>I: POST …/sign-in/totp (client credentials) {auth_session, code, user_ip}
    end
    I-->>S: 200 {authorization_code}
    S->>I: POST token (code, code_verifier, client credentials)
    I-->>S: id_token, access_token, refresh_token
    S->>S: check iss, aud, exp and signature
    S-->>B: the site's own session cookie, no tokens
```

**Checks:** the realm is the one of the authenticated client (SEC-API-01); no code before the second
factor (SEC-API-04); the code is bound to the client and to PKCE and only the token endpoint issues
tokens (SEC-API-03); answers do not reveal whether an account exists (SEC-AUTH-03).

The call, from the site's backend only:

```http
POST /realms/acme/api/v1/sign-in
Authorization: Basic base64(client_id:client_secret)
Content-Type: application/json

{
  "email": "ada@example.com",
  "password": "…",
  "user_ip": "203.0.113.7",
  "scope": "openid email offline_access",
  "code_challenge": "<base64url of SHA-256 of the verifier>",
  "code_challenge_method": "S256"
}
```

| Answer | When |
|---|---|
| `200 { "authorization_code" }` | Redeem it at the token endpoint within 60 seconds, with `code_verifier` and without `redirect_uri` |
| `400 invalid_request` | A field is missing, wrong or unknown (a realm or organization in the body is unknown) |
| `401 invalid_client` | No secret, a wrong one, or one of another organization; the realm is unknown or `system` |
| `401 invalid_credentials` | Unknown e-mail, wrong password or disabled account |
| `403 insufficient_authorization` | The password was right and a second factor is due, see below |
| `403 forbidden` | The request has an `Origin` header: it came from a browser |
| `429`, `503 rate_limited` | A limit, or a busy server; `Retry-After` says when to come back |

**Second factor.** The `403` carries `auth_session`, which stands for this sign-in for ten minutes, and
`second_factor`:

- `verify`: ask the user for the code of the authenticator app and send
  `POST …/sign-in/totp { auth_session, code, user_ip }`.
- `enroll`: the user has none yet, and the organization requires one.
  `POST …/sign-in/totp/enroll { auth_session, user_ip }` answers `{ secret, uri }`: show `uri` as a QR code
  and `secret` as text, once. The first valid code at `sign-in/totp` confirms the app.

| Answer of `sign-in/totp` | When |
|---|---|
| `200 { "authorization_code" }` | As above, bound to the `code_challenge` sent with the password |
| `401 invalid_credentials` | Wrong or already used code; the user may try the next one with the same `auth_session` |
| `400 invalid_session` | The `auth_session` is unknown, expired, used, revoked or of another site: start again with the password |
| `429 rate_limited` | Five wrong codes in 15 minutes lock the factor for the rest of them |

Keep `auth_session` in the site's own server-side session, next to `code_verifier`.

**Accounts.** All bodies also carry `user_ip`. The account is always one of the realm of the client.

| `POST …/api/v1/…` | Body | Success |
|---|---|---|
| `register` | `email`, `password` | `200 { "result": "check_inbox" }`, also when the address is taken: its owner gets another mail |
| `verify-email` | `token`, `password` | `200 { "result": "email_verified" }` |
| `password-reset/request` | `email` | `200 { "result": "check_inbox" }`, whether or not there is an account |
| `password-reset/complete` | `token`, `password` | `200 { "result": "password_changed" }`; every session and token of the user ends |

| Refusal | When |
|---|---|
| `400 weak_password` with `reason` | `too_short`, `too_long`, `blocklisted` or, for a reset, `same_as_previous`. The link stays usable |
| `400 invalid_token` | The token of the link is unknown, used, expired or of another organization |
| `401 invalid_credentials` | `verify-email`: the password is not the one chosen at registration (SEC-AUTH-12). Offer a password reset |
| `400 unauthorized_client` | `register`, `password-reset/request`: the site has no page for the link of the mail. Add it in the console |
| `404 not_found` | `register`: registration is closed in this realm |

**Links in e-mails.** The administrator who adds the site names two of its pages, `verifyEmailUri` and
`resetPasswordUri`: exact `https` URLs (SEC-API-06). A mail that the site caused links to `<page>#token=…`.
The fragment never reaches a server by itself: a script of the page reads it, removes it from the address bar and posts it with the password to the site's backend, which calls `verify-email` or
`password-reset/complete`.

Every site has a secret of its own. An administrator adds the site in the console or with
`POST /v1/realms/{realm}/clients`, and can replace the secret there, which works at once.
