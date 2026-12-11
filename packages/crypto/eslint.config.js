// SPDX-License-Identifier: Apache-2.0
import { base } from '@vrata/eslint-config/base';
import { node } from '@vrata/eslint-config/node';

// The only package allowed to use node:crypto (AGENTS.md rule 2).
export default [
  { ignores: ['dist/**', 'coverage/**'] },
  ...base,
  ...node({ allowNodeCrypto: true }),
];
