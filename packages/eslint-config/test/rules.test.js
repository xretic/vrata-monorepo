// SPDX-License-Identifier: Apache-2.0
// Proves that the shared configs report the code they exist to stop. If one of these tests
// fails after a config change, a security or convention rule was lost: restore it rather than
// changing the test (AGENTS.md rule 10).

import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { base, securityRules } from '../src/base.js';
import { next } from '../src/next.js';
import { node } from '../src/node.js';
import { react } from '../src/react.js';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');

/**
 * @param {import('eslint').Linter.Config[]} config
 * @param {string} code
 * @param {string} file path relative to the fixtures directory
 */
async function lint(config, code, file) {
  const eslint = new ESLint({ cwd: fixtures, overrideConfigFile: true, overrideConfig: config });
  const [result] = await eslint.lintText(code, { filePath: path.join(fixtures, file) });
  assert.ok(result, 'ESLint returned no result');
  const fatal = result.messages.filter((message) => message.fatal === true);
  assert.deepEqual(fatal, [], 'the test code must parse');
  return result.messages;
}

/** Asserts that `rule` reports the code as an error (severity 2, not a warning). */
async function assertError(config, code, file, rule) {
  const messages = await lint(config, code, file);
  const hit = messages.find((message) => message.ruleId === rule);
  assert.ok(hit, `expected ${rule} on: ${code}\ngot: ${messages.map((m) => m.ruleId).join(', ')}`);
  assert.equal(hit.severity, 2, `${rule} must be an error, not a warning`);
}

async function assertNotReported(config, code, file, rule) {
  const messages = await lint(config, code, file);
  assert.ok(
    !messages.some((message) => message.ruleId === rule),
    `did not expect ${rule} on: ${code}`,
  );
}

const nodeConfig = [...base, ...node()];

describe('base: security rules', () => {
  test('Math.random() is an error', async () => {
    await assertError(base, 'export const n = Math.random();', 'x.js', 'no-restricted-properties');
  });

  test("Math['random']() is an error", async () => {
    await assertError(
      base,
      "export const n = Math['random']();",
      'x.js',
      'no-restricted-properties',
    );
  });

  test('eval is an error', async () => {
    await assertError(base, "eval('1');", 'x.js', 'no-eval');
  });

  test('new Function is an error', async () => {
    await assertError(
      base,
      "export const f = new Function('a', 'return a');",
      'x.js',
      'no-new-func',
    );
  });

  test('setTimeout with a string is an error', async () => {
    await assertError(nodeConfig, "setTimeout('run()', 1);", 'x.js', 'no-implied-eval');
  });

  test('script URLs (javascript:…) are an error', async () => {
    await assertError(base, "export const u = 'javascript:alert(1)';", 'x.js', 'no-script-url');
  });

  test('every security rule is an error in the computed config for JS and TS files', async () => {
    const eslint = new ESLint({
      cwd: fixtures,
      overrideConfigFile: true,
      overrideConfig: nodeConfig,
    });
    for (const file of ['x.js', 'sample.ts']) {
      /** @type {import('eslint').Linter.Config} */
      const computed = await eslint.calculateConfigForFile(path.join(fixtures, file));
      for (const rule of Object.keys(securityRules)) {
        // In TypeScript files the type-aware rule replaces the core one.
        const name =
          file.endsWith('.ts') && rule === 'no-implied-eval'
            ? '@typescript-eslint/no-implied-eval'
            : rule;
        const entry = computed.rules?.[name];
        const severity = Array.isArray(entry) ? entry[0] : entry;
        assert.ok(severity === 2 || severity === 'error', `${name} must be an error in ${file}`);
      }
    }
  });
});

describe('base: conventions', () => {
  test('default export is an error in ordinary files', async () => {
    await assertError(base, 'export default 1;', 'x.js', 'no-restricted-exports');
  });

  test('export { x as default } is an error too', async () => {
    await assertError(
      base,
      'const x = 1; export { x as default };',
      'x.js',
      'no-restricted-exports',
    );
  });

  test('tool configs may default-export', async () => {
    await assertNotReported(
      base,
      'export default [];',
      'eslint.config.js',
      'no-restricted-exports',
    );
    await assertNotReported(
      base,
      'export default {};',
      'vitest.config.mjs',
      'no-restricted-exports',
    );
  });
});

