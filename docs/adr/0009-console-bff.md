# ADR-0009: Admin console as backend-for-frontend

- **Status:** Accepted
- **Date:** 2026-12-07

## Context

The IETF "OAuth 2.0 for Browser-Based Applications" guidance ranks the BFF pattern as the most
secure architecture for browser apps: tokens are kept out of JavaScript, so XSS cannot steal
them. Admin tokens are the most valuable tokens we issue.

## Decision

- `console` is a confidential OIDC client of the `system` realm. The Next.js server performs
  the authorization code flow (with PKCE) using `openid-client`.
- Tokens are stored server-side in Valkey, encrypted, keyed by a random session ID; the
  browser gets only `__Host-vrata-console` (HttpOnly, Secure, SameSite=Lax).
- All `admin-api` calls happen from server components or route handlers over the internal
  network. `admin-api` is not exposed by Caddy.
- The same pattern is used for the account self-service pages in `login` (Phase 2).

## Consequences

- No SPA-only console; client components get data through server components or BFF route
  handlers.
- Session revocation is immediate (delete the Valkey entry).
- Console horizontal scaling needs shared Valkey (already present).
