// SPDX-License-Identifier: Apache-2.0
// ESLint flat config for code that runs on Node.js (services, packages, scripts).
//
// Three architecture rules are enforced here as lint errors:
// - Only @vrata/config reads the environment (docs/security/secrets.md, packages/config/AGENTS.md).
// - Only @vrata/crypto uses node:crypto (docs/security/cryptography.md, AGENTS.md rule 2).
// - Only @vrata/egress opens outbound connections (SEC-NET-01, AGENTS.md rule 9). Test files
//   may, because they call the local servers they start.
// Those three packages opt out with the options below; nothing else should.

import globals from 'globals';
import { restrictedProperties, restrictedSyntax } from './base.js';

const CRYPTO_MESSAGE = 'Use @vrata/crypto (only packages/crypto may use node:crypto).';
const ENV_MESSAGE =
  'Read configuration through @vrata/config (only packages/config may read process.env).';
const PROCESS_IMPORT_MESSAGE =
  'Use the global `process`; importing the module object would let code read process.env unseen. Configuration comes from @vrata/config.';
const OUTBOUND_MESSAGE =
  'Use the @vrata/egress client (only packages/egress opens outbound connections, SEC-NET-01).';
const CRYPTO_MODULE = '/^(node:)?crypto$/';
const PROCESS_MODULE = '/^(node:)?process$/';
const OUTBOUND_MODULE = '/^((node:)?(http|https|http2|net|tls)|undici)$/';
const OUTBOUND_GLOBALS = ['fetch', 'WebSocket', 'EventSource'];

/**
 * Names that open a connection, per module. Everything else stays importable: types, server
 * functions, `isIP`. A default import would reach them all; a namespace import is reported by
 * no-restricted-imports as soon as any name of the module is restricted.
 */
const OUTBOUND_IMPORTS = {
  http: ['request', 'get', 'Agent', 'globalAgent', 'ClientRequest', 'setGlobalProxyFromEnv'],
  https: ['request', 'get', 'Agent', 'globalAgent'],
  http2: ['connect'],
  net: ['connect', 'createConnection', 'Socket', 'Stream'],
  tls: ['connect', 'TLSSocket'],
};

const TEST_FILES = ['**/*.test.*', '**/test/**', '**/test-support/**'];

/**
 * @typedef {{
 *   properties: object[],
 *   paths: Array<{ name: string, message: string, importNames?: string[] }>,
 *   syntax: Array<{ selector: string, message: string }>,
 *   globals: Array<{ name: string, message: string }>,
 * }} Bans
 */

/**
 * @param {{ allowProcessEnv?: boolean, allowNodeCrypto?: boolean, allowOutboundHttp?: boolean }} [options]
 *   `allowProcessEnv`: only for packages/config. `allowNodeCrypto`: only for packages/crypto.
 *   `allowOutboundHttp`: only for packages/egress.
 * @returns {import('eslint').Linter.Config[]}
 */
export function node({
  allowProcessEnv = false,
  allowNodeCrypto = false,
  allowOutboundHttp = false,
} = {}) {
  /** @type {Bans} */
  const bans = {
    properties: [restrictedProperties.mathRandom],
    paths: [],
    syntax: [],
    globals: [],
  };
  if (!allowProcessEnv) add(bans, environmentBans());
  if (!allowNodeCrypto) add(bans, cryptoBans());

  /** @type {import('eslint').Linter.Config[]} */
  const configs = [
    { name: 'vrata/node', languageOptions: { globals: globals.node }, rules: rules(bans) },
  ];
  if (!allowOutboundHttp) {
    /** @type {Bans} */
    const withOutbound = {
      properties: [...bans.properties],
      paths: [...bans.paths],
      syntax: [...bans.syntax],
      globals: [...bans.globals],
    };
    add(withOutbound, outboundBans());
    configs.push(
      { name: 'vrata/node-outbound', rules: rules(withOutbound) },
      // The same bans without the outbound ones: a test must not lose the others.
      { name: 'vrata/node-outbound-tests', files: TEST_FILES, rules: rules(bans) },
    );
  }
  configs.push({
    name: 'vrata/node-commonjs',
    files: ['**/*.cjs'],
    languageOptions: { sourceType: 'commonjs' },
  });
  return configs;
}

/**
 * @param {Bans} bans
 * @returns {import('eslint').Linter.RulesRecord}
 */
function rules(bans) {
  return {
    'no-restricted-properties': ['error', ...bans.properties],
    // Always set, so a later block replaces an earlier one even when a list is empty.
    'no-restricted-imports': ['error', { paths: bans.paths }],
    'no-restricted-syntax': ['error', restrictedSyntax.enum, ...bans.syntax],
    'no-restricted-globals': ['error', ...bans.globals],
  };
}

/**
 * @param {Bans} target
 * @param {Bans} more
 */
function add(target, more) {
  target.properties.push(...more.properties);
  target.paths.push(...more.paths);
  target.syntax.push(...more.syntax);
  target.globals.push(...more.globals);
}

/** @returns {Bans} */
function environmentBans() {
  return {
    properties: [{ object: 'process', property: 'env', message: ENV_MESSAGE }],
    paths: ['process', 'node:process'].flatMap((name) => [
      { name, importNames: ['env'], message: ENV_MESSAGE },
      // `import proc from 'node:process'; proc.env` would escape no-restricted-properties.
      { name, importNames: ['default'], message: PROCESS_IMPORT_MESSAGE },
    ]),
    syntax: [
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
    ],
    globals: [],
  };
}

/** @returns {Bans} */
function cryptoBans() {
  return {
    properties: [],
    paths: ['crypto', 'node:crypto'].map((name) => ({ name, message: CRYPTO_MESSAGE })),
    syntax: [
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
    ],
    // The Web Crypto global (crypto.randomUUID(), crypto.subtle, crypto.getRandomValues()).
    globals: [{ name: 'crypto', message: CRYPTO_MESSAGE }],
  };
}

/** @returns {Bans} */
function outboundBans() {
  return {
    // globalThis.fetch, globalThis['fetch'], const { fetch } = globalThis
    properties: ['globalThis', 'global'].flatMap((object) =>
      OUTBOUND_GLOBALS.map((property) => ({ object, property, message: OUTBOUND_MESSAGE })),
    ),
    paths: [
      ...Object.entries(OUTBOUND_IMPORTS).flatMap(([module, names]) =>
        [module, `node:${module}`].map((name) => ({
          name,
          importNames: ['default', ...names],
          message: OUTBOUND_MESSAGE,
        })),
      ),
      { name: 'undici', message: OUTBOUND_MESSAGE },
    ],
    syntax: [
      { selector: `ImportExpression[source.value=${OUTBOUND_MODULE}]`, message: OUTBOUND_MESSAGE },
      // Unlike 'crypto', the bare names ('http', 'tls') are ordinary strings too, so only calls
      // that can load a module count: require() or a createRequire() result (a plain function
      // with one argument), module.require() and process.getBuiltinModule().
      {
        selector: `CallExpression[callee.type='Identifier'][arguments.length=1][arguments.0.value=${OUTBOUND_MODULE}]`,
        message: OUTBOUND_MESSAGE,
      },
      {
        selector: `CallExpression[callee.property.name=/^(require|getBuiltinModule)$/][arguments.0.value=${OUTBOUND_MODULE}]`,
        message: OUTBOUND_MESSAGE,
      },
    ],
    globals: OUTBOUND_GLOBALS.map((name) => ({ name, message: OUTBOUND_MESSAGE })),
  };
}
