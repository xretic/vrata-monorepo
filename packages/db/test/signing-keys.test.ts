// SPDX-License-Identifier: Apache-2.0
// B1.8 acceptance: a token signed before rotation still verifies afterwards; a retired key is
// removed from JWKS after the grace period. The idp generates and loads keys, the worker
// rotates them without reading private material.

import { parseKeyring, randomToken, type Keyring } from '@vrata/crypto';
import { DEFAULT_ROTATION_POLICY } from '@vrata/domain';
import { SignJWT, createLocalJWKSet, decodeProtectedHeader, importJWK, jwtVerify } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ensureSigningKeys,
  loadSigningKeys,
  rotateAllSigningKeys,
  rotateSigningKeys,
} from '../src/repositories/signing-keys.js';
import { createTestDatabase, type TestDatabase } from './pglite.js';

let t: TestDatabase;
let keyring: Keyring;
let realmCounter = 0;

function newKeyring(): Keyring {
  return parseKeyring(`${Buffer.from(randomToken(32), 'base64url').toString('base64')}\n`);
}

async function newRealm(): Promise<string> {
  realmCounter += 1;
  return t.scalar<string>(
    `insert into vrata.realms (slug, display_name) values ($1, 'Keys') returning id as value`,
    [`keys-${String(realmCounter).padStart(3, '0')}`],
  );
}

const ensure = (realmId: string, now: Date, algorithms: ('RS256' | 'ES256')[] = ['ES256']) =>
  t.as('vrata_idp', () => ensureSigningKeys(t.db, keyring, realmId, { now, algorithms }));
const load = (realmId: string) => t.as('vrata_idp', () => loadSigningKeys(t.db, keyring, realmId));
const rotate = (realmId: string, now: Date) =>
  t.as('vrata_worker', () => rotateSigningKeys(t.db, realmId, now));

async function sign(realmId: string): Promise<string> {
  const { privateJwks } = await load(realmId);
  const [active] = privateJwks;
  if (active === undefined) throw new Error('no key');
  return new SignJWT({ sub: 'user-1' })
    .setProtectedHeader({ alg: active['alg'] ?? '', kid: active['kid'] ?? '' })
    .setIssuedAt()
    .sign(await importJWK({ ...active }));
}

async function verifies(realmId: string, jwt: string): Promise<boolean> {
  const { publicJwks } = await load(realmId);
  try {
    await jwtVerify(jwt, createLocalJWKSet({ keys: publicJwks.map((jwk) => ({ ...jwk })) }));
    return true;
  } catch {
    return false;
  }
}

beforeAll(async () => {
  t = await createTestDatabase();
  keyring = newKeyring();
}, 60_000);

afterAll(async () => {
  await t.close();
});

