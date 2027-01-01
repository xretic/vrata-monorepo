# Frontend plan (phase by phase)

Three Next.js apps (`login`, `console`, `demo-rp`) and one shared component package
(`packages/ui`). Same conventions as [backend.md](backend.md): IDs `F<phase>.<n>`, owners,
acceptance criteria, 🔴 for security-critical work.

**Frontend principles**

1. **The server decides, the UI renders.** No authentication decision is ever made in a React
   component or a Next.js handler of `login` ([ADR-0013](../adr/0013-nextjs-containment.md)).
2. **No tokens in the browser** for first-party apps (console, account) — BFF
   ([ADR-0009](../adr/0009-console-bff.md)).
3. **Accessible by default**: keyboard, screen readers, visible focus, WCAG 2.2 AA; axe runs in
   every e2e test.
4. **Works without third parties**: no external fonts, analytics, CDNs or QR services on auth
   pages (privacy, CSP, and no secret can leak to a third party).
5. **Every user-facing string is translated** (`en`, `de`, `fr`, `cs`, `uk` from Phase 1).
6. **One structure**: Feature-Sliced Design in `login` and `console`
   ([ADR-0021](../adr/0021-frontend-structure-and-state.md), proposed).
7. **One look**: the Gate design, described in [UI design](../architecture/ui-design.md).

---

## Phase 0 — Foundation

| ID | Task | Owner | Acceptance criteria |
|---|---|---|---|
| F0.1 | Create `apps/login`, `apps/console`, `apps/demo-rp`: Next.js 16 App Router, TypeScript strict, `output: 'standalone'`, `outputFileTracingRoot` = repo root; folders per [ADR-0021](../adr/0021-frontend-structure-and-state.md) in `login` and `console` | C | `pnpm dev` runs all three; Docker images build |
| F0.2 🔴 | `proxy.ts` in each app: per-request CSP nonce + security headers per SEC-WEB-01/02; `/healthz` route handler (blocked at Caddy) | M+C | Header test in Playwright; securityheaders-style assertion list |
| F0.3 | `packages/ui`: Tailwind CSS 4 preset, design tokens of the [Gate design](../architecture/ui-design.md) as CSS variables (so realm branding can override them), shadcn/ui base: Button, Input, Label, Card, Alert, Form, Dialog, Toast | C | Storybook (or Ladle) for `packages/ui` with a11y addon |
| F0.4 | next-intl setup with `en`, `de`, `fr`, `cs`, `uk` message files, locale negotiation from `ui_locales` (OIDC) → cookie → `Accept-Language` | C | Switching locale works on placeholder page |
| F0.5 | Playwright project in `e2e/` with axe-core, running against stand-ins until B0.6 provides the full stack (`pnpm docker:up`) | C | Smoke test green in CI |
| F0.6 | Lint rules for React: `@eslint-react` (`dom/no-dangerously-set-innerhtml` = error), `react-hooks`, oxlint `jsx-a11y` rules, no `next/script` with inline content | M | CI enforces |
| F0.7 🔴 | Feature-Sliced Design import rules in `dependency-cruiser`: layers import downwards only, no imports between slices of one layer, slices only through `index.ts`, `src/server/` only from `src/app/` and `_pages` | M | A test import that breaks each rule fails `pnpm depcruise` |

---

## Phase 1 — MVP

### `apps/login`

| ID | Task | Owner | Acceptance criteria | Rules |
|---|---|---|---|---|
| F1.1 🔴 | Interaction shell: route `app/realms/[realm]/interaction/[uid]/page.tsx`; server component fetches interaction details from idp's internal listener (forwarding the interaction cookie), renders the right step (`login`, `consent`, `mfa`, `error`) | M+C | Unknown/expired uid → friendly "session expired, start again" page; `Cache-Control: no-store`; `Referrer-Policy: no-referrer` | SEC-WEB-03 |
| F1.2 | Realm branding v1: display name, logo, primary color via CSS variables (data only, validated). Done, with a page in the console | C | Two seeded realms look different | SEC-WEB-04 |
| F1.3 🔴 | Sign-in step: e-mail + password, `autocomplete="username"` / `"current-password"`, submits JSON with `fetch` to `…/api/password`, follows `redirectTo` with `location.assign`; generic error text; proof of work when the server requests it (no widget: `shared/lib/solve-challenge.ts`); disabled double submit | P (R reviews) | Works with password managers; keyboard only; screen reader labels; no password in URL/logs | SEC-AUTH-03 |
| F1.4 | Sign-up step: e-mail, password (+ show/hide), live strength *hint* (UX only, server enforces), terms checkbox if realm requires | C | Server errors mapped to translated messages | SEC-AUTH-02 |
| F1.5 | E-mail verification landing page, "check your inbox" page, forgot-password and reset-password pages (`autocomplete="new-password"`) | C | Expired/used token pages; reset success → sign-in | SEC-AUTH-06 |
| F1.6 | Consent page (third-party clients): client name, logo, requested scopes in plain language, approve/deny | C | Deny returns `access_denied` to client | — |
| F1.7 🔴 | TOTP enrollment (QR code generated **in the browser** from the `otpauth://` URI with a local library, never via an external service; manual key shown with copy button) and TOTP challenge page | M+C | Secret never leaves our origin; enrollment needs a valid code | SEC-AUTH-11 |
| F1.8 | Logout confirmation page (fetch + `location.assign`), logged-out page, generic error page with correlation ID (no internals). Done: the login app shows the `digest` that Next.js logs, the idp its request ID | C | | |

### `apps/console`

