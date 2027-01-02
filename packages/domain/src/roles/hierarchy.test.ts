// SPDX-License-Identifier: Apache-2.0
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
	ABOVE_ALL,
	mayGrant,
	mayRearrange,
	outranks,
	ROLE_LIMITS,
	ROLE_PERMISSIONS,
	roleTree,
	standingWith,
	type RoleNode,
	type RolePermission,
	type RoleTree,
} from './hierarchy.js';

const role = (
	id: string,
	position: number,
	permissions: readonly RolePermission[] = [],
	parentId: string | null = null,
): RoleNode => ({
	id,
	kind: 'role',
	parentId,
	position,
	permissions,
	isOwner: false,
	name: id,
	color: null,
});
const group = (id: string, position: number, parentId: string | null = null): RoleNode => ({
	...role(id, position, [], parentId),
	kind: 'group',
});
const owner: RoleNode = { ...role('owner', 0), isOwner: true };

function tree(...nodes: readonly RoleNode[]): RoleTree {
	const built = roleTree([owner, ...nodes]);
	if (built === undefined) throw new Error('not a tree');
	return built;
}
const ids = ({ order }: RoleTree) => order.map(({ id }) => id).join(' ');

/** owner > lead (> editor > writer) > staff: (support) > guest */
const nodes = [
	role('lead', 1, ['manage_members', 'manage_roles', 'view_users']),
	role('editor', 0, ['manage_applications'], 'lead'),
	role('writer', 0, ['view_audit'], 'editor'),
	group('staff', 2),
	role('support', 0, ['manage_users', 'view_users'], 'staff'),
	role('guest', 3),
];
const sample = tree(...nodes);
const changed = (id: string, change: Partial<RoleNode>) =>
	tree(...nodes.map((node) => (node.id === id ? { ...node, ...change } : node)));
const without = (id: string) => tree(...nodes.filter((node) => node.id !== id));
const standing = (...roles: readonly string[]) => standingWith(sample, roles);

describe('roleTree', () => {
	it('orders roles from the top, those inside another one right below it', () => {
		expect(ids(sample)).toBe('owner lead editor writer staff support guest');
		expect(sample.rankOf('support')).toBe(5);
		expect(sample.rankOf('nobody')).toBeUndefined();
	});

	it('keeps one order for equal positions', () => {
		expect(ids(tree(role('b', 1), role('a', 1)))).toBe('owner a b');
		expect(ids(tree(role('a', 1), role('b', 1)))).toBe('owner a b');
	});

	it('gives a role the permissions of every role inside it, also through a group', () => {
		expect([...sample.permissionsOf('lead')].sort()).toEqual([
			'manage_applications',
			'manage_members',
			'manage_roles',
			'view_audit',
			'view_users',
		]);
		const nested = tree(role('a', 1), group('g', 0, 'a'), role('b', 0, ['view_audit'], 'g'));
		expect([...nested.permissionsOf('a')]).toEqual(['view_audit']);
		expect(sample.permissionsOf('owner').size).toBe(ROLE_PERMISSIONS.length);
		expect(sample.permissionsOf('nobody').size).toBe(0);
	});

	it.each([
		['an unknown parent', [owner, role('a', 1, [], 'x')]],
		['a role inside itself', [owner, role('a', 1, [], 'a')]],
		['a loop', [owner, role('a', 1, [], 'b'), role('b', 1, [], 'a')]],
		['no owner', [role('a', 1)]],
		['nothing', []],
		['two owners', [owner, { ...owner, id: 'second', position: 1 }]],
		['somebody above the owner', [owner, role('a', -1)]],
		['something inside the owner', [owner, role('a', 1, [], 'owner')]],
		['a group as the owner', [{ ...owner, kind: 'group' as const }]],
		[
			'a group with permissions',
			[owner, { ...group('g', 1), permissions: ['view_users'] as const }],
		],
		[
			'too many levels',
			[
				owner,
				...Array.from({ length: ROLE_LIMITS.depth + 1 }, (_, i) =>
					role(`r${String(i)}`, 1, [], i === 0 ? null : `r${String(i - 1)}`),
				),
			],
		],
		[
			'too many roles',
			[
				owner,
				...Array.from({ length: ROLE_LIMITS.count }, (_, i) => role(`r${String(i)}`, 1)),
			],
		],
	])('refuses %s', (_name, wrong) => {
		expect(roleTree(wrong)).toBeUndefined();
	});

	it('takes as many levels and roles as the limits say', () => {
		const deep = Array.from({ length: ROLE_LIMITS.depth }, (_, i) =>
			role(`r${String(i)}`, 1, [], i === 0 ? null : `r${String(i - 1)}`),
		);
		expect(roleTree([owner, ...deep])).toBeDefined();
		const many = Array.from({ length: ROLE_LIMITS.count - 1 }, (_, i) =>
			role(`r${String(i)}`, 1),
		);
		expect(roleTree([owner, ...many])).toBeDefined();
	});
});

