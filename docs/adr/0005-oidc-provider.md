# ADR-0005: Use `oidc-provider` for the protocol core

- **Status:** Accepted
- **Date:** 2026-12-07

## Context

OAuth 2.0 / OIDC have dozens of subtle rules (PKCE, code reuse, refresh rotation, `iss`
response parameter, JAR/PAR/DPoP, logout specs). Implementing them from scratch is the
classic way identity products end up with vulnerabilities.

## Decision

Use [`oidc-provider`](https://github.com/panva/node-oidc-provider) 9.x, an OpenID-Certified
authorization server for Node.js (MIT), maintained since 2015, and also used as the core of
Logto. It is mounted inside the NestJS `idp` app (Fastify via `@fastify/middie`, the mounting
method its documentation describes). We implement: the storage adapter, `findAccount`, claims,
interaction UI and API, key loading, and configuration per realm.

## Alternatives considered

| Option | Why not |
|---|---|
| Write our own | Highest risk, slowest; no certification path. |
| Better Auth OAuth provider plugin | Good for adding auth to one app; not designed as a multi-realm, standalone IdP. |
| Fork Logto | Large codebase with its own product decisions; we would inherit rather than understand it. Still the best reference implementation to read. |

## Consequences

- Configuration of `oidc-provider` is red-zone code (CODEOWNERS).
- Pin the major version; read the changelog on every upgrade; tests assert security-relevant
  behaviour (PKCE required, code reuse, refresh rotation) so an upgrade cannot silently change
  it.
- The library acknowledges breaking changes at instantiation; we keep that check on.
- Run the OpenID Conformance Suite in CI from Phase 2; apply for certification in Phase 5.