describe('base: TypeScript (type-aware)', () => {
  test('any is an error', async () => {
    await assertError(
      base,
      'export const x: any = 1;',
      'sample.ts',
      '@typescript-eslint/no-explicit-any',
    );
  });

  test('enum is an error', async () => {
    await assertError(base, 'export enum E { A }', 'sample.ts', 'no-restricted-syntax');
  });

  test('non-null assertion is an error', async () => {
    await assertError(
      base,
      'declare const v: string | undefined;\nexport const n = v!.length;',
      'sample.ts',
      '@typescript-eslint/no-non-null-assertion',
    );
  });

  test('floating promise is an error (proves type information is available)', async () => {
    await assertError(
      base,
      'async function run(): Promise<void> {}\nrun();\nexport {};',
      'sample.ts',
      '@typescript-eslint/no-floating-promises',
    );
  });

  test('setTimeout with a string is an error in TypeScript', async () => {
    await assertError(
      base,
      "setTimeout('run()', 1);\nexport {};",
      'sample.ts',
      '@typescript-eslint/no-implied-eval',
    );
  });
});

describe('node: environment only through @vrata/config', () => {
  test('process.env is an error', async () => {
    await assertError(
      nodeConfig,
      'export const v = process.env.X;',
      'x.js',
      'no-restricted-properties',
    );
  });

  test('destructuring env from process is an error', async () => {
    await assertError(
      nodeConfig,
      'export const { env } = process;',
      'x.js',
      'no-restricted-properties',
    );
  });

  test("import { env } from 'node:process' is an error", async () => {
    await assertError(
      nodeConfig,
      "import { env } from 'node:process';\nexport const v = env.X;",
      'x.js',
      'no-restricted-imports',
    );
  });

  test('globalThis.process.env is an error', async () => {
    await assertError(
      nodeConfig,
      'export const v = globalThis.process.env.X;',
      'x.js',
      'no-restricted-syntax',
    );
  });

  test("default import of 'node:process' is an error (proc.env would escape the ban)", async () => {
    await assertError(
      nodeConfig,
      "import proc from 'node:process';\nexport const v = proc.env.X;",
      'x.js',
      'no-restricted-imports',
    );
  });

  test("namespace import of 'process' is an error", async () => {
    await assertError(
      nodeConfig,
      "import * as p from 'process';\nexport const v = p.env.X;",
      'x.js',
      'no-restricted-imports',
    );
  });

  test("require('process').env is an error", async () => {
    await assertError(
      nodeConfig,
      "module.exports = require('process').env.X;",
      'x.cjs',
      'no-restricted-syntax',
    );
  });

  test("process.getBuiltinModule('node:process').env is an error", async () => {
    await assertError(
      nodeConfig,
      "export const v = process.getBuiltinModule('node:process').env.X;",
      'x.js',
      'no-restricted-syntax',
    );
  });

  test('allowProcessEnv permits process.env but keeps Math.random banned', async () => {
    const config = [...base, ...node({ allowProcessEnv: true })];
    await assertNotReported(
      config,
      'export const v = process.env.X;',
      'x.js',
      'no-restricted-properties',
    );
    await assertError(
      config,
      'export const n = Math.random();',
      'x.js',
      'no-restricted-properties',
    );
  });
});