describe('standing', () => {
	it('is the highest role, with the permissions of all', () => {
		const both = standing('guest', 'support');
		expect(both.rank).toBe(5);
		expect([...both.permissions].sort()).toEqual(['manage_users', 'view_users']);
		expect(standing()).toEqual({ rank: Infinity, permissions: new Set() });
		expect(standing('guest', 'owner')).toBe(ABOVE_ALL);
	});

	it('SEC-ORG-04: only somebody higher manages a person; owners manage each other', () => {
		expect(outranks(standing('lead'), sample, ['support', 'guest'])).toBe(true);
		expect(outranks(standing('lead'), sample, ['lead'])).toBe(false);
		expect(outranks(standing('support'), sample, ['guest', 'lead'])).toBe(false);
		expect(outranks(standing('lead'), sample, ['owner'])).toBe(false);
		expect(outranks(standing('owner'), sample, ['owner'])).toBe(true);
		expect(outranks(standing(), sample, [])).toBe(true);
		expect(outranks(ABOVE_ALL, sample, ['a role of another organization'])).toBe(false);
	});
});

describe('mayGrant', () => {
	it('SEC-ORG-04: only a lower role, and only with permissions that one has', () => {
		expect(mayGrant(standing('lead'), sample, 'editor')).toBe(true);
		expect(mayGrant(standing('lead'), sample, 'guest')).toBe(true);
		// Lower, but it may manage users, which the lead may not.
		expect(mayGrant(standing('lead'), sample, 'support')).toBe(false);
		expect(mayGrant(standing('lead'), sample, 'lead')).toBe(false);
		expect(mayGrant(standing('editor'), sample, 'lead')).toBe(false);
		expect(mayGrant(standing('lead'), sample, 'owner')).toBe(false);
		expect(mayGrant(standing('owner'), sample, 'owner')).toBe(true);
	});

	it('never a group or a role that does not exist', () => {
		expect(mayGrant(ABOVE_ALL, sample, 'staff')).toBe(false);
		expect(mayGrant(ABOVE_ALL, sample, 'nobody')).toBe(false);
	});
});

