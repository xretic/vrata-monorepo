# apps/login — hosted login and account UI 🟢 (server code and proxy.ts 🔴)

Next.js 16 app on the **same origin** as the idp (`auth.example.com`). Renders login,
registration, consent, MFA, reset, logout, error pages, and (Phase 2) the account portal.
It is a **zero-secret presentation layer**: it makes no authentication decisions and has no
database access (ADR-0013).

Read first: `docs/adr/0013-nextjs-containment.md`, `docs/architecture/routing-and-origins.md`,
`docs/plan/frontend.md`.

## Layout

```
src/proxy.ts                                  🔴 CSP nonce + security headers only
src/app/realms/[realm]/interaction/[uid]/     login / consent / mfa / error steps
src/app/realms/[realm]/account/               account portal (Phase 2, BFF)
src/app/healthz/route.ts                      health (blocked at Caddy)
src/server/                                   🔴 calls to idp internal listener, account BFF
src/_app/ _pages/ features/ shared/           UI in Feature-Sliced Design layers (ADR-0021)
messages/{en,de,fr,cs,uk}.json                   translations
```

## Local rules

- Files in `src/app/` only connect routes: UI lives in `_pages` and below. No Zustand and no
  TanStack Query here; form and step state is React state (ADR-0021).
- Allowed imports: `@vrata/ui`, `@vrata/contracts`, `@vrata/config`. Forbidden: `@vrata/db`,
  `@vrata/crypto`, `@vrata/domain` (dependency-cruiser fails the build).
- Interaction steps: the browser `fetch`es `/realms/{realm}/interaction/{uid}/api/<step>` with
  `Content-Type: application/json`, then `window.location.assign(redirectTo)` from the JSON
  response. No HTML form posts that end in cross-origin redirects; no Server Actions for auth.
- Account actions go through `src/server/idp.ts`, which names the browser to the idp: address (the last
  `X-Forwarded-For` entry, set by Caddy) and `User-Agent`. Pass on nothing the browser claims itself.
- Show only the generic error messages the idp returns. Never reveal whether an e-mail exists.
- Pages: dynamic rendering (needed for CSP nonces), `Cache-Control: no-store`,
  `Referrer-Policy: no-referrer`.
- Name, logo and colour of the organization come from the idp's internal listener as validated data
  (`src/app/realms/[realm]/layout.tsx`). The colour is applied through CSS variables that
  `src/server/brand-css.ts` builds from its numbers, in a `<style>` with the nonce; the logo is a `data:` URL.
  Without an answer the pages look like Vrata.
- `challenge_required`: `shared/api/post-json.ts` does the proof of work and repeats the request once
  (SEC-AUTH-04). Forms know nothing about it.
- `src/app/error.tsx` shows `error.digest`; the server's log has the same number beside the cause (F1.8).
- Correct `autocomplete` attributes on every credential field; passkey autofill uses
  `autocomplete="username webauthn"`.
- QR codes for TOTP are generated in the browser; the secret never goes to another origin.
- All strings via use-intl (`src/shared/i18n/server.ts`); add keys to every message file.
