# @vrata/eslint-config

Shared ESLint flat configs (task B0.1). Root `eslint.config.js` documents the intended rule
set; move it here when the package is created.

| Export | Adds |
|---|---|
| `base` | `typescript-eslint` `strictTypeChecked` + `stylisticTypeChecked`, security-relevant core rules |
| `node` | `no-process-env` (except `@vrata/config`), `no-restricted-imports` for `node:crypto` (except `@vrata/crypto`) |
| `react` | `@eslint-react/eslint-plugin` (incl. `dom/no-dangerously-set-innerhtml`), `eslint-plugin-react-hooks`; JSX a11y rules run through `oxlint --jsx-a11y-plugin` in the app's `lint` script |
| `next` | `@next/eslint-plugin-next` core web vitals |
