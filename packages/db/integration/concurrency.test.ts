// SPDX-License-Identifier: Apache-2.0
// What PGlite cannot show (one connection, no real locks): concurrent writers on PostgreSQL 18,
// each on its own connection and with the least-privilege role of its service.

import {
	createKeyring,
	generateTotpSecret,
	kekId,
	parseKeyring,
	randomToken,
	totpCode,
	totpStep,
} from '@vrata/crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appendAuditEvent, verifyAuditChain } from '../src/repositories/audit.js';
import { setAvatar } from '../src/repositories/avatars.js';
import { bootstrapOwner } from '../src/repositories/bootstrap.js';
import { currentPasswordHash, updatePasswordHash } from '../src/repositories/credentials.js';
import { mintEmailToken, redeemEmailToken } from '../src/repositories/email-tokens.js';
import { answerInvitation, createInvitation } from '../src/repositories/invitations.js';
import { listMembers, removeMember } from '../src/repositories/members.js';
import { AlreadyConsumedError, createOidcPayloadStore } from '../src/repositories/oidc-payloads.js';
import { relayOnce } from '../src/repositories/outbox.js';
import { completePasswordReset } from '../src/repositories/password-reset.js';
import { createRealm } from '../src/repositories/realm-admin.js';
import { findRealmBySlug } from '../src/repositories/realms.js';
import { registerUser, verifyEmail } from '../src/repositories/registration.js';
import { rewrapSecrets } from '../src/repositories/rewrap.js';
import { setUserRoles } from '../src/repositories/roles.js';
import { ensureSigningKeys, rotateSigningKeys } from '../src/repositories/signing-keys.js';
import { attemptTotp, startTotpEnrollment } from '../src/repositories/totp.js';
import { setUserPassword, setUserStatus } from '../src/repositories/user-admin.js';
import { connect, race, rawPool, sleep } from './stack.js';

const idp = connect('vrata_idp');
const admin = connect('vrata_admin');
const worker = connect('vrata_worker');
const owner = rawPool('vrata_owner');
const adminRaw = rawPool('vrata_admin');
const keyring = parseKeyring(`${Buffer.from(randomToken(32), 'base64url').toString('base64')}\n`);

// Not hashes of anything: only the PHC prefix matters to the check constraint.
const OLD = '$argon2id$v=19$m=65536,t=3,p=1$c2FsdHNhbHQ$b2xkb2xkb2xk';
const NEW = '$argon2id$v=19$m=65536,t=3,p=1$c2FsdHNhbHQ$bmV3bmV3bmV3';

async function scalar<T>(query: string, parameters: unknown[] = []): Promise<T> {
	const { rows } = await owner.query<{ value: T }>(query, parameters);
	const [row] = rows;
	if (row === undefined) throw new Error(`no row: ${query}`);
	return row.value;
}
const seconds = () =>
	scalar<number>('select floor(extract(epoch from clock_timestamp()))::int as value');

let realmId: string;
let users = 0;
const newRealm = () =>
	scalar<string>(
		`insert into vrata.realms (slug, display_name) values ($1, 'Race') returning id as value`,
		[
			`race-${randomToken(16)
				.toLowerCase()
				.replace(/[^a-z0-9]/g, '')}`.slice(0, 30),
		],
	);
async function newUser(): Promise<string> {
	users += 1;
	const email = `user-${String(users)}@example.test`;
	return (await registerUser(idp.db, { realmId, email, passwordHash: OLD })).userId;
}

const addressed = async (userId: string) => ({
	userId,
	email: await scalar<string>('select email::text as value from vrata.users where id = $1', [
		userId,
	]),
});

beforeAll(async () => {
	realmId = await newRealm();
});

afterAll(async () => {
	await Promise.all([idp.close(), admin.close(), worker.close(), owner.end(), adminRaw.end()]);
});

