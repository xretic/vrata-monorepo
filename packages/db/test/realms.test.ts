// SPDX-License-Identifier: Apache-2.0
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findRealmBySlug } from '../src/repositories/realms.js';
import { createTestDatabase, type TestDatabase } from './pglite.js';

let t: TestDatabase;

beforeAll(async () => {
  t = await createTestDatabase();
  await t.pg.query(`insert into vrata.realms (slug, display_name) values ('acme', 'Acme')`);
}, 60_000);

afterAll(async () => {
  await t.close();
});

describe('findRealmBySlug', () => {
  it('finds a realm as the idp role', async () => {
    const realm = await t.as('vrata_idp', () => findRealmBySlug(t.db, 'acme'));
    expect(realm).toMatchObject({ slug: 'acme', displayName: 'Acme' });
    expect(realm?.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('returns undefined for an unknown slug', async () => {
    expect(await t.as('vrata_idp', () => findRealmBySlug(t.db, 'nobody'))).toBeUndefined();
  });
});
