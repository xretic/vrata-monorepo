// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import {
	brandColor,
	brandLogo,
	contrast,
	realmBranding,
	realmBrandingRequest,
} from './branding.js';

const dataUrl = (type: string, bytes: string) => `data:image/${type};base64,${btoa(bytes)}`;
const PNG = dataUrl('png', '\x89PNG\r\n\x1a\n and the rest of the picture');

describe('contrast', () => {
	it('is what WCAG says', () => {
		expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
		expect(contrast('#ffffff', '#ffffff')).toBe(1);
		expect(contrast('#767676', '#ffffff')).toBeCloseTo(4.54, 2);
	});
});

describe('SEC-WEB-04: the main colour', () => {
	it.each(['#14533f', '#1f4b8f', '#000000'])('accepts %s', (color) => {
		expect(brandColor.parse(color)).toBe(color);
	});

	it.each([
		'#FFF',
		'#fff',
		'#14533F',
		'red',
		'#14533f;}body{display:none',
		'#14533f\n',
		'url(https://evil.example/x)',
		'var(--x)',
		'</style><script>alert(1)</script>',
		'',
	])('refuses %j', (color) => {
		expect(brandColor.safeParse(color).success).toBe(false);
	});

	it.each(['#ffffff', '#ffd400', '#7fb3ff'])('refuses %s: nobody could read it', (color) => {
		expect(brandColor.safeParse(color).success).toBe(false);
	});
});

describe('SEC-WEB-04: the logo', () => {
	it.each([
		PNG,
		dataUrl('jpeg', '\xff\xd8\xff\xe0 and the rest of it'),
		dataUrl('webp', 'RIFF\x10\x00\x00\x00WEBPVP8 and the rest'),
	])('accepts a picture', (logo) => {
		expect(brandLogo.parse(logo)).toBe(logo);
	});

	it.each([
		['an address', 'https://evil.example/logo.png'],
		['a script', ['javascript', 'alert(1)'].join(':')],
		['SVG', dataUrl('svg+xml', '<svg xmlns="http://www.w3.org/2000/svg"/>')],
		['HTML', `data:text/html;base64,${btoa('<script>alert(1)</script>')}`],
		[
			'something else under the name of a picture',
			dataUrl('png', '<svg onload="alert(1)">...'),
		],
		['the wrong type', PNG.replace('png', 'jpeg')],
		['more after the picture', `${PNG}" onerror="alert(1)`],
		['broken base64', PNG.slice(0, -1)],
		['nothing', 'data:image/png;base64,'],
		['a large file', dataUrl('png', `\x89PNG\r\n\x1a\n${'x'.repeat(33_100)}`)],
	])('refuses %s', (_name, logo) => {
		expect(brandLogo.safeParse(logo).success).toBe(false);
	});
});

describe('realm branding', () => {
	it('SEC-WEB-04: has no room for anything else', () => {
		expect(realmBranding.parse({})).toEqual({});
		expect(realmBranding.safeParse({ css: 'body{}' }).success).toBe(false);
		expect(realmBranding.safeParse({ primaryColor: null }).success).toBe(false);
	});

	it('names both fields when it is saved', () => {
		const none = { logo: null, primaryColor: null };
		expect(realmBrandingRequest.parse(none)).toEqual(none);
		expect(realmBrandingRequest.safeParse({ logo: null }).success).toBe(false);
	});
});
