// SPDX-License-Identifier: Apache-2.0
// Makes a small square out of whatever picture somebody chose. Drawing it again also leaves behind what a photo
// says about itself, such as where it was taken. admin-api checks the result once more (SEC-FILE-01).

const SIDE = 256;
/** What admin-api takes (`PICTURE_LIMITS` of @vrata/storage). */
const MAX_BYTES = 45_000;
const QUALITIES = [0.9, 0.8, 0.65, 0.5] as const;

/** The largest square in the middle. */
export function squareOf(width: number, height: number) {
	const side = Math.min(width, height);
	return { x: (width - side) / 2, y: (height - side) / 2, side };
}

async function encode(canvas: HTMLCanvasElement): Promise<Blob | undefined> {
	// A browser that cannot write WebP gives a PNG instead, which is too big for a photo: then JPEG.
	for (const type of ['image/webp', 'image/jpeg'])
		for (const quality of QUALITIES) {
			const blob = await new Promise<Blob | null>((resolve) => {
				canvas.toBlob(resolve, type, quality);
			});
			if (blob?.type === type && blob.size <= MAX_BYTES) return blob;
		}
	return undefined;
}

function base64Of(blob: Blob): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => {
			const url = typeof reader.result === 'string' ? reader.result : '';
			resolve(url.slice(url.indexOf(',') + 1));
		};
		reader.onerror = () => {
			reject(new Error('the picture cannot be read'));
		};
		reader.readAsDataURL(blob);
	});
}

/** Base64 of the square; undefined when the file is no picture that this browser can show. */
export async function preparePicture(file: Blob): Promise<string | undefined> {
	let picture: ImageBitmap;
	try {
		picture = await createImageBitmap(file);
	} catch {
		return undefined;
	}
	const canvas = document.createElement('canvas');
	canvas.width = SIDE;
	canvas.height = SIDE;
	const context = canvas.getContext('2d');
	if (context === null) return undefined;
	// JPEG has no transparency and would turn it black.
	context.fillStyle = '#ffffff';
	context.fillRect(0, 0, SIDE, SIDE);
	const { x, y, side } = squareOf(picture.width, picture.height);
	context.imageSmoothingQuality = 'high';
	context.drawImage(picture, x, y, side, side, 0, 0, SIDE, SIDE);
	picture.close();
	const blob = await encode(canvas);
	return blob && base64Of(blob);
}
