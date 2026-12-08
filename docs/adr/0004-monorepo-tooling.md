# ADR-0004: pnpm workspaces + Turborepo

- **Status:** Accepted
- **Date:** 2026-12-07

## Context

We need a monorepo with fast incremental builds, caching, and dependency isolation. Roma uses
Nx at work, so Nx is a familiar option.

## Decision

- **pnpm 12** workspaces (strict `node_modules`, strongest supply-chain defaults among npm
  clients; see [supply-chain](../security/supply-chain.md)). pnpm 12 is the Rust rewrite of
  pnpm 11 with the same settings and lockfile format; it also rejects unknown settings, so a
  typo can no longer silently disable a security policy. Pinned in `packageManager`.
- **Turborepo 2** for task orchestration and caching (`turbo run build test lint`), with
  `turbo prune --docker` for slim image builds.
- **dependency-cruiser** for architectural import rules (Nx's module-boundary rule
  equivalent).
- Internal packages are compiled (`tsc -b` to `dist/`) and consumed through `exports`, so
  NestJS, Next.js and Vitest all see the same JavaScript.

## Alternatives considered

| Option | Pros | Cons |
|---|---|---|
| Nx | familiar, generators, boundaries built in | more plugins and magic between us and the tools; plugin upgrades lag framework releases |
| **pnpm + Turborepo** | plain `package.json` scripts, every tool runs natively, widely understood by AI agents | boundaries need dependency-cruiser; no generators (we use Claude Code skills instead) |
| npm/yarn workspaces | — | weaker strictness and supply-chain controls |

## Consequences

- Each package has `build`, `dev`, `lint`, `typecheck`, `test` scripts with the same names.
- Generators are replaced by Claude Code skills (`/new-package`, `/new-endpoint`), which are
  plain Markdown and easy to change.
