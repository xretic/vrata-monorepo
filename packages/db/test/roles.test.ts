// SPDX-License-Identifier: Apache-2.0
// ADR-0026: the roles of an organization, run as vrata_admin on the real migrations. The rules themselves are tested
// in @vrata/domain; here it is about who is asked, what is stored and what the log says.
import type { RolePermission } from '@vrata/domain';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { findAccess } from '../src/repositories/access.js';
import { setAvatar } from '../src/repositories/avatars.js';
import { answerInvitation, createInvitation } from '../src/repositories/invitations.js';
import { listMembers, removeMember, setMemberRoles } from '../src/repositories/members.js';
import { createRealm } from '../src/repositories/realm-admin.js';
import { findRoleNames } from '../src/repositories/role-tree.js';
import {
	arrangeRoles,
	createRole,
	deleteRole,
	listRoles,
	setUserRoles,
	updateRole,
	type RoleListItem,
} from '../src/repositories/roles.js';
import {
	getUser,
	removeUserFactors,
	setUserPassword,
	setUserStatus,
	updateUser,
} from '../src/repositories/user-admin.js';
import { createTestDatabase, type TestDatabase } from './pglite.js';

let t: TestDatabase;
let system: string;
let acme: string;
let other: string;
/** Owner of `acme`, a lead who manages roles and members there, a helper without much, the owner of `other`. */
let ann: string;
let lead: string;
let helper: string;
let eve: string;
let shopper: string;
const id: Record<'lead' | 'helper' | 'vip', string> = { lead: '', helper: '', vip: '' };
const admin = <T>(work: () => Promise<T>) => t.as('vrata_admin', work);
const by = (adminId: string) => ({ adminId, requestId: 'req-1' });
const forbidden = { ok: false, reason: 'forbidden' };
const NOBODY = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const invalid = { ok: false, reason: 'invalid' };
// Not a hash of anything: only the prefix matters to the database.
const HASH = '$argon2id$v=19$m=65536,t=3,p=1$c2FsdHNhbHQ$bmV3bmV3bmV3';

const person = (email: string, realm = system) =>
	t.scalar<string>(
		`insert into vrata.users (realm_id, email, email_verified_at) values ($1, $2, now()) returning id as value`,
		[realm, email],
	);
const open = async (slug: string, owner: string) => {
	await admin(() =>
		createRealm(
			t.db,
			{ slug, displayName: slug, locale: 'en', registrationEnabled: true },
			by(owner),
		),
	);
	return t.scalar<string>(`select id as value from vrata.realms where slug = $1`, [slug]);
};
const join = async (user: string, role: string) => {
	await t.pg.query(
		`insert into vrata.realm_members (realm_id, user_id, role) values ($1, $2, 'viewer')`,
		[acme, user],
	);
	await admin(() => setMemberRoles(t.db, acme, user, [role], by(ann)));
};
async function add(
	name: string,
	permissions: readonly RolePermission[] = [],
	who = ann,
	kind: 'role' | 'group' = 'role',
) {
	const input = { name, color: '#3a7d5c', permissions, kind };
	const result = await admin(() => createRole(t.db, acme, input, by(who)));
	return { role: result.ok ? result.id : '', result };
}
const list = () => admin(() => listRoles(t.db, acme, ann));
const names = async () => (await list()).map(({ name }) => name).join(' > ');
/** Moves one role right above another one. */
async function move(role: string, above: string, who: string, parentId: string | null = null) {
	const all = (await list()).filter((one) => one.id !== role);
	const places = all.flatMap((one: RoleListItem) => [
		...(one.id === above ? [{ id: role, parentId }] : []),
		{ id: one.id, parentId: one.parentId },
	]);
	return admin(() => arrangeRoles(t.db, acme, places, role, by(who)));
}
const lastAudit = async () =>
	(
		await t.pg.query<{ action: string; outcome: string; details: unknown }>(
			`select action, outcome, details from vrata.audit_events where realm_id = $1 order by id desc limit 1`,
			[acme],
		)
	).rows[0];

