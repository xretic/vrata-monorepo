// SPDX-License-Identifier: Apache-2.0
// The colour of an organization as CSS variables (F1.2, SEC-WEB-04). The only text that reaches the
// page is made here from numbers; the pages have a light and a dark theme, the organization one colour.
import 'server-only';

import { brandColor, contrast, MIN_CONTRAST } from '@vrata/contracts/branding';

/** `muted` and `background` of the dark theme (packages/ui/src/theme.css). */
const DARK_MUTED = '#1e2522';
const DARK_TEXT = '#121715';

/** Moves a colour towards another one; `share` from 0 to 1. */
function mix(color: string, towards: string, share: number): string {
	const channels = [1, 3, 5].map((at) => {
		const [from, to] = [color, towards].map((hex) =>
			Number.parseInt(hex.slice(at, at + 2), 16),
		);
		const value = Math.round((from ?? 0) + ((to ?? 0) - (from ?? 0)) * share);
		return value.toString(16).padStart(2, '0');
	});
	return `#${channels.join('')}`;
}

/** The same colour, light enough to read on the dark theme. White always is, so this ends. */
function forDark(color: string): string {
	for (let share = 0; share < 1; share += 0.05) {
		const lighter = mix(color, '#ffffff', share);
		const worst = Math.min(contrast(lighter, DARK_MUTED), contrast(lighter, DARK_TEXT));
		if (worst >= MIN_CONTRAST) return lighter;
	}
	return '#ffffff';
}

/** `undefined` for anything but a colour that the contract allows. */
export function brandCss(color: string | undefined): string | undefined {
	const parsed = brandColor.safeParse(color);
	if (!parsed.success) return undefined;
	const light = parsed.data;
	const dark = forDark(light);
	const leaf = mix(light, '#000000', 0.25);
	const variables = {
		primary: [light, dark],
		'primary-foreground': ['#ffffff', DARK_TEXT],
		ring: [light, dark],
		leaf: [light, leaf],
		'leaf-seam': [mix(light, '#000000', 0.2), mix(leaf, '#000000', 0.25)],
		'leaf-edge': [mix(light, '#ffffff', 0.2), mix(leaf, '#ffffff', 0.15)],
	};
	const lines = Object.entries(variables).map(
		([name, [day, night]]) =>
			`--vrata-color-${name}:light-dark(${String(day)},${String(night)})`,
	);
	return `:root:root{${lines.join(';')}}`;
}
