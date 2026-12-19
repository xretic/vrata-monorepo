---
paths:
  - "apps/login/**/*.{ts,tsx,css}"
  - "apps/console/**/*.{ts,tsx,css}"
  - "apps/demo-rp/**/*.{ts,tsx,css}"
  - "packages/ui/**/*.{ts,tsx,css}"
---

# Frontend rules (Next.js 16, React 19)

- Server components by default. Add `'use client'` only to interactive leaf components.
- `login` makes no authentication decisions and holds no secrets (ADR-0013). It may not import
  `@vrata/db`, `@vrata/crypto` or `@vrata/domain`.
- No Server Actions for authentication steps in `login`. Interaction steps call
  `/realms/{realm}/interaction/{uid}/api/*` with `fetch` and follow `redirectTo` via
  `window.location.assign`.
- `console` and the account pages use the BFF: data comes from `src/server/**` functions on
  the server; client components never call backend services directly and never see tokens.
- `proxy.ts` only sets headers (CSP nonce, security headers). Never put authorization in it.
- Forbidden: `dangerouslySetInnerHTML`, inline `<script>`, external fonts/images/scripts/CDNs,
  third-party QR code services, `localStorage`/`sessionStorage` for anything sensitive.
- Forms: React Hook Form + Zod schemas from `@vrata/contracts`. Use correct `autocomplete`
  values (`username`, `current-password`, `new-password`, `one-time-code`, `webauthn`).
- Every visible string goes through use-intl (`en`, `cs`, `uk`, `ru`; see `docs/stack.md`).
- Accessibility (oxlint jsx-a11y rules + axe in e2e): labels for every input, visible focus, keyboard reachable, errors announced
  (`aria-live`), color contrast AA. Playwright + axe tests cover new pages.
- Styling: Tailwind CSS 4 utility classes and tokens from `packages/ui`; realm branding only
  through CSS variables.
