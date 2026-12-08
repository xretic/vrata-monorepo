# Social and enterprise login (federation)

"Sign in with Google / GitHub / Microsoft / Apple" and any generic OpenID Connect provider.
Vrata acts as a **relying party** towards the upstream provider and as the **OpenID provider**
towards your applications, like Keycloak's identity brokering. Arrives in Phase 2.

## Library

[`openid-client`](https://github.com/panva/openid-client) (same author as `oidc-provider`,
OpenID-certified relying party). Used for discovery, authorization URL building, PKCE, and
ID token validation. GitHub is plain OAuth 2.0 (no ID token), handled by a small dedicated
connector built on the same library's OAuth primitives.

## Flow

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant I as idp (broker)
    participant U as Upstream IdP

    B->>I: POST interaction/api/federate {alias: "google"}
    I->>I: create state, nonce, PKCE verifier, then store with interaction uid (server side)
    I-->>B: {redirectTo: upstream authorize URL}
    B->>U: authorize (PKCE S256, state, nonce, scope=openid email profile)
    U-->>B: 302 /realms/r/broker/google/endpoint?code&state&iss
    B->>I: callback
    I->>I: load stored state by state value, compare, single use
    I->>U: token request via egress guard (code + verifier)
    I->>I: validate id_token: signature (upstream JWKS), iss, aud, exp, nonce
    I->>I: resolve identity by (provider, sub), apply link policy
    I-->>B: continue interaction (MFA if required), then back to the RP
```

## Identity resolution and account linking

This is where most real-world social-login vulnerabilities live (pre-account takeover,
"nOAuth"). The rules:

1. **Identity key is `(identity_provider_id, subject)`.** Never e-mail, never username.
   - Google, Microsoft, Apple, generic OIDC: `sub` from the validated ID token.
   - GitHub: the numeric `id` from `GET /user` (logins can be renamed).
2. **Existing link** → sign in as that user.
3. **No link, e-mail matches an existing local user** → **do not auto-link.** Show "An
   account with this e-mail exists. Sign in to it to connect Google." The user proves
   control of the existing account (password plus MFA, or passkey), then the link is created.
   This defeats pre-account takeover, where an attacker registers with the victim's e-mail
   before the victim uses social login (or the reverse).
4. **No link, no match** → just-in-time account creation if the realm allows registration.
   `email_verified` is set **only** when the provider asserts verification **and** the
   provider is configured as authoritative for e-mail (see below).
5. **Linking from the account page** (logged-in user clicks "Connect GitHub") requires
   recent authentication (within 5 minutes) and sends an e-mail notification.
6. **Unlinking** is allowed only if the user keeps at least one other way to sign in.

### Per-provider notes

| Provider | Protocol | Identity key | E-mail trust | Notes |
|---|---|---|---|---|
| Google | OIDC | `sub` | `email_verified=true` is reliable for `@gmail.com` and for Workspace domains | Optional `hd` restriction for Workspace-only realms; validate `hd` from the ID token, not from the request. |
| Microsoft (Entra ID) | OIDC | `sub` (pairwise per app) | **Never trust `email`** for linking | The `email` claim is mutable by tenant admins ("nOAuth" class of bugs). For multi-tenant apps, validate the issuer against the token's `tid`. Prefer single-tenant configuration for workforce realms. |
| GitHub | OAuth 2.0 | numeric user `id` | Use only an e-mail from `GET /user/emails` with `verified=true` and `primary=true` | Requires `read:user user:email` scopes. No ID token, so no nonce; rely on state + PKCE. |
| Apple | OIDC | `sub` | Relay addresses (`privaterelay.appleid.com`) are verified but per-app | Client secret is an ES256 JWT that we generate and rotate (max 6 months); name is sent only on first sign-in, so capture it then. Requires a paid Apple developer account, so it is Phase 2b. |
| Generic OIDC | OIDC | `sub` | Off by default; admin can enable per provider | Discovery with issuer match check; allow-list of signing algorithms. |

### Link policy setting (per provider)

| Value | Behaviour |
|---|---|
| `manual` (default) | Rule 3 above: user must prove control of the existing account. |
| `auto-verified-domain` | Auto-link only if the e-mail domain is in an admin-configured list **and** the provider is authoritative for that domain (for example Google Workspace with `hd` matching). |
| `never` | Federated accounts are always separate users. |

## Security checks (must have tests)

- `state` is random (≥128 bit), bound to the interaction, single use, expires with it.
- PKCE `S256` towards every upstream that supports it (all listed above do).
- `nonce` checked for OIDC providers.
- RFC 9207 `iss` parameter checked when the upstream returns it (mix-up defence when several
  upstreams are configured).
- Upstream discovery and JWKS are fetched through the egress guard, cached, and pinned to the
  configured issuer.
- Upstream client secrets are stored `_enc` and never returned by the admin API.
- Upstream access/refresh tokens are **not stored** unless a future feature (token exchange)
  needs them; if stored, encrypted and scoped.
- Callback URL is exact: `${VRATA_PUBLIC_AUTH_URL}/realms/{realm}/broker/{alias}/endpoint`.

## Enterprise federation (Phase 4)

- **SAML 2.0** (as SP towards corporate IdPs, and as IdP towards legacy apps) using
  `samlify`, with strict schema validation, signature verification on the asserted element
  (XML signature wrapping defence), and replay protection by `ID` + `NotOnOrAfter`.
- **Per-organization SSO**: an organization admin configures their own Okta/Entra
  connection through a guided form; users are routed by e-mail domain (home realm discovery).
- **LDAP / Active Directory** user federation using `ldapts`, read-only by default, LDAPS only.
