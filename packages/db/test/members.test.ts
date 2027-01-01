// SPDX-License-Identifier: Apache-2.0
// ADR-0024: organizations of people. Run as the roles of the services, on the real migrations.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { findAccess } from '../src/repositories/admins.js';
import {
	answerInvitation,
	createInvitation,
	findInvitationMail,
	INVITATION_LIMITS,
	isInvited,
	listInvitations,
	listInvitationsFor,
	withdrawInvitation,
} from '../src/repositories/invitations.js';
import { listMembers, removeMember, setMemberRole } from '../src/repositories/members.js';
import { createRealm, listRealms } from '../src/repositories/realm-admin.js';
import { setUserStatus } from '../src/repositories/user-admin.js';
import { createTestDatabase, type TestDatabase } from './pglite.js';

let t: TestDatabase;
let system: string;
let acme: string;
let other: string;
let ann: string;
let bob: string;
let eve: string;
const admin = <T>(work: () => Promise<T>) => t.as('vrata_admin', work);
const by = (adminId: string) => ({ adminId, requestId: 'req-1' });
const realmId = (slug: string) =>
	t.scalar<string>(`select id as value from vrata.realms where slug = $1`, [slug]);
const person = (email: string, realm = system, verified = true) =>
	t.scalar<string>(
		`insert into vrata.users (realm_id, email, email_verified_at)
     values ($1, $2, case when $3 then now() end) returning id as value`,
		[realm, email, verified],
	);
const audits = async (realm: string) =>
	(
		await t.pg.query<{ line: string }>(
			`select action || ' ' || outcome as line from vrata.audit_events
        where realm_id = $1 order by id`,
			[realm],
		)
	).rows.map(({ line }) => line);
const details = async (action: string) =>
	(
		await t.pg.query<{ details: Record<string, unknown> }>(
			`select details from vrata.audit_events where action = $1 order by id`,
			[action],
		)
	).rows.map((row) => row.details);
/** What `findAccess` says about a confirmed account without any role. */
const nothing = { roles: [], emailVerified: true };
const open = async (slug: string, owner: string, maxCreated?: number) =>
	admin(() =>
		createRealm(
			t.db,
			{ slug, displayName: slug, locale: 'en', registrationEnabled: true },
			by(owner),
			maxCreated,
		),
	);
const join = (user: string, role: string) =>
	t.pg.query(`insert into vrata.realm_members (realm_id, user_id, role) values ($1, $2, $3)`, [
		acme,
		user,
		role,
	]);
const invite = (email: string, role: 'owner' | 'admin' | 'viewer', now?: Date) =>
	admin(() => createInvitation(t.db, acme, { email, role }, by(ann), now));

beforeAll(async () => {
	t = await createTestDatabase();
}, 60_000);

afterAll(async () => {
	await t.close();
});

beforeEach(async () => {
	await t.pg.exec(`
    DELETE FROM vrata.realm_invitations; DELETE FROM vrata.realm_members;
    DELETE FROM vrata.domain_events; SET session_replication_role = replica;
    DELETE FROM vrata.audit_events; SET session_replication_role = DEFAULT;
    DELETE FROM vrata.users; DELETE FROM vrata.roles; DELETE FROM vrata.realms;
    INSERT INTO vrata.realms (slug, display_name) VALUES ('system', 'System');`);
	system = await realmId('system');
	ann = await person('ann@example.test');
	bob = await person('bob@example.test');
	eve = await person('eve@example.test');
	await open('acme', ann);
	await open('other', eve);
	acme = await realmId('acme');
	other = await realmId('other');
});

