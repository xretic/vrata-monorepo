---
name: new-package
description: Create a new workspace package under packages/ with the standard layout, scripts, tsconfig, lint and test setup. Use when the user wants a new shared package.
argument-hint: <package-name>
---

# New package

Name: `@vrata/$ARGUMENTS` in `packages/$ARGUMENTS/`.

1. Check that the package is justified: is there an existing package where this belongs?
   (`docs/architecture/overview.md#code-structure-modules-not-services`). Ask if unsure.
2. Create:

```
packages/<name>/
  package.json        name, "private": true, "type": "module", "exports" → ./dist, "types",
                      scripts: build (tsc -p tsconfig.build.json), dev (tsc -w), lint, typecheck, test
  tsconfig.json       extends "@vrata/tsconfig/library.json"
  tsconfig.build.json excludes tests
  src/index.ts
  src/index.test.ts
  AGENTS.md           purpose, zone, public API, rules
  CLAUDE.md           contains exactly: @AGENTS.md
```

3. Add dependency-cruiser rules if the package has import restrictions
   (`.dependency-cruiser.cjs`).
4. Add the path to `.github/CODEOWNERS` and `.claude/rules/red-zone.md` if it is red zone.
5. Run `pnpm install` (ask first) and `pnpm verify`.