beforeAll(async () => {
	t = await createTestDatabase();
	await t.pg.exec(`insert into vrata.realms (slug, display_name) values ('system', 'System')`);
	system = await t.scalar(`select id as value from vrata.realms where slug = 'system'`);
	ann = await person('ann@example.test');
	lead = await person('lead@example.test');
	helper = await person('helper@example.test');
	eve = await person('eve@example.test');
}, 60_000);
afterAll(() => t.close());

let round = 0;
beforeEach(async () => {
	round += 1;
	acme = await open(`acme-${String(round)}`, ann);
	other = await open(`other-${String(round)}`, eve);
	shopper = await person('shopper@example.test', acme);
	id.lead = (await add('Lead', ['manage_roles', 'manage_members', 'manage_users'])).role;
	id.vip = (await add('VIP')).role;
	id.helper = (await add('Helper', ['view_users'])).role;
	await join(lead, id.lead);
	await join(helper, id.helper);
});

describe('roles of an organization', () => {
	it('starts with three, and the creator has the one on top', async () => {
		const fresh = await open(`fresh-${String(round)}`, helper);
		const roles = await admin(() => listRoles(t.db, fresh, helper));
		expect(roles.map(({ name, isOwner, members }) => [name, isOwner, members])).toEqual([
			['Owner', true, 1],
			['Administrator', false, 0],
			['Viewer', false, 0],
		]);
	});

	it('creates at the bottom, changes, moves and deletes, and says so in the log', async () => {
		expect(await names()).toBe('Owner > Administrator > Viewer > Lead > VIP > Helper');
		const { role } = await add('Editor', ['manage_applications']);
		expect(await lastAudit()).toEqual({
			action: 'role.created',
			outcome: 'success',
			details: { name: 'Editor', kind: 'role', permissions: ['manage_applications'] },
		});
		const spec = {
			name: 'Author',
			color: null,
			grant: ['view_users'] as const,
			revoke: ['manage_applications'] as const,
		};
		expect(await admin(() => updateRole(t.db, acme, role, spec, by(ann)))).toEqual({
			ok: true,
			id: role,
		});
		expect((await lastAudit())?.details).toEqual({
			name: 'Author',
			added: ['view_users'],
			removed: ['manage_applications'],
		});
		expect(await move(role, id.lead, ann)).toMatchObject({ ok: true });
		expect(await names()).toBe('Owner > Administrator > Viewer > Author > Lead > VIP > Helper');
		expect(await admin(() => deleteRole(t.db, acme, role, by(ann)))).toMatchObject({
			ok: true,
		});
		expect(await names()).toBe('Owner > Administrator > Viewer > Lead > VIP > Helper');
	});

	it('puts roles into groups and into each other; what was inside a deleted one moves up', async () => {
		const group = (await add('Support', [], ann, 'group')).role;
		const put = async (role: string, parentId: string) => {
			const places = (await list()).map((one) => ({
				id: one.id,
				parentId: one.id === role ? parentId : one.parentId,
			}));
			return admin(() => arrangeRoles(t.db, acme, places, role, by(ann)));
		};
		expect(await put(id.vip, group)).toMatchObject({ ok: true });
		expect(await put(id.helper, id.lead)).toMatchObject({ ok: true });
		expect(await names()).toBe(
			'Owner > Administrator > Viewer > Lead > Helper > Support > VIP',
		);
		await admin(() => deleteRole(t.db, acme, id.lead, by(ann)));
		expect((await list()).find((one) => one.id === id.helper)?.parentId).toBeNull();
		await admin(() => deleteRole(t.db, acme, group, by(ann)));
		expect(await names()).toBe('Owner > Administrator > Viewer > Helper > VIP');
	});

	it('refuses a list that is not the stored one, a loop, a taken name and the role of the owner', async () => {
		const stored = (await list()).map((one) => ({ id: one.id, parentId: one.parentId }));
		const arrange = (places: typeof stored) =>
			admin(() => arrangeRoles(t.db, acme, places, id.vip, by(ann)));
		expect(await arrange(stored.slice(1))).toEqual(invalid);
		expect(await arrange([...stored, { id: NOBODY, parentId: null }])).toEqual(invalid);
		expect(await arrange([...stored.slice(1), ...stored.slice(1, 2)])).toEqual(invalid);
		expect(
			await arrange(
				stored.map((one) => (one.id === id.vip ? { ...one, parentId: id.vip } : one)),
			),
		).toEqual(invalid);
		expect(await arrange([...stored.slice(1), ...stored.slice(0, 1)])).toEqual(invalid);
		expect((await add('helper')).result).toEqual({ ok: false, reason: 'name_taken' });
		const owner = stored[0]?.id ?? '';
		const spec = { name: 'Boss' };
		expect(await admin(() => updateRole(t.db, acme, owner, spec, by(ann)))).toEqual(invalid);
		expect(await admin(() => deleteRole(t.db, acme, owner, by(ann)))).toEqual(invalid);
	});

	it('changes only what it is told, so that two people do not undo each other', async () => {
		const { role } = await add('Editor', ['view_users', 'manage_applications']);
		const change = (input: Parameters<typeof updateRole>[3]) =>
			admin(() => updateRole(t.db, acme, role, input, by(ann)));
		await change({ revoke: ['manage_applications'] });
		await change({ grant: ['view_audit', 'view_audit'] });
		await change({ name: 'Reader' });
		const stored = (await list()).find((one) => one.id === role);
		expect(stored).toMatchObject({
			name: 'Reader',
			color: '#3a7d5c',
			permissions: ['view_users', 'view_audit'],
		});
	});

	it('finds no role of another organization', async () => {
		const spec = { name: 'Mine' };
		const missing = { ok: false, reason: 'not_found' };
		expect(await admin(() => updateRole(t.db, other, id.vip, spec, by(eve)))).toEqual(missing);
		expect(await admin(() => deleteRole(t.db, other, id.vip, by(eve)))).toEqual(missing);
		expect(await admin(() => setMemberRoles(t.db, other, eve, [id.vip], by(eve)))).toEqual(
			missing,
		);
	});
});

