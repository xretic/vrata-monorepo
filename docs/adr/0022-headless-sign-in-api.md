# ADR-0022: Offer a headless sign-in API that only the site's own backend can call

- **Status:** Accepted; decision 4 (off by default, hosted pages for sites) superseded by [ADR-0023](0023-sites-use-the-api-only.md)
- **Date:** 2026-12-26
- **Deciders:** maintainers

## Context

Today every sign-in goes through the pages of the login app
([ADR-0008](0008-same-origin-login.md)). Sites that connect to Vrata want to build their own
sign-in, registration and password reset screens and only call endpoints.

An organization must stay closed to other sites: nobody may create a user in, or sign a user in to,
an organization by sending its identifier. An organization's identifier is public (it is part of the
issuer and of every token), so it can never be the proof.

Forces:

- A secret in a browser is not a secret, and `Origin` is only honest when a browser sends it. A
  request that comes straight from a page therefore cannot prove which site it belongs to.
- [ADR-0005](0005-oidc-provider.md): `oidc-provider` issues tokens, we do not. SEC-PROT-01: the
  password grant does not exist.
- The IETF draft
  [OAuth 2.0 for First-Party Applications](https://datatracker.ietf.org/doc/html/draft-ietf-oauth-first-party-apps-04)
  (revision 04, not an RFC) solves the same problem: the client posts credentials to a challenge
  endpoint and gets an authorization code. It is meant for clients run by the same party as the
  accounts, advises against using it in browser apps, and does not specify registration or password
  reset.

## Decision

**1. An organization is a realm** ([ADR-0010](0010-realms-from-day-one.md)): its own users, keys,
clients and issuer. The same e-mail address in two organizations is two accounts. Organizations
_inside_ a realm (B4.1) are a different feature.

**2. Only the site's backend calls the API.** The browser talks to the site, the site talks to Vrata:

```
browser → site's backend → POST /realms/{realm}/api/v1/… (Authorization: Basic client_id:secret)
```

**3. The credentials of the client decide the organization.** The client is looked up by
`(realm_id, client_id)` and its secret is checked. A client of another realm, an unknown client, a
wrong secret and a client without the headless flag get the same `401 invalid_client`. A realm or
organization identifier in a request body is refused as an unknown field. The realm of every write is
the realm of the authenticated client.

**4. Off by default.** An administrator turns the API on per client (`headless`). The client must be
confidential, and it can never be a client of the `system` realm. Administrators always sign in on
Vrata's own page.

**5. Endpoints**, JSON only, contracts in `@vrata/contracts`:

| `POST /realms/{realm}/api/v1/…` | Success |
|---|---|
| `sign-in` | `200 { authorization_code }` or `403 { error: "insufficient_authorization", auth_session }` |
| `sign-in/totp` | `200 { authorization_code }` |
| `sign-in/totp/enroll` | `200` with the new secret, when the realm requires a second factor |
| `register` | `200 { result: "check_inbox" }`, also for a taken address |
| `verify-email` | `200 { result: "email_verified" }` |
| `password-reset/request` | `200 { result: "check_inbox" }`, always |
| `password-reset/complete` | `200 { result: "password_changed" }` |

Where the IETF draft has a name for something we use it, but we do not claim to implement the draft:
it posts forms to one endpoint, and it may still change.

**6. The API never returns tokens.** `sign-in` requires a PKCE challenge (`S256`) and answers with an
authorization code: 60 seconds, single use, bound to the client and the challenge. The site redeems
it at the existing token endpoint, so `oidc-provider` authenticates the client again, checks PKCE and
issues, rotates and revokes tokens as it does for every other sign-in.

**7. The second step is bound to the first.** `auth_session` is 256 random bits, valid for 10 minutes,
and bound to the realm, the client, the account and the PKCE challenge. It is stored in
`oidc_payloads` (hashed identifier, encrypted payload), so revoking the user's sign-ins deletes it.

**8. The services are the ones the login pages use**: password check, limits, password policy,
registration, reset and TOTP. No rule is written twice, and uniform answers (SEC-AUTH-03) hold
towards the site as well.

**9. The site names the user's address** in the required body field `user_ip`. It is read only after the
client is authenticated and used only for limits and the audit log. Limits per address are counted
**per client** on this API: the login pages count an address across all realms, and a site that
sends false addresses must not be able to lock people out elsewhere. Each client also has a total
limit, so one site cannot use up the argon2 capacity that all organizations share.

**10. Links in e-mails** go to the site when the client has registered pages for them
(`verifyEmailUri`, `resetPasswordUri`: exact `https` URLs set by an administrator, never taken from a
request). Otherwise they go to the login app as before. The token stays in the fragment.

**11. Requests with an `Origin` header are refused** and there is no CORS. This proves nothing about
the caller. It makes the mistake of calling the API from a page, with the secret in its JavaScript,
fail on the first try.

The login pages stay, and remain the recommended way for sites that do not need their own screens.

## Alternatives considered

| Option | Pros | Cons |
|---|---|---|
| Backend with client credentials (chosen) | The organization is proven, not claimed; a stolen secret affects one organization and can be rotated | A site needs a backend; the site sees passwords |
| Browser calls the API with a public key and an allow-list of origins | No backend needed | A script can send any `Origin`, so anybody can act as the site; tokens end up in the browser; the IETF draft advises against it |
| Organization identifier in the request, without a secret | Simplest to use | Exactly the attack we have to prevent |
| Password grant (ROPC) | Known to many developers | Removed from OAuth 2.1; no second factor; returns tokens for a password in one step |
| Custom grant type at the token endpoint (`registerGrantType`) | `oidc-provider` authenticates the client | Covers sign-in only, so registration and reset need a second mechanism anyway; we would issue the tokens ourselves |
| The site's server drives the existing pages' API with a cookie jar | No new endpoints | Fragile; the client is not authenticated; all users of a site share one address in the limits |
| Hosted pages only, with more branding | The site never sees a password | Does not give sites their own screens |

## Consequences

- **The site's server sees passwords.** If it is broken into, the passwords typed there are exposed.
  Hosted pages do not have this risk; the integration guide must say so.
- Not available through this API: single sign-on between sites, social login and passkeys bound to the
  auth host. They need the browser to visit Vrata. A site can offer both ways side by side.
- Signing out means ending the site's own session and revoking the refresh token. Vrata has no browser
  session for these sign-ins.
- We authenticate the client outside the token endpoint, with the library's own `Client.find` and
  `compareClientSecret`, and create the code with its `Grant` and `AuthorizationCode` models. Tests
  pin this behaviour, because an upgrade of `oidc-provider` can change it.
- Anybody can still register through a site's own form where registration is open. That is what an
  open form means. The rule is that no _other_ site can do it on its behalf.
- A site must check `iss` and `aud` of ID tokens, as every OIDC client does. Otherwise it would accept
  a user of another organization.
- New rules SEC-API-01 to SEC-API-07 and threats A24 to A27. Tasks B1.26 to B1.32, which include
  creating realms: until now only `system` and `default` exist.
- Revisit when the IETF draft becomes an RFC (offer its endpoint too), when `oidc-provider` supports
  it, or when sites without a backend need the API.