describe('the server', () => {
	it('is PostgreSQL 18 with the role settings of the init script', async () => {
		const major = `select current_setting('server_version_num')::int / 10000 as value`;
		expect(await scalar<number>(major)).toBe(18);
		const { rows } = await adminRaw.query<{ user: string; path: string; timeout: string }>(
			`select current_user as "user", current_setting('search_path') as path,
              current_setting('statement_timeout') as timeout`,
		);
		expect(rows).toEqual([{ user: 'vrata_admin', path: 'vrata', timeout: '15s' }]);
		for (const service of [idp, admin, worker]) await service.ping();
	});
});

describe('organizations of people (ADR-0024)', () => {
	const by = (adminId: string) => ({ adminId, requestId: 'race' });
	let system: string;
	beforeAll(async () => {
		await owner.query(
			`insert into vrata.realms (slug, display_name) values ('system', 'System') on conflict do nothing`,
		);
		const realm = await findRealmBySlug(admin.db, 'system');
		if (realm === undefined) throw new Error('no system realm');
		system = realm.id;
	});
	const person = async (): Promise<{ id: string; email: string }> => {
		const email = `person-${randomToken(16)
			.toLowerCase()
			.replace(/[^a-z0-9]/g, '')}@example.test`;
		const id = await scalar<string>(
			`insert into vrata.users (realm_id, email, email_verified_at) values ($1, $2, now()) returning id as value`,
			[system, email],
		);
		return { id, email };
	};
	const own = async (realm: string, people: readonly { id: string }[]) => {
		for (const { id } of people) {
			await owner.query(
				`insert into vrata.realm_members (realm_id, user_id, role) values ($1, $2, 'owner')`,
				[realm, id],
			);
			await owner.query(
				`insert into vrata.member_roles (realm_id, user_id, role_id)
         select realm_id, $2, id from vrata.roles where realm_id = $1 and is_owner`,
				[realm, id],
			);
		}
	};
	const roleId = (realm: string, name: 'Owner' | 'Viewer') =>
		scalar<string>(`select id as value from vrata.roles where realm_id = $1 and name = $2`, [
			realm,
			name,
		]);

	it('SEC-ORG-01: of two owners who remove each other one stays', async () => {
		for (let round = 0; round < 10; round += 1) {
			const realm = await newRealm();
			const [ann, bob] = [await person(), await person()];
			await own(realm, [ann, bob]);
			const results = await Promise.all([
				removeMember(admin.db, realm, bob.id, by(ann.id)),
				removeMember(admin.db, realm, ann.id, by(bob.id)),
			]);
			expect(results.filter(({ ok }) => ok)).toHaveLength(1);
			expect(await listMembers(admin.db, realm, { limit: 10 })).toHaveLength(1);
		}
	});

	it('SEC-ORG-02: a removed owner leaves no invitation, however many requests were on their way', async () => {
		const realm = await newRealm();
		const [ann, bob] = [await person(), await person()];
		await own(realm, [ann, bob]);
		const role = await roleId(realm, 'Owner');
		await race<unknown>(8, (index) =>
			index === 3
				? removeMember(admin.db, realm, bob.id, by(ann.id))
				: createInvitation(
						admin.db,
						realm,
						{ email: `bob-${String(index)}@example.test`, roleId: role },
						by(bob.id),
					),
		);
		const open = `select count(*)::int as value from vrata.realm_invitations where realm_id = $1 and status = 'open'`;
		expect(await scalar<number>(open, [realm])).toBe(0);
	});

	it('SEC-ORG-02: disabling who invites closes what they send at that moment', async () => {
		const realm = await newRealm();
		const [ann, bob] = [await person(), await person()];
		await own(realm, [ann, bob]);
		const operator = await person();
		await owner.query(
			`insert into vrata.roles (realm_id, name) values ($1, 'owner') on conflict do nothing`,
			[system],
		);
		await owner.query(
			`insert into vrata.user_roles (realm_id, user_id, role_id)
       select realm_id, $2, id from vrata.roles where realm_id = $1 and name = 'owner'`,
			[system, operator.id],
		);
		const role = await roleId(realm, 'Owner');
		await race<unknown>(8, (index) =>
			index === 3
				? setUserStatus(admin.db, system, bob.id, 'disabled', by(operator.id))
				: createInvitation(
						admin.db,
						realm,
						{ email: `bob-${String(index)}@example.test`, roleId: role },
						by(bob.id),
					),
		);
		// There is one first owner, and a test below makes them.
		await owner.query(`delete from vrata.user_roles where user_id = $1`, [operator.id]);
		const open = `select count(*)::int as value from vrata.realm_invitations where realm_id = $1 and status = 'open'`;
		expect(await scalar<number>(open, [realm])).toBe(0);
	});

	it('a new picture of an organization does not get in the way of its sign-ins', async () => {
		const realm = await newRealm();
		const ann = await person();
		await own(realm, [ann]);
		for (let round = 0; round < 10; round += 1) {
			const name = `${randomToken()}.png`;
			await race<unknown>(8, (index) =>
				index === 3
					? setAvatar(admin.db, realm, { type: 'realm' }, name, by(ann.id))
					: appendAuditEvent(idp.db, {
							realmId: realm,
							actorType: 'user',
							action: 'user.login',
							outcome: 'success',
						}),
			);
		}
		expect(await verifyAuditChain(admin.db, realm)).toMatchObject({ ok: true });
	});

	it('SEC-ORG-04: changes of one user by one administrator wait for each other', async () => {
		const realm = await newRealm();
		const ann = await person();
		await own(realm, [ann]);
		const userId = await scalar<string>(
			`insert into vrata.users (realm_id, email) values ($1, 'shopper@example.test') returning id as value`,
			[realm],
		);
		const role = await roleId(realm, 'Viewer');
		for (let round = 0; round < 10; round += 1) {
			const results = await race<{ readonly ok: boolean }>(9, (index) => {
				if (index % 3 === 0)
					return setUserRoles(
						admin.db,
						realm,
						userId,
						round % 2 ? [] : [role],
						by(ann.id),
					);
				return index % 3 === 1
					? setAvatar(admin.db, realm, { type: 'user', id: userId }, null, by(ann.id))
					: setUserStatus(admin.db, realm, userId, 'active', by(ann.id));
			});
			expect(results.every(({ ok }) => ok)).toBe(true);
		}
	});

	it('SEC-AUTH-06: a link from a mail and an administrator change one user in turn', async () => {
		const realm = await newRealm();
		const ann = await person();
		await own(realm, [ann]);
		for (const purpose of ['reset_password', 'verify_email'] as const) {
			const email = `${purpose}@example.test`;
			const { userId } = await registerUser(idp.db, {
				realmId: realm,
				email,
				passwordHash: OLD,
			});
			const token = await mintEmailToken(worker.db, realm, { userId, email }, purpose);
			let started = (): void => undefined;
			const isStarted = new Promise<void>((done) => (started = done));
			// A password is hashed while the transaction is open: long enough for somebody to press a button.
			const work = async () => {
				started();
				await sleep(500);
			};
			const link =
				purpose === 'reset_password'
					? completePasswordReset(idp.db, realm, token, async () => {
							await work();
							return { ok: true, hash: NEW };
						})
					: verifyEmail(idp.db, realm, token, async () => {
							await work();
							return true;
						});
			const change = isStarted.then(() =>
				setUserPassword(admin.db, realm, userId, NEW, by(ann.id)),
			);
			expect(await Promise.all([link, change])).toMatchObject([{ ok: true }, { ok: true }]);
		}
	});

	it('a new link and an administrator do not block each other', async () => {
		const realm = await newRealm();
		const ann = await person();
		await own(realm, [ann]);
		const email = 'links@example.test';
		const { userId } = await registerUser(idp.db, { realmId: realm, email, passwordHash: OLD });
		for (let round = 0; round < 10; round += 1)
			await race<unknown>(8, (index) =>
				index % 2
					? mintEmailToken(worker.db, realm, { userId, email }, 'reset_password')
					: setUserPassword(admin.db, realm, userId, NEW, by(ann.id)),
			);
	});

	it('SEC-ORG-01: an owner who leaves does not get in the way of somebody who disables them', async () => {
		for (let round = 0; round < 10; round += 1) {
			const realm = await newRealm();
			const people = [await person(), await person()];
			await own(realm, people);
			const [first, second] = people.map(({ id }) => id).sort();
			if (first === undefined || second === undefined) throw new Error('two people');
			await owner.query(
				`insert into vrata.roles (realm_id, name) values ($1, 'owner') on conflict do nothing`,
				[system],
			);
			await owner.query(
				`insert into vrata.user_roles (realm_id, user_id, role_id)
         select realm_id, $2, id from vrata.roles where realm_id = $1 and name = 'owner'`,
				[system, first],
			);
			const results = await race<{ readonly ok: boolean }>(2, (index) =>
				index === 0
					? removeMember(admin.db, realm, second, by(second))
					: setUserStatus(admin.db, system, second, 'disabled', by(first)),
			);
			await owner.query(`delete from vrata.user_roles where user_id = $1`, [first]);
			// Whoever was first, the other one got an answer and not a deadlock.
			expect(results[1]?.ok).toBe(true);
		}
	});

	it('SEC-ORG-02: an invitation is used once', async () => {
		const realm = await newRealm();
		const [ann, bob] = [await person(), await person()];
		await own(realm, [ann]);
		const sent = await createInvitation(
			admin.db,
			realm,
			{ email: bob.email, roleId: await roleId(realm, 'Viewer') },
			by(ann.id),
		);
		if (!sent.ok) throw new Error(sent.reason);
		const answers = await race(6, () =>
			answerInvitation(admin.db, sent.invitation.id, 'accepted', by(bob.id)),
		);
		expect(answers.filter(({ ok }) => ok)).toHaveLength(1);
	});

	it('SEC-ORG-03: nobody creates more than the limit by asking at once', async () => {
		const { id } = await person();
		const slug = () =>
			`o-${randomToken(16)
				.toLowerCase()
				.replace(/[^a-z0-9]/g, '')}`.slice(0, 30);
		const results = await race(8, () =>
			createRealm(
				admin.db,
				{ slug: slug(), displayName: 'Race', locale: 'en', registrationEnabled: true },
				by(id),
				3,
			),
		);
		expect(results.filter(({ ok }) => ok)).toHaveLength(3);
	});
});

