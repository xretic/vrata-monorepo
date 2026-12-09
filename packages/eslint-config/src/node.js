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
const PROCESS_IMPORT_MESSAGE =
  'Use the global `process`; importing the module object would let code read process.env unseen. Configuration comes from @vrata/config.';
const CRYPTO_MODULE = '/^(node:)?crypto$/';
const PROCESS_MODULE = '/^(node:)?process$/';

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
  /** @type {Array<{ name: string, message: string }>} */
  const restrictedGlobals = [];

  if (!allowProcessEnv) {
    properties.push({ object: 'process', property: 'env', message: ENV_MESSAGE });
    for (const name of ['process', 'node:process']) {
      importPaths.push(
        { name, importNames: ['env'], message: ENV_MESSAGE },
        // `import proc from 'node:process'; proc.env` would escape no-restricted-properties.
        { name, importNames: ['default'], message: PROCESS_IMPORT_MESSAGE },
      );
    }
    syntax.push(
      {
        // globalThis.process.env, global.process.env
        selector:
          "MemberExpression[property.name='env'][object.type='MemberExpression'][object.property.name='process']",
        message: ENV_MESSAGE,
      },
      {
        // require('process').env, process.getBuiltinModule('node:process').env
        selector: `MemberExpression[property.name='env'][object.type='CallExpression'][object.arguments.0.value=${PROCESS_MODULE}]`,
        message: ENV_MESSAGE,
      },
    );
  }

  if (!allowNodeCrypto) {
    importPaths.push(
      { name: 'crypto', message: CRYPTO_MESSAGE },
      { name: 'node:crypto', message: CRYPTO_MESSAGE },
    );
    // The Web Crypto global (crypto.randomUUID(), crypto.subtle, crypto.getRandomValues()).
    restrictedGlobals.push({ name: 'crypto', message: CRYPTO_MESSAGE });
    syntax.push(
      // import('node:crypto'), which no-restricted-imports does not see
      { selector: `ImportExpression[source.value=${CRYPTO_MODULE}]`, message: CRYPTO_MESSAGE },
      {
        // Any call that loads the module by name: require('crypto'), a createRequire() result,
        // module.require(), process.getBuiltinModule('node:crypto').
        selector: `CallExpression[arguments.0.value=${CRYPTO_MODULE}]`,
        message: CRYPTO_MESSAGE,
      },
      {
        // globalThis.crypto, global.crypto
        selector: "MemberExpression[object.name=/^(globalThis|global)$/][property.name='crypto']",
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
        ...(restrictedGlobals.length > 0 && {
          'no-restricted-globals': ['error', ...restrictedGlobals],
        }),
      },
    },
    {
      name: 'vrata/node-commonjs',
      files: ['**/*.cjs'],
      languageOptions: { sourceType: 'commonjs' },
    },
  ];
}
