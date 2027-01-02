# Architecture Decision Records

An ADR records one significant decision: context, the decision, alternatives, consequences.
ADRs are immutable once accepted; to change a decision, write a new ADR that supersedes the old
one. Template: [template.md](template.md). Create one with the `/adr` skill in Claude Code.

| # | Title | Status |
|---|---|---|
| [0001](0001-record-decisions.md) | Record architecture decisions | Accepted |
| [0002](0002-modular-monolith.md) | Modular monolith with a few deployables, not microservices | Accepted |
| [0003](0003-runtime-and-language.md) | Node.js 26 LTS and TypeScript 6 (TypeScript 7 later) | Accepted |
| [0004](0004-monorepo-tooling.md) | pnpm workspaces + Turborepo | Accepted |
| [0005](0005-oidc-provider.md) | Use `oidc-provider` for the protocol core | Accepted |
| [0006](0006-nestjs.md) | NestJS 12 with the Fastify adapter for backend services | Accepted (compilation part superseded by 0018) |
| [0007](0007-storage.md) | PostgreSQL 18 + Drizzle ORM; Valkey + BullMQ | Accepted |
| [0008](0008-same-origin-login.md) | Hosted login UI on the same origin as the OIDC endpoints | Accepted |
| [0009](0009-console-bff.md) | Admin console as backend-for-frontend | Accepted |
| [0010](0010-realms-from-day-one.md) | Realms in URLs and schema from day one | Accepted |
| [0011](0011-password-and-key-crypto.md) | argon2id and envelope encryption | Accepted |
| [0012](0012-license.md) | License the core under Apache-2.0, enterprise features under a separate license | Accepted |
| [0013](0013-nextjs-containment.md) | Next.js for UIs, contained as a zero-secret presentation layer | Accepted |
| [0014](0014-extension-points.md) | Compose enterprise features at build time through typed extension points | **Proposed** |
| [0015](0015-license-keys.md) | Offline signed license keys for enterprise entitlements | **Proposed** |
| [0016](0016-versioning-and-support.md) | Versioning, compatibility and support policy | **Proposed** |
| [0017](0017-domain-events-outbox.md) | Domain events through a transactional outbox | **Proposed** |
| [0018](0018-tsc-builds-for-nestjs.md) | Build NestJS services with tsc and test them with Vite's Oxc, not SWC | Accepted |
| [0019](0019-argon2-from-node-crypto.md) | Hash passwords with Node.js' built-in argon2id, not the `argon2` package | Not in effect: `packages/crypto` uses `argon2` |
| [0020](0020-email-through-resend.md) | Send e-mails through the HTTP API of Resend | **Proposed** |
| [0021](0021-frontend-structure-and-state.md) | Structure the frontend with Feature-Sliced Design and keep three kinds of state apart | **Proposed** |
| [0022](0022-headless-sign-in-api.md) | Offer a headless sign-in API that only the site's own backend can call | Accepted (off by default and hosted pages for sites: replaced by 0023) |
| [0023](0023-sites-use-the-api-only.md) | Let sites use Vrata only through the API of their own backend | **Proposed** |
| [0024](0024-self-service-organizations.md) | Let people create organizations and invite others in the console | **Proposed** |
| [0025](0025-object-storage-for-pictures.md) | Keep pictures in an object storage, a local folder or S3 | **Proposed** |
| [0026](0026-roles-of-an-organization.md) | Give every organization its own roles in one tree | **Proposed** |
