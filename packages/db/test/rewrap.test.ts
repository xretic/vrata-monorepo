// SPDX-License-Identifier: Apache-2.0
// Rotation of the KEK: after the job a keyring with only the new key reads everything, and one with
// only the old key reads nothing.

import { createKeyring, kekId, randomToken, type KeyEncryptionKey } from '@vrata/crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { findClient, insertClient } from '../src/repositories/clients.js';
import { createOidcPayloadStore } from '../src/repositories/oidc-payloads.js';
import { kekUse, rewrapSecrets, STORED_SECRETS } from '../src/repositories/rewrap.js';
import { ensureSigningKeys, loadSigningKeys } from '../src/repositories/signing-keys.js';
import { startTotpEnrollment } from '../src/repositories/totp.js';
import { createTestDatabase, type TestDatabase } from './pglite.js';

function newKek(): KeyEncryptionKey {
  const key = new Uint8Array(Buffer.from(randomToken(32), 'base64url'));
  return { id: kekId(key), key };
}
const [oldKek, newKeK] = [newKek(), newKek()];
const before = createKeyring([oldKek]);
const during = createKeyring([newKeK, oldKek]);
const afterwards = createKeyring([newKeK]);

const SESSIONS = 7;
let t: TestDatabase;
let realmId = '';
let clientId = '';
let realms = 0;

const rewrap = (batchSize?: number) =>
  t.as('vrata_owner', () =>
    rewrapSecrets(t.db, during, batchSize === undefined ? {} : { batchSize }),
  );
const use = () => t.as('vrata_owner', () => kekUse(t.db));
const sessions = (keyring: typeof before) =>
  createOidcPayloadStore(t.db, keyring, realmId, 'Session');
const totals = async () =>
  Object.fromEntries((await rewrap()).map((row) => [row.secret, [row.rewrapped, row.unreadable]]));

beforeAll(async () => {
  t = await createTestDatabase();
}, 60_000);
afterAll(async () => {
  await t.close();
});

beforeEach(async () => {
  await t.pg.exec(
    'delete from vrata.oidc_payloads; delete from vrata.oidc_clients; delete from vrata.signing_keys; delete from vrata.totp_credentials',
  );
  realms += 1;
  realmId = await t.scalar<string>(
    `insert into vrata.realms (slug, display_name) values ($1, 'Rewrap') returning id as value`,
    [`rewrap-${String(realms)}`],
  );
  const userId = await t.scalar<string>(
    `insert into vrata.users (realm_id, email) values ($1, 'ada@example.test') returning id as value`,
    [realmId],
  );
  clientId = `shop-${String(realms)}`;
  await t.as('vrata_admin', () =>
    insertClient(t.db, before, {
      realmId,
      clientId,
      metadata: { client_name: 'Shop' },
      secret: 'the client secret',
    }),
  );
  await t.as('vrata_idp', async () => {
    await ensureSigningKeys(t.db, before, realmId, { algorithms: ['ES256'] });
    const secret = new Uint8Array(20).fill(7);
    await startTotpEnrollment(t.db, before, realmId, userId, secret, Date.now() / 1000 + 5);
    for (let session = 0; session < SESSIONS; session += 1) {
      await sessions(before).upsert(`s-${String(session)}`, { n: session }, 3_600);
    }
  });
});

describe('rewrapSecrets', () => {
  it('SEC-DATA-01: knows every encrypted column of the schema', async () => {
    const columns = await t.pg.query<{ name: string }>(
      `select table_name || '.' || column_name as name from information_schema.columns
        where table_schema = 'vrata' and column_name like '%\\_enc' order by 1`,
    );
    expect(STORED_SECRETS.map((stored) => stored.name).sort()).toEqual(
      columns.rows.map((row) => row.name),
    );
  });

  it.each([1, 3, 500])('moves everything to the new KEK, in batches of %i', async (batchSize) => {
    const counts = await rewrap(batchSize);
    expect(Object.fromEntries(counts.map((row) => [row.secret, row.rewrapped]))).toEqual({
      'oidc_clients.secret_enc': 1,
      'signing_keys.private_jwk_enc': 2,
      'totp_credentials.secret_enc': 1,
      'oidc_payloads.payload_enc': SESSIONS,
    });
    expect((await use()).every((row) => row.kekId === afterwards.currentKekId)).toBe(true);

    await t.as('vrata_idp', async () => {
      const client = await findClient(t.db, afterwards, realmId, clientId);
      expect(client?.client_secret).toBe('the client secret');
      expect((await loadSigningKeys(t.db, afterwards, realmId)).privateJwks).toHaveLength(2);
      expect(await sessions(afterwards).find('s-3')).toEqual({ n: 3 });
      await expect(loadSigningKeys(t.db, before, realmId)).rejects.toThrow('decryption failed');
      expect(await sessions(before).find('s-3')).toBeUndefined();
    });
  });

  it('can run again and then finds nothing to do', async () => {
    await rewrap();
    expect(Object.values(await totals())).toEqual([
      [0, 0],
      [0, 0],
      [0, 0],
      [0, 0],
    ]);
  });

  it('leaves alone what it cannot read, and still does the rest', async () => {
    // Moved from another row: the AAD does not fit, so this value can never be decrypted.
    await t.pg.exec(
      `update vrata.oidc_payloads set payload_enc = (
         select payload_enc from vrata.oidc_payloads order by id limit 1)
       where id = (select max(id) from vrata.oidc_payloads)`,
    );
    const broken = `select encode(payload_enc, 'hex') as value from vrata.oidc_payloads order by id desc limit 1`;
    const value = await t.scalar<string>(broken);
    expect((await totals())['oidc_payloads.payload_enc']).toEqual([SESSIONS - 1, 1]);
    expect(await t.scalar<string>(broken)).toBe(value);
  });

  it('reports a KEK that is missing from the file instead of touching its values', async () => {
    const strangers = createKeyring([newKek()]);
    const results = await t.as('vrata_owner', () => rewrapSecrets(t.db, strangers));
    expect(results.map((row) => row.rewrapped)).toEqual([0, 0, 0, 0]);
    expect(results.map((row) => row.unreadable)).toEqual([1, 2, 1, SESSIONS]);
    expect((await use()).every((row) => row.kekId === before.currentKekId)).toBe(true);
  });

  it('SEC-DATA-02: is a job of the owner; no service role could do it', async () => {
    for (const role of ['vrata_idp', 'vrata_admin', 'vrata_worker'] as const) {
      await expect(t.as(role, () => rewrapSecrets(t.db, during))).rejects.toThrow();
    }
  });
});
