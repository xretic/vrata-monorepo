# Routing, origins and cookies

Getting origins right is most of web authentication security. This document is normative:
code and the Caddy configuration must match it. Related: [ADR-0008](../adr/0008-same-origin-login.md),
[ADR-0010](../adr/0010-realms-from-day-one.md).

## Hostnames

| Environment | Auth (idp + login) | Console | Demo RP | Mail UI |
|---|---|---|---|---|
| Local dev | `auth.localhost` | `console.localhost` | `demo.localhost` | `mail.localhost` |
| Production (example) | `auth.example.com` | `console.example.com` | — | — |

`*.localhost` resolves to loopback in current browsers and in curl, so no `/etc/hosts` edits
are needed. Local TLS certificates come from `mkcert` (see
[dev-setup](../contributing/dev-setup.md)), so cookies with the `Secure` attribute and
WebAuthn work locally exactly as in production.

## Issuer and URL layout (per realm)

The issuer is **configured, never derived from the `Host` header** (prevents host-header
injection into discovery documents and tokens):

```
issuer = ${VRATA_PUBLIC_AUTH_URL}/realms/{realm}
```

The path layout deliberately mirrors Keycloak so that existing clients can migrate by changing
only the host name.

Rows marked ◆ exist in the `system` realm only and answer `404` in every other one
([ADR-0023](../adr/0023-sites-use-the-api-only.md)).

| Path (under `/realms/{realm}`) | Served by | Purpose |
|---|---|---|
| `/.well-known/openid-configuration` | idp | Discovery |
| `/protocol/openid-connect/auth` | idp | ◆ Authorization endpoint |
| `/protocol/openid-connect/token` | idp | Token endpoint |
| `/protocol/openid-connect/userinfo` | idp | UserInfo |
| `/protocol/openid-connect/certs` | idp | JWKS |
| `/protocol/openid-connect/logout` | idp | ◆ RP-initiated logout; continues on the login app's `/account/logout` |
| `/protocol/openid-connect/revoke` | idp | Token revocation |
| `/protocol/openid-connect/token/introspect` | idp | Introspection (confidential clients only) |
| `/protocol/openid-connect/ext/par/request` | idp | ◆ Pushed Authorization Requests |
| `/broker/{providerAlias}/endpoint` | idp | Callback from upstream IdPs (social login) |
| `/interaction/{uid}` | **login** | ◆ Sign-in and MFA pages |
| `/interaction/{uid}/api/*` | idp | ◆ JSON API used by those pages |
| `/api/v1/*` | idp | Headless sign-in API for the backends of sites, in every realm but `system` ([ADR-0022](../adr/0022-headless-sign-in-api.md)): `sign-in`, `sign-in/totp`, `sign-in/totp/enroll`, `register`, `verify-email`, `password-reset/request`, `password-reset/complete` |
| `/avatars/{name}` | idp | Pictures of the users of a site, in every realm but `system` ([ADR-0025](../adr/0025-object-storage-for-pictures.md)) |
| `/account`, `/account/*` | **login** | ◆ Pages for links in e-mails, sign-out |

Everything else on the auth host (`/`, `/legal/*`, `/_next/*`, static assets, error pages) goes to `login`.

Links with a one-time token for an administrator (e-mails from the worker, `vrata admin bootstrap`) point at
`/realms/{realm}/account/reset-password` or `/realms/{realm}/account/verify-email` and carry the
token in the fragment: `…#token=<43 base64url characters>` (`accountLink` in
`@vrata/contracts/links`). Browsers never send a fragment to a server, so the token stays out of
access logs and `Referer`; the page posts it to the idp in a request body. The verification page asks
for the password of the account as well (SEC-AUTH-12).

Sign-out works the same way (F1.8). The idp answers `/protocol/openid-connect/logout` with a
redirect to `/realms/{realm}/account/logout#xsrf=<secret>&confirm=yes|no`
(`parseLogoutFragment` in `@vrata/contracts/links`). The page asks the user when `confirm` is
`yes`, then sends `xsrf` and `logout=yes` (left out for "stay signed in") as a form body with
`fetch` to `/realms/{realm}/protocol/openid-connect/logout/confirm`, and passes the `redirectTo`
of the JSON answer to `location.assign`. The idp accepts the call only with its own `Origin`.

The routes are set through `oidc-provider`'s `routes` configuration. The `interactions.url`
function returns `/realms/{realm}/interaction/{uid}`.

## Caddy routing rules (auth host)

Order matters; first match wins. The real file is `infra/caddy/Caddyfile`.

1. `^/realms/[^/]+/interaction/[^/]+/api(/.*)?$` → `idp`
2. `^/realms/[^/]+/(interaction|account)(/.*)?$` → `login`
3. `/realms/*` → `idp`
4. everything else → `login`

## Listeners

| Service | Port | Exposed through Caddy | Contents |
|---|---|---|---|
| idp | 3000 | yes | OIDC endpoints, interaction API, broker callbacks |
| idp | 3010 | **no** (internal network) | account API for the login BFF, `/healthz`, `/readyz`, `/metrics` |
| admin-api | 3001 | **no** | management API, health, metrics |
| worker | 3002 | **no** | health, metrics |
| login | 3100 | yes | pages |
| console | 3200 | yes | pages, BFF route handlers |
| demo-rp | 3300 | yes (dev only) | test relying party |

Health and metrics endpoints of the NestJS services are **never** on a port that Caddy routes
to. The Next.js apps have a `/healthz` route on their only port for container health checks;
Caddy answers `404` for `/healthz`, `/readyz` and `/metrics` on every public host.