describe('access', () => {
	it('SEC-ORG-03: says whether the address of the account is confirmed', async () => {
		const carol = await person('carol@example.test', system, false);
		const verified = async () => (await admin(() => findAccess(t.db, carol)))?.emailVerified;
		expect(await verified()).toBe(false);
		await t.pg.query(`update vrata.users set email_verified_at = now() where id = $1`, [carol]);
		expect(await verified()).toBe(true);
	});

	it('SEC-ORG-01: a member has a role in their organization and in no other', async () => {
		const access = (id: string, slug?: string) => admin(() => findAccess(t.db, id, slug));
		expect(await access(ann, 'acme')).toEqual({
			roles: [],
			emailVerified: true,
			member: 'owner',
		});
		expect(await access(ann, 'other')).toEqual(nothing);
		expect(await access(ann, 'system')).toEqual(nothing);
		expect(await access(ann, 'nobody')).toEqual(nothing);
		expect(await access(ann)).toEqual(nothing);
		expect(await access(bob, 'acme')).toEqual(nothing);
	});

	it('SEC-ORG-01: nobody outside of the system realm has access, nor a disabled account', async () => {
		const shopper = await person('ann@example.test', acme);
		expect(await admin(() => findAccess(t.db, shopper, 'acme'))).toBeUndefined();
		expect(await admin(() => findAccess(t.db, "x' or '1'='1", 'acme'))).toBeUndefined();
		await t.pg.query(`update vrata.users set status = 'disabled' where id = $1`, [ann]);
		expect(await admin(() => findAccess(t.db, ann, 'acme'))).toBeUndefined();
	});

	it('SEC-ORG-01: the database refuses the user of a site, and members of system', async () => {
		const shopper = await person('shopper@example.test', acme);
		const add = (realm: string, user: string) =>
			admin(() =>
				t.pg.query(
					`insert into realm_members (realm_id, user_id, role) values ($1, $2, 'owner')`,
					[realm, user],
				),
			);
		await expect(add(acme, shopper)).rejects.toThrow('members are system realm users');
		await expect(add(system, bob)).rejects.toThrow('members are system realm users');
		await expect(add(acme, bob)).resolves.toBeDefined();
	});

	it('SEC-ORG-01: lists only the realms of the member', async () => {
		const list = (memberId: string, onlyTheirs: boolean) =>
			admin(async () =>
				(await listRealms(t.db, { limit: 10, memberId, onlyTheirs })).map(
					({ slug, role }) => [slug, role],
				),
			);
		expect(await list(ann, true)).toEqual([['acme', 'owner']]);
		expect(await list(bob, true)).toEqual([]);
		expect(await list(ann, false)).toEqual([
			['acme', 'owner'],
			['other', null],
			['system', null],
		]);
	});
});

describe('creating an organization', () => {
	it('stops at the limit, which counts what the person has created and not what operators have', async () => {
		expect(await open('ann-1', ann, 2)).toMatchObject({ ok: true });
		expect(await open('ann-2', ann, 2)).toMatchObject({ ok: true });
		// Giving one away makes no room: its name stays taken.
		await t.pg.query(`delete from vrata.realm_members where user_id = $1`, [ann]);
		expect(await open('ann-3', ann, 2)).toEqual({ ok: false, reason: 'too_many' });
		expect(await open('bob-1', bob, 2)).toMatchObject({ ok: true });
		expect(await open('ann-3', ann)).toMatchObject({ ok: true });
		expect((await audits(system)).filter((line) => line.startsWith('realm'))).toEqual([
			'realm.created failure',
		]);
	});
});

describe('members', () => {
	const roles = () =>
		admin(async () =>
			(await listMembers(t.db, acme, { limit: 10 })).map(({ email, role }) => [email, role]),
		);

	it('lists them in pages', async () => {
		await join(bob, 'viewer');
		expect(await roles()).toEqual([
			['ann@example.test', 'owner'],
			['bob@example.test', 'viewer'],
		]);
		const [last] = await admin(() => listMembers(t.db, acme, { limit: 1, after: ann }));
		expect(last).toMatchObject({ userId: bob, displayName: null });
	});

	it('SEC-ORG-01: an active owner always stays', async () => {
		const last = { ok: false, reason: 'last_owner' };
		expect(await admin(() => removeMember(t.db, acme, ann, by(ann)))).toEqual(last);
		expect(await admin(() => setMemberRole(t.db, acme, ann, 'admin', by(ann)))).toEqual(last);
		await join(bob, 'owner');
		await t.pg.query(`update vrata.users set status = 'disabled' where id = $1`, [bob]);
		expect(await admin(() => removeMember(t.db, acme, ann, by(ann)))).toEqual(last);
		await t.pg.query(`update vrata.users set status = 'active' where id = $1`, [bob]);
		expect(await admin(() => removeMember(t.db, acme, ann, by(ann)))).toEqual({ ok: true });
		expect(await roles()).toEqual([['bob@example.test', 'owner']]);
	});

	it('SEC-DATA-05: changes and removals are audited in the organization', async () => {
		await join(bob, 'viewer');
		await admin(() => setMemberRole(t.db, acme, bob, 'admin', by(ann)));
		await admin(() => removeMember(t.db, acme, bob, by(ann)));
		expect(await admin(() => removeMember(t.db, acme, bob, by(ann)))).toEqual({
			ok: false,
			reason: 'not_found',
		});
		expect(await admin(() => removeMember(t.db, acme, eve, by(ann)))).toMatchObject({
			ok: false,
		});
		expect(await audits(acme)).toEqual([
			'realm.created success',
			'member.role_changed success',
			'member.removed success',
			'member.removed failure',
			'member.removed failure',
		]);
		expect(await audits(other)).toEqual(['realm.created success']);
	});

	it.each(['admin', null] as const)(
		'SEC-ORG-02: an owner who becomes %s leaves no open invitation',
		async (role) => {
			await join(bob, 'owner');
			await admin(() =>
				createInvitation(
					t.db,
					acme,
					{ email: 'bob-2@example.test', role: 'owner' },
					by(bob),
				),
			);
			await invite('carol@example.test', 'viewer');
			await admin(() =>
				role === null
					? removeMember(t.db, acme, bob, by(ann))
					: setMemberRole(t.db, acme, bob, role, by(ann)),
			);
			expect(
				(await admin(() => listInvitations(t.db, acme))).map(({ email }) => email),
			).toEqual(['carol@example.test']);
		},
	);
});