describe('SEC-DATA-05: audit chain', () => {
	it('stays unbroken and in order of time with many writers', async () => {
		const realm = await newRealm();
		await race(60, (index) =>
			appendAuditEvent((index % 2 === 0 ? idp : admin).db, {
				realmId: realm,
				actorType: 'system',
				action: 'test.race',
				outcome: 'success',
				details: { index },
			}),
		);
		expect(await verifyAuditChain(admin.db, realm)).toMatchObject({ ok: true, events: 60 });
		expect(
			await scalar<number>(
				`select count(*)::int as value from (
           select occurred_at < lag(occurred_at) over (order by chain_seq) as earlier
             from vrata.audit_events where realm_id = $1) ordered where earlier`,
				[realm],
			),
		).toBe(0);
	});
});

describe('SEC-PROT-04/05: a code or refresh token used in parallel', () => {
	it('has one winner, and the grant is revoked', async () => {
		const grantId = randomToken();
		const tokens = createOidcPayloadStore(idp.db, keyring, realmId, 'RefreshToken');
		const grants = createOidcPayloadStore(idp.db, keyring, realmId, 'Grant');
		await grants.upsert(grantId, { accountId: 'a' }, 600);
		await tokens.upsert('parallel', { accountId: 'a', grantId }, 600);
		const results = await Promise.allSettled(
			Array.from({ length: 12 }, () => tokens.consume('parallel')),
		);
		const lost = results.filter((result) => result.status === 'rejected');
		expect(lost).toHaveLength(11);
		for (const result of lost) expect(result.reason).toBeInstanceOf(AlreadyConsumedError);
		expect(await grants.find(grantId)).toBeUndefined();
		expect(await tokens.find('parallel')).toBeUndefined();
	});
});

