# ADR-0006: NestJS 12 with the Fastify adapter for backend services

- **Status:** Accepted
- **Date:** 2026-12-07

## Context

Backend services need structure (modules, dependency injection, guards, interceptors) that a
newcomer and an AI agent can follow consistently. The team knows Angular, whose concepts
NestJS mirrors.

## Decision

- NestJS 12 (ESM packages, Standard Schema validation in route decorators, so Zod schemas from
  `packages/contracts` validate requests directly).
- Fastify adapter (`@nestjs/platform-fastify`): strict JSON parsing, schema-friendly, good
  performance. `oidc-provider` is mounted with `@fastify/middie`.
- Vitest for tests (NestJS 12 default for ESM projects), SWC for compilation (keeps decorator
  metadata, which esbuild does not).
  *Amended 2026-12-09 (B0.4a1):* `tsc` builds the services instead
  (`packages/tsconfig/nest.json` sets `experimentalDecorators` and `emitDecoratorMetadata`),
  and Vitest compiles tests with Vite's Oxc transformer, which emits decorator metadata too.
  Neither needs a new dependency; SWC would add `@swc/core` (install script) and a Vitest
  plugin. Revisit if build time becomes a problem.

## Alternatives considered

| Option | Why not |
|---|---|
| Plain Fastify / Hono | less structure for a team learning the domain |
| Express adapter | fine, but Fastify's stricter defaults suit a security product |
| Koa (oidc-provider's native framework) | small ecosystem for the rest of the app |

## Consequences

- Global guards: origin check, rate limit, request ID; global exception filter that never
  leaks internals.
- Request/response DTOs are Zod schemas from `contracts`, so front and back share them.
