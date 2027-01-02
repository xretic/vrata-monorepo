// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { createAvatars, isAvatarName } from './avatars.js';
import { PICTURE_LIMITS, readPicture } from './picture.js';
import type { ObjectStore } from './store.js';

const bytes = (...parts: readonly (string | readonly number[])[]) =>
	new Uint8Array(
		Buffer.concat(
			parts.map((part) =>
				typeof part === 'string' ? Buffer.from(part, 'latin1') : Buffer.from(part),
			),
		),
	);
const u32 = (value: number) => [
	value >>> 24,
	(value >>> 16) & 255,
	(value >>> 8) & 255,
	value & 255,
];
const png = (width: number, height: number) =>
	bytes(
		'\x89PNG\r\n\x1a\n',
		u32(13),
		'IHDR',
		u32(width),
		u32(height),
		new Array<number>(9).fill(0),
	);
const jpg = bytes(
	[0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0],
	[0xff, 0xc4, 0, 3, 0],
	[0xff, 0xc0, 0, 11, 8, 0, 200, 1, 0, 1, 0, 0, 0],
);
const webp = (kind: string, body: readonly number[]) =>
	bytes('RIFF', u32(0), 'WEBP', kind, u32(0), body, new Array<number>(8).fill(0));

describe('readPicture', () => {
	it.each([
		['PNG', png(256, 128), { extension: 'png', width: 256, height: 128 }],
		['JPEG', jpg, { extension: 'jpg', width: 256, height: 200 }],
		[
			'lossy WebP',
			webp('VP8 ', [0, 0, 0, 0x9d, 1, 0x2a, 0, 1, 128, 0]),
			{ extension: 'webp', width: 256, height: 128 },
		],
		[
			'lossless WebP',
			webp('VP8L', [0x2f, 255, 0xc0, 0x1f, 0]),
			{ extension: 'webp', width: 256, height: 128 },
		],
		[
			'extended WebP',
			webp('VP8X', [0, 0, 0, 0, 255, 0, 0, 127, 0, 0]),
			{ extension: 'webp', width: 256, height: 128 },
		],
	])('reads the size of a %s picture', (_name, file, expected) => {
		expect(readPicture(file)).toEqual(expected);
	});

	it.each([
		['an SVG', bytes('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>')],
		['a web page', bytes('<!doctype html><script>1</script>')],
		['a GIF', bytes('GIF89a', new Array<number>(40).fill(1))],
		['nothing', new Uint8Array()],
		['the start of a PNG', png(10, 10).subarray(0, 20)],
		['the start of a WebP', webp('VP8 ', []).subarray(0, 16)],
		['an unknown kind of WebP', webp('ABCD', new Array<number>(20).fill(1))],
		['a JPEG without a size', bytes([0xff, 0xd8, 0xff, 0xd9], new Array<number>(20).fill(0))],
		['a JPEG that ends early', jpg.subarray(0, 12)],
		['a picture with no width', png(0, 10)],
		['a picture that claims a huge size', png(60_000, 60_000)],
		[
			'a file that is too big',
			bytes(Array.from(png(10, 10)), new Array<number>(PICTURE_LIMITS.bytes).fill(0)),
		],
	])('SEC-FILE-01: refuses %s', (_name, file) => {
		expect(readPicture(file)).toBeUndefined();
	});
});

describe('createAvatars', () => {
	const realm = '0190a1b2-0000-7000-8000-000000000001';
	const kept = new Map<string, Uint8Array>();
	const store: ObjectStore = {
		put: (key, file) => Promise.resolve(void kept.set(key, file)),
		get: (key) => Promise.resolve(kept.get(key)),
		delete: (key) => Promise.resolve(void kept.delete(key)),
		close: () => Promise.resolve(),
	};
	const avatars = createAvatars(store);

	it('gives every picture a new random name, with the type that it really has', async () => {
		const name = await avatars.save(realm, png(10, 10));
		const again = await avatars.save(realm, png(10, 10));
		expect(name).toMatch(/^[\w-]{43}\.png$/);
		expect(again).not.toBe(name);
		expect(await avatars.read(realm, name ?? '')).toEqual({
			bytes: png(10, 10),
			contentType: 'image/png',
		});
		await avatars.remove(realm, name ?? '');
		expect(await avatars.read(realm, name ?? '')).toBeUndefined();
	});

	it('SEC-FILE-01: stores nothing that is not a picture', async () => {
		kept.clear();
		expect(await avatars.save(realm, bytes('<svg/>'))).toBeUndefined();
		expect(kept.size).toBe(0);
	});

	it('SEC-FILE-02: a name from a request reaches the store only if we could have made it', async () => {
		for (const name of [
			'../secret',
			'a.png',
			`${'a'.repeat(43)}.svg`,
			`${'a'.repeat(43)}.png/x`,
		]) {
			expect(isAvatarName(name)).toBe(false);
			expect(await avatars.read(realm, name)).toBeUndefined();
			expect(() => avatars.remove(realm, name)).toThrow('not a valid name');
		}
		await expect(avatars.save('../x', png(1, 1))).rejects.toThrow('not a valid name');
	});
});
