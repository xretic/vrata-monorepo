// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { createTurns } from './services.js';

describe('createTurns', () => {
	it('SEC-AUTH-05: one organization or person holds one place, others are not held up', async () => {
		const turn = createTurns();
		let finish = (): void => undefined;
		const long = turn(
			['realm a', 'admin x'],
			() =>
				new Promise<string>(
					(resolve) =>
						(finish = () => {
							resolve('done');
						}),
				),
		);
		const busy = { ok: false, reason: 'busy' };
		const quick = () => Promise.resolve('quick');
		expect(await turn(['realm a', 'admin y'], quick)).toEqual(busy);
		expect(await turn(['realm b', 'admin x'], quick)).toEqual(busy);
		expect(await turn(['realm b', 'admin y'], quick)).toBe('quick');
		finish();
		expect(await long).toBe('done');
		await expect(
			turn(['realm a'], () => Promise.reject(new Error('database'))),
		).rejects.toThrow('database');
		expect(await turn(['realm a', 'admin x'], quick)).toBe('quick');
	});
});