## Cookies

All cookies are `Secure`, `HttpOnly` (unless stated), and use the `__Host-` prefix where the
library allows it (`__Host-` requires `Path=/` and no `Domain` attribute, which pins the cookie
to one exact host).

| Cookie | Set by | Path | SameSite | Notes |
|---|---|---|---|---|
| oidc-provider session | idp | `/` | Lax | Name includes the realm: `__Host-vrata-{realm}-session`. Lax is required because the authorization request is a cross-site top-level navigation. |
| oidc-provider interaction | idp | `/realms/{realm}/interaction/{uid}` | Lax | Short TTL. Path-scoped by the library, so it cannot use `__Host-`; use the plain name with `Secure; HttpOnly`. |
| oidc-provider resume | idp | `/realms/{realm}/protocol/openid-connect/auth/{uid}` | Lax | Same as above. |
| account BFF session | login | `/` | Lax | `__Host-vrata-{realm}-account`. Opaque ID; tokens live server-side in Valkey, encrypted. |
| console BFF session | console | `/` | Lax | `__Host-vrata-console`. Opaque ID; tokens live server-side in Valkey, encrypted. |
| console sign-in state | console | `/` | Lax | `__Host-vrata-console-sign-in`. Encrypted `state`, `nonce`, PKCE verifier and return path; one hour, deleted by the callback. |
| CSRF (if double-submit is used) | login, console | `/` | Strict | Not `HttpOnly` (the page must read it). |
| Language choice | login, console (browser JS) | `/` | Lax | `__Host-vrata-locale`, one of the 20 in `packages/ui/src/i18n/locales.ts`. Not `HttpOnly` (the language menu sets it); the server accepts only a supported value. Holds nothing secret. |
| Light or dark theme | login, console (browser JS) | `/` | Lax | `__Host-vrata-theme`. Not `HttpOnly`; the server accepts only `light` or `dark`. Holds nothing secret. |
| Cookie notice closed | login (browser JS) | `/` | Lax | `__Host-vrata-cookie-notice`. Not `HttpOnly`. Holds nothing secret. |

Every cookie of `login`, `console` and the `system` realm is listed for visitors on `/legal/cookies`
(`apps/login/src/_pages/legal/legal-page.tsx`). Add a new one there too; `e2e/tests/legal.spec.ts` compares the list with
what a browser really has.

Cookie names and options are set explicitly in config; **do not rely on library defaults**.
Cookie signing keys are a rotating key list (newest first) loaded from secrets.

Verified for `oidc-provider` 9.16.1 (B1.7): `cookies.names` is per provider instance, so the
names above are per realm; the interaction cookie path is `/realms/{realm}/interaction/{uid}` and
the resume cookie path `/realms/{realm}/protocol/openid-connect/auth/{uid}`. Each cookie has a
`.sig` companion (Keygrip signature with `VRATA_COOKIE_KEYS`). `apps/idp/src/oidc/provider.test.ts`
asserts the `Set-Cookie` headers, so a library upgrade cannot silently change them.

## CSRF strategy

- **Interaction API** (`/interaction/{uid}/api/*`): JSON only. The idp rejects requests unless
  `Content-Type: application/json`, the `Origin` header equals `VRATA_PUBLIC_AUTH_URL`, and the
  interaction cookie matches the `uid` in the path. HTML forms cannot send JSON with a custom
  content type cross-site, and `SameSite=Lax` stops cross-site POSTs from carrying cookies.
- **Headless sign-in API** (`/api/v1/*`): called by servers, not by browsers. It uses no cookies, so there
  is nothing to forge; it needs the client's secret and refuses requests with an `Origin` header
  (SEC-API-07). A site that uses it must protect its own forms against CSRF.
- **Next.js Server Actions** (console, account): Next.js compares `Origin` and `Host`.
  Configure `serverActions.allowedOrigins` to the exact public origin only. Server Actions are
  **not used for authentication logic** (see [ADR-0013](../adr/0013-nextjs-containment.md)).
- **BFF route handlers**: verify `Origin` on every non-GET request.

## Redirects

- `redirect_uri` and `post_logout_redirect_uri`: **exact string match** against registered
  values. No wildcards, no prefix matching, no localhost exceptions in production realms.
- Internal `returnTo` parameters (for example after account re-authentication) accept only
  relative paths that start with `/` and not `//`, validated against an allow-list of route
  prefixes.
- Flows that end in a cross-origin redirect (login success, logout) are driven by `fetch` plus
  `window.location.assign(url)` from a JSON response, not by HTML form submission. Chrome applies
  the CSP `form-action` directive to the redirect chain of a form submission, and we want
  `form-action 'self'` to stay strict.

## Proxy trust

Caddy sets `X-Forwarded-For`, `X-Forwarded-Proto` and `X-Forwarded-Host`. Apps trust these
headers **only** from the Caddy container's network (configured trusted proxy CIDR), and
`oidc-provider`'s `proxy` flag is enabled only together with that restriction. Client IP
extraction for rate limiting uses the right-most untrusted address in `X-Forwarded-For`.

The account actions (password reset, e-mail verification) reach the idp through the login app's server.
It sends the browser's address, the last entry of the `X-Forwarded-For` it got from Caddy, as
`X-Vrata-Client-Ip`, and the browser's `User-Agent`. The idp reads that header on its internal listener
only (SEC-NET-02) and uses it for rate limits and the audit log, never to decide who somebody is.