describe('SEC-AUTH-06/07: password reset', () => {
	it('redeems a token once', async () => {
		const userId = await newUser();
		const token = await mintEmailToken(
			worker.db,
			realmId,
			await addressed(userId),
			'reset_password',
		);
		const results = await race(10, () =>
			redeemEmailToken(idp.db, realmId, token, 'reset_password'),
		);
		expect(results.filter((result) => result.ok)).toHaveLength(1);
	});

	it('completes once when submitted several times', async () => {
		const userId = await newUser();
		const token = await mintEmailToken(
			worker.db,
			realmId,
			await addressed(userId),
			'reset_password',
		);
		const results = await race(6, () =>
			completePasswordReset(idp.db, realmId, token, () =>
				Promise.resolve({ ok: true, hash: NEW }),
			),
		);
		expect(results.filter((result) => result.ok)).toHaveLength(1);
	});

	it('a login that checked the old password waits for the change and sees it', async () => {
		const userId = await newUser();
		let release = (): void => undefined;
		const held = new Promise<void>((done) => (release = done));
		let changed = (): void => undefined;
		const isChanged = new Promise<void>((done) => (changed = done));
		const change = idp.db.transaction(async (tx) => {
			await updatePasswordHash(tx, realmId, userId, OLD, NEW);
			changed();
			await held;
		});
		await isChanged;
		let seen: string | undefined;
		const reading = currentPasswordHash(idp.db, realmId, userId).then((hash) => (seen = hash));
		await sleep(300);
		expect(seen).toBeUndefined();
		release();
		await change;
		await reading;
		expect(seen).toBe(NEW);
	});
});

