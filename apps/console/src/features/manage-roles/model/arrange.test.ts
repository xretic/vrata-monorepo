// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { branchOf, depthOf, move, stepTo, type Spot } from './arrange';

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

it('knows what is inside and how deep', () => {
	expect(branchOf(items, 'lead').map(({ id }) => id)).toEqual([
		'lead',
		'editor',
		'writer',
		'helper',
	]);
	expect(['lead', 'editor', 'writer'].map((id) => depthOf(items, id))).toEqual([0, 1, 2]);
});