describe('SEC-ORG-01: a request that waited while its sender lost the right', () => {
	it.each([
		[
			'a member of the team',
			"update vrata.realm_members set role = 'admin' where user_id = $1",
		],
		['nobody', 'delete from vrata.realm_members where user_id = $1'],
		['disabled', "update vrata.users set status = 'disabled' where id = $1"],
	])('changes nothing: they are %s now', async (_what, change) => {
		await join(bob, 'viewer');
		const sent = await invite('carol@example.test', 'viewer');
		if (!sent.ok) throw new Error(sent.reason);
		await t.pg.query(change, [ann]);
		const refused = { ok: false, reason: 'forbidden' };
		expect(await invite('ann-2@example.test', 'owner')).toEqual(refused);
		expect(await admin(() => setMemberRole(t.db, acme, bob, 'owner', by(ann)))).toEqual(
			refused,
		);
		expect(await admin(() => removeMember(t.db, acme, bob, by(ann)))).toEqual(refused);
		expect(
			await admin(() => withdrawInvitation(t.db, acme, sent.invitation.id, by(ann))),
		).toEqual(refused);
		expect(await admin(() => findAccess(t.db, bob, 'acme'))).toMatchObject({
			member: 'viewer',
		});
		expect(await admin(() => listInvitations(t.db, acme))).toHaveLength(1);
	});

	it('an owner among the operators may, in every organization', async () => {
		const operator = await person('root@example.test');
		await t.pg.query(
			`with role as (insert into vrata.roles (realm_id, name) values ($1, 'owner') returning id)
       insert into vrata.user_roles (realm_id, user_id, role_id) select $1, $2, id from role`,
			[system, operator],
		);
		await join(bob, 'viewer');
		expect(await admin(() => setMemberRole(t.db, acme, bob, 'owner', by(operator)))).toEqual({
			ok: true,
		});
	});
});