describe('node: cryptography only through @vrata/crypto', () => {
  test("import from 'node:crypto' is an error", async () => {
    await assertError(
      nodeConfig,
      "import { randomBytes } from 'node:crypto';\nexport const b = randomBytes(1);",
      'x.js',
      'no-restricted-imports',
    );
  });

  test("import from 'crypto' is an error", async () => {
    await assertError(
      nodeConfig,
      "import { createHash } from 'crypto';\nexport const h = createHash;",
      'x.js',
      'no-restricted-imports',
    );
  });

  test("dynamic import('node:crypto') is an error", async () => {
    await assertError(
      nodeConfig,
      "export const c = await import('node:crypto');",
      'x.js',
      'no-restricted-syntax',
    );
  });

  test("require('crypto') is an error in CommonJS", async () => {
    await assertError(
      nodeConfig,
      "const c = require('crypto');\nmodule.exports = c;",
      'x.cjs',
      'no-restricted-syntax',
    );
  });

  test('node:crypto named in backticks is an error', async () => {
    await assertError(
      nodeConfig,
      'export const c = await import(`node:crypto`);',
      'x.js',
      'no-restricted-syntax',
    );
    await assertError(
      nodeConfig,
      'module.exports = require(`crypto`);',
      'x.cjs',
      'no-restricted-syntax',
    );
  });

  test('the Web Crypto global is an error (crypto.randomUUID)', async () => {
    await assertError(
      nodeConfig,
      'export const id = crypto.randomUUID();',
      'x.js',
      'no-restricted-globals',
    );
  });

  test('globalThis.crypto is an error', async () => {
    await assertError(
      nodeConfig,
      'export const s = globalThis.crypto.subtle;',
      'x.js',
      'no-restricted-syntax',
    );
  });

  test("process.getBuiltinModule('node:crypto') is an error", async () => {
    await assertError(
      nodeConfig,
      "export const c = process.getBuiltinModule('node:crypto');",
      'x.js',
      'no-restricted-syntax',
    );
  });

  test("a createRequire() result loading 'node:crypto' is an error", async () => {
    await assertError(
      nodeConfig,
      "import { createRequire } from 'node:module';\nconst load = createRequire(import.meta.url);\nexport const c = load('node:crypto');",
      'x.js',
      'no-restricted-syntax',
    );
  });

  test('allowNodeCrypto permits the Web Crypto global too', async () => {
    await assertNotReported(
      [...base, ...node({ allowNodeCrypto: true })],
      'export const id = crypto.randomUUID();',
      'x.js',
      'no-restricted-globals',
    );
  });

  test('allowNodeCrypto permits node:crypto but keeps process.env banned', async () => {
    const config = [...base, ...node({ allowNodeCrypto: true })];
    await assertNotReported(
      config,
      "import { randomBytes } from 'node:crypto';\nexport const b = randomBytes(1);",
      'x.js',
      'no-restricted-imports',
    );
    await assertError(
      config,
      'export const v = process.env.X;',
      'x.js',
      'no-restricted-properties',
    );
  });
});

