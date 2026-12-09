// SPDX-License-Identifier: Apache-2.0
// ESLint flat config for React code (login, console, demo-rp, ui). Add it after `base`.
// JSX accessibility rules run through oxlint in each app's lint script (task F0.6), because
// eslint-plugin-jsx-a11y does not support ESLint 10.

import eslintReact from '@eslint-react/eslint-plugin';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';

/**
 * DOM rules that prevent script injection (XSS) or unsafe embedding. Raised from the preset's
 * `warn` to `error` (docs/security/requirements.md, SEC-WEB rules; AGENTS.md: no
 * dangerouslySetInnerHTML).
 * @type {import('eslint').Linter.RulesRecord}
 */
export const reactSecurityRules = {
  '@eslint-react/dom-no-dangerously-set-innerhtml': 'error',
  '@eslint-react/dom-no-dangerously-set-innerhtml-with-children': 'error',
  '@eslint-react/dom-no-script-url': 'error',
  '@eslint-react/dom-no-unsafe-target-blank': 'error',
  '@eslint-react/dom-no-missing-iframe-sandbox': 'error',
  '@eslint-react/dom-no-unsafe-iframe-sandbox': 'error',
};

/** @type {import('eslint').Linter.Config[]} */
export const react = [
  {
    ...eslintReact.configs['strict-type-checked'],
    name: 'vrata/react-typescript',
    files: ['**/*.tsx'],
  },
  {
    ...eslintReact.configs.strict,
    name: 'vrata/react-javascript',
    files: ['**/*.jsx'],
  },
  {
    ...reactHooks.configs.flat['recommended-latest'],
    name: 'vrata/react-hooks',
    files: ['**/*.{js,jsx,ts,tsx}'],
  },
  {
    name: 'vrata/react-security',
    files: ['**/*.{jsx,tsx}'],
    languageOptions: { globals: globals.browser },
    rules: reactSecurityRules,
  },
];
