// SPDX-License-Identifier: Apache-2.0
// Root ESLint flat config: lints repository-level scripts, configs and Claude Code hooks.
// Packages and apps have their own eslint.config.js built from the shared configs in
// @vrata/eslint-config (see packages/eslint-config/README.md); turbo runs those.

import { base } from '@vrata/eslint-config/base';
import { node } from '@vrata/eslint-config/node';

export default [
  {
    ignores: ['apps/**', 'packages/**', 'e2e/**', 'ee/**'],
  },
  ...base,
  // Repository tooling (dev setup, license check, hooks) legitimately reads the environment
  // and generates development secrets with node:crypto. It never runs in a service.
  ...node({ allowProcessEnv: true, allowNodeCrypto: true }),
];
