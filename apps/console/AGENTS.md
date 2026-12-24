# apps/console — admin console 🟢 (server/auth 🔴)

Next.js 16 admin UI at `console.example.com`. It is a confidential OIDC client of the
`system` realm and a **backend-for-frontend**: tokens live server-side (Valkey, encrypted); the
browser only has the opaque `__Host-vrata-console` session cookie (ADR-0009).

## Layout

```
src/proxy.ts              🔴 CSP nonce + headers only (never authorization)
src/server/auth/          🔴 openid-client flow, session store, token refresh, logout
src/server/admin-api/     typed client for admin-api (server-only), attaches the access token
src/app/(auth)/auth/{login,callback,logout}/route.ts   🔴 OIDC routes; failed/ and no-access/ are pages
src/app/(console)/...     pages: realms, clients, users, audit, settings
src/_app/ _pages/ widgets/ features/ entities/ shared/   UI in Feature-Sliced Design layers (ADR-0021)
```

## Local rules

- Server data: server components first, TanStack Query where a client component needs live data.
  Zustand is for shared UI state only, one store per request, no `persist` (ADR-0021).
- Every module under `src/server/` starts with `import 'server-only';`.
- Every page and layout that reads data calls `openPage()` itself: it checks the session and the
  role. Layouts are not rendered again on navigation, so a check there alone is not enough.
- `next dev` without `VRATA_ENV` shows sample data and has no sign-in.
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
