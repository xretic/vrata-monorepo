// SPDX-License-Identifier: Apache-2.0
// SEC-FILE-01: what an uploaded picture really is. The name and the type that come with a file are claims of
// whoever sends it; the first bytes decide. SVG is not among the formats: it can carry scripts.

export const PICTURE_TYPES = Object.freeze({
	webp: 'image/webp',
	png: 'image/png',
	jpg: 'image/jpeg',
});
export type PictureExtension = keyof typeof PICTURE_TYPES;

/** In base64 it has to fit into the 64 KiB that our services accept as a body; 256 pixels need half of it. */
export const PICTURE_LIMITS = Object.freeze({ bytes: 45_000, side: 1024 });

export interface Picture {
	readonly extension: PictureExtension;
	readonly width: number;
	readonly height: number;
}

const ascii = (bytes: Uint8Array, start: number, end: number) =>
	Buffer.from(bytes.subarray(start, end)).toString('latin1');

function sizeOfPng(view: DataView, bytes: Uint8Array) {
	if (bytes.length < 33 || ascii(bytes, 12, 16) !== 'IHDR') return undefined;
	return { width: view.getUint32(16), height: view.getUint32(20) };
}

function sizeOfWebp(view: DataView, bytes: Uint8Array) {
	if (bytes.length < 30) return undefined;
	switch (ascii(bytes, 12, 16)) {
		case 'VP8 ':
			return {
				width: view.getUint16(26, true) & 0x3fff,
				height: view.getUint16(28, true) & 0x3fff,
			};
		case 'VP8L': {
			const bits = view.getUint32(21, true);
			return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
		}
		case 'VP8X':
			return {
				width: (view.getUint32(24, true) & 0xffffff) + 1,
				height: (view.getUint32(26, true) >>> 8) + 1,
			};
		default:
			return undefined;
	}
}

/** The size is in the first "start of frame" segment: C0 to CF without C4, C8 and CC, which are tables. */
function sizeOfJpeg(view: DataView, bytes: Uint8Array) {
	let at = 2;
	while (at + 9 < bytes.length) {
		if (bytes[at] !== 0xff) return undefined;
		const marker = bytes[at + 1] ?? 0;
		if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
			return { width: view.getUint16(at + 7), height: view.getUint16(at + 5) };
		at += 2 + view.getUint16(at + 2);
	}
	return undefined;
}

const FORMATS = [
	{
		extension: 'png',
		matches: (bytes: Uint8Array) => ascii(bytes, 0, 8) === '\x89PNG\r\n\x1a\n',
		sizeOf: sizeOfPng,
	},
	{
		extension: 'jpg',
		matches: (bytes: Uint8Array) => ascii(bytes, 0, 3) === '\xff\xd8\xff',
		sizeOf: sizeOfJpeg,
	},
	{
		extension: 'webp',
		matches: (bytes: Uint8Array) =>
			ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP',
		sizeOf: sizeOfWebp,
	},
] as const;

/** Undefined for anything but a PNG, JPEG or WebP picture within the limits. */
export function readPicture(bytes: Uint8Array): Picture | undefined {
	if (bytes.length > PICTURE_LIMITS.bytes) return undefined;
	const format = FORMATS.find(({ matches }) => matches(bytes));
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const size = format?.sizeOf(view, bytes);
	if (format === undefined || size === undefined) return undefined;
	const { width, height } = size;
	// A few bytes can claim a size that takes gigabytes to show.
	const fits = (side: number) => side >= 1 && side <= PICTURE_LIMITS.side;
	return fits(width) && fits(height) ? { extension: format.extension, width, height } : undefined;
}
