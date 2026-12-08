# ADR-0013: Next.js for UIs, contained as a zero-secret presentation layer

- **Status:** Accepted
- **Date:** 2026-12-07

## Context

The team wants React + Next.js for the frontend. Next.js 16 is mature, but it runs server code
on the most sensitive page we have (the login page), and it has had critical server-side
vulnerabilities: a middleware authorization bypass in 2025 and CVE-2025-55182
("React2Shell", December 2025), an unauthenticated remote code execution with CVSS 10 in React
Server Components that was exploited in the wild within hours. Since mid-2026 Next.js
publishes scheduled monthly security releases.

## Decision

Use Next.js 16 (App Router, React 19.3, Tailwind CSS 4, shadcn/ui) for `login`, `console` and
`demo-rp`, and **contain** it:

1. **No authentication logic in Next.js.** The idp decides everything; `login` renders and
   forwards. No Server Actions in `login` for auth steps.
2. **No secrets in `login`** except the account-portal client credential and its session key
   (Phase 2). No database access: dependency-cruiser forbids importing `db`, `crypto`, `domain`.
3. **Never rely on `proxy.ts` (formerly `middleware.ts`) for authorization.** It only sets
   headers (CSP nonce). Authorization happens in the idp and admin-api.
4. **Strict CSP with nonces** set in `proxy.ts`; auth pages are dynamically rendered.
5. **Hardened container**: read-only filesystem, non-root, no outbound network except to idp.
6. **Patch SLA**: Next.js/React security releases are applied within 48 hours. Renovate opens
   them immediately (security updates bypass the release-age delay by explicit exception).

## Alternatives considered

| Option | Why not |
|---|---|
| Vite + React SPA for login (static files) | Smaller attack surface and simpler CSP; worth revisiting if Next.js keeps producing critical CVEs. The containment rules make switching cheap because `login` holds no logic. |
| Server-rendered templates inside idp | Same origin and simplest security, but poor DX for theming and for contributors who know React |

## Consequences

- Revisit if Next.js has another critical RCE that affects our configuration: switching
  `login` to a Vite SPA served by Caddy is a planned fallback, not a rewrite.