describe('node: outbound HTTP only through @vrata/egress (SEC-NET-01)', () => {
  const reported = [
    ['the global fetch', 'export const r = await fetch(input);', 'x.js', 'no-restricted-globals'],
    [
      'globalThis.fetch',
      'export const r = await globalThis.fetch(input);',
      'x.js',
      'no-restricted-properties',
    ],
    [
      "globalThis['fetch']",
      "export const r = await globalThis['fetch'](input);",
      'x.js',
      'no-restricted-properties',
    ],
    [
      'destructuring fetch from globalThis',
      'export const { fetch: f } = globalThis;',
      'x.js',
      'no-restricted-properties',
    ],
    [
      "export { request } from 'node:http'",
      "export { request } from 'node:http';",
      'x.js',
      '@typescript-eslint/no-restricted-imports',
    ],
    [
      "export * from 'node:https'",
      "export * from 'node:https';",
      'x.js',
      '@typescript-eslint/no-restricted-imports',
    ],
    [
      "a createRequire() result loading 'http'",
      "import { createRequire } from 'node:module';\nconst load = createRequire(import.meta.url);\nexport const h = load('http');",
      'x.js',
      'no-restricted-syntax',
    ],
    [
      "module.require('https')",
      "module.exports = module.require('https');",
      'x.cjs',
      'no-restricted-syntax',
    ],
    [
      'the global WebSocket',
      "export const w = new WebSocket('wss://x.example');",
      'x.js',
      'no-restricted-globals',
    ],
    [
      "import { request } from 'node:http'",
      "import { request } from 'node:http';\nexport const r = request;",
      'x.js',
      '@typescript-eslint/no-restricted-imports',
    ],
    [
      "import { get } from 'https'",
      "import { get } from 'https';\nexport const g = get;",
      'x.js',
      '@typescript-eslint/no-restricted-imports',
    ],
    [
      "a default import of 'node:https'",
      "import https from 'node:https';\nexport const r = https.request;",
      'x.js',
      '@typescript-eslint/no-restricted-imports',
    ],
    [
      "a namespace import of 'node:http'",
      "import * as http from 'node:http';\nexport const r = http.request;",
      'x.js',
      '@typescript-eslint/no-restricted-imports',
    ],
    [
      "import { Agent } from 'node:http'",
      "import { Agent } from 'node:http';\nexport const a = new Agent();",
      'x.js',
      '@typescript-eslint/no-restricted-imports',
    ],
    [
      "import { connect } from 'node:http2'",
      "import { connect } from 'node:http2';\nexport const c = connect;",
      'x.js',
      '@typescript-eslint/no-restricted-imports',
    ],
    [
      "import { connect } from 'node:net'",
      "import { connect } from 'node:net';\nexport const c = connect;",
      'x.js',
      '@typescript-eslint/no-restricted-imports',
    ],
    [
      "import { createConnection } from 'net'",
      "import { createConnection } from 'net';\nexport const c = createConnection;",
      'x.js',
      '@typescript-eslint/no-restricted-imports',
    ],
    [
      "import { connect } from 'node:tls'",
      "import { connect } from 'node:tls';\nexport const c = connect;",
      'x.js',
      '@typescript-eslint/no-restricted-imports',
    ],
    [
      "import { fetch } from 'undici'",
      "import { fetch } from 'undici';\nexport const f = fetch;",
      'x.js',
      '@typescript-eslint/no-restricted-imports',
    ],
    [
      "dynamic import('node:https')",
      "export const h = await import('node:https');",
      'x.js',
      'no-restricted-syntax',
    ],
    [
      "require('http')",
      "const h = require('http');\nmodule.exports = h;",
      'x.cjs',
      'no-restricted-syntax',
    ],
    [
      "process.getBuiltinModule('node:net')",
      "export const n = process.getBuiltinModule('node:net');",
      'x.js',
      'no-restricted-syntax',
    ],
    [
      "import { WebSocket } from 'node:http'",
      "import { WebSocket } from 'node:http';\nexport const w = WebSocket;",
      'x.js',
      '@typescript-eslint/no-restricted-imports',
    ],
    [
      "import http = require('node:http')",
      "import http = require('node:http');\nexport const r = http.request;",
      'sample.ts',
      '@typescript-eslint/no-restricted-imports',
    ],
    [
      'a value import next to a type import',
      "import { type IncomingMessage, request } from 'node:http';\nexport const r: (m: IncomingMessage) => unknown = request as never;",
      'sample.ts',
      '@typescript-eslint/no-restricted-imports',
    ],
    [
      "createRequire(…)('node:https') without a variable",
      "import { createRequire } from 'node:module';\nexport const h = createRequire(import.meta.url)('node:https');",
      'x.js',
      'no-restricted-syntax',
    ],
    [
      'import() with a template literal',
      'export const h = await import(`node:https`);',
      'x.js',
      'no-restricted-syntax',
    ],
    [
      'require() with a template literal',
      'module.exports = require(`http`);',
      'x.cjs',
      'no-restricted-syntax',
    ],
    [
      'fetch in src/test/, which is compiled into dist',
      'export const r = await fetch(input);',
      'src/test/x.js',
      'no-restricted-globals',
    ],
    [
      'fetch in x.test.helper.js, which is compiled into dist',
      'export const r = await fetch(input);',
      'src/x.test.helper.js',
      'no-restricted-globals',
    ],
  ];

  for (const [name, code, file, rule] of reported) {
    test(`SEC-NET-01: ${name} is an error`, async () => {
      await assertError(nodeConfig, code, file, rule);
    });
  }

  test('types, server functions and address helpers stay allowed', async () => {
    for (const [code, file] of [
      ["import { isIP } from 'node:net';\nexport const v = isIP('::1');", 'x.js'],
      ["import { createServer } from 'node:http';\nexport const s = createServer();", 'x.js'],
      ["import type { Socket } from 'node:net';\nexport type S = Socket;", 'sample.ts'],
      [
        "import { type ClientRequest } from 'node:http';\nexport type R = ClientRequest;",
        'sample.ts',
      ],
      ["import type * as http from 'node:http';\nexport type A = http.Agent;", 'sample.ts'],
      ["import type { Dispatcher } from 'undici';\nexport type D = Dispatcher;", 'sample.ts'],
    ]) {
      await assertNotReported(nodeConfig, code, file, '@typescript-eslint/no-restricted-imports');
      await assertNotReported(nodeConfig, code, file, 'no-restricted-imports');
    }
  });

  test('protocol names as ordinary strings are not module loads', async () => {
    for (const code of [
      "export const s = z.literal('https');",
      "export const p = ports.get('http');",
      "export const t = label('tls', 1);",
    ]) {
      await assertNotReported(nodeConfig, code, 'x.js', 'no-restricted-syntax');
    }
  });

  test('tests may call local servers, but keep every other ban', async () => {
    await assertNotReported(
      nodeConfig,
      'export const r = await fetch(input);',
      'x.test.js',
      'no-restricted-globals',
    );
    await assertNotReported(
      nodeConfig,
      "import { request } from 'node:http';\nexport const r = request;",
      'test/x.js',
      '@typescript-eslint/no-restricted-imports',
    );
    await assertError(
      nodeConfig,
      "import { randomBytes } from 'node:crypto';\nexport const b = randomBytes(1);",
      'x.test.js',
      'no-restricted-imports',
    );
    await assertError(
      nodeConfig,
      'export const v = process.env.X;',
      'x.test.js',
      'no-restricted-properties',
    );
  });

  test('allowOutboundHttp permits node:https but keeps node:crypto banned', async () => {
    const config = [...base, ...node({ allowOutboundHttp: true })];
    await assertNotReported(
      config,
      "import { request } from 'node:https';\nexport const r = request;",
      'x.js',
      '@typescript-eslint/no-restricted-imports',
    );
    await assertError(
      config,
      "import { randomBytes } from 'node:crypto';\nexport const b = randomBytes(1);",
      'x.js',
      'no-restricted-imports',
    );
  });
});

