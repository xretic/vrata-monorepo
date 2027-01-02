// SPDX-License-Identifier: Apache-2.0
import type { AvatarResult } from '@vrata/db';
import type { Avatars } from '@vrata/storage';
import { beforeEach, describe, expect, it } from 'vitest';
import { createAvatarChanger } from './avatars.js';

const OLD = 'old.webp';
const actor = { adminId: 'a' };
const owner = { type: 'realm' } as const;
const picture = new Uint8Array([1]);
let files: Set<string>;
let problems: unknown[];
let removal: () => Promise<void>;

beforeEach(() => {
	files = new Set([OLD]);
	problems = [];
	removal = () => Promise.resolve();
});

const avatars: Avatars = {
	save: () => Promise.resolve(void files.add('new.webp')).then(() => 'new.webp'),
	read: () => Promise.resolve(undefined),
	remove: async (_realmId, name) => {
		await removal();
		files.delete(name);
	},
};
const changer = (set: () => Promise<AvatarResult>, more: Partial<Avatars> = {}) =>
	createAvatarChanger({
		avatars: { ...avatars, ...more },
		set,
		leftBehind: (error) => problems.push(error),
	});

describe('createAvatarChanger', () => {
	it('deletes the old file once the new one is in place', async () => {
		const change = changer(() => {
			expect([...files]).toEqual([OLD, 'new.webp']);
			return Promise.resolve({ ok: true, replaced: OLD });
		});
		expect(await change('r', owner, picture, actor)).toEqual({ ok: true, name: 'new.webp' });
		expect([...files]).toEqual(['new.webp']);
	});

	it('removes a picture', async () => {
		const change = changer(() => Promise.resolve({ ok: true, replaced: OLD }));
		expect(await change('r', owner, null, actor)).toEqual({ ok: true, name: null });
		expect(files.size).toBe(0);
	});

	it('leaves no file of a change that was refused', async () => {
		const refused = changer(() => Promise.resolve({ ok: false, reason: 'not_found' }));
		expect(await refused('r', owner, picture, actor)).toEqual({
			ok: false,
			reason: 'not_found',
		});
		expect([...files]).toEqual([OLD]);
	});

	it('keeps both files when nobody knows whether the change went through', async () => {
		const failing = changer(() => Promise.reject(new Error('database')));
		await expect(failing('r', owner, picture, actor)).rejects.toThrow('database');
		expect([...files]).toEqual([OLD, 'new.webp']);
		expect(problems).toHaveLength(1);
	});

	it('SEC-FILE-01: does not touch the database for a file that is no picture', async () => {
		const change = changer(() => Promise.reject(new Error('never')), {
			save: () => Promise.resolve(undefined),
		});
		expect(await change('r', owner, picture, actor)).toEqual({
			ok: false,
			reason: 'not_a_picture',
		});
	});

	it('the change stands when the old file cannot be deleted', async () => {
		removal = () => Promise.reject(new Error('storage'));
		const change = changer(() => Promise.resolve({ ok: true, replaced: OLD }));
		expect(await change('r', owner, picture, actor)).toMatchObject({ ok: true });
		expect(problems).toHaveLength(1);
	});
});
