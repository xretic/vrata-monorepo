// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { branchOf, depthOf, isFree, move, stepTo, type Spot } from './arrange';

/** owner, lead (editor (writer), helper), staff (support), guest */
const items = [
	{ id: 'owner', parentId: null },
	{ id: 'lead', parentId: null },
	{ id: 'editor', parentId: 'lead' },
	{ id: 'writer', parentId: 'editor' },
	{ id: 'helper', parentId: 'lead' },
	{ id: 'staff', parentId: null },
	{ id: 'support', parentId: 'staff' },
	{ id: 'guest', parentId: null },
];
/** "a(b)" as "a b<a": short enough to compare by eye. */
const show = (list: readonly { id: string; parentId: string | null }[] | undefined) =>
	list?.map(({ id, parentId }) => (parentId === null ? id : `${id}<${parentId}`)).join(' ');
const to = (id: string, where: Spot['where']) => ({ id, where });

describe('move', () => {
	it('puts a role above or below another one, with everything inside it', () => {
		expect(show(move(items, 'guest', to('lead', 'before')))).toBe(
			'owner guest lead editor<lead writer<editor helper<lead staff support<staff',
		);
		expect(show(move(items, 'editor', to('staff', 'after')))).toBe(
			'owner lead helper<lead staff support<staff editor writer<editor guest',
		);
	});

	it('puts a role into another role or a group, at the end', () => {
		expect(show(move(items, 'guest', to('staff', 'inside')))).toBe(
			'owner lead editor<lead writer<editor helper<lead staff support<staff guest<staff',
		);
		expect(show(move(items, 'staff', to('editor', 'inside')))).toBe(
			'owner lead editor<lead writer<editor staff<editor support<staff helper<lead guest',
		);
	});

	it('does nothing when a role would be inside itself, or stays where it is', () => {
		for (const spot of [to('lead', 'inside'), to('writer', 'inside'), to('helper', 'after')])
			expect(move(items, 'lead', spot)).toBeUndefined();
		expect(move(items, 'guest', to('staff', 'after'))).toBeUndefined();
		expect(move(items, 'support', to('staff', 'inside'))).toBeUndefined();
		expect(move(items, 'guest', to('gone', 'after'))).toBeUndefined();
	});
});

describe('with the keyboard', () => {
	it.each([
		['guest', 'up', to('staff', 'before')],
		['editor', 'up', to('lead', 'before')],
		['editor', 'down', to('helper', 'after')],
		['helper', 'down', to('lead', 'after')],
		['helper', 'in', to('editor', 'inside')],
		['writer', 'out', to('editor', 'after')],
		['owner', 'up', undefined],
		['guest', 'down', undefined],
		['editor', 'in', undefined],
		['guest', 'out', undefined],
		['gone', 'up', undefined],
	] as const)('%s goes %s', (id, step, expected) => {
		expect(stepTo(items, id, step)).toEqual(expected);
	});
});

describe('isFree', () => {
	/** For somebody with the role `lead`, or for the owner. */
	const seenBy = (who: 'lead' | 'owner') =>
		items.map((item) => ({
			...item,
			isOwner: item.id === 'owner',
			below: who === 'owner' || !['owner', 'lead'].includes(item.id),
		}));

	it('never above the owner or inside', () => {
		expect(isFree(seenBy('owner'), 'lead', to('owner', 'before'))).toBe(false);
		expect(isFree(seenBy('owner'), 'lead', to('owner', 'inside'))).toBe(false);
		expect(isFree(seenBy('owner'), 'guest', to('owner', 'after'))).toBe(true);
	});

	it('only below what stands as high as oneself', () => {
		expect(isFree(seenBy('lead'), 'staff', to('lead', 'before'))).toBe(false);
		expect(isFree(seenBy('lead'), 'staff', to('lead', 'inside'))).toBe(false);
		expect(isFree(seenBy('lead'), 'guest', to('lead', 'after'))).toBe(true);
		expect(isFree(seenBy('owner'), 'staff', to('lead', 'inside'))).toBe(true);
	});

	it('not deeper than six levels, with everything inside', () => {
		const chain = ['a', 'b', 'c', 'd', 'e'].map((id, index, all) => ({
			id,
			parentId: all[index - 1] ?? null,
			isOwner: false,
			below: true,
		}));
		const pair = [
			{ id: 'x', parentId: null, isOwner: false, below: true },
			{ id: 'y', parentId: 'x', isOwner: false, below: true },
		];
		expect(isFree([...chain, ...pair], 'x', to('d', 'inside'))).toBe(true);
		expect(isFree([...chain, ...pair], 'x', to('e', 'inside'))).toBe(false);
		expect(isFree([...chain, ...pair], 'y', to('e', 'inside'))).toBe(true);
	});

	it('not where nothing would change', () => {
		expect(isFree(seenBy('owner'), 'guest', to('staff', 'after'))).toBe(false);
	});
});

it('knows what is inside and how deep', () => {
	expect(branchOf(items, 'lead').map(({ id }) => id)).toEqual([
		'lead',
		'editor',
		'writer',
		'helper',
	]);
	expect(['lead', 'editor', 'writer'].map((id) => depthOf(items, id))).toEqual([0, 1, 2]);
});
