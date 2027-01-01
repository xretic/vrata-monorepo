// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { readLogo } from './read-logo';

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const file = (bytes: number[], length = 40) => {
	const content = new Uint8Array(length);
	content.set(bytes);
	return new Blob([content]);
};

describe('SEC-WEB-04: readLogo', () => {
	it('knows a picture by its bytes', async () => {
		await expect(readLogo(file(PNG))).resolves.toMatchObject({
			ok: true,
			logo: expect.stringMatching(/^data:image\/png;base64,/) as unknown,
		});
		await expect(readLogo(file([0xff, 0xd8, 0xff]))).resolves.toMatchObject({ ok: true });
	});

	it('refuses other files and large ones', async () => {
		await expect(
			readLogo(new Blob(['<svg xmlns="http://www.w3.org/2000/svg"/>'])),
		).resolves.toEqual({ ok: false, reason: 'logoNotPicture' });
		for (const size of [33_000, 32_990, 5_000_000]) {
			await expect(readLogo(file(PNG, size))).resolves.toEqual({
				ok: false,
				reason: 'logoTooLarge',
			});
		}
	});
});
