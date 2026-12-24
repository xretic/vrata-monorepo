// SPDX-License-Identifier: Apache-2.0
import { base } from '@vrata/eslint-config/base';
import { node } from '@vrata/eslint-config/node';

// The one package allowed to use node:crypto (docs/security/cryptography.md).
export default [
  { ignores: ['dist/**', 'coverage/**', 'reports/**', '.stryker-tmp/**'] },
  ...base,
  ...node({ allowNodeCrypto: true }),
];
