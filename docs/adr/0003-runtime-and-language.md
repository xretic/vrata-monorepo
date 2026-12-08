# ADR-0003: Node.js 26 LTS and TypeScript 6 (TypeScript 7 later)

- **Status:** Accepted
- **Date:** 2026-12-07

## Context

- Node.js 26 entered LTS in October 2026; Node 24 moved to maintenance. Node 26 is the last
  line under the old release model; from Node 27 every major becomes LTS (one release per
  year).
- Node.js no longer bundles Corepack (since Node 25), so pnpm is installed explicitly.
- TypeScript 7.0 (the native Go port, about 10× faster) shipped in July 2026. However,
  `typescript-eslint` still declares a peer range below 6.1 and the NestJS 12 migration guide
  targets `typescript@^6`. Type-aware lint rules (`no-floating-promises`, `no-misused-promises`,
  `strict-boolean-expressions`) catch real security bugs in async code, so we will not drop
  them for speed.

## Decision

- Runtime: **Node.js 26 LTS** everywhere (`.node-version`, Docker images, CI).
- Compiler and tooling: **TypeScript 6.x** as the `typescript` package.
- Optional speed-up: developers may install TypeScript 7 under an alias
  (`"@typescript/native": "npm:typescript@^7"`) for a fast `tsgo --noEmit` typecheck in the
  editor and in a non-blocking CI job.
- Strictest compiler settings: `strict`, `noUncheckedIndexedAccess`,
  `exactOptionalPropertyTypes`, `noImplicitOverride`, `noPropertyAccessFromIndexSignature`,
  `verbatimModuleSyntax`, `isolatedModules`.
- ESM everywhere (`"type": "module"`, `module: nodenext`).

## Consequences

- Revisit when `typescript-eslint` and the NestJS CLI support TypeScript 7: switch the
  `typescript` package to 7 in one PR.
- Revisit Node version each October (LTS promotion).