describe('react', () => {
  const config = [...base, ...react];

  test('dangerouslySetInnerHTML is an error', async () => {
    await assertError(
      config,
      'export function A({ html }: { html: string }) {\n  return <div dangerouslySetInnerHTML={{ __html: html }} />;\n}',
      'component.tsx',
      '@eslint-react/dom-no-dangerously-set-innerhtml',
    );
  });

  test('target="_blank" without rel is an error', async () => {
    await assertError(
      config,
      'export function A() {\n  return <a href="https://example.test" target="_blank">x</a>;\n}',
      'component.tsx',
      '@eslint-react/dom-no-unsafe-target-blank',
    );
  });

  test('conditional hook call is an error', async () => {
    await assertError(
      config,
      "import { useState } from 'react';\nexport function A({ on }: { on: boolean }) {\n  if (on) {\n    useState(0);\n  }\n  return null;\n}",
      'component.tsx',
      'react-hooks/rules-of-hooks',
    );
  });
});

describe('next', () => {
  const config = [...base, ...react, ...next];

  test('App Router page may default-export', async () => {
    await assertNotReported(
      config,
      'export default function Page() {\n  return null;\n}',
      'app/page.tsx',
      'no-restricted-exports',
    );
  });

  test('global-not-found may default-export', async () => {
    await assertNotReported(
      config,
      'export default function GlobalNotFound() {\n  return null;\n}',
      'app/global-not-found.tsx',
      'no-restricted-exports',
    );
  });

  test('ordinary module may not default-export', async () => {
    await assertError(config, 'export default 1;', 'lib/util.ts', 'no-restricted-exports');
  });

  test('page exception keeps node restrictions (process.env stays banned in pages)', async () => {
    await assertError(
      [...config, ...node()],
      'export default function Page() {\n  return process.env.X ?? null;\n}',
      'app/page.tsx',
      'no-restricted-properties',
    );
  });

  test('Next.js rules are active', async () => {
    const messages = await lint(
      config,
      'export function A() {\n  return <img src="/a.png" alt="" />;\n}',
      'component.tsx',
    );
    assert.ok(messages.some((message) => message.ruleId === '@next/next/no-img-element'));
  });
});
