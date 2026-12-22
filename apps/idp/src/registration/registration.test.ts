// SPDX-License-Identifier: Apache-2.0
import { realmSettings } from '@vrata/contracts/realm-settings';
import { verifyPassword } from '@vrata/crypto';
import { createBlocklist, blocklistKey } from '@vrata/domain';
import { describe, expect, it, vi } from 'vitest';
import { createRegistration } from './registration.js';

const open = realmSettings.parse({ registration: { enabled: true } });
const strong = 'correct horse battery staple';

function setup() {
  const register = vi.fn<(input: { passwordHash: string }) => Promise<void>>(() =>
    Promise.resolve(),
  );
  const registration = createRegistration({
    blocklist: createBlocklist([blocklistKey('password-password-1')]),
    register,
  });
  return { registration, register };
}

describe('createRegistration', () => {
  it('hashes the NFKC form of an acceptable password and registers', async () => {
    const { registration, register } = setup();
    expect(
      await registration.register({
        realmId: 'r1',
        settings: open,
        email: 'a@example.test',
        password: strong,
        ip: '203.0.113.1',
      }),
    ).toEqual({ ok: true });
    const input = register.mock.calls[0]?.[0];
    expect(input).toMatchObject({ realmId: 'r1', email: 'a@example.test', ip: '203.0.113.1' });
    expect(await verifyPassword(input?.passwordHash ?? '', strong)).toBe(true);
  });

  it('refuses when the realm does not allow registration (the default)', async () => {
    const { registration, register } = setup();
    const closed = realmSettings.parse({});
    expect(
      await registration.register({
        realmId: 'r1',
        settings: closed,
        email: 'a@example.test',
        password: strong,
      }),
    ).toEqual({
      ok: false,
      reason: 'disabled',
    });
    expect(register).not.toHaveBeenCalled();
  });

  it.each([
    ['short', 'too_short'],
    ['x'.repeat(129), 'too_long'],
    ['password-password-1', 'blocklisted'],
  ])('SEC-AUTH-02: refuses %s as %s', async (password, detail) => {
    const { registration, register } = setup();
    expect(
      await registration.register({
        realmId: 'r1',
        settings: open,
        email: 'a@example.test',
        password,
      }),
    ).toEqual({
      ok: false,
      reason: 'weak_password',
      detail,
    });
    expect(register).not.toHaveBeenCalled();
  });

  it('lets an MFA realm use a shorter minimum, and refuses a broken policy', async () => {
    const { registration } = setup();
    const mfa = realmSettings.parse({
      registration: { enabled: true },
      mfa: { required: true },
      password: { minLength: 10 },
    });
    expect(
      await registration.register({
        realmId: 'r1',
        settings: mfa,
        email: 'a@example.test',
        password: 'ten-chars!',
      }),
    ).toEqual({
      ok: true,
    });
    const broken = realmSettings.parse({
      registration: { enabled: true },
      password: { minLength: 10 },
    });
    expect(
      await registration.register({
        realmId: 'r1',
        settings: broken,
        email: 'a@example.test',
        password: strong,
      }),
    ).toEqual({
      ok: false,
      reason: 'misconfigured',
    });
  });
});
