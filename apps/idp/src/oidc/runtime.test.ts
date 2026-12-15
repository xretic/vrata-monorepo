// SPDX-License-Identifier: Apache-2.0
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Secret } from '@vrata/config';
import { randomToken } from '@vrata/crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { createLogger } from '@vrata/logger';
import { Writable } from 'node:stream';
import { createOidcRuntime, tokenReuseAudit, type OidcRuntimeConfig } from './runtime.js';

const logger = createLogger({
  service: 'idp-test',
  level: 'fatal',
  destination: new Writable({
    write: (_c, _e, done) => {
      done();
    },
  }),
});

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
    const runtime = createOidcRuntime(config(), logger);
    expect(runtime.publicAuthUrl).toBe('https://auth.example.test');
    await expect(runtime.registry.get('acme')).rejects.toThrow();
    // A malformed slug never reaches the database.
    expect(await runtime.registry.get('../x')).toBeUndefined();
    await runtime.close();
  });

  it('refuses to start without a readable key-encryption key', () => {
    expect(() =>
      createOidcRuntime({ ...config(), kekFile: join(dir, 'missing') }, logger),
    ).toThrow();
  });
});

describe('tokenReuseAudit', () => {
  it('SEC-PROT-05: records the client as actor and the account as target, no token values', () => {
    expect(
      tokenReuseAudit('realm-1', {
        grantType: 'refresh_token',
        clientId: 'web',
        accountId: 'user-1',
      }),
    ).toEqual({
      realmId: 'realm-1',
      actorType: 'client',
      actorId: 'web',
      action: 'token.reuse_detected',
      targetType: 'user',
      targetId: 'user-1',
      outcome: 'failure',
      details: { grant_type: 'refresh_token', grant_revoked: true },
    });
    expect(
      tokenReuseAudit('realm-1', {
        grantType: 'authorization_code',
        clientId: undefined,
        accountId: undefined,
      }),
    ).toEqual({
      realmId: 'realm-1',
      actorType: 'client',
      action: 'token.reuse_detected',
      outcome: 'failure',
      details: { grant_type: 'authorization_code', grant_revoked: true },
    });
  });
});
