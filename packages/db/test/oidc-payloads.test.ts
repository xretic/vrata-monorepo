// SPDX-License-Identifier: Apache-2.0
// B1.6 adapter contract: the same suite runs against oidc-provider's own reference
// MemoryAdapter and against our oidc_payloads store (as vrata_idp, on PGlite).

import { createMemoryAdapter } from 'oidc-provider/lib/adapters/memory_adapter.js';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AlreadyConsumedError,
  createOidcPayloadStore,
  oidcIdHash,
  type OidcAdapter,
} from '../src/repositories/oidc-payloads.js';
import { testKeyring } from './keyring.js';
import { createTestDatabase, type TestDatabase } from './pglite.js';

const kek = testKeyring();

type AdapterFactory = (model: string) => OidcAdapter;
const HOUR = 3_600;
const START = new Date('2026-12-15T12:00:00Z');

function payload(id: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { jti: id, iat: Math.floor(Date.now() / 1000), kind: 'test', ...extra };
}

function adapterContract(name: string, makeFactory: () => AdapterFactory): void {
  describe(`adapter contract: ${name}`, () => {
    let adapterFor: AdapterFactory;

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(START);
      adapterFor = makeFactory();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('stores and finds a payload, and finds nothing for an unknown id', async () => {
      const tokens = adapterFor('AccessToken');
      await tokens.upsert('at-1', payload('at-1', { accountId: 'acc' }), HOUR);
      expect(await tokens.find('at-1')).toEqual(payload('at-1', { accountId: 'acc' }));
      expect(await tokens.find('missing')).toBeUndefined();
    });

    it('replaces the payload on upsert', async () => {
      const grants = adapterFor('Grant');
      await grants.upsert('g-1', payload('g-1', { scope: 'openid' }), HOUR);
      await grants.upsert('g-1', payload('g-1', { scope: 'openid email' }), HOUR);
      expect(await grants.find('g-1')).toEqual(payload('g-1', { scope: 'openid email' }));
    });

    it('keeps models apart: the same id in two models is two records', async () => {
      await adapterFor('AccessToken').upsert(
        'same',
        payload('same', { kind: 'AccessToken' }),
        HOUR,
      );
      await adapterFor('RefreshToken').upsert(
        'same',
        payload('same', { kind: 'RefreshToken' }),
        HOUR,
      );
      expect(await adapterFor('AccessToken').find('same')).toMatchObject({ kind: 'AccessToken' });
      expect(await adapterFor('RefreshToken').find('same')).toMatchObject({ kind: 'RefreshToken' });
    });

    it('marks a payload consumed with the current epoch second', async () => {
      const codes = adapterFor('AuthorizationCode');
      await codes.upsert('code-1', payload('code-1'), 60);
      expect(await codes.find('code-1')).not.toHaveProperty('consumed');
      await codes.consume('code-1');
      expect(await codes.find('code-1')).toMatchObject({ consumed: START.getTime() / 1000 });
    });

    it('destroys a payload', async () => {
      const sessions = adapterFor('Session');
      await sessions.upsert('s-1', payload('s-1', { uid: 'uid-1' }), HOUR);
      await sessions.destroy('s-1');
      expect(await sessions.find('s-1')).toBeUndefined();
      expect(await sessions.findByUid('uid-1')).toBeUndefined();
    });

    it('finds a session by uid', async () => {
      const sessions = adapterFor('Session');
      await sessions.upsert('s-2', payload('s-2', { uid: 'uid-2' }), HOUR);
      expect(await sessions.findByUid('uid-2')).toEqual(payload('s-2', { uid: 'uid-2' }));
      expect(await sessions.findByUid('uid-none')).toBeUndefined();
    });

    it('finds a device code by user code', async () => {
      const deviceCodes = adapterFor('DeviceCode');
      await deviceCodes.upsert('dc-1', payload('dc-1', { userCode: 'ABCD-EFGH' }), 600);
      expect(await deviceCodes.findByUserCode('ABCD-EFGH')).toMatchObject({ jti: 'dc-1' });
      expect(await deviceCodes.findByUserCode('ZZZZ-ZZZZ')).toBeUndefined();
    });

    it('SEC-PROT: revoking a grant removes every token of that grant and nothing else', async () => {
      const grantOf = (grantId: string) => ({ grantId });
      await adapterFor('AccessToken').upsert('at-g1', payload('at-g1', grantOf('g1')), HOUR);
      await adapterFor('RefreshToken').upsert('rt-g1', payload('rt-g1', grantOf('g1')), HOUR);
      await adapterFor('AuthorizationCode').upsert('ac-g1', payload('ac-g1', grantOf('g1')), 60);
      await adapterFor('AccessToken').upsert('at-g2', payload('at-g2', grantOf('g2')), HOUR);
      await adapterFor('RefreshToken').revokeByGrantId('g1');
      expect(await adapterFor('AccessToken').find('at-g1')).toBeUndefined();
      expect(await adapterFor('RefreshToken').find('rt-g1')).toBeUndefined();
      expect(await adapterFor('AuthorizationCode').find('ac-g1')).toBeUndefined();
      expect(await adapterFor('AccessToken').find('at-g2')).toMatchObject({ jti: 'at-g2' });
    });

    it('stops finding a payload once it has expired', async () => {
      const interactions = adapterFor('Interaction');
      await interactions.upsert('i-1', payload('i-1', { uid: 'i-1' }), 60);
      vi.setSystemTime(START.getTime() + 59_000);
      expect(await interactions.find('i-1')).toMatchObject({ jti: 'i-1' });
      vi.setSystemTime(START.getTime() + 61_000);
      expect(await interactions.find('i-1')).toBeUndefined();
    });
  });
}

