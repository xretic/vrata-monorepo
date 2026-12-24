// SPDX-License-Identifier: Apache-2.0
import type * as crypto from '@vrata/crypto';
import { hashPassword, randomToken } from '@vrata/crypto';
import { beforeAll, describe, expect, it, vi } from 'vitest';

const rehashNeeded = vi.hoisted(() => ({ value: false }));
// Only needsRehash is replaced; hashing and verification stay real.
vi.mock('@vrata/crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof crypto>();
  return { ...actual, needsRehash: (phc: string) => rehashNeeded.value || actual.needsRehash(phc) };
});
import { createPasswordAuthenticator, type StoredLogin } from './password.js';

const password = `${randomToken()}-pw`;
let hash: string;

beforeAll(async () => {
  hash = await hashPassword(password);
});

async function authenticator(
  login: StoredLogin | undefined,
  /** What is stored once argon2 is done; a password change may have won. */
  current: string | undefined = login?.hash,
) {
  const rehash = vi.fn(() => Promise.resolve());
  const findLogin = vi.fn(() => Promise.resolve(login));
  const currentHash = vi.fn(() => Promise.resolve(current));
  const auth = await createPasswordAuthenticator({ findLogin, currentHash, rehash });
  return { auth, rehash, findLogin };
}

describe('createPasswordAuthenticator', () => {
  it('accepts the right password of an active user, looking up the trimmed e-mail', async () => {
    const { auth, rehash, findLogin } = await authenticator({
      userId: 'u1',
      hash,
      active: true,
      readAt: 1_700_000_000,
    });
    expect(await auth.authenticate('r1', ' ada@example.test ', password)).toEqual({
      ok: true,
      userId: 'u1',
      signedInAt: 1_700_000_000,
    });
    expect(findLogin).toHaveBeenCalledWith('r1', 'ada@example.test');
    expect(rehash).not.toHaveBeenCalled();
  });

  it('accepts the NFKC form of the password', async () => {
    const stored = await hashPassword('ｐａｓｓｗｏｒｄ-long-enough-1'.normalize('NFKC'));
    const { auth } = await authenticator({
      userId: 'u1',
      hash: stored,
      active: true,
      readAt: 1_700_000_000,
    });
    expect(
      await auth.authenticate('r1', 'a@example.test', 'ｐａｓｓｗｏｒｄ-long-enough-1'),
    ).toMatchObject({ ok: true });
  });

  it('SEC-AUTH-03: unknown account, wrong password and disabled user all fail after argon2 work', async () => {
    const unknown = await authenticator(undefined);
    expect(await unknown.auth.authenticate('r1', 'x@example.test', password)).toEqual({
      ok: false,
      reason: 'unknown_account',
    });
    const wrong = await authenticator({ userId: 'u1', hash, active: true, readAt: 1_700_000_000 });
    expect(await wrong.auth.authenticate('r1', 'a@example.test', 'wrong-password-123')).toEqual({
      ok: false,
      reason: 'wrong_password',
      userId: 'u1',
    });
    const disabled = await authenticator({
      userId: 'u2',
      hash,
      active: false,
      readAt: 1_700_000_000,
    });
    expect(await disabled.auth.authenticate('r1', 'a@example.test', password)).toEqual({
      ok: false,
      reason: 'disabled',
      userId: 'u2',
    });
  });

  it('SEC-AUTH-03: an unknown account takes as long as a wrong password (within tolerance)', async () => {
    const unknown = await authenticator(undefined);
    const known = await authenticator({ userId: 'u1', hash, active: true, readAt: 1_700_000_000 });
    const time = async (run: () => Promise<unknown>) => {
      const started = performance.now();
      await run();
      return performance.now() - started;
    };
    const samples = { unknown: [] as number[], known: [] as number[] };
    for (let i = 0; i < 4; i += 1) {
      samples.unknown.push(
        await time(() => unknown.auth.authenticate('r1', 'x@example.test', 'wrong-password-123')),
      );
      samples.known.push(
        await time(() => known.auth.authenticate('r1', 'a@example.test', 'wrong-password-123')),
      );
    }
    const median = (values: number[]) =>
      [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
    const ratio = median(samples.unknown) / median(samples.known);
    // Both run one argon2id verification; without the dummy hash the unknown case is ~1000× faster.
    expect(ratio).toBeGreaterThan(0.5);
    expect(ratio).toBeLessThan(2);
  }, 60_000);

  it('SEC-AUTH-05: refuses passwords over 128 characters before hashing', async () => {
    const { auth, findLogin } = await authenticator({
      userId: 'u1',
      hash,
      active: true,
      readAt: 1_700_000_000,
    });
    expect(await auth.authenticate('r1', 'a@example.test', 'x'.repeat(129))).toEqual({
      ok: false,
      reason: 'too_long',
    });
    expect(findLogin).not.toHaveBeenCalled();
  });

  it('SEC-AUTH-07: a password that was reset while argon2 ran does not sign in', async () => {
    const login = { userId: 'u1', hash, active: true, readAt: 1_700_000_000 };
    const reset = await authenticator(login, await hashPassword(`${password}-new`));
    expect(await reset.auth.authenticate('r1', 'a@example.test', password)).toEqual({
      ok: false,
      reason: 'wrong_password',
      userId: 'u1',
    });
    expect(reset.rehash).not.toHaveBeenCalled();
    // Another login replaced an outdated hash of the same password: still right.
    const rehashed = await authenticator(login, await hashPassword(password));
    expect(await rehashed.auth.authenticate('r1', 'a@example.test', password)).toMatchObject({
      ok: true,
    });
  });

  it('SEC-AUTH-01: rehashes an outdated hash after a successful login, never after a failure', async () => {
    rehashNeeded.value = true;
    try {
      const { auth, rehash } = await authenticator({
        userId: 'u1',
        hash,
        active: true,
        readAt: 1_700_000_000,
      });
      expect(await auth.authenticate('r1', 'a@example.test', 'wrong-password-123')).toMatchObject({
        ok: false,
      });
      expect(rehash).not.toHaveBeenCalled();
      expect(await auth.authenticate('r1', 'a@example.test', password)).toMatchObject({ ok: true });
      expect(rehash).toHaveBeenCalledWith('r1', 'u1', hash, expect.stringMatching(/^\$argon2id\$/));
    } finally {
      rehashNeeded.value = false;
    }
  });
});
