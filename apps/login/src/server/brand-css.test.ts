// SPDX-License-Identifier: Apache-2.0
import { contrast, MIN_CONTRAST } from '@vrata/contracts/branding';
import { describe, expect, it } from 'vitest';
import { brandCss } from './brand-css';

function pair(css: string | undefined, name: string): [string, string] {
	const found = new RegExp(`--vrata-color-${name}:light-dark\\((#\\w{6}),(#\\w{6})\\)`).exec(
		css ?? '',
	);
	return [found?.[1] ?? '', found?.[2] ?? ''];
}

describe('brandCss', () => {
	it.each(['#14533f', '#1f4b8f', '#000000', '#7a0012', '#0000ff'])(
		'%s can be read in both themes',
		(color) => {
			const css = brandCss(color);
			const [light, dark] = pair(css, 'primary');
			const [onLight, onDark] = pair(css, 'primary-foreground');
			expect(light).toBe(color);
			for (const [one, other] of [
				[light, onLight],
				[light, '#ffffff'],
				[dark, onDark],
				[dark, '#121715'],
				[dark, '#1e2522'],
			] as const) {
				expect(contrast(one, other)).toBeGreaterThanOrEqual(MIN_CONTRAST);
			}
		},
	);

	it('SEC-WEB-04: writes hex colours and variable names, whatever it is given', () => {
		expect(brandCss('#1f4b8f')).toMatch(
			/^:root:root\{(--vrata-color-[a-z-]+:light-dark\(#[0-9a-f]{6},#[0-9a-f]{6}\);?)+\}$/,
		);
		for (const bad of [undefined, '', 'red', '#1f4b8f}body{x:y', '</style>', '#ffffff']) {
			expect(brandCss(bad)).toBeUndefined();
		}
	});
});
