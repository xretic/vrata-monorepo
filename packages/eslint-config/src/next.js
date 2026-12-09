// SPDX-License-Identifier: Apache-2.0
// ESLint flat config for Next.js apps (login, console, demo-rp). Add it after `base` and `react`.

import nextPlugin from '@next/eslint-plugin-next';

/**
 * App Router files that Next.js requires to default-export a component or handler.
 * https://nextjs.org/docs/app/api-reference/file-conventions
 */
export const NEXT_DEFAULT_EXPORT_FILES = [
  '**/app/**/{page,layout,template,loading,error,global-error,not-found,global-not-found,default,forbidden,unauthorized}.{js,jsx,ts,tsx}',
  '**/app/**/{opengraph-image,twitter-image,icon,apple-icon,sitemap,robots,manifest}.{js,jsx,ts,tsx}',
  '**/next.config.{js,mjs,ts}',
];

/** @type {import('eslint').Linter.Config[]} */
export const next = [
  {
    ...nextPlugin.configs['core-web-vitals'],
    name: 'vrata/next',
    files: ['**/*.{js,jsx,ts,tsx}'],
  },
  {
    name: 'vrata/next-default-exports',
    files: NEXT_DEFAULT_EXPORT_FILES,
    rules: { 'no-restricted-exports': 'off' },
  },
];
