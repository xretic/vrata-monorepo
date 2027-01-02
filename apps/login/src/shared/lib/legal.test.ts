// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { legalLinks } from './legal';

describe('legalLinks', () => {
	it('has a page of ours for every document', () => {
		expect(legalLinks({ termsUrl: undefined, privacyUrl: undefined })).toEqual({
			cookies: '/legal/cookies',
			privacy: '/legal/privacy',
			terms: '/legal/terms',
		});
	});

	it('prefers the pages of whoever runs the installation', () => {
		const links = legalLinks({ termsUrl: 'https://corp.test/terms', privacyUrl: undefined });
		expect(links.terms).toBe('https://corp.test/terms');
		expect(links.privacy).toBe('/legal/privacy');
	});
});