describe('TOTP (SEC-AUTH-08)', () => {
	async function enrolled() {
		const userId = await newUser();
		const secret = generateTotpSecret();
		const signedIn = await seconds();
		expect(
			await startTotpEnrollment(idp.db, keyring, realmId, userId, secret, signedIn),
		).toEqual({
			ok: true,
		});
		return { userId, secret, signedIn };
	}

	it('parallel guesses do not escape the limit of 5', async () => {
		const { userId, signedIn } = await enrolled();
		const results = await race(20, () =>
			attemptTotp(idp.db, keyring, realmId, userId, 'wrong!', signedIn),
		);
		const reasons = results.map((result) => (result.ok ? 'ok' : result.reason));
		expect(reasons.filter((reason) => reason === 'invalid_code')).toHaveLength(5);
		expect(reasons.filter((reason) => reason === 'rate_limited')).toHaveLength(15);
	});

	it('one code works once, however many requests carry it', async () => {
		const { userId, secret, signedIn } = await enrolled();
		const now = new Date();
		const code = totpCode(secret, totpStep(now));
		const results = await race(4, () =>
			attemptTotp(idp.db, keyring, realmId, userId, code, signedIn, { now }),
		);
		expect(results.filter((result) => result.ok)).toHaveLength(1);
	});

	it('parallel enrolments leave one pending factor', async () => {
		const userId = await newUser();
		const signedIn = await seconds();
		await race(8, () =>
			startTotpEnrollment(idp.db, keyring, realmId, userId, generateTotpSecret(), signedIn),
		);
		expect(
			await scalar<number>(
				'select count(*)::int as value from vrata.totp_credentials where user_id = $1',
				[userId],
			),
		).toBe(1);
	});

	it('SEC-AUTH-07: an attempt waits for a revocation being committed, and is refused', async () => {
		const { userId, secret, signedIn } = await enrolled();
		const revoking = await adminRaw.connect();
		try {
			await revoking.query('begin');
			await revoking.query('select vrata.revoke_user_grants($1, $2)', [realmId, userId]);
			const now = new Date();
			let settled = false;
			const attempt = attemptTotp(
				idp.db,
				keyring,
				realmId,
				userId,
				totpCode(secret, totpStep(now)),
				signedIn,
				{ now },
			).finally(() => (settled = true));
			await sleep(300);
			expect(settled).toBe(false);
			await revoking.query('commit');
			expect(await attempt).toEqual({ ok: false, reason: 'revoked' });
		} finally {
			revoking.release();
		}
	});
});