describe('SEC-ORG-04: who may change roles', () => {
	it('somebody with the permission, below their own role only', async () => {
		expect((await add('New', [], lead)).result).toMatchObject({ ok: true });
		expect(await admin(() => deleteRole(t.db, acme, id.vip, by(lead)))).toMatchObject({
			ok: true,
		});
		const spec = { name: 'Lead 2' };
		expect(await admin(() => updateRole(t.db, acme, id.lead, spec, by(lead)))).toEqual(
			forbidden,
		);
		const [, administrator] = await list();
		expect(
			await admin(() => deleteRole(t.db, acme, administrator?.id ?? '', by(lead))),
		).toEqual(forbidden);
		expect(await move(id.helper, id.lead, lead)).toEqual(forbidden);
		expect(await lastAudit()).toMatchObject({
			action: 'role.moved',
			outcome: 'failure',
			details: { reason: 'forbidden' },
		});
	});

	it('says what the caller may do with each', async () => {
		const seen = await admin(() => listRoles(t.db, acme, lead));
		expect(seen.map(({ name, below, grantable }) => [name, below, grantable])).toEqual([
			['Owner', false, false],
			['Administrator', false, false],
			['Viewer', false, false],
			['Lead', false, false],
			['VIP', true, true],
			// Below, but it may look at users, and the lead may not.
			['Helper', true, false],
		]);
	});

	it('nobody else: without the permission, from outside, or disabled meanwhile', async () => {
		for (const who of [helper, eve, shopper, NOBODY])
			expect((await add('New', [], who)).result).toEqual(forbidden);
		await t.pg.query(`update vrata.users set status = 'disabled' where id = $1`, [lead]);
		expect((await add('New', [], lead)).result).toEqual(forbidden);
		await t.pg.query(`update vrata.users set status = 'active' where id = $1`, [lead]);
	});

	it('nobody gives a role a permission that they do not have', async () => {
		expect((await add('New', ['manage_credentials'], lead)).result).toEqual(forbidden);
		const spec = { grant: ['manage_organization'] as const };
		expect(await admin(() => updateRole(t.db, acme, id.vip, spec, by(lead)))).toEqual(
			forbidden,
		);
	});
});

