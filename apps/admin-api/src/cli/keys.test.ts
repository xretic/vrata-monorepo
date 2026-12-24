// SPDX-License-Identifier: Apache-2.0
import type { RevocationResult } from '@vrata/db';
import { describe, expect, it } from 'vitest';
import { parseKeysArgs, runKeys, type KeysCommand } from './keys.js';

const words = (line: string) => parseKeysArgs(line.split(' '));

describe('parseKeysArgs', () => {
  it('knows the three forms', () => {
    expect(words('list --realm acme')).toEqual({ action: 'list', realm: 'acme' });
    expect(words('revoke --realm acme --all')).toEqual({
      action: 'revoke',
      realm: 'acme',
      selection: 'all',
    });
    expect(words('revoke --kid=abc --realm=acme')).toEqual({
      action: 'revoke',
      realm: 'acme',
      selection: { kid: 'abc' },
    });
  });

  it.each([
    'revoke --realm acme',
    'revoke --realm acme --all --kid abc',
    'revoke --realm acme --kid=',
    'revoke --all',
    'list',
    'list --realm acme --all',
    'list --realm Not/A/Slug',
    'revoke --realm acme --al',
    'revoke acme --all',
    'rotate --realm acme',
  ])('refuses "%s", so nothing is revoked by accident', (line) => {
    expect(words(line)).toBeUndefined();
  });
});

async function run(
  command: KeysCommand,
  result: RevocationResult = { ok: true, revoked: ['old'], activated: ['new'] },
) {
  const lines: string[] = [];
  const at = new Date('2026-12-23T10:00:00Z');
  const code = await runKeys(command, {
    list: (realm) =>
      Promise.resolve(
        realm === 'acme'
          ? [
              {
                kid: 'old',
                alg: 'ES256' as const,
                state: 'active' as const,
                createdAt: new Date(0),
                activatedAt: at,
                retiredAt: null,
              },
            ]
          : realm === 'empty'
            ? []
            : undefined,
      ),
    revoke: () => Promise.resolve(result),
    publicAuthUrl: 'https://auth.example.test',
    out: (line) => lines.push(line),
    err: (line) => lines.push(`err ${line}`),
  });
  return { code, text: lines.join('\n') };
}

describe('runKeys', () => {
  it('lists IDs, states and dates', async () => {
    const { code, text } = await run({ action: 'list', realm: 'acme' });
    expect([code, text]).toEqual([0, 'old  ES256  active   since 2026-12-23T10:00:00.000Z']);
    expect((await run({ action: 'list', realm: 'empty' })).text).toContain('no keys yet');
    expect((await run({ action: 'list', realm: 'nowhere' })).code).toBe(1);
  });

  it('says what changed, how long it takes and where to check', async () => {
    const { code, text } = await run({ action: 'revoke', realm: 'acme', selection: 'all' });
    expect(code).toBe(0);
    expect(text).toContain('revoked    old');
    expect(text).toContain('signs now  new');
    expect(text).toContain('within a minute');
    expect(text).toContain('https://auth.example.test/realms/acme/protocol/openid-connect/certs');
  });

  it.each([
    ['unknown_realm', 'there is no realm acme'],
    ['unknown_key', 'has no such key'],
  ] as const)('fails for %s', async (reason, message) => {
    const command = { action: 'revoke', realm: 'acme', selection: { kid: 'x' } } as const;
    const { code, text } = await run(command, { ok: false, reason });
    expect(code).toBe(1);
    expect(text).toContain(message);
  });
});
