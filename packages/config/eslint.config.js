// SPDX-License-Identifier: Apache-2.0
import { base } from '@vrata/eslint-config/base';
import { node } from '@vrata/eslint-config/node';

export default [
  { ignores: ['dist/**', 'coverage/**'] },
  ...base,
  // The one package that reads the environment (packages/config/AGENTS.md).
  ...node({ allowProcessEnv: true }),
];