adapterContract('oidc-provider MemoryAdapter (reference)', () => createMemoryAdapter());

let t: TestDatabase;
let realmCounter = 0;

async function newRealm(): Promise<string> {
  realmCounter += 1;
  return t.scalar<string>(
    `insert into vrata.realms (slug, display_name) values ($1, 'Test') returning id as value`,
    [`oidc-${String(realmCounter).padStart(3, '0')}`],
  );
}

beforeAll(async () => {
  t = await createTestDatabase();
}, 60_000);

afterAll(async () => {
  await t.close();
});

describe('oidc_payloads store', () => {
  // A fresh realm per test isolates the rows; everything runs as the idp's role.
  let realmId = '';
  beforeEach(async () => {
    realmId = await newRealm();
    await t.pg.exec('SET ROLE vrata_idp; SET search_path = vrata;');
  });
  afterEach(async () => {
    await t.pg.exec('RESET ROLE; RESET search_path;');
  });

  adapterContract(
    'oidc_payloads (PGlite, as vrata_idp)',
    () => (model) => createOidcPayloadStore(t.db, kek, realmId, model),
  );

  it('never finds or revokes another realm’s records', async () => {
    const otherRealm = await t.as('vrata_owner', () => newRealm());
    await t.pg.exec('SET ROLE vrata_idp; SET search_path = vrata;');
    const here = (model: string) => createOidcPayloadStore(t.db, kek, realmId, model);
    const there = (model: string) => createOidcPayloadStore(t.db, kek, otherRealm, model);
    // Built once: it contains the current second, which may be another one at the end of the test.
    const record = payload('at-x', { grantId: 'g-x' });
    await here('AccessToken').upsert('at-x', record, HOUR);
    await here('Session').upsert('s-x', payload('s-x', { uid: 'uid-x' }), HOUR);
    expect(await there('AccessToken').find('at-x')).toBeUndefined();
    expect(await there('Session').findByUid('uid-x')).toBeUndefined();
    await there('AccessToken').revokeByGrantId('g-x');
    await there('AccessToken').destroy('at-x');
    await expect(there('AccessToken').consume('at-x')).rejects.toBeInstanceOf(AlreadyConsumedError);
    expect(await here('AccessToken').find('at-x')).toEqual(record);
  });

  it('SEC-PROT-04/05: of two redemptions of one token only one wins; the loser revokes the grant', async () => {
    await t.pg.exec('SET ROLE vrata_idp; SET search_path = vrata;');
    const refresh = createOidcPayloadStore(t.db, kek, realmId, 'RefreshToken');
    const access = createOidcPayloadStore(t.db, kek, realmId, 'AccessToken');
    const grants = createOidcPayloadStore(t.db, kek, realmId, 'Grant');
    await grants.upsert('g-race', payload('g-race'), HOUR);
    await refresh.upsert('rt-race', payload('rt-race', { grantId: 'g-race' }), HOUR);
    await access.upsert('at-race', payload('at-race', { grantId: 'g-race' }), HOUR);
    const outcomes = await Promise.allSettled([
      refresh.consume('rt-race'),
      refresh.consume('rt-race'),
    ]);
    expect(outcomes.map((outcome) => outcome.status).sort()).toEqual(['fulfilled', 'rejected']);
    const lost = outcomes.find((outcome) => outcome.status === 'rejected');
    expect(lost?.reason).toEqual(new AlreadyConsumedError('RefreshToken'));
    expect(await refresh.find('rt-race')).toBeUndefined();
    expect(await access.find('at-race')).toBeUndefined();
    // The grant itself goes, so tokens the winner saves afterwards lead nowhere.
    expect(await grants.find('g-race')).toBeUndefined();
  });

  it('SEC-DATA-01: a copy of the table contains no identifier and no payload', async () => {
    const secret = {
      token: 'refresh-token-value',
      grantId: 'grant-value',
      uid: 'uid-value',
      userCode: 'CODE-VALUE',
      cookie: 'session-cookie-value',
    };
    const store = createOidcPayloadStore(t.db, kek, realmId, 'RefreshToken');
    const { token, ...rest } = secret;
    await store.upsert(token, payload(token, { ...rest, accountId: 'user-1' }), HOUR);
    const row = await t.as('vrata_owner', () =>
      t.pg.query<{ text: string; payload: Uint8Array; account_id: string }>(
        `select row_to_json(p)::text as text, payload_enc as payload, account_id
           from oidc_payloads p where realm_id = $1`,
        [realmId],
      ),
    );
    await t.pg.exec('SET ROLE vrata_idp; SET search_path = vrata;');
    const stored = row.rows[0];
    const bytes = Buffer.from(stored?.payload ?? []).toString('latin1');
    for (const value of Object.values(secret)) {
      expect(stored?.text, value).not.toContain(value);
      expect(bytes, value).not.toContain(value);
    }
    // What signing out everywhere needs is there in clear.
    expect(stored?.account_id).toBe('user-1');
    expect(await store.find(token)).toMatchObject(rest);
  });

  it('SEC-DATA-01: a payload opens only in its own row, and only with its KEK', async () => {
    const store = createOidcPayloadStore(t.db, kek, realmId, 'RefreshToken');
    await store.upsert('mine', payload('mine', { accountId: 'attacker' }), HOUR);
    await store.upsert('theirs', payload('theirs', { accountId: 'victim' }), HOUR);
    // Somebody with write access to the table copies another user's record over their own.
    await t.as('vrata_owner', () =>
      t.pg.query(
        `update oidc_payloads a set payload_enc = b.payload_enc
           from oidc_payloads b where a.realm_id = $1 and b.realm_id = $1 and a.id = $2 and b.id = $3`,
        [realmId, oidcIdHash('mine'), oidcIdHash('theirs')],
      ),
    );
    await t.pg.exec('SET ROLE vrata_idp; SET search_path = vrata;');
    expect(await store.find('mine')).toBeUndefined();
    expect(await store.find('theirs')).toMatchObject({ accountId: 'victim' });
    const other = createOidcPayloadStore(t.db, testKeyring(), realmId, 'RefreshToken');
    expect(await other.find('theirs')).toBeUndefined();
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])(
    'refuses to store a record that never expires (expiresIn %s)',
    async (expiresIn) => {
      const store = createOidcPayloadStore(t.db, kek, realmId, 'Grant');
      await expect(store.upsert('g', payload('g'), expiresIn)).rejects.toThrow(
        new TypeError('oidc_payloads: Grant needs a positive expiresIn'),
      );
    },
  );

  it('keeps the consumed time when a consumed record is saved again', async () => {
    const store = createOidcPayloadStore(t.db, kek, realmId, 'AuthorizationCode', {
      now: () => START.getTime(),
    });
    await store.upsert('c', payload('c'), 60);
    await store.consume('c');
    const consumed = await store.find('c');
    expect(consumed).toMatchObject({ consumed: START.getTime() / 1000 });
    await store.upsert('c', consumed ?? {}, 60);
    const consumedAt = await t.as('vrata_owner', () =>
      t.scalar<Date>(
        `select consumed_at as value from oidc_payloads where realm_id = $1 and id = $2`,
        [realmId, oidcIdHash('c')],
      ),
    );
    expect(consumedAt).toEqual(START);
  });
});
