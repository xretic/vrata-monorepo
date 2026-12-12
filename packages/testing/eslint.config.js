// SPDX-License-Identifier: Apache-2.0
import { base } from '@vrata/eslint-config/base';
import { node } from '@vrata/eslint-config/node';

// Reads CI and VRATA_TEST_DOCKER (src/docker.ts). Test-only code, never part of a service.
export default [
  { ignores: ['dist/**', 'coverage/**'] },
  ...base,
  ...node({ allowProcessEnv: true }),
];
