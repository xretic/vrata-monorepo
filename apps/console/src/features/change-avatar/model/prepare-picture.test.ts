// SPDX-License-Identifier: Apache-2.0
// The drawing itself needs a browser and is covered by the e2e tests.
import { describe, expect, it } from 'vitest';
import { squareOf } from './prepare-picture';

describe('squareOf', () => {
	it.each([
		['wide', 400, 200, { x: 100, y: 0, side: 200 }],
		['high', 200, 400, { x: 0, y: 100, side: 200 }],
		['square', 50, 50, { x: 0, y: 0, side: 50 }],
	])('takes the middle of a %s picture', (_name, width, height, expected) => {
		expect(squareOf(width, height)).toEqual(expected);
	});
});