describe('SEC-ORG-04: names and operators', () => {
	it('nobody renames a role at their own height or above: a site goes by the name', async () => {
		const [, administrator] = await list();
		for (const role of [administrator, (await list()).find((one) => one.id === id.lead)]) {
			if (role === undefined) throw new Error('missing');
			const input = { name: `${role.name} 2` };
			expect(await admin(() => updateRole(t.db, acme, role.id, input, by(lead)))).toEqual(
				forbidden,
			);
		}
	});

	it('an operator who is a small member of the team stands low for what members do', async () => {
		const operator = await person(`operator-${String(round)}@example.test`);
		await t.pg.query(
			`insert into vrata.roles (realm_id, name) values ($1, 'admin') on conflict do nothing`,
			[system],
		);
		await t.pg.query(
			`insert into vrata.user_roles (realm_id, user_id, role_id)
       select realm_id, $2, id from vrata.roles where realm_id = $1 and name = 'admin'`,
			[system, operator],
		);
		const give = (user: string, roles: readonly string[]) =>
			admin(() => setMemberRoles(t.db, acme, user, roles, by(operator)));
		expect((await add('New', [], operator)).result).toEqual(forbidden);
		await join(operator, id.lead);
		const [owner] = await list();
		expect(await give(operator, [id.lead, owner?.id ?? ''])).toEqual(forbidden);
		expect(await admin(() => removeMember(t.db, acme, ann, by(operator)))).toEqual(forbidden);
		expect(await give(helper, [id.vip, id.helper])).toEqual({ ok: true });
		// For users of the sites they are an operator still.
		expect(
			await admin(() => setUserRoles(t.db, acme, shopper, [id.lead], by(operator))),
		).toEqual(forbidden);
		expect(
			await admin(() => setUserRoles(t.db, acme, shopper, [id.helper], by(operator))),
		).toEqual({ ok: true });
		// The console asks for what it shows: the height differs.
		const seen = async (about: 'team' | 'users') => {
			const roles = await admin(() => listRoles(t.db, acme, operator, about));
			const one = roles.find((role) => role.id === id.lead);
			return [one?.below, roles.find((role) => role.isOwner)?.below];
		};
		expect(await seen('team')).toEqual([false, false]);
		expect(await seen('users')).toEqual([true, true]);
	});

	it('a role cannot be put into the own one, where its name would reach the users of a site', async () => {
		const { role } = await add('Badge', [], lead);
		const roles = await list();
		const into = (parent: string, who: string) => {
			const rest = roles.filter((one) => one.id !== role);
			const at = rest.findIndex((one) => one.id === parent) + 1;
			const places = [
				...rest.slice(0, at),
				{ id: role, parentId: parent },
				...rest.slice(at),
			].map((one) => ({ id: one.id, parentId: one.parentId }));
			return admin(() => arrangeRoles(t.db, acme, places, role, by(who)));
		};
		expect(await into(id.lead, lead)).toEqual(forbidden);
		expect(await into(id.lead, ann)).toMatchObject({ ok: true });
	});

	it('nobody replaces an invitation for a role at their own height or above', async () => {
		const invite = (roleId: string, who: string) =>
			admin(() =>
				createInvitation(t.db, acme, { email: 'bob@example.test', roleId }, by(who)),
			);
		expect(await invite(id.lead, ann)).toMatchObject({ ok: true });
		expect(await invite(id.vip, lead)).toEqual(forbidden);
		expect(await invite(id.vip, ann)).toMatchObject({ ok: true });
		expect(await invite(id.vip, lead)).toMatchObject({ ok: true });
	});

	it('the address of a user takes the right to credentials', async () => {
		const edit = { displayName: 'X', email: 'shopper@example.test', emailVerified: true };
		const change = (input: typeof edit) =>
			admin(() => updateUser(t.db, acme, shopper, input, by(lead)));
		expect(await change(edit)).toEqual({ ok: true });
		expect(await change({ ...edit, email: 'mine@example.test' })).toEqual(forbidden);
		expect(await change({ ...edit, emailVerified: false })).toEqual(forbidden);
	});
});

