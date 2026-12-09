// SPDX-License-Identifier: Apache-2.0
import { base } from '@vrata/eslint-config/base';
import { node } from '@vrata/eslint-config/node';

export default [
  { ignores: ['dist/**', 'coverage/**'] },
  ...base,
  ...node(),
  {
    files: ['**/*.ts'],
    rules: {
      // NestJS modules are classes that exist to carry `@Module(...)` (and a static forRoot);
      // that is the framework's design, not a namespace-class. Undecorated empty or
      // static-only classes are still errors.
      '@typescript-eslint/no-extraneous-class': ['error', { allowWithDecorator: true }],
    },
  },
];
