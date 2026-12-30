// SPDX-License-Identifier: Apache-2.0
// How the sign-in pages of an organization look (F1.2, SEC-WEB-04). Only data: one picture and one
// colour, checked when they are saved and again on every read. No CSS, no HTML, no addresses.

import { z } from 'zod';

const HEX_COLOR = /^#[0-9a-f]{6}$/;

/** Relative luminance and contrast as WCAG 2 defines them. Takes colours like `#14533f`. */
function luminance(color: string): number {
	const [r, g, b] = [1, 3, 5].map((at) => {
		const channel = Number.parseInt(color.slice(at, at + 2), 16) / 255;
		return channel <= 0.040_45 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
	}) as [number, number, number];
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(one: string, other: string): number {
	const [low, high] = [luminance(one), luminance(other)].sort((a, b) => a - b) as [
		number,
		number,
	];
	return (high + 0.05) / (low + 0.05);
}

/** AA for text. */
export const MIN_CONTRAST = 4.5;
/** `muted` of the light theme, the darkest thing that text in the main colour stands on. */
const LIGHT_BACKGROUND = '#eff2f0';

/** The main colour: buttons have white text on it, and links are written in it. */
export const brandColor = z
	.string()
	.regex(HEX_COLOR)
	// By the regex first: without a colour there is no contrast.
	.refine(
		(color) => !HEX_COLOR.test(color) || contrast(color, LIGHT_BACKGROUND) >= MIN_CONTRAST,
		{
			error: 'too light to read',
		},
	)
	.meta({ description: 'Like `#1f4b8f`, lower case, dark enough for white text on it.' });

/** 32 KB as base64; the whole request must fit into 64 KB. */
export const MAX_LOGO_LENGTH = 44_000;
const LOGO = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/;
/** The first bytes of each kind of file, one character per byte. */
const SIGNATURES: Readonly<Record<string, (start: string) => boolean>> = {
	png: (start) => start.startsWith('\x89PNG\r\n\x1a\n'),
	jpeg: (start) => start.startsWith('\xff\xd8\xff'),
	webp: (start) => start.startsWith('RIFF') && start.slice(8, 12) === 'WEBP',
};

function isPicture(value: string): boolean {
	const [, type = '', data = ''] = LOGO.exec(value) ?? [];
	if (data.length % 4 !== 0) return false;
	return SIGNATURES[type]?.(atob(data.slice(0, 24))) === true;
}

/**
 * A picture inside the page, so no other server learns who signs in. Never SVG: it is a document
 * that can hold scripts and addresses.
 */
export const brandLogo = z
	.string()
	.max(MAX_LOGO_LENGTH)
	.refine(isPicture, { error: 'must be a PNG, JPEG or WebP picture as a data: URL' })
	.meta({ description: 'PNG, JPEG or WebP of up to 32 KB as a `data:` URL.' });

/** realms.branding. Fields are left out when they are not set. */
export const realmBranding = z.strictObject({
	logo: brandLogo.optional(),
	primaryColor: brandColor.optional(),
});
export type RealmBranding = z.infer<typeof realmBranding>;

/** PUT /v1/realms/{realm}/branding. Both fields always, so nothing is removed by leaving it out. */
export const realmBrandingRequest = z.strictObject({
	logo: brandLogo.nullable(),
	primaryColor: brandColor.nullable(),
});
export type RealmBrandingRequest = z.infer<typeof realmBrandingRequest>;

export const realmBrandingResponse = z.strictObject({
	logo: z.string().nullable(),
	primaryColor: z.string().nullable(),
});

/** GET /realms/{realm}/branding on the internal listener of the idp: for the login app's pages. */
export const realmLook = realmBranding.extend({ displayName: z.string().max(100) });
export type RealmLook = z.infer<typeof realmLook>;