describe('SEC-PROT-08: signing keys', () => {
  it('bootstraps RS256 and ES256 keys (active + next), encrypted, and loads them active first', async () => {
    const realm = await newRealm();
    const now = new Date();
    expect(await ensure(realm, now, ['RS256', 'ES256'])).toHaveLength(4);
    const { privateJwks, publicJwks } = await load(realm);
    expect(
      privateJwks
        .map((jwk) => jwk['alg'])
        .slice(0, 2)
        .sort(),
    ).toEqual(['ES256', 'RS256']);
    expect(publicJwks).toHaveLength(4);
    for (const jwk of publicJwks) {
      expect(['RS256', 'ES256']).toContain(jwk['alg']);
      expect(jwk).not.toHaveProperty('d');
    }
    const states = await t.pg.query<{ state: string }>(
      `select state from vrata.signing_keys where realm_id = $1 order by state`,
      [realm],
    );
    expect(states.rows.map((row) => row.state)).toEqual(['active', 'active', 'next', 'next']);
    // Stored encrypted: no private member in clear text anywhere in the row.
    const leaked = await t.scalar<number>(
      `select count(*)::int as value from vrata.signing_keys
        where realm_id = $1 and position('"d"' in encode(private_jwk_enc, 'escape')) > 0`,
      [realm],
    );
    expect(leaked).toBe(0);
  }, 30_000);

  it('is idempotent: a second ensure adds nothing', async () => {
    const realm = await newRealm();
    await ensure(realm, new Date());
    expect(await ensure(realm, new Date())).toEqual([]);
  });

  it('a token signed before rotation still verifies; after the grace period its key is gone', async () => {
    const realm = await newRealm();
    const start = new Date();
    await ensure(realm, start);
    const before = await sign(realm);
    expect(await verifies(realm, before)).toBe(true);

    // 90 days later the next key (published since `start`) takes over; the old key is retired.
    const rotation = new Date(start.getTime() + DEFAULT_ROTATION_POLICY.rotateAfterMs);
    expect((await rotate(realm, rotation)).map((step) => step.action)).toEqual([
      'retire',
      'promote',
    ]);
    await ensure(realm, rotation);
    const after = await sign(realm);
    expect(await verifies(realm, before)).toBe(true);
    expect(await verifies(realm, after)).toBe(true);
    expect(decodeProtectedHeader(after).kid).not.toBe(decodeProtectedHeader(before).kid);

    // Still published just before the grace period ends, removed after it.
    expect(
      await rotate(
        realm,
        new Date(rotation.getTime() + DEFAULT_ROTATION_POLICY.retiredGraceMs - 1),
      ),
    ).toEqual([]);
    expect(
      (
        await rotate(realm, new Date(rotation.getTime() + DEFAULT_ROTATION_POLICY.retiredGraceMs))
      ).map((step) => step.action),
    ).toEqual(['remove']);
    expect(await verifies(realm, before)).toBe(false);
    expect(await verifies(realm, after)).toBe(true);
  });

  it('rotates every realm', async () => {
    const realm = await newRealm();
    await t.pg.query(
      `insert into vrata.signing_keys (kid, realm_id, alg, private_jwk_enc, public_jwk, state)
       values ('orphan-next', $1, 'ES256', '\\x00', '{}', 'next')`,
      [realm],
    );
    const results = await t.as('vrata_worker', () => rotateAllSigningKeys(t.db, new Date()));
    expect(results.find((result) => result.realmId === realm)?.actions).toEqual([
      { action: 'promote', kid: 'orphan-next', reason: 'no_active_key' },
    ]);
  });

  it('rotates the other realms when one fails, and still reports the failure', async () => {
    const [broken, healthy] = [await newRealm(), await newRealm()];
    for (const [kid, realm] of [
      ['broken-next', broken],
      ['healthy-next', healthy],
    ]) {
      await t.pg.query(
        `insert into vrata.signing_keys (kid, realm_id, alg, private_jwk_enc, public_jwk, state)
         values ($1, $2, 'ES256', '\\x00', '{}', 'next')`,
        [kid, realm],
      );
    }
    await t.pg.exec(`
      create function public.refuse() returns trigger language plpgsql as
        $$ begin raise exception 'refused'; end $$;
      create trigger refuse before update on vrata.signing_keys
        for each row when (old.kid = 'broken-next') execute function public.refuse()`);
    try {
      await expect(
        t.as('vrata_worker', () => rotateAllSigningKeys(t.db, new Date())),
      ).rejects.toThrow('key rotation failed for 1 realm(s)');
    } finally {
      await t.pg.exec(
        'drop trigger refuse on vrata.signing_keys; drop function public.refuse() cascade',
      );
    }
    const state = (kid: string) =>
      t.scalar<string>('select state as value from vrata.signing_keys where kid = $1', [kid]);
    expect(await state('healthy-next')).toBe('active');
    expect(await state('broken-next')).toBe('next');
  });

  it('refuses to load a key encrypted for another row or with another KEK', async () => {
    const realm = await newRealm();
    await ensure(realm, new Date());
    await t.pg.query(
      `update vrata.signing_keys set private_jwk_enc = (
         select private_jwk_enc from vrata.signing_keys where realm_id = $1 and state = 'next')
       where realm_id = $1 and state = 'active'`,
      [realm],
    );
    await expect(load(realm)).rejects.toThrow('decryption failed');
    const other = await newRealm();
    await ensure(other, new Date());
    const saved = keyring;
    keyring = newKeyring();
    try {
      await expect(load(other)).rejects.toThrow('decryption failed');
    } finally {
      keyring = saved;
    }
  });

  it('the worker cannot read private keys; the idp cannot change states', async () => {
    const denied = async (role: 'vrata_worker' | 'vrata_idp', statement: string) =>
      t.as(role, async () => {
        try {
          await t.pg.exec(statement);
          return false;
        } catch (error: unknown) {
          return error instanceof Error && error.message.startsWith('permission denied');
        }
      });
    expect(await denied('vrata_worker', 'select private_jwk_enc from signing_keys')).toBe(true);
    expect(await denied('vrata_idp', `update signing_keys set state = 'retired'`)).toBe(true);
    expect(await denied('vrata_idp', 'delete from signing_keys')).toBe(true);
  });
});