describe('invitations', () => {
	const answer = (user: string, id: string, now?: Date) =>
		admin(() => answerInvitation(t.db, id, 'accepted', by(user), now));
	const idOf = (result: Awaited<ReturnType<typeof invite>>) => {
		if (!result.ok) throw new Error(result.reason);
		return result.invitation.id;
	};

	it('tells the worker, and lets the invited person in once', async () => {
		const id = idOf(await invite('BOB@example.test', 'admin'));
		const events = await t.pg.query(`select type, payload, realm_id from vrata.domain_events`);
		expect(events.rows).toEqual([
			{ type: 'member.invited', payload: { invitationId: id }, realm_id: acme },
		]);
		expect(await t.as('vrata_worker', () => findInvitationMail(t.db, acme, id))).toMatchObject({
			email: 'BOB@example.test',
			role: 'admin',
			invitedBy: 'ann@example.test',
			realm: { slug: 'acme' },
		});
		expect(await admin(() => listInvitationsFor(t.db, bob))).toMatchObject([
			{ id, realm: 'acme', role: 'admin', invitedBy: 'ann@example.test' },
		]);
		expect(await answer(bob, id)).toEqual({ ok: true, realm: 'acme' });
		expect(await admin(() => findAccess(t.db, bob, 'acme'))).toMatchObject({
			member: 'admin',
		});
		expect(await answer(bob, id)).toEqual({ ok: false });
		expect(await admin(() => listInvitations(t.db, acme))).toEqual([]);
		expect(await t.as('vrata_worker', () => findInvitationMail(t.db, acme, id))).toBe(
			undefined,
		);
	});

	it('SEC-ORG-02: counts only for the verified address that was invited', async () => {
		const id = idOf(await invite('carol@example.test', 'owner'));
		const carol = await person('carol@example.test', system, false);
		const shopper = await person('carol@example.test', acme);
		for (const user of [eve, carol, shopper]) {
			expect(await admin(() => listInvitationsFor(t.db, user))).toEqual([]);
			expect(await answer(user, id)).toEqual({ ok: false });
		}
		expect(await audits(acme)).toEqual(['realm.created success', 'member.invited success']);
		await t.pg.query(`update vrata.users set email_verified_at = now() where id = $1`, [carol]);
		expect(await answer(carol, id)).toEqual({ ok: true, realm: 'acme' });
	});

	it('SEC-ORG-02: ends after seven days, when withdrawn and when declined', async () => {
		const start = new Date();
		const later = new Date(start.getTime() + INVITATION_LIMITS.ttlMs);
		const id = idOf(await invite('bob@example.test', 'viewer', start));
		expect(await answer(bob, id, later)).toEqual({ ok: false });
		expect(await admin(() => listInvitations(t.db, acme, later))).toEqual([]);
		expect(await admin(() => withdrawInvitation(t.db, other, id, by(eve)))).toEqual({
			ok: false,
			reason: 'not_found',
		});
		expect(await admin(() => withdrawInvitation(t.db, acme, id, by(ann)))).toEqual({
			ok: true,
		});
		expect(await answer(bob, id)).toEqual({ ok: false });
		const next = idOf(await invite('bob@example.test', 'viewer'));
		expect(await admin(() => answerInvitation(t.db, next, 'declined', by(bob)))).toMatchObject({
			ok: true,
		});
		expect(await answer(bob, next)).toEqual({ ok: false });
		expect(await admin(() => findAccess(t.db, bob, 'acme'))).toEqual(nothing);
	});

	it('replaces an open invitation, and refuses a member, whose role stays', async () => {
		const first = idOf(await invite('bob@example.test', 'owner'));
		const second = idOf(await invite('Bob@example.test', 'viewer'));
		expect(await answer(bob, first)).toEqual({ ok: false });
		expect(await answer(bob, second)).toMatchObject({ ok: true });
		expect(await invite('bob@example.test', 'owner')).toEqual({
			ok: false,
			reason: 'already_member',
		});
		expect(await admin(() => findAccess(t.db, bob, 'acme'))).toMatchObject({
			member: 'viewer',
		});
	});

	it('SEC-ORG-02: ends when the account of who invited is disabled, and the log says so', async () => {
		const id = idOf(await invite('bob@example.test', 'owner'));
		await admin(() => setUserStatus(t.db, system, ann, 'disabled', by(eve)));
		await admin(() => setUserStatus(t.db, system, ann, 'active', by(eve)));
		expect(await answer(bob, id)).toEqual({ ok: false });
		expect(await details('user.disabled')).toMatchObject([{ withdrawn: [id] }]);
	});

	it('SEC-ORG-02: is worth nothing when who sent it may not invite any more', async () => {
		const id = idOf(await invite('bob@example.test', 'owner'));
		// Past every function that would have withdrawn it.
		await t.pg.query(`update vrata.realm_members set role = 'admin' where user_id = $1`, [ann]);
		expect(await answer(bob, id)).toEqual({ ok: false });
		expect(await admin(() => findAccess(t.db, bob, 'acme'))).toEqual(nothing);
		// They can still say no.
		expect(await admin(() => answerInvitation(t.db, id, 'declined', by(bob)))).toMatchObject({
			ok: true,
		});
	});

	it('SEC-ORG-02: an invitation to somebody who was removed does not let them back in', async () => {
		await answer(bob, idOf(await invite('bob@example.test', 'viewer')));
		const left = await t.scalar<string>(
			`insert into vrata.realm_invitations (realm_id, email, role, invited_by, expires_at)
       values ($1, 'bob@example.test', 'viewer', $2, now() + interval '1 day') returning id as value`,
			[acme, ann],
		);
		await admin(() => removeMember(t.db, acme, bob, by(ann)));
		expect(await answer(bob, left)).toEqual({ ok: false });
		expect(await details('member.removed')).toEqual([{ from: 'viewer', withdrawn: [left] }]);
	});

	it('SEC-AUTH-04: an organization sends only so many a day', async () => {
		const start = new Date();
		for (let count = 0; count < INVITATION_LIMITS.perRealmAndDay; count += 1)
			idOf(await invite(`p${String(count)}@example.test`, 'viewer', start));
		expect(await invite('more@example.test', 'viewer', start)).toEqual({
			ok: false,
			reason: 'limit',
		});
		const tomorrow = new Date(start.getTime() + 24 * 60 * 60 * 1000);
		expect(await invite('more@example.test', 'viewer', tomorrow)).toMatchObject({ ok: true });
	});

	it('the idp learns whether an address is invited and nothing else', async () => {
		await invite('carol@example.test', 'viewer');
		const asked = (email: string) => t.as('vrata_idp', () => isInvited(t.db, email));
		expect(await asked('CAROL@example.test')).toBe(true);
		expect(await asked('dave@example.test')).toBe(false);
		await expect(
			t.as('vrata_idp', () => t.pg.query('select realm_id from realm_invitations')),
		).rejects.toThrow('permission denied');
	});
});