| ID | Task | Owner | Acceptance criteria | Rules |
|---|---|---|---|---|
| F1.9 🔴 | BFF auth: `openid-client` code flow + PKCE against `system` realm, callback handler, encrypted token storage in Valkey, `__Host-vrata-console` cookie, refresh on demand, logout (local + RP-initiated) | M | No token visible in browser devtools (Playwright checks `document.cookie`, storage, network responses) | SEC-SESS-04, SEC-SESS-01 |
| F1.10 | Layout: top navigation (a menu button on phones), realm switcher, user menu, dark mode | C | | |
| F1.11 | Clients: list, create (runs on a server / in a browser or on a device / with no user, with safe defaults for each; the API stores `confidential` or `public`, not web/SPA/native), edit redirect URIs (validation: exact URLs, https), redirect URI check (paste the address from an error, see the first character that differs; in the browser, for diagnosis only), rotate secret (shown once, copy button, never retrievable later) | P (R reviews validation) | | SEC-PROT-03 |
| F1.12 | Users: search, detail, disable/enable, revoke sessions; audit tab per user | C | | |
| F1.13 | Audit log page: filter by action, actor and target (what the API offers), details beside the list, under the event on phones | C | | |
| F1.14 | Admin enrollment page for the bootstrap link (set password + TOTP) — lives in `login` under the `system` realm | M+C | | SEC-AUTH-11 |

### `apps/demo-rp` and e-mails

| ID | Task | Owner | Acceptance criteria |
|---|---|---|---|
| F1.15 | demo-rp: "Sign in with Vrata" (code + PKCE via `openid-client`), shows ID token claims and userinfo, refresh button, logout | C | Used by e2e tests; README doubles as integration guide |
| F1.16 | E-mail templates (done with B1.17, plain TypeScript in `apps/worker/src/email/messages.ts`): verify e-mail, reset password, password changed, someone tried to register — in 4 languages, plain-text alternative, no remote images | C | Every mail tested in every language |
| F1.17 | e2e suite: register → verify (read mail via Mailpit API) → sign in via demo-rp → refresh → logout; admin bootstrap → TOTP → create client | C | Runs in CI on every PR touching apps |

---

## Phase 2 — Social login, passkeys, MFA, account portal

| ID | Task | Owner | Acceptance criteria | Rules |
|---|---|---|---|---|
| F2.1 | Social sign-in buttons (provider brand guidelines respected, order configurable), "continue with …" flow, error states | C | | |
| F2.2 🔴 | Link-account flow page ("an account with this e-mail exists — sign in to connect Google") | M+C | Matches B2.4 policy | SEC-AUTH-10 |
| F2.3 🔴 | Passkeys: sign-in with conditional UI (`autocomplete="username webauthn"`), "sign in with a passkey" button, enrollment from account page and post-login nudge, passwordless toggle | M+C | Playwright virtual authenticator; graceful fallback when unsupported | SEC-AUTH-08 |
| F2.4 | MFA challenge page with factor picker (passkey, TOTP, recovery code, e-mail code), forced enrollment step when policy requires | C | | SEC-AUTH-08 |
| F2.5 | Recovery codes page: show once, copy, download `.txt`, print view; confirm "I saved them" | C | | |
| F2.6 🔴 | Account portal (`/realms/[realm]/account`, BFF): profile, e-mail change, password change, security (passkeys, TOTP, recovery codes), devices & sessions (revoke), linked accounts, privacy (export, delete account with re-auth) | M+C | Recent-auth prompts; no tokens in browser | SEC-AUTH-09, SEC-SESS-04 |
| F2.7 | Console: identity provider wizard (Google/GitHub/Microsoft/Apple/generic OIDC) with exact callback URL to copy, test-connection button | C | | |
| F2.8 | Console: realm MFA policy settings | C | | |
| F2.9 | e2e: passkey flows, TOTP, recovery, social login against mock upstream realm, account portal actions | C | | |

---

## Phase 3 — Console as a product

| ID | Task | Owner | Notes |
|---|---|---|---|
| F3.1 | Realm management: create, settings forms generated from the realm settings Zod schema | C | |
| F3.2 🔴 | Branding editor with live preview (preview route renders login with sample data in a sandboxed iframe, `sandbox` attribute without `allow-scripts` for CSS-only preview) | M+C | custom CSS sanitised server-side |
| F3.3 | E-mail template editor (texts per locale, preview, send test mail to self) | C | |
| F3.4 | Roles, groups, claim mappers UI | C | |
| F3.5 | Webhooks UI: endpoints, events, secret rotation, delivery log with replay | C | |
| F3.6 | Audit explorer: advanced filters, CSV/JSON export | C | |
| F3.7 | Config-as-code: export realm button, diff viewer for `plan` output | C | |
| F3.8 | Accessibility audit (WCAG 2.2 AA) of login and console; fix findings | C | |

## Phase 4 — Differentiators

| ID | Task | Notes |
|---|---|---|
| F4.1 | Organization admin portal (members, invitations, SSO self-service wizard with DNS TXT verification instructions) | |
| F4.2 | Actions editor (Monaco, TypeScript types for the hook API, test-run with sample event) | |
| F4.3 | Visual authentication flow builder (React Flow) that compiles to the realm's interaction policy | needs ADR |
| F4.4 | Keycloak import wizard (upload realm export, preview what maps, run import) | |

## Phase 5 — Polish

| ID | Task |
|---|---|
| F5.1 | Documentation site (Fumadocs or Starlight) with integration guides per framework |
| F5.2 | Performance budgets for login (JS < 100 kB gzip on first load, LCP < 1.5 s on 4G) enforced in CI |
| F5.3 | Visual regression tests for login themes |
