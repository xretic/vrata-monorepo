# @vrata/tsconfig

Shared TypeScript configurations (task B0.1). All extend `../../tsconfig.base.json`.

| File | For |
|---|---|
| `library.json` | packages compiled with `tsc` to `dist/` |
| `nest.json` | NestJS apps (adds `experimentalDecorators`, `emitDecoratorMetadata`) |
| `next.json` | Next.js apps (`jsx: preserve`, `moduleResolution: bundler`, Next plugin) |
