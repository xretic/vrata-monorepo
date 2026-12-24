// SPDX-License-Identifier: Apache-2.0
import { randomToken } from '@vrata/crypto';
import { describe, expect, it } from 'vitest';
import type { AdminRecovery } from '../src/repositories/admin-recovery.js';
import { runRecovery } from '../src/recover-admin-report.js';

async function run(args: readonly string[], result: AdminRecovery = { ok: false }) {
  const asked: string[] = [];
  const out: string[] = [];
  const err: string[] = [];
  const code = await runRecovery(args, {
    recover: (email) => {
      asked.push(email);
      return Promise.resolve(result);
    },
    systemRealmUrl: 'https://auth.example.test/realms/system',
    out: (line) => out.push(line),
    err: (line) => err.push(line),
  });
  return { code, asked, out, err };
}

describe('runRecovery', () => {
  it('prints the link as the last line', async () => {
    const token = randomToken();
    const { code, asked, out } = await run(['--email', 'root@acme.com'], { ok: true, token });
    expect([code, asked]).toEqual([0, ['root@acme.com']]);
    expect(out.at(-1)).toBe(
      `https://auth.example.test/realms/system/account/reset-password#token=${token}`,
    );
  });

  it('refuses without a link', async () => {
    const { code, out, err } = await run(['--email=nobody@acme.com']);
    expect([code, out]).toEqual([1, []]);
    expect(err.join(' ')).toContain('vrata admin bootstrap');
  });

  it.each([[[]], [['root@acme.com']], [['--email', 'root']], [['--email', 'a@acme.com', '--now']]])(
    'does nothing for %j',
    async (args) => {
      const { code, asked } = await run(args);
      expect([code, asked]).toEqual([2, []]);
    },
  );
});
