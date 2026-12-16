// SPDX-License-Identifier: Apache-2.0
import { parseKeyring, randomToken } from '@vrata/crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findAdminRoles } from '../src/repositories/admins.js';
import { ensureSigningKeys, loadPublicSigningKeys } from '../src/repositories/signing-keys.js';
import { createTestDatabase, type TestDatabase } from './pglite.js';

let t: TestDatabase;
let system: string;
let acme: string;
const admin = <T>(work: () => Promise<T>) => t.as('vrata_admin', work);

async function user(realmId: string, email: string, roleNames: string[] = []): Promise<string> {
  const id = await t.scalar<string>(
    `insert into vrata.users (realm_id, email) values ($1, $2) returning id as value`,
    [realmId, email],
  );
  for (const name of roleNames) {
    const roleId = await t.scalar<string>(
      `insert into vrata.roles (realm_id, name) values ($1, $2)
       on conflict (realm_id, name) do update set name = excluded.name returning id as value`,
      [realmId, name],
    );
    await t.pg.query(
      `insert into vrata.user_roles (realm_id, user_id, role_id) values ($1, $2, $3)`,
      [realmId, id, roleId],
    );
  }
  return id;
}

beforeAll(async () => {
  t = await createTestDatabase();
  system = await t.scalar<string>(
    `insert into vrata.realms (slug, display_name) values ('system', 'S') returning id as value`,
  );
  acme = await t.scalar<string>(
    `insert into vrata.realms (slug, display_name) values ('acme', 'A') returning id as value`,
  );
}, 60_000);

afterAll(async () => {
  await t.close();
});

describe('findAdminRoles', () => {
  it('returns the fixed roles of an active system realm user, in a stable order', async () => {
    const id = await user(system, 'owner@example.test', ['viewer', 'owner', 'support']);
    expect(await admin(() => findAdminRoles(t.db, id))).toEqual(['owner', 'viewer']);
  });

  it('returns nothing for other realms, disabled users, unknown and malformed ids', async () => {
    const other = await user(acme, 'admin@example.test', ['admin']);
    expect(await admin(() => findAdminRoles(t.db, other))).toEqual([]);
    const disabled = await user(system, 'off@example.test', ['admin']);
    await t.pg.query(`update vrata.users set status = 'disabled' where id = $1`, [disabled]);
    expect(await admin(() => findAdminRoles(t.db, disabled))).toEqual([]);
    expect(await admin(() => findAdminRoles(t.db, '00000000-0000-7000-8000-000000000000'))).toEqual(
      [],
    );
    expect(await admin(() => findAdminRoles(t.db, "x' or '1'='1"))).toEqual([]);
  });
});

describe('loadPublicSigningKeys', () => {
  it('gives admin-api the public keys of a realm only, without private members', async () => {
    const keyring = parseKeyring(
      `${Buffer.from(randomToken(32), 'base64url').toString('base64')}\n`,
    );
    await t.as('vrata_idp', () =>
      ensureSigningKeys(t.db, keyring, system, { algorithms: ['ES256'] }),
    );
    const keys = await admin(() => loadPublicSigningKeys(t.db, 'system'));
    expect(keys.length).toBeGreaterThanOrEqual(1);
    for (const key of keys) {
      expect(key).toMatchObject({ kty: 'EC', alg: 'ES256' });
      expect(key).not.toHaveProperty('d');
    }
    expect(await admin(() => loadPublicSigningKeys(t.db, 'acme'))).toEqual([]);
    expect(await admin(() => loadPublicSigningKeys(t.db, 'nobody'))).toEqual([]);
  });
});
