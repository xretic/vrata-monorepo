# apps/console — admin console 🟢 (server/auth 🔴)

Next.js 16 admin UI at `console.example.com`. It is a confidential OIDC client of the
`system` realm and a **backend-for-frontend**: tokens live server-side (Valkey, encrypted); the
browser only has the opaque `__Host-vrata-console` session cookie (ADR-0009).

## Layout

```
src/proxy.ts              🔴 CSP nonce + headers only (never authorization)
src/server/auth/          🔴 openid-client flow, session store, token refresh, logout
src/server/admin-api/     typed client for admin-api (server-only), attaches the access token
src/app/(auth)/auth/callback/route.ts   🔴 OIDC callback
src/app/(console)/...     pages: realms, clients, users, audit, settings
src/components/           UI
```

## Local rules

- Every module under `src/server/` starts with `import 'server-only';`.
- Pages get data in server components via `src/server/admin-api`. Client components that
  need live data call BFF route handlers under `src/app/api/` which re-check the session;
  they never call admin-api or the idp directly.
- Route handlers that change state verify `Origin` and the session; Server Actions are
  allowed here (Next.js checks Origin) with `serverActions.allowedOrigins` set to the console
  origin only.
- Never put tokens, token claims beyond display name/e-mail, or admin-api error internals into
  props passed to client components.
- Secrets shown once (new client secret) are rendered in a component with a copy button and
  are not stored in any client cache, URL or log.
- Destructive actions (disable user, rotate keys, delete client) need a confirmation dialog
  that names the object.
