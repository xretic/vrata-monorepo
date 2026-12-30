// SPDX-License-Identifier: Apache-2.0
// Threat A21: after an emergency revocation nothing signed with the key is valid any more, the realm
// can sign again at once, and other realms notice nothing.

import { parseKeyring, randomToken } from '@vrata/crypto';
import { SignJWT, createLocalJWKSet, importJWK, jwtVerify } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { verifyAllAuditChains } from '../src/repositories/audit.js';
import { listSigningKeys, revokeSigningKeys } from '../src/repositories/key-revocation.js';
import {
	ensureSigningKeys,
	loadPublicSigningKeys,
	loadSigningKeys,
} from '../src/repositories/signing-keys.js';
import { createTestDatabase, type TestDatabase } from './pglite.js';

let t: TestDatabase;
let realms = 0;
const keyring = parseKeyring(`${Buffer.from(randomToken(32), 'base64url').toString('base64')}\n`);

interface Realm {
	readonly id: string;
	readonly slug: string;
}

const ensure = (realm: Realm) =>
	t.as('vrata_idp', () => ensureSigningKeys(t.db, keyring, realm.id, { algorithms: ['ES256'] }));

/** A realm with an active and a next key, as the idp makes them. */
async function newRealm(): Promise<Realm> {
	realms += 1;
	const slug = `revoke-${String(realms)}`;
	const id = await t.scalar<string>(
		`insert into vrata.realms (slug, display_name) values ($1, 'Revoke') returning id as value`,
		[slug],
	);
	await ensure({ id, slug });
	return { id, slug };
}

/** What the idp would sign with. */
async function sign(realm: Realm): Promise<{ readonly kid: string; readonly token: string }> {
	const { privateJwks } = await t.as('vrata_idp', () => loadSigningKeys(t.db, keyring, realm.id));
	const [active] = privateJwks;
	const kid = active?.['kid'] ?? '';
	const token = await new SignJWT({ sub: 'user-1' })
		.setProtectedHeader({ alg: 'ES256', kid })
		.sign(await importJWK({ ...active }));
	return { kid, token };
}

/** What admin-api, or a client with a fresh JWKS, says. */
async function verifies(realm: Realm, token: string): Promise<boolean> {
	const jwks = await t.as('vrata_admin', () => loadPublicSigningKeys(t.db, realm.slug));
	return jwtVerify(token, createLocalJWKSet({ keys: jwks.map((jwk) => ({ ...jwk })) })).then(
		() => true,
		() => false,
	);
}

const revoke = (realm: string, selection: { kid: string } | 'all') =>
	t.as('vrata_admin', () => revokeSigningKeys(t.db, realm, selection));
const list = (realm: Realm) => t.as('vrata_admin', () => listSigningKeys(t.db, realm.slug));

beforeAll(async () => {
	t = await createTestDatabase();
}, 60_000);

afterAll(async () => {
	await t.close();
});

