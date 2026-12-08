// SPDX-License-Identifier: Apache-2.0
// Root ESLint flat config. Packages and apps get their own eslint.config.js that extends the
// shared configs from @vrata/eslint-config (created in task B0.1). This root config lints the
// repository-level scripts and documents the security-relevant rules every package must keep.
//
// ESLint 10. React rules come from @eslint-react/eslint-plugin and eslint-plugin-react-hooks;
// JSX accessibility rules from oxlint's jsx-a11y plugin (eslint-plugin-jsx-a11y does not
// support ESLint 10). See packages/eslint-config/README.md.

import js from '@eslint/js';
import globals from 'globals';

/**
 * Rules that every package must keep. Shared configs re-export these; do not turn them off.
 * @type {import('eslint').Linter.RulesRecord}
 */
export const securityRules = {
  'no-eval': 'error',
  'no-implied-eval': 'error',
  'no-new-func': 'error',
  'no-script-url': 'error',
  'no-restricted-properties': [
    'error',
    {
      object: 'Math',
      property: 'random',
      message: 'Not cryptographically secure. Use randomToken() from @vrata/crypto.',
    },
  ],
  'no-restricted-imports': [
    'error',
    {
      paths: [
        {
          name: 'crypto',
          message: 'Use @vrata/crypto (only packages/crypto may import node:crypto).',
        },
        {
          name: 'node:crypto',
          message: 'Use @vrata/crypto (only packages/crypto may import node:crypto).',
        },
      ],
    },
  ],
};

export default [
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.next/**',
      '**/coverage/**',
      '**/.turbo/**',
      'apps/**',
      'packages/**',
      'e2e/**',
    ],
  },
  js.configs.recommended,
  {
    files: ['**/*.{js,mjs,cjs}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.node },
    },
    rules: {
      ...securityRules,
      // Repository scripts and Claude Code hooks legitimately need node:crypto / child_process.
      'no-restricted-imports': 'off',
    },
  },
  {
    files: ['**/*.cjs'],
    languageOptions: { sourceType: 'commonjs' },
  },
];
