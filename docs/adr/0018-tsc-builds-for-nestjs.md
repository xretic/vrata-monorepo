# ADR-0018: Build NestJS services with tsc and test them with Vite's Oxc, not SWC

- **Status:** Accepted
- **Date:** 2026-12-10
- **Deciders:** maintainers (approved with the B0.4a plan)
- **Supersedes:** the "SWC for compilation" part of [ADR-0006](0006-nestjs.md)

## Context

ADR-0006 chose SWC to compile the NestJS services because esbuild drops decorator metadata,
which NestJS dependency injection reads. When the first service (`apps/idp`, B0.4a1) was set
up, two things had changed:

- `packages/tsconfig/nest.json` already sets `experimentalDecorators` and
  `emitDecoratorMetadata`, so plain `tsc`, which every package already uses, emits correct
  NestJS output.
- Vitest 5 runs on Vite 8, whose Oxc transformer supports legacy decorators with metadata
  (`oxc.decorator.legacy`, `oxc.decorator.emitDecoratorMetadata`).

SWC would add `@swc/core` (a postinstall script that downloads a platform binary) and a Vitest
plugin (`unplugin-swc`); a build CLI (`@swc/cli`) would add `@xhmikosr/bin-wrapper`, a binary
downloader. Every dependency in the build path is supply-chain surface (SEC-SUP rules).

## Decision

NestJS services build with `tsc -p tsconfig.build.json` and the shared `nest.json` preset.
Their Vitest configs set `oxc: { decorator: { legacy: true, emitDecoratorMetadata: true } }`.
No SWC package is installed.

## Alternatives considered

| Option | Pros | Cons |
|---|---|---|
| **tsc + Oxc (chosen)** | no new dependency; same compiler as every package | slower builds than SWC |
| SWC (`@swc/core` + `unplugin-swc`) | fast builds, ADR-0006 as written | install script, two dependencies, a second compiler |
| `nest build` (`@nestjs/cli`) | official tooling | large dependency tree for a team of two |

## Consequences

- Services and packages share one compiler and one set of compiler options.
- Tests rely on Vite's Oxc decorator support; a Vite upgrade that changes it shows up as
  failing NestJS injection tests.
- Revisit if build time becomes a problem.
