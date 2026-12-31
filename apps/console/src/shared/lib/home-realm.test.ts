// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest';
import { homeRealm } from './home-realm';

it.each([
	[['acme', 'default', 'system'], 'acme'],
	[['system', 'zoo'], 'zoo'],
	// A new installation: only the realm of the administrators exists.
	[['system'], 'system'],
	[[], 'system'],
])('opens a realm that exists: %j', (slugs, slug) => {
	expect(homeRealm(slugs.map((name) => ({ slug: name })))).toBe(slug);
});
