// SPDX-License-Identifier: Apache-2.0
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Secret } from '@vrata/config';
import { randomToken } from '@vrata/crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { createOidcRuntime, type OidcRuntimeConfig } from './runtime.js';

const dir = mkdtempSync(join(tmpdir(), 'vrata-idp-runtime-'));

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

function config(): OidcRuntimeConfig {
  const kekFile = join(dir, 'kek');
  // A key generated for this test only, never a real one.
  writeFileSync(kekFile, `${Buffer.from(randomToken(32), 'base64url').toString('base64')}\n`);
  return {
    publicAuthUrl: 'https://auth.example.test',
    kekFile,
    cookieKeys: [new Secret(randomToken())],
    // Port 1 on loopback: nothing listens, so the first query fails fast.
    database: {
      host: '127.0.0.1',
      port: 1,
      name: 'vrata',
      user: 'vrata_idp',
      password: new Secret(randomToken()),
    },
  };
}

describe('createOidcRuntime', () => {
  it('wires the registry to the database and closes the pool', async () => {
    const runtime = createOidcRuntime(config());
    expect(runtime.publicAuthUrl).toBe('https://auth.example.test');
    await expect(runtime.registry.get('acme')).rejects.toThrow();
    // A malformed slug never reaches the database.
    expect(await runtime.registry.get('../x')).toBeUndefined();
    await runtime.close();
  });

  it('refuses to start without a readable key-encryption key', () => {
    expect(() => createOidcRuntime({ ...config(), kekFile: join(dir, 'missing') })).toThrow();
  });
});
