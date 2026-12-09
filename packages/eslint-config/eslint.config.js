// SPDX-License-Identifier: Apache-2.0
// Lints this package with its own shared configs.

import { base } from './src/base.js';
import { node } from './src/node.js';

export default [
  // Placeholder files the rule tests lint other text against; not real code.
  { ignores: ['test/fixtures/**'] },
  ...base,
  ...node(),
];
