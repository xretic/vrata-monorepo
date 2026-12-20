// SPDX-License-Identifier: Apache-2.0
/** @type {import('@commitlint/types').UserConfig} */
export default {
  extends: ['@commitlint/config-conventional'],
  rules: {
    'scope-enum': [
      2,
      'always',
      [
        'idp',
        'admin-api',
        'worker',
        'login',
        'console',
        'demo-rp',
        'crypto',
        'egress',
        'db',
        'domain',
        'contracts',
        'config',
        'logger',
        'ui',
        'testing',
        'server-kit',
        'next-kit',
        'e2e',
        'infra',
        'ci',
        'deps',
        'docs',
        'security',
        'repo',
      ],
    ],
    'subject-case': [0],
    'body-max-line-length': [1, 'always', 100],
    // DCO (CONTRIBUTING.md#licensing-of-contributions): commit with `git commit -s`.
    // CI checks the same on every pull-request commit.
    'signed-off-by': [2, 'always', 'Signed-off-by:'],
  },
};
