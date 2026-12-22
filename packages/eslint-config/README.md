# @vrata/eslint-config

Shared ESLint flat configs (task B0.1b). ESLint 10, typescript-eslint 8.

```js
// packages/<name>/eslint.config.js
import { base } from '@vrata/eslint-config/base';
import { node } from '@vrata/eslint-config/node';

export default [...base, ...node()];
```

| Export | Adds |
|---|---|
| `base` | `@eslint/js` recommended; security rules (`no-eval`, `no-implied-eval`, `no-new-func`, `no-script-url`, `Math.random` banned); no `enum`, no default exports (except tool configs); typescript-eslint `strictTypeChecked` + `stylisticTypeChecked` for `*.ts(x)` with `projectService` |
| `node(options)` | Node globals; `process.env` banned (also destructuring, `import { env } from 'node:process'`, default and namespace imports of `process`, `require('process').env`, `globalThis.process.env`); `node:crypto` banned (also `import()`, any call that loads it by name such as `require()`, a `createRequire()` result or `process.getBuiltinModule()`, and the Web Crypto global `crypto` / `globalThis.crypto`); outbound connections banned (SEC-NET-01): `fetch`, `WebSocket`, `EventSource` (also through `globalThis`), the client functions of `http`, `https`, `http2`, `net` and `tls` (named, default and namespace imports, re-exports, `import()`, `require()`; type-only imports are fine), and `undici`. Test files (`*.test.ts`, `test/`, `src/test-support/`) keep every ban except the outbound one |
| `react` | `@eslint-react` strict presets, `react-hooks` recommended; XSS-relevant DOM rules raised to `error` (`dangerouslySetInnerHTML`, `javascript:` URLs, `target="_blank"`, iframe sandbox) |
| `next` | `@next/eslint-plugin-next` core web vitals; default exports allowed only in App Router special files and `next.config.*` |

JSX accessibility rules run through `oxlint --jsx-a11y-plugin` in each app's `lint` script
(task F0.6), because `eslint-plugin-jsx-a11y` does not support ESLint 10.

## Exceptions (the only allowed ones)

| Who | Option | Why |
|---|---|---|
| `packages/config` | `node({ allowProcessEnv: true })` | the only package that reads the environment |
| `packages/testing` | `node({ allowProcessEnv: true })` | test-only code that asks whether it runs in CI |
| `packages/crypto` | `node({ allowNodeCrypto: true })` | the only package that uses `node:crypto` |
| `packages/egress` | `node({ allowOutboundHttp: true })` | the only package that opens outbound connections |
| repository root (scripts, hooks) | `allowProcessEnv`, `allowNodeCrypto` | tooling that never runs inside a service |

Default exports are turned off with their own rule (`no-restricted-exports`), separate from
`no-restricted-syntax`, so the framework exceptions never drop the `node` restrictions.

## Tests

`pnpm --filter @vrata/eslint-config test` lints code snippets and asserts each rule reports
them as errors. A failing test means a rule was lost: restore the rule, do not edit the test.
