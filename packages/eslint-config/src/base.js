// SPDX-License-Identifier: Apache-2.0
// Base ESLint flat config for every package and app: ESLint's recommended rules, the
// security-relevant core rules, project conventions, and typescript-eslint's strictest
// type-aware presets for TypeScript files. See README.md for the rules and their reasons.

import js from '@eslint/js';
import tseslint from 'typescript-eslint';

/** Files that get type-aware TypeScript rules. */
export const TS_FILES = ['**/*.ts', '**/*.tsx', '**/*.mts', '**/*.cts'];

/** Tool configs (ESLint, Vitest, Next.js, …) that must default-export. */
export const TOOL_CONFIG_FILES = ['**/*.config.{js,mjs,cjs,ts,mts,cts}', '**/eslint.config.*'];

/**
 * Building blocks of `no-restricted-properties`, exported so other configs can extend the rule
 * without losing an entry (ESLint replaces a rule's options, it does not merge them).
 */
export const restrictedProperties = {
  mathRandom: {
    object: 'Math',
    property: 'random',
    message: 'Not cryptographically secure. Use randomToken() from @vrata/crypto.',
  },
};

/** Building blocks of `no-restricted-syntax` (project conventions, docs/contributing/conventions.md). */
export const restrictedSyntax = {
  enum: {
    selector: 'TSEnumDeclaration',
    message: 'No enum: use an `as const` object or a union type.',
  },
};

/**
 * No default exports (conventions). A separate rule from `no-restricted-syntax` so that the
 * exceptions for framework files can turn it off without touching any other restriction.
 * @type {import('eslint').Linter.RuleEntry}
 */
export const noDefaultExports = [
  'error',
  {
    restrictDefaultExports: {
      direct: true,
      named: true,
      defaultFrom: true,
      namedFrom: true,
      namespaceFrom: true,
    },
  },
];

/**
 * Rules that every package must keep. Package configs may add rules but must not turn these off.
 * @type {import('eslint').Linter.RulesRecord}
 */
export const securityRules = {
  'no-eval': 'error',
  'no-implied-eval': 'error',
  'no-new-func': 'error',
  'no-script-url': 'error',
  'no-restricted-properties': ['error', restrictedProperties.mathRandom],
};

/** @type {import('eslint').Linter.Config[]} */
export const base = [
  {
    name: 'vrata/ignores',
    ignores: ['**/node_modules/**', '**/dist/**', '**/.next/**', '**/coverage/**', '**/.turbo/**'],
  },
  { name: 'vrata/js-recommended', ...js.configs.recommended },
  {
    name: 'vrata/language',
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module' },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
  },
  ...[...tseslint.configs.strictTypeChecked, ...tseslint.configs.stylisticTypeChecked].map(
    (config) => ({ ...config, files: TS_FILES }),
  ),
  {
    name: 'vrata/typescript',
    files: TS_FILES,
    languageOptions: { parserOptions: { projectService: true } },
    rules: {
      '@typescript-eslint/no-implied-eval': 'error',
      // Make the strictest rules explicit so a preset change can never silently drop them.
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  {
    name: 'vrata/security',
    rules: {
      ...securityRules,
      'no-restricted-syntax': ['error', restrictedSyntax.enum],
      'no-restricted-exports': noDefaultExports,
    },
  },
  {
    // In TypeScript files @typescript-eslint/no-implied-eval (type-aware) replaces the core rule.
    name: 'vrata/security-typescript',
    files: TS_FILES,
    rules: { 'no-implied-eval': 'off' },
  },
  {
    // ESLint, Prettier, Vitest and other tool configs must default-export.
    name: 'vrata/tool-configs',
    files: TOOL_CONFIG_FILES,
    rules: { 'no-restricted-exports': 'off' },
  },
];
