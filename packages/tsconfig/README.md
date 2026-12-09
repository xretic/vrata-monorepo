# @vrata/tsconfig

Shared TypeScript configurations (task B0.1). All extend `../../tsconfig.base.json`.

| File | For |
|---|---|
| `library.json` | packages compiled with `tsc` to `dist/` |
| `nest.json` | NestJS apps (adds `experimentalDecorators`, `emitDecoratorMetadata`) |
| `next.json` | Next.js apps (`jsx: preserve`, `moduleResolution: bundler`, Next plugin) |

Extend them by **relative path**, for example `"extends": "../tsconfig/library.json"` in a
package or `"../../packages/tsconfig/nest.json"` in an app. Extending through the package name
(`@vrata/tsconfig/library.json`) breaks: TypeScript resolves the inner
`../../tsconfig.base.json` relative to the pnpm symlink in `node_modules` and fails with
`TS5012` (found in B0.2).