describe('rows that must exist once', () => {
	it('one account per e-mail, in any case', async () => {
		const results = await race(10, (index) =>
			registerUser(idp.db, {
				realmId,
				email: index % 2 === 0 ? 'same@example.test' : 'SAME@example.test',
				passwordHash: OLD,
			}),
		);
		expect(results.filter((result) => result.created)).toHaveLength(1);
		expect(new Set(results.map((result) => result.userId)).size).toBe(1);
	});

	it('one active and one next signing key, also after parallel rotations', async () => {
		const realm = await newRealm();
		const algorithms = ['ES256'] as const;
		await race(8, () => ensureSigningKeys(idp.db, keyring, realm, { algorithms }));
		const states = async () =>
			(
				await owner.query<{ state: string }>(
					'select state from vrata.signing_keys where realm_id = $1 order by state',
					[realm],
				)
			).rows.map((row) => row.state);
		expect(await states()).toEqual(['active', 'next']);
		const later = new Date(Date.now() + 91 * 24 * 60 * 60 * 1000);
		await race(4, () => rotateSigningKeys(worker.db, realm, later));
		expect(await states()).toEqual(['active', 'retired']);
	});

	it('SEC-AUTH-11: one first owner, however many operators run the bootstrap', async () => {
		const results = await race(5, () => bootstrapOwner(admin.db, 'owner@example.test'));
		expect(results.every((result) => result.ok)).toBe(true);
		expect(results.filter((result) => result.ok && !result.reissued)).toHaveLength(1);
		expect(await bootstrapOwner(admin.db, 'second@example.test')).toEqual({
			ok: false,
			reason: 'owner_exists',
		});
		expect(
			await scalar<number>(
				`select count(*)::int as value from vrata.user_roles ur
           join vrata.roles r on r.id = ur.role_id where r.name = 'owner'`,
			),
		).toBe(1);
	});
});

describe('changing the KEK (docs/security/kek-rotation.md)', () => {
	it('loses no write of a service that works at the same time', async () => {
		const kek = () => {
			const key = new Uint8Array(Buffer.from(randomToken(32), 'base64url'));
			return { id: kekId(key), key };
		};
		const [oldKek, newKek] = [kek(), kek()];
		const realm = await newRealm();
		const store = (keks: Parameters<typeof createKeyring>[0]) =>
			createOidcPayloadStore(idp.db, createKeyring(keks), realm, 'Session');
		const ids = Array.from({ length: 200 }, (_, index) => `s-${String(index)}`);
		await Promise.all(ids.map((id) => store([oldKek]).upsert(id, { version: 1 }, 3_600)));

		// The restarted idp saves every other session again while the job walks through them.
		const during = [newKek, oldKek];
		const database = connect('vrata_owner', 1);
		const [results] = await Promise.all([
			rewrapSecrets(database.db, createKeyring(during), { batchSize: 20 }),
			(async () => {
				for (const [index, id] of ids.entries()) {
					if (index % 2 === 0) await store(during).upsert(id, { version: 2 }, 3_600);
				}
			})(),
		]);
		await database.close();
		expect(
			results.find((result) => result.secret === 'oidc_payloads.payload_enc')?.rewrapped,
		).toBeGreaterThanOrEqual(100);
		const found = await Promise.all(ids.map((id) => store([newKek]).find(id)));
		expect(found).toEqual(ids.map((_, index) => ({ version: index % 2 === 0 ? 2 : 1 })));
	});
});

describe('outbox relay', () => {
	it('two workers deliver every event once', async () => {
		await race(30, () => newUser());
		const seen: string[] = [];
		const subscriber = {
			name: 'recorder',
			handles: ['user.created'],
			handle: async (event: { readonly id: string }) => {
				await sleep(2);
				seen.push(event.id);
			},
		};
		let left = 1;
		for (let pass = 0; left > 0 && pass < 20; pass += 1) {
			await race(2, () => relayOnce(worker.db, [subscriber], { batchSize: 10 }));
			left = await scalar<number>(
				'select count(*)::int as value from vrata.domain_events where dispatched_at is null',
			);
		}
		expect(left).toBe(0);
		expect(seen.length).toBeGreaterThanOrEqual(30);
		expect(new Set(seen).size).toBe(seen.length);
	});
});
