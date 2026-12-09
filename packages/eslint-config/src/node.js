// SPDX-License-Identifier: Apache-2.0
// ESLint flat config for code that runs on Node.js (services, packages, scripts).
//
// Two architecture rules are enforced here as lint errors:
// - Only @vrata/config reads the environment (docs/security/secrets.md, packages/config/AGENTS.md).
// - Only @vrata/crypto uses node:crypto (docs/security/cryptography.md, AGENTS.md rule 2).
// Those two packages opt out with the options below; nothing else should.

import globals from 'globals';
import { restrictedProperties, restrictedSyntax } from './base.js';

const CRYPTO_MESSAGE = 'Use @vrata/crypto (only packages/crypto may use node:crypto).';
const ENV_MESSAGE =
  'Read configuration through @vrata/config (only packages/config may read process.env).';
const CRYPTO_MODULE = '/^(node:)?crypto$/';

/**
 * @param {{ allowProcessEnv?: boolean, allowNodeCrypto?: boolean }} [options]
 *   `allowProcessEnv`: only for packages/config. `allowNodeCrypto`: only for packages/crypto.
 * @returns {import('eslint').Linter.Config[]}
 */
export function node({ allowProcessEnv = false, allowNodeCrypto = false } = {}) {
  const properties = [restrictedProperties.mathRandom];
  /** @type {Array<{ name: string, message: string, importNames?: string[] }>} */
  const importPaths = [];
  /** @type {Array<{ selector: string, message: string }>} */
  const syntax = [];

  if (!allowProcessEnv) {
    properties.push({ object: 'process', property: 'env', message: ENV_MESSAGE });
    importPaths.push(
      { name: 'process', importNames: ['env'], message: ENV_MESSAGE },
      { name: 'node:process', importNames: ['env'], message: ENV_MESSAGE },
    );
    syntax.push({
      // globalThis.process.env, global.process.env
      selector:
        "MemberExpression[property.name='env'][object.type='MemberExpression'][object.property.name='process']",
      message: ENV_MESSAGE,
    });
  }

  if (!allowNodeCrypto) {
    importPaths.push(
      { name: 'crypto', message: CRYPTO_MESSAGE },
      { name: 'node:crypto', message: CRYPTO_MESSAGE },
    );
    syntax.push(
      // import('node:crypto') and require('node:crypto'), which no-restricted-imports does not see
      { selector: `ImportExpression[source.value=${CRYPTO_MODULE}]`, message: CRYPTO_MESSAGE },
      {
        selector: `CallExpression[callee.name='require'][arguments.0.value=${CRYPTO_MODULE}]`,
        message: CRYPTO_MESSAGE,
      },
    );
  }

  return [
    {
      name: 'vrata/node',
      languageOptions: { globals: globals.node },
      rules: {
        'no-restricted-properties': ['error', ...properties],
        ...(importPaths.length > 0 && {
          'no-restricted-imports': ['error', { paths: importPaths }],
        }),
        'no-restricted-syntax': ['error', restrictedSyntax.enum, ...syntax],
      },
    },
    {
      name: 'vrata/node-commonjs',
      files: ['**/*.cjs'],
      languageOptions: { sourceType: 'commonjs' },
    },
  ];
}