describe('SEC-ORG-04: who may give roles', () => {
	const give = (user: string, roles: readonly string[], who: string) =>
		admin(() => setMemberRoles(t.db, acme, user, roles, by(who)));

	it('only lower ones, and only to people below', async () => {
		expect(await give(helper, [id.helper, id.vip], lead)).toEqual({ ok: true });
		expect(await give(helper, [id.lead], lead)).toEqual(forbidden);
		expect(await give(ann, [], lead)).toEqual(forbidden);
		const second = await person(`second-${String(round)}@example.test`);
		await join(second, id.lead);
		expect(await give(second, [], lead)).toEqual(forbidden);
		expect(await admin(() => removeMember(t.db, acme, second, by(lead)))).toEqual(forbidden);
		expect(await admin(() => removeMember(t.db, acme, helper, by(lead)))).toEqual({ ok: true });
	});

	it('SEC-ORG-04, SEC-ORG-01: an ID in capital letters is the same person', async () => {
		const owner = ann.toUpperCase();
		expect(await give(owner, [], lead)).toEqual(forbidden);
		expect(await admin(() => removeMember(t.db, acme, owner, by(lead)))).toEqual(forbidden);
		const last = { ok: false, reason: 'last_owner' };
		expect(await give(owner, [], ann)).toEqual(last);
		expect(await admin(() => removeMember(t.db, acme, owner, by(ann)))).toEqual(last);
	});

	it('to themselves only what is below, and never away from their own height', async () => {
		expect(await give(lead, [id.lead, id.vip], lead)).toEqual({ ok: true });
		expect(await give(lead, [id.lead], lead)).toEqual({ ok: true });
		const [owner] = await list();
		expect(await give(lead, [id.lead, owner?.id ?? ''], lead)).toEqual(forbidden);
		expect(await give(lead, [], lead)).toEqual(forbidden);
	});

	it('a group is for nobody, and the database says so too', async () => {
		const { role } = await add('Group', [], ann, 'group');
		expect(await give(helper, [role], ann)).toEqual(forbidden);
		await expect(
			t.pg.query(
				`insert into vrata.member_roles (realm_id, user_id, role_id) values ($1, $2, $3)`,
				[acme, helper, role],
			),
		).rejects.toThrow('this role is not for them');
	});

	it('several roles add up, and what a role includes counts', async () => {
		await give(helper, [id.helper, id.vip], ann);
		const permissions = async () =>
			(await admin(() => findAccess(t.db, helper, `acme-${String(round)}`)))?.member
				?.permissions;
		expect(await permissions()).toEqual(['view_users']);
		const { role } = await add('Auditor', ['view_audit']);
		const places = (await list()).map((one) => ({
			id: one.id,
			parentId: one.id === role ? id.vip : one.parentId,
		}));
		await admin(() => arrangeRoles(t.db, acme, places, role, by(ann)));
		expect([...((await permissions()) ?? [])].sort()).toEqual(['view_audit', 'view_users']);
	});

	it('an invitation is for a role that the sender could give, also when it is accepted', async () => {
		const invite = (roleId: string, email: string) =>
			admin(() => createInvitation(t.db, acme, { email, roleId }, by(lead)));
		expect(await invite(id.lead, 'x@example.test')).toEqual(forbidden);
		const guest = await person(`guest-${String(round)}@example.test`);
		const sent = await invite(id.vip, `guest-${String(round)}@example.test`);
		if (!sent.ok) throw new Error(sent.reason);
		// Meanwhile the owner makes more of the role than the lead may give.
		const permission = ['manage_credentials'] as const;
		await admin(() => updateRole(t.db, acme, id.vip, { grant: permission }, by(ann)));
		const accept = () =>
			admin(() => answerInvitation(t.db, sent.invitation.id, 'accepted', by(guest)));
		expect(await accept()).toEqual({ ok: false });
		await admin(() => updateRole(t.db, acme, id.vip, { revoke: permission }, by(ann)));
		expect(await accept()).toMatchObject({ ok: true });
		const members = await admin(() => listMembers(t.db, acme, { limit: 10 }));
		expect(members.find(({ userId }) => userId === guest)?.roles).toMatchObject([
			{ name: 'VIP' },
		]);
	});

	it('deleting a role closes the invitations for it', async () => {
		await admin(() =>
			createInvitation(t.db, acme, { email: 'y@example.test', roleId: id.vip }, by(ann)),
		);
		await admin(() => deleteRole(t.db, acme, id.vip, by(ann)));
		expect(await lastAudit()).toMatchObject({
			action: 'role.deleted',
			details: { name: 'VIP', withdrawn: [expect.any(String)] },
		});
	});
});

