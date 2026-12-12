// SPDX-License-Identifier: Apache-2.0
import { base } from '@vrata/eslint-config/base';
import { node } from '@vrata/eslint-config/node';

// The only package allowed to open outbound connections (AGENTS.md rule 9, SEC-NET-01).
export default [
  { ignores: ['dist/**', 'coverage/**'] },
  ...base,
  ...node({ allowOutboundHttp: true }),
];