describe('mayRearrange', () => {
	const lead = standing('lead');

	it('lets somebody move, change, create and delete what is below them', () => {
		expect(mayRearrange(lead, sample, sample)).toBe(true);
		expect(mayRearrange(lead, sample, changed('guest', { parentId: 'staff' }))).toBe(true);
		expect(mayRearrange(lead, sample, changed('guest', { permissions: ['view_users'] }))).toBe(
			true,
		);
		expect(mayRearrange(lead, sample, changed('support', { permissions: [] }))).toBe(true);
		expect(mayRearrange(lead, sample, tree(...nodes, role('new', 9, ['view_audit'])))).toBe(
			true,
		);
		expect(mayRearrange(lead, sample, without('guest'))).toBe(true);
	});

	it('SEC-ORG-04: not what is at their height or above', () => {
		expect(mayRearrange(lead, sample, changed('lead', { permissions: ['view_users'] }))).toBe(
			false,
		);
		expect(mayRearrange(lead, sample, changed('lead', { position: 9 }))).toBe(false);
		// A site goes by the name: whoever frees it could take it for a role of their own.
		expect(mayRearrange(lead, sample, changed('lead', { name: 'x' }))).toBe(false);
		expect(mayRearrange(standing('editor'), sample, changed('lead', { name: 'x' }))).toBe(
			false,
		);
		expect(
			mayRearrange(standing('editor'), sample, changed('lead', { color: '#000000' })),
		).toBe(false);
		expect(mayRearrange(lead, sample, changed('guest', { name: 'x', color: '#000000' }))).toBe(
			true,
		);
		expect(mayRearrange(lead, sample, changed('guest', { position: 0.5 }))).toBe(false);
		expect(mayRearrange(standing('editor'), sample, without('guest'))).toBe(true);
		expect(mayRearrange(standing('guest'), sample, without('support'))).toBe(false);
		expect(mayRearrange(standing(), sample, without('guest'))).toBe(false);
	});

	it('SEC-ORG-04: no role gets a permission that they lack, however it gets there', () => {
		expect(
			mayRearrange(lead, sample, changed('guest', { permissions: ['manage_organization'] })),
		).toBe(false);
		expect(
			mayRearrange(lead, sample, tree(...nodes, role('new', 9, ['manage_credentials']))),
		).toBe(false);
		// The guest would include the support, and with it `manage_users`.
		expect(mayRearrange(lead, sample, changed('support', { parentId: 'guest' }))).toBe(false);
		expect(mayRearrange(ABOVE_ALL, sample, changed('support', { parentId: 'guest' }))).toBe(
			true,
		);
	});

	it('SEC-ORG-04: nobody strengthens or weakens their own role through what is inside it', () => {
		// `manage_users` would come to the lead.
		expect(mayRearrange(lead, sample, changed('support', { parentId: 'lead' }))).toBe(false);
		// The lead has `view_audit` from the writer alone.
		expect(
			mayRearrange(standing('editor'), sample, changed('writer', { permissions: [] })),
		).toBe(false);
		expect(
			mayRearrange(standing('editor'), sample, changed('writer', { parentId: null })),
		).toBe(false);
	});

	it('SEC-ORG-04: nobody adds to the names that a site reads for their own role or a higher one', () => {
		const badge = role('badge', 9);
		const into = (parentId: string | null, name = 'badge') =>
			tree(...nodes, { ...badge, parentId, name });
		const made = into(null);
		expect(mayRearrange(lead, sample, made)).toBe(true);
		// Without permissions, so that only the name can give it away.
		expect(mayRearrange(lead, made, into('lead'))).toBe(false);
		expect(mayRearrange(standing('editor'), made, into('writer'))).toBe(false);
		expect(mayRearrange(standing('editor'), sample, changed('writer', { name: 'badge' }))).toBe(
			false,
		);
		expect(mayRearrange(lead, made, into('guest'))).toBe(true);
		expect(mayRearrange(ABOVE_ALL, made, into('lead'))).toBe(true);
		expect(mayRearrange(lead, into('lead'), made)).toBe(true);
	});

	it('SEC-ORG-04: whatever a sequence of allowed changes does, nobody below the owner gains anything', () => {
		const permission = fc.constantFrom(...ROLE_PERMISSIONS);
		const change = fc.record({
			id: fc.constantFrom('editor', 'writer', 'staff', 'support', 'guest', 'lead'),
			parentId: fc.constantFrom(
				null,
				'lead',
				'editor',
				'writer',
				'staff',
				'support',
				'guest',
			),
			position: fc.integer({ min: 0, max: 5 }),
			permissions: fc.uniqueArray(permission, { maxLength: 3 }),
		});
		fc.assert(
			fc.property(
				fc.constantFrom('lead', 'editor', 'support'),
				fc.array(change, { maxLength: 12 }),
				(who, changes) => {
					let current = sample;
					const start = standingWith(sample, [who]).permissions;
					for (const { id, ...rest } of changes) {
						const next = roleTree(
							current.order.map((node) =>
								node.id === id
									? {
											...node,
											...rest,
											permissions:
												node.kind === 'group' ? [] : rest.permissions,
										}
									: node,
							),
						);
						if (next === undefined) continue;
						if (mayRearrange(standingWith(current, [who]), current, next))
							current = next;
					}
					const end = standingWith(current, [who]);
					expect([...end.permissions].sort()).toEqual([...start].sort());
					// And could not give themselves more through another role either.
					for (const { id } of current.order)
						if (mayGrant(end, current, id))
							expect(
								[...current.permissionsOf(id)].filter((one) => !start.has(one)),
							).toEqual([]);
				},
			),
		);
	});
});