describe('roles of the users of a site', () => {
	const give = (roles: readonly string[], who: string, user = shopper) =>
		admin(() => setUserRoles(t.db, acme, user, roles, by(who)));
	const claim = () => t.as('vrata_idp', () => findRoleNames(t.db, acme, shopper));

	it('reach the site by name, with the roles inside, from the strongest', async () => {
		expect(await claim()).toEqual([]);
		const places = (await list()).map((one) => ({
			id: one.id,
			parentId: one.id === id.helper ? id.vip : one.parentId,
		}));
		await admin(() => arrangeRoles(t.db, acme, places, id.helper, by(ann)));
		expect(await give([id.vip], ann)).toEqual({ ok: true });
		expect(await claim()).toEqual(['VIP', 'Helper']);
		expect((await admin(() => getUser(t.db, acme, shopper)))?.roles).toMatchObject([
			{ name: 'VIP' },
		]);
		expect(await give([], ann)).toEqual({ ok: true });
		expect(await claim()).toEqual([]);
	});

	it('takes a role that is named twice as one', async () => {
		expect(await give([id.vip, id.vip], ann)).toEqual({ ok: true });
		expect((await lastAudit())?.details).toEqual({ added: [id.vip], removed: [] });
		expect(await claim()).toEqual(['VIP']);
	});

	it('SEC-ORG-04: lower ones only, and the owner’s never', async () => {
		const [owner] = await list();
		expect(await give([id.helper], helper)).toEqual(forbidden);
		expect(await give([id.lead], lead)).toEqual(forbidden);
		expect(await give([owner?.id ?? ''], ann)).toEqual(forbidden);
		await expect(
			t.pg.query(
				`insert into vrata.user_roles (realm_id, user_id, role_id) values ($1, $2, $3)`,
				[acme, shopper, owner?.id],
			),
		).rejects.toThrow('this role is not for them');
		expect(await give([id.vip], ann, eve)).toEqual({ ok: false, reason: 'not_found' });
	});

	it('SEC-ORG-04: nobody manages a user who stands as high as they do', async () => {
		expect(await give([id.lead], ann)).toEqual({ ok: true });
		const edit = {
			displayName: 'X',
			email: 'shopper@example.test',
			emailVerified: true,
		};
		// PostgreSQL takes an ID in capital letters for the same one, so the rules have to as well.
		const tries = [shopper, shopper.toUpperCase()].flatMap((user) => [
			() => updateUser(t.db, acme, user, edit, by(lead)),
			() => setUserStatus(t.db, acme, user, 'disabled', by(lead)),
			() => setAvatar(t.db, acme, { type: 'user', id: user }, null, by(lead)),
			() => setUserRoles(t.db, acme, user, [], by(lead)),
		]);
		for (const attempt of tries) expect(await admin<unknown>(attempt)).toEqual(forbidden);
		await give([id.vip], ann);
		for (const attempt of tries)
			expect(await admin<unknown>(attempt)).toMatchObject({ ok: true });
	});

	it('SEC-ORG-04: nor their password or second factor, however the ID is written', async () => {
		const office = (await add('Office', ['manage_credentials'])).role;
		const clerk = await person(`clerk-${String(round)}@example.test`);
		await join(clerk, office);
		await give([id.lead], ann);
		for (const user of [shopper, shopper.toUpperCase()]) {
			expect(await admin(() => setUserPassword(t.db, acme, user, HASH, by(clerk)))).toEqual(
				forbidden,
			);
			expect(await admin(() => removeUserFactors(t.db, acme, user, by(clerk)))).toEqual(
				forbidden,
			);
		}
	});

	it('SEC-ORG-01: open nothing in the console', async () => {
		await give([id.lead], ann);
		expect(
			await admin(() => findAccess(t.db, shopper, `acme-${String(round)}`)),
		).toBeUndefined();
	});
});
