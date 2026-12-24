// SPDX-License-Identifier: Apache-2.0
import { base } from '@vrata/eslint-config/base';
import { node } from '@vrata/eslint-config/node';

export default [
  { ignores: ['dist/**', 'coverage/**'] },
  ...base,
  ...node(),
  {
    files: ['**/*.ts'],
    // NestJS modules are decorated classes that are empty or hold only `static forRoot()`.
    // Undecorated empty classes stay an error.
    rules: { '@typescript-eslint/no-extraneous-class': ['error', { allowWithDecorator: true }] },
  },
];
