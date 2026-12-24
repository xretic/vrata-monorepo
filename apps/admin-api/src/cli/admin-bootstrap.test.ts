// SPDX-License-Identifier: Apache-2.0
import type { BootstrapResult } from '@vrata/db';
import { describe, expect, it } from 'vitest';
import { parseBootstrapArgs, runAdminBootstrap } from './admin-bootstrap.js';

const TOKEN = `${'x'.repeat(42)}A`;

async function run(result: BootstrapResult) {
  const out: string[] = [];
  const err: string[] = [];
  const asked: string[] = [];
  const code = await runAdminBootstrap('root@example.test', {
    bootstrap: (email) => {
      asked.push(email);
      return Promise.resolve(result);
    },
    systemRealmUrl: 'https://auth.example.test/realms/system',
    out: (line) => out.push(line),
    err: (line) => err.push(line),
  });
  return { code, out, err, asked };
}

describe('vrata admin bootstrap', () => {
  it.each([
    [['--email', 'root@example.test'], 'root@example.test'],
    [['--email=root@example.test'], 'root@example.test'],
    [['--email', ' root@example.test '], 'root@example.test'],
    [['--email'], undefined],
    [['--email', 'not-an-address'], undefined],
    [['--email', 'a@example.test', '--force'], undefined],
    [['--email=a@example.test', 'extra'], undefined],
    [['--mail', 'a@example.test'], undefined],
    [[], undefined],
  ])('parses %j as %s', (args, expected) => {
    expect(parseBootstrapArgs(args)).toBe(expected);
  });

  it('SEC-AUTH-11: prints the one-time link (token in the fragment) and exits 0', async () => {
    const { code, out, err, asked } = await run({
      ok: true,
      userId: 'u',
      token: TOKEN,
      reissued: false,
    });
    expect(code).toBe(0);
    expect(asked).toEqual(['root@example.test']);
    expect(err).toEqual([]);
    expect(out[0]).toBe('Owner account created for root@example.test.');
    expect(out.at(-1)).toBe(
      `https://auth.example.test/realms/system/account/reset-password#token=${TOKEN}`,
    );
    expect(out.join('\n')).toContain('24 hours');
  });

  it('says when an unfinished bootstrap got a new link', async () => {
    const { out } = await run({ ok: true, userId: 'u', token: TOKEN, reissued: true });
    expect(out[0]).toContain('previous one no longer works');
  });

  it.each([
    ['owner_exists', 'an owner already exists'],
    ['email_in_use', 'existing system realm account'],
  ] as const)('SEC-AUTH-11: refuses with exit 1 when %s', async (reason, text) => {
    const { code, out, err } = await run({ ok: false, reason });
    expect(code).toBe(1);
    expect(out).toEqual([]);
    expect(err.join('')).toContain(text);
  });
});
