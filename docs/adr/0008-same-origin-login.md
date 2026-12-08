# ADR-0008: Hosted login UI on the same origin as the OIDC endpoints

- **Status:** Accepted
- **Date:** 2026-12-07

## Context

The login UI is a separate Next.js app, but `oidc-provider` sets its session and interaction
cookies on the idp's origin. If the UI lived on another origin, we would need cross-site
cookies (blocked increasingly by browsers), CORS with credentials, and token passing between
origins — all classic sources of vulnerabilities.

## Decision

`login` and `idp` share one public origin (`auth.example.com`). Caddy routes by path (see
[routing-and-origins](../architecture/routing-and-origins.md)). The browser calls the
interaction API with same-origin `fetch`; cookies are first-party; no CORS is configured for
the interaction API at all.

## Consequences

- Path layout is a contract between two apps and Caddy; a test suite hits the real Caddy
  config in the e2e environment.
- WebAuthn `rpID` and origin are naturally the auth host.
- The login app must not claim paths that the idp needs (`/realms/{realm}/protocol/…`,
  `/broker/…`).
