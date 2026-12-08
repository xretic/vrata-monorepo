# ADR-0002: Modular monolith with a few deployables, not microservices

- **Status:** Accepted
- **Date:** 2026-12-07

## Context

The request was "split into microservices if there is a need". Microservices buy independent
scaling and deployment for large teams, at the cost of distributed transactions, network
failure modes, versioned internal APIs, and much more infrastructure. We are two people. An
identity provider's core (users, credentials, sessions, tokens) is one tightly coupled domain:
splitting it creates a distributed monolith.

There **are** real reasons to separate some parts:

1. **Security boundary**: the public authentication path should not contain management
   operations; the admin API should not be reachable from the internet.
2. **Failure and resource isolation**: sending e-mail or delivering webhooks must not slow
   down or crash login; outbound HTTP (SSRF risk) should live away from key material where
   possible.
3. **Different technology**: UIs (Next.js) vs. APIs (NestJS).

## Decision

One monorepo with shared packages, five deployables:

| Deployable | Reason it is separate |
|---|---|
| `idp` | public hot path, minimal surface |
| `admin-api` | privileged, internal-only (security boundary) |
| `worker` | async, outbound network, failure isolation |
| `login` | UI technology; zero-secret presentation layer |
| `console` | UI technology; BFF for admins |

All share one PostgreSQL database with **different DB roles per service** (least privilege).
Business rules live in `packages/domain`, used by every service that needs them.

Additional services are added only when a module needs a different security boundary,
scaling profile or failure domain (for example the sandboxed actions runner in Phase 4), or
when a mature open-source server does the job better (OpenFGA).

## Alternatives considered

| Option | Pros | Cons |
|---|---|---|
| Single process for everything | simplest | admin API on the public path; e-mail/webhook failures affect login; UI and API frameworks mixed |
| Microservices per entity (users, sessions, clients, tokens…) | "looks enterprise" | distributed transactions on every login, far more ops work, no benefit at our scale |
| **Few deployables, shared packages** | real boundaries where they matter, one DB, easy local dev | must enforce module boundaries with tooling |

## Consequences

- dependency-cruiser enforces import rules between apps and packages.
- Schema changes are coordinated across services in one PR (monorepo makes this easy).
- Revisit if: a team grows beyond ~8 engineers, or a component's scaling needs diverge sharply.