describe('A21: a stolen signing key', () => {
	it('is void at once, and the published next key signs instead', async () => {
		const realm = await newRealm();
		const bystander = await newRealm();
		const [old, other] = [await sign(realm), await sign(bystander)];
		const next = (await list(realm))?.find((key) => key.state === 'next')?.kid;

		expect(await revoke(realm.slug, { kid: old.kid })).toEqual({
			ok: true,
			revoked: [old.kid],
			activated: [next],
		});
		// The idp hears of it at once instead of after its cache time (B1.7).
		const events = await t.pg.query(
			`select type, payload from vrata.domain_events where realm_id = $1`,
			[realm.id],
		);
		expect(events.rows).toEqual([{ type: 'realm.changed', payload: { slug: realm.slug } }]);
		expect(await verifies(realm, old.token)).toBe(false);
		const fresh = await sign(realm);
		expect(fresh.kid).toBe(next);
		expect(await verifies(realm, fresh.token)).toBe(true);
		expect(await verifies(bystander, other.token)).toBe(true);
		// The idp tops up the next key when it loads the realm.
		await ensure(realm);
		expect((await list(realm))?.map((key) => key.state).sort()).toEqual(['active', 'next']);
	});

	it('with all keys of the realm: the idp starts over with new ones', async () => {
		const realm = await newRealm();
		const old = await sign(realm);
		const before = (await list(realm))?.map((key) => key.kid) ?? [];
		const result = await revoke(realm.slug, 'all');
		expect(result).toMatchObject({ ok: true, activated: [] });
		expect(result.ok ? [...result.revoked].sort() : []).toEqual([...before].sort());
		expect(await list(realm)).toEqual([]);
		expect(await verifies(realm, old.token)).toBe(false);

		await ensure(realm);
		const fresh = await sign(realm);
		expect(before).not.toContain(fresh.kid);
		expect(await verifies(realm, fresh.token)).toBe(true);
	});

	it('leaves the active key alone when only the next one is revoked', async () => {
		const realm = await newRealm();
		const active = await sign(realm);
		const next = (await list(realm))?.find((key) => key.state === 'next')?.kid ?? '';
		expect(await revoke(realm.slug, { kid: next })).toEqual({
			ok: true,
			revoked: [next],
			activated: [],
		});
		expect(await verifies(realm, active.token)).toBe(true);
	});

	it('SEC-DATA-05: is audited in the realm, also when there is no such key', async () => {
		const realm = await newRealm();
		const elsewhere = await sign(await newRealm());
		// A key of another realm does not exist here.
		expect(await revoke(realm.slug, { kid: elsewhere.kid })).toEqual({
			ok: false,
			reason: 'unknown_key',
		});
		const { kid } = await sign(realm);
		await revoke(realm.slug, { kid });
		const events = await t.pg.query(
			`select actor_type, actor_id, outcome, target_id, details from vrata.audit_events
        where realm_id = $1 and action = 'signing_key.revoked' order by chain_seq`,
			[realm.id],
		);
		expect(events.rows).toMatchObject([
			{ actor_id: 'cli', outcome: 'failure', target_id: elsewhere.kid },
			{
				actor_type: 'system',
				outcome: 'success',
				target_id: kid,
				details: { revoked: [kid] },
			},
		]);
		const chains = await t.as('vrata_admin', () => verifyAllAuditChains(t.db));
		expect(chains.every((chain) => chain.result.ok)).toBe(true);
	});

	it('knows no other realm names', async () => {
		expect(await revoke('nowhere', 'all')).toEqual({ ok: false, reason: 'unknown_realm' });
		expect(await t.as('vrata_admin', () => listSigningKeys(t.db, 'nowhere'))).toBeUndefined();
	});

	it('SEC-DATA-02: only vrata_admin may revoke, and only through the function', async () => {
		const realm = await newRealm();
		const refused = (role: 'vrata_admin' | 'vrata_idp' | 'vrata_worker', statement: string) =>
			t.as(role, async () => {
				const error: unknown = await t.pg.exec(statement).then(
					() => undefined,
					(reason: unknown) => reason,
				);
				return error instanceof Error ? error.message : 'allowed';
			});
		const call = `select * from vrata.revoke_signing_keys('${realm.id}', array['x'])`;
		expect(await refused('vrata_admin', call)).toBe('allowed');
		expect(await refused('vrata_idp', call)).toMatch(/^permission denied/);
		expect(await refused('vrata_worker', call)).toMatch(/^permission denied/);
		expect(await refused('vrata_admin', 'delete from vrata.signing_keys')).toMatch(
			/^permission denied/,
		);
		// No list means a mistake of the caller, not "all of them".
		const none = `select * from vrata.revoke_signing_keys('${realm.id}', null)`;
		expect(await refused('vrata_admin', none)).toBe('realm and keys are required');
		expect(await list(realm)).toHaveLength(2);
	});
});
